using NextTodo.Domain;

namespace NextTodo.Application.Persistence;

public sealed record TaskListFilter(
    Guid WorkspaceId,
    SmartView? View,
    Guid? ProjectId,
    Guid? TagId,
    Guid? AssigneeId,
    bool UnassignedOnly,
    TodoTaskStatus? Status,
    TaskPriority? Priority,
    string? SearchTerm,
    DateTime UtcNow,
    DateTime LocalTomorrowStartUtc,
    DateTime? DueFromUtc,
    DateTime? DueBeforeUtc,
    bool IncludeCompleted,
    bool IncludeArchived,
    int? Limit);

public interface ITaskStore
{
    Task<List<TodoTask>> ListTasksAsync(TaskListFilter filter, CancellationToken cancellationToken);
    Task<TodoTask?> FindTaskAsync(Guid workspaceId, Guid taskId, CancellationToken cancellationToken);
    Task<TodoTask> GetSavedTaskAsync(Guid workspaceId, Guid taskId, CancellationToken cancellationToken);
    Task<TodoTask?> FindTaskForUpdateAsync(Guid workspaceId, Guid taskId, CancellationToken cancellationToken);
    Task<TodoTask?> FindTaskGraphForUpdateAsync(Guid workspaceId, Guid taskId, CancellationToken cancellationToken);
    Task<int> GetInitialTaskPositionAsync(Guid workspaceId, TodoTaskStatus status, Guid? excludedTaskId, CancellationToken cancellationToken);
    Task<List<TodoTask>> ListTasksByIdAsync(Guid workspaceId, IReadOnlyCollection<Guid> taskIds, CancellationToken cancellationToken);
    Task<List<TodoTask>> ListTasksByIdForUpdateAsync(Guid workspaceId, IReadOnlyCollection<Guid> taskIds, CancellationToken cancellationToken);
    Task<List<TodoTask>> ListRemainingTasksForUpdateAsync(
        Guid workspaceId, TodoTaskStatus status, IReadOnlyCollection<Guid> excludedTaskIds, CancellationToken cancellationToken);
    Task UnassignMemberTasksAsync(Guid workspaceId, Guid userId, DateTime now, CancellationToken cancellationToken);
    Task MoveProjectTasksToInboxAsync(Guid workspaceId, Guid projectId, DateTime now, CancellationToken cancellationToken);
    Task<bool> HasDueRemindersAsync(DateTime utcNow, CancellationToken cancellationToken);
    Task<List<TodoTask>> ListDueRemindersForUpdateAsync(DateTime utcNow, int limit, CancellationToken cancellationToken);
    void Add(TodoTask task);
    void RecordActivity(Guid userId, DateTime now);
    void Add(TaskTag link);
    void Remove(TaskTag link);
}

public interface ISubtaskStore
{
    Task<Subtask?> FindSubtaskForUpdateAsync(Guid taskId, Guid subtaskId, CancellationToken cancellationToken);
    Task<int?> GetMaxSubtaskPositionAsync(Guid taskId, CancellationToken cancellationToken);
    Task<List<Subtask>> ListSubtasksForUpdateAsync(Guid taskId, CancellationToken cancellationToken);
    void Add(Subtask subtask);
    void Remove(Subtask subtask);
}
