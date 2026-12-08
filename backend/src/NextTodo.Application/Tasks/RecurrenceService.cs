using NextTodo.Application.Persistence;
using NextTodo.Domain;

namespace NextTodo.Application.Tasks;

public sealed class RecurrenceService(ITaskStore tasks)
{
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

        var (nextDueAt, nextRemindAt, interval) = schedule.Value;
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
        tasks.Add(spawned);

        return spawned;
    }
}
