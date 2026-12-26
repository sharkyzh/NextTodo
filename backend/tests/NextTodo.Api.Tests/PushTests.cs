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

    private static async Task PollTelegramAsync(IServiceProvider services)
    {
        using var scope = services.CreateScope();
        Assert.True(await scope.ServiceProvider.GetRequiredService<TelegramBot>().PollAsync(default));
    }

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
            Assert.Equal("DemoBot", challenge.BotName);
            Assert.Matches("^[0-9]{6}$", challenge.BindingCode!);
            var update = new { text = "/start " + challenge.Id.ToString("N"), from = new { id = 123, is_bot = false },
                chat = new { id = 123, type = "private" } };
            http.Response = JsonSerializer.Serialize(new { ok = true, result = new[] {
                new { update_id = 1, message = update with { chat = new { id = -123, type = "group" } } } } });
            await PollTelegramAsync(app.Services);
            Assert.False(await TestApiClient.ReadJsonAsync<bool>(await member.PostJsonAsync(path + "/bindings/telegram", save.Binding!)));
            Assert.DoesNotContain(http.Requests, r => r.Url.AbsolutePath.EndsWith("/sendMessage"));

            // One poll can verify private chats belonging to different users.
            await db.Users.Where(u => u.Id == account.User.Id).ExecuteUpdateAsync(s => s.SetProperty(u => u.Locale, "en"));
            var second = await TestApiClient.ReadJsonAsync<PushChallengeDto>(await root.PostJsonAsync(path + "/bindings", start));
            Assert.NotEqual(challenge.BindingCode, second.BindingCode);
            var secondUpdate = update with { text = "/bind " + second.BindingCode,
                from = new { id = 456, is_bot = false }, chat = new { id = 456, type = "private" } };
            http.Response = JsonSerializer.Serialize(new { ok = true, result = new[] {
                new { update_id = 2, message = update }, new { update_id = 3, message = secondUpdate } } });
            await PollTelegramAsync(app.Services);
            Assert.True(await TestApiClient.ReadJsonAsync<bool>(await root.PostJsonAsync(path + "/bindings/telegram", new PushProof(second.Id, null))));
            Assert.True(await TestApiClient.ReadJsonAsync<bool>(await member.PostJsonAsync(path + "/bindings/telegram", save.Binding!)));
            Assert.True(await TestApiClient.ReadJsonAsync<bool>(await member.PostJsonAsync(path + "/bindings/telegram", save.Binding!)));
            var replies = http.Requests.Where(r => r.Url.AbsolutePath.EndsWith("/sendMessage"))
                .ToDictionary(r => r.Body.GetProperty("chat_id").GetString()!, r => r.Body.GetProperty("text").GetString()!);
            Assert.Equal(2, replies.Count);
            Assert.Contains("验证成功", replies["123"]);
            Assert.Contains("保存", replies["123"]);
            Assert.Contains("Save", replies["456"]);
            http.Response = """{"ok":false}""";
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
        if (platform == "telegram")
        {
            // Even a rejected confirmation must leave the binding usable.
            var replies = http.Requests.Where(r => r.Url.AbsolutePath.EndsWith("/sendMessage")).ToList();
            Assert.Equal(3, replies.Count);
            Assert.Equal("123", replies.Last().Body.GetProperty("chat_id").GetString());
            Assert.Contains("绑定成功", replies.Last().Body.GetProperty("text").GetString());
            http.Response = """{"ok":true}""";
            (await member.PutJsonAsync(path, save with { Id = channel.Id, Binding = null, Creation = true })).EnsureSuccessStatusCode();
            (await member.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new { title = "Private title" })).EnsureSuccessStatusCode();
            await scope.ServiceProvider.GetRequiredService<PushDispatcher>().DispatchAsync(default);
            var notice = http.Requests.Last().Body;
            Assert.Equal("123", notice.GetProperty("chat_id").GetString());
            Assert.Equal("📝 任务创建 · NextTodo\n\n请登录 NextTodo 查看详情。", notice.GetProperty("text").GetString());
            Assert.Single(notice.GetProperty("entities").EnumerateArray());
        }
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
    public async Task TelegramMenu_VerifiesCodesAndOnlyManagesTheCurrentPrivateChat()
    {
        var http = new Stub();
        var clock = new FakeTimeProvider(DateTimeOffset.UtcNow);
        await using var factory = new TestWebApplicationFactory(customTimeProvider: clock);
        await using var app = factory.WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<IHttpClientFactory>(http)));
        var user = new TestApiClient(app.CreateClient());
        var account = await user.RegisterAsync("telegram@push.test", Guid.NewGuid().ToString("N"), "User");
        var path = $"/api/workspaces/{account.Workspaces[0].Id}/push/personal";
        using var scope = app.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();
        await db.Users.Where(u => u.Id == account.User.Id).ExecuteUpdateAsync(s => s.SetProperty(u => u.AdminRole, "root"));
        (await user.PutJsonAsync("/api/admin/push-apps", new ConfigurePushApp("telegram", null, true,
            null, Personal().Credentials!.Address, null))).EnsureSuccessStatusCode();
        http.Reply = url => url.AbsolutePath.EndsWith("/getMe") ? """{"ok":true,"result":{"username":"DemoBot"}}"""
            : url.AbsolutePath.EndsWith("/getUpdates") ? http.Response : """{"ok":true}""";

        var cursor = 0;
        async Task<JsonElement> Receive(string text, bool callback = false, int chatId = 123, string language = "zh")
        {
            var from = new { id = chatId, is_bot = false, language_code = language };
            var chat = new { id = chatId, type = "private" };
            var id = ++cursor;
            object update = callback
                ? new { update_id = id, callback_query = new { id = $"q{id}", from, data = text, message = new { chat } } }
                : new { update_id = id, message = new { text, from, chat, date = clock.GetUtcNow().ToUnixTimeSeconds() } };
            http.Response = JsonSerializer.Serialize(new { ok = true, result = new[] { update } });
            http.Requests.Clear();
            await PollTelegramAsync(app.Services);
            var poll = Assert.Single(http.Requests, r => r.Url.AbsolutePath.EndsWith("/getUpdates")).Body;
            Assert.Equal(id == 1 ? 0 : id, poll.GetProperty("offset").GetInt64());
            Assert.Contains("callback_query", poll.GetProperty("allowed_updates").EnumerateArray().Select(x => x.GetString()));
            if (callback)
            {
                var answer = Assert.Single(http.Requests, r => r.Url.AbsolutePath.EndsWith("/answerCallbackQuery"));
                Assert.Equal($"q{id}", answer.Body.GetProperty("callback_query_id").GetString());
            }
            var replies = http.Requests.Where(r => r.Url.AbsolutePath.EndsWith("/sendMessage")).ToList();
            Assert.NotEmpty(replies);
            Assert.All(replies, r => Assert.Equal(chatId.ToString(), r.Body.GetProperty("chat_id").GetString()));
            return replies.Last().Body;
        }

        static string Button(JsonElement body, string title) => body.GetProperty("reply_markup").GetProperty("inline_keyboard")
            .EnumerateArray().SelectMany(row => row.EnumerateArray()).Single(b => b.GetProperty("text").GetString() == title)
            .GetProperty("callback_data").GetString()!;
        static string Message(JsonElement body) => body.GetProperty("text").GetString()!;
        static string[] Keyboard(JsonElement body)
        {
            var markup = body.GetProperty("reply_markup");
            Assert.False(markup.GetProperty("is_persistent").GetBoolean());
            Assert.False(markup.TryGetProperty("one_time_keyboard", out var oneTime) && oneTime.GetBoolean());
            Assert.True(markup.GetProperty("resize_keyboard").GetBoolean());
            Assert.False(markup.TryGetProperty("inline_keyboard", out _));
            return markup.GetProperty("keyboard").EnumerateArray().SelectMany(row => row.EnumerateArray())
                .Select(b => b.GetProperty("text").GetString()!).ToArray();
        }
        string[] CurrentKeyboard() => Keyboard(http.Requests.First(r => r.Url.AbsolutePath.EndsWith("/sendMessage")).Body);
        async Task<PushChallengeDto> Start() => await TestApiClient.ReadJsonAsync<PushChallengeDto>(
            await user.PostJsonAsync(path + "/bindings", new StartPushBinding("telegram", null)));

        var welcome = await Receive("/start");
        Assert.Contains("尚未绑定", Message(welcome));
        var registrations = http.Requests.Where(r => r.Url.AbsolutePath.EndsWith("/setMyCommands")).ToList();
        Assert.Equal(2, registrations.Count);
        foreach (var (_, body) in registrations)
        {
            Assert.Equal("all_private_chats", body.GetProperty("scope").GetProperty("type").GetString());
            Assert.Equal(new[] { "start", "bind", "status", "test", "settings", "unbind", "help" },
                body.GetProperty("commands").EnumerateArray().Select(c => c.GetProperty("command").GetString()));
        }
        Assert.Contains(registrations, r => r.Body.GetProperty("language_code").GetString() == "en");
        var initial = CurrentKeyboard();
        Assert.Equal(new[] { "🔗 绑定账号", "📋 绑定状态", "❓ 使用帮助" }, initial);
        Assert.Contains("六位绑定码", Message(await Receive(initial[0])));
        Assert.DoesNotContain(http.Requests, r => r.Url.AbsolutePath.EndsWith("/setMyCommands"));
        Assert.Contains("个人推送", Message(await Receive("/settings")));
        await Receive("/start", chatId: 789, language: "en");
        var english = CurrentKeyboard();
        Assert.Contains("🔗 Link account", english);
        Assert.Contains("six-digit", Message(await Receive(english[0], chatId: 789, language: "en")));
        scope.ServiceProvider.GetRequiredService<Microsoft.Extensions.Configuration.IConfiguration>()["Telegram:SiteUrl"] =
            "https://todo.example.test/";
        var menu = await Receive("/start");
        var site = menu.GetProperty("reply_markup").GetProperty("inline_keyboard")[0][0];
        Assert.Equal("https://todo.example.test/#/settings/notifications", site.GetProperty("url").GetString());
        Assert.False(site.TryGetProperty("callback_data", out _));
        Assert.Contains("六位绑定码", Message(await Receive(Button(welcome, "绑定账号"), true)));
        Assert.Contains("切勿转发", Message(await Receive(Button(welcome, "使用帮助"), true)));
        var expired = await Start();
        clock.Advance(TimeSpan.FromMinutes(6));
        Assert.Contains("过期", Message(await Receive(expired.BindingCode!)));
        var challenge = await Start();
        var code = challenge.BindingCode!;
        Assert.NotEqual(code, await db.Database.SqlQueryRaw<string>("SELECT Code AS Value FROM PushChallenges").SingleAsync());
        for (var i = 0; i < 5; i++) Assert.Contains("无效", Message(await Receive("000000", chatId: 456)));
        Assert.Contains("稍后重试", Message(await Receive(code, chatId: 456)));
        var proof = new PushProof(challenge.Id, null);
        Assert.False(await TestApiClient.ReadJsonAsync<bool>(await user.PostJsonAsync(path + "/bindings/telegram", proof)));
        Assert.Contains("验证成功", Message(await Receive(code)));
        Assert.Contains("无效", Message(await Receive(code)));
        Assert.Contains("无效", Message(await Receive("/start " + challenge.Id.ToString("N"), chatId: 789)));
        Assert.True(await TestApiClient.ReadJsonAsync<bool>(await user.PostJsonAsync(path + "/bindings/telegram", proof)));
        var channel = await TestApiClient.ReadJsonAsync<PushChannelDto>(await user.PutJsonAsync(path,
            Setup("telegram") with { Credentials = null, Binding = proof }));
        var linked = Keyboard(http.Requests.Last().Body);
        Assert.Equal(new[] { "📋 绑定状态", "🔔 测试推送", "⚙️ 推送设置", "❓ 使用帮助", "🔗 新增绑定", "🔓 解除绑定" }, linked);
        Assert.Contains("六位绑定码", Message(await Receive(linked[4])));
        Assert.Contains("个人推送", Message(await Receive(linked[2])));
        var status = await Receive(Button(welcome, "绑定状态"), true);
        Assert.Contains("已启用", Message(status));
        var test = Button(status, "测试推送");
        var unlink = Button(status, "解除绑定");
        Assert.Contains("失效", Message(await Receive(test, true, 789)));
        Assert.Contains("推送测试", Message(await Receive(test, true)));
        Assert.Contains("稍后重试", Message(await Receive(test, true)));
        Assert.Contains("稍后重试", Message(await Receive(linked[1])));
        Assert.Contains("已启用", Message(await Receive("/status")));
        Assert.Contains("失效", Message(await Receive(unlink, true, 789)));
        var prompt = await Receive(unlink, true);
        var confirm = Button(prompt, "确认解绑");
        Assert.Contains("失效", Message(await Receive(confirm, true, 789)));
        await Receive(Button(prompt, "取消"), true);
        Assert.Contains("失效", Message(await Receive(confirm, true)));
        Assert.Equal(channel.Id, Assert.Single(await TestApiClient.ReadJsonAsync<PushChannelDto[]>(await user.GetAsync(path))).Id);

        // The same Telegram chat can manage channels in more than one workspace.
        clock.Advance(TimeSpan.FromMinutes(1));
        var other = await TestApiClient.ReadJsonAsync<WorkspaceSummaryDto>(
            await user.PostJsonAsync("/api/workspaces", new { name = "Another workspace" }));
        var otherPath = $"/api/workspaces/{other.Id}/push/personal";
        var otherChallenge = await TestApiClient.ReadJsonAsync<PushChallengeDto>(
            await user.PostJsonAsync(otherPath + "/bindings", new StartPushBinding("telegram", null)));
        Assert.Contains("验证成功", Message(await Receive(otherChallenge.BindingCode!)));
        var otherChannel = await TestApiClient.ReadJsonAsync<PushChannelDto>(await user.PutJsonAsync(otherPath,
            Setup("telegram") with { Credentials = null, Binding = new(otherChallenge.Id, null), Enabled = false }));
        await Receive("status", true);
        Assert.Contains(http.Requests, r => r.Url.AbsolutePath.EndsWith("/sendMessage") &&
            Message(r.Body).Contains(other.Name) && Message(r.Body).Contains("已暂停"));
        foreach (var action in new[] { "/test", "/unbind" })
        {
            await Receive(action);
            var choices = http.Requests.Where(r => r.Url.AbsolutePath.EndsWith("/sendMessage")).ToList();
            Assert.Contains(choices, r => Message(r.Body).Contains(other.Name));
            Assert.Contains(choices, r => Message(r.Body).Contains(account.Workspaces[0].Name));
            Assert.DoesNotContain(choices, r => Message(r.Body).Contains("确认解除") || Message(r.Body).Contains("推送测试"));
        }
        var fresh = Button(await Receive(unlink, true), "确认解绑");
        Assert.Contains("已解除", Message(await Receive(fresh, true)));
        Assert.Equal(linked, CurrentKeyboard());
        Assert.Empty(await TestApiClient.ReadJsonAsync<PushChannelDto[]>(await user.GetAsync(path)));
        Assert.Equal(otherChannel.Id, Assert.Single(await TestApiClient.ReadJsonAsync<PushChannelDto[]>(await user.GetAsync(otherPath))).Id);
        Assert.Contains("失效", Message(await Receive(fresh, true)));
        var finalPrompt = await Receive(linked[5]);
        Assert.Contains(other.Name, Message(finalPrompt));
        Assert.Contains("已解除", Message(await Receive(Button(finalPrompt, "确认解绑"), true)));
        Assert.Equal(initial, CurrentKeyboard());
        Assert.Contains("尚未绑定", Message(await Receive("/test")));

        // Removing the final binding in the web app also restores the private chat's keyboard.
        clock.Advance(TimeSpan.FromMinutes(1));
        var again = await Start();
        await Receive(again.BindingCode!);
        var rebound = await TestApiClient.ReadJsonAsync<PushChannelDto>(await user.PutJsonAsync(path,
            Setup("telegram") with { Credentials = null, Binding = new(again.Id, null) }));
        Assert.Equal(linked, Keyboard(http.Requests.Last().Body));
        http.Requests.Clear();
        (await user.DeleteAsync($"{path}/{rebound.Id}")).EnsureSuccessStatusCode();
        var notice = Assert.Single(http.Requests);
        Assert.Equal("123", notice.Body.GetProperty("chat_id").GetString());
        Assert.Equal(initial, Keyboard(notice.Body));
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
    public async Task UpgradeFromEleven_LeavesDeletionOffAndPreservesItOnLegacyEdits()
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        var account = await client.RegisterAsync("v11@push.test", Guid.NewGuid().ToString("N"), "User");
        var wid = account.Workspaces[0].Id;
        var path = $"/api/workspaces/{wid}/push/personal";
        var channel = await SeedLegacyAsync(factory.Services, wid, account.User.Id, Personal());
        (await client.PutJsonAsync(path, channel with { StatusChange = true })).EnsureSuccessStatusCode();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();
        await db.Database.ExecuteSqlRawAsync("ALTER TABLE PushChannels DROP COLUMN Deletion; PRAGMA user_version=11;");
        await DatabaseInitializer.InitializeAsync(factory.Services, db.Database.GetConnectionString()!, false);
        var saved = Assert.Single(await TestApiClient.ReadJsonAsync<PushChannelDto[]>(await client.GetAsync(path)));
        Assert.False(saved.Deletion);
        Assert.True(saved.StatusChange);
        (await client.PutJsonAsync(path, channel with { Deletion = true })).EnsureSuccessStatusCode();
        var edited = await TestApiClient.ReadJsonAsync<PushChannelDto>(await client.PutJsonAsync(path, channel with { Reminder = false }));
        Assert.True(edited.Deletion && edited.StatusChange);
    }

    [Fact]
    public async Task UpgradeFromNine_PreservesCreationAndPendingDeliveryWithStatusChangeOff()
    {
        var http = new Stub();
        await using var factory = new TestWebApplicationFactory();
        await using var app = factory.WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<IHttpClientFactory>(http)));
        var client = new TestApiClient(app.CreateClient());
        var account = await client.RegisterAsync("v9@push.test", Guid.NewGuid().ToString("N"), "User");
        var wid = account.Workspaces[0].Id;
        var path = $"/api/workspaces/{wid}";
        var channel = await SeedLegacyAsync(app.Services, wid, account.User.Id, Personal());
        (await client.PutJsonAsync(path + "/push/personal", channel with { Creation = true })).EnsureSuccessStatusCode();
        (await client.PostJsonAsync(path + "/tasks", new { title = "Pending" })).EnsureSuccessStatusCode();
        using var scope = app.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();
        await db.Database.ExecuteSqlRawAsync("""
            ALTER TABLE PushChannels DROP COLUMN StatusChange;
            ALTER TABLE PushDeliveries DROP COLUMN PreviousStatus;
            ALTER TABLE PushDeliveries DROP COLUMN NewStatus;
            PRAGMA user_version=9;
            """);
        await DatabaseInitializer.InitializeAsync(app.Services, db.Database.GetConnectionString()!, false);
        var saved = Assert.Single(await TestApiClient.ReadJsonAsync<PushChannelDto[]>(await client.GetAsync(path + "/push/personal")));
        Assert.True(saved.Creation);
        Assert.False(saved.StatusChange);
        await scope.ServiceProvider.GetRequiredService<PushDispatcher>().DispatchAsync(default);
        Assert.Contains("任务创建", Assert.Single(http.Requests).Body.GetProperty("text").GetString());
    }

    [Fact]
    public async Task UpgradeFromEight_KeepsExistingSubscriptionsWithCreationOff()
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        var account = await client.RegisterAsync("upgrade@push.test", Guid.NewGuid().ToString("N"), "User");
        var wid = account.Workspaces[0].Id;
        var legacy = await SeedLegacyAsync(factory.Services, wid, account.User.Id, Personal() with { Assignment = false });
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();
        await db.Database.ExecuteSqlRawAsync("ALTER TABLE PushChannels DROP COLUMN Creation; PRAGMA user_version=8;");
        await DatabaseInitializer.InitializeAsync(factory.Services, db.Database.GetConnectionString()!, false);
        var channel = Assert.Single(await TestApiClient.ReadJsonAsync<PushChannelDto[]>(
            await client.GetAsync($"/api/workspaces/{wid}/push/personal")));
        Assert.Equal(legacy.Id, channel.Id);
        Assert.False(channel.Creation);
        Assert.False(channel.Assignment);
        Assert.True(channel.Reminder && channel.Comment && channel.Mention);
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
        Assert.Equal(15L, await db.Database.SqlQueryRaw<long>("PRAGMA user_version").AsAsyncEnumerable().SingleAsync());
    }

    [Fact]
    public async Task TeamProjects_UpgradePreservesScopeAndDeletingAProjectNeverWidensIt()
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        var auth = await client.RegisterAsync("scope@push.test", Guid.NewGuid().ToString("N"), "Admin");
        var path = $"/api/workspaces/{auth.Workspaces[0].Id}";
        var team = path + "/push/team";
        async Task<Guid> Project(string name) => (await TestApiClient.ReadJsonAsync<ProjectDto>(
            await client.PostJsonAsync(path + "/projects", new { name, color = "#4F46E5" }))).Id;
        async Task<PushChannelDto> Read() => Assert.Single(await TestApiClient.ReadJsonAsync<PushChannelDto[]>(await client.GetAsync(team)));
        var a = await Project("A");
        var b = await Project("B");
        var c = await Project("C");
        var request = Setup() with { ProjectId = a };
        var saved = await TestApiClient.ReadJsonAsync<PushChannelDto>(await client.PutJsonAsync(team, request));
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();
        await db.Database.ExecuteSqlRawAsync("""
            DROP TRIGGER PromotePushChannelProject;
            DROP TABLE PushChannelProjects;
            PRAGMA user_version=10;
            """);
        await DatabaseInitializer.InitializeAsync(factory.Services, db.Database.GetConnectionString()!, false);
        Assert.Equal(new[] { a }, (await Read()).ProjectIds);
        var edit = request with { Id = saved.Id, Credentials = null };
        (await client.PutJsonAsync(team, edit with { ProjectIds = [a, b, c] })).EnsureSuccessStatusCode();
        (await client.PutJsonAsync(team, edit with { Reminder = false })).EnsureSuccessStatusCode();
        Assert.Equal(3, (await Read()).ProjectIds!.Length);
        (await client.DeleteAsync($"{path}/projects/{c}")).EnsureSuccessStatusCode();
        Assert.Equal(new[] { a, b }, (await Read()).ProjectIds);
        (await client.DeleteAsync($"{path}/projects/{a}")).EnsureSuccessStatusCode();
        Assert.Equal(new[] { b }, (await Read()).ProjectIds);
        (await client.DeleteAsync($"{path}/projects/{b}")).EnsureSuccessStatusCode();
        Assert.Empty(await TestApiClient.ReadJsonAsync<PushChannelDto[]>(await client.GetAsync(team)));
    }

    [Fact]
    public async Task TeamProjects_ExplicitSelectionExcludesInboxAndFutureProjectsAndRechecksBeforeSending()
    {
        var http = new Stub();
        await using var factory = new TestWebApplicationFactory();
        await using var app = factory.WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<IHttpClientFactory>(http)));
        var client = new TestApiClient(app.CreateClient());
        var auth = await client.RegisterAsync("multi@push.test", Guid.NewGuid().ToString("N"), "Admin");
        var path = $"/api/workspaces/{auth.Workspaces[0].Id}";
        var team = path + "/push/team";
        async Task<Guid> Project(string name) => (await TestApiClient.ReadJsonAsync<ProjectDto>(
            await client.PostJsonAsync(path + "/projects", new { name, color = "#4F46E5" }))).Id;
        async Task<Guid> Create(string title, Guid? projectId) => (await TestApiClient.ReadJsonAsync<TaskDto>(
            await client.PostJsonAsync(path + "/tasks", new { title, projectId }))).Id;
        var a = await Project("A");
        var b = await Project("B");
        var request = Setup() with { Creation = true, ProjectIds = [a, b], Mode = "brief" };
        var saved = await TestApiClient.ReadJsonAsync<PushChannelDto>(await client.PutJsonAsync(team, request));
        var edit = request with { Id = saved.Id, Credentials = null };
        var c = await Project("C");
        await Create("First", a);
        await Create("Second", b);
        await Create("Excluded", c);
        await Create("Inbox", null);
        var moved = await Create("Moved", b);
        (await client.PatchJsonAsync($"{path}/tasks/{moved}", new { projectId = c })).EnsureSuccessStatusCode();
        (await client.PutJsonAsync(team, edit with { ProjectIds = [b, a] })).EnsureSuccessStatusCode();
        using var scope = app.Services.CreateScope();
        var dispatcher = scope.ServiceProvider.GetRequiredService<PushDispatcher>();
        await dispatcher.DispatchAsync(default);
        Assert.Equal(2, http.Requests.Count);
        Assert.Contains(http.Requests, r => r.Body.ToString().Contains("First"));
        Assert.Contains(http.Requests, r => r.Body.ToString().Contains("Second"));
        Assert.Equal(3, (await TestApiClient.ReadJsonAsync<PushLogDto[]>(await client.GetAsync(team + "/history"))).Length);
        await Create("Pending", b);
        (await client.PutJsonAsync(team, edit with { ProjectIds = [a] })).EnsureSuccessStatusCode();
        (await client.PutJsonAsync(team, edit with { ProjectIds = null })).EnsureSuccessStatusCode();
        await Create("Future", await Project("D"));
        await Create("Included", null);
        await dispatcher.DispatchAsync(default);
        Assert.Equal(4, http.Requests.Count);
        Assert.Contains(http.Requests, r => r.Body.ToString().Contains("Future"));
        Assert.Contains(http.Requests, r => r.Body.ToString().Contains("Included"));
    }

    [Fact]
    public async Task HistorySearch_PagesBeyondFiftyAndFiltersBeforeCounting()
    {
        var clock = new FakeTimeProvider(DateTimeOffset.UtcNow);
        await using var factory = new TestWebApplicationFactory(customTimeProvider: clock);
        var client = factory.CreateApiClient();
        var ws = (await client.RegisterAsync("logs@push.test", Guid.NewGuid().ToString("N"), "Owner")).Workspaces[0];
        var team = $"/api/workspaces/{ws.Id}/push/team";
        var channel = await TestApiClient.ReadJsonAsync<PushChannelDto>(await client.PutJsonAsync(team, Setup()));
        var other = await TestApiClient.ReadJsonAsync<PushChannelDto>(await client.PutJsonAsync(team, Setup("telegram") with
        {
            Credentials = new PushCredentials("123456:" + Guid.NewGuid().ToString("N"), "-10000")
        }));
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();
        var now = clock.GetUtcNow().UtcDateTime;
        Task Add(Guid channelId, DateTime at, string kind, string state) =>
            db.Database.ExecuteSqlAsync($"""
                INSERT INTO PushDeliveries (Id, ChannelId, EventId, Kind, State, Attempts, CreatedAt, NextAttemptAt)
                VALUES ({Guid.NewGuid()}, {channelId}, {Guid.NewGuid()}, {kind}, {state}, 1, {at}, {at});
                """);
        for (var i = 0; i < 49; i++)
            await Add(channel.Id, now.AddMinutes(-i), "test", "sent");
        await Add(channel.Id, now.AddHours(-1), "reminder", "failed");
        await Add(other.Id, now.AddHours(-2), "test", "failed");
        await Add(channel.Id, now.AddDays(-30), "test", "failed");
        await Add(channel.Id, now.AddDays(-30).AddSeconds(-1), "test", "failed");

        async Task<PushLogPage> Search(PushLogQuery query) =>
            await TestApiClient.ReadJsonAsync<PushLogPage>(await client.PostJsonAsync(team + "/history/search", query));
        var query = new PushLogQuery(1, 25);
        var first = await Search(query);
        Assert.Equal(52, first.Total);
        Assert.Equal(Enumerable.Range(0, 25).Select(i => now.AddMinutes(-i)), first.Items.Select(i => i.CreatedAt));
        var last = await Search(query with { Page = 3 });
        Assert.Equal([other.Id, channel.Id], last.Items.Select(i => i.ChannelId));
        var pastEnd = await Search(query with { Page = 4 });
        Assert.Empty(pastEnd.Items);
        Assert.Equal(52, pastEnd.Total);
        var filtered = await Search(new PushLogQuery(1, 1, channel.Id, "failed", "test"));
        Assert.Equal(1, filtered.Total);
        Assert.Equal(now.AddDays(-30), Assert.Single(filtered.Items).CreatedAt);
        Assert.Equal(50, (await TestApiClient.ReadJsonAsync<PushLogDto[]>(await client.GetAsync(team + "/history"))).Length);

        foreach (var invalid in new[] { query with { Page = 0 }, query with { Page = int.MaxValue },
            query with { PageSize = 0 }, query with { PageSize = 501 }, query with { ChannelId = Guid.Empty },
            query with { State = "unknown" }, query with { Kind = "unknown" } })
            Assert.Equal(HttpStatusCode.BadRequest, (await client.PostJsonAsync(team + "/history/search", invalid)).StatusCode);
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
        var history = new PushLogQuery(1, 25);
        Assert.Equal(HttpStatusCode.Forbidden, (await member.GetAsync(path + "personal")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await member.PostJsonAsync(path + "personal/history/search", history)).StatusCode);
        (await member.PostJsonAsync("/api/workspaces/join", new { inviteCode = ws.InviteCode })).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Forbidden, (await member.PutJsonAsync(path + "team", request)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await member.GetAsync(path + "team/history")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await member.PostJsonAsync(path + "team/history/search", history)).StatusCode);
        var project = await TestApiClient.ReadJsonAsync<ProjectDto>(await member.PostJsonAsync(
            $"/api/workspaces/{other.Id}/projects", new { name = "Other", color = "#4F46E5" }));
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PutJsonAsync(path + "team", request with { ProjectId = project.Id })).StatusCode);
        var local = await TestApiClient.ReadJsonAsync<ProjectDto>(await owner.PostJsonAsync(
            $"/api/workspaces/{ws.Id}/projects", new { name = "Local", color = "#4F46E5" }));
        foreach (Guid[] ids in new Guid[][] { [], [local.Id, project.Id], [local.Id, local.Id] })
            Assert.Equal(HttpStatusCode.BadRequest, (await owner.PutJsonAsync(path + "team", request with { ProjectIds = ids })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await member.PutJsonAsync(path + "team", request with { ProjectIds = [local.Id] })).StatusCode);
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
        Assert.Equal(HttpStatusCode.BadRequest, (await member.PutJsonAsync(path + "personal", legacy with { ProjectIds = [local.Id] })).StatusCode);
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
    public async Task TelegramGroup_FormatsDetailsWithoutParsingUserTextAsMarkup()
    {
        var http = new Stub();
        await using var factory = new TestWebApplicationFactory();
        await using var app = factory.WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<IHttpClientFactory>(http)));
        var client = new TestApiClient(app.CreateClient());
        var account = await client.RegisterAsync("style@push.test", Guid.NewGuid().ToString("N"), "Lin");
        var path = $"/api/workspaces/{account.Workspaces[0].Id}";
        var project = await TestApiClient.ReadJsonAsync<ProjectDto>(await client.PostJsonAsync(
            path + "/projects", new { name = "Design & QA", color = "#4F46E5" }));
        var group = Personal() with { Creation = true, Mode = "detail",
            Credentials = new PushCredentials("123456:" + Guid.NewGuid().ToString("N"), "-10000") };
        (await client.PutJsonAsync(path + "/push/team", group)).EnsureSuccessStatusCode();
        var title = "🚀 <b>R&D</b> *[draft]* " + new string('测', 100);
        (await client.PostJsonAsync(path + "/tasks", new { title, assigneeId = account.User.Id,
            projectId = project.Id, priority = "high", dueAt = DateTimeOffset.UtcNow.AddDays(1) })).EnsureSuccessStatusCode();
        using var scope = app.Services.CreateScope();
        await scope.ServiceProvider.GetRequiredService<PushDispatcher>().DispatchAsync(default);
        var body = Assert.Single(http.Requests).Body;
        Assert.Equal("-10000", body.GetProperty("chat_id").GetString());
        Assert.False(body.TryGetProperty("parse_mode", out _));
        Assert.True(body.GetProperty("link_preview_options").GetProperty("is_disabled").GetBoolean());
        var text = body.GetProperty("text").GetString()!;
        Assert.StartsWith($"📝 任务创建 · NextTodo\n\n{title}\n\n📅 截止 ", text);
        Assert.Contains("📁 项目 · Design & QA\n👤 负责人 · Lin\n🟠 优先级 · 高", text);
        var bold = body.GetProperty("entities").EnumerateArray()
            .Where(e => e.GetProperty("type").GetString() == "bold")
            .Select(e => text.Substring(e.GetProperty("offset").GetInt32(), e.GetProperty("length").GetInt32()));
        Assert.Equal(new[] { "任务创建", title }, bold);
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
            await PollTelegramAsync(app.Services);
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
        if (change == "replace")
        {
            var confirmation = Assert.Single(http.Requests.Skip(1));
            Assert.Equal("456", confirmation.Body.GetProperty("chat_id").GetString());
            Assert.Contains("绑定成功", confirmation.Body.GetProperty("text").GetString());
        }
        var log = Assert.Single(await TestApiClient.ReadJsonAsync<PushLogDto[]>(await client.GetAsync(path + "/push/personal/history")));
        Assert.Equal("skipped", log.State);
        clock.Advance(TimeSpan.FromMinutes(2));
        await dispatcher.DispatchAsync(default);
        Assert.Equal(change == "replace" ? 2 : 1, http.Requests.Count);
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
    public async Task Creation_RespectsCreatorAndTeamProjectAndStopsOnUnsubscribe()
    {
        var http = new Stub();
        await using var factory = new TestWebApplicationFactory();
        await using var app = factory.WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<IHttpClientFactory>(http)));
        var owner = new TestApiClient(app.CreateClient());
        var member = new TestApiClient(app.CreateClient());
        var account = await owner.RegisterAsync("creator@push.test", Guid.NewGuid().ToString("N"), "Creator");
        var ws = account.Workspaces[0];
        await member.RegisterAsync("other@push.test", Guid.NewGuid().ToString("N"), "Other");
        (await member.PostJsonAsync("/api/workspaces/join", new { inviteCode = ws.InviteCode })).EnsureSuccessStatusCode();
        var path = $"/api/workspaces/{ws.Id}";
        var personal = path + "/push/personal";
        var request = await SeedLegacyAsync(app.Services, ws.Id, account.User.Id, Personal() with { Assignment = false });
        (await owner.PostJsonAsync(path + "/tasks", new { title = "Before opt-in" })).EnsureSuccessStatusCode();
        (await owner.PutJsonAsync(personal, request with { Creation = true })).EnsureSuccessStatusCode();
        // An older client editing another preference must preserve the new subscription.
        Assert.True((await TestApiClient.ReadJsonAsync<PushChannelDto>(
            await owner.PutJsonAsync(personal, request with { Mode = "brief" }))).Creation);
        var project = await TestApiClient.ReadJsonAsync<ProjectDto>(await owner.PostJsonAsync(
            path + "/projects", new { name = "Only this project", color = "#4F46E5" }));
        (await owner.PutJsonAsync(path + "/push/team", Setup() with
            { ProjectId = project.Id, Creation = true, Assignment = false })).EnsureSuccessStatusCode();
        (await owner.PostJsonAsync(path + "/tasks", new { title = "Inbox", assigneeId = account.User.Id })).EnsureSuccessStatusCode();
        (await member.PostJsonAsync(path + "/tasks",
            new { title = "Team", projectId = project.Id, assigneeId = account.User.Id })).EnsureSuccessStatusCode();
        using var scope = app.Services.CreateScope();
        var dispatcher = scope.ServiceProvider.GetRequiredService<PushDispatcher>();
        await dispatcher.DispatchAsync(default);
        Assert.Equal(2, http.Requests.Count);
        var telegram = Assert.Single(http.Requests, r => r.Url.Host == "api.telegram.org");
        Assert.Contains("Inbox", telegram.Body.GetProperty("text").GetString());
        var group = Assert.Single(http.Requests, r => r.Url.Host == "qyapi.weixin.qq.com");
        Assert.DoesNotContain("Team", group.Body.ToString());
        var teamLog = Assert.Single(await TestApiClient.ReadJsonAsync<PushLogDto[]>(await owner.GetAsync(path + "/push/team/history")));
        Assert.Equal("creation", teamLog.Kind);
        Assert.Equal("sent", teamLog.State);

        (await owner.PostJsonAsync(path + "/tasks", new { title = "Pending" })).EnsureSuccessStatusCode();
        var edit = request with { Mode = "brief" };
        (await owner.PutJsonAsync(personal, edit with { Creation = false })).EnsureSuccessStatusCode();
        (await owner.PutJsonAsync(personal, edit with { Creation = true })).EnsureSuccessStatusCode();
        await dispatcher.DispatchAsync(default);
        Assert.Equal(2, http.Requests.Count);
        var logs = await TestApiClient.ReadJsonAsync<PushLogDto[]>(await owner.GetAsync(personal + "/history"));
        Assert.Single(logs, d => d.Kind == "creation" && d.State == "sent");
        Assert.Single(logs, d => d.Kind == "creation" && d.State == "skipped");
        var query = new PushLogQuery(1, 25, request.Id, "skipped", "creation");
        var page = await TestApiClient.ReadJsonAsync<PushLogPage>(await owner.PostJsonAsync(personal + "/history/search", query));
        Assert.Equal(request.Id, Assert.Single(page.Items).ChannelId);
        var hidden = await TestApiClient.ReadJsonAsync<PushLogPage>(await member.PostJsonAsync(personal + "/history/search", query));
        Assert.Equal(0, hidden.Total);
        Assert.Empty(hidden.Items);
    }

    [Fact]
    public async Task Deletion_NotifiesCreatorAndAssigneeOnceAndRespectsTeamProject()
    {
        var http = new Stub();
        await using var factory = new TestWebApplicationFactory();
        await using var app = factory.WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<IHttpClientFactory>(http)));
        var owner = new TestApiClient(app.CreateClient());
        var member = new TestApiClient(app.CreateClient());
        var account = await owner.RegisterAsync("delete@push.test", Guid.NewGuid().ToString("N"), "Owner");
        var ws = account.Workspaces[0];
        var user = (await member.RegisterAsync("assignee@push.test", Guid.NewGuid().ToString("N"), "Member")).User;
        (await member.PostJsonAsync("/api/workspaces/join", new { inviteCode = ws.InviteCode })).EnsureSuccessStatusCode();
        (await member.PatchJsonAsync("/api/auth/me/preferences", new { locale = "en" })).EnsureSuccessStatusCode();
        var path = $"/api/workspaces/{ws.Id}";
        var personal = path + "/push/personal";
        var request = Personal() with { Assignment = false, Mode = "brief" };
        var first = await SeedLegacyAsync(app.Services, ws.Id, account.User.Id, request);
        var second = await SeedLegacyAsync(app.Services, ws.Id, user.Id, request);
        (await owner.PutJsonAsync(personal, first with { Deletion = true })).EnsureSuccessStatusCode();
        (await member.PutJsonAsync(personal, second with { Deletion = true })).EnsureSuccessStatusCode();
        var project = await TestApiClient.ReadJsonAsync<ProjectDto>(await owner.PostJsonAsync(
            path + "/projects", new { name = "Selected", color = "#4F46E5" }));
        (await owner.PutJsonAsync(path + "/push/team", Setup() with
            { ProjectId = project.Id, Deletion = true, Assignment = false })).EnsureSuccessStatusCode();
        var task = await TestApiClient.ReadJsonAsync<TaskDto>(await owner.PostJsonAsync(path + "/tasks",
            new { title = "Shared", assigneeId = user.Id, projectId = project.Id }));
        var url = $"{path}/tasks/{task.Id}";
        Assert.Equal(HttpStatusCode.Forbidden, (await member.DeleteAsync(url)).StatusCode);
        Assert.Empty(await TestApiClient.ReadJsonAsync<PushLogDto[]>(await member.GetAsync(personal + "/history")));
        (await owner.DeleteAsync(url)).EnsureSuccessStatusCode();
        using var scope = app.Services.CreateScope();
        var dispatcher = scope.ServiceProvider.GetRequiredService<PushDispatcher>();
        await dispatcher.DispatchAsync(default);
        Assert.Equal(3, http.Requests.Count);
        var messages = http.Requests.Where(r => r.Url.Host == "api.telegram.org").Select(r => r.Body.GetProperty("text").GetString());
        Assert.Contains("🗑️ 删除任务 · NextTodo\n\nShared", messages);
        Assert.Contains("🗑️ Task deleted · NextTodo\n\nShared", messages);
        var group = Assert.Single(http.Requests, r => r.Url.Host == "qyapi.weixin.qq.com");
        var text = group.Body.GetProperty("text").GetProperty("content").GetString();
        Assert.Contains("删除任务", text);
        Assert.DoesNotContain("Shared", text);

        http.Requests.Clear();
        var own = await TestApiClient.ReadJsonAsync<TaskDto>(await owner.PostJsonAsync(path + "/tasks",
            new { title = "Inbox", assigneeId = account.User.Id }));
        (await owner.DeleteAsync($"{path}/tasks/{own.Id}")).EnsureSuccessStatusCode();
        await dispatcher.DispatchAsync(default);
        Assert.Contains("Inbox", Assert.Single(http.Requests).Body.GetProperty("text").GetString());
    }

    [Fact]
    public async Task Deletion_SkipsRestoredAndUnsubscribedTasksWithoutRevivingOldPushes()
    {
        var http = new Stub();
        await using var factory = new TestWebApplicationFactory();
        await using var app = factory.WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<IHttpClientFactory>(http)));
        var client = new TestApiClient(app.CreateClient());
        var account = await client.RegisterAsync("trash@push.test", Guid.NewGuid().ToString("N"), "User");
        var wid = account.Workspaces[0].Id;
        var path = $"/api/workspaces/{wid}";
        var personal = path + "/push/personal";
        var channel = await SeedLegacyAsync(app.Services, wid, account.User.Id, Personal());
        var enabled = channel with { Deletion = true, Creation = true };
        (await client.PutJsonAsync(personal, enabled)).EnsureSuccessStatusCode();
        var task = await TestApiClient.ReadJsonAsync<TaskDto>(await client.PostJsonAsync(path + "/tasks", new { title = "Hidden" }));
        var url = $"{path}/tasks/{task.Id}";
        using var scope = app.Services.CreateScope();
        var dispatcher = scope.ServiceProvider.GetRequiredService<PushDispatcher>();
        (await client.DeleteAsync(url)).EnsureSuccessStatusCode();
        (await client.PostEmptyAsync(url + "/restore")).EnsureSuccessStatusCode();
        await dispatcher.DispatchAsync(default);
        Assert.Empty(http.Requests);

        (await client.DeleteAsync(url)).EnsureSuccessStatusCode();
        (await client.PutJsonAsync(personal, enabled with { Deletion = false })).EnsureSuccessStatusCode();
        (await client.PutJsonAsync(personal, enabled)).EnsureSuccessStatusCode();
        await dispatcher.DispatchAsync(default);
        Assert.Empty(http.Requests);
        (await client.PostEmptyAsync(url + "/restore")).EnsureSuccessStatusCode();
        (await client.DeleteAsync(url)).EnsureSuccessStatusCode();
        await dispatcher.DispatchAsync(default);
        Assert.Equal("🗑️ 删除任务 · NextTodo\n\n任务已移入回收站。", Assert.Single(http.Requests).Body.GetProperty("text").GetString());
        var logs = await TestApiClient.ReadJsonAsync<PushLogDto[]>(await client.GetAsync(personal + "/history"));
        Assert.Single(logs, log => log.Kind == "creation" && log.State == "skipped");
        Assert.Equal(2, logs.Count(log => log.Kind == "deletion" && log.State == "skipped"));
        Assert.Single(logs, log => log.Kind == "deletion" && log.State == "sent");
    }

    [Fact]
    public async Task StatusChange_UnassignedCreatorGetsRealTransitionsIncludingReopenAndOriginalRetry()
    {
        var clock = new FakeTimeProvider(DateTimeOffset.UtcNow);
        var http = new Stub { Status = HttpStatusCode.ServiceUnavailable };
        await using var factory = new TestWebApplicationFactory(customTimeProvider: clock);
        await using var app = factory.WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<IHttpClientFactory>(http)));
        var client = new TestApiClient(app.CreateClient());
        var account = await client.RegisterAsync("changes@push.test", Guid.NewGuid().ToString("N"), "User");
        var wid = account.Workspaces[0].Id;
        var path = $"/api/workspaces/{wid}";
        var channel = await SeedLegacyAsync(app.Services, wid, account.User.Id, Personal() with { Mode = "brief" });
        var personal = path + "/push/personal";
        (await client.PutJsonAsync(personal, channel with { StatusChange = true })).EnsureSuccessStatusCode();
        var task = await TestApiClient.ReadJsonAsync<TaskDto>(await client.PostJsonAsync(path + "/tasks", new { title = "Track" }));
        var url = $"{path}/tasks/{task.Id}";
        (await client.PatchJsonAsync(url, new { status = "todo", title = "Renamed" })).EnsureSuccessStatusCode();
        var move = new { status = "in_progress", orderedTaskIds = new[] { task.Id }, movedTaskId = task.Id };
        (await client.PostJsonAsync(path + "/tasks/reorder", move)).EnsureSuccessStatusCode();
        (await client.PostJsonAsync(path + "/tasks/reorder", move)).EnsureSuccessStatusCode();
        using var scope = app.Services.CreateScope();
        var dispatcher = scope.ServiceProvider.GetRequiredService<PushDispatcher>();
        await dispatcher.DispatchAsync(default);
        Assert.Contains("待办 → 进行中", Assert.Single(http.Requests).Body.GetProperty("text").GetString());

        http.Status = HttpStatusCode.OK;
        (await client.PatchJsonAsync(url, new { status = "done" })).EnsureSuccessStatusCode();
        await dispatcher.DispatchAsync(default);
        Assert.Contains("进行中 → 已完成", http.Requests.Last().Body.GetProperty("text").GetString());
        clock.Advance(TimeSpan.FromMinutes(1));
        await dispatcher.DispatchAsync(default);
        Assert.Contains("待办 → 进行中", http.Requests.Last().Body.GetProperty("text").GetString());
        (await client.PatchJsonAsync(url, new { status = "todo" })).EnsureSuccessStatusCode();
        await dispatcher.DispatchAsync(default);
        Assert.Contains("已完成 → 待办", http.Requests.Last().Body.GetProperty("text").GetString());

        (await client.PatchJsonAsync(url, new { status = "done" })).EnsureSuccessStatusCode();
        (await client.PutJsonAsync(personal, channel with { StatusChange = false })).EnsureSuccessStatusCode();
        (await client.PutJsonAsync(personal, channel with { StatusChange = true })).EnsureSuccessStatusCode();
        await dispatcher.DispatchAsync(default);
        Assert.Equal(4, http.Requests.Count);
        var logs = await TestApiClient.ReadJsonAsync<PushLogDto[]>(await client.GetAsync(personal + "/history"));
        Assert.All(logs, log => Assert.Equal("statusChange", log.Kind));
        Assert.Equal(3, logs.Count(log => log.State == "sent"));
        Assert.Single(logs, log => log.State == "skipped");
    }

    [Fact]
    public async Task StatusChange_TargetsCurrentAssigneeAndKeepsGroupDetailsPrivate()
    {
        var http = new Stub();
        await using var factory = new TestWebApplicationFactory();
        await using var app = factory.WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<IHttpClientFactory>(http)));
        var owner = new TestApiClient(app.CreateClient());
        var member = new TestApiClient(app.CreateClient());
        var account = await owner.RegisterAsync("owner-status@push.test", Guid.NewGuid().ToString("N"), "Owner");
        var ws = account.Workspaces[0];
        var user = (await member.RegisterAsync("assigned@push.test", Guid.NewGuid().ToString("N"), "Member")).User;
        (await member.PostJsonAsync("/api/workspaces/join", new { inviteCode = ws.InviteCode })).EnsureSuccessStatusCode();
        (await member.PatchJsonAsync("/api/auth/me/preferences", new { locale = "en" })).EnsureSuccessStatusCode();
        var path = $"/api/workspaces/{ws.Id}";
        var request = Personal() with { Assignment = false, Mode = "detail" };
        var first = await SeedLegacyAsync(app.Services, ws.Id, account.User.Id, request);
        var second = await SeedLegacyAsync(app.Services, ws.Id, user.Id, request);
        (await owner.PutJsonAsync(path + "/push/personal", first with { StatusChange = true })).EnsureSuccessStatusCode();
        (await member.PutJsonAsync(path + "/push/personal", second with { StatusChange = true })).EnsureSuccessStatusCode();
        (await owner.PutJsonAsync(path + "/push/team", Setup() with { StatusChange = true, Assignment = false })).EnsureSuccessStatusCode();
        var task = await TestApiClient.ReadJsonAsync<TaskDto>(await owner.PostJsonAsync(path + "/tasks", new { title = "Private" }));
        var url = $"{path}/tasks/{task.Id}";
        (await owner.PatchJsonAsync(url, new { assigneeId = user.Id, status = "done" })).EnsureSuccessStatusCode();
        using var scope = app.Services.CreateScope();
        var dispatcher = scope.ServiceProvider.GetRequiredService<PushDispatcher>();
        await dispatcher.DispatchAsync(default);
        Assert.Equal(2, http.Requests.Count);
        var telegram = Assert.Single(http.Requests, r => r.Url.Host == "api.telegram.org");
        Assert.Contains("To do → Done", telegram.Body.GetProperty("text").GetString());
        var group = Assert.Single(http.Requests, r => r.Url.Host == "qyapi.weixin.qq.com");
        var message = group.Body.GetProperty("text").GetProperty("content").GetString();
        Assert.Contains("任务状态变更", message);
        Assert.DoesNotContain("Private", message);
        Assert.DoesNotContain("→", message);
        Assert.Empty(await TestApiClient.ReadJsonAsync<PushLogDto[]>(await owner.GetAsync(path + "/push/personal/history")));

        (await member.PatchJsonAsync(url, new { status = "todo" })).EnsureSuccessStatusCode();
        (await owner.PatchJsonAsync(url, new { assigneeId = (Guid?)null })).EnsureSuccessStatusCode();
        await dispatcher.DispatchAsync(default);
        Assert.Single(http.Requests, r => r.Url.Host == "api.telegram.org");
        var logs = await TestApiClient.ReadJsonAsync<PushLogDto[]>(await member.GetAsync(path + "/push/personal/history"));
        Assert.Single(logs, log => log.Kind == "statusChange" && log.State == "skipped");
    }

    [Fact]
    public async Task DeadlineOnly_DoesNotSendUntilAtDeadlineReminderIsSelected()
    {
        var clock = new FakeTimeProvider(DateTimeOffset.UtcNow);
        var http = new Stub();
        await using var factory = new TestWebApplicationFactory(customTimeProvider: clock);
        await using var app = factory.WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<IHttpClientFactory>(http)));
        var client = new TestApiClient(app.CreateClient());
        var account = await client.RegisterAsync("deadline@push.test", Guid.NewGuid().ToString("N"), "User");
        var wid = account.Workspaces[0].Id;
        await SeedLegacyAsync(app.Services, wid, account.User.Id, Personal() with { Mode = "brief" });
        var path = $"/api/workspaces/{wid}/tasks";
        var dueAt = clock.GetUtcNow().AddMinutes(2);
        (await client.PostJsonAsync(path, new { title = "Deadline only", dueAt, assigneeId = account.User.Id })).EnsureSuccessStatusCode();
        var task = await TestApiClient.ReadJsonAsync<TaskDto>(await client.PostJsonAsync(path,
            new { title = "At deadline", dueAt, assigneeId = account.User.Id }));
        (await client.PatchJsonAsync($"{path}/{task.Id}", new { reminderOffsets = new[] { 0 } })).EnsureSuccessStatusCode();
        using var scope = app.Services.CreateScope();
        var scanner = scope.ServiceProvider.GetRequiredService<IReminderScanner>();
        var dispatcher = scope.ServiceProvider.GetRequiredService<PushDispatcher>();
        Assert.Equal(0, await scanner.ScanDueRemindersAsync());
        await dispatcher.DispatchAsync(default);
        Assert.Empty(http.Requests);
        clock.SetUtcNow(dueAt);
        Assert.Equal(1, await scanner.ScanDueRemindersAsync());
        Assert.Equal(0, await scanner.ScanDueRemindersAsync());
        await dispatcher.DispatchAsync(default);
        var sent = Assert.Single(http.Requests);
        Assert.Equal("api.telegram.org", sent.Url.Host);
        Assert.Contains("At deadline", sent.Body.GetProperty("text").GetString());
        Assert.StartsWith("⏰ 任务提醒 · NextTodo\n\nAt deadline\n\n📅 截止 ", sent.Body.GetProperty("text").GetString());
        Assert.DoesNotContain("👤", sent.Body.GetProperty("text").GetString());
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
