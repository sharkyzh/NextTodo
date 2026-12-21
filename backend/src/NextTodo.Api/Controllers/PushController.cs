using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using NextTodo.Api.Infrastructure;
using NextTodo.Infrastructure.Persistence;

namespace NextTodo.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/workspaces/{wid:guid}/push/{scope}")]
public sealed class PushController(PushSettings settings) : ControllerBase
{
    [HttpGet]
    public Task<List<PushChannelDto>> List(Guid wid, string scope, CancellationToken ct)
        => settings.ListAsync(wid, CurrentUser.RequireId(User), scope, ct);

    [HttpPut]
    public Task<PushChannelDto> Save(Guid wid, string scope, SavePushChannel request, CancellationToken ct)
        => settings.SaveAsync(wid, CurrentUser.RequireId(User), scope, request, ct);

    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Remove(Guid wid, string scope, Guid id, CancellationToken ct)
    {
        await settings.RemoveAsync(wid, CurrentUser.RequireId(User), scope, id, ct);
        return NoContent();
    }

    [HttpPost("{id:guid}/test")]
    public Task<PushLogDto> Test(Guid wid, string scope, Guid id, CancellationToken ct)
        => settings.TestAsync(wid, CurrentUser.RequireId(User), scope, id, ct);

    [HttpGet("history")]
    public Task<List<PushLogDto>> History(Guid wid, string scope, CancellationToken ct)
        => settings.HistoryAsync(wid, CurrentUser.RequireId(User), scope, ct);
}
