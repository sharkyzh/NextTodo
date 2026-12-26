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
                DROP TABLE BoardTaskPositions;
                DROP TABLE BoardColumns;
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
        var board = await CreateBoard(upgraded, path, "Upgraded");
        (await upgraded.PostJsonAsync(board + "/columns", new { name = "Ready", color = "primary", index = 0 })).EnsureSuccessStatusCode();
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

    private static async Task<string> CreateBoard(TestApiClient client, string root, string name, bool shared = false, bool manual = false)
    {
        var path = root + "/library/views";
        var view = new
        {
            scope = new { kind = "view", view = "all" }, presentation = "board", includeCompleted = true,
            groupBy = "custom", manual, filters = new { assigneeId = "", priority = "", status = "", tagId = "" }
        };
        var item = await TestApiClient.ReadJsonAsync<LibraryItem>(await client.PostJsonAsync(path, new { name, shared, view }));
        return $"{path}/{item.Id}";
    }

    [Fact]
    public async Task Boards_IsolatePositionsAndPermissions_AndKeepTasksWhenRemovingColumnsAndBoards()
    {
        await using var factory = new TestWebApplicationFactory();
        var owner = factory.CreateApiClient();
        var member = factory.CreateApiClient();
        var ws = (await owner.RegisterAsync("owner@board.test", Guid.NewGuid().ToString(), "Owner")).Workspaces[0];
        var other = (await member.RegisterAsync("member@board.test", Guid.NewGuid().ToString(), "Member")).Workspaces[0];
        var root = $"/api/workspaces/{ws.Id}";
        var team = await CreateBoard(owner, root, "Team", shared: true);
        var mine = await CreateBoard(owner, root, "Mine", manual: true);
        Assert.Equal(HttpStatusCode.Forbidden, (await member.GetAsync(team + "/board")).StatusCode);
        (await member.PostJsonAsync("/api/workspaces/join", new { ws.InviteCode })).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.NotFound, (await member.GetAsync(mine + "/board")).StatusCode);
        var column = new { name = "Review", color = "success", index = 0 };
        Assert.Equal(HttpStatusCode.NotFound, (await member.PostJsonAsync(team + "/columns", column)).StatusCode);
        var layout = await TestApiClient.ReadJsonAsync<BoardLayout>(await owner.PostJsonAsync(team + "/columns", column));
        var columnId = Assert.Single(layout.Columns).Id;
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PostJsonAsync(team + "/columns", column)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PostJsonAsync(team + "/columns", new { name = "Spam", color = "url()", index = 0 })).StatusCode);
        async Task<TaskDto> Create(string title) => await TestApiClient.ReadJsonAsync<TaskDto>(
            await owner.PostJsonAsync(root + "/tasks", new { title, recurrenceRule = "weekly" }));
        var a = await Create("A");
        var b = await Create("B");
        var foreign = await TestApiClient.ReadJsonAsync<TaskDto>(await member.PostJsonAsync(
            $"/api/workspaces/{other.Id}/tasks", new { title = "Other" }));
        object Move(Guid taskId, params Guid[] orderedTaskIds) => new { taskId, columnId, orderedTaskIds };
        Assert.Equal(HttpStatusCode.BadRequest, (await member.PostJsonAsync(team + "/cards", Move(foreign.Id, foreign.Id))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PostJsonAsync(mine + "/cards", Move(a.Id, a.Id))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PostJsonAsync(team + "/cards", Move(a.Id, a.Id, a.Id))).StatusCode);
        (await member.PostJsonAsync(team + "/cards", Move(a.Id, a.Id))).EnsureSuccessStatusCode();
        (await owner.PostJsonAsync(team + "/cards", Move(b.Id, a.Id, b.Id))).EnsureSuccessStatusCode();
        (await member.PostJsonAsync(team + "/cards", Move(b.Id, b.Id, a.Id))).EnsureSuccessStatusCode();
        var read = await TestApiClient.ReadJsonAsync<BoardLayout>(await owner.GetAsync(team + "/board"));
        Assert.Equal(new[] { b.Id, a.Id }, read.Cards.Select(c => c.TaskId));
        var c = await Create("C");
        (await owner.PostJsonAsync(team + "/cards", Move(c.Id, b.Id, a.Id, c.Id))).EnsureSuccessStatusCode();
        var filtered = await TestApiClient.ReadJsonAsync<BoardLayout>(await member.PostJsonAsync(team + "/cards", Move(c.Id, c.Id, b.Id)));
        Assert.Equal(new[] { c.Id, a.Id, b.Id }, filtered.Cards.Select(card => card.TaskId));
        var renamed = await TestApiClient.ReadJsonAsync<BoardLayout>(await owner.PostJsonAsync(team + "/columns",
            new { id = columnId, name = "Testing", color = "warning", index = 0 }));
        Assert.Equal(new BoardColumnDto(columnId, "Testing", "warning"), Assert.Single(renamed.Columns));
        Assert.All(renamed.Cards, card => Assert.Equal(columnId, card.ColumnId));
        Assert.Empty((await TestApiClient.ReadJsonAsync<BoardLayout>(await owner.GetAsync(mine + "/board"))).Cards);
        (await owner.PostJsonAsync(mine + "/cards", new { taskId = a.Id, orderedTaskIds = new[] { a.Id } })).EnsureSuccessStatusCode();
        (await owner.PostJsonAsync(mine + "/cards", new { taskId = a.Id, remove = true })).EnsureSuccessStatusCode();
        var removed = await TestApiClient.ReadJsonAsync<BoardLayout>(await owner.PostJsonAsync(team + "/columns", new { id = columnId, remove = true }));
        Assert.Empty(removed.Columns);
        Assert.Equal(3, removed.Cards.Length);
        Assert.All(removed.Cards, c => Assert.Null(c.ColumnId));
        (await owner.DeleteAsync(team)).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.NotFound, (await member.GetAsync(team + "/board")).StatusCode);
        var task = await TestApiClient.ReadJsonAsync<TaskDto>(await owner.GetAsync($"{root}/tasks/{a.Id}"));
        Assert.Equal(a.Status, task.Status);
        Assert.Equal(a.Position, task.Position);
        Assert.Null(task.RecurrenceSpawnedTaskId);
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
