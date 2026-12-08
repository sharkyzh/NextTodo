using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using NextTodo.Api.Infrastructure;
using NextTodo.Application.Contracts;
using NextTodo.Application.Workspaces;

namespace NextTodo.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/workspaces/{wid:guid}/members")]
public sealed class MembersController(MemberUseCases useCases) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<ListResponse<WorkspaceMemberDto>>> List(
        Guid wid,
        CancellationToken cancellationToken)
        => Ok(await useCases.ListAsync(CurrentUser.RequireId(User), wid, cancellationToken));

    [HttpPatch("{uid:guid}")]
    public async Task<ActionResult<WorkspaceMemberDto>> UpdateRole(
        Guid wid,
        Guid uid,
        [FromBody] UpdateMemberRoleRequest request,
        CancellationToken cancellationToken)
        => Ok(await useCases.UpdateRoleAsync(CurrentUser.RequireId(User), wid, uid, request, cancellationToken));

    [HttpDelete("{uid:guid}")]
    public async Task<IActionResult> Remove(
        Guid wid,
        Guid uid,
        CancellationToken cancellationToken)
    {
        await useCases.RemoveAsync(CurrentUser.RequireId(User), wid, uid, cancellationToken);
        return NoContent();
    }
}
