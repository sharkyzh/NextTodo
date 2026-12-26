using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using NextTodo.Api.Infrastructure;
using NextTodo.Infrastructure.Persistence;

namespace NextTodo.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/workspaces/{wid:guid}/push/{scope}")]
public sealed class PushController(PushSettings settings, PushBindings bindings) : ControllerBase
{
    [HttpGet("~/api/admin/push-apps")]
    public Task<List<PushAppInfo>> Apps(CancellationToken ct) => bindings.AppsAsync(CurrentUser.RequireId(User), ct);

    [HttpPost("~/api/admin/push-apps/test")]
    public async Task<IActionResult> TestApp(PushAppInfo request, CancellationToken ct)
    {
        await bindings.TestAppAsync(CurrentUser.RequireId(User), request, ct);
        return NoContent();
    }

    [HttpPut("~/api/admin/push-apps")]
    public async Task<IActionResult> Configure(ConfigurePushApp request, CancellationToken ct)
    {
        await bindings.ConfigureAsync(CurrentUser.RequireId(User), request, ct);
        return NoContent();
    }

    [HttpGet("~/api/workspaces/{wid:guid}/push/personal/overview")]
    public Task<PersonalPushOverview> Overview(Guid wid, CancellationToken ct)
        => settings.OverviewAsync(wid, CurrentUser.RequireId(User), ct);

    [HttpPost("~/api/workspaces/{wid:guid}/push/personal/bindings")]
    public Task<PushChallengeDto> Start(Guid wid, StartPushBinding request, CancellationToken ct)
        => bindings.StartAsync(wid, CurrentUser.RequireId(User), request, ct);

    [HttpPost("~/api/workspaces/{wid:guid}/push/personal/bindings/telegram")]
    public Task<bool> Check(Guid wid, PushProof proof, CancellationToken ct)
        => bindings.CheckTelegramAsync(wid, CurrentUser.RequireId(User), proof.Id, ct);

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

    [HttpPost("history/search")]
    public Task<PushLogPage> SearchHistory(Guid wid, string scope, PushLogQuery request, CancellationToken ct)
        => settings.SearchHistoryAsync(wid, CurrentUser.RequireId(User), scope, request, ct);
}
