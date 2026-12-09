using NextTodo.Application.Contracts;
using NextTodo.Domain;

namespace NextTodo.Application.Persistence;

public interface INotificationStore
{
    Task<NotificationListResponse> ListNotificationsAsync(
        Guid workspaceId, Guid userId, bool unreadOnly, CancellationToken cancellationToken);
    Task<Notification?> FindNotificationForUpdateAsync(
        Guid workspaceId, Guid userId, Guid notificationId, CancellationToken cancellationToken);
    Task<List<Notification>> ListUnreadNotificationsForUpdateAsync(
        Guid workspaceId, Guid userId, CancellationToken cancellationToken);
    Task<List<Notification>> ListUnreadTaskRemindersForUpdateAsync(
        Guid workspaceId, Guid userId, Guid taskId, CancellationToken cancellationToken);
    Task DeleteReadNotificationsAsync(Guid workspaceId, Guid userId, CancellationToken cancellationToken);
    Task RemoveMemberNotificationsAsync(Guid workspaceId, Guid userId, CancellationToken cancellationToken);
    void Add(Notification notification);
}
