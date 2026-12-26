using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using ModelContextProtocol.Client;
using ModelContextProtocol.Protocol;
using NextTodo.Api.Controllers;
using NextTodo.Application.Contracts;
using NextTodo.Infrastructure.Persistence;

namespace NextTodo.Api.Tests;

public sealed class McpTests
{
    private const string Tokens = "/api/mcp-tokens";
    private sealed record Grant(McpTokenDto Token, string Secret);

    private static async Task<Grant> Issue(TestApiClient user, Guid wid, params string[] writes)
    {
        var response = await user.PostJsonAsync(Tokens, new CreateMcpTokenRequest("Assistant", wid,
            ["tasks:read", .. writes], 1, true));
        Assert.True(response.Headers.CacheControl?.NoStore);
        return await TestApiClient.ReadJsonAsync<Grant>(response);
    }

    private static async Task<McpClient> Connect(HttpClient http, Grant grant)
    {
        http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", grant.Secret);
        return await McpClient.CreateAsync(new HttpClientTransport(new HttpClientTransportOptions
        {
            Endpoint = new Uri(http.BaseAddress!, "/api/mcp"),
            TransportMode = HttpTransportMode.StreamableHttp
        }, http));
    }

    private static async Task<string> Call(McpClient client, string tool, object args, bool error = false)
    {
        var result = await client.CallToolAsync("nexttodo_" + tool,
            JsonSerializer.Deserialize<Dictionary<string, object?>>(JsonSerializer.Serialize(args)));
        string text = string.Join("", result.Content.OfType<TextContentBlock>().Select(b => b.Text));
        Assert.True((result.IsError == true) == error, text);
        return text;
    }

    [Fact]
    public async Task Tools_UpgradeAndCreateOnce_EditWithoutCompleting_ThenComplete()
    {
        await using var factory = new TestWebApplicationFactory();
        var user = factory.CreateApiClient();
        var account = await user.RegisterAsync("admin@mcp.test", Guid.NewGuid().ToString("N"), "Owner");
        var workspaceId = account.Workspaces[0].Id;
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();
        await db.Database.ExecuteSqlRawAsync("DROP TABLE McpCreateRequests; DROP TABLE McpAccessTokens; PRAGMA user_version=14;");
        await DatabaseInitializer.InitializeAsync(factory.Services, db.Database.GetConnectionString()!, false);
        var grant = await Issue(user, workspaceId, "tasks:create", "tasks:update", "tasks:complete");
        using var http = factory.CreateClient();
        await using var client = await Connect(http, grant);
        var tools = await client.ListToolsAsync();
        Assert.Contains(tools, t => t.Name == "nexttodo_create_task");
        Assert.DoesNotContain(tools, t => t.Name.Contains("delete"));
        var spaces = await Call(client, "list_workspaces", new { });
        Assert.Contains(workspaceId.ToString(), spaces);
        Assert.DoesNotContain("inviteCode", spaces, StringComparison.OrdinalIgnoreCase);
        await Call(client, "list_projects", new { workspaceId });
        await Call(client, "list_tags", new { workspaceId });

        var requestId = Guid.NewGuid();
        await Call(client, "create_task", new { workspaceId, requestId, title = "Review", dueAt = "2027-01-01T00:30" }, true);
        var create = new { workspaceId, requestId, title = "Review", description = "Private details", dueAt = "2027-01-01T00:30:00+08:00" };
        await Call(client, "create_task", create);
        await Call(client, "create_task", create, true);
        var task = await db.Tasks.SingleAsync(t => t.WorkspaceId == workspaceId);
        Assert.Equal(new DateTime(2026, 12, 31, 16, 30, 0, DateTimeKind.Utc), task.DueAt);
        var taskId = task.Id;
        await Call(client, "search_tasks", new { workspaceId, limit = 101 }, true);
        var list = await Call(client, "search_tasks", new { workspaceId, query = "Review" });
        Assert.Contains("Review", list);
        Assert.DoesNotContain("Private details", list);
        Assert.Contains("Private details", await Call(client, "get_task", new { workspaceId, taskId }));
        var changed = await Call(client, "update_task", new { workspaceId, taskId, priority = "urgent", status = "done" });
        Assert.Contains("urgent", changed);
        Assert.Contains("todo", changed);
        Assert.Contains("done", await Call(client, "complete_task", new { workspaceId, taskId }));
        Assert.Contains("Review", await Call(client, "search_tasks", new { workspaceId, view = "completed" }));
    }

