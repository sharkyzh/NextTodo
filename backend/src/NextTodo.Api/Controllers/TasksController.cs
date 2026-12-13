using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using NextTodo.Api.Infrastructure;
using NextTodo.Application.Contracts;
using NextTodo.Application.Tasks;

namespace NextTodo.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/workspaces/{wid:guid}/tasks")]
public sealed class TasksController(TaskUseCases useCases) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<ListResponse<TaskDto>>> List(
        Guid wid,
        [FromQuery] string? view,
        [FromQuery] string? projectId,
        [FromQuery] string? tagId,
        [FromQuery] string? assigneeId,
        [FromQuery] string? status,
        [FromQuery] string? priority,
        [FromQuery] string? q,
        [FromQuery] int? tzOffsetMinutes,
        [FromQuery] DateTimeOffset? dueFrom,
        [FromQuery] DateTimeOffset? dueBefore,
        [FromQuery] bool includeCompleted = false,
        [FromQuery] bool includeArchived = false,
        [FromQuery, Range(1, 100)] int? limit = null,
        CancellationToken cancellationToken = default)
        => Ok(await useCases.ListAsync(
            CurrentUser.RequireId(User), wid, view, projectId, tagId, assigneeId,
            status, priority, q, tzOffsetMinutes, dueFrom, dueBefore, includeCompleted, includeArchived, limit, cancellationToken));

    [HttpGet("{tid:guid}")]
    public async Task<ActionResult<TaskDto>> GetById(
        Guid wid,
        Guid tid,
        CancellationToken cancellationToken)
        => Ok(await useCases.GetByIdAsync(CurrentUser.RequireId(User), wid, tid, cancellationToken));

    [HttpPost]
    public async Task<ActionResult<TaskDto>> Create(
        Guid wid,
        [FromBody] CreateTaskRequest request,
        CancellationToken cancellationToken)
        => StatusCode(StatusCodes.Status201Created, await useCases.CreateAsync(CurrentUser.RequireId(User), wid, request, cancellationToken));

    [HttpPatch("{tid:guid}")]
    public async Task<ActionResult<TaskMutationResponse>> Update(
        Guid wid,
        Guid tid,
        [FromBody] UpdateTaskRequest request,
        CancellationToken cancellationToken)
        => Ok(await useCases.UpdateAsync(CurrentUser.RequireId(User), wid, tid, request, cancellationToken));

    [HttpPost("reorder")]
    public async Task<ActionResult<ReorderTasksResponse>> Reorder(
        Guid wid,
        [FromBody] ReorderTasksRequest request,
        CancellationToken cancellationToken)
        => Ok(await useCases.ReorderAsync(CurrentUser.RequireId(User), wid, request, cancellationToken));

    [HttpPost("{tid:guid}/archive")]
    public async Task<ActionResult<TaskDto>> Archive(
        Guid wid,
        Guid tid,
        CancellationToken cancellationToken)
        => Ok(await useCases.ArchiveAsync(CurrentUser.RequireId(User), wid, tid, cancellationToken));

    [HttpPost("{tid:guid}/snooze")]
    public async Task<ActionResult<TaskDto>> Snooze(
        Guid wid,
        Guid tid,
        [FromBody] SnoozeTaskRequest request,
        CancellationToken cancellationToken)
        => Ok(await useCases.SnoozeAsync(CurrentUser.RequireId(User), wid, tid, request, cancellationToken));

    [HttpDelete("{tid:guid}")]
    public async Task<IActionResult> Delete(
        Guid wid,
        Guid tid,
        CancellationToken cancellationToken)
    {
        await useCases.DeleteAsync(CurrentUser.RequireId(User), wid, tid, cancellationToken);
        return NoContent();
    }
}
