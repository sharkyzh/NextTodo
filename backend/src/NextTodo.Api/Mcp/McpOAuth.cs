using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.Caching.Memory;

namespace NextTodo.Api.Mcp;

// Only the public protocol endpoints accept POSTs without a NextTodo session or CSRF header.
[AttributeUsage(AttributeTargets.Method)]
internal sealed class McpProtocolAttribute : Attribute, IAllowAnonymous;

internal static class McpScopes
{
    internal static readonly string[] All = ["tasks:read", "tasks:create", "tasks:update", "tasks:complete"];

    internal static bool Valid(string[] scopes, string[] allowed) =>
        scopes.Length > 0 && scopes.Length <= allowed.Length && scopes.Contains("tasks:read")
        && !scopes.Except(allowed).Any() && scopes.Distinct().Count() == scopes.Length;
}

internal sealed record OAuthClient(string Name, string[] RedirectUris, bool Refresh, string? SecretHash);
internal sealed record AuthorizationRequest(string ClientHash, string Name, bool Refresh, string RedirectUri,
    string? State, string Challenge, string[] Scopes);
internal sealed record ConsentTicket(string Request, Guid UserId, int Version);
internal sealed record AuthorizationCode(AuthorizationRequest Request, Guid UserId, int Version,
    Guid WorkspaceId, string Scopes);
internal sealed record RefreshToken(Guid GrantId, string ClientHash);
internal sealed record AccessToken(Guid GrantId, string ClientHash, string GrantHash, DateTime ExpiresAt);

public sealed class McpOAuth
{
    internal const string MetadataPath = "/.well-known/oauth-protected-resource/api/mcp";
    internal string? Origin { get; }
    internal string Resource => Origin + "/api/mcp";

    private readonly IDataProtector _protector;
    private readonly IMemoryCache _cache;
    private readonly TimeProvider _clock;
    private readonly Lock _gate = new();

    public McpOAuth(IConfiguration configuration, IHostEnvironment environment,
        IDataProtectionProvider provider, IMemoryCache cache, TimeProvider clock)
    {
        var origin = configuration["Mcp:PublicOrigin"] ?? (environment.IsDevelopment() ? "http://localhost:15173" : null);
        if (!string.IsNullOrWhiteSpace(origin))
        {
            if (!ValidUrl(origin, out var uri) || uri.GetLeftPart(UriPartial.Authority) != origin.TrimEnd('/'))
                throw new InvalidOperationException("Mcp:PublicOrigin must be an HTTPS origin or a local loopback origin.");
            Origin = uri.GetLeftPart(UriPartial.Authority);
        }
        // Bind every protected value to the canonical MCP resource, never the incoming Host header.
        _protector = provider.CreateProtector("NextTodo.McpOAuth.v1", Resource);
        _cache = cache;
        _clock = clock;
    }

    internal static bool ValidUrl(string value, out Uri uri)
    {
        uri = null!;
        if (string.IsNullOrEmpty(value) || value.Any(c => char.IsControl(c) || char.IsWhiteSpace(c))
            || value.Contains('\\') || value.Contains('#')
            || !Uri.TryCreate(value, UriKind.Absolute, out var parsed) || !parsed.IsWellFormedOriginalString()
            || parsed.UserInfo.Length != 0 || parsed.Host.Length == 0 || parsed.Port == 0) return false;

        uri = parsed;
        return uri.Scheme == Uri.UriSchemeHttps
            || uri.Scheme == Uri.UriSchemeHttp && uri.Host is "localhost" or "127.0.0.1" or "[::1]";
    }

    internal static bool MatchesRedirect(string registered, string requested)
    {
        if (registered == requested) return true;
        // Native applications can open a new ephemeral loopback port on each login (RFC 8252).
        if (!ValidUrl(requested, out var uri) || uri.Scheme != Uri.UriSchemeHttp) return false;
        static string WithoutPort(string url)
        {
            var end = url.IndexOfAny(['/', '?'], "http://".Length);
            if (end < 0) end = url.Length;
            var colon = url.LastIndexOf(':', end - 1);
            return colon >= "http://".Length && url.LastIndexOf(']', end - 1) < colon
                ? url[..colon] + url[end..] : url;
        }
        return registered.StartsWith("http://", StringComparison.OrdinalIgnoreCase)
            && WithoutPort(registered) == WithoutPort(requested);
    }

    internal static bool VerifyPkce(string verifier, string challenge) =>
        verifier.Length is >= 43 and <= 128
        && verifier.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '.' or '_' or '~')
        && WebEncoders.Base64UrlEncode(SHA256.HashData(Encoding.ASCII.GetBytes(verifier))) == challenge;

    internal string Protect<T>(T value) =>
        _protector.CreateProtector(typeof(T).Name).Protect(JsonSerializer.Serialize(value));

    internal T? Read<T>(string? encoded) where T : class
    {
        if (Origin is null || encoded is not { Length: > 0 and <= 2048 }) return null;
        try
        {
            return JsonSerializer.Deserialize<T>(_protector.CreateProtector(typeof(T).Name).Unprotect(encoded));
        }
        catch (CryptographicException)
        {
            return null;
        }
    }

    // Only short-lived handshakes are local. The durable grant and its revocation live in McpAccessTokens.
    internal string Save<T>(T value, int minutes) where T : class
    {
        var id = WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(32));
        _cache.Set((typeof(T), id), (value, _clock.GetUtcNow().AddMinutes(minutes)), TimeSpan.FromMinutes(minutes));
        return id;
    }

    internal T? Lookup<T>(string? id, bool consume = false) where T : class
    {
        if (id is not { Length: 43 }) return null;
        var key = (typeof(T), id);
        lock (_gate)
        {
            if (!_cache.TryGetValue(key, out (T Value, DateTimeOffset Expires) entry)
                || entry.Expires <= _clock.GetUtcNow()) return null;
            if (consume) _cache.Remove(key);
            return entry.Value;
        }
    }
}
