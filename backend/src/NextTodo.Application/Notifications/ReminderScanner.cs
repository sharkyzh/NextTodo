using NextTodo.Application.Common;
using NextTodo.Application.Persistence;
using NextTodo.Domain;

namespace NextTodo.Application.Notifications;

public interface IReminderScanner
{
    Task<int> ScanDueRemindersAsync(CancellationToken cancellationToken = default);
}

public interface IReminderMail
{
    bool Configured { get; }
    Task SendAsync(Notification reminder, CancellationToken cancellationToken);
}

public sealed class ReminderScanner(
    ITaskStore tasks,
    IWorkspaceStore workspaces,
    INotificationStore notifications,
    IUnitOfWork unitOfWork,
    TimeProvider timeProvider,
    IReminderMail mail) : IReminderScanner
{
    private const int BatchSize = 128;

    public async Task<int> ScanDueRemindersAsync(CancellationToken cancellationToken = default)
    {
        var utcNow = timeProvider.GetUtcNow().UtcDateTime;
        var total = 0;
        while (await tasks.HasDueRemindersAsync(utcNow, cancellationToken))
        {
            var (processed, sent, emails) = await ScanBatchAsync(utcNow, cancellationToken);
            total += sent;
            // Mail is best effort and outside the write transaction. Do not resend on the next scan.
            foreach (var notification in emails)
                await mail.SendAsync(notification, cancellationToken);
            if (processed < BatchSize)
            {
                break;
            }

            unitOfWork.ClearTracking();
        }

        return total;
    }

    private async Task<(int Processed, int Sent, List<Notification> Emails)> ScanBatchAsync(DateTime utcNow, CancellationToken cancellationToken)
    {
        await using var tx = await unitOfWork.BeginWriteAsync(cancellationToken);

        // Recheck under the write lock: another scan or a snooze may have won the race.
        var dueTasks = await tasks.ListDueRemindersForUpdateAsync(utcNow, BatchSize, cancellationToken);

        if (dueTasks.Count == 0)
        {
            return (0, 0, []);
        }

        var recipientCandidates = dueTasks
            .Select(t => new { t.WorkspaceId, UserId = t.AssigneeId ?? t.CreatedByUserId })
            .Distinct()
            .ToList();

        var workspaceIds = recipientCandidates.Select(c => c.WorkspaceId).Distinct().ToList();
        var userIds = recipientCandidates.Select(c => c.UserId).Distinct().ToList();

        var recipientLocales = await workspaces.GetMemberLocalesAsync(workspaceIds, userIds, cancellationToken);

        var sentCount = 0;
        var emails = new List<Notification>();

        foreach (var task in dueTasks)
        {
            var recipientId = task.AssigneeId ?? task.CreatedByUserId;
            if (task.RemindAt <= utcNow) task.ReminderSentAt ??= utcNow;
            if (task.NextRelativeReminderAt <= utcNow)
                task.NextRelativeReminderAt = utcNow == DateTime.MaxValue ? null
                    : RecurrenceSchedule.NextReminder(task, utcNow.AddTicks(1));

            if (recipientLocales.TryGetValue((task.WorkspaceId, recipientId), out var recipientLocale))
            {
                var locale = LocaleHelper.NormalizeStoredLocale(recipientLocale);
                var hasDueAt = task.DueAt is not null;
                var reminder = new Notification
                {
                    Id = Guid.NewGuid(),
                    WorkspaceId = task.WorkspaceId,
                    UserId = recipientId,
                    TaskId = task.Id,
                    Type = NotificationType.ReminderDue,
                    Title = BackendMessages.Truncate(
                        BackendMessages.ReminderTitle(task.Title).In(locale),
                        BackendMessages.MaxNotificationTitleLength,
                        suffix: "…"),
                    Message = BackendMessages.Truncate(
                        BackendMessages.ReminderMessage(task.Title, hasDueAt).In(locale),
                        BackendMessages.MaxNotificationMessageLength),
                    ActorDisplayName = null,
                    TaskTitle = task.Title,
                    HasDueAt = hasDueAt,
                    IsRead = false,
                    CreatedAt = utcNow
                };
                notifications.Add(reminder, task.ProjectId);
                if (task.EmailReminder) emails.Add(reminder);
                sentCount++;
            }
        }

        await unitOfWork.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        return (dueTasks.Count, sentCount, emails);
    }
}
