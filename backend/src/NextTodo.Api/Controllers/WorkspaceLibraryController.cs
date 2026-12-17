using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using NextTodo.Api.Infrastructure;
using NextTodo.Infrastructure.Persistence;

namespace NextTodo.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/workspaces/{wid:guid}/library/{kind}")]
public sealed class WorkspaceLibraryController(WorkspaceLibrary library) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> List(Guid wid, string kind, CancellationToken ct)
        => Ok(new { items = await library.ListAsync(CurrentUser.RequireId(User), wid, kind, ct) });

    [HttpPost]
    [HttpPost("{id:guid}")]
    public async Task<IActionResult> Save(Guid wid, string kind, [FromRoute] Guid? id, [FromBody] LibraryRequest request, CancellationToken ct)
        => Ok(await library.SaveAsync(CurrentUser.RequireId(User), wid, kind, id, request, ct));

    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid wid, string kind, Guid id, CancellationToken ct)
    {
        await library.DeleteAsync(CurrentUser.RequireId(User), wid, kind, id, ct);
        return NoContent();
    }
}
