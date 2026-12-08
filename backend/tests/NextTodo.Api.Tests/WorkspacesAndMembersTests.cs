using System.Net;
using NextTodo.Application.Contracts;
using NextTodo.Domain;

namespace NextTodo.Api.Tests;

public sealed class WorkspacesAndMembersTests
{
    [Fact]
    public async Task WorkspaceLifecycle_InviteCodeHiddenForMemberAndRolePermissionsEnforced()
    {
        await using var factory = new TestWebApplicationFactory();
        var admin = factory.CreateApiClient();
        var member = factory.CreateApiClient();
        var outsider = factory.CreateApiClient();

        var adminAuth = await admin.RegisterAsync("admin@team.dev", "Password123!", "Admin User");
        var memberAuth = await member.RegisterAsync("member@team.dev", "Password123!", "Member User");
        await outsider.RegisterAsync("outsider@team.dev", "Password123!", "Outsider User");

        var createWsRes = await admin.PostJsonAsync("/api/workspaces", new { name = "Core Team" });
        Assert.Equal(HttpStatusCode.Created, createWsRes.StatusCode);
        var ws = await TestApiClient.ReadJsonAsync<WorkspaceSummaryDto>(createWsRes);
        Assert.Equal("Core Team", ws.Name);
        Assert.Equal(WorkspaceRole.Admin, ws.Role);
        Assert.NotNull(ws.InviteCode);

        // Join as member
        var joinRes = await member.PostJsonAsync("/api/workspaces/join", new { inviteCode = ws.InviteCode!.ToLowerInvariant() });
        Assert.Equal(HttpStatusCode.OK, joinRes.StatusCode);
        var joinedWs = await TestApiClient.ReadJsonAsync<WorkspaceSummaryDto>(joinRes);
        Assert.Equal(ws.Id, joinedWs.Id);
        Assert.Equal(WorkspaceRole.Member, joinedWs.Role);
        Assert.Equal(2, joinedWs.MemberCount);
        Assert.Null(joinedWs.InviteCode);

        // Verify GET /api/workspaces hides inviteCode for member but shows it for admin
        var memberWorkspaces = await TestApiClient.ReadJsonAsync<ListResponse<WorkspaceSummaryDto>>(
            await member.GetAsync("/api/workspaces"));
        var memberViewOfCore = Assert.Single(memberWorkspaces.Items, w => w.Id == ws.Id);
        Assert.Null(memberViewOfCore.InviteCode);

        var adminWorkspaces = await TestApiClient.ReadJsonAsync<ListResponse<WorkspaceSummaryDto>>(
            await admin.GetAsync("/api/workspaces"));
        var adminViewOfCore = Assert.Single(adminWorkspaces.Items, w => w.Id == ws.Id);
        Assert.Equal(ws.InviteCode, adminViewOfCore.InviteCode);

        // Member cannot rename workspace or regenerate invite code or promote self
        Assert.Equal(HttpStatusCode.Forbidden, (await member.PatchJsonAsync($"/api/workspaces/{ws.Id}", new { name = "Hacked" })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await member.PostEmptyAsync($"/api/workspaces/{ws.Id}/invite-code/regenerate")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await member.PatchJsonAsync($"/api/workspaces/{ws.Id}/members/{memberAuth.User.Id}", new { role = "admin" })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await member.DeleteAsync($"/api/workspaces/{ws.Id}/members/{adminAuth.User.Id}")).StatusCode);

        var removeSelfRes = await member.DeleteAsync($"/api/workspaces/{ws.Id}/members/{memberAuth.User.Id}");
        Assert.Equal(HttpStatusCode.Forbidden, removeSelfRes.StatusCode);
        Assert.Equal("ADMIN_REQUIRED", (await TestApiClient.ReadErrorAsync(removeSelfRes)).Error.Code);

        // Outsider cannot access workspace resources
        Assert.Equal(HttpStatusCode.Forbidden, (await outsider.GetAsync($"/api/workspaces/{ws.Id}/tasks")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await outsider.GetAsync($"/api/workspaces/{ws.Id}/members")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await outsider.GetAsync($"/api/workspaces/{ws.Id}/summary")).StatusCode);

        // Admin renames workspace and rotates invite code
        var renameRes = await admin.PatchJsonAsync($"/api/workspaces/{ws.Id}", new { name = "Core Platform" });
        Assert.Equal(HttpStatusCode.OK, renameRes.StatusCode);
        Assert.Equal("Core Platform", (await TestApiClient.ReadJsonAsync<WorkspaceSummaryDto>(renameRes)).Name);

        var oldInvite = ws.InviteCode;
        var regenRes = await admin.PostEmptyAsync($"/api/workspaces/{ws.Id}/invite-code/regenerate");
        Assert.Equal(HttpStatusCode.OK, regenRes.StatusCode);
        var newInvite = (await TestApiClient.ReadJsonAsync<RegenerateInviteCodeResponse>(regenRes)).InviteCode;
        Assert.NotEqual(oldInvite, newInvite);

        // Old invite fails, new invite works
        Assert.Equal(HttpStatusCode.NotFound, (await outsider.PostJsonAsync("/api/workspaces/join", new { inviteCode = oldInvite })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await outsider.PostJsonAsync("/api/workspaces/join", new { inviteCode = newInvite })).StatusCode);
    }

