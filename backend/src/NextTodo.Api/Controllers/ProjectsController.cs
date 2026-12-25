using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using NextTodo.Api.Infrastructure;
using NextTodo.Application.Contracts;
using NextTodo.Application.Projects;

namespace NextTodo.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/workspaces/{wid:guid}/projects")]
public sealed class ProjectsController(ProjectUseCases useCases) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<ListResponse<ProjectDto>>> List(
        Guid wid,
        CancellationToken cancellationToken)
        => Ok(await useCases.ListAsync(CurrentUser.RequireId(User), wid, cancellationToken));

    [HttpPost]
    public async Task<ActionResult<ProjectDto>> Create(
        Guid wid,
        [FromBody] CreateProjectRequest request,
        CancellationToken cancellationToken)
        => StatusCode(StatusCodes.Status201Created, await useCases.CreateAsync(CurrentUser.RequireId(User), wid, request, cancellationToken));

    [HttpPost("reorder")]
    public async Task<ActionResult<ListResponse<ProjectDto>>> Reorder(
        Guid wid, [FromBody] ReorderProjectsRequest request, CancellationToken cancellationToken)
        => Ok(await useCases.ReorderAsync(CurrentUser.RequireId(User), wid, request, cancellationToken));

    [HttpPatch("{pid:guid}")]
    public async Task<ActionResult<ProjectDto>> Update(
        Guid wid,
        Guid pid,
        [FromBody] UpdateProjectRequest request,
        CancellationToken cancellationToken)
        => Ok(await useCases.UpdateAsync(CurrentUser.RequireId(User), wid, pid, request, cancellationToken));

    [HttpDelete("{pid:guid}")]
    public async Task<IActionResult> Delete(
        Guid wid,
        Guid pid,
        CancellationToken cancellationToken)
    {
        await useCases.DeleteAsync(CurrentUser.RequireId(User), wid, pid, cancellationToken);
        return NoContent();
    }
}
