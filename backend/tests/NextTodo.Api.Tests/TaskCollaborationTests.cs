using System.Net;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using NextTodo.Application.Contracts;
using NextTodo.Domain;
using NextTodo.Infrastructure.Persistence;

namespace NextTodo.Api.Tests;

public sealed class TaskCollaborationTests
{
    [Fact]
    public async Task Discussion_ChecksMembershipAndReplyScope_AndNotifiesEachRecipientOnce()
    {
        await using var factory = new TestWebApplicationFactory();
        var admin = factory.CreateApiClient();
        var member = factory.CreateApiClient();
        var workspace = (await admin.RegisterAsync("admin@comments.test", Guid.NewGuid().ToString(), "Creator")).Workspaces[0];
        var user = await member.RegisterAsync("member@comments.test", Guid.NewGuid().ToString(), "Reviewer");
        var route = $"/api/workspaces/{workspace.Id}/tasks";
        var task = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync(route, new { title = "Review" }));
        var other = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync(route, new { title = "Other" }));
        var thread = $"{route}/{task.Id}/discussion";
        var request = new { text = " Please review. ", mentions = new[] { user.User.Id, user.User.Id } };

        Assert.Equal(HttpStatusCode.Forbidden, (await member.GetAsync(thread)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await member.PostJsonAsync(thread, request)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostJsonAsync(thread, request)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostJsonAsync(thread, new { text = "  " })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostJsonAsync(thread, new { text = new string('x', 2001) })).StatusCode);
        await member.PostJsonAsync("/api/workspaces/join", new { workspace.InviteCode });
        var comment = await TestApiClient.ReadJsonAsync<TaskEntryDto>(await admin.PostJsonAsync(thread, request));
        Assert.Equal("@Reviewer Please review.", comment.After);
        var notices = await TestApiClient.ReadJsonAsync<NotificationListResponse>(
            await member.GetAsync($"/api/workspaces/{workspace.Id}/notifications?unreadOnly=true"));
        var notice = Assert.Single(notices.Items);
        Assert.Equal(NotificationType.TaskComment, notice.Type);
        Assert.Equal(task.Id, notice.TaskId);

        var reply = new { text = "Looks good.", replyTo = comment.Id };
        Assert.Equal(HttpStatusCode.BadRequest, (await member.PostJsonAsync($"{route}/{other.Id}/discussion", reply)).StatusCode);
        (await member.PostJsonAsync(thread, reply)).EnsureSuccessStatusCode();
        (await member.PatchJsonAsync($"{route}/{task.Id}", new { priority = "high", status = "in_progress" })).EnsureSuccessStatusCode();
        var entries = (await TestApiClient.ReadJsonAsync<DiscussionDto>(await admin.GetAsync(thread))).Entries;
        Assert.Equal("created", entries.First().Kind);
        Assert.Contains(entries, e => e.Author == "Reviewer" && e.ReplyTo == comment.Id && e.After == "Looks good.");
        Assert.Contains(entries, e => e.Author == "Reviewer" && e.Kind == "Priority" && e.After == "High");
        Assert.Contains(entries, e => e.Kind == "Status" && e.Before == "Todo" && e.After == "InProgress");
    }

    [Fact]
    public async Task CommentPreferences_ArePerMember_AndExpireOnLeavingWorkspace()
    {
        await using var factory = new TestWebApplicationFactory();
        var admin = factory.CreateApiClient();
        var member = factory.CreateApiClient();
        var workspace = (await admin.RegisterAsync("admin@follow.test", Guid.NewGuid().ToString(), "Author")).Workspaces[0];
        var user = await member.RegisterAsync("member@follow.test", Guid.NewGuid().ToString(), "Reader");
        var route = $"/api/workspaces/{workspace.Id}";
        var task = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync($"{route}/tasks", new { title = "Plan" }));
        var thread = $"{route}/tasks/{task.Id}/discussion";
        var preference = $"{thread}/notification";
        async Task<NotificationListResponse> ReadNotices() =>
            await TestApiClient.ReadJsonAsync<NotificationListResponse>(await member.GetAsync($"{route}/notifications"));
        async Task<string> ReadMode(TestApiClient client) =>
            (await TestApiClient.ReadJsonAsync<DiscussionDto>(await client.GetAsync(thread))).Notification;

        Assert.Equal(HttpStatusCode.Forbidden, (await member.PostJsonAsync(preference, new { mode = "watch" })).StatusCode);
        (await member.PostJsonAsync("/api/workspaces/join", new { workspace.InviteCode })).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.BadRequest, (await member.PostJsonAsync(preference, new { mode = "other" })).StatusCode);
        (await member.PostJsonAsync(preference, new { mode = "watch" })).EnsureSuccessStatusCode();
        Assert.Equal("watch", await ReadMode(member));
        Assert.Equal("auto", await ReadMode(admin));
        (await admin.PostJsonAsync(thread, new { text = "First" })).EnsureSuccessStatusCode();
        Assert.Single((await ReadNotices()).Items);
        (await member.PostJsonAsync(preference, new { mode = "mute" })).EnsureSuccessStatusCode();
        Assert.Equal("mute", await ReadMode(member));
        var mention = new { text = "Please review", mentions = new[] { user.User.Id } };
        (await admin.PostJsonAsync(thread, mention)).EnsureSuccessStatusCode();
        Assert.Single((await ReadNotices()).Items);
        (await member.PostJsonAsync(preference, new { mode = "auto" })).EnsureSuccessStatusCode();
        (await admin.PostJsonAsync(thread, mention)).EnsureSuccessStatusCode();
        Assert.Equal(2, (await ReadNotices()).Items.Count);
        (await member.PostJsonAsync(preference, new { mode = "watch" })).EnsureSuccessStatusCode();

        (await admin.DeleteAsync($"{route}/members/{user.User.Id}")).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Forbidden, (await member.GetAsync(thread)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await member.PostJsonAsync(preference, new { mode = "watch" })).StatusCode);
        (await admin.PostJsonAsync(thread, new { text = "Internal" })).EnsureSuccessStatusCode();
        (await member.PostJsonAsync("/api/workspaces/join", new { workspace.InviteCode })).EnsureSuccessStatusCode();
        Assert.Equal("auto", await ReadMode(member));
        Assert.Empty((await ReadNotices()).Items);
    }

    [Fact]
    public async Task Trash_ChecksCreatorAndWorkspace_AndRestoresDiscussionAndSubtasks()
    {
        await using var factory = new TestWebApplicationFactory();
        var admin = factory.CreateApiClient();
        var member = factory.CreateApiClient();
        var workspace = (await admin.RegisterAsync("admin@trash.test", Guid.NewGuid().ToString(), "Admin")).Workspaces[0];
        var auth = await member.RegisterAsync("member@trash.test", Guid.NewGuid().ToString(), "Member");
        var other = auth.Workspaces[0];
        await member.PostJsonAsync("/api/workspaces/join", new { workspace.InviteCode });
        var route = $"/api/workspaces/{workspace.Id}/tasks";
        var project = await TestApiClient.ReadJsonAsync<ProjectDto>(await admin.PostJsonAsync(
            $"/api/workspaces/{workspace.Id}/projects", new { name = "Launch", color = "#123456" }));
        var tag = await TestApiClient.ReadJsonAsync<TagDto>(await admin.PostJsonAsync(
            $"/api/workspaces/{workspace.Id}/tags", new { name = "release", color = "#10B981" }));
        var task = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync(route,
            new { title = "Restore", projectId = project.Id, assigneeId = auth.User.Id, tagIds = new[] { tag.Id } }));
        var item = $"{route}/{task.Id}";
        (await member.PostJsonAsync($"{item}/discussion", new { text = "Retain this comment." })).EnsureSuccessStatusCode();
        (await admin.PostJsonAsync($"{item}/subtasks", new { title = "Check" })).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.NoContent, (await admin.DeleteAsync(item)).StatusCode);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();
            Assert.False(await db.Subtasks.AnyAsync(s => s.TaskId == task.Id));
            Assert.False(await db.TaskTags.AnyAsync(tt => tt.TaskId == task.Id));
        }

        Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync(item)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync($"{item}/discussion")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.PostJsonAsync($"{item}/subtasks", new { title = "Hidden" })).StatusCode);
        Assert.Empty(await TestApiClient.ReadJsonAsync<TrashedTaskDto[]>(await member.GetAsync($"{route}/trash")));
        Assert.Equal(HttpStatusCode.NotFound, (await member.PostEmptyAsync($"{item}/restore")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await member.PostEmptyAsync($"/api/workspaces/{other.Id}/tasks/{task.Id}/restore")).StatusCode);
        var deleted = Assert.Single(await TestApiClient.ReadJsonAsync<TrashedTaskDto[]>(await admin.GetAsync($"{route}/trash")));
        Assert.Equal(task.Id, deleted.Id);
        Assert.Equal(deleted.DeletedAt.AddDays(30), deleted.ExpiresAt);
        (await admin.DeleteAsync($"/api/workspaces/{workspace.Id}/projects/{project.Id}")).EnsureSuccessStatusCode();
        (await admin.DeleteAsync($"/api/workspaces/{workspace.Id}/members/{auth.User.Id}")).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.NoContent, (await admin.PostEmptyAsync($"{item}/restore")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.PostEmptyAsync($"{item}/restore")).StatusCode);
        var restored = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.GetAsync(item));
        Assert.Null(restored.ProjectId);
        Assert.Null(restored.AssigneeId);
        Assert.Equal("Check", Assert.Single(restored.Subtasks).Title);
        Assert.Equal(tag.Id, Assert.Single(restored.Tags).Id);
        var log = (await TestApiClient.ReadJsonAsync<DiscussionDto>(await admin.GetAsync($"{item}/discussion"))).Entries;
        Assert.Contains(log, entry => entry.Kind == "comment" && entry.After == "Retain this comment.");
        Assert.Equal("restored", log.Last().Kind);
    }
}
