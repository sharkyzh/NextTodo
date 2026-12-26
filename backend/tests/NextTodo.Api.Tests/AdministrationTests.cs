using System.Net;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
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

    [Fact]
    public async Task BuiltInAdmin_KeepsReservedLoginName()
    {
        await using var factory = new TestWebApplicationFactory();
        var (root, account) = await BootstrapAsync(factory);
        using var response = await root.PatchJsonAsync("/api/auth/me/profile", new { username = "renamed" });
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(account.User.Id, (await root.LoginAsync("admin", Password)).User.Id);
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
        var operatorAccountClient = factory.CreateApiClient();
        var settings = Open with { ReviewRequired = true, Banner = "Welcome", Popup = "Read me", LoginNotice = "Review required" };
        await SetAsync(root, "settings", settings);
        var config = await TestApiClient.ReadJsonAsync<AuthConfigResponse>(await client.GetAsync("/api/auth/config"));
        Assert.True(config.ReviewRequired);
        Assert.Equal(settings.LoginNotice, config.Announcement);

        var application = new { email = "new@example.test", username = "new-user", password = Password, displayName = "New", reason = "Join" };
        var pending = await client.PostJsonAsync("/api/auth/register", application);
        Assert.Equal(HttpStatusCode.Accepted, pending.StatusCode);
        Assert.False(pending.Headers.Contains("Set-Cookie"));
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/auth/me")).StatusCode);
        await ErrorAsync(await client.PostJsonAsync("/api/auth/login", application), HttpStatusCode.Forbidden, "ACCOUNT_PENDING");
        await ErrorAsync(await client.PostJsonAsync("/api/auth/login", new { email = application.username, application.password }),
            HttpStatusCode.Forbidden, "ACCOUNT_PENDING");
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
            new { application.email, application.username, application.displayName, password = Password + "wrong" })).StatusCode);
        Assert.Equal(HttpStatusCode.Accepted, (await client.PostJsonAsync("/api/auth/register", application)).StatusCode);
        await SetAsync(root, "review", new { ids = new[] { id }, approve = true });
        var normal = await client.LoginAsync(application.username, Password);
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

    [Theory]
    [InlineData(RegistrationMode.Open)]
    [InlineData(RegistrationMode.InviteOnly)]
    public async Task InviteApproval_RechecksExpirationAndRotation_AndBatchCannotOveruseOneTimeCode(RegistrationMode mode)
    {
        var clock = new FakeTimeProvider(new DateTimeOffset(2026, 3, 1, 8, 0, 0, TimeSpan.Zero));
        await using var factory = new TestWebApplicationFactory(customTimeProvider: clock);
        var (root, account) = await BootstrapAsync(factory);
        var team = account.Workspaces.Single();
        var settings = Open with { RegistrationMode = mode, ReviewRequired = true };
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
                new { email, username = email.Split('@')[0], password = Password, displayName = email, inviteCode });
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
        var logQuery = new AdminLogQuery(1, 25);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.PostJsonAsync("/api/admin/logs/search", logQuery)).StatusCode);
        var user = (await client.RegisterAsync("operator@example.test", Password, "Operator")).User;
        var other = factory.CreateApiClient();
        var target = (await other.RegisterAsync("target@example.test", Password, "Target")).User;
        var logout = new { id = target.Id, action = "logout" };
        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync("/api/admin")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PostJsonAsync("/api/admin/logs/search", logQuery)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PostJsonAsync("/api/admin/user", logout)).StatusCode);
        await SetAsync(root, "user", new { id = user.Id, action = "role", role = "auditor" });
        Assert.Equal("auditor", (await client.LoginAsync(user.Email, Password)).AdminRole);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/admin")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.PostJsonAsync("/api/admin/logs/search", logQuery)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PostJsonAsync("/api/admin/user", logout)).StatusCode);

        await SetAsync(root, "user", new { id = user.Id, action = "role", role = "operator" });
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/admin")).StatusCode);
        Assert.Equal("operator", (await client.LoginAsync(user.Email, Password)).AdminRole);
        await SetAsync(root, "user", new { id = user.Id, action = "logout" });
        await client.LoginAsync(user.Email, Password);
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
    public async Task DeleteUser_RequiresConfirmationOfTheExactStarterTeamAndDeletesBoth()
    {
        await using var factory = new TestWebApplicationFactory();
        var (root, account) = await BootstrapAsync(factory);
        var client = factory.CreateApiClient();
        var registered = await client.RegisterAsync("starter@example.test", Password, "Starter");
        var id = registered.User.Id;
        var team = Assert.Single(registered.Workspaces);
        var other = Assert.Single(account.Workspaces);
        await ErrorAsync(await root.PostJsonAsync("/api/admin/user", new { id, action = "delete" }),
            HttpStatusCode.Conflict, "USER_OWNS_TEAM");
        await ErrorAsync(await root.PostJsonAsync("/api/admin/user", new { id, action = "delete", deleteTeamId = other.Id }),
            HttpStatusCode.Conflict, "USER_OWNS_TEAM");

        await SetAsync(root, "user", new { id, action = "delete", deleteTeamId = team.Id });

        var dashboard = await DashboardAsync(root);
        Assert.DoesNotContain(dashboard.GetProperty("users").EnumerateArray(), u => u.GetProperty("id").GetGuid() == id);
        Assert.Equal(other.Id, Assert.Single(dashboard.GetProperty("teams").EnumerateArray()).GetProperty("id").GetGuid());
        Assert.Contains(dashboard.GetProperty("logs").EnumerateArray(), e => e.GetProperty("action").GetString() == "team.delete"
            && e.GetProperty("target").GetString() == team.Id.ToString());
    }

    [Fact]
    public async Task DeleteUser_AllowsTheOnlyManuallyCreatedEmptyTeam()
    {
        await using var factory = new TestWebApplicationFactory();
        var (root, _) = await BootstrapAsync(factory);
        await SetAsync(root, "settings", Open with { CreateLimit = 0 });
        var client = factory.CreateApiClient();
        var id = (await client.RegisterAsync("manual@example.test", Password, "Owner")).User.Id;
        await SetAsync(root, "user", new { id, action = "quota", createLimit = 1 });
        var team = await TestApiClient.ReadJsonAsync<WorkspaceSummaryDto>(
            await client.PostJsonAsync("/api/workspaces", new { name = "Manual" }));
        await SetAsync(root, "user", new { id, action = "delete", deleteTeamId = team.Id });
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/auth/me")).StatusCode);
    }

    [Theory]
    [InlineData("member")]
    [InlineData("project")]
    [InlineData("tag")]
    [InlineData("trash")]
    [InlineData("secondTeam")]
    public async Task DeleteUser_RechecksTeamBeforeRemovingAnything(string change)
    {
        await using var factory = new TestWebApplicationFactory();
        var (root, _) = await BootstrapAsync(factory);
        var owner = factory.CreateApiClient();
        var registered = await owner.RegisterAsync("solo@example.test", Password, "Owner");
        var id = registered.User.Id;
        var team = Assert.Single(registered.Workspaces);
        var path = $"/api/workspaces/{team.Id}";
        async Task<bool> IsEmptySoloTeamAsync() => (await DashboardAsync(root)).GetProperty("teams").EnumerateArray()
            .Single(t => t.GetProperty("id").GetGuid() == team.Id).GetProperty("isEmptySoloTeam").GetBoolean();
        Assert.True(await IsEmptySoloTeamAsync());
        switch (change)
        {
            case "member":
                (await root.PostJsonAsync("/api/workspaces/join", new { team.InviteCode })).EnsureSuccessStatusCode();
                break;
            case "project":
            case "tag":
                (await owner.PostJsonAsync($"{path}/{change}s", new { name = "Keep", color = "#abc" })).EnsureSuccessStatusCode();
                break;
            case "trash":
                var task = await TestApiClient.ReadJsonAsync<TaskDto>(await owner.PostJsonAsync($"{path}/tasks", new { title = "Keep" }));
                (await owner.DeleteAsync($"{path}/tasks/{task.Id}")).EnsureSuccessStatusCode();
                break;
            case "secondTeam":
                (await owner.PostJsonAsync("/api/workspaces", new { name = "Second" })).EnsureSuccessStatusCode();
                break;
        }
        await ErrorAsync(await root.PostJsonAsync("/api/admin/user", new { id, action = "delete", deleteTeamId = team.Id }),
            HttpStatusCode.Conflict, change == "secondTeam" ? "USER_OWNS_TEAM" : "TEAM_NOT_EMPTY_OR_CHANGED");
        Assert.Equal(change == "secondTeam", await IsEmptySoloTeamAsync());
        Assert.Equal(HttpStatusCode.OK, (await owner.GetAsync($"{path}/members")).StatusCode);
    }

    [Fact]
    public async Task DeleteUser_RemovesAccountAndMembershipButKeepsTeamTasksAndDiscussion()
    {
        await using var factory = new TestWebApplicationFactory();
        var (root, account) = await BootstrapAsync(factory);
        var team = Assert.Single(account.Workspaces);
        await SetAsync(root, "settings", Open with { CreateLimit = 0 });
        var member = factory.CreateApiClient();
        var user = (await member.RegisterAsync("delete@example.test", Password, "Member")).User;
        (await member.PostJsonAsync("/api/workspaces/join", new { team.InviteCode })).EnsureSuccessStatusCode();
        var tasks = $"/api/workspaces/{team.Id}/tasks";
        var task = await TestApiClient.ReadJsonAsync<TaskDto>(await root.PostJsonAsync(tasks,
            new { title = "Keep", assigneeId = user.Id }));
        var thread = $"{tasks}/{task.Id}/discussion";
        (await member.PostJsonAsync(thread, new { text = "Keep comment" })).EnsureSuccessStatusCode();
        await SetAsync(root, "user", new { id = user.Id, action = "role", role = "operator" });
        await member.LoginAsync(user.Email, Password);

        await SetAsync(root, "user", new { id = user.Id, action = "delete" });

        Assert.Equal(HttpStatusCode.Unauthorized, (await member.GetAsync("/api/auth/me")).StatusCode);
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();
        Assert.False(await db.Users.AnyAsync(u => u.Id == user.Id));
        Assert.False(await db.WorkspaceMembers.AnyAsync(m => m.UserId == user.Id));
        Assert.False(await db.Notifications.AnyAsync(n => n.UserId == user.Id));
        Assert.Null((await db.Tasks.SingleAsync(t => t.Id == task.Id)).AssigneeId);
        var entries = (await TestApiClient.ReadJsonAsync<DiscussionDto>(await root.GetAsync(thread))).Entries;
        Assert.Contains(entries, e => e.After == "Keep comment" && e.Author == "");
        var log = await db.AdminEvents.SingleAsync(e => e.Action == "user.delete");
        Assert.Equal(account.User.Id, log.ActorId);
        Assert.Equal(user.Id.ToString(), log.Target);
        Assert.NotEqual(user.Id, (await member.RegisterAsync(user.Email, Password, "New user")).User.Id);
    }

    [Fact]
    public async Task DeleteUser_RequiresRootAndProtectsSelfAndOtherRoots()
    {
        await using var factory = new TestWebApplicationFactory();
        var (root, account) = await BootstrapAsync(factory);
        await SetAsync(root, "settings", Open with { CreateLimit = 0 });
        var client = factory.CreateApiClient();
        var actor = (await client.RegisterAsync("staff@example.test", Password, "Staff")).User;
        var target = (await factory.CreateApiClient().RegisterAsync("target@example.test", Password, "Target")).User;
        var delete = new { id = target.Id, action = "delete" };
        const string route = "/api/admin/user";
        await ErrorAsync(await root.PostJsonAsync(route, new { id = account.User.Id, action = "delete" }),
            HttpStatusCode.Forbidden, "ADMIN_REQUIRED");
        await ErrorAsync(await client.PostJsonAsync(route, delete), HttpStatusCode.Forbidden, "ADMIN_REQUIRED");
        foreach (var role in new[] { "auditor", "operator" })
        {
            await SetAsync(root, "user", new { id = actor.Id, action = "role", role });
            await client.LoginAsync(actor.Email, Password);
            await ErrorAsync(await client.PostJsonAsync(route, delete), HttpStatusCode.Forbidden, "ADMIN_REQUIRED");
        }
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();
        await db.Users.Where(u => u.Id == target.Id).ExecuteUpdateAsync(s => s.SetProperty(u => u.AdminRole, "root"));
        await ErrorAsync(await root.PostJsonAsync(route, delete), HttpStatusCode.Forbidden, "ADMIN_REQUIRED");
        Assert.False(await db.AdminEvents.AnyAsync(e => e.Action == "user.delete"));
    }

    [Theory]
    [InlineData("owner", "USER_OWNS_TEAM")]
    [InlineData("lastAdmin", "LAST_ADMIN_CONFLICT")]
    [InlineData("project", "USER_HAS_CONTENT")]
    [InlineData("task", "USER_HAS_CONTENT")]
    [InlineData("trash", "USER_HAS_CONTENT")]
    public async Task DeleteUser_RejectsDependenciesEvenOutsideCurrentMembership(string dependency, string code)
    {
        await using var factory = new TestWebApplicationFactory();
        var (root, account) = await BootstrapAsync(factory);
        var team = Assert.Single(account.Workspaces);
        if (dependency != "owner") await SetAsync(root, "settings", Open with { CreateLimit = 0 });
        var member = factory.CreateApiClient();
        var id = (await member.RegisterAsync("author@example.test", Password, "Author")).User.Id;
        (await member.PostJsonAsync("/api/workspaces/join", new { team.InviteCode })).EnsureSuccessStatusCode();
        var path = $"/api/workspaces/{team.Id}";
        if (dependency is "project" or "lastAdmin")
            (await root.PatchJsonAsync($"{path}/members/{id}", new { role = "admin" })).EnsureSuccessStatusCode();
        if (dependency == "lastAdmin")
            (await root.PatchJsonAsync($"{path}/members/{account.User.Id}", new { role = "member" })).EnsureSuccessStatusCode();
        if (dependency == "project")
            (await member.PostJsonAsync($"{path}/projects", new { name = "Keep", color = "#abc" })).EnsureSuccessStatusCode();
        if (dependency is "task" or "trash")
        {
            var task = await TestApiClient.ReadJsonAsync<TaskDto>(await member.PostJsonAsync($"{path}/tasks", new { title = "Keep" }));
            if (dependency == "trash") (await root.DeleteAsync($"{path}/tasks/{task.Id}")).EnsureSuccessStatusCode();
        }
        if (code == "USER_HAS_CONTENT") (await root.DeleteAsync($"{path}/members/{id}")).EnsureSuccessStatusCode();

        await ErrorAsync(await root.PostJsonAsync("/api/admin/user", new { id, action = "delete" }),
            HttpStatusCode.Conflict, code);
        var dashboard = await DashboardAsync(root);
        var user = dashboard.GetProperty("users").EnumerateArray().Single(u => u.GetProperty("id").GetGuid() == id);
        Assert.Equal(code == "USER_HAS_CONTENT", user.GetProperty("hasCreatedContent").GetBoolean());
        Assert.DoesNotContain(dashboard.GetProperty("logs").EnumerateArray(), e => e.GetProperty("action").GetString() == "user.delete");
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
        var applicant = new { email = "later@example.test", username = "later", password = Password, displayName = "Later" };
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

    [Fact]
    public async Task Logs_PageAndFilterAllHistory_WithoutShiftingWhenEventsArrive()
    {
        const string route = "/api/admin/logs/search";
        await using var factory = new TestWebApplicationFactory();
        var (root, account) = await BootstrapAsync(factory);
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();
        var oldActor = Guid.NewGuid();
        var team = Assert.Single(account.Workspaces);
        (await db.Workspaces.SingleAsync(w => w.Id == team.Id)).Name = "Historic Team";
        db.AdminEvents.Add(new AdminEvent
        {
            ActorId = oldActor, At = DateTime.UtcNow, Action = "team.disable",
            Target = team.Id.ToString(), Detail = "Disabled false → true"
        });
        await db.SaveChangesAsync();
        db.AdminEvents.AddRange(Enumerable.Range(1, 500).Select(i => new AdminEvent
        {
            ActorId = account.User.Id, At = DateTime.UtcNow, Action = "settings", Target = $"event-{i}"
        }));
        await db.SaveChangesAsync();

        async Task<AdminLogPage> Search(AdminLogQuery query) =>
            await TestApiClient.ReadJsonAsync<AdminLogPage>(await root.PostJsonAsync(route, query));
        var query = new AdminLogQuery(1, 25);
        var first = await Search(query);
        Assert.Equal(501, first.Total);
        Assert.Equal(25, first.Items.Count);
        Assert.Equal("event-500", first.Items[0].Target);
        Assert.Contains(oldActor, first.ActorIds!);
        db.AdminEvents.Add(new AdminEvent { ActorId = account.User.Id, At = DateTime.UtcNow, Action = "team.disable" });
        await db.SaveChangesAsync();
        query = query with { Snapshot = first.Snapshot };
        Assert.Equal(oldActor, Assert.Single((await Search(query with { Page = 21 })).Items).ActorId);
        Assert.Equal(500, (await Search(query with { PageSize = 500 })).Items.Count);
        Assert.Equal(oldActor, Assert.Single((await Search(query with { Page = 2, PageSize = 500 })).Items).ActorId);
        Assert.Equal(502, (await Search(query with { Snapshot = null })).Total);
        var filtered = await Search(query with { Category = "team", ActorId = oldActor, Query = "HISTORIC" });
        Assert.Equal(501, filtered.Total);
        Assert.Equal(1, filtered.Matched);
        Assert.Equal(oldActor, Assert.Single(filtered.Items).ActorId);
        Assert.Equal(0, (await Search(query with { Category = "settings", ActorId = oldActor })).Matched);
        Assert.Equal(500, (await Search(query with { Query = "admin" })).Matched);
        Assert.Equal(1, (await Search(query with { Query = "false" })).Matched);
        Assert.Equal(1, (await Search(query with { Query = "禁用团队", ActionCodes = ["team.disable"] })).Matched);
        Assert.Equal(1, (await Search(query with { Query = "已禁用", DetailTerms = ["Disabled"] })).Matched);
        foreach (var invalid in new[] { query with { Page = 0 }, query with { PageSize = 501 },
                     query with { Snapshot = "-1" }, query with { Category = "unknown" }, query with { Page = int.MaxValue } })
            await ErrorAsync(await root.PostJsonAsync(route, invalid), HttpStatusCode.BadRequest, "INVALID_REQUEST");
    }

    [Fact]
    public async Task Dashboard_AggregatesThirtyUtcDaysInSql_AndReportsUntruncatedTotals()
    {
        var clock = new FakeTimeProvider(new DateTimeOffset(2024, 3, 1, 12, 34, 56, TimeSpan.Zero));
        var now = clock.GetUtcNow().UtcDateTime;
        var today = now.Date;
        var commands = new List<string>();
        await using var factory = new TestWebApplicationFactory(customTimeProvider: clock);
        await using var host = factory.WithWebHostBuilder(web => web.ConfigureTestServices(services =>
            services.ConfigureDbContext<NextTodoDbContext>(options =>
                options.LogTo(commands.Add, [RelationalEventId.CommandExecuted]))));
        var (root, account) = await BootstrapAsync(host);
        var team = Assert.Single(account.Workspaces);
        using var scope = host.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();
        // Keep the WAL and shared-memory files open while comparing their sizes.
        await db.Database.OpenConnectionAsync();
        (await db.Users.SingleAsync(u => u.Id == account.User.Id)).AvatarColor = "#14B8A6";
        foreach (var at in new[] { today.AddDays(-30), today.AddDays(-29), today.AddDays(-1),
                     today.AddTicks(-1), today, today.AddDays(1) })
            db.Tasks.Add(new TodoTask
            {
                WorkspaceId = team.Id, CreatedByUserId = account.User.Id, Title = "Trend", CreatedAt = at, UpdatedAt = at
            });
        db.AdminEvents.AddRange(Enumerable.Range(1, 501).Select(i => new AdminEvent
        {
            ActorId = account.User.Id, At = now.AddMinutes(-i), Action = "settings", Target = "NextTodo"
        }));
        await db.SaveChangesAsync();
        commands.Clear();

        var snapshot = await DashboardAsync(root);
        Assert.Equal("#14B8A6", Assert.Single(snapshot.GetProperty("users").EnumerateArray()).GetProperty("avatarColor").GetString());
        Assert.Equal(500, snapshot.GetProperty("logs").GetArrayLength());
        var diagnostics = snapshot.GetProperty("diagnostics");
        Assert.Equal(501, diagnostics.GetProperty("totalLogsCount").GetInt32());
        Assert.Equal(now, diagnostics.GetProperty("generatedAt").GetDateTime());
        Assert.Equal(DateTimeKind.Utc, diagnostics.GetProperty("generatedAt").GetDateTime().Kind);
        Assert.Equal(0L, diagnostics.GetProperty("uptimeSeconds").GetInt64());
        Assert.Equal(new FileInfo(factory.DatabasePath).Length, diagnostics.GetProperty("databaseBytes").GetInt64());
        var walBytes = new FileInfo(factory.DatabasePath + "-wal").Length + new FileInfo(factory.DatabasePath + "-shm").Length;
        Assert.Equal(walBytes, diagnostics.GetProperty("databaseWalBytes").GetInt64());

        var trend = snapshot.GetProperty("trend").EnumerateArray().ToArray();
        Assert.Equal(30, trend.Length);
        Assert.Equal("2024-02-01", trend[0].GetProperty("date").GetString());
        Assert.Equal("2024-03-01", trend[^1].GetProperty("date").GetString());
        Assert.Equal(new[] { 1 }.Concat(Enumerable.Repeat(0, 27)).Concat([2, 1]),
            trend.Select(point => point.GetProperty("tasks").GetInt32()));
        Assert.Contains(commands, sql => sql.Contains("FROM \"Tasks\"") && sql.Contains("\"CreatedAt\"")
            && sql.Contains("GROUP BY") && sql.Contains("COUNT("));
    }

    [Fact]
    public async Task Dashboard_InMemorySqliteReportsZeroDatabaseAndWalBytes()
    {
        await using var connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        await using var factory = new TestWebApplicationFactory();
        await using var host = factory.WithWebHostBuilder(web => web.ConfigureTestServices(services =>
            services.ConfigureDbContext<NextTodoDbContext>(options => options.UseSqlite(connection))));
        var (root, _) = await BootstrapAsync(host);

        var diagnostics = (await DashboardAsync(root)).GetProperty("diagnostics");
        Assert.Equal(0L, diagnostics.GetProperty("databaseBytes").GetInt64());
        Assert.Equal(0L, diagnostics.GetProperty("databaseWalBytes").GetInt64());
    }

    [Fact]
    public async Task Dashboard_ReturnsLatestFiftyInviteUsesPerTeamById_WithoutLeakingCodes()
    {
        await using var factory = new TestWebApplicationFactory();
        var (root, account) = await BootstrapAsync(factory);
        var first = Assert.Single(account.Workspaces);
        var second = await TestApiClient.ReadJsonAsync<WorkspaceSummaryDto>(
            await root.PostJsonAsync("/api/workspaces", new { name = "Second" }));
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();
        var start = new DateTime(2024, 3, 1, 0, 0, 0, DateTimeKind.Utc);
        // Deliberately order timestamps opposite to the insertion ids.
        db.InviteUses.AddRange(Enumerable.Range(1, 52).Select(id => new InviteUse
        {
            Id = id, WorkspaceId = first.Id, UserId = account.User.Id, At = start.AddMinutes(-id)
        }));
        db.InviteUses.Add(new InviteUse { Id = 53, WorkspaceId = second.Id, UserId = account.User.Id, At = start });
        await db.SaveChangesAsync();

        var snapshot = await DashboardAsync(root);
        Assert.DoesNotContain(first.InviteCode!, snapshot.GetRawText());
        Assert.DoesNotContain(second.InviteCode!, snapshot.GetRawText());
        var teams = snapshot.GetProperty("teams").EnumerateArray().ToDictionary(t => t.GetProperty("id").GetGuid());
        var history = teams[first.Id].GetProperty("inviteHistory").EnumerateArray();
        Assert.Equal(Enumerable.Range(0, 50).Select(i => start.AddMinutes(i - 52)),
            history.Select(entry => entry.GetProperty("at").GetDateTime()));
        var other = Assert.Single(teams[second.Id].GetProperty("inviteHistory").EnumerateArray());
        Assert.Equal(account.User.Id, other.GetProperty("userId").GetGuid());
        Assert.Equal(start, other.GetProperty("at").GetDateTime());
    }

    [Fact]
    public async Task Settings_AuditUsesReadableRegistrationModeNames()
    {
        await using var factory = new TestWebApplicationFactory();
        var (root, _) = await BootstrapAsync(factory);
        await SetAsync(root, "settings", Open with { RegistrationMode = RegistrationMode.InviteOnly });
        await SetAsync(root, "settings", Open with { RegistrationMode = RegistrationMode.Disabled });

        var logs = (await DashboardAsync(root)).GetProperty("logs").EnumerateArray()
            .Where(e => e.GetProperty("action").GetString() == "settings").ToArray();
        Assert.Contains("RegistrationMode open → invite_only", logs[1].GetProperty("detail").GetString());
        Assert.Contains("RegistrationMode invite_only → disabled", logs[0].GetProperty("detail").GetString());
    }

    [Fact]
    public async Task Settings_AuditQuotesNoticeTextWithoutChangingRegistrationModeFormat()
    {
        await using var factory = new TestWebApplicationFactory();
        var (root, _) = await BootstrapAsync(factory);
        await SetAsync(root, "settings", Open with { LoginNotice = "true", Popup = "null" });
        await SetAsync(root, "settings", Open with
        {
            RegistrationMode = RegistrationMode.InviteOnly,
            LoginNotice = "登录 \"提示\"\r\n下一行",
            Banner = "公告 · 维护 → true",
            Popup = "路径\\文件\nnull"
        });

        var detail = (await DashboardAsync(root)).GetProperty("logs")[0].GetProperty("detail").GetString();
        Assert.Contains("RegistrationMode open → invite_only", detail);
        Assert.Contains("LoginNotice \"true\" → \"登录 \\\"提示\\\"\\r\\n下一行\"", detail);
        Assert.Contains("Banner \"\" → \"公告 · 维护 → true\"", detail);
        Assert.Contains("Popup \"null\" → \"路径\\\\文件\\nnull\"", detail);
    }

    private sealed class Mailbox(bool sent = true, Action? onSend = null) : IAdminMail
    {
        public bool Configured => true;
        public Task<SmtpConfiguration?> ReadConfigurationAsync(NextTodoDbContext db, CancellationToken ct)
            => Task.FromResult<SmtpConfiguration?>(new());
        public List<(string Address, string Subject, string Body)> Messages { get; } = [];

        public Task<bool> SendAsync(string address, string subject, string message, CancellationToken ct)
        {
            onSend?.Invoke();
            Messages.Add((address, subject, message));
            return Task.FromResult(sent);
        }
    }

    [Theory]
    [InlineData("en", "NextTodo SMTP test", "This is a test email from NextTodo Administration. Your SMTP settings are working.")]
    [InlineData("zh-CN", "NextTodo 邮件服务测试", "这是一封来自 NextTodo 系统管理的测试邮件，说明当前 SMTP 配置工作正常。")]
    public async Task TestMail_RootSendsLocalizedMailOutsideWriteTransaction_AndAuditsRecipient(
        string locale, string subject, string body)
    {
        await using var factory = new TestWebApplicationFactory();
        await using var probe = new SqliteConnection($"Data Source={factory.DatabasePath}") { DefaultTimeout = 1 };
        var mailbox = new Mailbox(onSend: () =>
        {
            // Another connection must be able to acquire the write lock during SMTP delivery.
            using var write = probe.BeginTransaction(deferred: false);
        });
        await using var host = factory.WithWebHostBuilder(web =>
            web.ConfigureTestServices(services => services.AddSingleton<IAdminMail>(mailbox)));
        var (root, account) = await BootstrapAsync(host);
        using var preferences = await root.PatchJsonAsync("/api/auth/me/preferences", new { locale });
        preferences.EnsureSuccessStatusCode();
        await probe.OpenAsync();

        const string recipient = "Ops+test@example.test";
        await SetAsync(root, "test-mail", new { to = $"  {recipient}  " });
        Assert.Equal((recipient, subject, body), Assert.Single(mailbox.Messages));
        var log = Assert.Single((await DashboardAsync(root)).GetProperty("logs").EnumerateArray());
        Assert.Equal(account.User.Id, log.GetProperty("actorId").GetGuid());
        Assert.Equal("mail.test", log.GetProperty("action").GetString());
        Assert.Equal(recipient, log.GetProperty("target").GetString());
        Assert.Equal("", log.GetProperty("detail").GetString());
    }

    [Fact]
    public async Task TestMail_DeliveryFailureCommitsAuditBeforeReturningConflict()
    {
        var mailbox = new Mailbox(sent: false);
        await using var factory = new TestWebApplicationFactory();
        await using var host = factory.WithWebHostBuilder(web =>
            web.ConfigureTestServices(services => services.AddSingleton<IAdminMail>(mailbox)));
        var (root, account) = await BootstrapAsync(host);
        const string recipient = "ops@example.test";
        await ErrorAsync(await root.PostJsonAsync("/api/admin/test-mail", new { to = recipient }),
            HttpStatusCode.Conflict, "MAIL_UNAVAILABLE");
        Assert.Equal(recipient, Assert.Single(mailbox.Messages).Address);
        var log = Assert.Single((await DashboardAsync(root)).GetProperty("logs").EnumerateArray());
        Assert.Equal(account.User.Id, log.GetProperty("actorId").GetGuid());
        Assert.Equal("mail.failed", log.GetProperty("action").GetString());
        Assert.Equal(recipient, log.GetProperty("target").GetString());
        Assert.Equal("test", log.GetProperty("detail").GetString());
    }

    [Fact]
    public async Task TestMail_ValidatesOneAddressBeforeCheckingSmtpConfiguration()
    {
        await using var factory = new TestWebApplicationFactory();
        var (root, _) = await BootstrapAsync(factory);
        const string route = "/api/admin/test-mail";
        await ErrorAsync(await root.PostJsonAsync(route, new { }), HttpStatusCode.BadRequest, "INVALID_REQUEST");
        foreach (var to in new[] { null, "", "   ", "admin", "a@b.com,c@d.com", "a@b.com;c@d.com",
                     "a@b.com\r\nBcc:x@y.com", "a@b.com\n", "a\tb@c.com", "Name <a@b.com>", new string('a', 249) + "@b.com" })
            await ErrorAsync(await root.PostJsonAsync(route, new { to }), HttpStatusCode.BadRequest, "INVALID_REQUEST");

        await ErrorAsync(await root.PostJsonAsync(route, new { to = "ops@example.test" }),
            HttpStatusCode.Conflict, "MAIL_UNAVAILABLE");
        Assert.Empty((await DashboardAsync(root)).GetProperty("logs").EnumerateArray());
    }

    [Fact]
    public async Task Updates_RequireRootAndCsrfAndQueueOnlyTheCheckedRevision()
    {
        const string route = "/api/admin/updates";
        await using var factory = new TestWebApplicationFactory();
        var directory = Path.Combine(factory.AttachmentRootPath, "test-updater");
        await using var host = factory.WithWebHostBuilder(web =>
            web.UseSetting("Updates:Directory", directory));
        var (root, account) = await BootstrapAsync(host);
        var client = new TestApiClient(host.CreateClient());
        var check = new { action = "check", channel = "master" };
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync(route)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await root.PostJsonAsync(route, check, includeCsrf: false)).StatusCode);
        var user = (await client.RegisterAsync("updates@example.test", Password, "Member")).User;
        foreach (var role in new[] { "operator", "auditor" })
        {
            await SetAsync(root, "user", new { id = user.Id, action = "role", role });
            await client.LoginAsync(user.Email, Password);
            Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync(route)).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await client.PostJsonAsync(route, check)).StatusCode);
        }
        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await root.PostJsonAsync(route, check)).StatusCode);
        var inbox = Directory.CreateDirectory(Path.Combine(directory, "inbox")).FullName;
        var latest = new string('b', 40);
        var current = new string('a', 40);
        var release = new { sha256 = new string('c', 64), size = 12000, publishedAt = 1700000000, notes = "Release notes" };
        await File.WriteAllTextAsync(Path.Combine(directory, "state.json"), JsonSerializer.Serialize(new
        {
            phase = "available", source = "github", release, channel = "master", current, latest, latestVersion = "1.2.3", automatic = false, history = Array.Empty<object>()
        }));
        using var worker = File.Open(Path.Combine(directory, "worker.lock"), FileMode.CreateNew, FileAccess.ReadWrite, FileShare.None);
        var status = await TestApiClient.ReadJsonAsync<JsonElement>(await root.GetAsync(route));
        Assert.True(status.GetProperty("online").GetBoolean());
        var diagnostics = (await DashboardAsync(root)).GetProperty("diagnostics");
        Assert.Equal(diagnostics.GetProperty("version").GetString(), status.GetProperty("currentVersion").GetString());
        Assert.Equal("1.2.3", status.GetProperty("state").GetProperty("latestVersion").GetString());
        Assert.Equal(release.notes, status.GetProperty("state").GetProperty("release").GetProperty("notes").GetString());
        Assert.Equal("master", status.GetProperty("state").GetProperty("channel").GetString());
        Assert.Equal(latest, status.GetProperty("state").GetProperty("latest").GetString());
        Assert.Equal(HttpStatusCode.BadRequest, (await root.PostJsonAsync(route, new { action = "shell", channel = "master" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await root.PostJsonAsync(route, new { action = "check", channel = "master", path = "other" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await root.PostJsonAsync(route, new { action = "channel", channel = "DEV" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await root.PostJsonAsync(route, new { action = "channel", channel = "feature" })).StatusCode);
        var install = new { action = "install", channel = "master", commit = latest, release.sha256 };
        Assert.Equal(HttpStatusCode.BadRequest, (await root.PostJsonAsync(route, install with { sha256 = "invalid" })).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await root.PostJsonAsync(route, install with { sha256 = new string('f', 64) })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await root.PostJsonAsync(route, install with { commit = "../" })).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await root.PostJsonAsync(route, install with { commit = current })).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await root.PostJsonAsync(route, install with { channel = "Dev" })).StatusCode);
        Assert.Empty(Directory.GetFiles(inbox));
        Assert.Equal(HttpStatusCode.Accepted, (await root.PostJsonAsync(route, install)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await root.PostJsonAsync(route, check)).StatusCode);
        var request = JsonSerializer.Deserialize<JsonElement>(await File.ReadAllTextAsync(Path.Combine(inbox, "request.json")));
        Assert.Equal(latest, request.GetProperty("commit").GetString());
        Assert.Equal(release.sha256, request.GetProperty("sha256").GetString());
        Assert.Equal("master", request.GetProperty("channel").GetString());
        Assert.Equal(account.User.Id, request.GetProperty("actor").GetGuid());
        File.Delete(Path.Combine(inbox, "request.json"));
        Assert.Equal(HttpStatusCode.Accepted, (await root.PostJsonAsync(route, new { action = "channel", channel = "Dev" })).StatusCode);
        var change = JsonSerializer.Deserialize<JsonElement>(await File.ReadAllTextAsync(Path.Combine(inbox, "request.json")));
        Assert.Equal("Dev", change.GetProperty("channel").GetString());
        File.Delete(Path.Combine(inbox, "request.json"));
        var installedVersion = status.GetProperty("currentVersion").GetString();
        var sameCommit = new { phase = "current", source = "github", release, channel = "master", current = latest, latest, latestVersion = installedVersion, history = Array.Empty<object>() };
        var progress = new { downloadedBytes = 6000, step = (string?)null, recovery = (string?)null, accessDenied = false };
        var active = new { phase = "downloading", source = "github", release, channel = "master", current, latest, progress };
        await File.WriteAllTextAsync(Path.Combine(directory, "state.json"), JsonSerializer.Serialize(active));
        var downloading = await TestApiClient.ReadJsonAsync<JsonElement>(await root.GetAsync(route));
        Assert.Equal(6000, downloading.GetProperty("state").GetProperty("progress").GetProperty("downloadedBytes").GetInt64());
        Assert.Equal(HttpStatusCode.Conflict, (await root.PostJsonAsync(route, install)).StatusCode);
        var failure = active with
        {
            phase = "deployFailed",
            progress = progress with { downloadedBytes = release.size, step = "stopping", recovery = "restored", accessDenied = true }
        };
        await File.WriteAllTextAsync(Path.Combine(directory, "state.json"), JsonSerializer.Serialize(failure));
        var failed = await TestApiClient.ReadJsonAsync<JsonElement>(await root.GetAsync(route));
        var detail = failed.GetProperty("state").GetProperty("progress");
        Assert.Equal("stopping", detail.GetProperty("step").GetString());
        Assert.True(detail.GetProperty("accessDenied").GetBoolean());
        Assert.Equal("restored", detail.GetProperty("recovery").GetString());
        var retryAt = DateTimeOffset.UtcNow.AddMinutes(5).ToUnixTimeSeconds();
        var quota = new { code = "rateLimit", limit = 60, retryAt, message = "Private response" };
        var entry = new { result = "checkFailed", at = retryAt - 300, checkError = quota };
        var limited = new { phase = "checkFailed", source = "github", channel = "master",
            history = new[] { entry, entry with { checkError = quota with { code = "Private code" } } } };
        var stateFile = Path.Combine(directory, "state.json");
        await File.WriteAllTextAsync(stateFile, JsonSerializer.Serialize(limited));
        var response = await TestApiClient.ReadJsonAsync<JsonElement>(await root.GetAsync(route));
        var history = response.GetProperty("state").GetProperty("history");
        var error = history[0].GetProperty("checkError");
        Assert.Equal("rateLimit", error.GetProperty("code").GetString());
        Assert.Equal(60, error.GetProperty("limit").GetInt32());
        Assert.Equal(retryAt, error.GetProperty("retryAt").GetInt64());
        Assert.Equal("unknown", history[1].GetProperty("checkError").GetProperty("code").GetString());
        Assert.DoesNotContain("Private", response.GetRawText());
        Assert.Equal(HttpStatusCode.Conflict, (await root.PostJsonAsync(route, check)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await root.PostJsonAsync(route, new { action = "channel", channel = "Dev" })).StatusCode);
        Assert.Equal(HttpStatusCode.Accepted, (await root.PostJsonAsync(route, new { action = "disable", channel = "master" })).StatusCode);
        File.Delete(Path.Combine(inbox, "request.json"));
        var expired = entry with { checkError = quota with { retryAt = retryAt - 301 } };
        await File.WriteAllTextAsync(stateFile, JsonSerializer.Serialize(limited with { history = new[] { expired } }));
        Assert.Equal(HttpStatusCode.Accepted, (await root.PostJsonAsync(route, check)).StatusCode);
        File.Delete(Path.Combine(inbox, "request.json"));
        await File.WriteAllTextAsync(Path.Combine(directory, "state.json"), JsonSerializer.Serialize(sameCommit));
        Assert.Equal(HttpStatusCode.Conflict, (await root.PostJsonAsync(route, install)).StatusCode);
        var otherBuild = sameCommit with { phase = "available", latestVersion = installedVersion == "1.0.0" ? "1.0.1" : "1.0.0" };
        await File.WriteAllTextAsync(Path.Combine(directory, "state.json"), JsonSerializer.Serialize(otherBuild));
        Assert.Equal(HttpStatusCode.Accepted, (await root.PostJsonAsync(route, install)).StatusCode);
    }

    [Fact]
    public async Task TestMail_RequiresAuthenticationCsrfAndRootBeforeValidationOrDelivery()
    {
        var mailbox = new Mailbox();
        await using var factory = new TestWebApplicationFactory();
        await using var host = factory.WithWebHostBuilder(web =>
            web.ConfigureTestServices(services => services.AddSingleton<IAdminMail>(mailbox)));
        var (root, _) = await BootstrapAsync(host);
        var client = new TestApiClient(host.CreateClient());
        const string route = "/api/admin/test-mail";
        var request = new { to = "ops@example.test" };
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.PostJsonAsync(route, request)).StatusCode);
        await ErrorAsync(await root.PostJsonAsync(route, request, includeCsrf: false),
            HttpStatusCode.Forbidden, "CSRF_HEADER_MISSING");

        var user = (await client.RegisterAsync("member@example.test", Password, "Member")).User;
        await ErrorAsync(await client.PostJsonAsync(route, request), HttpStatusCode.Forbidden, "ADMIN_REQUIRED");
        foreach (var role in new[] { "auditor", "operator" })
        {
            await SetAsync(root, "user", new { id = user.Id, action = "role", role });
            await client.LoginAsync(user.Email, Password);
            await ErrorAsync(await client.PostJsonAsync(route, request), HttpStatusCode.Forbidden, "ADMIN_REQUIRED");
            await ErrorAsync(await client.PostJsonAsync(route, new { to = "admin" }),
                HttpStatusCode.Forbidden, "ADMIN_REQUIRED");
        }
        Assert.Empty(mailbox.Messages);
        Assert.DoesNotContain((await DashboardAsync(root)).GetProperty("logs").EnumerateArray(),
            e => e.GetProperty("action").GetString() is "mail.test" or "mail.failed");
    }

    [Fact]
    public async Task PasswordReset_DeliveryFailureRevokesCodeAndAuditsFailureWithoutExposingCode()
    {
        var mailbox = new Mailbox(sent: false);
        await using var factory = new TestWebApplicationFactory();
        await using var host = factory.WithWebHostBuilder(web =>
            web.ConfigureTestServices(services => services.AddSingleton<IAdminMail>(mailbox)));
        var (root, account) = await BootstrapAsync(host);
        var client = new TestApiClient(host.CreateClient());
        var user = (await client.RegisterAsync("reset@example.test", Password, "Member")).User;

        await ErrorAsync(await root.PostJsonAsync("/api/admin/user", new { id = user.Id, action = "reset" }),
            HttpStatusCode.Conflict, "MAIL_UNAVAILABLE");
        var message = Assert.Single(mailbox.Messages);
        Assert.Equal(user.Email, message.Address);
        var code = Regex.Match(message.Body, "[A-Fa-f0-9]{32}").Value;
        Assert.Equal(32, code.Length);

        using var scope = host.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();
        var persisted = await db.Users.SingleAsync(u => u.Id == user.Id);
        Assert.Null(persisted.ResetHash);
        Assert.Null(persisted.ResetExpiresAt);
        var anonymous = new TestApiClient(host.CreateClient());
        var reset = new { email = user.Email, code, password = Password + "new" };
        await ErrorAsync(await anonymous.PostJsonAsync("/api/auth/reset", reset), HttpStatusCode.BadRequest, "INVALID_REQUEST");

        var dashboard = await DashboardAsync(root);
        Assert.DoesNotContain(code, dashboard.GetRawText());
        var logs = dashboard.GetProperty("logs").EnumerateArray();
        Assert.Contains(logs, e => e.GetProperty("action").GetString() == "user.reset"
            && e.GetProperty("target").GetString() == user.Id.ToString());
        var failure = Assert.Single(logs, e => e.GetProperty("action").GetString() == "mail.failed");
        Assert.Equal(account.User.Id, failure.GetProperty("actorId").GetGuid());
        Assert.Equal(user.Id.ToString(), failure.GetProperty("target").GetString());
        Assert.Equal("reset", failure.GetProperty("detail").GetString());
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
        var user = new { email = "mail@example.test", username = "mail", password = Password, displayName = "Mail" };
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
    public async Task AdminSetPassword_InvalidatesSessionsAndRequiresRoot()
    {
        await using var factory = new TestWebApplicationFactory();
        var (root, _) = await BootstrapAsync(factory);
        var client = factory.CreateApiClient();
        var operatorAccountClient = factory.CreateApiClient();
        var user = (await client.RegisterAsync("admin-set@example.test", Password, "Member")).User;
        var operatorAccount = (await client.RegisterAsync("operator@example.test", Password, "Operator")).User;
        await SetAsync(root, "user", new { id = operatorAccount.Id, action = "role", role = "operator" });
        await operatorAccountClient.LoginAsync(operatorAccount.Email, Password);

        await ErrorAsync(await root.PostJsonAsync("/api/admin/user",
            new { id = user.Id, action = "password", password = "short" }),
            HttpStatusCode.BadRequest, "VALIDATION_ERROR");
        await ErrorAsync(await operatorAccountClient.PostJsonAsync("/api/admin/user",
            new { id = user.Id, action = "password", password = Password + "2" }),
            HttpStatusCode.Forbidden, "ADMIN_REQUIRED");
        await SetAsync(root, "user", new { id = user.Id, action = "password", password = Password + "2" });
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/auth/me")).StatusCode);
        Assert.Equal(user.Id, (await client.LoginAsync(user.Email, Password + "2")).User.Id);
    }

    [Fact]
    public async Task OpenRegistration_InvitePreviewDoesNotConsumeOrExposeMembership_AndRegistrationRechecksPolicy()
    {
        await using var factory = new TestWebApplicationFactory();
        var (root, account) = await BootstrapAsync(factory);
        var team = Assert.Single(account.Workspaces);
        var guest = factory.CreateApiClient();
        var settings = Open with { ReviewRequired = true, InviteExempt = true };
        await SetAsync(root, "settings", settings with { AllowInvitedRegistration = false });
        var applicant = new { email = "entry@example.test", username = "entry", password = Password,
            displayName = "Guest", inviteCode = team.InviteCode };
        const string preview = "/api/workspaces/invite-preview";
        var body = new { team.InviteCode };
        var restricted = await TestApiClient.ReadJsonAsync<InvitePreviewResponse>(await guest.PostJsonAsync(preview, body));
        Assert.Equal(new InvitePreviewResponse(team.Name, false, false, null), restricted);
        await ErrorAsync(await guest.PostJsonAsync("/api/auth/register", applicant), HttpStatusCode.NotFound, "INVALID_INVITE_CODE");
        await SetAsync(root, "settings", settings);
        var available = await TestApiClient.ReadJsonAsync<InvitePreviewResponse>(await guest.PostJsonAsync(preview, body));
        Assert.Equal(new InvitePreviewResponse(team.Name, true, false, null), available);
        Assert.Empty((await DashboardAsync(root)).GetProperty("teams")[0].GetProperty("inviteHistory").EnumerateArray());

        var auth = await TestApiClient.ReadJsonAsync<AuthResponse>(await guest.PostJsonAsync("/api/auth/register", applicant));
        var membership = Assert.Single(auth.Workspaces);
        Assert.Equal(team.Id, membership.Id);
        Assert.Equal(WorkspaceRole.Member, membership.Role);
        Assert.Equal(0, auth.CreatedCount);
        var member = await TestApiClient.ReadJsonAsync<InvitePreviewResponse>(await guest.PostJsonAsync(preview, body));
        Assert.Equal(team.Id, member.MemberWorkspaceId);
        await SetAsync(root, "settings", settings with { MemberLimit = 2 });
        var other = factory.CreateApiClient();
        await ErrorAsync(await other.PostJsonAsync(preview, body), HttpStatusCode.Conflict, "MEMBER_LIMIT");
        await root.PostEmptyAsync($"/api/workspaces/{team.Id}/invite-code/regenerate");
        await ErrorAsync(await other.PostJsonAsync(preview, body), HttpStatusCode.NotFound, "INVALID_INVITE_CODE");
    }

    [Fact]
    public async Task InvitePreview_LimitsAnonymousRequests()
    {
        await using var factory = new TestWebApplicationFactory();
        var guest = factory.CreateApiClient();
        for (var i = 0; i <= 30; i++)
        {
            using var response = await guest.PostJsonAsync("/api/workspaces/invite-preview", new { inviteCode = "INVALID" });
            Assert.Equal(i < 30 ? HttpStatusCode.NotFound : HttpStatusCode.TooManyRequests, response.StatusCode);
        }
    }

    [Fact]
    public async Task InvitationPolicy_PublicConfigMatchesRegistration_WithoutBlockingExistingMembers()
    {
        await using var factory = new TestWebApplicationFactory();
        var (root, account) = await BootstrapAsync(factory);
        var client = factory.CreateApiClient();
        var settings = Open with { RegistrationMode = RegistrationMode.InviteOnly, ReviewRequired = true, InviteExempt = true };
        var inviteCode = account.Workspaces.Single().InviteCode;
        var applicant = new { email = "invited@example.test", username = "invited", password = Password, displayName = "Invited", inviteCode };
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
