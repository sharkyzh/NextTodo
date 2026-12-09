using Microsoft.EntityFrameworkCore;
using NextTodo.Domain;

namespace NextTodo.Infrastructure.Persistence;

internal sealed partial class EfNextTodoStore
{
    public Task<Guid?> FindTaskCreatorAsync(Guid workspaceId, Guid taskId, CancellationToken ct)
        => _db.Tasks.Where(task => task.WorkspaceId == workspaceId && task.Id == taskId)
            .Select(task => (Guid?)task.CreatedByUserId).FirstOrDefaultAsync(ct);

    public Task<List<TaskAttachment>> ListAsync(Guid taskId, CancellationToken ct)
        => _db.TaskAttachments.AsNoTracking().Where(attachment => attachment.TaskId == taskId)
            .OrderBy(attachment => attachment.CreatedAt).ThenBy(attachment => attachment.Id).ToListAsync(ct);

    public Task<TaskAttachment?> FindAsync(Guid taskId, Guid attachmentId, CancellationToken ct)
        => _db.TaskAttachments.AsNoTracking().FirstOrDefaultAsync(
            attachment => attachment.TaskId == taskId && attachment.Id == attachmentId, ct);

    public Task<int> CountAsync(Guid taskId, CancellationToken ct)
        => _db.TaskAttachments.CountAsync(attachment => attachment.TaskId == taskId, ct);

    public void Add(TaskAttachment attachment) => _db.TaskAttachments.Add(attachment);
    public void Remove(TaskAttachment attachment) => _db.TaskAttachments.Remove(attachment);
}
