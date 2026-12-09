using NextTodo.Domain;

namespace NextTodo.Application.Persistence;

public interface ITaskAttachmentStore
{
    Task<Guid?> FindTaskCreatorAsync(Guid workspaceId, Guid taskId, CancellationToken cancellationToken);
    Task<List<TaskAttachment>> ListAsync(Guid taskId, CancellationToken cancellationToken);
    Task<TaskAttachment?> FindAsync(Guid taskId, Guid attachmentId, CancellationToken cancellationToken);
    Task<int> CountAsync(Guid taskId, CancellationToken cancellationToken);
    void Add(TaskAttachment attachment);
    void Remove(TaskAttachment attachment);
}

public interface IAttachmentFileStore
{
    Task<StagedAttachment> StageAsync(Guid id, Stream content, CancellationToken cancellationToken);
    void Publish(Guid id, string storagePath);
    Stream? OpenRead(string storagePath);
    void TryDelete(string storagePath);
    void TryDeleteStaged(Guid id);
}

public sealed record StagedAttachment(long SizeBytes, string? PreviewContentType);
