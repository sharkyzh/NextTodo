using Microsoft.EntityFrameworkCore;
using NextTodo.Application.Common;
using NextTodo.Application.Contracts;
using NextTodo.Domain;

namespace NextTodo.Infrastructure.Persistence;

internal sealed partial class EfNextTodoStore
{
    public async Task<NotificationListResponse> ListNotificationsAsync(
        Guid wid, Guid userId, bool unreadOnly, CancellationToken cancellationToken)
    {
        var baseQuery = _db.Notifications
            .AsNoTracking()
            .Where(n => n.WorkspaceId == wid && n.UserId == userId);

        var unreadCount = await baseQuery.CountAsync(n => !n.IsRead, cancellationToken);

        var itemsQuery = unreadOnly
            ? baseQuery.Where(n => !n.IsRead)
            : baseQuery;

        var items = await itemsQuery
            .OrderByDescending(n => n.CreatedAt)
            .Take(100)
            .ToListAsync(cancellationToken);

        return new NotificationListResponse(items.Select(notification => notification.ToDto()).ToList(), unreadCount);
    }

    public Task<Notification?> FindNotificationForUpdateAsync(
        Guid workspaceId, Guid userId, Guid notificationId, CancellationToken cancellationToken)
        => _db.Notifications.FirstOrDefaultAsync(
            notification => notification.WorkspaceId == workspaceId && notification.UserId == userId && notification.Id == notificationId,
            cancellationToken);

    public Task<List<Notification>> ListUnreadNotificationsForUpdateAsync(
        Guid workspaceId, Guid userId, CancellationToken cancellationToken)
        => _db.Notifications.Where(notification =>
                notification.WorkspaceId == workspaceId && notification.UserId == userId && !notification.IsRead)
            .ToListAsync(cancellationToken);

    public Task<List<Notification>> ListUnreadTaskRemindersForUpdateAsync(
        Guid workspaceId, Guid userId, Guid taskId, CancellationToken cancellationToken)
        => _db.Notifications.Where(notification => notification.WorkspaceId == workspaceId
                && notification.UserId == userId && notification.TaskId == taskId
                && notification.Type == NotificationType.ReminderDue && !notification.IsRead)
            .ToListAsync(cancellationToken);

    public Task DeleteReadNotificationsAsync(Guid workspaceId, Guid userId, CancellationToken cancellationToken)
        => _db.Notifications.Where(notification =>
                notification.WorkspaceId == workspaceId && notification.UserId == userId && notification.IsRead)
            .ExecuteDeleteAsync(cancellationToken);

    public async Task RemoveMemberNotificationsAsync(Guid workspaceId, Guid userId, CancellationToken cancellationToken)
    {
        var notifications = await _db.Notifications
            .Where(notification => notification.WorkspaceId == workspaceId && notification.UserId == userId)
            .ToListAsync(cancellationToken);
        _db.Notifications.RemoveRange(notifications);
    }

    public void Add(Notification notification) => _db.Notifications.Add(notification);
}
