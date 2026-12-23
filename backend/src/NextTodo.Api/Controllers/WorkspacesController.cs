using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using NextTodo.Api.Infrastructure;
using NextTodo.Application.Contracts;
using NextTodo.Application.Workspaces;

namespace NextTodo.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/workspaces")]
public sealed class WorkspacesController(WorkspaceUseCases useCases) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<ListResponse<WorkspaceSummaryDto>>> List(CancellationToken cancellationToken)
        => Ok(await useCases.ListAsync(CurrentUser.RequireId(User), cancellationToken));

    [HttpPost]
    public async Task<ActionResult<WorkspaceSummaryDto>> Create(
        [FromBody] CreateWorkspaceRequest request,
        CancellationToken cancellationToken)
        => StatusCode(StatusCodes.Status201Created, await useCases.CreateAsync(CurrentUser.RequireId(User), request, cancellationToken));

    [HttpPatch("{wid:guid}")]
    public async Task<ActionResult<WorkspaceSummaryDto>> Update(
        Guid wid,
        [FromBody] UpdateWorkspaceRequest request,
        CancellationToken cancellationToken)
        => Ok(await useCases.UpdateAsync(CurrentUser.RequireId(User), wid, request, cancellationToken));

    [HttpPost("invite-preview")]
    [AllowAnonymous]
    [EnableRateLimiting("invite-preview")]
    public async Task<ActionResult<InvitePreviewResponse>> PreviewInvite(
        [FromBody] JoinWorkspaceRequest request, CancellationToken cancellationToken)
        => Ok(await useCases.PreviewInviteAsync(CurrentUser.FindId(User), request, cancellationToken));

    [HttpPost("join")]
    public async Task<ActionResult<WorkspaceSummaryDto>> Join(
        [FromBody] JoinWorkspaceRequest request,
        CancellationToken cancellationToken)
        => Ok(await useCases.JoinAsync(CurrentUser.RequireId(User), request, cancellationToken));

    [HttpPost("{wid:guid}/invite-code/regenerate")]
    public async Task<ActionResult<RegenerateInviteCodeResponse>> RegenerateInviteCode(
        Guid wid,
        CancellationToken cancellationToken)
        => Ok(await useCases.RegenerateInviteCodeAsync(CurrentUser.RequireId(User), wid, cancellationToken));
}
