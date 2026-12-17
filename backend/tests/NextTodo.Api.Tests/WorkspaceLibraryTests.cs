using System.Net;
using Microsoft.Data.Sqlite;
using NextTodo.Application.Contracts;
using NextTodo.Infrastructure.Persistence;

namespace NextTodo.Api.Tests;

public sealed class WorkspaceLibraryTests
{
    [Fact]
    public async Task UpgradeFromVersionThree_PreservesExistingTasksAndEnablesNewFeatures()
    {
        await using var factory = new TestWebApplicationFactory();
        const string email = "upgrade@library.test";
        var password = Guid.NewGuid().ToString();
        TaskDto existing;
        await using (var first = factory.WithWebHostBuilder(_ => { }))
        {
            var client = new TestApiClient(first.CreateClient());
            var wid = (await client.RegisterAsync(email, password, "Owner")).Workspaces[0].Id;
            existing = await TestApiClient.ReadJsonAsync<TaskDto>(await client.PostJsonAsync(
                $"/api/workspaces/{wid}/tasks", new { title = "Before upgrade", recurrenceRule = "weekly" }));
        }

        // Roll only this factory's temporary fixture back to the v3 task schema.
        await using (var connection = new SqliteConnection($"Data Source={factory.DatabasePath}"))
        {
            await connection.OpenAsync();
            await using var command = connection.CreateCommand();
            command.CommandText = """
                DROP TABLE LibraryEntries;
                DROP TABLE TaskEntries;
                DROP TABLE CommentPreferences;
                DROP INDEX IX_Tasks_DeletedAt;
                ALTER TABLE Tasks DROP COLUMN DeletedAt;
                ALTER TABLE Tasks DROP COLUMN PlannedStartAt;
                ALTER TABLE Tasks DROP COLUMN PlannedEndAt;
                ALTER TABLE Tasks DROP COLUMN ReminderOffsets;
                ALTER TABLE Tasks DROP COLUMN NextRelativeReminderAt;
                ALTER TABLE Tasks DROP COLUMN EmailReminder;
                ALTER TABLE Tasks DROP COLUMN RecurrenceWeekdays;
                ALTER TABLE Tasks DROP COLUMN RecurrenceTimeZone;
                ALTER TABLE Tasks DROP COLUMN RepeatFromCompletion;
                ALTER TABLE Tasks DROP COLUMN RecurrenceRemaining;
                PRAGMA user_version = 3;
                """;
            await command.ExecuteNonQueryAsync();
        }
        var upgraded = factory.CreateApiClient();
        await upgraded.LoginAsync(email, password);
        var path = $"/api/workspaces/{existing.WorkspaceId}";
        var taskPath = $"{path}/tasks/{existing.Id}";
        var after = await TestApiClient.ReadJsonAsync<TaskDto>(await upgraded.GetAsync(taskPath));
        Assert.Equal(existing.Title, after.Title);
        Assert.Equal(existing.RecurrenceRule, after.RecurrenceRule);
        Assert.False(after.EmailReminder);
        (await upgraded.PostJsonAsync($"{path}/library/templates", new { name = "Saved", taskId = existing.Id })).EnsureSuccessStatusCode();
        (await upgraded.PostJsonAsync($"{taskPath}/discussion", new { text = "Upgraded" })).EnsureSuccessStatusCode();
        (await upgraded.DeleteAsync(taskPath)).EnsureSuccessStatusCode();
        (await upgraded.PostEmptyAsync(taskPath + "/restore")).EnsureSuccessStatusCode();
    }

    [Fact]
    public async Task Views_AreScopedToMembershipAndSharing_AndOnlyOwnersCanChangeThem()
    {
        await using var factory = new TestWebApplicationFactory();
        var owner = factory.CreateApiClient();
        var reader = factory.CreateApiClient();
        var workspace = (await owner.RegisterAsync("owner@views.test", Guid.NewGuid().ToString(), "Owner")).Workspaces[0];
        var other = (await reader.RegisterAsync("reader@views.test", Guid.NewGuid().ToString(), "Reader")).Workspaces[0];
        var path = $"/api/workspaces/{workspace.Id}/library/views";
        var view = new
        {
            scope = new { kind = "view", view = "all" }, presentation = "list", includeCompleted = false,
            filters = new { assigneeId = "me", priority = "high", status = "", tagId = "" }
        };
        var create = new { name = "My urgent work", view, shared = false };
        Assert.Equal(HttpStatusCode.Forbidden, (await reader.GetAsync(path)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PostJsonAsync(path, new { name = "Bad", view = new { } })).StatusCode);
        var item = await TestApiClient.ReadJsonAsync<LibraryItem>(await owner.PostJsonAsync(path, create));
        var url = $"{path}/{item.Id}";
        await reader.PostJsonAsync("/api/workspaces/join", new { workspace.InviteCode });
        async Task<LibraryItem[]> Read(TestApiClient client) =>
            (await TestApiClient.ReadJsonAsync<ListResponse<LibraryItem>>(await client.GetAsync(path))).Items.ToArray();
        Assert.Empty(await Read(reader));
        Assert.Equal(item.Id, Assert.Single(await Read(owner)).Id);
        (await owner.PostJsonAsync(url, new { name = "Shared", view, shared = true })).EnsureSuccessStatusCode();
        Assert.Equal("Shared", Assert.Single(await Read(reader)).Name);
        Assert.Equal(HttpStatusCode.NotFound, (await reader.PostJsonAsync(url, create)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await reader.DeleteAsync(url)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await reader.DeleteAsync($"/api/workspaces/{other.Id}/library/views/{item.Id}")).StatusCode);
        (await owner.DeleteAsync(url)).EnsureSuccessStatusCode();
        Assert.Empty(await Read(reader));
    }

    [Fact]
    public async Task Template_CapturesReusableFieldsAndCreatesStepsAtomically()
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        var workspace = (await client.RegisterAsync("user@steps.test", Guid.NewGuid().ToString(), "Owner")).Workspaces[0];
        var path = $"/api/workspaces/{workspace.Id}";
        var request = new { title = "Ship", description = "Notes", priority = "high", subtaskTitles = new[] { "Build", "Deploy" } };
        var task = await TestApiClient.ReadJsonAsync<TaskDto>(await client.PostJsonAsync($"{path}/tasks", request));
        Assert.Equal(["Build", "Deploy"], task.Subtasks.Select(s => s.Title));
        Assert.All(task.Subtasks, s => Assert.False(s.IsCompleted));
        var template = await TestApiClient.ReadJsonAsync<LibraryItem>(await client.PostJsonAsync($"{path}/library/templates",
            new { taskId = task.Id, name = "Release", shared = true, dueInDays = 2 }));
        Assert.Equal("Build", template.Data.GetProperty("subtaskTitles")[0].GetString());
        Assert.False(template.Data.TryGetProperty("assigneeId", out _));
        Assert.Equal(2, template.Data.GetProperty("dueInDays").GetInt32());
        var invalid = new { title = "Invalid", subtaskTitles = new[] { "First", "   " } };
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostJsonAsync($"{path}/tasks", invalid)).StatusCode);
        Assert.Single((await TestApiClient.ReadJsonAsync<ListResponse<TaskDto>>(await client.GetAsync($"{path}/tasks"))).Items);
    }
}
