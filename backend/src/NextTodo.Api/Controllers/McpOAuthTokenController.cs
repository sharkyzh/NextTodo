using System.Security.Cryptography;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using NextTodo.Api.Mcp;
using NextTodo.Infrastructure.Persistence;
using static NextTodo.Api.Mcp.McpAuthenticationHandler;

namespace NextTodo.Api.Controllers;

[Route("api/mcp-oauth")]
[EnableRateLimiting("mcp-oauth")]
[RequestSizeLimit(16384)]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class McpOAuthTokenController(McpOAuth oauth, NextTodoDbContext db, TimeProvider clock) : ControllerBase
{
    [McpProtocol]
    [HttpPost("token")]
    public async Task<IActionResult> Token(CancellationToken ct)
    {
        if (oauth.Origin is null) return NotFound();
        if (await ReadForm(ct) is not { } form) return BadRequest(new { error = "invalid_request" });
        var clientId = form["client_id"].ToString();
        if (AuthenticateClient(clientId, form) is not { } client) return BadRequest(new { error = "invalid_client" });
        var type = form["grant_type"].ToString();
        if ((type == "authorization_code" || form.ContainsKey("resource")) && form["resource"] != oauth.Resource)
            return BadRequest(new { error = "invalid_target" });
        var clientHash = Hash(clientId);
        return type switch
        {
            "authorization_code" => await Exchange(form, clientHash, ct),
            "refresh_token" when client.Refresh => await Refresh(form, clientHash, ct),
            _ => BadRequest(new { error = "unsupported_grant_type" })
        };
    }

    private async Task<IActionResult> Exchange(IFormCollection form, string clientHash, CancellationToken ct)
    {
        var code = oauth.Lookup<AuthorizationCode>(form["code"], consume: true);
        if (code is null || code.Request.ClientHash != clientHash || code.Request.RedirectUri != form["redirect_uri"]
            || !McpOAuth.VerifyPkce(form["code_verifier"].ToString(), code.Request.Challenge)
            || !await IsCurrent(code.UserId, code.WorkspaceId, code.Version, ct))
            return InvalidGrant();

        var id = Guid.NewGuid();
        var now = clock.GetUtcNow().UtcDateTime;
        var refresh = code.Request.Refresh ? oauth.Protect(new RefreshToken(id, clientHash)) : null;
        var grant = new McpAccessToken
        {
            Id = id, UserId = code.UserId, TokenVersion = code.Version, WorkspaceId = code.WorkspaceId,
            Name = "OAuth · " + code.Request.Name, Scopes = code.Scopes, CreatedAt = now,
            ExpiresAt = refresh is null ? now.AddHours(1) : now.AddDays(30),
            Hash = refresh is null ? Convert.ToHexString(RandomNumberGenerator.GetBytes(32)) : Hash(refresh)
        };
        db.Add(grant);
        await db.SaveChangesAsync(ct);
        return Issue(grant, clientHash, grant.Hash, refresh, now);
    }

    private async Task<IActionResult> Refresh(IFormCollection form, string clientHash, CancellationToken ct)
    {
        var secret = form["refresh_token"].ToString();
        if (oauth.Read<RefreshToken>(secret) is not { } token || token.ClientHash != clientHash)
            return InvalidGrant();

        var now = clock.GetUtcNow().UtcDateTime;
        var active = db.Set<McpAccessToken>().Where(g => g.Id == token.GrantId && g.RevokedAt == null && g.ExpiresAt > now);
        var grant = await active.AsNoTracking().SingleOrDefaultAsync(ct);
        if (grant is null || !await IsCurrent(grant.UserId, grant.WorkspaceId, grant.TokenVersion, ct))
            return InvalidGrant();
        if (form.ContainsKey("scope"))
        {
            var scopes = form["scope"].ToString().Split(' ');
            var granted = grant.Scopes.Split(' ');
            if (scopes.Length != granted.Length || !McpScopes.Valid(scopes, granted))
                return BadRequest(new { error = "invalid_scope" });
        }

        // Rotate atomically. A valid token for this grant that no longer matches signals reuse.
        var next = oauth.Protect(token);
        var nextHash = Hash(next);
        var previousHash = Hash(secret);
        if (await active.Where(g => g.Hash == previousHash)
            .ExecuteUpdateAsync(s => s.SetProperty(g => g.Hash, nextHash), ct) != 1)
        {
            await RevokeGrant(token.GrantId, ct);
            return InvalidGrant();
        }
        return Issue(grant, clientHash, nextHash, next, now);
    }

    private IActionResult Issue(McpAccessToken grant, string clientHash, string hash, string? refresh, DateTime now)
    {
        var expires = Math.Min(3600, (int)(grant.ExpiresAt - now).TotalSeconds);
        var access = oauth.Protect(new AccessToken(grant.Id, clientHash, hash, now.AddSeconds(expires)));
        var result = new Dictionary<string, object>
        {
            ["access_token"] = access, ["token_type"] = "Bearer", ["expires_in"] = expires, ["scope"] = grant.Scopes
        };
        if (refresh is not null) result["refresh_token"] = refresh;
        return Ok(result);
    }

    [McpProtocol]
    [HttpPost("revoke")]
    public async Task<IActionResult> Revoke(CancellationToken ct)
    {
        if (oauth.Origin is null) return NotFound();
        if (await ReadForm(ct) is not { } form || string.IsNullOrEmpty(form["token"]))
            return BadRequest(new { error = "invalid_request" });
        var clientId = form["client_id"].ToString();
        if (AuthenticateClient(clientId, form) is null) return BadRequest(new { error = "invalid_client" });
        var hash = Hash(clientId);
        var token = form["token"].ToString();
        if (oauth.Read<RefreshToken>(token) is { } refresh && refresh.ClientHash == hash)
            await RevokeGrant(refresh.GrantId, ct, Hash(token));
        else if (oauth.Read<AccessToken>(token) is { } access && access.ClientHash == hash
            && access.ExpiresAt > clock.GetUtcNow().UtcDateTime)
            await RevokeGrant(access.GrantId, ct, access.GrantHash);
        return Ok();
    }

    private Task<int> RevokeGrant(Guid id, CancellationToken ct, string? currentHash = null)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        return db.Set<McpAccessToken>().Where(g => g.Id == id && g.RevokedAt == null && g.ExpiresAt > now
                && (currentHash == null || g.Hash == currentHash))
            .ExecuteUpdateAsync(s => s.SetProperty(g => g.RevokedAt, now), ct);
    }

    private Task<bool> IsCurrent(Guid userId, Guid workspaceId, int version, CancellationToken ct) =>
        db.WorkspaceMembers.AnyAsync(m => m.WorkspaceId == workspaceId && m.UserId == userId
            && !m.Workspace.Disabled && m.User.Status == "active" && m.User.TokenVersion == version, ct);

    private async Task<IFormCollection?> ReadForm(CancellationToken ct)
    {
        if (!Request.HasFormContentType || Request.Headers.ContainsKey("Authorization")
            || Request.ContentType!.StartsWith("multipart/", StringComparison.OrdinalIgnoreCase)) return null;
        var form = await Request.ReadFormAsync(ct);
        return form.Any(pair => pair.Value.Count != 1) ? null : form;
    }

    private OAuthClient? AuthenticateClient(string clientId, IFormCollection form)
    {
        var client = oauth.Read<OAuthClient>(clientId);
        var secret = form.TryGetValue("client_secret", out var value) ? Hash(value.ToString()) : null;
        return client?.SecretHash == secret ? client : null;
    }

    private BadRequestObjectResult InvalidGrant() => BadRequest(new { error = "invalid_grant" });
}
