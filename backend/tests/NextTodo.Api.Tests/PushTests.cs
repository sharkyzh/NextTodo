using System.Net;
using System.Text.Json;
using Microsoft.AspNetCore.DataProtection;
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
        public Func<Uri, string>? Reply { get; set; }
        public HttpClient CreateClient(string name) => new(this, false);

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Requests.Add((request.RequestUri!, JsonSerializer.Deserialize<JsonElement>(request.Content == null ? "{}" : await request.Content.ReadAsStringAsync(ct))));
            return new HttpResponseMessage(Status) { Content = new StringContent(Reply?.Invoke(request.RequestUri!) ?? Response) };
        }
    }

    private static SavePushChannel Personal() => Setup("telegram") with
    {
        Credentials = new PushCredentials("123456:" + Guid.NewGuid().ToString("N"), "10000")
    };

    private static SavePushChannel Setup(string platform = "wecom") => new(null, platform, "Group", "private",
        null, null, true, true, true, true, true,
        new PushCredentials("https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=" + Guid.NewGuid().ToString("N")));

    // Simulate an upgraded installation. The public API no longer creates manual personal channels.
    private static async Task<SavePushChannel> SeedLegacyAsync(IServiceProvider services, Guid wid, Guid user, SavePushChannel request)
    {
        using var scope = services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();
        var id = Guid.NewGuid();
        var credentials = scope.ServiceProvider.GetRequiredService<IDataProtectionProvider>()
            .CreateProtector("NextTodo.Push." + id).Protect(JsonSerializer.Serialize(request.Credentials));
        await db.Database.ExecuteSqlAsync($"""
            INSERT INTO PushChannels (Id, WorkspaceId, UserId, Platform, Name, Credentials, Mode, TimeZone,
                Enabled, Reminder, Assignment, Mention, Comment)
            VALUES ({id}, {wid}, {user}, {request.Platform}, {request.Name}, {credentials}, {request.Mode}, 'UTC',
                {request.Enabled}, {request.Reminder}, {request.Assignment}, {request.Mention}, {request.Comment});
            """);
        return request with { Id = id, Credentials = null };
    }

    [Theory]
    [InlineData("operator")]
    [InlineData("auditor")]
    public async Task SiteStaffCannotManagePushAppsEvenAsWorkspaceAdmin(string role)
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        var account = await client.RegisterAsync("staff@push.test", Guid.NewGuid().ToString("N"), "Staff");
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();
        await db.Users.Where(u => u.Id == account.User.Id).ExecuteUpdateAsync(s => s.SetProperty(u => u.AdminRole, role));
        const string apps = "/api/admin/push-apps";
        var config = new ConfigurePushApp("telegram", null, true, null, Personal().Credentials!.Address, null);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync(apps)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PutJsonAsync(apps, config)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PostJsonAsync(apps + "/test", new PushAppInfo("telegram", Guid.NewGuid()))).StatusCode);
        (await client.PutJsonAsync($"/api/workspaces/{account.Workspaces[0].Id}/push/team", Setup())).EnsureSuccessStatusCode();
    }

    [Theory]
    [InlineData("telegram")]
    [InlineData("wecom")]
    [InlineData("feishu")]
    [InlineData("dingtalk")]
    public async Task DirectBinding_IsScopedSingleUseAndStopsWhenAppChanges(string platform)
    {
        var http = new Stub();
        var clock = new FakeTimeProvider(DateTimeOffset.UtcNow);
        await using var factory = new TestWebApplicationFactory(customTimeProvider: clock);
        await using var app = factory.WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<IHttpClientFactory>(http)));
        var root = new TestApiClient(app.CreateClient());
        var member = new TestApiClient(app.CreateClient());
        var account = await root.RegisterAsync("setup@push.test", Guid.NewGuid().ToString("N"), "Setup");
        var ws = account.Workspaces[0];
        var other = (await member.RegisterAsync("bind@push.test", Guid.NewGuid().ToString("N"), "Member")).Workspaces[0];
        (await member.PostJsonAsync("/api/workspaces/join", new { inviteCode = ws.InviteCode })).EnsureSuccessStatusCode();
        using var scope = app.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();
        await db.Users.Where(u => u.Id == account.User.Id).ExecuteUpdateAsync(s => s.SetProperty(u => u.AdminRole, "root"));
        var path = $"/api/workspaces/{ws.Id}/push/personal";
        const string apps = "/api/admin/push-apps";
        var secret = (platform == "telegram" ? "123456:" : "") + Guid.NewGuid().ToString("N");
        var config = new ConfigurePushApp(platform, null, true, "demo_app", secret, "123");
        Assert.Equal(HttpStatusCode.Forbidden, (await member.PutJsonAsync(apps, config)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await root.PutJsonAsync($"/api/workspaces/{other.Id}/push/team", Setup())).StatusCode);
        (await root.PutJsonAsync(apps, config)).EnsureSuccessStatusCode();
        var settings = await root.GetAsync(apps);
        Assert.DoesNotContain(secret, await settings.Content.ReadAsStringAsync());
        var revision = Assert.Single(await TestApiClient.ReadJsonAsync<PushAppInfo[]>(settings)).Revision;
        Assert.DoesNotContain(secret, await db.Database.SqlQueryRaw<string>("SELECT Keys AS Value FROM PushApps").SingleAsync());
        var recipient = platform == "feishu" ? "ou_demo" : "member01";
        http.Reply = url => url.AbsolutePath switch
        {
            "/cgi-bin/gettoken" => """{"errcode":0,"access_token":"temporary"}""",
            "/open-apis/auth/v3/tenant_access_token/internal" => """{"code":0,"tenant_access_token":"temporary"}""",
            "/v1.0/oauth2/accessToken" => """{"accessToken":"temporary"}""",
            "/v1.0/robot/oToMessages/batchSend" => """{"processQueryKey":"delivery"}""",
            _ when url.AbsolutePath.EndsWith("/getMe") => """{"ok":true,"result":{"username":"DemoBot"}}""",
            _ => http.Response
        };
        foreach (var invalid in new[] { "@all", "first|second", "-123" })
            Assert.Equal(HttpStatusCode.BadRequest, (await member.PostJsonAsync(path + "/bindings", new StartPushBinding(platform, invalid))).StatusCode);
        Assert.Empty(http.Requests);
        var probe = new PushAppInfo(platform, revision);
        Assert.Equal(HttpStatusCode.Forbidden, (await member.PostJsonAsync(apps + "/test", probe)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await root.PostJsonAsync(apps + "/test", probe with { Revision = Guid.NewGuid() })).StatusCode);
        Assert.Empty(http.Requests);
        (await root.PostJsonAsync(apps + "/test", probe)).EnsureSuccessStatusCode();
        var check = Assert.Single(http.Requests);
        Assert.EndsWith(platform switch
        {
            "telegram" => "/getMe", "wecom" => "/gettoken", "feishu" => "/tenant_access_token/internal", _ => "/accessToken"
        }, check.Url.AbsolutePath, StringComparison.Ordinal);
        http.Status = HttpStatusCode.Unauthorized;
        Assert.Equal(HttpStatusCode.Conflict, (await root.PostJsonAsync(apps + "/test", probe)).StatusCode);
        http.Status = HttpStatusCode.OK;
        var start = new StartPushBinding(platform, platform == "telegram" ? null : recipient);
        var challenge = await TestApiClient.ReadJsonAsync<PushChallengeDto>(await member.PostJsonAsync(path + "/bindings", start));
        Assert.Equal(HttpStatusCode.Conflict, (await member.PostJsonAsync(path + "/bindings", start)).StatusCode);
        var save = Setup(platform) with { Credentials = null, Binding = new(challenge.Id, "000000") };
        Assert.Equal(HttpStatusCode.BadRequest, (await member.PutJsonAsync(path, save)).StatusCode);
        if (platform == "telegram")
        {
            Assert.Equal("https://t.me/DemoBot?start=" + challenge.Id.ToString("N"), challenge.StartUrl);
            var update = new { text = "/start " + challenge.Id.ToString("N"), from = new { id = 123, is_bot = false },
                chat = new { id = 123, type = "private" } };
            http.Response = JsonSerializer.Serialize(new { ok = true, result = new[] {
                new { update_id = 1, message = update with { chat = new { id = -123, type = "group" } } } } });
            Assert.False(await TestApiClient.ReadJsonAsync<bool>(await member.PostJsonAsync(path + "/bindings/telegram", save.Binding!)));
            http.Response = JsonSerializer.Serialize(new { ok = true, result = new[] { new { update_id = 2, message = update } } });
            Assert.True(await TestApiClient.ReadJsonAsync<bool>(await member.PostJsonAsync(path + "/bindings/telegram", save.Binding!)));
            http.Response = """{"ok":true}""";
        }
        else
        {
            var code = System.Text.RegularExpressions.Regex.Match(http.Requests.Last().Body.ToString(), @"[1-9][0-9]{5}").Value;
            Assert.Equal(6, code.Length);
            save = save with { Binding = new(challenge.Id, code) };
        }
        Assert.Equal(HttpStatusCode.BadRequest, (await root.PutJsonAsync(path, save)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await member.PutJsonAsync($"/api/workspaces/{other.Id}/push/personal", save)).StatusCode);
        var channel = await TestApiClient.ReadJsonAsync<PushChannelDto>(await member.PutJsonAsync(path, save));
        Assert.Equal("direct", channel.Destination);
        Assert.Equal(HttpStatusCode.BadRequest, (await member.PutJsonAsync(path, save with { Id = channel.Id })).StatusCode);
        var test = $"{path}/{channel.Id}/test";
        Assert.Equal("sent", (await TestApiClient.ReadJsonAsync<PushLogDto>(await member.PostEmptyAsync(test))).State);
        var body = http.Requests.Last().Body;
        if (platform == "telegram") Assert.Equal("123", body.GetProperty("chat_id").GetString());
        if (platform == "feishu") Assert.Equal(recipient, body.GetProperty("receive_id").GetString());
        if (platform == "wecom") Assert.Equal(recipient, body.GetProperty("touser").GetString());
        if (platform == "dingtalk") Assert.Equal(recipient, Assert.Single(body.GetProperty("userIds").EnumerateArray()).GetString());
        var count = http.Requests.Count;
        (await root.PutJsonAsync(apps, config with { Revision = revision })).EnsureSuccessStatusCode();
        clock.Advance(TimeSpan.FromMinutes(1));
        Assert.Equal("credentials", (await TestApiClient.ReadJsonAsync<PushLogDto>(await member.PostEmptyAsync(test))).Failure);
        Assert.Equal(count, http.Requests.Count);
        var stale = await TestApiClient.ReadJsonAsync<PushChallengeDto>(await member.PostJsonAsync(path + "/bindings", start));
        clock.Advance(TimeSpan.FromMinutes(6));
        var expired = System.Text.RegularExpressions.Regex.Match(http.Requests.Last().Body.ToString(), @"[1-9][0-9]{5}").Value;
        Assert.Equal(HttpStatusCode.BadRequest, (await member.PutJsonAsync(path, save with { Id = channel.Id, Binding = new(stale.Id, expired) })).StatusCode);
        if (platform == "wecom")
        {
            var fresh = await TestApiClient.ReadJsonAsync<PushChallengeDto>(await member.PostJsonAsync(path + "/bindings", start));
            var valid = System.Text.RegularExpressions.Regex.Match(http.Requests.Last().Body.ToString(), @"[1-9][0-9]{5}").Value;
            Assert.Equal(6, valid.Length);
            foreach (var attempt in Enumerable.Repeat("000000", 5).Append(valid))
                Assert.Equal(HttpStatusCode.BadRequest, (await member.PutJsonAsync(path,
                    save with { Id = channel.Id, Binding = new(fresh.Id, attempt) })).StatusCode);
        }
    }

    [Fact]
    public async Task VersionSevenGroup_RemainsVisibleUntilVerifiedMigrationAndKeepsSubscriptions()
    {
        var http = new Stub { Reply = url => url.AbsolutePath.EndsWith("gettoken")
            ? """{"errcode":0,"access_token":"temporary"}""" : """{"errcode":0}""" };
        await using var factory = new TestWebApplicationFactory();
        await using var app = factory.WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<IHttpClientFactory>(http)));
        var client = new TestApiClient(app.CreateClient());
        var account = await client.RegisterAsync("legacy@push.test", Guid.NewGuid().ToString("N"), "Legacy");
        var wid = account.Workspaces[0].Id;
        var path = $"/api/workspaces/{wid}/push/personal";
        using var scope = app.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();
        await db.Database.ExecuteSqlRawAsync("DROP TABLE PushChallenges; DROP TABLE PushApps; PRAGMA user_version=7;");
        var legacy = await SeedLegacyAsync(app.Services, wid, account.User.Id, Setup());
        var id = legacy.Id!.Value;
        await DatabaseInitializer.InitializeAsync(app.Services, db.Database.GetConnectionString()!, false);
        var overview = await TestApiClient.ReadJsonAsync<PersonalPushOverview>(await client.GetAsync(path + "/overview"));
        Assert.Equal("group", Assert.Single(overview.Channels).Destination);
        Assert.Empty(overview.Platforms);
        (await client.PutJsonAsync(path, legacy)).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PutJsonAsync(path, Setup() with { Id = id })).StatusCode);
        await db.Users.Where(u => u.Id == account.User.Id).ExecuteUpdateAsync(s => s.SetProperty(u => u.AdminRole, "root"));
        (await client.PutJsonAsync("/api/admin/push-apps", new ConfigurePushApp("wecom", null, true, "demo",
            Guid.NewGuid().ToString("N"), "123"))).EnsureSuccessStatusCode();
        var challenge = await TestApiClient.ReadJsonAsync<PushChallengeDto>(
            await client.PostJsonAsync(path + "/bindings", new StartPushBinding("wecom", "one")));
        var code = System.Text.RegularExpressions.Regex.Match(http.Requests.Last().Body.ToString(), @"[1-9][0-9]{5}").Value;
        var migrated = await TestApiClient.ReadJsonAsync<PushChannelDto>(await client.PutJsonAsync(path,
            legacy with { Binding = new(challenge.Id, code) }));
        Assert.Equal(id, migrated.Id);
        Assert.Equal("direct", migrated.Destination);
        Assert.True(migrated.Assignment && migrated.Reminder && migrated.Comment && migrated.Mention);
        (await client.DeleteAsync(path + "/" + id)).EnsureSuccessStatusCode();
        Assert.Empty(await TestApiClient.ReadJsonAsync<PushChannelDto[]>(await client.GetAsync(path)));
    }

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
        Assert.Equal(8L, await db.Database.SqlQueryRaw<long>("PRAGMA user_version").AsAsyncEnumerable().SingleAsync());
    }

    [Fact]
    public async Task AdminOnlyTeamScope_PersonalIsolationAndCredentialProtection()
    {
        await using var factory = new TestWebApplicationFactory();
        var owner = factory.CreateApiClient();
        var member = factory.CreateApiClient();
        var ws = (await owner.RegisterAsync("owner@push.test", Guid.NewGuid().ToString("N"), "Owner")).Workspaces[0];
        var account = await member.RegisterAsync("member@push.test", Guid.NewGuid().ToString("N"), "Member");
        var other = account.Workspaces[0];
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
            Assert.Equal(HttpStatusCode.BadRequest, (await owner.PutJsonAsync(path + "team",
                request with { Credentials = new PushCredentials(url) })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await member.PutJsonAsync(path + "personal", request)).StatusCode);
        request = Personal();
        Assert.Equal(HttpStatusCode.BadRequest, (await member.PutJsonAsync(path + "personal", request)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PutJsonAsync(path + "personal", request)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PutJsonAsync(path + "team", request)).StatusCode);
        var legacy = await SeedLegacyAsync(factory.Services, ws.Id, account.User.Id, request);
        Assert.Equal(HttpStatusCode.BadRequest, (await member.PutJsonAsync(path + "personal", Personal() with { Id = legacy.Id })).StatusCode);
        var response = await member.PutJsonAsync(path + "personal", legacy with { Assignment = false });
        var channel = await TestApiClient.ReadJsonAsync<PushChannelDto>(response);
        Assert.Equal("manual", channel.Destination);
        Assert.False(channel.Assignment);
        Assert.DoesNotContain("credentials", await response.Content.ReadAsStringAsync());
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();
        var stored = await db.Database.SqlQueryRaw<string>("SELECT Credentials AS Value FROM PushChannels").SingleAsync();
        Assert.DoesNotContain(request.Credentials!.Address, stored);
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
        var path = $"/api/workspaces/{ws.Id}/push/team";
        var key = Guid.NewGuid().ToString("N");
        var request = Setup(platform);
        var credentials = platform switch
        {
            "telegram" => new PushCredentials("123456:" + key, "-10000"),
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
        if (platform == "telegram") Assert.Equal("-10000", sent.Body.GetProperty("chat_id").GetString());
        Assert.DoesNotContain("sensitive", await (await client.GetAsync(path + "/history")).Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task SaveChannel_UsesServerTimeZoneWhenClientOmitsIt()
    {
        var clock = new FakeTimeProvider(DateTimeOffset.UtcNow)
        {
            ServerTimeZone = TimeZoneInfo.FindSystemTimeZoneById("Asia/Shanghai")
        };
        await using var factory = new TestWebApplicationFactory(customTimeProvider: clock);
        var client = factory.CreateApiClient();
        var ws = (await client.RegisterAsync("zone@push.test", Guid.NewGuid().ToString("N"), "User")).Workspaces[0];
        var request = new
        {
            platform = "wecom", name = "Group", mode = "detail", enabled = true, reminder = true,
            assignment = false, mention = false, comment = false, credentials = Setup().Credentials
        };
        var response = await client.PutJsonAsync($"/api/workspaces/{ws.Id}/push/team", request);
        Assert.Equal(clock.LocalTimeZone.Id, (await TestApiClient.ReadJsonAsync<PushChannelDto>(response)).TimeZone);
    }

    [Theory]
    [InlineData("Asia/Shanghai", "2027-01-01T00:00:00Z", "2027-01-01 08:00 +08:00")]
    [InlineData("Asia/Shanghai", "2027-01-31T16:00:00Z", "2027-02-01 00:00 +08:00")]
    [InlineData("America/New_York", "2027-01-01T00:00:00Z", "2026-12-31 19:00 -05:00")]
    [InlineData("America/New_York", "2027-03-14T06:59:00Z", "2027-03-14 01:59 -05:00")]
    [InlineData("America/New_York", "2027-03-14T07:00:00Z", "2027-03-14 03:00 -04:00")]
    public async Task Reminder_RetriesOnceAndUsesCurrentServerTimeZone(string zone, string dueAt, string expected)
    {
        var clock = new FakeTimeProvider(DateTimeOffset.UtcNow)
        {
            ServerTimeZone = TimeZoneInfo.FindSystemTimeZoneById("America/Los_Angeles")
        };
        var http = new Stub { Status = HttpStatusCode.ServiceUnavailable };
        await using var factory = new TestWebApplicationFactory(customTimeProvider: clock);
        await using var app = factory.WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<IHttpClientFactory>(http)));
        var client = new TestApiClient(app.CreateClient());
        var account = await client.RegisterAsync("retry@push.test", Guid.NewGuid().ToString("N"), "User");
        var ws = account.Workspaces[0];
        var path = $"/api/workspaces/{ws.Id}";
        var legacy = await SeedLegacyAsync(app.Services, ws.Id, account.User.Id, Personal());
        var saved = await TestApiClient.ReadJsonAsync<PushChannelDto>(await client.PutJsonAsync(
            path + "/push/personal", legacy with { Mode = "brief", TimeZone = "UTC" }));
        Assert.Equal(clock.LocalTimeZone.Id, saved.TimeZone);

        // An existing channel must follow the server after a move to another time zone.
        clock.ServerTimeZone = TimeZoneInfo.FindSystemTimeZoneById(zone);
        (await client.PostJsonAsync(path + "/tasks", new { title = "Reminder", dueAt, remindAt = clock.GetUtcNow().AddMinutes(-1) })).EnsureSuccessStatusCode();
        using var scope = app.Services.CreateScope();
        var scanner = scope.ServiceProvider.GetRequiredService<IReminderScanner>();
        var dispatcher = scope.ServiceProvider.GetRequiredService<PushDispatcher>();
        Assert.Equal(1, await scanner.ScanDueRemindersAsync());
        Assert.Equal(0, await scanner.ScanDueRemindersAsync());
        await dispatcher.DispatchAsync(default);
        await dispatcher.DispatchAsync(default);
        Assert.Contains(expected, Assert.Single(http.Requests).Body.GetProperty("text").GetString());
        var channels = await TestApiClient.ReadJsonAsync<PushChannelDto[]>(await client.GetAsync(path + "/push/personal"));
        Assert.Equal(clock.LocalTimeZone.Id, Assert.Single(channels).TimeZone);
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
        var account = await client.RegisterAsync("cancel@push.test", Guid.NewGuid().ToString("N"), "User");
        var ws = account.Workspaces[0];
        var path = $"/api/workspaces/{ws.Id}";
        var request = await SeedLegacyAsync(app.Services, ws.Id, account.User.Id, Personal());
        if (change == "replace")
        {
            using var setup = app.Services.CreateScope();
            var db = setup.ServiceProvider.GetRequiredService<NextTodoDbContext>();
            await db.Users.Where(u => u.Id == account.User.Id).ExecuteUpdateAsync(s => s.SetProperty(u => u.AdminRole, "root"));
            (await client.PutJsonAsync("/api/admin/push-apps", new ConfigurePushApp("telegram", null, true,
                null, Personal().Credentials!.Address, null))).EnsureSuccessStatusCode();
            http.Status = HttpStatusCode.OK;
            http.Response = """{"ok":true,"result":{"username":"DemoBot"}}""";
            var challenge = await TestApiClient.ReadJsonAsync<PushChallengeDto>(await client.PostJsonAsync(
                path + "/push/personal/bindings", new StartPushBinding("telegram", null)));
            var update = new { text = "/start " + challenge.Id.ToString("N"), from = new { id = 456, is_bot = false },
                chat = new { id = 456, type = "private" } };
            http.Response = JsonSerializer.Serialize(new { ok = true, result = new[] { new { update_id = 1, message = update } } });
            request = request with { Binding = new(challenge.Id, null) };
            Assert.True(await TestApiClient.ReadJsonAsync<bool>(await client.PostJsonAsync(
                path + "/push/personal/bindings/telegram", request.Binding!)));
            http.Requests.Clear();
            http.Status = HttpStatusCode.TooManyRequests;
        }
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
            "replace" => await client.PutJsonAsync(path + "/push/personal", request),
            _ => await client.PutJsonAsync(path + "/push/personal", request with { Reminder = false })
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
        await SeedLegacyAsync(app.Services, workspace.Id, user.Id, Personal() with { Comment = false });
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
