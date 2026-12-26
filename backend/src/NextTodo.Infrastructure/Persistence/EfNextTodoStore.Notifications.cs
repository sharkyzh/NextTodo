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

    public async Task MarkUnreadNotificationsReadAsync(
        Guid workspaceId, Guid userId, DateTime now, Guid? reminderTaskId, CancellationToken cancellationToken)
    {
        var unread = _db.Notifications.Where(n => n.WorkspaceId == workspaceId && n.UserId == userId && !n.IsRead);
        if (reminderTaskId is { } taskId)
        {
            unread = unread.Where(n => n.TaskId == taskId && n.Type == NotificationType.ReminderDue);
            await PendingForTask(workspaceId, taskId).Where(d => d.Kind == "reminder")
                .ExecuteUpdateAsync(s => s.SetProperty(d => d.State, "skipped").SetProperty(d => d.WebhookPayload, (string?)null), cancellationToken);
        }

        await unread.ExecuteUpdateAsync(setters => setters
            .SetProperty(n => n.IsRead, true)
            .SetProperty(n => n.ReadAt, now), cancellationToken);
    }

    public Task DeleteReadNotificationsAsync(Guid workspaceId, Guid userId, CancellationToken cancellationToken)
        => _db.Notifications.Where(notification =>
                notification.WorkspaceId == workspaceId && notification.UserId == userId && notification.IsRead)
            .ExecuteDeleteAsync(cancellationToken);

    public Task RemoveMemberNotificationsAsync(Guid workspaceId, Guid userId, CancellationToken cancellationToken)
        => _db.Notifications.Where(n => n.WorkspaceId == workspaceId && n.UserId == userId)
            .ExecuteDeleteAsync(cancellationToken);

    private IQueryable<PushDelivery> PendingForTask(Guid workspaceId, Guid taskId)
        => _db.Set<PushDelivery>().Where(d => d.TaskId == taskId && d.State == "pending" &&
            _db.Set<PushChannel>().Any(c => c.Id == d.ChannelId && c.WorkspaceId == workspaceId));

    public async Task UnlinkTaskAsync(Guid workspaceId, Guid taskId, CancellationToken cancellationToken)
    {
        await PendingForTask(workspaceId, taskId).Where(d => d.WebhookPayload == null || d.Kind == "reminder")
            .ExecuteUpdateAsync(s => s.SetProperty(d => d.State, "skipped").SetProperty(d => d.WebhookPayload, (string?)null), cancellationToken);
        await _db.Notifications.Where(n => n.WorkspaceId == workspaceId && n.TaskId == taskId)
            .ExecuteUpdateAsync(setters => setters.SetProperty(n => n.TaskId, (Guid?)null), cancellationToken);
    }

    private readonly List<PushEvent> _pushEvents = [];

    public void QueueTaskCreatedPush(TodoTask task)
        => _pushEvents.Add(new PushEvent(task.Id, task.WorkspaceId, task.Id, task.ProjectId,
            task.CreatedAt, "creation", new Dictionary<Guid, string> { [task.CreatedByUserId] = "creation" }));

    public void QueueTaskStatusChangePush(TodoTask task, TodoTaskStatus previousStatus, DateTime now)
        => _pushEvents.Add(new PushEvent(Guid.NewGuid(), task.WorkspaceId, task.Id, task.ProjectId, now, "statusChange",
            new Dictionary<Guid, string> { [task.AssigneeId ?? task.CreatedByUserId] = "statusChange" },
            previousStatus, task.Status));

    public void QueueTaskDeletedPush(TodoTask task, DateTime now)
    {
        var recipients = new Dictionary<Guid, string> { [task.CreatedByUserId] = "deletion" };
        if (task.AssigneeId is Guid assignee) recipients[assignee] = "deletion";
        _pushEvents.Add(new PushEvent(Guid.NewGuid(), task.WorkspaceId, task.Id, task.ProjectId, now,
            "deletion", recipients));
    }

    public void Add(Notification notification, Guid? projectId)
    {
        _db.Notifications.Add(notification);
        if (notification.TaskId is not Guid taskId ||
            notification.Type is not (NotificationType.ReminderDue or NotificationType.TaskAssigned)) return;
        var kind = notification.Type == NotificationType.ReminderDue ? "reminder" : "assignment";
        _pushEvents.Add(new PushEvent(notification.Id, notification.WorkspaceId, taskId, projectId,
            notification.CreatedAt, kind, new Dictionary<Guid, string> { [notification.UserId] = kind }));
    }
}
