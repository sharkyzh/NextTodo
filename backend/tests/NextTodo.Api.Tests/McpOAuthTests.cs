using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.WebUtilities;
using ModelContextProtocol.Authentication;
using ModelContextProtocol.Client;
using ModelContextProtocol.Protocol;
using NextTodo.Api.Controllers;

namespace NextTodo.Api.Tests;

public sealed class McpOAuthTests
{
    private const string Site = "http://localhost:15173";
    private const string Resource = Site + "/api/mcp";
    private const string OAuth = "/api/mcp-oauth";
    private const string Callback = "http://127.0.0.1:15621/callback";
    private const string State = "client+state&a=b";
    // RFC 7636, Appendix B. The expected challenge is independent of the server implementation.
    private const string Verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
    private const string Challenge = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";

    private static async Task<string> Register(HttpClient http)
    {
        var response = await http.PostAsJsonAsync(OAuth + "/register", new
        {
            client_name = "Assistant", redirect_uris = new[] { Callback }, token_endpoint_auth_method = "none",
            grant_types = new[] { "authorization_code", "refresh_token" }
        });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await TestApiClient.ReadJsonAsync<JsonElement>(response)).GetProperty("client_id").GetString()!;
    }

    private static string Authorize(string clientId, string callback = Callback, string method = "S256",
        string resource = Resource, string scope = "tasks:read tasks:create") =>
        QueryHelpers.AddQueryString(OAuth + "/authorize", new Dictionary<string, string?>
        {
            ["client_id"] = clientId, ["response_type"] = "code", ["redirect_uri"] = callback,
            ["resource"] = resource, ["scope"] = scope, ["state"] = State,
            ["code_challenge_method"] = method, ["code_challenge"] = Challenge
        });

    private static async Task<string> Preview(TestApiClient user, string clientId, bool refresh = true)
    {
        var response = await user.GetAsync(Authorize(clientId));
        Assert.Equal(HttpStatusCode.Redirect, response.StatusCode);
        var location = response.Headers.Location!;
        Assert.Equal(Site + "/mcp/authorize", location.GetLeftPart(UriPartial.Path));
        Assert.StartsWith("#request=", location.Fragment);
        var request = location.Fragment["#request=".Length..];
        var preview = await TestApiClient.ReadJsonAsync<JsonElement>(
            await user.PostJsonAsync(OAuth + "/preview", new { request }));
        Assert.Equal("Assistant", preview.GetProperty("clientName").GetString());
        Assert.Equal(Callback, preview.GetProperty("redirectUri").GetString());
        Assert.Equal(refresh, preview.GetProperty("refreshEnabled").GetBoolean());
        Assert.Equal(["tasks:read", "tasks:create"], preview.GetProperty("scopes").EnumerateArray().Select(s => s.GetString()));
        return preview.GetProperty("ticket").GetString()!;
    }

    private static async Task<string> CallbackParameter(HttpResponseMessage response, string parameter)
    {
        var data = await TestApiClient.ReadJsonAsync<JsonElement>(response);
        var uri = new Uri(data.GetProperty("redirectUri").GetString()!);
        Assert.Equal(Callback, uri.GetLeftPart(UriPartial.Path));
        var query = QueryHelpers.ParseQuery(uri.Query);
        Assert.Equal(State, query["state"].ToString());
        Assert.False(query.ContainsKey(parameter == "code" ? "error" : "code"));
        return Assert.Single(query[parameter])!;
    }

    private static async Task<string> Approve(TestApiClient user, string clientId, Guid workspaceId)
    {
        var ticket = await Preview(user, clientId);
        return await CallbackParameter(await user.PostJsonAsync(OAuth + "/decision",
            new { ticket, workspaceId, approve = true, consent = true, scopes = new[] { "tasks:read" } }), "code");
    }

    private static Task<HttpResponseMessage> Exchange(HttpClient http, string clientId, string code,
        string verifier = Verifier, string resource = Resource, string callback = Callback, string? secret = null)
    {
        var data = new Dictionary<string, string>
        {
            ["grant_type"] = "authorization_code", ["client_id"] = clientId, ["resource"] = resource,
            ["code"] = code, ["code_verifier"] = verifier, ["redirect_uri"] = callback
        };
        if (secret is not null) data["client_secret"] = secret;
        return http.PostAsync(OAuth + "/token", new FormUrlEncodedContent(data));
    }

    private static Task<HttpResponseMessage> Refresh(HttpClient http, string clientId, string refresh) =>
        http.PostAsync(OAuth + "/token", new FormUrlEncodedContent(new Dictionary<string, string>
        {
            ["grant_type"] = "refresh_token", ["client_id"] = clientId,
            ["resource"] = Resource, ["refresh_token"] = refresh
        }));

    private static async Task<(string Access, string Refresh)> ReadTokens(HttpResponseMessage response)
    {
        var body = await TestApiClient.ReadJsonAsync<JsonElement>(response);
        Assert.True(response.Headers.CacheControl?.NoStore);
        Assert.Equal("Bearer", body.GetProperty("token_type").GetString(), ignoreCase: true);
        Assert.Equal("tasks:read", body.GetProperty("scope").GetString());
        Assert.Equal(3600, body.GetProperty("expires_in").GetInt32());
        return (body.GetProperty("access_token").GetString()!, body.GetProperty("refresh_token").GetString()!);
    }

    [Fact]
    public async Task Sdk_DiscoversAndRegistersClient_ThenCompletesAuthorizationAndReadsWorkspace()
    {
        await using var factory = new TestWebApplicationFactory();
        var user = factory.CreateApiClient();
        var wid = (await user.RegisterAsync("sdk@oauth.test", Guid.NewGuid().ToString("N"), "User")).Workspaces[0].Id;
        using var http = factory.CreateClient();
        var options = new HttpClientTransportOptions
        {
            Endpoint = new Uri(Resource),
            TransportMode = HttpTransportMode.StreamableHttp,
            OAuth = new ClientOAuthOptions
            {
                RedirectUri = new Uri(Callback),
                AuthorizationCallbackHandler = async (context, _) =>
                {
                    Assert.Equal(Site + OAuth + "/authorize", context.AuthorizationUri.GetLeftPart(UriPartial.Path));
                    var response = await user.GetAsync(context.AuthorizationUri.PathAndQuery);
                    Assert.Equal(HttpStatusCode.Redirect, response.StatusCode);
                    var request = response.Headers.Location!.Fragment["#request=".Length..];
                    var preview = await TestApiClient.ReadJsonAsync<JsonElement>(
                        await user.PostJsonAsync(OAuth + "/preview", new { request }));
                    var ticket = preview.GetProperty("ticket").GetString();
                    var result = await TestApiClient.ReadJsonAsync<JsonElement>(await user.PostJsonAsync(OAuth + "/decision",
                        new { ticket, approve = true, workspaceId = wid, scopes = new[] { "tasks:read" }, consent = true }));
                    var callback = new Uri(result.GetProperty("redirectUri").GetString()!);
                    Assert.Equal(Callback, callback.GetLeftPart(UriPartial.Path));
                    var query = QueryHelpers.ParseQuery(callback.Query);
                    return new AuthorizationResult
                    {
                        Code = query["code"].ToString(), State = query["state"].ToString(), Iss = query["iss"].ToString()
                    };
                }
            }
        };
        await using var client = await McpClient.CreateAsync(new HttpClientTransport(options, http));
        var result = await client.CallToolAsync("nexttodo_list_workspaces");
        Assert.Contains(result.Content.OfType<TextContentBlock>(), block => block.Text.Contains(wid.ToString()));
    }

    [Fact]
    public async Task NoPublicOrigin_LeavesOnlyExistingPatAuthentication()
    {
        await using var factory = new TestWebApplicationFactory();
        await using var host = factory.WithWebHostBuilder(web => web.UseSetting("Mcp:PublicOrigin", ""));
        using var http = host.CreateClient();
        var challenge = await http.PostAsync("/api/mcp", null);
        Assert.Equal(HttpStatusCode.Unauthorized, challenge.StatusCode);
        Assert.Equal("Bearer", challenge.Headers.WwwAuthenticate.ToString());
        Assert.Equal(HttpStatusCode.NotFound, (await http.GetAsync("/.well-known/oauth-authorization-server")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await http.PostAsJsonAsync(OAuth + "/register", new { })).StatusCode);
    }

    [Fact]
    public async Task SecretPost_RequiresRegisteredSecret_AndRespectsCodeOnlyRegistration()
    {
        await using var factory = new TestWebApplicationFactory();
        using var http = factory.CreateClient();
        var user = factory.CreateApiClient();
        var wid = (await user.RegisterAsync("secret@oauth.test", Guid.NewGuid().ToString("N"), "User")).Workspaces[0].Id;
        var registration = await TestApiClient.ReadJsonAsync<JsonElement>(await http.PostAsJsonAsync(OAuth + "/register",
            new { client_name = "Assistant", redirect_uris = new[] { Callback }, token_endpoint_auth_method = "client_secret_post" }));
        var id = registration.GetProperty("client_id").GetString()!;
        var ticket = await Preview(user, id, refresh: false);
        var decision = new { ticket, approve = true, workspaceId = wid, scopes = new[] { "tasks:read" }, consent = true };
        var code = await CallbackParameter(await user.PostJsonAsync(OAuth + "/decision", decision), "code");
        Assert.Equal(HttpStatusCode.BadRequest, (await user.PostJsonAsync(OAuth + "/decision", decision)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Exchange(http, id, code)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Exchange(http, id, code, secret: "wrong")).StatusCode);
        var tokens = await TestApiClient.ReadJsonAsync<JsonElement>(await Exchange(http, id, code,
            secret: registration.GetProperty("client_secret").GetString()));
        Assert.False(tokens.TryGetProperty("refresh_token", out _));
        Assert.Equal(3600, tokens.GetProperty("expires_in").GetInt32());
    }

    [Fact]
    public async Task Discovery_AdvertisesConfiguredOriginAndPkce_DespiteUntrustedForwardedHeaders()
    {
        await using var factory = new TestWebApplicationFactory();
        using var http = factory.CreateClient();
        http.DefaultRequestHeaders.Host = "untrusted.invalid";
        http.DefaultRequestHeaders.Add("X-Forwarded-Host", "untrusted.invalid");
        var challenge = await http.PostAsync("/api/mcp", null);
        Assert.Equal(HttpStatusCode.Unauthorized, challenge.StatusCode);
        const string path = "/.well-known/oauth-protected-resource/api/mcp";
        Assert.Contains($"resource_metadata=\"{Site}{path}\"", challenge.Headers.WwwAuthenticate.ToString());
        var metadata = await http.GetFromJsonAsync<JsonElement>(path);
        Assert.Equal(Resource, metadata.GetProperty("resource").GetString());
        Assert.Equal(Site, Assert.Single(metadata.GetProperty("authorization_servers").EnumerateArray()).GetString());
        var server = await http.GetFromJsonAsync<JsonElement>("/.well-known/oauth-authorization-server");
        Assert.Equal(Site, server.GetProperty("issuer").GetString());
        Assert.Equal(Site + OAuth + "/authorize", server.GetProperty("authorization_endpoint").GetString());
        Assert.Equal(Site + OAuth + "/token", server.GetProperty("token_endpoint").GetString());
        Assert.Equal(Site + OAuth + "/register", server.GetProperty("registration_endpoint").GetString());
        Assert.Equal("S256", Assert.Single(server.GetProperty("code_challenge_methods_supported").EnumerateArray()).GetString());
    }

    [Fact]
    public async Task BrowserConsent_RejectsUnsafeRequestsAndPrivilegeEscalation_DenialPreservesState()
    {
        await using var factory = new TestWebApplicationFactory();
        var anonymous = factory.CreateApiClient(false);
        var invalid = await anonymous.PostJsonAsync(OAuth + "/register", new
        {
            client_name = "Unsafe", redirect_uris = new[] { "http://unsafe.example/cb" }, token_endpoint_auth_method = "none"
        });
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        var id = await Register(anonymous.Http);
        foreach (var url in new[] { Authorize(id, callback: Callback + "/other"), Authorize(id, method: "plain"),
                     Authorize(id, resource: Site + "/api/auth"), Authorize(id, scope: "tasks:read admin") })
        {
            var response = await anonymous.GetAsync(url);
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            Assert.Null(response.Headers.Location);
        }

        var user = factory.CreateApiClient();
        var other = factory.CreateApiClient();
        var account = await user.RegisterAsync("user@oauth.test", Guid.NewGuid().ToString("N"), "User");
        var outsider = await other.RegisterAsync("other@oauth.test", Guid.NewGuid().ToString("N"), "Other");
        var ticket = await Preview(user, id);
        var decision = new { ticket, workspaceId = account.Workspaces[0].Id, approve = true, consent = true, scopes = new[] { "tasks:read" } };
        const string path = OAuth + "/decision";
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.PostJsonAsync(path, decision, true)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await user.PostJsonAsync(path, decision, false)).StatusCode);
        var foreign = decision with { workspaceId = outsider.Workspaces[0].Id };
        Assert.False((await other.PostJsonAsync(path, foreign)).IsSuccessStatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await user.PostJsonAsync(path, foreign)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await user.PostJsonAsync(path, decision with { consent = false })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await user.PostJsonAsync(path,
            decision with { scopes = new[] { "tasks:read", "tasks:update" } })).StatusCode);
        var denial = await user.PostJsonAsync(path, new { ticket, approve = false });
        Assert.Equal("access_denied", await CallbackParameter(denial, "error"));
        Assert.Empty(await TestApiClient.ReadJsonAsync<McpTokenDto[]>(await user.GetAsync("/api/mcp-tokens")));
    }

    [Fact]
    public async Task Code_RequiresOriginalClientResourceRedirectAndVerifier_IsShortLivedAndSingleUse()
    {
        var clock = new FakeTimeProvider(DateTimeOffset.UtcNow);
        await using var factory = new TestWebApplicationFactory(customTimeProvider: clock);
        using var http = factory.CreateClient();
        var user = factory.CreateApiClient();
        var wid = (await user.RegisterAsync("code@oauth.test", Guid.NewGuid().ToString("N"), "User")).Workspaces[0].Id;
        var id = await Register(http);
        Task<string> Code() => Approve(user, id, wid);
        Assert.Equal(HttpStatusCode.BadRequest, (await Exchange(http, id, await Code(), verifier: Verifier + "x")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Exchange(http, id, await Code(), resource: Site + "/api/auth")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Exchange(http, id, await Code(), callback: Callback + "/other")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Exchange(http, await Register(http), await Code())).StatusCode);
        var code = await Code();
        await ReadTokens(await Exchange(http, id, code));
        var replay = await Exchange(http, id, code);
        Assert.Equal(HttpStatusCode.BadRequest, replay.StatusCode);
        var error = await replay.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("invalid_grant", error.GetProperty("error").GetString());
        var expired = await Code();
        clock.Advance(TimeSpan.FromMinutes(2));
        Assert.Equal(HttpStatusCode.BadRequest, (await Exchange(http, id, expired)).StatusCode);
    }

    [Fact]
    public async Task OAuth_EnforcesApprovedReadScope_AndSettingsRevocationLeavesPatWorking()
    {
        await using var factory = new TestWebApplicationFactory();
        var user = factory.CreateApiClient();
        var wid = (await user.RegisterAsync("read@oauth.test", Guid.NewGuid().ToString("N"), "User")).Workspaces[0].Id;
        using var http = factory.CreateClient();
        var id = await Register(http);
        var tokens = await ReadTokens(await Exchange(http, id, await Approve(user, id, wid)));
        var grant = Assert.Single(await TestApiClient.ReadJsonAsync<McpTokenDto[]>(await user.GetAsync("/api/mcp-tokens")));
        Assert.Equal(wid, grant.WorkspaceId);
        Assert.Equal(["tasks:read"], grant.Scopes);
        var pat = await TestApiClient.ReadJsonAsync<JsonElement>(await user.PostJsonAsync("/api/mcp-tokens",
            new CreateMcpTokenRequest("CLI", wid, ["tasks:read"], 1, true)));
        http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", tokens.Access);
        Assert.Equal(HttpStatusCode.Unauthorized, (await http.GetAsync("/api/mcp-tokens")).StatusCode);
        await using var client = await McpClient.CreateAsync(new HttpClientTransport(new HttpClientTransportOptions
        {
            Endpoint = new Uri(http.BaseAddress!, "/api/mcp"), TransportMode = HttpTransportMode.StreamableHttp
        }, http));
        var list = await client.CallToolAsync("nexttodo_list_workspaces");
        Assert.Contains(list.Content.OfType<TextContentBlock>(), block => block.Text.Contains(wid.ToString()));
        var create = await client.CallToolAsync("nexttodo_create_task", new Dictionary<string, object?>
        {
            ["workspaceId"] = wid, ["requestId"] = Guid.NewGuid(), ["title"] = "Blocked"
        });
        Assert.True(create.IsError);
        (await user.DeleteAsync($"/api/mcp-tokens/{grant.Id}")).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Unauthorized, (await http.PostAsync("/api/mcp", null)).StatusCode);
        http.DefaultRequestHeaders.Authorization = null;
        Assert.Equal(HttpStatusCode.BadRequest, (await Refresh(http, id, tokens.Refresh)).StatusCode);
        http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", pat.GetProperty("secret").GetString());
        var patList = await client.CallToolAsync("nexttodo_list_workspaces");
        Assert.Contains(patList.Content.OfType<TextContentBlock>(), block => block.Text.Contains(wid.ToString()));
    }

    [Fact]
    public async Task Refresh_PreservesScopeSet_AndRetiredAccessTokenCannotRevokeItsSuccessor()
    {
        await using var factory = new TestWebApplicationFactory();
        using var http = factory.CreateClient();
        var user = factory.CreateApiClient();
        var workspaceId = (await user.RegisterAsync("scope@oauth.test", Guid.NewGuid().ToString("N"), "User")).Workspaces[0].Id;
        var id = await Register(http);
        var ticket = await Preview(user, id);
        var code = await CallbackParameter(await user.PostJsonAsync(OAuth + "/decision", new
        {
            ticket, workspaceId, approve = true, consent = true, scopes = new[] { "tasks:read", "tasks:create" }
        }), "code");
        var first = await TestApiClient.ReadJsonAsync<JsonElement>(await Exchange(http, id, code));
        Task<HttpResponseMessage> Renew(string scope) => http.PostAsync(OAuth + "/token",
            new FormUrlEncodedContent(new Dictionary<string, string>
            {
                ["grant_type"] = "refresh_token", ["client_id"] = id, ["scope"] = scope,
                ["refresh_token"] = first.GetProperty("refresh_token").GetString()!
            }));
        Assert.Equal(HttpStatusCode.BadRequest, (await Renew("tasks:read tasks:update")).StatusCode);
        var second = await TestApiClient.ReadJsonAsync<JsonElement>(await Renew("tasks:create tasks:read"));
        Assert.Equal("tasks:read tasks:create", second.GetProperty("scope").GetString());
        var stale = await http.PostAsync(OAuth + "/revoke", new FormUrlEncodedContent(new Dictionary<string, string>
        {
            ["client_id"] = id, ["token"] = first.GetProperty("access_token").GetString()!
        }));
        Assert.Equal(HttpStatusCode.OK, stale.StatusCode);
        var renewed = await Refresh(http, id, second.GetProperty("refresh_token").GetString()!);
        Assert.Equal(HttpStatusCode.OK, renewed.StatusCode);
    }

    [Fact]
    public async Task Refresh_Rotates_AndReplayOrExplicitRevocationInvalidatesTheGrant()
    {
        var clock = new FakeTimeProvider(DateTimeOffset.UtcNow);
        await using var factory = new TestWebApplicationFactory(customTimeProvider: clock);
        using var http = factory.CreateClient();
        var user = factory.CreateApiClient();
        var wid = (await user.RegisterAsync("refresh@oauth.test", Guid.NewGuid().ToString("N"), "User")).Workspaces[0].Id;
        var id = await Register(http);
        var tokens = await ReadTokens(await Exchange(http, id, await Approve(user, id, wid)));
        var revoked = await ReadTokens(await Exchange(http, id, await Approve(user, id, wid)));
        var expiring = await ReadTokens(await Exchange(http, id, await Approve(user, id, wid)));
        var revoke = await http.PostAsync(OAuth + "/revoke", new FormUrlEncodedContent(new Dictionary<string, string>
        {
            ["client_id"] = id, ["token"] = revoked.Refresh, ["token_type_hint"] = "refresh_token"
        }));
        Assert.Equal(HttpStatusCode.OK, revoke.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Refresh(http, id, revoked.Refresh)).StatusCode);
        using var mcp = factory.CreateClient();
        mcp.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", revoked.Access);
        Assert.Equal(HttpStatusCode.Unauthorized, (await mcp.PostAsync("/api/mcp", null)).StatusCode);
        clock.Advance(TimeSpan.FromHours(1));
        mcp.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", tokens.Access);
        Assert.Equal(HttpStatusCode.Unauthorized, (await mcp.PostAsync("/api/mcp", null)).StatusCode);
        var rotated = await ReadTokens(await Refresh(http, id, tokens.Refresh));
        Assert.NotEqual(tokens.Refresh, rotated.Refresh);
        Assert.Equal(HttpStatusCode.BadRequest, (await Refresh(http, id, tokens.Refresh)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Refresh(http, id, rotated.Refresh)).StatusCode);
        mcp.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", rotated.Access);
        Assert.Equal(HttpStatusCode.Unauthorized, (await mcp.PostAsync("/api/mcp", null)).StatusCode);

        var renewed = await ReadTokens(await Refresh(http, id, expiring.Refresh));
        clock.Advance(TimeSpan.FromDays(30) - TimeSpan.FromHours(1));
        Assert.Equal(HttpStatusCode.BadRequest, (await Refresh(http, id, renewed.Refresh)).StatusCode);
    }
}
