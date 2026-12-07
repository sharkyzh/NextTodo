using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NextTodo.Api.Contracts;
using NextTodo.Api.Data;
using NextTodo.Api.Domain;
using NextTodo.Api.Infrastructure;

namespace NextTodo.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/workspaces/{wid:guid}/tasks/{tid:guid}/subtasks")]
public sealed class SubtasksController(
    NextTodoDbContext db,
    WorkspaceAccessService access,
    TimeProvider timeProvider) : ControllerBase
{
    [HttpPost]
    public async Task<ActionResult<SubtaskDto>> Create(
        Guid wid,
        Guid tid,
        [FromBody] CreateSubtaskRequest request,
        CancellationToken cancellationToken)
    {
        var userId = WorkspaceAccessService.GetRequiredUserId(User);
        await access.RequireMembershipAsync(wid, userId, cancellationToken);

        var title = request.Title?.Trim() ?? string.Empty;
        if (string.IsNullOrWhiteSpace(title) || title.Length > 200)
        {
            throw ApiException.ValidationField("title", "Subtask title is required and must be at most 200 characters.");
        }

        await using var tx = await SqliteTransactionHelper.BeginImmediateAsync(db, cancellationToken);

        var task = await db.Tasks
            .FirstOrDefaultAsync(t => t.Id == tid && t.WorkspaceId == wid, cancellationToken)
            ?? throw ApiException.NotFound("TASK_NOT_FOUND", "Task not found.");

        var maxPosition = await db.Subtasks
            .Where(s => s.TaskId == tid)
            .Select(s => (int?)s.Position)
            .MaxAsync(cancellationToken);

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
        db.Subtasks.Add(subtask);
        await db.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        return StatusCode(StatusCodes.Status201Created, subtask.ToDto());
    }

    [HttpPatch("{sid:guid}")]
    public async Task<ActionResult<SubtaskDto>> Update(
        Guid wid,
        Guid tid,
        Guid sid,
        [FromBody] UpdateSubtaskRequest request,
        CancellationToken cancellationToken)
    {
        var userId = WorkspaceAccessService.GetRequiredUserId(User);
        await access.RequireMembershipAsync(wid, userId, cancellationToken);

        var task = await db.Tasks
            .FirstOrDefaultAsync(t => t.Id == tid && t.WorkspaceId == wid, cancellationToken)
            ?? throw ApiException.NotFound("TASK_NOT_FOUND", "Task not found.");

        var subtask = await db.Subtasks
            .FirstOrDefaultAsync(s => s.Id == sid && s.TaskId == tid, cancellationToken)
            ?? throw ApiException.NotFound("SUBTASK_NOT_FOUND", "Subtask not found.");

        if (request.Title.HasValue)
        {
            var title = request.Title.Value?.Trim() ?? string.Empty;
            if (string.IsNullOrWhiteSpace(title) || title.Length > 200)
            {
                throw ApiException.ValidationField("title", "Subtask title must be between 1 and 200 characters.");
            }

            subtask.Title = title;
        }

        if (request.IsCompleted.HasValue)
        {
            subtask.IsCompleted = request.IsCompleted.Value;
        }

        task.UpdatedAt = timeProvider.GetUtcNow().UtcDateTime;
        await db.SaveChangesAsync(cancellationToken);

        return Ok(subtask.ToDto());
    }

    [HttpPost("reorder")]
    public async Task<ActionResult<ListResponse<SubtaskDto>>> Reorder(
        Guid wid,
        Guid tid,
        [FromBody] ReorderSubtasksRequest request,
        CancellationToken cancellationToken)
    {
        var userId = WorkspaceAccessService.GetRequiredUserId(User);
        await access.RequireMembershipAsync(wid, userId, cancellationToken);

        if (request.OrderedSubtaskIds is null)
        {
            throw ApiException.ValidationField("orderedSubtaskIds", "orderedSubtaskIds is required.");
        }

        if (request.OrderedSubtaskIds.Count != request.OrderedSubtaskIds.Distinct().Count())
        {
            throw ApiException.ValidationField("orderedSubtaskIds", "orderedSubtaskIds must not contain duplicate IDs.");
        }

        await using var tx = await SqliteTransactionHelper.BeginImmediateAsync(db, cancellationToken);

        var task = await db.Tasks
            .FirstOrDefaultAsync(t => t.Id == tid && t.WorkspaceId == wid, cancellationToken)
            ?? throw ApiException.NotFound("TASK_NOT_FOUND", "Task not found.");

        var existingSubtasks = await db.Subtasks
            .Where(s => s.TaskId == tid)
            .OrderBy(s => s.Position)
            .ThenBy(s => s.CreatedAt)
            .ToListAsync(cancellationToken);

        var subtaskById = existingSubtasks.ToDictionary(s => s.Id);
        foreach (var id in request.OrderedSubtaskIds)
        {
            if (!subtaskById.ContainsKey(id))
            {
                throw ApiException.BadRequest(
                    "INVALID_REFERENCE",
                    "One or more subtasks do not belong to this task.",
                    new Dictionary<string, string[]> { ["orderedSubtaskIds"] = ["One or more subtask IDs are invalid for this task."] });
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

        await db.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        return Ok(new ListResponse<SubtaskDto>(finalOrder.Select(s => s.ToDto()).ToList()));
    }

    [HttpDelete("{sid:guid}")]
    public async Task<IActionResult> Delete(
        Guid wid,
        Guid tid,
        Guid sid,
        CancellationToken cancellationToken)
    {
        var userId = WorkspaceAccessService.GetRequiredUserId(User);
        await access.RequireMembershipAsync(wid, userId, cancellationToken);

        var task = await db.Tasks
            .FirstOrDefaultAsync(t => t.Id == tid && t.WorkspaceId == wid, cancellationToken)
            ?? throw ApiException.NotFound("TASK_NOT_FOUND", "Task not found.");

        var subtask = await db.Subtasks
            .FirstOrDefaultAsync(s => s.Id == sid && s.TaskId == tid, cancellationToken)
            ?? throw ApiException.NotFound("SUBTASK_NOT_FOUND", "Subtask not found.");

        db.Subtasks.Remove(subtask);
        task.UpdatedAt = timeProvider.GetUtcNow().UtcDateTime;
        await db.SaveChangesAsync(cancellationToken);

        return NoContent();
    }
}
