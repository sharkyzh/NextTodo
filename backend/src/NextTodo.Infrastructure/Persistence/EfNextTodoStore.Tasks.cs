using Microsoft.EntityFrameworkCore;
using NextTodo.Application.Persistence;
using NextTodo.Domain;

namespace NextTodo.Infrastructure.Persistence;

internal sealed partial class EfNextTodoStore
{
    public async Task<List<TodoTask>> ListTasksAsync(TaskListFilter filter, CancellationToken cancellationToken)
    {
        var query = WithTaskGraph(_db.Tasks.AsNoTracking()).Where(task => task.WorkspaceId == filter.WorkspaceId);

        if (filter.DueFromUtc is { } dueFrom)
        {
            query = query.Where(task => task.DueAt >= dueFrom);
        }

        if (filter.DueBeforeUtc is { } dueBefore)
        {
            query = query.Where(task => task.DueAt < dueBefore);
        }

        query = filter.View switch
        {
            SmartView.Inbox => query.Where(t => t.ProjectId == null),
            SmartView.Today => query.Where(t => t.DueAt != null && t.DueAt < filter.LocalTomorrowStartUtc),
            SmartView.Upcoming => query.Where(t => t.DueAt != null && t.DueAt >= filter.LocalTomorrowStartUtc),
            SmartView.Completed => FilterByArchiveStatus(query, filter.UtcNow, archived: false)
                .Where(t => t.Status == TodoTaskStatus.Done),
            SmartView.Archived => FilterByArchiveStatus(query, filter.UtcNow, archived: true),
            _ => query
        };

        if (filter.View is not (SmartView.Completed or SmartView.Archived))
        {
            if (filter.Status is null && !filter.IncludeCompleted)
            {
                query = query.Where(t => t.Status != TodoTaskStatus.Done);
            }

            else if (!filter.IncludeArchived)
            {
                query = FilterByArchiveStatus(query, filter.UtcNow, archived: false);
            }
        }

        if (filter.ProjectId is not null)
        {
            query = query.Where(t => t.ProjectId == filter.ProjectId.Value);
        }

        if (filter.TagId is not null)
        {
            query = query.Where(t => t.TaskTags.Any(tt => tt.TagId == filter.TagId.Value));
        }

        if (filter.UnassignedOnly)
        {
            query = query.Where(t => t.AssigneeId == null);
        }
        else if (filter.AssigneeId is not null)
        {
            query = query.Where(t => t.AssigneeId == filter.AssigneeId.Value);
        }

        if (filter.Status is not null)
        {
            query = query.Where(t => t.Status == filter.Status.Value);
        }

        if (filter.Priority is not null)
        {
            query = query.Where(t => t.Priority == filter.Priority.Value);
        }

        var searchTerm = filter.SearchTerm;
        if (!string.IsNullOrEmpty(searchTerm))
        {
            if (searchTerm.ToUpperInvariant() == searchTerm.ToLowerInvariant())
            {
                query = query.Where(t => t.Title.Contains(searchTerm)
                    || t.Description.Contains(searchTerm)
                    || t.Subtasks.Any(s => s.Title.Contains(searchTerm)));
            }
            else if (IsAscii(searchTerm))
            {
                var lowered = searchTerm.ToLowerInvariant();
                query = query.Where(t =>
                    t.Title.ToLower().Contains(lowered)
                    || t.Description.ToLower().Contains(lowered)
                    || t.Subtasks.Any(s => s.Title.ToLower().Contains(lowered)));
            }
            else
            {
                query = query.Where(t => NextTodoDbContext.ContainsIgnoreCase(t.Title, searchTerm)
                    || NextTodoDbContext.ContainsIgnoreCase(t.Description, searchTerm)
                    || t.Subtasks.Any(s => NextTodoDbContext.ContainsIgnoreCase(s.Title, searchTerm)));
            }
        }

        var ordered = filter.View switch
        {
            SmartView.Completed or SmartView.Archived => query
                .OrderByDescending(t => t.CompletedAt)
                .ThenByDescending(t => t.UpdatedAt),
            SmartView.Upcoming => query
                .OrderBy(t => t.DueAt)
                .ThenBy(t => t.Status == TodoTaskStatus.InProgress ? 0 : t.Status == TodoTaskStatus.Todo ? 1 : 2)
                .ThenBy(t => t.Position)
                .ThenBy(t => t.CreatedAt),
            _ => OrderTaskList(query)
        };

        query = ordered.ThenBy(t => t.Id);
        if (filter.Limit is { } limit)
        {
            query = query.Take(limit);
        }

        return await query.ToListAsync(cancellationToken);
    }

