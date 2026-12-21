using System.Net;
using System.Text.Json;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using NextTodo.Application.Contracts;
using NextTodo.Application.Notifications;
using NextTodo.Infrastructure.Persistence;

namespace NextTodo.Api.Tests;

public sealed class PushTests
{
    private sealed class Stub : HttpMessageHandler, IHttpClientFactory
    {
        public List<(Uri Url, JsonElement Body)> Requests { get; } = [];
        public HttpStatusCode Status { get; set; } = HttpStatusCode.OK;
        public string Response { get; set; } = """{"ok":true,"errcode":0,"code":0}""";
        public HttpClient CreateClient(string name) => new(this, false);

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Requests.Add((request.RequestUri!, JsonSerializer.Deserialize<JsonElement>(await request.Content!.ReadAsStringAsync(ct))));
            return new HttpResponseMessage(Status) { Content = new StringContent(Response) };
        }
    }

    private static SavePushChannel Setup(string platform = "wecom") => new(null, platform, "Group", "private",
        "Asia/Shanghai", null, true, true, true, true, true,
        new PushCredentials("https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=" + Guid.NewGuid().ToString("N")));

    [Fact]
    public async Task UpgradeFromSix_PreservesUserAndAllowsEmptyChannelList()
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        var auth = await client.RegisterAsync("old@push.test", Guid.NewGuid().ToString("N"), "Old");
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();
        await db.Database.ExecuteSqlRawAsync("DROP TABLE PushDeliveries; DROP TABLE PushChannels; PRAGMA user_version=6;");
        await DatabaseInitializer.InitializeAsync(factory.Services, db.Database.GetConnectionString()!, false);
        Assert.True(await db.Users.AnyAsync(u => u.Id == auth.User.Id));
        Assert.Empty(await TestApiClient.ReadJsonAsync<PushChannelDto[]>(
            await client.GetAsync($"/api/workspaces/{auth.Workspaces[0].Id}/push/personal")));
        Assert.Equal(7L, await db.Database.SqlQueryRaw<long>("PRAGMA user_version").AsAsyncEnumerable().SingleAsync());
    }

    [Fact]
    public async Task AdminOnlyTeamScope_PersonalIsolationAndCredentialProtection()
    {
        await using var factory = new TestWebApplicationFactory();
        var owner = factory.CreateApiClient();
        var member = factory.CreateApiClient();
        var ws = (await owner.RegisterAsync("owner@push.test", Guid.NewGuid().ToString("N"), "Owner")).Workspaces[0];
        var other = (await member.RegisterAsync("member@push.test", Guid.NewGuid().ToString("N"), "Member")).Workspaces[0];
        var path = $"/api/workspaces/{ws.Id}/push/";
        var request = Setup();
        Assert.Equal(HttpStatusCode.Forbidden, (await member.GetAsync(path + "personal")).StatusCode);
        (await member.PostJsonAsync("/api/workspaces/join", new { inviteCode = ws.InviteCode })).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Forbidden, (await member.PutJsonAsync(path + "team", request)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await member.GetAsync(path + "team/history")).StatusCode);
        var project = await TestApiClient.ReadJsonAsync<ProjectDto>(await member.PostJsonAsync(
            $"/api/workspaces/{other.Id}/projects", new { name = "Other", color = "#4F46E5" }));
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PutJsonAsync(path + "team", request with { ProjectId = project.Id })).StatusCode);
        foreach (var url in new[] { "http://localhost/", "https://qyapi.weixin.qq.com.evil.test/cgi-bin/webhook/send?key=aaaaaaaa",
            request.Credentials!.Address + "&redirect=anything" })
            Assert.Equal(HttpStatusCode.BadRequest, (await member.PutJsonAsync(path + "personal",
                request with { Credentials = new PushCredentials(url) })).StatusCode);
        var response = await member.PutJsonAsync(path + "personal", request);
        var channel = await TestApiClient.ReadJsonAsync<PushChannelDto>(response);
        Assert.DoesNotContain("credentials", await response.Content.ReadAsStringAsync());
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();
        var stored = await db.Database.SqlQueryRaw<string>("SELECT Credentials AS Value FROM PushChannels").SingleAsync();
        Assert.DoesNotContain(request.Credentials.Address, stored);
        Assert.Empty(await TestApiClient.ReadJsonAsync<PushChannelDto[]>(await owner.GetAsync(path + "personal")));
        Assert.Equal(HttpStatusCode.NotFound, (await owner.DeleteAsync(path + "personal/" + channel.Id)).StatusCode);
        (await member.DeleteAsync(path + "personal/" + channel.Id)).EnsureSuccessStatusCode();
    }

    [Theory]
    [InlineData("telegram", "api.telegram.org")]
    [InlineData("feishu", "open.feishu.cn")]
    [InlineData("wecom", "qyapi.weixin.qq.com")]
    [InlineData("dingtalk", "oapi.dingtalk.com")]
    public async Task ProviderTest_UsesOfficialEndpointAndChecksResponse(string platform, string host)
    {
        var http = new Stub { Response = """{"ok":false,"code":1,"errcode":1,"errmsg":"sensitive"}""" };
        await using var factory = new TestWebApplicationFactory();
        await using var app = factory.WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<IHttpClientFactory>(http)));
        var client = new TestApiClient(app.CreateClient());
        var ws = (await client.RegisterAsync("send@push.test", Guid.NewGuid().ToString("N"), "Sender")).Workspaces[0];
        var path = $"/api/workspaces/{ws.Id}/push/personal";
        var key = Guid.NewGuid().ToString("N");
        var request = Setup(platform);
        var credentials = platform switch
        {
            "telegram" => new PushCredentials("123456:" + key, "10000"),
            "feishu" => new PushCredentials($"https://{host}/open-apis/bot/v2/hook/{key}", Secret: key),
            "dingtalk" => new PushCredentials($"https://{host}/robot/send?access_token={key}", Secret: key),
            _ => request.Credentials
        };
        var channel = await TestApiClient.ReadJsonAsync<PushChannelDto>(await client.PutJsonAsync(path, request with { Credentials = credentials }));
        var log = await TestApiClient.ReadJsonAsync<PushLogDto>(await client.PostEmptyAsync($"{path}/{channel.Id}/test"));
        Assert.Equal("failed", log.State);
        Assert.Equal("rejected", log.Failure);
        var sent = Assert.Single(http.Requests);
        Assert.Equal(host, sent.Url.Host);
        if (platform == "feishu") Assert.NotEmpty(sent.Body.GetProperty("sign").GetString()!);
        if (platform == "dingtalk") Assert.Contains("&sign=", sent.Url.Query);
        if (platform == "telegram") Assert.Equal("10000", sent.Body.GetProperty("chat_id").GetString());
        Assert.DoesNotContain("sensitive", await (await client.GetAsync(path + "/history")).Content.ReadAsStringAsync());
    }

    [Theory]
    [InlineData("Asia/Shanghai", "2027-01-01T00:00:00Z", "2027-01-01 08:00 +08:00")]
    [InlineData("America/New_York", "2027-01-01T00:00:00Z", "2026-12-31 19:00 -05:00")]
    [InlineData("America/New_York", "2027-03-14T07:00:00Z", "2027-03-14 03:00 -04:00")]
    public async Task Reminder_RetriesOnceAndRespectsTimeZone(string zone, string dueAt, string expected)
    {
        var clock = new FakeTimeProvider(DateTimeOffset.UtcNow);
        var http = new Stub { Status = HttpStatusCode.ServiceUnavailable };
        await using var factory = new TestWebApplicationFactory(customTimeProvider: clock);
        await using var app = factory.WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<IHttpClientFactory>(http)));
        var client = new TestApiClient(app.CreateClient());
        var ws = (await client.RegisterAsync("retry@push.test", Guid.NewGuid().ToString("N"), "User")).Workspaces[0];
        var path = $"/api/workspaces/{ws.Id}";
        (await client.PutJsonAsync(path + "/push/personal", Setup() with { Mode = "brief", TimeZone = zone })).EnsureSuccessStatusCode();
        (await client.PostJsonAsync(path + "/tasks", new { title = "Reminder", dueAt, remindAt = clock.GetUtcNow().AddMinutes(-1) })).EnsureSuccessStatusCode();
        using var scope = app.Services.CreateScope();
        var scanner = scope.ServiceProvider.GetRequiredService<IReminderScanner>();
        var dispatcher = scope.ServiceProvider.GetRequiredService<PushDispatcher>();
        Assert.Equal(1, await scanner.ScanDueRemindersAsync());
        Assert.Equal(0, await scanner.ScanDueRemindersAsync());
        await dispatcher.DispatchAsync(default);
        await dispatcher.DispatchAsync(default);
        Assert.Contains(expected, Assert.Single(http.Requests).Body.GetProperty("text").GetProperty("content").GetString());
        http.Status = HttpStatusCode.OK;
        clock.Advance(TimeSpan.FromMinutes(1));
        await dispatcher.DispatchAsync(default);
        var log = Assert.Single(await TestApiClient.ReadJsonAsync<PushLogDto[]>(await client.GetAsync(path + "/push/personal/history")));
        Assert.Equal(2, log.Attempts);
        Assert.Equal("sent", log.State);
    }

    [Theory]
    [InlineData("snooze")]
    [InlineData("delete")]
    [InlineData("replace")]
    [InlineData("unsubscribe")]
    public async Task PendingRetry_IsCancelledWhenItsDestinationOrReminderIsRevoked(string change)
    {
        var clock = new FakeTimeProvider(DateTimeOffset.UtcNow);
        var http = new Stub { Status = HttpStatusCode.TooManyRequests };
        await using var factory = new TestWebApplicationFactory(customTimeProvider: clock);
        await using var app = factory.WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<IHttpClientFactory>(http)));
        var client = new TestApiClient(app.CreateClient());
        var ws = (await client.RegisterAsync("cancel@push.test", Guid.NewGuid().ToString("N"), "User")).Workspaces[0];
        var path = $"/api/workspaces/{ws.Id}";
        var request = Setup();
        var channel = await TestApiClient.ReadJsonAsync<PushChannelDto>(await client.PutJsonAsync(path + "/push/personal", request));
        var task = await TestApiClient.ReadJsonAsync<TaskDto>(await client.PostJsonAsync(path + "/tasks",
            new { title = "Later", remindAt = clock.GetUtcNow().AddMinutes(-1) }));
        using var scope = app.Services.CreateScope();
        var scanner = scope.ServiceProvider.GetRequiredService<IReminderScanner>();
        var dispatcher = scope.ServiceProvider.GetRequiredService<PushDispatcher>();
        Assert.Equal(1, await scanner.ScanDueRemindersAsync());
        await dispatcher.DispatchAsync(default);
        Assert.Single(http.Requests);
        var response = change switch
        {
            "snooze" => await client.PostJsonAsync($"{path}/tasks/{task.Id}/snooze", new { minutes = 30 }),
            "delete" => await client.DeleteAsync($"{path}/tasks/{task.Id}"),
            "replace" => await client.PutJsonAsync(path + "/push/personal", Setup() with { Id = channel.Id }),
            _ => await client.PutJsonAsync(path + "/push/personal", request with { Id = channel.Id, Credentials = null, Reminder = false })
        };
        response.EnsureSuccessStatusCode();
        var log = Assert.Single(await TestApiClient.ReadJsonAsync<PushLogDto[]>(await client.GetAsync(path + "/push/personal/history")));
        Assert.Equal("skipped", log.State);
        clock.Advance(TimeSpan.FromMinutes(2));
        await dispatcher.DispatchAsync(default);
        Assert.Single(http.Requests);
        if (change == "snooze")
        {
            clock.Advance(TimeSpan.FromMinutes(28));
            http.Status = HttpStatusCode.OK;
            Assert.Equal(1, await scanner.ScanDueRemindersAsync());
            await dispatcher.DispatchAsync(default);
            Assert.Equal(2, http.Requests.Count);
        }
    }

    [Fact]
    public async Task CommentSentOncePerGroup_AssignmentRecheckedBeforeDelivery()
    {
        var http = new Stub();
        await using var factory = new TestWebApplicationFactory();
        await using var app = factory.WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<IHttpClientFactory>(http)));
        var owner = new TestApiClient(app.CreateClient());
        var member = new TestApiClient(app.CreateClient());
        var author = new TestApiClient(app.CreateClient());
        var workspace = (await owner.RegisterAsync("a@push.test", Guid.NewGuid().ToString("N"), "A")).Workspaces[0];
        var user = (await member.RegisterAsync("b@push.test", Guid.NewGuid().ToString("N"), "B")).User;
        await author.RegisterAsync("c@push.test", Guid.NewGuid().ToString("N"), "C");
        foreach (var account in new[] { member, author })
            (await account.PostJsonAsync("/api/workspaces/join", new { inviteCode = workspace.InviteCode })).EnsureSuccessStatusCode();
        var path = $"/api/workspaces/{workspace.Id}";
        (await owner.PutJsonAsync(path + "/push/team", Setup())).EnsureSuccessStatusCode();
        (await member.PutJsonAsync(path + "/push/personal", Setup() with { Comment = false })).EnsureSuccessStatusCode();
        var task = await TestApiClient.ReadJsonAsync<TaskDto>(await owner.PostJsonAsync(path + "/tasks", new { title = "Private", assigneeId = user.Id }));
        (await author.PostJsonAsync($"{path}/tasks/{task.Id}/discussion", new { text = "Private", mentions = new[] { user.Id } })).EnsureSuccessStatusCode();
        (await owner.PatchJsonAsync($"{path}/tasks/{task.Id}", new { assigneeId = (Guid?)null })).EnsureSuccessStatusCode();
        using var scope = app.Services.CreateScope();
        await scope.ServiceProvider.GetRequiredService<PushDispatcher>().DispatchAsync(default);
        Assert.Equal(2, http.Requests.Count);
        Assert.All(http.Requests, sent => Assert.DoesNotContain("Private", sent.Body.ToString()));
        var logs = await TestApiClient.ReadJsonAsync<PushLogDto[]>(await owner.GetAsync(path + "/push/team/history"));
        Assert.Single(logs, d => d.Kind == "mention" && d.State == "sent");
        Assert.Single(logs, d => d.Kind == "assignment" && d.State == "skipped");
    }
}
