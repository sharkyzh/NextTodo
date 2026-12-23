using NextTodo.Application.Contracts;
using NextTodo.Domain;

namespace NextTodo.Application.Persistence;

public interface INotificationStore
{
    Task<NotificationListResponse> ListNotificationsAsync(
        Guid workspaceId, Guid userId, bool unreadOnly, CancellationToken cancellationToken);
    Task<Notification?> FindNotificationForUpdateAsync(
        Guid workspaceId, Guid userId, Guid notificationId, CancellationToken cancellationToken);
    Task MarkUnreadNotificationsReadAsync(
        Guid workspaceId, Guid userId, DateTime now, Guid? reminderTaskId, CancellationToken cancellationToken);
    Task DeleteReadNotificationsAsync(Guid workspaceId, Guid userId, CancellationToken cancellationToken);
    Task RemoveMemberNotificationsAsync(Guid workspaceId, Guid userId, CancellationToken cancellationToken);
    Task UnlinkTaskAsync(Guid workspaceId, Guid taskId, CancellationToken cancellationToken);
    void Add(Notification notification, Guid? projectId);
    void QueueTaskCreatedPush(TodoTask task);
    void QueueTaskStatusChangePush(TodoTask task, TodoTaskStatus previousStatus, DateTime now);
    void QueueTaskDeletedPush(TodoTask task, DateTime now);
}