    private static IOrderedQueryable<TodoTask> OrderTaskList(IQueryable<TodoTask> query)
        => query.OrderBy(t => t.Status == TodoTaskStatus.InProgress ? 0 : t.Status == TodoTaskStatus.Todo ? 1 : 2)
            .ThenBy(t => t.Position)
            .ThenByDescending(t => t.Status == TodoTaskStatus.Todo ? t.CreatedAt : (DateTime?)null)
            .ThenBy(t => t.CreatedAt);

    private static IQueryable<TodoTask> FilterByArchiveStatus(IQueryable<TodoTask> query, DateTime utcNow, bool archived)
    {
        var cutoffUtc = utcNow.AddDays(-TodoTask.AutoArchiveAfterDays);
        return archived
            ? query.Where(t => t.Status == TodoTaskStatus.Done
                && (t.ManuallyArchivedAt != null || t.CompletedAt <= cutoffUtc))
            : query.Where(t => t.Status != TodoTaskStatus.Done
                || (t.ManuallyArchivedAt == null && (t.CompletedAt == null || t.CompletedAt > cutoffUtc)));
    }

    public Task<TodoTask?> FindTaskAsync(Guid workspaceId, Guid taskId, CancellationToken cancellationToken)
        => WithTaskGraph(_db.Tasks.AsNoTracking())
            .FirstOrDefaultAsync(task => task.WorkspaceId == workspaceId && task.Id == taskId, cancellationToken);

    public Task<TodoTask> GetSavedTaskAsync(Guid workspaceId, Guid taskId, CancellationToken cancellationToken)
        => WithTaskGraph(_db.Tasks.AsNoTracking())
            .FirstAsync(task => task.WorkspaceId == workspaceId && task.Id == taskId, cancellationToken);

    public Task<TodoTask?> FindTaskForUpdateAsync(Guid workspaceId, Guid taskId, CancellationToken cancellationToken)
        => _db.Tasks.FirstOrDefaultAsync(task => task.WorkspaceId == workspaceId && task.Id == taskId, cancellationToken);

    public Task<TodoTask?> FindTaskGraphForUpdateAsync(Guid workspaceId, Guid taskId, CancellationToken cancellationToken)
        => WithTaskGraph(_db.Tasks)
            .FirstOrDefaultAsync(task => task.WorkspaceId == workspaceId && task.Id == taskId, cancellationToken);

    public async Task<int> GetInitialTaskPositionAsync(
        Guid workspaceId, TodoTaskStatus status, Guid? excludedTaskId, CancellationToken cancellationToken)
    {
        // New todos share the first position until a drag assigns explicit positions.
        if (status == TodoTaskStatus.Todo) return 0;

        var max = await _db.Tasks.Where(task => task.WorkspaceId == workspaceId && task.Status == status && task.Id != excludedTaskId)
            .Select(task => (int?)task.Position).MaxAsync(cancellationToken);
        return (max ?? -1) + 1;
    }

    public Task<List<TodoTask>> ListTasksByIdAsync(
        Guid workspaceId, IReadOnlyCollection<Guid> taskIds, CancellationToken cancellationToken)
        => WithTaskGraph(_db.Tasks.AsNoTracking())
            .Where(task => task.WorkspaceId == workspaceId && taskIds.Contains(task.Id)).ToListAsync(cancellationToken);

    public Task<List<TodoTask>> ListTasksByIdForUpdateAsync(
        Guid workspaceId, IReadOnlyCollection<Guid> taskIds, CancellationToken cancellationToken)
        => WithTaskGraph(_db.Tasks)
            .Where(task => task.WorkspaceId == workspaceId && taskIds.Contains(task.Id)).ToListAsync(cancellationToken);

