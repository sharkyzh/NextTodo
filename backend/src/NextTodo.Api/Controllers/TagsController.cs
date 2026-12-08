using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using NextTodo.Api.Infrastructure;
using NextTodo.Application.Contracts;
using NextTodo.Application.Tags;

namespace NextTodo.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/workspaces/{wid:guid}/tags")]
public sealed class TagsController(TagUseCases useCases) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<ListResponse<TagDto>>> List(
        Guid wid,
        CancellationToken cancellationToken)
        => Ok(await useCases.ListAsync(CurrentUser.RequireId(User), wid, cancellationToken));

    [HttpPost]
    public async Task<ActionResult<TagDto>> Create(
        Guid wid,
        [FromBody] CreateTagRequest request,
        CancellationToken cancellationToken)
        => StatusCode(StatusCodes.Status201Created, await useCases.CreateAsync(CurrentUser.RequireId(User), wid, request, cancellationToken));

    [HttpPatch("{tid:guid}")]
    public async Task<ActionResult<TagDto>> Update(
        Guid wid,
        Guid tid,
        [FromBody] UpdateTagRequest request,
        CancellationToken cancellationToken)
        => Ok(await useCases.UpdateAsync(CurrentUser.RequireId(User), wid, tid, request, cancellationToken));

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
