using Microsoft.EntityFrameworkCore;
using NextTodo.Domain;

namespace NextTodo.Infrastructure.Persistence;

public sealed class PushDispatcher(NextTodoDbContext db, PushSender sender, TimeProvider clock)
{
    public async Task DispatchAsync(CancellationToken ct)
    {
        var deliveries = db.Set<PushDelivery>();
        var now = clock.GetUtcNow().UtcDateTime;
        var ids = await deliveries.AsNoTracking().Where(d => d.State == "pending" && d.NextAttemptAt <= now)
            .OrderBy(d => d.NextAttemptAt).ThenBy(d => d.Id).Select(d => d.Id).Take(32).ToListAsync(ct);
        foreach (var id in ids)
        {
            now = clock.GetUtcNow().UtcDateTime;
            // A crashed worker leaves a short lease. No write lock is held during network I/O.
            var pending = deliveries.Where(d => d.Id == id && d.State == "pending");
            var until = now.AddMinutes(1);
            if (await pending.Where(d => d.NextAttemptAt <= now)
                .ExecuteUpdateAsync(s => s.SetProperty(d => d.NextAttemptAt, until), ct) == 0) continue;
            var job = await (from d in pending.AsNoTracking()
                             join c in db.Set<PushChannel>().Include(c => c.AdditionalProjects) on d.ChannelId equals c.Id
                             select new { Delivery = d, Channel = c }).SingleOrDefaultAsync(ct);
            if (job == null) continue;
            var delivery = job.Delivery;
            PushResult? result = null;
            if (job.Channel.Platform == "webhook")
            {
                if (await CanSendWebhookAsync(job.Channel, delivery, ct))
                    result = await sender.SendWebhookAsync(job.Channel, delivery, ct);
            }
            else
            {
                var message = await MessageAsync(job.Channel, delivery, ct);
                if (message != null) result = await sender.SendAsync(job.Channel, message.Text, ct, entities: message.Entities);
            }
            var attempts = delivery.Attempts + (result == null ? 0 : 1);
            var failure = result?.Failure;
            var retry = attempts <= 3 && failure is "network" or "limited";
            var state = result == null ? "skipped" : retry ? "pending" : failure == null ? "sent" : "failed";
            var delay = TimeSpan.FromMinutes(attempts switch { 1 => 1, 2 => 5, _ => 15 });
            if (result?.RetryAfter is { } wait && wait > delay) delay = wait;
            var next = clock.GetUtcNow().UtcDateTime.Add(delay > TimeSpan.FromDays(30) ? TimeSpan.FromDays(30) : delay);
            await pending.Where(d => d.NextAttemptAt == until).ExecuteUpdateAsync(s => s
                .SetProperty(d => d.State, state).SetProperty(d => d.Failure, failure)
                .SetProperty(d => d.WebhookPayload, d => retry ? d.WebhookPayload : null)
                .SetProperty(d => d.Attempts, attempts).SetProperty(d => d.NextAttemptAt, next), ct);
        }
    }

    public Task<int> PruneAsync(CancellationToken ct)
    {
        var cutoff = clock.GetUtcNow().UtcDateTime.AddDays(-30);
        return db.Set<PushDelivery>().Where(d => d.CreatedAt < cutoff).ExecuteDeleteAsync(ct);
    }

    private async Task<bool> CanSendWebhookAsync(PushChannel channel, PushDelivery delivery, CancellationToken ct)
    {
        if (channel.UserId != null || !channel.Subscribes(delivery.Kind) || delivery.WebhookPayload == null) return false;
        // Recheck access without rewriting the event. A later move to or from Trash is a separate action.
        var task = await db.Tasks.IgnoreQueryFilters().Where(t => t.Id == delivery.TaskId &&
                t.WorkspaceId == channel.WorkspaceId && !t.Workspace.Disabled)
            .Select(t => new { t.ProjectId, t.DeletedAt, t.Status, t.AssigneeId, t.CreatedByUserId }).SingleOrDefaultAsync(ct);
        if (task == null || !channel.IncludesProject(task.ProjectId)) return false;
        if (delivery.Kind == "reminder" && (task.DeletedAt != null || task.Status == TodoTaskStatus.Done ||
            (task.AssigneeId ?? task.CreatedByUserId) != delivery.RecipientId)) return false;
        return delivery.RecipientId == null || await db.WorkspaceMembers.AnyAsync(m => m.WorkspaceId == channel.WorkspaceId &&
            m.UserId == delivery.RecipientId && m.User.Status == "active", ct);
    }

    private sealed record TaskMessage(string Text, IReadOnlyList<TelegramEntity>? Entities);

