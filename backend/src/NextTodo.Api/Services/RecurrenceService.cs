using Microsoft.EntityFrameworkCore;
using NextTodo.Api.Data;
using NextTodo.Api.Domain;

namespace NextTodo.Api.Services;

public sealed class RecurrenceService(NextTodoDbContext db)
{
    public async Task<TodoTask?> TrySpawnNextOccurrenceAsync(
        TodoTask completedTask,
        DateTime utcNow,
        CancellationToken cancellationToken = default)
    {
        if (completedTask.RecurrenceRule == RecurrenceRule.None
            || completedTask.RecurrenceSpawnedTaskId is not null)
        {
            return null;
        }

        var interval = Math.Max(1, completedTask.RecurrenceInterval);
        var baseDueAt = completedTask.DueAt ?? utcNow;
        var nextDueAt = AdvanceDate(baseDueAt, completedTask.RecurrenceRule, interval);

        if (completedTask.RecurrenceEndAt is not null && nextDueAt > completedTask.RecurrenceEndAt.Value)
        {
            return null;
        }

        DateTime? nextRemindAt = null;
        if (completedTask.RemindAt is not null)
        {
            nextRemindAt = completedTask.DueAt is not null
                ? DateTime.SpecifyKind(nextDueAt + (completedTask.RemindAt.Value - completedTask.DueAt.Value), DateTimeKind.Utc)
                : AdvanceDate(completedTask.RemindAt.Value, completedTask.RecurrenceRule, interval);
        }

        var maxTodoPosition = await db.Tasks
            .Where(t => t.WorkspaceId == completedTask.WorkspaceId && t.Status == TodoTaskStatus.Todo)
            .Select(t => (int?)t.Position)
            .MaxAsync(cancellationToken);

        var spawned = new TodoTask
        {
            Id = Guid.NewGuid(),
            WorkspaceId = completedTask.WorkspaceId,
            ProjectId = completedTask.ProjectId,
            Title = completedTask.Title,
            Description = completedTask.Description,
            Status = TodoTaskStatus.Todo,
            Priority = completedTask.Priority,
            Position = (maxTodoPosition ?? -1) + 1,
            DueAt = nextDueAt,
            RemindAt = nextRemindAt,
            ReminderSentAt = null,
            RecurrenceRule = completedTask.RecurrenceRule,
            RecurrenceInterval = interval,
            RecurrenceEndAt = completedTask.RecurrenceEndAt,
            RecurrenceSpawnedTaskId = null,
            AssigneeId = completedTask.AssigneeId,
            CreatedByUserId = completedTask.CreatedByUserId,
            CompletedAt = null,
            CreatedAt = utcNow,
            UpdatedAt = utcNow
        };

        foreach (var tagLink in completedTask.TaskTags)
        {
            spawned.TaskTags.Add(new TaskTag
            {
                TaskId = spawned.Id,
                TagId = tagLink.TagId
            });
        }

        var orderedSubtasks = completedTask.Subtasks
            .OrderBy(s => s.Position)
            .ThenBy(s => s.CreatedAt)
            .ToList();

        for (var i = 0; i < orderedSubtasks.Count; i++)
        {
            spawned.Subtasks.Add(new Subtask
            {
                Id = Guid.NewGuid(),
                TaskId = spawned.Id,
                Title = orderedSubtasks[i].Title,
                IsCompleted = false,
                Position = i,
                CreatedAt = utcNow
            });
        }

        completedTask.RecurrenceSpawnedTaskId = spawned.Id;
        db.Tasks.Add(spawned);

        return spawned;
    }

    public static DateTime AdvanceDate(DateTime dateUtc, RecurrenceRule rule, int interval)
    {
        var normalized = dateUtc.Kind == DateTimeKind.Utc ? dateUtc : dateUtc.ToUniversalTime();
        var next = rule switch
        {
            RecurrenceRule.Daily => normalized.AddDays(interval),
            RecurrenceRule.Weekly => normalized.AddDays(7 * interval),
            RecurrenceRule.Monthly => normalized.AddMonths(interval),
            _ => normalized
        };
        return DateTime.SpecifyKind(next, DateTimeKind.Utc);
    }
}
