using System.Net;
using System.Text.Json;
using NextTodo.Application.Contracts;
using NextTodo.Infrastructure.Persistence;

namespace NextTodo.Api.Tests;

public sealed class SortingTests
{
    [Fact]
    public async Task ProjectOrder_RequiresAdminAndExactlyTheActiveWorkspaceSet()
    {
        await using var factory = new TestWebApplicationFactory();
        var admin = factory.CreateApiClient();
        var member = factory.CreateApiClient();
        var ws = (await admin.RegisterAsync("admin@order.test", Guid.NewGuid().ToString(), "Admin")).Workspaces[0];
        var other = (await member.RegisterAsync("member@order.test", Guid.NewGuid().ToString(), "Member")).Workspaces[0];
        var path = $"/api/workspaces/{ws.Id}/projects";
        var foreign = await TestApiClient.ReadJsonAsync<ProjectDto>(await member.PostJsonAsync(
            $"/api/workspaces/{other.Id}/projects", new { name = "Other", color = "#123456" }));
        async Task<Guid> Create(string name) => (await TestApiClient.ReadJsonAsync<ProjectDto>(
            await admin.PostJsonAsync(path, new { name, color = "#123456" }))).Id;
        var a = await Create("A");
        var b = await Create("B");
        var c = await Create("C");
        (await admin.PatchJsonAsync($"{path}/{b}", new { isArchived = true })).EnsureSuccessStatusCode();
        Task<HttpResponseMessage> Order(TestApiClient client, params Guid[] orderedProjectIds) =>
            client.PostJsonAsync(path + "/reorder", new { orderedProjectIds });
        Assert.Equal(HttpStatusCode.Forbidden, (await Order(member, c, a)).StatusCode);
        (await member.PostJsonAsync("/api/workspaces/join", new { ws.InviteCode })).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Forbidden, (await Order(member, c, a)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Order(admin, a, a)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await Order(admin, c)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await Order(admin, c, b)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await Order(admin, c, foreign.Id)).StatusCode);
        async Task<Guid[]> Read() => (await TestApiClient.ReadJsonAsync<ListResponse<ProjectDto>>(
            await member.GetAsync(path))).Items.Select(p => p.Id).ToArray();
        Assert.Equal(new[] { a, b, c }, await Read());
        (await Order(admin, c, a)).EnsureSuccessStatusCode();
        var d = await Create("D");
        (await admin.PatchJsonAsync($"{path}/{b}", new { isArchived = false })).EnsureSuccessStatusCode();
        Assert.Equal(new[] { c, b, a, d }, await Read());
    }

    [Fact]
    public async Task SortPreferences_ArePrivateAndValidated_AndSharedViewsCarryTheirOwnRules()
    {
        await using var factory = new TestWebApplicationFactory();
        var owner = factory.CreateApiClient();
        var reader = factory.CreateApiClient();
        var ws = (await owner.RegisterAsync("owner@sort.test", Guid.NewGuid().ToString(), "Owner")).Workspaces[0];
        await reader.RegisterAsync("reader@sort.test", Guid.NewGuid().ToString(), "Reader");
        var path = $"/api/workspaces/{ws.Id}/library/views";
        var endpoint = path + "/sort/all";
        var rules = new[] { new { field = "priority", direction = "desc" }, new { field = "dueAt", direction = "asc" } };
        Assert.Equal(HttpStatusCode.Forbidden, (await reader.PostJsonAsync(endpoint, rules)).StatusCode);
        (await reader.PostJsonAsync("/api/workspaces/join", new { ws.InviteCode })).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PostJsonAsync(path + "/sort/" + Guid.NewGuid(), rules)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PostJsonAsync(endpoint, new[] { rules[0], rules[0] })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PostJsonAsync(endpoint, new[] { new { field = "title", direction = "bad" } })).StatusCode);
        (await owner.PostJsonAsync(endpoint, rules)).EnsureSuccessStatusCode();
        async Task<JsonElement> Read(TestApiClient client) =>
            (await TestApiClient.ReadJsonAsync<JsonElement>(await client.GetAsync(path))).GetProperty("taskSorts");
        Assert.Equal("dueAt", (await Read(owner)).GetProperty("all")[1].GetProperty("field").GetString());
        Assert.Empty((await Read(reader)).EnumerateObject());
        object Shared(object sort) => new
        {
            name = "Shared", shared = true, view = new
            {
                scope = new { kind = "view", view = "all" }, presentation = "list", includeCompleted = false,
                filters = new { assigneeId = "me", priority = "", status = "", tagId = "" }, sort
            }
        };
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PostJsonAsync(path, Shared(new[] { new { field = "unknown", direction = "asc" } }))).StatusCode);
        (await owner.PostJsonAsync(path, Shared(rules))).EnsureSuccessStatusCode();
        (await owner.PostJsonAsync(endpoint, Array.Empty<object>())).EnsureSuccessStatusCode();
        Assert.Empty((await Read(owner)).EnumerateObject());
        var shared = Assert.Single((await TestApiClient.ReadJsonAsync<ListResponse<LibraryItem>>(await reader.GetAsync(path))).Items);
        Assert.Equal("priority", shared.Data.GetProperty("sort")[0].GetProperty("field").GetString());
    }
}
