using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Cors.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using NextTodo.Application.Contracts;
using NextTodo.Application.Persistence;
using NextTodo.Infrastructure.Persistence;

namespace NextTodo.Api.Mcp;

internal sealed class McpEndpoint
{
    public static bool Matches(HttpContext context) =>
        context.GetEndpoint()?.Metadata.GetMetadata<McpEndpoint>() is not null;
}

internal sealed class McpAuthenticationHandler(
    IOptionsMonitor<AuthenticationSchemeOptions> options, ILoggerFactory logger, UrlEncoder encoder,
    NextTodoDbContext db, IUserStore users, IOptions<CorsOptions> cors, TimeProvider clock, McpOAuth oauth)
    : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
{
    public const string SchemeName = "McpPat";

    internal static string Hash(string secret) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(secret)));

    private bool InvalidOrigin => Request.Headers.TryGetValue("Origin", out var origin)
        && (origin.Count != 1 || cors.Value.GetPolicy("NextTodoCors")?.IsOriginAllowed(origin.ToString()) != true);

    protected override async Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        if (!McpEndpoint.Matches(Context)) return AuthenticateResult.NoResult();
        if (InvalidOrigin) return AuthenticateResult.Fail("Invalid MCP origin.");

        var header = Request.Headers.Authorization.ToString();
        if (!header.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
            return AuthenticateResult.NoResult();

        var ct = Context.RequestAborted;
        var now = clock.GetUtcNow().UtcDateTime;
        var secret = header["Bearer ".Length..];
        string hash;
        if (secret.Length == 68 && secret.StartsWith("ntm_", StringComparison.Ordinal))
            hash = Hash(secret);
        else if (oauth.Read<AccessToken>(secret) is { } access && access.ExpiresAt > now)
            hash = access.GrantHash;
        else
            return AuthenticateResult.NoResult();
        var token = await db.Set<McpAccessToken>().SingleOrDefaultAsync(t =>
            t.Hash == hash && t.RevokedAt == null && t.ExpiresAt > now, ct);
        if (token is null) return AuthenticateResult.NoResult();

        var (version, maintenance) = await users.GetSessionStateAsync(token.UserId, ct);
        if (version != token.TokenVersion || !await db.WorkspaceMembers.AnyAsync(m =>
            m.UserId == token.UserId && m.WorkspaceId == token.WorkspaceId && !m.Workspace.Disabled, ct))
            return AuthenticateResult.NoResult();

        if (maintenance) Context.Items[typeof(SiteSettings)] = true;
        token.LastUsedAt = now;
        await db.SaveChangesAsync(ct);
        Context.Items[typeof(McpAccessToken)] = token;
        var identity = new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, token.UserId.ToString())], SchemeName);
        return AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(identity), SchemeName));
    }

    protected override Task HandleChallengeAsync(AuthenticationProperties properties)
    {
        if (InvalidOrigin)
        {
            Response.StatusCode = StatusCodes.Status403Forbidden;
            return Task.CompletedTask;
        }

        Response.Headers.WWWAuthenticate = oauth.Origin is null ? "Bearer"
            : $"Bearer resource_metadata=\"{oauth.Origin}{McpOAuth.MetadataPath}\", scope=\"tasks:read\"";
        return base.HandleChallengeAsync(properties);
    }
}
