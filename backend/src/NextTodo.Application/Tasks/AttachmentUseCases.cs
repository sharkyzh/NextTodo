using System.Globalization;
using System.Text;
using NextTodo.Application.Common;
using NextTodo.Application.Contracts;
using NextTodo.Application.Persistence;
using NextTodo.Application.Workspaces;
using NextTodo.Domain;

namespace NextTodo.Application.Tasks;

public sealed class AttachmentUseCases(
    ITaskAttachmentStore attachments,
    ISitePolicy policy,
    IAttachmentFileStore files,
    WorkspaceAccessService access,
    IUnitOfWork unitOfWork,
    TimeProvider timeProvider)
{
    public const int MaxFileBytes = 10_000_000;
    private const int MaxAttachments = 10;

    private static readonly string[] CompoundExtensions = [".tar.gz", ".tar.bz2", ".tar.xz", ".tar.zst"];
    private static readonly BackendMessage InvalidSize = new(
        "请选择大于 0 字节且不超过 10 MB 的文件。", "Choose a file larger than zero bytes and no larger than 10 MB.");
    private static readonly BackendMessage InvalidName = new("附件文件名无效。", "The attachment file name is invalid.");
    private static readonly BackendMessage LimitReached = new("每个任务最多可添加 10 个附件。", "A task can have up to 10 attachments.");
    private static readonly BackendMessage CannotManage = new(
        "只有任务创建者和工作区管理员可以上传或删除附件。", "Only the task creator and workspace admins can upload or delete attachments.");
    private static readonly BackendMessage MissingAttachment = new("附件不存在或文件已丢失。", "The attachment or its file could not be found.");
    private static readonly BackendMessage PreviewUnavailable = new("此文件无法预览。", "This file cannot be previewed.");

    public async Task<AttachmentListResponse> ListAsync(Guid userId, Guid wid, Guid tid, CancellationToken ct)
    {
        await RequireTaskAccessAsync(userId, wid, tid, false, ct);
        var items = await attachments.ListAsync(tid, ct);
        return new AttachmentListResponse(items.Select(ToDto).ToList(), await policy.GetUploadPolicyAsync(userId, wid, 0, ct));
    }

    public Task RequireUploadPermissionAsync(Guid userId, Guid wid, Guid tid, CancellationToken ct)
        => RequireTaskAccessAsync(userId, wid, tid, true, ct);

    public async Task<TaskAttachmentDto> UploadAsync(
        Guid userId, Guid wid, Guid tid, string submittedName, long length, Stream content, CancellationToken ct)
    {
        if (length is <= 0 or > MaxFileBytes)
        {
            throw UseCaseException.ValidationField("file", InvalidSize);
        }

        var fileName = submittedName[(submittedName.LastIndexOfAny(['/', '\\']) + 1)..];
        if (string.IsNullOrWhiteSpace(fileName) || fileName is "." or ".." || fileName.Length > 255 || fileName.Any(char.IsControl))
        {
            throw UseCaseException.ValidationField("file", InvalidName);
        }

        var id = Guid.NewGuid();
        var createdAt = timeProvider.GetUtcNow().UtcDateTime;
        var datePath = createdAt.ToString("yyyy/MM/dd", CultureInfo.InvariantCulture);
        var storagePath = $"{datePath}/{id:N}{GetStorageExtension(fileName)}";
        var published = false;
        var commitStarted = false;

        try
        {
            var staged = await files.StageAsync(id, content, ct);
            if (staged.SizeBytes != length)
            {
                throw UseCaseException.ValidationField("file", InvalidSize);
            }

            await using var transaction = await unitOfWork.BeginWriteAsync(ct);
            await RequireTaskAccessAsync(userId, wid, tid, true, ct);
            await policy.GetUploadPolicyAsync(userId, wid, length, ct);
            if (await attachments.CountAsync(tid, ct) >= MaxAttachments)
            {
                throw UseCaseException.Conflict("ATTACHMENT_LIMIT_REACHED", LimitReached);
            }

            var attachment = new TaskAttachment
            {
                Id = id,
                TaskId = tid,
                UploadedByUserId = userId,
                FileName = fileName,
                StoragePath = storagePath,
                SizeBytes = staged.SizeBytes,
                PreviewContentType = staged.PreviewContentType,
                CreatedAt = createdAt
            };

            files.Publish(id, storagePath);
            published = true;
            attachments.Add(attachment);
            await unitOfWork.SaveChangesAsync(ct);
            commitStarted = true;
            await transaction.CommitAsync(ct);
            return ToDto(attachment);
        }
        finally
        {
            if (!published)
            {
                files.TryDeleteStaged(id);
            }
            else if (!commitStarted)
            {
                files.TryDelete(storagePath);
            }
        }
    }

    public async Task<AttachmentContent> OpenAsync(Guid userId, Guid wid, Guid tid, Guid aid, bool preview, CancellationToken ct)
    {
        await RequireTaskAccessAsync(userId, wid, tid, false, ct);
        var attachment = await FindAsync(tid, aid, ct);
        var contentType = preview
            ? attachment.PreviewContentType ?? throw UseCaseException.NotFound("ATTACHMENT_PREVIEW_UNAVAILABLE", PreviewUnavailable)
            : "application/octet-stream";
        var stream = files.OpenRead(attachment.StoragePath)
            ?? throw UseCaseException.NotFound("ATTACHMENT_NOT_FOUND", MissingAttachment);
        return new AttachmentContent(stream, attachment.FileName, contentType);
    }

    public async Task DeleteAsync(Guid userId, Guid wid, Guid tid, Guid aid, CancellationToken ct)
    {
        string storagePath;
        await using (var transaction = await unitOfWork.BeginWriteAsync(ct))
        {
            await RequireTaskAccessAsync(userId, wid, tid, true, ct);
            var attachment = await FindAsync(tid, aid, ct);
            storagePath = attachment.StoragePath;
            attachments.Remove(attachment);
            await unitOfWork.SaveChangesAsync(ct);
            await transaction.CommitAsync(ct);
        }

        files.TryDelete(storagePath);
    }

    private async Task RequireTaskAccessAsync(Guid userId, Guid wid, Guid tid, bool manage, CancellationToken ct)
    {
        var membership = await access.RequireMembershipAsync(wid, userId, ct);
        var creatorId = await attachments.FindTaskCreatorAsync(wid, tid, ct)
            ?? throw UseCaseException.NotFound("TASK_NOT_FOUND", BackendMessages.TaskNotFound);
        if (manage && membership.Role != WorkspaceRole.Admin && creatorId != userId)
        {
            throw UseCaseException.Forbidden("FORBIDDEN", CannotManage);
        }
    }

    private async Task<TaskAttachment> FindAsync(Guid tid, Guid aid, CancellationToken ct)
        => await attachments.FindAsync(tid, aid, ct)
            ?? throw UseCaseException.NotFound("ATTACHMENT_NOT_FOUND", MissingAttachment);

    private static TaskAttachmentDto ToDto(TaskAttachment attachment)
        => new(attachment.Id, attachment.FileName, attachment.SizeBytes, attachment.CreatedAt, attachment.PreviewContentType is not null);

    private static string GetStorageExtension(string fileName)
    {
        var compound = CompoundExtensions.FirstOrDefault(extension =>
            fileName.Length > extension.Length && fileName.EndsWith(extension, StringComparison.OrdinalIgnoreCase));
        if (compound is not null)
        {
            return fileName[^compound.Length..];
        }

        var start = fileName.LastIndexOf('.');
        if (start <= 0 || start == fileName.Length - 1)
        {
            return string.Empty;
        }

        var extension = fileName[(start + 1)..];
        return Encoding.UTF8.GetByteCount(extension) <= 222 && extension.All(character => char.IsLetterOrDigit(character) || character is '_' or '-')
            ? fileName[start..]
            : string.Empty;
    }
}

public sealed record AttachmentContent(Stream Stream, string FileName, string ContentType);
