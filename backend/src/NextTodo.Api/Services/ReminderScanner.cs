using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using NextTodo.Api.Data;
using NextTodo.Api.Domain;

namespace NextTodo.Api.Services;

public sealed class ReminderOptions
{
    public const string SectionName = "Reminders";

    public bool EnableBackgroundScanner { get; set; } = true;
    public int ScanIntervalSeconds { get; set; } = 15;
}

public interface IReminderScanner
{
    Task<int> ScanDueRemindersAsync(CancellationToken cancellationToken = default);
}

public sealed class ReminderScanner(
    NextTodoDbContext db,
    TimeProvider timeProvider) : IReminderScanner
{
    private const int MaxNotificationTitleLength = 200;

    public async Task<int> ScanDueRemindersAsync(CancellationToken cancellationToken = default)
    {
        var utcNow = timeProvider.GetUtcNow().UtcDateTime;

        await using var tx = await SqliteTransactionHelper.BeginImmediateAsync(db, cancellationToken);

        var dueTasks = await db.Tasks
            .Where(t => t.Status != TodoTaskStatus.Done
                && t.RemindAt != null
                && t.RemindAt <= utcNow
                && t.ReminderSentAt == null)
            .ToListAsync(cancellationToken);

        if (dueTasks.Count == 0)
        {
            return 0;
        }

        var recipientCandidates = dueTasks
            .Select(t => new { t.WorkspaceId, UserId = t.AssigneeId ?? t.CreatedByUserId })
            .Distinct()
            .ToList();

        var workspaceIds = recipientCandidates.Select(c => c.WorkspaceId).Distinct().ToList();
        var userIds = recipientCandidates.Select(c => c.UserId).Distinct().ToList();

        var validMemberships = await db.WorkspaceMembers
            .AsNoTracking()
            .Where(m => workspaceIds.Contains(m.WorkspaceId) && userIds.Contains(m.UserId))
            .Select(m => new { m.WorkspaceId, m.UserId })
            .ToListAsync(cancellationToken);

        var validMembershipSet = validMemberships
            .Select(m => (m.WorkspaceId, m.UserId))
            .ToHashSet();

        var sentCount = 0;

        foreach (var task in dueTasks)
        {
            var recipientId = task.AssigneeId ?? task.CreatedByUserId;
            task.ReminderSentAt = utcNow;

            if (validMembershipSet.Contains((task.WorkspaceId, recipientId)))
            {
                db.Notifications.Add(new Notification
                {
                    Id = Guid.NewGuid(),
                    WorkspaceId = task.WorkspaceId,
                    UserId = recipientId,
                    TaskId = task.Id,
                    Type = NotificationType.ReminderDue,
                    Title = BuildReminderTitle(task.Title),
                    Message = task.DueAt is not null
                        ? $"Reminder due for \"{task.Title}\"."
                        : $"Time to check \"{task.Title}\".",
                    IsRead = false,
                    CreatedAt = utcNow
                });
                sentCount++;
            }
        }

        await db.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        return sentCount;
    }

    private static string BuildReminderTitle(string taskTitle)
    {
        var fullTitle = $"Reminder: {taskTitle}";
        if (fullTitle.Length <= MaxNotificationTitleLength)
        {
            return fullTitle;
        }

        var cutLength = MaxNotificationTitleLength - 1;
        if (cutLength > 0 && char.IsHighSurrogate(fullTitle[cutLength - 1]))
        {
            cutLength--;
        }

        return string.Concat(fullTitle.AsSpan(0, cutLength), "…");
    }
}

public sealed class ReminderScannerService(
    IServiceScopeFactory scopeFactory,
    IOptions<ReminderOptions> options,
    ILogger<ReminderScannerService> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var cfg = options.Value;
        if (!cfg.EnableBackgroundScanner)
        {
            logger.LogInformation("Background reminder scanner is disabled via configuration.");
            return;
        }

        var intervalSeconds = Math.Max(1, cfg.ScanIntervalSeconds);

        await RunScanSafelyAsync(stoppingToken);

        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(intervalSeconds));
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                if (!await timer.WaitForNextTickAsync(stoppingToken))
                {
                    break;
                }
            }
            catch (OperationCanceledException)
            {
                break;
            }

            await RunScanSafelyAsync(stoppingToken);
        }
    }

    private async Task RunScanSafelyAsync(CancellationToken stoppingToken)
    {
        try
        {
            using var scope = scopeFactory.CreateScope();
            var scanner = scope.ServiceProvider.GetRequiredService<IReminderScanner>();
            var count = await scanner.ScanDueRemindersAsync(stoppingToken);
            if (count > 0)
            {
                logger.LogInformation("Dispatched {Count} due task reminder notification(s).", count);
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            // Normal shutdown.
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Error while scanning due task reminders.");
        }
    }
}
