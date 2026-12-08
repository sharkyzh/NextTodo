using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using NextTodo.Api.Infrastructure;
using NextTodo.Application.Contracts;
using NextTodo.Application.Tasks;

namespace NextTodo.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/workspaces/{wid:guid}/tasks/{tid:guid}/subtasks")]
public sealed class SubtasksController(SubtaskUseCases useCases) : ControllerBase
{
    [HttpPost]
    public async Task<ActionResult<SubtaskDto>> Create(
        Guid wid,
        Guid tid,
        [FromBody] CreateSubtaskRequest request,
        CancellationToken cancellationToken)
        => StatusCode(StatusCodes.Status201Created, await useCases.CreateAsync(CurrentUser.RequireId(User), wid, tid, request, cancellationToken));

    [HttpPatch("{sid:guid}")]
    public async Task<ActionResult<SubtaskDto>> Update(
        Guid wid,
        Guid tid,
        Guid sid,
        [FromBody] UpdateSubtaskRequest request,
        CancellationToken cancellationToken)
        => Ok(await useCases.UpdateAsync(CurrentUser.RequireId(User), wid, tid, sid, request, cancellationToken));

    [HttpPost("reorder")]
    public async Task<ActionResult<ListResponse<SubtaskDto>>> Reorder(
        Guid wid,
        Guid tid,
        [FromBody] ReorderSubtasksRequest request,
        CancellationToken cancellationToken)
        => Ok(await useCases.ReorderAsync(CurrentUser.RequireId(User), wid, tid, request, cancellationToken));

    [HttpDelete("{sid:guid}")]
    public async Task<IActionResult> Delete(
        Guid wid,
        Guid tid,
        Guid sid,
        CancellationToken cancellationToken)
    {
        await useCases.DeleteAsync(CurrentUser.RequireId(User), wid, tid, sid, cancellationToken);
        return NoContent();
    }
}
