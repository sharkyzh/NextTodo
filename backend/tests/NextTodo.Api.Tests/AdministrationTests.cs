using System.Net;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using NextTodo.Api.Infrastructure;
using NextTodo.Application.Accounts;
using NextTodo.Application.Contracts;
using NextTodo.Domain;
using NextTodo.Infrastructure.Persistence;

namespace NextTodo.Api.Tests;

public sealed class AdministrationTests
{
    private const string Password = "Site-tests-" + "86!";
    private static readonly SiteSettings Open = new() { RegistrationMode = RegistrationMode.Open, ReviewRequired = false };

    private static async Task<(TestApiClient Root, AuthResponse Account)> BootstrapAsync(WebApplicationFactory<Program> factory)
    {
        var root = new TestApiClient(factory.CreateClient());
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();
        var admin = await db.Users.SingleAsync(u => u.Email == "admin");
        admin.PasswordHash = scope.ServiceProvider.GetRequiredService<IAccountPasswordHasher>().HashPassword(admin, Password);
        await db.SaveChangesAsync();
        var account = await root.LoginAsync("admin", Password);
        return (root, account);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task BuiltInAdmin_RetainsPasswordAndRootAccessAfterRestart(bool demo)
    {
        await using var factory = new TestWebApplicationFactory(enableDemoSeed: demo, registrationMode: "Disabled");
        var (client, account) = await BootstrapAsync(factory);
        await ErrorAsync(await client.PostJsonAsync("/api/auth/login", new { email = "admin", password = Password + "wrong" }),
            HttpStatusCode.Unauthorized, "INVALID_CREDENTIALS");
        Assert.Equal("root", account.AdminRole);
        Assert.Single(account.Workspaces);
        var changedPassword = Password + "new";
        using var changed = await client.PostJsonAsync("/api/auth/me/password",
            new { currentPassword = Password, newPassword = changedPassword });
        Assert.Equal(HttpStatusCode.NoContent, changed.StatusCode);

        await using var restarted = factory.WithWebHostBuilder(_ => { });
        var root = new TestApiClient(restarted.CreateClient());
        var session = await root.LoginAsync("admin", changedPassword);
        Assert.Equal(account.User.Id, session.User.Id);
        Assert.Equal(account.User.Id, UserId(await DashboardAsync(root), "admin"));
        await SetAsync(root, "settings", Open with { Maintenance = true });
        Assert.Equal("root", (await root.LoginAsync("admin", changedPassword)).AdminRole);
    }

    private static async Task<JsonElement> DashboardAsync(TestApiClient client)
        => await TestApiClient.ReadJsonAsync<JsonElement>(await client.GetAsync("/api/admin"));

    private static async Task SetAsync(TestApiClient root, string route, object body)
    {
        using var response = await root.PostJsonAsync("/api/admin/" + route, body);
        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
    }

    private static async Task ErrorAsync(HttpResponseMessage response, HttpStatusCode status, string code)
    {
        Assert.Equal(status, response.StatusCode);
        Assert.Equal(code, (await TestApiClient.ReadErrorAsync(response)).Error.Code);
    }

    private static Guid UserId(JsonElement dashboard, string email)
        => dashboard.GetProperty("users").EnumerateArray().Single(u => u.GetProperty("email").GetString() == email)
            .GetProperty("id").GetGuid();

    [Fact]
    public async Task Registration_RequiresApprovalBeforeSessionAndWorkspace_AndSupportsAuthenticatedReapplication()
    {
        await using var factory = new TestWebApplicationFactory();
        var (root, _) = await BootstrapAsync(factory);
        var client = factory.CreateApiClient();
        var settings = Open with { ReviewRequired = true, Banner = "Welcome", Popup = "Read me", LoginNotice = "Review required" };
        await SetAsync(root, "settings", settings);
        var config = await TestApiClient.ReadJsonAsync<AuthConfigResponse>(await client.GetAsync("/api/auth/config"));
        Assert.True(config.ReviewRequired);
        Assert.Equal(settings.LoginNotice, config.Announcement);

        var application = new { email = "new@example.test", password = Password, displayName = "New", reason = "Join" };
        var pending = await client.PostJsonAsync("/api/auth/register", application);
        Assert.Equal(HttpStatusCode.Accepted, pending.StatusCode);
        Assert.False(pending.Headers.Contains("Set-Cookie"));
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/auth/me")).StatusCode);
        await ErrorAsync(await client.PostJsonAsync("/api/auth/login", application), HttpStatusCode.Forbidden, "ACCOUNT_PENDING");
        var dashboard = await DashboardAsync(root);
        var id = UserId(dashboard, application.email);
        Assert.Single(dashboard.GetProperty("teams").EnumerateArray());
        Assert.Equal(HttpStatusCode.BadRequest, (await root.PostJsonAsync("/api/admin/review", new { ids = new[] { id } })).StatusCode);

        await SetAsync(root, "review", new { ids = new[] { id }, approve = false, reason = "Please clarify" });
        var rejected = await client.PostJsonAsync("/api/auth/login", application);
        await ErrorAsync(rejected, HttpStatusCode.Forbidden, "ACCOUNT_REJECTED");
        Assert.Contains("Please clarify", await rejected.Content.ReadAsStringAsync());
        await SetAsync(root, "settings", settings with { AllowReapply = false });
        Assert.Equal(HttpStatusCode.Conflict, (await client.PostJsonAsync("/api/auth/register", application)).StatusCode);
        await SetAsync(root, "settings", settings);
        Assert.Equal(HttpStatusCode.Conflict, (await client.PostJsonAsync("/api/auth/register",
            new { application.email, application.displayName, password = Password + "wrong" })).StatusCode);
        Assert.Equal(HttpStatusCode.Accepted, (await client.PostJsonAsync("/api/auth/register", application)).StatusCode);
        await SetAsync(root, "review", new { ids = new[] { id }, approve = true });
        var normal = await client.LoginAsync(application.email, Password);
        Assert.Equal(id, normal.User.Id);
        Assert.Single(normal.Workspaces);
        Assert.Equal(1, normal.CreatedCount);
        Assert.Equal(settings.Banner, normal.Announcement);
        Assert.Equal(settings.Popup, normal.Popup);
        Assert.Equal("none", normal.AdminRole);
        Assert.Equal(HttpStatusCode.Conflict, (await root.PostJsonAsync("/api/admin/review",
            new { ids = new[] { id }, approve = true })).StatusCode);
        dashboard = await DashboardAsync(root);
        Assert.Equal(30, dashboard.GetProperty("trend").GetArrayLength());
        Assert.True(dashboard.GetProperty("diagnostics").GetProperty("healthy").GetBoolean());
        Assert.Contains(dashboard.GetProperty("logs").EnumerateArray(), e => e.GetProperty("action").GetString() == "review.approve"
            && e.GetProperty("target").GetString() == id.ToString());
    }

    [Fact]
    public async Task InviteApproval_RechecksExpirationAndRotation_AndBatchCannotOveruseOneTimeCode()
    {
        var clock = new FakeTimeProvider(new DateTimeOffset(2026, 3, 1, 8, 0, 0, TimeSpan.Zero));
        await using var factory = new TestWebApplicationFactory(customTimeProvider: clock);
        var (root, account) = await BootstrapAsync(factory);
        var team = account.Workspaces.Single();
        var settings = Open with { RegistrationMode = RegistrationMode.InviteOnly, ReviewRequired = true };
        await SetAsync(root, "settings", settings);

        async Task<string> RotateAsync()
        {
            await SetAsync(root, "team", new { id = team.Id, action = "rotate", inviteDays = 1, inviteUses = 1 });
            var me = await TestApiClient.ReadJsonAsync<AuthResponse>(await root.GetAsync("/api/auth/me"));
            return me.Workspaces.Single().InviteCode!;
        }
        async Task<Guid> ApplyAsync(string email, string inviteCode)
        {
            using var response = await factory.CreateApiClient().PostJsonAsync("/api/auth/register",
                new { email, password = Password, displayName = email, inviteCode });
            Assert.Equal(HttpStatusCode.Accepted, response.StatusCode);
            return UserId(await DashboardAsync(root), email);
        }
        Task<HttpResponseMessage> ApproveAsync(params Guid[] ids)
            => root.PostJsonAsync("/api/admin/review", new { ids, approve = true });

        var old = await ApplyAsync("old@example.test", team.InviteCode!);
        var firstCode = await RotateAsync();
        await ErrorAsync(await ApproveAsync(old), HttpStatusCode.NotFound, "INVALID_INVITE_CODE");
        var expired = await ApplyAsync("expired@example.test", firstCode);
        clock.Advance(TimeSpan.FromDays(1));
        await root.LoginAsync(account.User.Email, Password);
        await ErrorAsync(await ApproveAsync(expired), HttpStatusCode.NotFound, "INVALID_INVITE_CODE");

        var current = await RotateAsync();
        var one = await ApplyAsync("one@example.test", current);
        var two = await ApplyAsync("two@example.test", current);
        await ErrorAsync(await ApproveAsync(one, two), HttpStatusCode.NotFound, "INVALID_INVITE_CODE");
        Assert.Empty((await DashboardAsync(root)).GetProperty("teams")[0].GetProperty("inviteHistory").EnumerateArray());
        Assert.Equal(HttpStatusCode.NoContent, (await ApproveAsync(one)).StatusCode);
        await ErrorAsync(await ApproveAsync(two), HttpStatusCode.NotFound, "INVALID_INVITE_CODE");
        var member = await factory.CreateApiClient().LoginAsync("one@example.test", Password);
        Assert.Equal(WorkspaceRole.Member, Assert.Single(member.Workspaces).Role);
        Assert.Equal(0, member.CreatedCount);
        var snapshot = await DashboardAsync(root);
        Assert.Equal(1, snapshot.GetProperty("teams")[0].GetProperty("inviteUses").GetInt32());
        Assert.DoesNotContain(current, snapshot.GetRawText());
    }

    [Fact]
    public async Task CreationQuota_AllowsJoiningWithZero_AndEnforcesCapacityAndTransferWithoutDeletingTeams()
    {
        await using var factory = new TestWebApplicationFactory();
        var (root, account) = await BootstrapAsync(factory);
        var team = Assert.Single(account.Workspaces);
        await SetAsync(root, "settings", Open with { CreateLimit = 0, MemberLimit = 1 });
        var client = factory.CreateApiClient();
        var user = await client.RegisterAsync("member@example.test", Password, "Member");
        Assert.Empty(user.Workspaces);
        var id = user.User.Id;
        Task<HttpResponseMessage> CreateAsync() => client.PostJsonAsync("/api/workspaces", new { name = "Test" });
        Task<HttpResponseMessage> JoinAsync() => client.PostJsonAsync("/api/workspaces/join", new { team.InviteCode });
        var transfer = new { id = team.Id, action = "transfer", ownerId = id };
        await ErrorAsync(await CreateAsync(), HttpStatusCode.Forbidden, "CREATE_LIMIT");
        await ErrorAsync(await JoinAsync(), HttpStatusCode.Conflict, "MEMBER_LIMIT");
        await SetAsync(root, "team", new { id = team.Id, action = "quota", memberLimit = 2 });
        Assert.Equal(WorkspaceRole.Member, (await TestApiClient.ReadJsonAsync<WorkspaceSummaryDto>(await JoinAsync())).Role);
        await ErrorAsync(await root.PostJsonAsync("/api/admin/team", transfer), HttpStatusCode.Forbidden, "CREATE_LIMIT");
        await SetAsync(root, "user", new { id, action = "quota", createLimit = 2 });
        Assert.Equal(HttpStatusCode.Created, (await CreateAsync()).StatusCode);
        await SetAsync(root, "team", transfer);
        await ErrorAsync(await CreateAsync(), HttpStatusCode.Forbidden, "CREATE_LIMIT");
        await SetAsync(root, "user", new { id, action = "quota", createLimit = 0 });
        var me = await TestApiClient.ReadJsonAsync<AuthResponse>(await client.GetAsync("/api/auth/me"));
        Assert.Equal(2, me.CreatedCount);
        Assert.Equal(WorkspaceRole.Admin, me.Workspaces.Single(w => w.Id == team.Id).Role);
        await SetAsync(root, "team", new { id = team.Id, action = "disable" });
        var route = $"/api/workspaces/{team.Id}/members";
        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync(route)).StatusCode);
        await SetAsync(root, "team", new { id = team.Id, action = "enable" });
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync(route)).StatusCode);
    }

    [Fact]
    public async Task AdminRoles_CannotEscalateOrModifyRoot_AndRevocationBlocksExistingSessions()
    {
        await using var factory = new TestWebApplicationFactory();
        var (root, account) = await BootstrapAsync(factory);
        var client = factory.CreateApiClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/admin")).StatusCode);
        var user = (await client.RegisterAsync("operator@example.test", Password, "Operator")).User;
        var other = factory.CreateApiClient();
        var target = (await other.RegisterAsync("target@example.test", Password, "Target")).User;
        var logout = new { id = target.Id, action = "logout" };
        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync("/api/admin")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PostJsonAsync("/api/admin/user", logout)).StatusCode);
        await SetAsync(root, "user", new { id = user.Id, action = "role", role = "auditor" });
        Assert.Equal("auditor", (await client.LoginAsync(user.Email, Password)).AdminRole);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/admin")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PostJsonAsync("/api/admin/user", logout)).StatusCode);

        await SetAsync(root, "user", new { id = user.Id, action = "role", role = "operator" });
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/admin")).StatusCode);
        Assert.Equal("operator", (await client.LoginAsync(user.Email, Password)).AdminRole);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PostJsonAsync("/api/admin/settings", Open)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PostJsonAsync("/api/admin/user",
            new { id = account.User.Id, action = "disable" })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PostJsonAsync("/api/admin/user",
            new { id = target.Id, action = "role", role = "operator" })).StatusCode);
        await SetAsync(client, "user", logout);
        Assert.Equal(HttpStatusCode.Unauthorized, (await other.GetAsync("/api/auth/me")).StatusCode);
        await other.LoginAsync(target.Email, Password);
        await SetAsync(client, "user", new { id = target.Id, action = "disable" });
        Assert.Equal(HttpStatusCode.Unauthorized, (await other.GetAsync("/api/auth/me")).StatusCode);
        await ErrorAsync(await other.PostJsonAsync("/api/auth/login", new { target.Email, password = Password }),
            HttpStatusCode.Forbidden, "ACCOUNT_DISABLED");
        await SetAsync(client, "user", new { id = target.Id, action = "enable" });
        Assert.Equal(target.Id, (await other.LoginAsync(target.Email, Password)).User.Id);
    }

    [Fact]
    public async Task Settings_ValidateBounds_BlockRegistrationImmediately_AndKeepRootAccessDuringMaintenance()
    {
        await using var factory = new TestWebApplicationFactory();
        var (root, _) = await BootstrapAsync(factory);
        var client = factory.CreateApiClient();
        await client.RegisterAsync("active@example.test", Password, "Active");
        foreach (var invalid in new[] { Open with { MemberLimit = 0 }, Open with { InviteDays = 0 },
            Open with { CreateLimit = -2 }, Open with { WarningPercent = 101 }, Open with { FileMb = 11 } })
            Assert.Equal(HttpStatusCode.BadRequest, (await root.PostJsonAsync("/api/admin/settings", invalid)).StatusCode);

        await SetAsync(root, "settings", Open with { RegistrationMode = RegistrationMode.Disabled });
        var applicant = new { email = "later@example.test", password = Password, displayName = "Later" };
        await ErrorAsync(await factory.CreateApiClient().PostJsonAsync("/api/auth/register", applicant),
            HttpStatusCode.Forbidden, "REGISTRATION_DISABLED");
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/auth/me")).StatusCode);
        await SetAsync(root, "settings", Open with { Maintenance = true });
        await ErrorAsync(await client.GetAsync("/api/workspaces"), HttpStatusCode.Forbidden, "MAINTENANCE");
        await ErrorAsync(await factory.CreateApiClient().PostJsonAsync("/api/auth/register", applicant),
            HttpStatusCode.Forbidden, "MAINTENANCE");
        Assert.True((await DashboardAsync(root)).GetProperty("settings").GetProperty("maintenance").GetBoolean());
        await SetAsync(root, "settings", Open);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/workspaces")).StatusCode);
    }

    private sealed class Mailbox : IAdminMail
    {
        public bool Configured => true;
        public List<(string Address, string Body)> Messages { get; } = [];

        public Task<bool> SendAsync(string address, string subject, string message, CancellationToken ct)
        {
            Messages.Add((address, message));
            return Task.FromResult(true);
        }
    }

    [Fact]
    public async Task ReviewNotification_AndSingleUsePasswordReset_InvalidateSessionsAndNeverExposeCodeInDashboard()
    {
        var mailbox = new Mailbox();
        await using var factory = new TestWebApplicationFactory();
        await using var host = factory.WithWebHostBuilder(web =>
            web.ConfigureTestServices(services => services.AddSingleton<IAdminMail>(mailbox)));
        var (root, _) = await BootstrapAsync(host);
        await SetAsync(root, "settings", Open with { ReviewRequired = true, EmailNotifications = true });
        var client = new TestApiClient(host.CreateClient());
        var user = new { email = "mail@example.test", password = Password, displayName = "Mail" };
        Assert.Equal(HttpStatusCode.Accepted, (await client.PostJsonAsync("/api/auth/register", user)).StatusCode);
        var id = UserId(await DashboardAsync(root), user.email);
        await SetAsync(root, "review", new { ids = new[] { id }, approve = true });
        Assert.Equal(user.email, Assert.Single(mailbox.Messages).Address);
        await client.LoginAsync(user.email, Password);
        await SetAsync(root, "user", new { id, action = "reset" });
        Assert.Equal(2, mailbox.Messages.Count);
        Assert.Equal(user.email, mailbox.Messages[1].Address);
        var code = Regex.Match(mailbox.Messages[1].Body, "[A-Fa-f0-9]{32}").Value;
        Assert.Equal(32, code.Length);
        Assert.DoesNotContain(code, (await DashboardAsync(root)).GetRawText());
        var reset = new { user.email, code, password = Password + "new" };
        var anonymous = new TestApiClient(host.CreateClient());
        Assert.Equal(HttpStatusCode.NoContent, (await anonymous.PostJsonAsync("/api/auth/reset", reset)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await anonymous.PostJsonAsync("/api/auth/reset", reset)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/auth/me")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.PostJsonAsync("/api/auth/login", user)).StatusCode);
        Assert.Equal(id, (await client.LoginAsync(user.email, reset.password)).User.Id);
    }

    [Fact]
    public async Task InvitationPolicy_PublicConfigMatchesRegistration_WithoutBlockingExistingMembers()
    {
        await using var factory = new TestWebApplicationFactory();
        var (root, account) = await BootstrapAsync(factory);
        var client = factory.CreateApiClient();
        var settings = Open with { RegistrationMode = RegistrationMode.InviteOnly, ReviewRequired = true, InviteExempt = true };
        var inviteCode = account.Workspaces.Single().InviteCode;
        var applicant = new { email = "invited@example.test", password = Password, displayName = "Invited", inviteCode };
        await SetAsync(root, "settings", settings with { AllowInvitedRegistration = false });
        var config = await TestApiClient.ReadJsonAsync<AuthConfigResponse>(await client.GetAsync("/api/auth/config"));
        Assert.Equal(RegistrationMode.Disabled, config.RegistrationMode);
        await ErrorAsync(await client.PostJsonAsync("/api/auth/register", applicant), HttpStatusCode.Forbidden, "REGISTRATION_DISABLED");
        await SetAsync(root, "settings", settings);
        config = await TestApiClient.ReadJsonAsync<AuthConfigResponse>(await client.GetAsync("/api/auth/config"));
        Assert.False(config.ReviewRequired);
        var result = await TestApiClient.ReadJsonAsync<AuthResponse>(await client.PostJsonAsync("/api/auth/register", applicant));
        Assert.Equal(WorkspaceRole.Member, Assert.Single(result.Workspaces).Role);
        await SetAsync(root, "settings", settings with { AllowInvitedRegistration = false });
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/workspaces")).StatusCode);
    }

    [Fact]
    public async Task StorageQuotas_CountUploadedBytes_AndNeverPreventReadingExistingFiles()
    {
        await using var factory = new TestWebApplicationFactory();
        var (root, _) = await BootstrapAsync(factory);
        var client = factory.CreateApiClient();
        var account = await client.RegisterAsync("files@example.test", Password, "Uploader");
        var team = Assert.Single(account.Workspaces);
        var task = await TestApiClient.ReadJsonAsync<TaskDto>(await client.PostJsonAsync(
            $"/api/workspaces/{team.Id}/tasks", new { title = "Quota" }));
        var route = $"/api/workspaces/{team.Id}/tasks/{task.Id}/attachments";
        async Task<HttpResponseMessage> UploadAsync(int size)
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, route);
            request.Headers.Add(CsrfHeaderMiddleware.HeaderName, CsrfHeaderMiddleware.ExpectedValue);
            request.Content = new MultipartFormDataContent { { new ByteArrayContent(new byte[size]), "file", "test.bin" } };
            return await client.Http.SendAsync(request);
        }

        await SetAsync(root, "settings", Open with { UserMb = 1 });
        var file = await TestApiClient.ReadJsonAsync<TaskAttachmentDto>(await UploadAsync(1_000_000));
        var listed = await TestApiClient.ReadJsonAsync<AttachmentListResponse>(await client.GetAsync(route));
        Assert.True(listed.Upload.Full);
        Assert.True(listed.Upload.NearLimit);
        await SetAsync(root, "settings", Open with { UserMb = 2, WarningPercent = 50, FileMb = 2 });
        listed = await TestApiClient.ReadJsonAsync<AttachmentListResponse>(await client.GetAsync(route));
        Assert.True(listed.Upload.NearLimit);
        Assert.False(listed.Upload.Full);
        Assert.Equal(2, listed.Upload.FileMb);
        await SetAsync(root, "settings", Open with { UserMb = 1 });
        await ErrorAsync(await UploadAsync(1), HttpStatusCode.Conflict, "STORAGE_LIMIT");
        await SetAsync(root, "user", new { id = account.User.Id, action = "quota", userMb = -1 });
        await SetAsync(root, "team", new { id = team.Id, action = "quota", teamMb = 0 });
        await ErrorAsync(await UploadAsync(1), HttpStatusCode.Conflict, "STORAGE_LIMIT");
        await SetAsync(root, "team", new { id = team.Id, action = "quota", teamMb = -1 });
        await SetAsync(root, "settings", Open with { TotalMb = 1 });
        await ErrorAsync(await UploadAsync(1), HttpStatusCode.Conflict, "STORAGE_LIMIT");
        await SetAsync(root, "settings", Open with { UploadsEnabled = false });
        await ErrorAsync(await UploadAsync(1), HttpStatusCode.Forbidden, "UPLOAD_DISABLED");
        Assert.Equal(1_000_000L, (await DashboardAsync(root)).GetProperty("diagnostics").GetProperty("attachmentBytes").GetInt64());
        using var downloaded = await client.GetAsync($"{route}/{file.Id}/download");
        Assert.Equal(HttpStatusCode.OK, downloaded.StatusCode);
        Assert.Equal(1_000_000, (await downloaded.Content.ReadAsByteArrayAsync()).Length);
    }
}
