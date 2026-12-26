using System.Security.Cryptography;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.WebUtilities;
using NextTodo.Api.Infrastructure;
using NextTodo.Api.Mcp;
using NextTodo.Application.Common;
using NextTodo.Application.Workspaces;

namespace NextTodo.Api.Controllers;

public sealed record OAuthRegistration(
    [property: JsonPropertyName("client_name")] string? Name,
    [property: JsonPropertyName("redirect_uris")] string[]? Redirects,
    [property: JsonPropertyName("grant_types")] string[]? Grants,
    [property: JsonPropertyName("response_types")] string[]? Responses,
    [property: JsonPropertyName("token_endpoint_auth_method")] string? AuthMethod);
public sealed record OAuthPreview(string? Request);
public sealed record OAuthDecision(string? Ticket, bool Approve, Guid WorkspaceId, string[]? Scopes, bool Consent);

[Authorize]
[Route("api/mcp-oauth")]
[RequestSizeLimit(16384)]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class McpOAuthController(McpOAuth oauth, WorkspaceAccessService access) : ControllerBase
{
    [AllowAnonymous]
    [HttpGet(McpOAuth.MetadataPath)]
    [HttpGet("/.well-known/oauth-protected-resource")]
    public IActionResult ResourceMetadata() => oauth.Origin is null ? NotFound() : Ok(new
    {
        resource = oauth.Resource,
        authorization_servers = new[] { oauth.Origin },
        scopes_supported = McpScopes.All,
        bearer_methods_supported = new[] { "header" }
    });

    [AllowAnonymous]
    [HttpGet("/.well-known/oauth-authorization-server")]
    public IActionResult ServerMetadata() => oauth.Origin is null ? NotFound() : Ok(new
    {
        issuer = oauth.Origin,
        authorization_endpoint = oauth.Origin + "/api/mcp-oauth/authorize",
        token_endpoint = oauth.Origin + "/api/mcp-oauth/token",
        registration_endpoint = oauth.Origin + "/api/mcp-oauth/register",
        revocation_endpoint = oauth.Origin + "/api/mcp-oauth/revoke",
        scopes_supported = McpScopes.All,
        response_types_supported = new[] { "code" },
        grant_types_supported = new[] { "authorization_code", "refresh_token" },
        token_endpoint_auth_methods_supported = new[] { "none", "client_secret_post" },
        revocation_endpoint_auth_methods_supported = new[] { "none", "client_secret_post" },
        code_challenge_methods_supported = new[] { "S256" },
        authorization_response_iss_parameter_supported = true
    });

    [McpProtocol, EnableRateLimiting("mcp-oauth")]
    [HttpPost("register")]
    public IActionResult Register([FromBody] OAuthRegistration? registration)
    {
        if (oauth.Origin is null) return NotFound();
        if (!ModelState.IsValid || registration is null || registration.AuthMethod is not (null or "none" or "client_secret_post")
            || registration.Responses is not (null or ["code"]))
            return BadRequest(new { error = "invalid_client_metadata" });
        if (registration.Redirects is not { Length: >= 1 and <= 5 } redirects
            || redirects.Any(url => !ValidRedirect(url)))
            return BadRequest(new { error = "invalid_redirect_uri" });

        var name = registration.Name?.Trim() ?? new Uri(redirects[0]).Host;
        var grants = registration.Grants ?? ["authorization_code"];
        if (name.Length is < 1 or > 56 || name.Any(c => char.IsControl(c) || char.GetUnicodeCategory(c)
                == System.Globalization.UnicodeCategory.Format)
            || !grants.Contains("authorization_code") || grants.Any(g => g is not ("authorization_code" or "refresh_token")))
            return BadRequest(new { error = "invalid_client_metadata" });

        // Registration is public. The client identifier authenticates metadata, not the application publisher.
        var secret = registration.AuthMethod == "client_secret_post"
            ? WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(32)) : null;
        var id = oauth.Protect(new OAuthClient(name, redirects, grants.Contains("refresh_token"),
            secret is null ? null : McpAuthenticationHandler.Hash(secret)));
        if (id.Length > 1024) return BadRequest(new { error = "invalid_client_metadata" });
        var result = new Dictionary<string, object>
        {
            ["client_id"] = id, ["client_name"] = name, ["redirect_uris"] = redirects, ["grant_types"] = grants,
            ["response_types"] = new[] { "code" }, ["token_endpoint_auth_method"] = registration.AuthMethod ?? "none"
        };
        if (secret is not null)
        {
            result["client_secret"] = secret;
            result["client_secret_expires_at"] = 0;
        }
        return StatusCode(StatusCodes.Status201Created, result);
    }

    private static bool ValidRedirect(string url)
    {
        if (!McpOAuth.ValidUrl(url, out var uri)) return false;
        var query = QueryHelpers.ParseQuery(uri.Query);
        return !query.ContainsKey("code") && !query.ContainsKey("error")
            && !query.ContainsKey("state") && !query.ContainsKey("iss");
    }

    [AllowAnonymous, EnableRateLimiting("mcp-oauth")]
    [HttpGet("authorize")]
    public IActionResult AuthorizeClient()
    {
        if (oauth.Origin is null) return NotFound();
        var query = Request.Query;
        var clientId = query["client_id"].ToString();
        var redirect = query["redirect_uri"].ToString();
        var challenge = query["code_challenge"].ToString();
        if (query.Any(pair => pair.Value.Count != 1) || oauth.Read<OAuthClient>(clientId) is not { } client
            || !client.RedirectUris.Any(url => McpOAuth.MatchesRedirect(url, redirect))
            || query["response_type"] != "code" || query["code_challenge_method"] != "S256"
            || challenge.Length != 43 || !challenge.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_')
            || query["state"].ToString().Length > 1024)
            return BadRequest(new { error = "invalid_request" });
        if (query["resource"] != oauth.Resource) return BadRequest(new { error = "invalid_target" });
        var scopes = query.ContainsKey("scope") ? query["scope"].ToString().Split(' ') : ["tasks:read"];
        if (!McpScopes.Valid(scopes, McpScopes.All)) return BadRequest(new { error = "invalid_scope" });

        var request = oauth.Save(new AuthorizationRequest(McpAuthenticationHandler.Hash(clientId), client.Name,
            client.Refresh, redirect, query["state"], challenge, scopes), minutes: 10);
        Response.Headers["Referrer-Policy"] = "no-referrer";
        return Redirect($"{oauth.Origin}/mcp/authorize#request={request}");
    }

    [HttpPost("preview")]
    public IActionResult Preview([FromBody] OAuthPreview? input)
    {
        if (oauth.Origin is null) return NotFound();
        if (input?.Request is not { } id || oauth.Lookup<AuthorizationRequest>(id) is not { } pending)
            throw InvalidRequest();

        var userId = CurrentUser.RequireId(User);
        return Ok(new
        {
            ticket = oauth.Protect(new ConsentTicket(id, userId, CurrentUser.TokenVersion(User))),
            userId, clientName = pending.Name, pending.RedirectUri, pending.Scopes, refreshEnabled = pending.Refresh
        });
    }

    [HttpPost("decision")]
    public async Task<IActionResult> Decide([FromBody] OAuthDecision? input, CancellationToken ct)
    {
        if (oauth.Origin is null) return NotFound();
        if (!ModelState.IsValid || input is null || oauth.Read<ConsentTicket>(input.Ticket) is not { } ticket
            || ticket.UserId != CurrentUser.RequireId(User) || ticket.Version != CurrentUser.TokenVersion(User)
            || oauth.Lookup<AuthorizationRequest>(ticket.Request) is not { } pending)
            throw InvalidRequest();

        var scopes = input.Scopes ?? [];
        if (input.Approve)
        {
            if (!input.Consent || !McpScopes.Valid(scopes, pending.Scopes)) throw InvalidRequest();
            await access.RequireMembershipAsync(input.WorkspaceId, ticket.UserId, ct);
        }
        if (oauth.Lookup<AuthorizationRequest>(ticket.Request, consume: true) is null) throw InvalidRequest();
        var result = new Dictionary<string, string?> { ["state"] = pending.State, ["iss"] = oauth.Origin };
        if (input.Approve)
            result["code"] = oauth.Save(new AuthorizationCode(pending, ticket.UserId, ticket.Version,
                input.WorkspaceId, string.Join(' ', scopes)), minutes: 2);
        else
            result["error"] = "access_denied";
        return Ok(new { redirectUri = QueryHelpers.AddQueryString(pending.RedirectUri, result) });
    }

    private static UseCaseException InvalidRequest() => UseCaseException.InvalidInput("INVALID_OAUTH_REQUEST",
        new("授权请求无效或已过期，请从客户端重新连接。", "Invalid or expired authorization request. Reconnect from the client."));
}
