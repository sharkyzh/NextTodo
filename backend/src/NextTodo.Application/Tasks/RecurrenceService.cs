using NextTodo.Application.Common;
using NextTodo.Application.Persistence;
using NextTodo.Domain;

namespace NextTodo.Application.Tasks;

public sealed class RecurrenceService(ITaskStore tasks)
{
    public static void SkipOccurrence(TodoTask task, DateTime utcNow)
    {
        var schedule = RecurrenceSchedule.Next(task, utcNow)
            ?? throw UseCaseException.ValidationField("skipOccurrence",
                new("没有可跳转的下次日程。", "There is no next occurrence to advance to."));
        ApplySchedule(task, task, schedule, utcNow);
        // A late skip can land after the next absolute alarm. Never send that alarm retroactively.
        if (task.RemindAt <= utcNow) task.ReminderSentAt = utcNow;
    }

    private static void ApplySchedule(TodoTask source, TodoTask target,
        (DateTime DueAt, DateTime? RemindAt, int Interval) schedule, DateTime utcNow)
    {
        // Read the old anchor before overwriting it during an in-place skip.
        if (source.PlannedStartAt is { } start && source.PlannedEndAt is { } end)
        {
            var shift = schedule.DueAt - (source.DueAt ?? start);
            var valid = shift >= DateTime.MinValue - start && shift <= DateTime.MaxValue - end;
            target.PlannedStartAt = valid ? start + shift : null;
            target.PlannedEndAt = valid ? end + shift : null;
        }
        target.DueAt = schedule.DueAt;
        target.RemindAt = schedule.RemindAt;
        target.ReminderSentAt = null;
        target.RecurrenceInterval = schedule.Interval;
        target.RecurrenceRemaining = source.RecurrenceRemaining - 1;
        target.NextRelativeReminderAt = RecurrenceSchedule.NextReminder(target, utcNow);
    }

    public async Task<TodoTask?> TrySpawnNextOccurrenceAsync(
        TodoTask completedTask,
        DateTime utcNow,
        CancellationToken cancellationToken = default)
    {
        var schedule = RecurrenceSchedule.Next(completedTask, utcNow);
        if (schedule is null)
        {
            return null;
        }

        var maxTodoPosition = await tasks.GetMaxTaskPositionAsync(
            completedTask.WorkspaceId, TodoTaskStatus.Todo, excludedTaskId: null, cancellationToken);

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
            RecurrenceWeekdays = completedTask.RecurrenceWeekdays,
            RecurrenceTimeZone = completedTask.RecurrenceTimeZone,
            RepeatFromCompletion = completedTask.RepeatFromCompletion,
            ReminderOffsets = completedTask.ReminderOffsets,
            EmailReminder = completedTask.EmailReminder,
            RecurrenceRule = completedTask.RecurrenceRule,
            RecurrenceEndAt = completedTask.RecurrenceEndAt,
            RecurrenceSpawnedTaskId = null,
            AssigneeId = completedTask.AssigneeId,
            CreatedByUserId = completedTask.CreatedByUserId,
            CompletedAt = null,
            CreatedAt = utcNow,
            UpdatedAt = utcNow
        };

        ApplySchedule(completedTask, spawned, schedule.Value, utcNow);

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
        tasks.Add(spawned);

        return spawned;
    }
}
