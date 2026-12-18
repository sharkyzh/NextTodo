using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using NextTodo.Api.Infrastructure;
using NextTodo.Application.Common;
using NextTodo.Infrastructure.Persistence;

namespace NextTodo.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/admin/updates")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class AdminUpdatesController(AdministrationService administration, IConfiguration configuration,
    TimeProvider clock) : ControllerBase
{
    public sealed record Entry(long At, string? Commit, string Result, bool Automatic, string? Channel, string? Version);
    public sealed record UpdateState(string Phase, string? Current, string? Latest, long? CheckedAt,
        bool Automatic, Entry[] History, string? Channel, string? LatestVersion);
    [JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
    public sealed record Command(string Action, string Channel, string? Commit);

    private readonly string directory = configuration["Updates:Directory"]
        ?? Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "updater"));
    private string RequestFile => Path.Combine(directory, "inbox", "request.json");

    private async Task<bool> IsRoot(CancellationToken ct)
        => await administration.RequireAdminAsync(CurrentUser.RequireId(User), true, ct) == "root";

    private bool Online()
    {
        // The external worker holds this file exclusively for its entire lifetime.
        try
        {
            using var probe = System.IO.File.Open(Path.Combine(directory, "worker.lock"),
                FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
            return false;
        }
        catch (IOException error) { return (error.HResult & 0xffff) == 32; }
        catch (UnauthorizedAccessException) { return false; }
    }

    private UpdateState? ReadState()
    {
        try
        {
            using var stream = System.IO.File.Open(Path.Combine(directory, "state.json"),
                FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            return JsonSerializer.Deserialize<UpdateState>(stream, JsonSerializerOptions.Web);
        }
        catch (Exception ex) when (ex is IOException or JsonException or UnauthorizedAccessException)
        {
            return null;
        }
    }

    [HttpGet]
    public async Task<IActionResult> Get(CancellationToken ct)
    {
        if (!await IsRoot(ct)) return Forbid();
        var queued = System.IO.File.Exists(RequestFile);
        var state = ReadState();
        return Ok(new { currentVersion = AppVersion.Current, online = state?.Channel is ("master" or "Dev") && Online(), queued, state });
    }

    [HttpPost]
    public async Task<IActionResult> Submit([FromBody] Command command, CancellationToken ct)
    {
        if (!await IsRoot(ct)) return Forbid();
        if (command.Channel is not ("master" or "Dev")) return BadRequest();
        if (command.Action == "install"
            ? command.Commit == null || !Regex.IsMatch(command.Commit, @"\A[0-9a-f]{40}\z")
            : command.Action is not ("check" or "enable" or "disable" or "channel") || command.Commit != null)
            return BadRequest();

        if (!Online()) return StatusCode(StatusCodes.Status503ServiceUnavailable);
        if (System.IO.File.Exists(RequestFile)) return Conflict();
        var state = ReadState();
        if (state == null || state.Phase is "checking" or "building" or "deploying") return Conflict();
        if (state.Channel is not ("master" or "Dev")) return StatusCode(StatusCodes.Status503ServiceUnavailable);
        if (command.Action != "channel" && command.Channel != state.Channel) return Conflict();
        if (command.Action == "install" && (state.Latest != command.Commit ||
            (state.Current == command.Commit && (state.LatestVersion == null || state.LatestVersion == AppVersion.Current))))
            return Conflict();

        // Publish a complete command without overwriting another pending request.
        var temporary = RequestFile + "." + Guid.NewGuid().ToString("N");
        try
        {
            var payload = new { command.Action, command.Channel, command.Commit, actor = CurrentUser.RequireId(User),
                requestedAt = clock.GetUtcNow().ToUnixTimeSeconds() };
            await System.IO.File.WriteAllTextAsync(temporary, JsonSerializer.Serialize(payload, JsonSerializerOptions.Web), ct);
            System.IO.File.Move(temporary, RequestFile);
            return Accepted();
        }
        catch (IOException) when (System.IO.File.Exists(RequestFile)) { return Conflict(); }
        finally
        {
            System.IO.File.Delete(temporary);
        }
    }
}
