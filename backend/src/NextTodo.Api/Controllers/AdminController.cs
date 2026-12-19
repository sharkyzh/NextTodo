using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using NextTodo.Api.Infrastructure;
using NextTodo.Application.Contracts;
using NextTodo.Infrastructure.Persistence;

namespace NextTodo.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/admin")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class AdminController(AdministrationService administration, AdminDashboard dashboard) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> Get(CancellationToken ct)
    {
        await administration.RequireAdminAsync(CurrentUser.RequireId(User), false, ct);
        return Ok(await dashboard.ReadAsync(ct));
    }

    [HttpPost("logs/search")]
    public async Task<IActionResult> Logs([FromBody] AdminLogQuery request, CancellationToken ct)
    {
        await administration.RequireAdminAsync(CurrentUser.RequireId(User), false, ct);
        return Ok(await dashboard.ReadLogsAsync(request, ct));
    }

    [HttpPost("settings")]
    public async Task<IActionResult> Settings([FromBody] SiteSettings request, CancellationToken ct)
    {
        await administration.SettingsAsync(CurrentUser.RequireId(User), request, ct);
        return NoContent();
    }

    [HttpPost("test-mail")]
    public async Task<IActionResult> TestMail([FromBody] AdminTestMailRequest request, CancellationToken ct)
    {
        await administration.TestMailAsync(CurrentUser.RequireId(User), request, ct);
        return NoContent();
    }

    [HttpPost("smtp")]
    public async Task<IActionResult> Smtp([FromBody] AdminSmtpRequest request, CancellationToken ct)
    {
        await administration.SmtpAsync(CurrentUser.RequireId(User), request, ct);
        return NoContent();
    }

    [HttpPost("review")]
    public async Task<IActionResult> Review([FromBody] ReviewRequest request, CancellationToken ct)
    {
        await administration.ReviewAsync(CurrentUser.RequireId(User), request, ct);
        return NoContent();
    }

    [HttpPost("user")]
    public async Task<IActionResult> ManageUser([FromBody] AdminUserRequest request, CancellationToken ct)
    {
        await administration.UserAsync(CurrentUser.RequireId(User), request, ct);
        return NoContent();
    }

    [HttpPost("team")]
    public async Task<IActionResult> Team([FromBody] AdminTeamRequest request, CancellationToken ct)
    {
        await administration.TeamAsync(CurrentUser.RequireId(User), request, ct);
        return NoContent();
    }
}