    public Task<List<TodoTask>> ListRemainingTasksForUpdateAsync(
        Guid workspaceId, TodoTaskStatus status, IReadOnlyCollection<Guid> excludedTaskIds, CancellationToken cancellationToken)
        => OrderTaskList(_db.Tasks.Where(task => task.WorkspaceId == workspaceId
                && task.Status == status && !excludedTaskIds.Contains(task.Id)))
            .ThenBy(task => task.Id).ToListAsync(cancellationToken);

    public Task UnassignMemberTasksAsync(Guid workspaceId, Guid userId, DateTime now, CancellationToken cancellationToken)
        => _db.Tasks.IgnoreQueryFilters().Where(task => task.WorkspaceId == workspaceId && task.AssigneeId == userId)
            .ExecuteUpdateAsync(setters => setters
                .SetProperty(t => t.AssigneeId, (Guid?)null)
                .SetProperty(t => t.EmailReminder, false)
                .SetProperty(t => t.UpdatedAt, now), cancellationToken);

    public Task MoveProjectTasksToInboxAsync(Guid workspaceId, Guid projectId, DateTime now, CancellationToken cancellationToken)
        => _db.Tasks.IgnoreQueryFilters().Where(task => task.WorkspaceId == workspaceId && task.ProjectId == projectId)
            .ExecuteUpdateAsync(setters => setters
                .SetProperty(t => t.ProjectId, (Guid?)null)
                .SetProperty(t => t.UpdatedAt, now), cancellationToken);

    private IQueryable<TodoTask> DueReminders(DateTime utcNow)
        => _db.Tasks.Where(task => task.Status != TodoTaskStatus.Done
                && ((task.RemindAt <= utcNow && task.ReminderSentAt == null)
                    || task.NextRelativeReminderAt <= utcNow));

    public Task<bool> HasDueRemindersAsync(DateTime utcNow, CancellationToken cancellationToken)
        => DueReminders(utcNow).AnyAsync(cancellationToken);

    public Task<List<TodoTask>> ListDueRemindersForUpdateAsync(DateTime utcNow, int limit, CancellationToken cancellationToken)
        => DueReminders(utcNow).OrderBy(task => task.RemindAt).ThenBy(task => task.Id)
            .Take(limit).ToListAsync(cancellationToken);

    public Task<Subtask?> FindSubtaskForUpdateAsync(Guid taskId, Guid subtaskId, CancellationToken cancellationToken)
        => _db.Subtasks.FirstOrDefaultAsync(subtask => subtask.TaskId == taskId && subtask.Id == subtaskId, cancellationToken);

    public Task<int?> GetMaxSubtaskPositionAsync(Guid taskId, CancellationToken cancellationToken)
        => _db.Subtasks.Where(subtask => subtask.TaskId == taskId)
            .Select(subtask => (int?)subtask.Position).MaxAsync(cancellationToken);

    public Task<List<Subtask>> ListSubtasksForUpdateAsync(Guid taskId, CancellationToken cancellationToken)
        => _db.Subtasks.Where(subtask => subtask.TaskId == taskId)
            .OrderBy(subtask => subtask.Position).ThenBy(subtask => subtask.CreatedAt).ToListAsync(cancellationToken);

    public void Add(TodoTask task) => _db.Tasks.Add(task);
    public void RecordActivity(Guid userId, DateTime now) => TaskCollaboration.RecordActivity(_db, userId, now);
    public void Add(TaskTag link) => _db.TaskTags.Add(link);
    public void Remove(TaskTag link) => _db.TaskTags.Remove(link);
    public void Add(Subtask subtask) => _db.Subtasks.Add(subtask);
    public void Remove(Subtask subtask) => _db.Subtasks.Remove(subtask);

    private static IQueryable<TodoTask> WithTaskGraph(IQueryable<TodoTask> query)
        => query.AsSplitQuery()
            .Include(task => task.Assignee)
            .Include(task => task.Subtasks)
            .Include(task => task.TaskTags)
                .ThenInclude(link => link.Tag);

    private static bool IsAscii(string text)
    {
        foreach (var ch in text)
        {
            if (ch > 127)
            {
                return false;
            }
        }

        return true;
    }
}