    [Fact]
    public async Task LastAdminGuard_PreventsDemotingOrRemovingLastAdmin_AndRemovalUnassignsTasks()
    {
        await using var factory = new TestWebApplicationFactory();
        var admin = factory.CreateApiClient();
        var member = factory.CreateApiClient();

        var adminAuth = await admin.RegisterAsync("lead@team.dev", "Password123!", "Lead Admin");
        var memberAuth = await member.RegisterAsync("dev@team.dev", "Password123!", "Team Member");
        var ws = adminAuth.Workspaces[0];

        await member.PostJsonAsync("/api/workspaces/join", new { inviteCode = ws.InviteCode });

        // Last admin cannot demote self or remove self
        var demoteLastRes = await admin.PatchJsonAsync($"/api/workspaces/{ws.Id}/members/{adminAuth.User.Id}", new { role = "member" });
        Assert.Equal(HttpStatusCode.Conflict, demoteLastRes.StatusCode);
        Assert.Equal("LAST_ADMIN_CONFLICT", (await TestApiClient.ReadErrorAsync(demoteLastRes)).Error.Code);

        var removeLastRes = await admin.DeleteAsync($"/api/workspaces/{ws.Id}/members/{adminAuth.User.Id}");
        Assert.Equal(HttpStatusCode.Conflict, removeLastRes.StatusCode);
        Assert.Equal("LAST_ADMIN_CONFLICT", (await TestApiClient.ReadErrorAsync(removeLastRes)).Error.Code);

        // Assign a task to member in this workspace
        var taskRes = await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new
        {
            title = "Assigned to member",
            assigneeId = memberAuth.User.Id
        });
        var task = await TestApiClient.ReadJsonAsync<TaskDto>(taskRes);
        Assert.Equal(memberAuth.User.Id, task.AssigneeId);

        // Promote member to admin, then demote back to member
        var promoteRes = await admin.PatchJsonAsync($"/api/workspaces/{ws.Id}/members/{memberAuth.User.Id}", new { role = "admin" });
        Assert.Equal(HttpStatusCode.OK, promoteRes.StatusCode);
        Assert.Equal(WorkspaceRole.Admin, (await TestApiClient.ReadJsonAsync<WorkspaceMemberDto>(promoteRes)).Role);

        var demoteMemberRes = await admin.PatchJsonAsync($"/api/workspaces/{ws.Id}/members/{memberAuth.User.Id}", new { role = "member" });
        Assert.Equal(HttpStatusCode.OK, demoteMemberRes.StatusCode);
        Assert.Equal(WorkspaceRole.Member, (await TestApiClient.ReadJsonAsync<WorkspaceMemberDto>(demoteMemberRes)).Role);

        // Remove member -> atomically unassigns their tasks in this workspace
        var removeMemberRes = await admin.DeleteAsync($"/api/workspaces/{ws.Id}/members/{memberAuth.User.Id}");
        Assert.Equal(HttpStatusCode.NoContent, removeMemberRes.StatusCode);

        var updatedTask = await TestApiClient.ReadJsonAsync<TaskDto>(
            await admin.GetAsync($"/api/workspaces/{ws.Id}/tasks/{task.Id}"));
        Assert.Null(updatedTask.AssigneeId);
        Assert.Null(updatedTask.Assignee);

        // Removed member loses access to this workspace and keeps their account and personal workspace
        Assert.Equal(HttpStatusCode.Forbidden, (await member.GetAsync($"/api/workspaces/{ws.Id}/tasks")).StatusCode);
        var me = await TestApiClient.ReadJsonAsync<AuthResponse>(await member.GetAsync("/api/auth/me"));
        Assert.Equal(memberAuth.User.Id, me.User.Id);
        Assert.Equal(memberAuth.Workspaces[0].Id, Assert.Single(me.Workspaces).Id);
    }

    [Fact]
    public async Task ConcurrentWorkspaceJoin_IsIdempotent_AndConcurrentAdminDemotionPreservesAtLeastOneAdmin()
    {
        await using var factory = new TestWebApplicationFactory();
        var admin1 = factory.CreateApiClient();
        var admin2 = factory.CreateApiClient();

        var admin1Auth = await admin1.RegisterAsync("conadmin1@team.dev", "Password123!", "Admin One");
        var admin2Auth = await admin2.RegisterAsync("conadmin2@team.dev", "Password123!", "Admin Two");
        var ws = admin1Auth.Workspaces[0];

        // Concurrent joins by admin2 on the same invite code all succeed idempotently with 200 OK
        var joinResponses = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ =>
            admin2.PostJsonAsync("/api/workspaces/join", new { inviteCode = ws.InviteCode })));

        foreach (var res in joinResponses)
        {
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var dto = await TestApiClient.ReadJsonAsync<WorkspaceSummaryDto>(res);
            Assert.Equal(ws.Id, dto.Id);
            Assert.Equal(WorkspaceRole.Member, dto.Role);
            Assert.Equal(2, dto.MemberCount);
        }

        // Promote admin2 to Admin, then concurrently attempt mutual demotion
        Assert.Equal(HttpStatusCode.OK, (await admin1.PatchJsonAsync(
            $"/api/workspaces/{ws.Id}/members/{admin2Auth.User.Id}",
            new { role = "admin" })).StatusCode);

        var demoteResults = await Task.WhenAll(
            admin1.PatchJsonAsync($"/api/workspaces/{ws.Id}/members/{admin2Auth.User.Id}", new { role = "member" }),
            admin2.PatchJsonAsync($"/api/workspaces/{ws.Id}/members/{admin1Auth.User.Id}", new { role = "member" }));

        Assert.Equal(1, demoteResults.Count(r => r.StatusCode == HttpStatusCode.OK));
        Assert.Equal(1, demoteResults.Count(r =>
            r.StatusCode is HttpStatusCode.Conflict or HttpStatusCode.Forbidden));

        // Verify at least one Admin strictly remains in workspace
        var members = await TestApiClient.ReadJsonAsync<ListResponse<WorkspaceMemberDto>>(
            await admin1.GetAsync($"/api/workspaces/{ws.Id}/members"));
        Assert.Equal(1, members.Items.Count(m => m.Role == WorkspaceRole.Admin));
    }
}