    private async Task<TaskMessage?> MessageAsync(PushChannel channel, PushDelivery delivery, CancellationToken ct)
    {
        if (!channel.Subscribes(delivery.Kind)) return null;
        // Only this move to trash may bypass the active-task filter. Restoring invalidates it.
        var tasks = db.Tasks.AsNoTracking();
        if (delivery.Kind == "deletion")
            tasks = tasks.IgnoreQueryFilters().Where(t => t.DeletedAt == delivery.CreatedAt);
        var task = await tasks.Where(t => t.Id == delivery.TaskId &&
                t.WorkspaceId == channel.WorkspaceId && !t.Workspace.Disabled)
            .Select(t => new { t.Id, t.AssigneeId, t.CreatedByUserId, t.Status, t.ProjectId, t.Title, t.DueAt, t.Priority,
                TeamLocale = t.Workspace.CreatedByUser!.Locale,
                Project = t.Project == null ? null : t.Project.Name,
                Owner = t.Assignee == null ? null : t.Assignee.DisplayName }).SingleOrDefaultAsync(ct);
        if (task == null || !channel.IncludesProject(task.ProjectId)) return null;
        if (delivery.Kind == "deletion" && channel.UserId is Guid subscriber &&
            subscriber != task.CreatedByUserId && subscriber != task.AssigneeId) return null;
        if (delivery.Kind == "statusChange" && channel.UserId is Guid userId &&
            userId != (task.AssigneeId ?? task.CreatedByUserId)) return null;
        if (delivery.Kind is "assignment" or "reminder" && (task.Status == TodoTaskStatus.Done ||
            (delivery.Kind == "assignment" ? task.AssigneeId : task.AssigneeId ?? task.CreatedByUserId) != delivery.RecipientId))
            return null;

        var english = task.TeamLocale == "en";
        if (delivery.RecipientId is Guid recipient)
        {
            var locale = await db.WorkspaceMembers.Where(m => m.WorkspaceId == channel.WorkspaceId &&
                m.UserId == recipient && m.User.Status == "active").Select(m => m.User.Locale).SingleOrDefaultAsync(ct);
            if (locale == null) return null;
            if (channel.UserId != null) english = locale == "en";
            if (delivery.Kind is "comment" or "mention" && await db.Set<CommentPreference>()
                .AnyAsync(p => p.TaskId == task.Id && p.UserId == recipient && p.Muted, ct)) return null;
        }

        var title = delivery.Kind switch
        {
            "creation" => english ? "Task created" : "任务创建",
            "statusChange" => english ? "Task status changed" : "任务状态变更",
            "deletion" => english ? "Task deleted" : "删除任务",
            "assignment" => english ? "Task assigned" : "任务指派",
            "mention" => english ? "Mention in a comment" : "评论提及",
            "comment" => english ? "New comment" : "任务评论",
            _ => english ? "Task reminder" : "任务提醒"
        };
        var telegram = channel.Platform == "telegram";
        List<TelegramEntity>? entities = null;
        var text = $"NextTodo · {title}";
        if (telegram)
        {
            var icon = delivery.Kind switch
            {
                "creation" => "📝",
                "statusChange" when delivery.NewStatus == TodoTaskStatus.Done => "✅",
                "statusChange" when delivery.PreviousStatus == TodoTaskStatus.Done => "↩️",
                "statusChange" => "🔄",
                "deletion" => "🗑️",
                "assignment" => "📌",
                "mention" => "📣",
                "comment" => "💬",
                _ => "⏰"
            };
            text = $"{icon} {title} · NextTodo";
            // Telegram entity offsets and .NET string lengths both count UTF-16 code units.
            entities = [new("bold", icon.Length + 1, title.Length)];
        }
        text += telegram ? "\n\n" : "\n";
        if (channel.Mode == "private" && delivery.Kind == "deletion")
            return new(text + (english ? "A task was moved to Trash." : "任务已移入回收站。"), entities);
        if (channel.Mode == "private")
            return new(text + (english ? "Open NextTodo for details." : "请登录 NextTodo 查看详情。"), entities);
        entities?.Add(new("bold", text.Length, task.Title.Length));
        text += task.Title;
        if (delivery.Kind == "statusChange" && delivery.PreviousStatus is { } previous && delivery.NewStatus is { } next)
        {
            string Label(TodoTaskStatus status) => status switch
            {
                TodoTaskStatus.Todo => english ? "To do" : "待办",
                TodoTaskStatus.InProgress => english ? "In progress" : "进行中",
                TodoTaskStatus.Done => english ? "Done" : "已完成",
                _ => status.ToString()
            };
            text += $"\n{Label(previous)} → {Label(next)}";
        }
        var fields = new List<string>();
        if (task.DueAt is DateTime due)
        {
            var local = TimeZoneInfo.ConvertTime(new DateTimeOffset(DateTime.SpecifyKind(due, DateTimeKind.Utc)), clock.LocalTimeZone);
            fields.Add($"{(telegram ? "📅 " : "")}{(english ? "Due" : "截止")} {local:yyyy-MM-dd HH:mm zzz}");
        }
        if (channel.Mode == "detail")
        {
            if (task.Project != null) fields.Add($"{(telegram ? "📁 " : "")}{(english ? "Project" : "项目")} · {task.Project}");
            if (task.Owner != null) fields.Add($"{(telegram ? "👤 " : "")}{(english ? "Assignee" : "负责人")} · {task.Owner}");
            var priority = english ? task.Priority.ToString() : task.Priority switch
            {
                TaskPriority.Low => "低", TaskPriority.Medium => "中", TaskPriority.High => "高",
                TaskPriority.Urgent => "紧急", _ => "无"
            };
            var marker = task.Priority switch
            {
                TaskPriority.Urgent => "🔴", TaskPriority.High => "🟠", TaskPriority.Medium => "🟡",
                TaskPriority.Low => "🔵", _ => "⚪"
            };
            fields.Add($"{(telegram ? marker + " " : "")}{(english ? "Priority" : "优先级")} · {priority}");
        }
        if (fields.Count > 0) text += (telegram ? "\n\n" : "\n") + string.Join('\n', fields);
        return new(text, entities);
    }
}
