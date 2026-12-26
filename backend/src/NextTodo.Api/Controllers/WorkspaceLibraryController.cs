using System.Text.Json;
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
    {
        var user = CurrentUser.RequireId(User);
        var items = await library.ListAsync(user, wid, kind, ct);
        if (kind == "views") return Ok(new { items, taskSorts = await library.ReadSortsAsync(user, wid, ct) });
        return Ok(new { items });
    }

    [HttpPost("sort/{scope}")]
    public async Task<IActionResult> SaveSort(Guid wid, string kind, string scope, [FromBody] JsonElement sort, CancellationToken ct)
    {
        await library.SaveSortAsync(CurrentUser.RequireId(User), wid, kind, scope, sort, ct);
        return NoContent();
    }

    [HttpGet("{id:guid}/board")]
    public Task<BoardLayout> Board(Guid wid, string kind, Guid id, CancellationToken ct)
        => library.ReadBoardAsync(CurrentUser.RequireId(User), wid, kind, id, ct);

    [HttpPost("{id:guid}/columns")]
    public Task<BoardLayout> Column(Guid wid, string kind, Guid id, BoardColumnRequest request, CancellationToken ct)
        => library.ChangeColumnAsync(CurrentUser.RequireId(User), wid, kind, id, request, ct);

    [HttpPost("{id:guid}/cards")]
    public Task<BoardLayout> Move(Guid wid, string kind, Guid id, BoardMoveRequest request, CancellationToken ct)
        => library.MoveCardAsync(CurrentUser.RequireId(User), wid, kind, id, request, ct);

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
