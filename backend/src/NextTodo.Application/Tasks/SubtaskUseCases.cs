using NextTodo.Application.Common;
using NextTodo.Application.Contracts;
using NextTodo.Application.Persistence;
using NextTodo.Application.Workspaces;
using NextTodo.Domain;

namespace NextTodo.Application.Tasks;

public sealed class SubtaskUseCases(
    ITaskStore tasks,
    ISubtaskStore subtasks,
    WorkspaceAccessService access,
    IUnitOfWork unitOfWork,
    TimeProvider timeProvider)
{
    public async Task<SubtaskDto> CreateAsync(
        Guid userId,
        Guid wid,
        Guid tid,
        CreateSubtaskRequest request,
        CancellationToken cancellationToken)
    {
        await access.RequireMembershipAsync(wid, userId, cancellationToken);

        var title = request.Title?.Trim() ?? string.Empty;
        if (string.IsNullOrWhiteSpace(title) || title.Length > 200)
        {
            throw UseCaseException.ValidationField("title", BackendMessages.SubtaskTitleRequired);
        }

        await using var tx = await unitOfWork.BeginWriteAsync(cancellationToken);

        var task = await tasks.FindTaskForUpdateAsync(wid, tid, cancellationToken)
            ?? throw UseCaseException.NotFound("TASK_NOT_FOUND", BackendMessages.TaskNotFound);

        var maxPosition = await subtasks.GetMaxSubtaskPositionAsync(tid, cancellationToken);

        var now = timeProvider.GetUtcNow().UtcDateTime;
        var subtask = new Subtask
        {
            Id = Guid.NewGuid(),
            TaskId = tid,
            Title = title,
            IsCompleted = false,
            Position = (maxPosition ?? -1) + 1,
            CreatedAt = now
        };

        task.UpdatedAt = now;
        subtasks.Add(subtask);
        await unitOfWork.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        return subtask.ToDto();
    }

    public async Task<SubtaskDto> UpdateAsync(
        Guid userId,
        Guid wid,
        Guid tid,
        Guid sid,
        UpdateSubtaskRequest request,
        CancellationToken cancellationToken)
    {
        await access.RequireMembershipAsync(wid, userId, cancellationToken);

        var task = await tasks.FindTaskForUpdateAsync(wid, tid, cancellationToken)
            ?? throw UseCaseException.NotFound("TASK_NOT_FOUND", BackendMessages.TaskNotFound);

        var subtask = await subtasks.FindSubtaskForUpdateAsync(tid, sid, cancellationToken)
            ?? throw UseCaseException.NotFound("SUBTASK_NOT_FOUND", BackendMessages.SubtaskNotFound);

        if (request.Title.HasValue)
        {
            var title = request.Title.Value?.Trim() ?? string.Empty;
            if (string.IsNullOrWhiteSpace(title) || title.Length > 200)
            {
                throw UseCaseException.ValidationField("title", BackendMessages.InvalidSubtaskTitleLength);
            }

            subtask.Title = title;
        }

        if (request.IsCompleted.HasValue)
        {
            subtask.IsCompleted = request.IsCompleted.Value;
        }

        task.UpdatedAt = timeProvider.GetUtcNow().UtcDateTime;
        await unitOfWork.SaveChangesAsync(cancellationToken);

        return subtask.ToDto();
    }

    public async Task<ListResponse<SubtaskDto>> ReorderAsync(
        Guid userId,
        Guid wid,
        Guid tid,
        ReorderSubtasksRequest request,
        CancellationToken cancellationToken)
    {
        await access.RequireMembershipAsync(wid, userId, cancellationToken);

        if (request.OrderedSubtaskIds is null)
        {
            throw UseCaseException.ValidationField("orderedSubtaskIds", BackendMessages.SubtaskOrderRequired);
        }

        if (request.OrderedSubtaskIds.Count != request.OrderedSubtaskIds.Distinct().Count())
        {
            throw UseCaseException.ValidationField("orderedSubtaskIds", BackendMessages.DuplicateSubtaskIds);
        }

        await using var tx = await unitOfWork.BeginWriteAsync(cancellationToken);

        var task = await tasks.FindTaskForUpdateAsync(wid, tid, cancellationToken)
            ?? throw UseCaseException.NotFound("TASK_NOT_FOUND", BackendMessages.TaskNotFound);

        var existingSubtasks = await subtasks.ListSubtasksForUpdateAsync(tid, cancellationToken);

        var subtaskById = existingSubtasks.ToDictionary(s => s.Id);
        foreach (var id in request.OrderedSubtaskIds)
        {
            if (!subtaskById.ContainsKey(id))
            {
                throw UseCaseException.InvalidInput(
                    "INVALID_REFERENCE",
                    BackendMessages.SubtasksOutsideTask,
                    new Dictionary<string, BackendMessage[]> { ["orderedSubtaskIds"] = [BackendMessages.InvalidSubtaskReferences] });
            }
        }

        var orderedSet = request.OrderedSubtaskIds.ToHashSet();
        var finalOrder = new List<Subtask>(existingSubtasks.Count);
        foreach (var id in request.OrderedSubtaskIds)
        {
            finalOrder.Add(subtaskById[id]);
        }

        foreach (var subtask in existingSubtasks)
        {
            if (!orderedSet.Contains(subtask.Id))
            {
                finalOrder.Add(subtask);
            }
        }

        for (var i = 0; i < finalOrder.Count; i++)
        {
            finalOrder[i].Position = i;
        }

        task.UpdatedAt = timeProvider.GetUtcNow().UtcDateTime;

        await unitOfWork.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        return new ListResponse<SubtaskDto>(finalOrder.Select(s => s.ToDto()).ToList());
    }

    public async Task DeleteAsync(
        Guid userId,
        Guid wid,
        Guid tid,
        Guid sid,
        CancellationToken cancellationToken)
    {
        await access.RequireMembershipAsync(wid, userId, cancellationToken);

        var task = await tasks.FindTaskForUpdateAsync(wid, tid, cancellationToken)
            ?? throw UseCaseException.NotFound("TASK_NOT_FOUND", BackendMessages.TaskNotFound);

        var subtask = await subtasks.FindSubtaskForUpdateAsync(tid, sid, cancellationToken)
            ?? throw UseCaseException.NotFound("SUBTASK_NOT_FOUND", BackendMessages.SubtaskNotFound);

        subtasks.Remove(subtask);
        task.UpdatedAt = timeProvider.GetUtcNow().UtcDateTime;
        await unitOfWork.SaveChangesAsync(cancellationToken);
    }
}