    [Fact]
    public async Task Grants_RequireConsent_RejectCookieOriginAndCrossWorkspaceAccess_AndRevoke()
    {
        await using var factory = new TestWebApplicationFactory();
        var owner = factory.CreateApiClient();
        var other = factory.CreateApiClient();
        var account = await owner.RegisterAsync("owner@mcp.test", Guid.NewGuid().ToString("N"), "Owner");
        var workspaceId = account.Workspaces[0].Id;
        var outsider = await other.RegisterAsync("member@mcp.test", Guid.NewGuid().ToString("N"), "Member");
        var request = new CreateMcpTokenRequest("Test", workspaceId, ["tasks:read"], 30, true);
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PostJsonAsync(Tokens, request with { Consent = false })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PostJsonAsync(Tokens, request with { Scopes = ["tasks:read", "admin"] })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await other.PostJsonAsync(Tokens, request)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await owner.PostJsonAsync(Tokens, request, false)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await owner.PostJsonAsync("/api/mcp", new { })).StatusCode);
        var grant = await Issue(owner, workspaceId);
        Assert.Equal(HttpStatusCode.NotFound, (await other.DeleteAsync($"{Tokens}/{grant.Token.Id}")).StatusCode);
        using var http = factory.CreateClient();
        await using var client = await Connect(http, grant);
        Assert.Equal(HttpStatusCode.Unauthorized, (await http.GetAsync(Tokens)).StatusCode);
        await Call(client, "search_tasks", new { workspaceId = outsider.Workspaces[0].Id }, true);
        await Call(client, "create_task", new { workspaceId, requestId = Guid.NewGuid(), title = "Blocked" }, true);
        var listing = await (await owner.GetAsync(Tokens)).Content.ReadAsStringAsync();
        Assert.DoesNotContain(grant.Secret, listing);
        Assert.DoesNotContain("hash", listing, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("\"lastUsedAt\":null", listing);
        using var invalid = new HttpRequestMessage(HttpMethod.Post, "/api/mcp");
        invalid.Headers.Add("Origin", "https://unexpected.invalid");
        Assert.Equal(HttpStatusCode.Forbidden, (await http.SendAsync(invalid)).StatusCode);
        (await owner.DeleteAsync($"{Tokens}/{grant.Token.Id}")).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Unauthorized, (await http.PostAsync("/api/mcp", null)).StatusCode);
    }

    [Fact]
    public async Task UpdateGrant_RestrictsFieldsAndHandlesExplicitDateBoundaries()
    {
        await using var factory = new TestWebApplicationFactory();
        var user = factory.CreateApiClient();
        var account = await user.RegisterAsync("edit@mcp.test", Guid.NewGuid().ToString("N"), "Editor");
        var workspaceId = account.Workspaces[0].Id;
        var path = $"/api/workspaces/{workspaceId}/tasks";
        var taskId = (await TestApiClient.ReadJsonAsync<TaskDto>(
            await user.PostJsonAsync(path, new { title = "Boundary" }))).Id;
        using var http = factory.CreateClient();
        await using var client = await Connect(http, await Issue(user, workspaceId, "tasks:update"));
        await Call(client, "complete_task", new { workspaceId, taskId }, true);
        await Call(client, "update_task", new { workspaceId, taskId, priority = "unknown" }, true);
        await Call(client, "update_task", new { workspaceId, taskId, status = "done" }, true);
        await Call(client, "update_task", new
        {
            workspaceId, taskId, title = "Boundary", status = "done", assigneeId = account.User.Id,
            dueAt = "2027-03-14T03:00:00-04:00"
        });
        var saved = await TestApiClient.ReadJsonAsync<TaskDto>(await user.GetAsync($"{path}/{taskId}"));
        Assert.Null(saved.AssigneeId);
        Assert.Null(saved.CompletedAt);
        Assert.Equal(new DateTime(2027, 3, 14, 7, 0, 0, DateTimeKind.Utc), saved.DueAt);
        Assert.DoesNotContain("Boundary", await Call(client, "search_tasks", new
        {
            workspaceId, dueFrom = "2027-03-14T01:00:00-05:00", dueBefore = "2027-03-14T07:00:00Z"
        }));
        Assert.Contains("Boundary", await Call(client, "search_tasks", new
        {
            workspaceId, dueFrom = "2027-03-14T07:00:00Z", dueBefore = "2027-03-15T00:00:00-04:00"
        }));
        await Call(client, "update_task", new { workspaceId, taskId, clearDueAt = true });
        Assert.Null((await TestApiClient.ReadJsonAsync<TaskDto>(await user.GetAsync($"{path}/{taskId}"))).DueAt);
    }

    [Fact]
    public async Task Member_LosesAccessOnRemovalAndExpiry()
    {
        var clock = new FakeTimeProvider(DateTimeOffset.UtcNow);
        await using var factory = new TestWebApplicationFactory(customTimeProvider: clock);
        var owner = factory.CreateApiClient();
        var member = factory.CreateApiClient();
        var team = (await owner.RegisterAsync("team@mcp.test", Guid.NewGuid().ToString("N"), "Team")).Workspaces[0];
        var account = await member.RegisterAsync("user@mcp.test", Guid.NewGuid().ToString("N"), "User");
        (await member.PostJsonAsync("/api/workspaces/join", new { team.InviteCode })).EnsureSuccessStatusCode();
        using var http = factory.CreateClient();
        await using var client = await Connect(http, await Issue(member, team.Id));
        await Call(client, "search_tasks", new { workspaceId = team.Id });
        await Call(client, "search_tasks", new { workspaceId = account.Workspaces[0].Id }, true);
        (await owner.DeleteAsync($"/api/workspaces/{team.Id}/members/{account.User.Id}")).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Unauthorized, (await http.PostAsync("/api/mcp", null)).StatusCode);
        using var personal = factory.CreateClient();
        await using var personalClient = await Connect(personal, await Issue(member, account.Workspaces[0].Id));
        clock.Advance(TimeSpan.FromDays(1));
        Assert.Equal(HttpStatusCode.Unauthorized, (await personal.PostAsync("/api/mcp", null)).StatusCode);
    }
}
