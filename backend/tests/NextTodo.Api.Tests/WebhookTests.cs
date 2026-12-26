using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using NextTodo.Application.Contracts;
using NextTodo.Application.Notifications;
using NextTodo.Infrastructure.Persistence;

namespace NextTodo.Api.Tests;

public sealed class WebhookTests
{
    private sealed record Delivery(Uri Url, string Body, string Event, Guid Id, string Timestamp, string Signature)
    {
        public JsonElement Json => JsonSerializer.Deserialize<JsonElement>(Body);
    }

    private sealed class Receiver : HttpMessageHandler, IHttpClientFactory
    {
        public List<Delivery> Requests { get; } = [];
        public HttpStatusCode Status { get; set; } = HttpStatusCode.NoContent;
        public HttpClient CreateClient(string name) => new(this, false);

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Assert.Equal(HttpMethod.Post, request.Method);
            Assert.Equal("application/json", request.Content!.Headers.ContentType!.MediaType);
            string Header(string name) => Assert.Single(request.Headers.GetValues("X-NextTodo-" + name));
            Requests.Add(new(request.RequestUri!, await request.Content.ReadAsStringAsync(ct),
                Header("Event"), Guid.Parse(Header("Event-Id")), Header("Timestamp"), Header("Signature")));
            var response = new HttpResponseMessage(Status);
            if (Status == HttpStatusCode.TooManyRequests) response.Headers.RetryAfter = new(TimeSpan.FromMinutes(3));
            return response;
        }
    }

    private static SavePushChannel Hook(string name, string mode = "private")
        => new(null, "webhook", name, mode, null, null, true, true, true, true, true,
            new PushCredentials($"https://receiver.test/{name}", Secret: Guid.NewGuid().ToString("N")),
            Creation: true, StatusChange: true, Deletion: true);

    [Fact]
    public async Task UpgradeFromThirteen_PreservesOldChannelsAndAllowsIndependentTeamWebhooks()
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        var account = await client.RegisterAsync("upgrade@hook.test", Guid.NewGuid().ToString("N"), "Owner");
        var path = $"/api/workspaces/{account.Workspaces[0].Id}";
        var team = path + "/push/team";
        var legacy = Hook("Group") with { Platform = "wecom",
            Credentials = new PushCredentials("https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=" + Guid.NewGuid().ToString("N")) };
        var group = await TestApiClient.ReadJsonAsync<PushChannelDto>(await client.PutJsonAsync(team, legacy));
        (await client.PostJsonAsync(path + "/tasks", new { title = "Existing" })).EnsureSuccessStatusCode();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();
        await db.Database.ExecuteSqlRawAsync("""
            ALTER TABLE PushDeliveries DROP COLUMN WebhookPayload;
            DROP INDEX IX_PushChannels_WorkspaceId_Platform;
            CREATE UNIQUE INDEX IX_PushChannels_WorkspaceId_Platform ON PushChannels (WorkspaceId, Platform) WHERE UserId IS NULL;
            PRAGMA user_version = 13;
            """);
        await DatabaseInitializer.InitializeAsync(factory.Services, db.Database.GetConnectionString()!, false);

        Assert.Equal(HttpStatusCode.Conflict, (await client.PutJsonAsync(team, legacy)).StatusCode);
        var pending = Assert.Single(await TestApiClient.ReadJsonAsync<PushLogDto[]>(await client.GetAsync(team + "/history")));
        Assert.Equal(group.Id, pending.ChannelId);
        Assert.Equal("pending", pending.State);
        var a = Hook("alpha");
        var first = await TestApiClient.ReadJsonAsync<PushChannelDto>(await client.PutJsonAsync(team, a));
        var second = await TestApiClient.ReadJsonAsync<PushChannelDto>(await client.PutJsonAsync(team, Hook("beta")));
        Assert.NotEqual(first.Id, second.Id);
        Assert.Equal(HttpStatusCode.Conflict, (await client.PutJsonAsync(team, a)).StatusCode);
        (await client.PutJsonAsync(team, a with { Id = first.Id, Enabled = false, Credentials = null })).EnsureSuccessStatusCode();
        var list = await client.GetAsync(team);
        var json = await list.Content.ReadAsStringAsync();
        Assert.DoesNotContain(a.Credentials!.Address, json);
        Assert.DoesNotContain(a.Credentials.Secret!, json);
        var channels = await TestApiClient.ReadJsonAsync<PushChannelDto[]>(list);
        Assert.False(Assert.Single(channels, c => c.Id == first.Id).Enabled);
        Assert.True(Assert.Single(channels, c => c.Id == second.Id).Enabled);
        Assert.Equal(3, channels.Length);
        (await client.DeleteAsync($"{team}/{first.Id}")).EnsureSuccessStatusCode();
        Assert.Contains(await TestApiClient.ReadJsonAsync<PushChannelDto[]>(await client.GetAsync(team)), c => c.Id == second.Id);
    }

    [Fact]
    public async Task TeamOnly_RejectsUnsafeTargetsAndScopesInternalExceptionsToOneWorkspaceAndUrl()
    {
        var http = new Receiver();
        await using var factory = new TestWebApplicationFactory();
        await using var app = factory.WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<IHttpClientFactory>(http)));
        var owner = new TestApiClient(app.CreateClient());
        var member = new TestApiClient(app.CreateClient());
        var ws = (await owner.RegisterAsync("owner@hook.test", Guid.NewGuid().ToString("N"), "Owner")).Workspaces[0];
        var other = (await member.RegisterAsync("member@hook.test", Guid.NewGuid().ToString("N"), "Member")).Workspaces[0];
        (await member.PostJsonAsync("/api/workspaces/join", new { inviteCode = ws.InviteCode })).EnsureSuccessStatusCode();
        var path = $"/api/workspaces/{ws.Id}/push";
        var team = path + "/team";
        var request = Hook("internal");
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PutJsonAsync(path + "/personal", request)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await member.PutJsonAsync(team, request)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PutJsonAsync(team,
            request with { Credentials = new PushCredentials("https://receiver.test/", Secret: "short") })).StatusCode);

        var config = app.Services.GetRequiredService<IConfiguration>();
        var key = $"Webhooks:InternalTargets:{ws.Id}:0";
        const string target = "http://10.0.1.4:5678/hooks/a";
        config[key] = target;
        config[$"Webhooks:InternalTargets:{ws.Id}:1"] = "http://127.0.0.1/";
        config[$"Webhooks:InternalTargets:{ws.Id}:2"] = "http://[fd00:ec2::254]/";
        config[$"Webhooks:InternalTargets:{ws.Id}:3"] = "http://[fd20:ce::254]/";
        foreach (var url in new[] { "http://127.0.0.1/", "https://[::1]/", "https://[::ffff:10.0.0.2]/",
            "http://[fd00:ec2::254]/", "http://[fd20:ce::254]/",
            "https://[fe80::1]/", "https://169.254.169.254/", "https://localhost/", "https://127.1/",
            "https://192.168.1.9/", "https://[fc00::1]/", "https://100.100.100.200/", "http://receiver.test/",
            "https://user@receiver.test/", "https://receiver.test/#frag", target + "b", target + "?q=1" })
        {
            Assert.Equal(HttpStatusCode.BadRequest, (await owner.PutJsonAsync(team,
                request with { Credentials = request.Credentials! with { Address = url } })).StatusCode);
        }
        request = request with { Credentials = request.Credentials! with { Address = target } };
        Assert.Equal(HttpStatusCode.BadRequest, (await member.PutJsonAsync($"/api/workspaces/{other.Id}/push/team", request)).StatusCode);
        var channel = await TestApiClient.ReadJsonAsync<PushChannelDto>(await owner.PutJsonAsync(team, request));
        var test = $"{team}/{channel.Id}/test";
        Assert.Equal(HttpStatusCode.Forbidden, (await member.PostEmptyAsync(test)).StatusCode);
        config[key] = null;
        var result = await TestApiClient.ReadJsonAsync<PushLogDto>(await owner.PostEmptyAsync(test));
        Assert.Equal("blocked", result.Failure);
        Assert.Empty(http.Requests);
    }

    [Fact]
    public async Task SignedSnapshots_RetryIdenticalBodyAndKeepOnlyPermittedFieldsPerChannel()
    {
        var clock = new FakeTimeProvider(DateTimeOffset.UtcNow);
        var http = new Receiver();
        await using var factory = new TestWebApplicationFactory(customTimeProvider: clock);
        await using var app = factory.WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<IHttpClientFactory>(http)));
        var client = new TestApiClient(app.CreateClient());
        var account = await client.RegisterAsync("snapshot@hook.test", Guid.NewGuid().ToString("N"), "Owner");
        var wid = account.Workspaces[0].Id;
        var path = $"/api/workspaces/{wid}";
        var team = path + "/push/team";
        var project = await TestApiClient.ReadJsonAsync<ProjectDto>(await client.PostJsonAsync(path + "/projects",
            new { name = "Roadmap", color = "#4F46E5" }));
        var detail = Hook("detail", "detail") with { ProjectIds = [project.Id], Assignment = false };
        var channel = await TestApiClient.ReadJsonAsync<PushChannelDto>(await client.PutJsonAsync(team, detail));
        var test = await TestApiClient.ReadJsonAsync<PushLogDto>(await client.PostEmptyAsync($"{team}/{channel.Id}/test"));
        Assert.Equal("sent", test.State);
        var probe = Assert.Single(http.Requests);
        Assert.Equal("webhook.test", probe.Event);
        Assert.Empty(probe.Json.GetProperty("data").EnumerateObject());
        http.Requests.Clear();
        (await client.PostJsonAsync(path + "/tasks", new { title = "Outside" })).EnsureSuccessStatusCode();
        (await client.PutJsonAsync(team, Hook("minimal") with { Assignment = false })).EnsureSuccessStatusCode();
        (await client.PutJsonAsync(team, Hook("summary", "brief") with { Assignment = false })).EnsureSuccessStatusCode();
        var dueAt = clock.GetUtcNow().AddDays(1);
        var task = await TestApiClient.ReadJsonAsync<TaskDto>(await client.PostJsonAsync(path + "/tasks",
            new { title = "初始标题", description = "do-not-share", projectId = project.Id, dueAt, assigneeId = account.User.Id }));
        var url = $"{path}/tasks/{task.Id}";
        (await client.PatchJsonAsync(url, new { title = "Renamed" })).EnsureSuccessStatusCode();
        using var scope = app.Services.CreateScope();
        var dispatcher = scope.ServiceProvider.GetRequiredService<PushDispatcher>();
        http.Status = HttpStatusCode.ServiceUnavailable;
        await dispatcher.DispatchAsync(default);
        Assert.Equal(3, http.Requests.Count);
        var sent = Assert.Single(http.Requests, r => r.Url.AbsolutePath == "/detail");
        Assert.Equal("task.created", sent.Event);
        Assert.Equal(sent.Id, sent.Json.GetProperty("eventId").GetGuid());
        Assert.Equal(wid, sent.Json.GetProperty("workspaceId").GetGuid());
        Assert.Equal("1.0", sent.Json.GetProperty("version").GetString());
        Assert.Equal(clock.GetUtcNow().ToUnixTimeSeconds().ToString(), sent.Timestamp);
        var expected = HMACSHA256.HashData(Encoding.UTF8.GetBytes(detail.Credentials!.Secret!),
            Encoding.UTF8.GetBytes(sent.Timestamp + "." + sent.Body));
        Assert.Equal("sha256=" + Convert.ToHexStringLower(expected), sent.Signature);
        var data = sent.Json.GetProperty("data");
        Assert.Equal("初始标题", data.GetProperty("title").GetString());
        Assert.Equal("Roadmap", data.GetProperty("projectName").GetString());
        Assert.Equal("Owner", data.GetProperty("assignee").GetString());
        Assert.Equal(dueAt, data.GetProperty("dueAt").GetDateTimeOffset());
        Assert.All(http.Requests, r => { Assert.Equal(sent.Id, r.Id); Assert.DoesNotContain("do-not-share", r.Body); });
        var minimal = Assert.Single(http.Requests, r => r.Url.AbsolutePath == "/minimal");
        Assert.Empty(minimal.Json.GetProperty("data").EnumerateObject());
        Assert.DoesNotContain(task.Id.ToString(), minimal.Body);
        var summary = Assert.Single(http.Requests, r => r.Url.AbsolutePath == "/summary").Json.GetProperty("data");
        Assert.Equal(task.Id, summary.GetProperty("taskId").GetGuid());
        Assert.False(summary.TryGetProperty("assignee", out _));
        Assert.False(summary.TryGetProperty("projectId", out _));

        http.Requests.Clear();
        http.Status = HttpStatusCode.NoContent;
        (await client.PatchJsonAsync(url, new { title = "Changed again" })).EnsureSuccessStatusCode();
        clock.Advance(TimeSpan.FromMinutes(1));
        await dispatcher.DispatchAsync(default);
        await dispatcher.DispatchAsync(default);
        Assert.Equal(3, http.Requests.Count);
        var retry = Assert.Single(http.Requests, r => r.Url == sent.Url);
        Assert.Equal(sent.Body, retry.Body);
        Assert.NotEqual(sent.Signature, retry.Signature);
        var logs = await TestApiClient.ReadJsonAsync<PushLogDto[]>(await client.GetAsync(team + "/history"));
        Assert.Equal("detail", Assert.Single(logs, log => log.ChannelId == channel.Id && log.Kind == "creation" &&
            log.State == "sent" && log.Attempts == 2).ChannelName);
    }

    [Fact]
    public async Task RetryAfter_DefersAttemptsAndRechecksScopeWhileRedirectsAndClientErrorsAreFinal()
    {
        var http = new Receiver { Status = HttpStatusCode.TooManyRequests };
        var clock = new FakeTimeProvider(DateTimeOffset.UtcNow);
        await using var factory = new TestWebApplicationFactory(customTimeProvider: clock);
        await using var app = factory.WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<IHttpClientFactory>(http)));
        var client = new TestApiClient(app.CreateClient());
        var account = await client.RegisterAsync("limit@hook.test", Guid.NewGuid().ToString("N"), "Owner");
        var path = $"/api/workspaces/{account.Workspaces[0].Id}";
        var project = await TestApiClient.ReadJsonAsync<ProjectDto>(await client.PostJsonAsync(path + "/projects",
            new { name = "Selected", color = "#4F46E5" }));
        (await client.PutJsonAsync(path + "/push/team", Hook("limited") with { ProjectIds = [project.Id] })).EnsureSuccessStatusCode();
        async Task<TaskDto> Create(string title) => await TestApiClient.ReadJsonAsync<TaskDto>(
            await client.PostJsonAsync(path + "/tasks", new { title, projectId = project.Id }));
        var moved = await Create("Moved later");
        await Create("Keep");
        using var scope = app.Services.CreateScope();
        var dispatcher = scope.ServiceProvider.GetRequiredService<PushDispatcher>();
        await dispatcher.DispatchAsync(default);
        Assert.Equal(2, http.Requests.Count);
        (await client.PatchJsonAsync($"{path}/tasks/{moved.Id}", new { projectId = (Guid?)null })).EnsureSuccessStatusCode();
        clock.Advance(TimeSpan.FromMinutes(2));
        await dispatcher.DispatchAsync(default);
        Assert.Equal(2, http.Requests.Count);
        clock.Advance(TimeSpan.FromMinutes(1));
        http.Status = HttpStatusCode.Redirect;
        await dispatcher.DispatchAsync(default);
        Assert.Equal(3, http.Requests.Count);
        http.Status = HttpStatusCode.BadRequest;
        await Create("Invalid");
        await dispatcher.DispatchAsync(default);
        clock.Advance(TimeSpan.FromHours(1));
        await dispatcher.DispatchAsync(default);
        Assert.Equal(4, http.Requests.Count);
        var logs = await TestApiClient.ReadJsonAsync<PushLogDto[]>(await client.GetAsync(path + "/push/team/history"));
        Assert.Single(logs, log => log.State == "skipped" && log.Attempts == 1);
        Assert.Single(logs, log => log.State == "failed" && log.Failure == "rejected" && log.Attempts == 2);
        Assert.Single(logs, log => log.State == "failed" && log.Failure == "rejected" && log.Attempts == 1);
    }

    [Fact]
    public async Task Subscriptions_CaptureRealTransitionsCommentsAndRemindersAndRespectRevocation()
    {
        var http = new Receiver();
        var clock = new FakeTimeProvider(DateTimeOffset.UtcNow);
        await using var factory = new TestWebApplicationFactory(customTimeProvider: clock);
        await using var app = factory.WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<IHttpClientFactory>(http)));
        var owner = new TestApiClient(app.CreateClient());
        var member = new TestApiClient(app.CreateClient());
        var ws = (await owner.RegisterAsync("events@hook.test", Guid.NewGuid().ToString("N"), "Owner")).Workspaces[0];
        var user = (await member.RegisterAsync("other@hook.test", Guid.NewGuid().ToString("N"), "Member")).User;
        (await member.PostJsonAsync("/api/workspaces/join", new { inviteCode = ws.InviteCode })).EnsureSuccessStatusCode();
        var path = $"/api/workspaces/{ws.Id}";
        var team = path + "/push/team";
        var channel = Hook("events", "brief");
        var saved = await TestApiClient.ReadJsonAsync<PushChannelDto>(await owner.PutJsonAsync(team, channel));
        var task = await TestApiClient.ReadJsonAsync<TaskDto>(await owner.PostJsonAsync(path + "/tasks",
            new { title = "Task", assigneeId = user.Id, remindAt = clock.GetUtcNow().AddMinutes(-1) }));
        var url = $"{path}/tasks/{task.Id}";
        (await owner.PostJsonAsync(url + "/discussion", new { text = "Unshared comment", mentions = new[] { user.Id } })).EnsureSuccessStatusCode();
        (await owner.PostJsonAsync(url + "/discussion", new { text = "Unshared comment", mentions = Array.Empty<Guid>() })).EnsureSuccessStatusCode();
        using var scope = app.Services.CreateScope();
        var dispatcher = scope.ServiceProvider.GetRequiredService<PushDispatcher>();
        Assert.Equal(1, await scope.ServiceProvider.GetRequiredService<IReminderScanner>().ScanDueRemindersAsync());
        await dispatcher.DispatchAsync(default);
        Assert.Single(http.Requests, d => d.Event == "task.reminder");
        (await owner.PatchJsonAsync(url, new { status = "in_progress" })).EnsureSuccessStatusCode();
        (await owner.DeleteAsync(url)).EnsureSuccessStatusCode();
        await dispatcher.DispatchAsync(default);
        Assert.Equal(7, http.Requests.Count);
        Assert.Single(http.Requests, d => d.Event == "task.created");
        Assert.Single(http.Requests, d => d.Event == "task.assigned");
        Assert.Single(http.Requests, d => d.Event == "comment.mentioned");
        Assert.Single(http.Requests, d => d.Event == "comment.created");
        Assert.Single(http.Requests, d => d.Event == "task.deleted");
        var transition = Assert.Single(http.Requests, d => d.Event == "task.status_changed").Json.GetProperty("data");
        Assert.Equal("todo", transition.GetProperty("previousStatus").GetString());
        Assert.Equal("inProgress", transition.GetProperty("newStatus").GetString());
        Assert.All(http.Requests, r => Assert.DoesNotContain("Unshared comment", r.Body));
        http.Requests.Clear();
        (await owner.PostJsonAsync(path + "/tasks", new { title = "Pending" })).EnsureSuccessStatusCode();
        (await owner.PutJsonAsync(team, channel with { Id = saved.Id, Credentials = Hook("other").Credentials })).EnsureSuccessStatusCode();
        await dispatcher.DispatchAsync(default);
        Assert.Empty(http.Requests);
    }
}
