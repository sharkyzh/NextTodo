using NextTodo.Application.Common;
using NextTodo.Application.Contracts;
using NextTodo.Application.Persistence;
using NextTodo.Application.Workspaces;

namespace NextTodo.Application.Notifications;

public sealed class NotificationUseCases(
    INotificationStore notifications,
    WorkspaceAccessService access,
    IUnitOfWork unitOfWork,
    TimeProvider timeProvider)
{
    public async Task<NotificationListResponse> ListAsync(
        Guid userId,
        Guid wid,
        bool unreadOnly,
        CancellationToken cancellationToken)
    {
        await access.RequireMembershipAsync(wid, userId, cancellationToken);

        return await notifications.ListNotificationsAsync(wid, userId, unreadOnly, cancellationToken);
    }

    public async Task<NotificationDto> MarkReadAsync(
        Guid userId,
        Guid wid,
        Guid nid,
        CancellationToken cancellationToken)
    {
        await access.RequireMembershipAsync(wid, userId, cancellationToken);

        var notification = await notifications.FindNotificationForUpdateAsync(wid, userId, nid, cancellationToken)
            ?? throw UseCaseException.NotFound("NOTIFICATION_NOT_FOUND", BackendMessages.NotificationNotFound);

        if (!notification.IsRead)
        {
            notification.IsRead = true;
            notification.ReadAt = timeProvider.GetUtcNow().UtcDateTime;
            await unitOfWork.SaveChangesAsync(cancellationToken);
        }

        return notification.ToDto();
    }

    public async Task MarkAllReadAsync(
        Guid userId,
        Guid wid,
        CancellationToken cancellationToken)
    {
        await access.RequireMembershipAsync(wid, userId, cancellationToken);

        var now = timeProvider.GetUtcNow().UtcDateTime;
        var unread = await notifications.ListUnreadNotificationsForUpdateAsync(wid, userId, cancellationToken);

        if (unread.Count > 0)
        {
            foreach (var notification in unread)
            {
                notification.IsRead = true;
                notification.ReadAt = now;
            }

            await unitOfWork.SaveChangesAsync(cancellationToken);
        }
    }

    public async Task ClearReadAsync(Guid userId, Guid wid, CancellationToken cancellationToken)
    {
        await access.RequireMembershipAsync(wid, userId, cancellationToken);
        await notifications.DeleteReadNotificationsAsync(wid, userId, cancellationToken);
    }
}
