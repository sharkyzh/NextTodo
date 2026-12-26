using System.Data.Common;
using System.Net;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using NextTodo.Application.Contracts;
using NextTodo.Domain;
using NextTodo.Infrastructure.Persistence;

namespace NextTodo.Api.Tests;

public sealed class TasksAndViewsTests
{
    [Fact]
    public async Task Search_FiltersBeforeLoadingTasksAndLimitsOrderedMatches_SummaryUsesOneTaskQuery()
    {
        var counter = new TaskQueryCounter();
        var clock = new FakeTimeProvider(DateTimeOffset.UtcNow);
        await using var factory = new TestWebApplicationFactory(customTimeProvider: clock);
        await using var host = factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
            services.ConfigureDbContext<NextTodoDbContext>(options => options.AddInterceptors(counter))));
        var client = new TestApiClient(host.CreateClient());
        var auth = await client.RegisterAsync("search@team.test", Guid.NewGuid().ToString("N"), "Search");
        var workspace = $"/api/workspaces/{auth.Workspaces[0].Id}";
        var path = $"{workspace}/tasks";
        var empty = await TestApiClient.ReadJsonAsync<WorkspaceSummaryCountsDto>(await client.GetAsync($"{workspace}/summary"));
        Assert.Equal(new WorkspaceSummaryCountsDto(0, 0, 0, 0, 0, 0, 0), empty);

        async Task<TaskDto> CreateAsync(string title) => await TestApiClient.ReadJsonAsync<TaskDto>(
            await client.PostJsonAsync(path, new { title }));
        await CreateAsync("Unrelated");
        var first = await CreateAsync("发布文档");
        clock.Advance(TimeSpan.FromMinutes(1));
        var second = await CreateAsync("Release");
        (await client.PostJsonAsync($"{path}/{second.Id}/subtasks", new { title = "发布 CAFÉ" })).EnsureSuccessStatusCode();

        async Task AssertMatchesAsync(string term, string suffix, params Guid[] expected)
        {
            counter.TasksLoaded = 0;
            var result = await TestApiClient.ReadJsonAsync<ListResponse<TaskDto>>(
                await client.GetAsync($"{path}?q={Uri.EscapeDataString(term)}{suffix}"));
            Assert.Equal(expected, result.Items.Select(t => t.Id).ToArray());
            Assert.Equal(expected.Length, counter.TasksLoaded);
        }

        await AssertMatchesAsync("不存在", "");
        await AssertMatchesAsync("发布", "", second.Id, first.Id);
        await AssertMatchesAsync("发布", "&limit=1", second.Id);
        await AssertMatchesAsync("发布 café", "", second.Id);
        await AssertMatchesAsync("RELEASE", "&limit=100", second.Id);
        foreach (var invalid in new[] { 0, 101 })
        {
            Assert.Equal(HttpStatusCode.BadRequest, (await client.GetAsync($"{path}?limit={invalid}")).StatusCode);
        }

        counter.Reads = 0;
        var summary = await TestApiClient.ReadJsonAsync<WorkspaceSummaryCountsDto>(await client.GetAsync($"{workspace}/summary"));
        Assert.Equal(new WorkspaceSummaryCountsDto(3, 0, 0, 3, 0, 0, 0), summary);
        Assert.InRange(counter.Reads, 1, 3);
    }

    private sealed class TaskQueryCounter : DbCommandInterceptor, IMaterializationInterceptor
    {
        public int TasksLoaded { get; set; }
        public int Reads { get; set; }

        public object InitializedInstance(MaterializationInterceptionData data, object entity)
        {
            if (entity is TodoTask)
            {
                TasksLoaded++;
            }
            return entity;
        }

        public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command, CommandEventData data, InterceptionResult<DbDataReader> result,
            CancellationToken cancellationToken = default)
        {
            Reads++;
            return new(result);
        }

        public override InterceptionResult<DbDataReader> ReaderExecuting(
            DbCommand command, CommandEventData data, InterceptionResult<DbDataReader> result)
        {
            Reads++;
            return result;
        }
    }

    [Fact]
    public async Task ListTasks_FiltersDeadlineRangeWithInclusiveStartAndExclusiveEnd()
    {
        await using var factory = new TestWebApplicationFactory();
        var admin = factory.CreateApiClient();
        var outsider = factory.CreateApiClient();
        var auth = await admin.RegisterAsync("calendar@team.dev", "CalendarTest123!", "Calendar admin");
        await outsider.RegisterAsync("calendar-outsider@team.dev", "CalendarTest123!", "Other user");
        var path = $"/api/workspaces/{auth.Workspaces[0].Id}/tasks";
        var start = new DateTimeOffset(2026, 7, 1, 0, 0, 0, TimeSpan.FromHours(8));
        var end = start.AddDays(1);

        async Task<TaskDto> CreateTask(string title, DateTimeOffset? deadline, string status = "todo") =>
            await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync(path, new { title, dueAt = deadline, status }));

        await CreateTask("Before range", start.AddSeconds(-1));
        var atStart = await CreateTask("At range start", start);
        var done = await CreateTask("Completed in range", start.AddHours(15), "done");
        var archived = await CreateTask("Archived in range", start.AddHours(15), "done");
        (await admin.PostEmptyAsync($"{path}/{archived.Id}/archive")).EnsureSuccessStatusCode();
        var atEnd = await CreateTask("At range end", end);
        var undated = await CreateTask("Without deadline", null);

        var from = Uri.EscapeDataString(start.ToString("O"));
        var before = Uri.EscapeDataString(end.ToUniversalTime().ToString("O"));
        var rangePath = $"{path}?dueFrom={from}&dueBefore={before}&includeCompleted=true";
        var matched = await TestApiClient.ReadJsonAsync<ListResponse<TaskDto>>(await admin.GetAsync(rangePath));
        Assert.Equal(2, matched.Items.Count);
        Assert.Contains(matched.Items, task => task.Id == atStart.Id);
        Assert.Contains(matched.Items, task => task.Id == done.Id);
        var sinceStart = await TestApiClient.ReadJsonAsync<ListResponse<TaskDto>>(await admin.GetAsync($"{path}?dueFrom={from}"));
        Assert.Contains(sinceStart.Items, task => task.Id == atEnd.Id);
        Assert.DoesNotContain(sinceStart.Items, task => task.Id == undated.Id);

        var unfiltered = await TestApiClient.ReadJsonAsync<ListResponse<TaskDto>>(await admin.GetAsync(path));
        Assert.Contains(unfiltered.Items, task => task.Id == undated.Id);
        Assert.Equal(HttpStatusCode.Forbidden, (await outsider.GetAsync(rangePath)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.GetAsync($"{path}?dueFrom={before}&dueBefore={from}")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.GetAsync($"{path}?dueBefore=not-a-date")).StatusCode);
    }

    [Fact]
    public async Task CompletedTask_CanBeArchivedEarly_AfterUpgradingAnExistingDatabase()
    {
        const string email = "manual-archive@team.dev";
        const string password = "ArchiveTest123!";
        var clock = new FakeTimeProvider(DateTimeOffset.UtcNow);
        await using var factory = new TestWebApplicationFactory(customTimeProvider: clock);
        TaskDto completed;
        TaskDto open;
        await using (var firstHost = factory.WithWebHostBuilder(_ => { }))
        {
            var client = new TestApiClient(firstHost.CreateClient());
            var auth = await client.RegisterAsync(email, password, "Archive Admin");
            var path = $"/api/workspaces/{auth.Workspaces[0].Id}/tasks";
            completed = await TestApiClient.ReadJsonAsync<TaskDto>(await client.PostJsonAsync(path,
                new { title = "Manual archive checklist", status = "done" }));
            open = await TestApiClient.ReadJsonAsync<TaskDto>(await client.PostJsonAsync(path,
                new { title = "Still open" }));
        }

        await using (var connection = new SqliteConnection($"Data Source={factory.DatabasePath}"))
        {
            await connection.OpenAsync();
            await using var command = connection.CreateCommand();
            command.CommandText = """ALTER TABLE "Tasks" DROP COLUMN "ManuallyArchivedAt"; PRAGMA user_version = 0;""";
            await command.ExecuteNonQueryAsync();
        }

        var admin = factory.CreateApiClient();
        await admin.LoginAsync(email, password);
        var outsider = factory.CreateApiClient();
        await outsider.RegisterAsync("manual-archive-outsider@team.dev", password, "Other User");
        var workspacePath = $"/api/workspaces/{completed.WorkspaceId}";
        var taskPath = $"{workspacePath}/tasks/{completed.Id}";
        var beforeArchive = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.GetAsync(taskPath));
        Assert.False(beforeArchive.IsArchived);
        Assert.Equal(completed.CompletedAt, beforeArchive.CompletedAt);
        Assert.Equal(HttpStatusCode.Forbidden, (await outsider.PostEmptyAsync($"{taskPath}/archive")).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,
            (await admin.PostEmptyAsync($"{workspacePath}/tasks/{open.Id}/archive")).StatusCode);

        clock.Advance(TimeSpan.FromMinutes(1));
        var archived = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostEmptyAsync($"{taskPath}/archive"));
        Assert.True(archived.IsArchived);
        Assert.Equal(TodoTaskStatus.Done, archived.Status);
        Assert.Equal(completed.CompletedAt, archived.CompletedAt);

        clock.Advance(TimeSpan.FromMinutes(1));
        var archivedAgain = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostEmptyAsync($"{taskPath}/archive"));
        Assert.Equal(archived.UpdatedAt, archivedAgain.UpdatedAt);

        var summary = await TestApiClient.ReadJsonAsync<WorkspaceSummaryCountsDto>(await admin.GetAsync($"{workspacePath}/summary"));
        Assert.Equal(0, summary.CompletedCount);
        var completedList = await TestApiClient.ReadJsonAsync<ListResponse<TaskDto>>(
            await admin.GetAsync($"{workspacePath}/tasks?view=completed"));
        Assert.Empty(completedList.Items);
        var archiveList = await TestApiClient.ReadJsonAsync<ListResponse<TaskDto>>(
            await admin.GetAsync($"{workspacePath}/tasks?view=archived&q=checklist"));
        Assert.Equal(completed.Id, Assert.Single(archiveList.Items).Id);

        await TestApiClient.ReadJsonAsync<TaskMutationResponse>(await admin.PatchJsonAsync(taskPath, new { status = "todo" }));
        var recompleted = await TestApiClient.ReadJsonAsync<TaskMutationResponse>(
            await admin.PatchJsonAsync(taskPath, new { status = "done" }));
        Assert.False(recompleted.Task.IsArchived);
        Assert.Equal(clock.GetUtcNow().UtcDateTime, recompleted.Task.CompletedAt);
    }

    [Fact]
    public async Task CompletedTasks_ArchiveAtThirtyDays_AndCanBeSearchedEditedAndReopened()
    {
        var now = DateTimeOffset.UtcNow;
        var clock = new FakeTimeProvider(now);
        await using var factory = new TestWebApplicationFactory(customTimeProvider: clock);
        var admin = factory.CreateApiClient();
        var outsider = factory.CreateApiClient();
        var auth = await admin.RegisterAsync("archive@team.dev", "ArchiveTest123!", "Archive Admin");
        await outsider.RegisterAsync("outside-archive@team.dev", "ArchiveTest123!", "Other User");
        var workspacePath = $"/api/workspaces/{auth.Workspaces[0].Id}";
        var taskPath = $"{workspacePath}/tasks";
        var project = await TestApiClient.ReadJsonAsync<ProjectDto>(
            await admin.PostJsonAsync($"{workspacePath}/projects", new { name = "Release", color = "#4F46E5" }));
        var tag = await TestApiClient.ReadJsonAsync<TagDto>(
            await admin.PostJsonAsync($"{workspacePath}/tags", new { name = "release", color = "#10B981" }));

        var boundary = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync(taskPath, new
        {
            title = "Release checklist",
            status = "done",
            projectId = project.Id,
            priority = "high",
            assigneeId = auth.User.Id,
            tagIds = new[] { tag.Id }
        }));
        (await admin.PostJsonAsync($"{taskPath}/{boundary.Id}/subtasks", new { title = "复查发布记录" }))
            .EnsureSuccessStatusCode();
        var older = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync(taskPath, new
        {
            title = "Older release",
            description = "归档后复查发布记录",
            status = "done",
            projectId = project.Id
        }));
        var legacy = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync(taskPath, new
        {
            title = "Legacy completion",
            status = "done",
            projectId = project.Id
        }));

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();
            (await db.Tasks.FindAsync(boundary.Id))!.CompletedAt = now.UtcDateTime.AddDays(-30);
            (await db.Tasks.FindAsync(older.Id))!.CompletedAt = now.UtcDateTime.AddDays(-40);
            (await db.Tasks.FindAsync(legacy.Id))!.CompletedAt = null;
            await db.SaveChangesAsync();
        }

        async Task<Guid[]> ListIdsAsync(string query)
        {
            var response = await TestApiClient.ReadJsonAsync<ListResponse<TaskDto>>(
                await admin.GetAsync($"{taskPath}?{query}"));
            return response.Items.Select(task => task.Id).ToArray();
        }

        clock.SetUtcNow(now.AddSeconds(-1));
        Assert.Equal([older.Id], await ListIdsAsync("view=archived"));
        Assert.Equal([boundary.Id, legacy.Id], await ListIdsAsync("view=completed"));

        clock.SetUtcNow(now);
        Assert.Equal([boundary.Id, older.Id], await ListIdsAsync("view=archived"));
        Assert.Equal([legacy.Id], await ListIdsAsync("view=completed&includeArchived=true"));
        Assert.Equal([legacy.Id], await ListIdsAsync("view=all&includeCompleted=true"));
        Assert.Equal([legacy.Id], await ListIdsAsync($"projectId={project.Id}&includeCompleted=true"));
        Assert.Equal([legacy.Id], await ListIdsAsync($"projectId={project.Id}&status=done"));
        var summary = await TestApiClient.ReadJsonAsync<WorkspaceSummaryCountsDto>(
            await admin.GetAsync($"{workspacePath}/summary"));
        Assert.Equal(1, summary.CompletedCount);

        var keyword = Uri.EscapeDataString("复查发布记录");
        var archiveSearch = $"view=archived&q={keyword}&assigneeId=me&priority=high&tagId={tag.Id}";
        Assert.Equal([boundary.Id], await ListIdsAsync(archiveSearch));
        Assert.Empty(await ListIdsAsync($"q={keyword}&includeCompleted=true"));
        var searchResults = await ListIdsAsync($"q={keyword}&includeCompleted=true&includeArchived=true");
        Assert.Equal(new[] { boundary.Id, older.Id }.Order(), searchResults.Order());
        Assert.Equal(HttpStatusCode.Forbidden, (await outsider.GetAsync($"{taskPath}?{archiveSearch}")).StatusCode);

        var taskDetailPath = $"{taskPath}/{boundary.Id}";
        var edited = await TestApiClient.ReadJsonAsync<TaskMutationResponse>(
            await admin.PatchJsonAsync(taskDetailPath, new { title = "Updated checklist" }));
        Assert.Equal(now.UtcDateTime.AddDays(-30), edited.Task.CompletedAt);
        Assert.Equal([boundary.Id], await ListIdsAsync(archiveSearch));

        (await admin.PatchJsonAsync(taskDetailPath, new { status = "todo" })).EnsureSuccessStatusCode();
        Assert.Equal([older.Id], await ListIdsAsync("view=archived"));
        Assert.Equal([boundary.Id], await ListIdsAsync("view=all"));

        var recompleted = await TestApiClient.ReadJsonAsync<TaskMutationResponse>(
            await admin.PatchJsonAsync(taskDetailPath, new { status = "done" }));
        Assert.Equal(now.UtcDateTime, recompleted.Task.CompletedAt);
        Assert.Equal([boundary.Id, legacy.Id], await ListIdsAsync("view=completed"));
        Assert.Equal([older.Id], await ListIdsAsync("view=archived"));
    }

    [Fact]
    public async Task TaskPatch_DistinguishesOmittedVsExplicitNull_AndValidatesForeignReferences()
    {
        await using var factory = new TestWebApplicationFactory();
        var admin = factory.CreateApiClient();
        var member = factory.CreateApiClient();

        var adminAuth = await admin.RegisterAsync("taskadmin@team.dev", "Password123!", "Task Admin");
        var memberAuth = await member.RegisterAsync("taskmember@team.dev", "Password123!", "Task Member");
        var ws1 = adminAuth.Workspaces[0];
        var ws2 = memberAuth.Workspaces[0]; // Different workspace!
        await member.PostJsonAsync("/api/workspaces/join", new { inviteCode = ws1.InviteCode });

        var project1 = await TestApiClient.ReadJsonAsync<ProjectDto>(
            await admin.PostJsonAsync($"/api/workspaces/{ws1.Id}/projects", new { name = "P1", color = "#4F46E5" }));
        var tag1 = await TestApiClient.ReadJsonAsync<TagDto>(
            await admin.PostJsonAsync($"/api/workspaces/{ws1.Id}/tags", new { name = "api", color = "#0EA5E9" }));
        var tag2 = await TestApiClient.ReadJsonAsync<TagDto>(
            await admin.PostJsonAsync($"/api/workspaces/{ws1.Id}/tags", new { name = "ui", color = "#8B5CF6" }));

        var foreignProject = await TestApiClient.ReadJsonAsync<ProjectDto>(
            await member.PostJsonAsync($"/api/workspaces/{ws2.Id}/projects", new { name = "Foreign", color = "#000000" }));
        var foreignTag = await TestApiClient.ReadJsonAsync<TagDto>(
            await member.PostJsonAsync($"/api/workspaces/{ws2.Id}/tags", new { name = "foreign", color = "#000000" }));

        // Cross-workspace references rejected with 400
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostJsonAsync($"/api/workspaces/{ws1.Id}/tasks", new
        {
            title = "Bad project ref",
            projectId = foreignProject.Id
        })).StatusCode);

        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostJsonAsync($"/api/workspaces/{ws1.Id}/tasks", new
        {
            title = "Bad tag ref",
            tagIds = new[] { foreignTag.Id }
        })).StatusCode);

        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostJsonAsync($"/api/workspaces/{ws1.Id}/tasks", new
        {
            title = "Bad assignee ref",
            assigneeId = Guid.NewGuid()
        })).StatusCode);

        // Create full task
        var dueAt = DateTimeOffset.UtcNow.AddDays(2);
        var remindAt = dueAt.AddHours(-2);
        var recurrenceEndAt = dueAt.AddDays(14);
        var createRes = await admin.PostJsonAsync($"/api/workspaces/{ws1.Id}/tasks", new
        {
            title = "Initial title",
            description = "Initial markdown",
            projectId = project1.Id,
            priority = "high",
            dueAt,
            remindAt,
            recurrenceRule = "weekly",
            recurrenceInterval = 1,
            recurrenceEndAt,
            assigneeId = memberAuth.User.Id,
            tagIds = new[] { tag1.Id }
        });
        Assert.Equal(HttpStatusCode.Created, createRes.StatusCode);
        var created = await TestApiClient.ReadJsonAsync<TaskDto>(createRes);
        Assert.Equal(project1.Id, created.ProjectId);
        Assert.Equal(memberAuth.User.Id, created.AssigneeId);
        Assert.Single(created.Tags);

        // PATCH only title -> all nullable fields and tags stay intact!
        var patchOnlyTitle = await admin.PatchRawJsonAsync(
            $"/api/workspaces/{ws1.Id}/tasks/{created.Id}",
            """{"title": "Updated title"}""");
        Assert.Equal(HttpStatusCode.OK, patchOnlyTitle.StatusCode);
        var kept = (await TestApiClient.ReadJsonAsync<TaskMutationResponse>(patchOnlyTitle)).Task;
        Assert.Equal("Updated title", kept.Title);
        Assert.Equal(project1.Id, kept.ProjectId);
        Assert.NotNull(kept.DueAt);
        Assert.NotNull(kept.RemindAt);
        Assert.NotNull(kept.RecurrenceEndAt);
        Assert.Equal(memberAuth.User.Id, kept.AssigneeId);
        Assert.Single(kept.Tags);

        // PATCH explicit null on nullable fields -> clears them! Also update tags with overlap [tag1, tag2] -> []
        var patchClear = await admin.PatchRawJsonAsync(
            $"/api/workspaces/{ws1.Id}/tasks/{created.Id}",
            $$"""
            {
              "projectId": null,
              "dueAt": null,
              "remindAt": null,
              "recurrenceEndAt": null,
              "assigneeId": null,
              "tagIds": ["{{tag1.Id}}", "{{tag2.Id}}"]
            }
            """);
        Assert.Equal(HttpStatusCode.OK, patchClear.StatusCode);
        var cleared = (await TestApiClient.ReadJsonAsync<TaskMutationResponse>(patchClear)).Task;
        Assert.Null(cleared.ProjectId);
        Assert.Null(cleared.DueAt);
        Assert.Null(cleared.RemindAt);
        Assert.Null(cleared.RecurrenceEndAt);
        Assert.Null(cleared.AssigneeId);
        Assert.Null(cleared.Assignee);
        Assert.Equal(2, cleared.Tags.Count);

        // PATCH explicit null on non-nullable enum returns 400
        var patchBadNull = await admin.PatchRawJsonAsync(
            $"/api/workspaces/{ws1.Id}/tasks/{created.Id}",
            """{"status": null}""");
        Assert.Equal(HttpStatusCode.BadRequest, patchBadNull.StatusCode);

        // Member delete permission: cannot delete admin's task, CAN delete own task; admin CAN delete member's task
        Assert.Equal(HttpStatusCode.Forbidden, (await member.DeleteAsync($"/api/workspaces/{ws1.Id}/tasks/{created.Id}")).StatusCode);

        var memberTask1 = await TestApiClient.ReadJsonAsync<TaskDto>(await member.PostJsonAsync($"/api/workspaces/{ws1.Id}/tasks", new { title = "Member own 1" }));
        var memberTask2 = await TestApiClient.ReadJsonAsync<TaskDto>(await member.PostJsonAsync($"/api/workspaces/{ws1.Id}/tasks", new { title = "Member own 2" }));
        Assert.Equal(HttpStatusCode.NoContent, (await member.DeleteAsync($"/api/workspaces/{ws1.Id}/tasks/{memberTask1.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await admin.DeleteAsync($"/api/workspaces/{ws1.Id}/tasks/{memberTask2.Id}")).StatusCode);
    }

    [Fact]
    public async Task SmartViewsTimezoneBoundaries_IncludeCompleted_FiltersAndSearch()
    {
        // Fixed UTC clock: 2026-12-07T15:30:00Z
        // In UTC+8 (+480): local time is 2026-12-07 23:30, local tomorrow starts at 2026-12-07T16:00:00Z
        // In UTC+0 (0): local time is 2026-12-07 15:30, local tomorrow starts at 2026-12-08T00:00:00Z
        var fakeClock = new FakeTimeProvider(new DateTimeOffset(2026, 12, 7, 15, 30, 0, TimeSpan.Zero));
        await using var factory = new TestWebApplicationFactory(customTimeProvider: fakeClock);
        var admin = factory.CreateApiClient();
        var member = factory.CreateApiClient();

        var adminAuth = await admin.RegisterAsync("tzadmin@team.dev", "Password123!", "TZ Admin");
        var memberAuth = await member.RegisterAsync("tzmember@team.dev", "Password123!", "TZ Member");
        var ws = adminAuth.Workspaces[0];
        await member.PostJsonAsync("/api/workspaces/join", new { inviteCode = ws.InviteCode });

        var project = await TestApiClient.ReadJsonAsync<ProjectDto>(
            await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/projects", new { name = "Work", color = "#4F46E5" }));
        var tag = await TestApiClient.ReadJsonAsync<TagDto>(
            await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tags", new { name = "search-tag", color = "#10B981" }));

        // Task A: Inbox (no project, no due date)
        var inboxTask = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new
        {
            title = "Inbox item",
            description = "Findable description keyword",
            priority = "low"
        }));

        // Task B: Overdue (15:00Z < 15:30Z)
        var overdueTask = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new
        {
            title = "Overdue item",
            projectId = project.Id,
            dueAt = new DateTimeOffset(2026, 12, 7, 15, 0, 0, TimeSpan.Zero),
            priority = "urgent",
            assigneeId = adminAuth.User.Id,
            tagIds = new[] { tag.Id }
        }));

        // Task C: Due at 15:45Z (Today in both UTC+8 and UTC+0)
        fakeClock.Advance(TimeSpan.FromSeconds(1));
        var due1545 = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new
        {
            title = "Due before UTC+8 midnight",
            projectId = project.Id,
            dueAt = new DateTimeOffset(2026, 12, 7, 15, 45, 0, TimeSpan.Zero),
            assigneeId = memberAuth.User.Id
        }));

        // Task D: Due at 16:15Z (Upcoming in UTC+8, Today in UTC+0!)
        var due1615 = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new
        {
            title = "Boundary task",
            projectId = project.Id,
            dueAt = new DateTimeOffset(2026, 12, 7, 16, 15, 0, TimeSpan.Zero)
        }));

        // Add subtask to Task D for search test
        await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks/{due1615.Id}/subtasks", new
        {
            title = "SubtaskNeedleMatch"
        });

        // Two completed tasks with distinct CompletedAt timestamps to test ordering (completedAt DESC)
        fakeClock.Advance(TimeSpan.FromMinutes(1));
        var doneOlder = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new
        {
            title = "Done older",
            status = "done"
        }));
        fakeClock.Advance(TimeSpan.FromMinutes(5));
        var doneNewer = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new
        {
            title = "Done newer",
            status = "done"
        }));

        // Reset clock back to 15:30Z for boundary check
        fakeClock.SetUtcNow(new DateTimeOffset(2026, 12, 7, 15, 30, 0, TimeSpan.Zero));

        // UTC+8 (+480): Today has overdue + 15:45Z; Upcoming has 16:15Z
        var todayUtc8 = await TestApiClient.ReadJsonAsync<ListResponse<TaskDto>>(
            await admin.GetAsync($"/api/workspaces/{ws.Id}/tasks?view=today&tzOffsetMinutes=480"));
        Assert.Equal([due1545.Id, overdueTask.Id], todayUtc8.Items.Select(t => t.Id).ToArray());

        var upcomingUtc8 = await TestApiClient.ReadJsonAsync<ListResponse<TaskDto>>(
            await admin.GetAsync($"/api/workspaces/{ws.Id}/tasks?view=upcoming&tzOffsetMinutes=480"));
        Assert.Equal([due1615.Id], upcomingUtc8.Items.Select(t => t.Id).ToArray());

        // UTC+0 (0): Today includes 16:15Z as well; Upcoming is empty
        var todayUtc0 = await TestApiClient.ReadJsonAsync<ListResponse<TaskDto>>(
            await admin.GetAsync($"/api/workspaces/{ws.Id}/tasks?view=today&tzOffsetMinutes=0"));
        Assert.Equal(3, todayUtc0.Items.Count);
        Assert.Contains(todayUtc0.Items, t => t.Id == due1615.Id);

        var upcomingUtc0 = await TestApiClient.ReadJsonAsync<ListResponse<TaskDto>>(
            await admin.GetAsync($"/api/workspaces/{ws.Id}/tasks?view=upcoming&tzOffsetMinutes=0"));
        Assert.Empty(upcomingUtc0.Items);

        // Summary counts match UTC+8
        var summaryUtc8 = await TestApiClient.ReadJsonAsync<WorkspaceSummaryCountsDto>(
            await admin.GetAsync($"/api/workspaces/{ws.Id}/summary?tzOffsetMinutes=480"));
        Assert.Equal(1, summaryUtc8.InboxCount);
        Assert.Equal(2, summaryUtc8.TodayCount);
        Assert.Equal(1, summaryUtc8.UpcomingCount);
        Assert.Equal(4, summaryUtc8.AllOpenCount);
        Assert.Equal(2, summaryUtc8.CompletedCount);
        Assert.Equal(1, summaryUtc8.OverdueCount);

        // Inbox excludes completed unless includeCompleted=true
        var inboxOpen = await TestApiClient.ReadJsonAsync<ListResponse<TaskDto>>(
            await admin.GetAsync($"/api/workspaces/{ws.Id}/tasks?view=inbox"));
        Assert.Equal([inboxTask.Id], inboxOpen.Items.Select(t => t.Id).ToArray());

        var inboxWithCompleted = await TestApiClient.ReadJsonAsync<ListResponse<TaskDto>>(
            await admin.GetAsync($"/api/workspaces/{ws.Id}/tasks?view=inbox&includeCompleted=true"));
        Assert.Equal(3, inboxWithCompleted.Items.Count); // inboxTask + doneOlder + doneNewer (all projectId == null)

        // Completed view ordered by completedAt DESC
        var completedView = await TestApiClient.ReadJsonAsync<ListResponse<TaskDto>>(
            await admin.GetAsync($"/api/workspaces/{ws.Id}/tasks?view=completed"));
        Assert.Equal([doneNewer.Id, doneOlder.Id], completedView.Items.Select(t => t.Id).ToArray());

        // Filters: assigneeId=me, assigneeId=unassigned, tagId, priority, and q matching description & subtask title
        var myTasks = await TestApiClient.ReadJsonAsync<ListResponse<TaskDto>>(
            await admin.GetAsync($"/api/workspaces/{ws.Id}/tasks?view=all&assigneeId=me"));
        Assert.Equal([overdueTask.Id], myTasks.Items.Select(t => t.Id).ToArray());

        var unassignedTasks = await TestApiClient.ReadJsonAsync<ListResponse<TaskDto>>(
            await admin.GetAsync($"/api/workspaces/{ws.Id}/tasks?view=all&assigneeId=unassigned"));
        Assert.Equal(2, unassignedTasks.Items.Count);

        var byTagAndPriority = await TestApiClient.ReadJsonAsync<ListResponse<TaskDto>>(
            await admin.GetAsync($"/api/workspaces/{ws.Id}/tasks?tagId={tag.Id}&priority=urgent"));
        Assert.Equal([overdueTask.Id], byTagAndPriority.Items.Select(t => t.Id).ToArray());

        var searchDesc = await TestApiClient.ReadJsonAsync<ListResponse<TaskDto>>(
            await admin.GetAsync($"/api/workspaces/{ws.Id}/tasks?q=FINDABLE+DESCRIPTION"));
        Assert.Equal([inboxTask.Id], searchDesc.Items.Select(t => t.Id).ToArray());

        var searchSubtask = await TestApiClient.ReadJsonAsync<ListResponse<TaskDto>>(
            await admin.GetAsync($"/api/workspaces/{ws.Id}/tasks?q=subtaskneedlematch"));
        Assert.Equal([due1615.Id], searchSubtask.Items.Select(t => t.Id).ToArray());

        // Also verify UTC+0 summary counts via SQL CountAsync
        var summaryUtc0 = await TestApiClient.ReadJsonAsync<WorkspaceSummaryCountsDto>(
            await admin.GetAsync($"/api/workspaces/{ws.Id}/summary?tzOffsetMinutes=0"));
        Assert.Equal(1, summaryUtc0.InboxCount);
        Assert.Equal(3, summaryUtc0.TodayCount);
        Assert.Equal(0, summaryUtc0.UpcomingCount);
        Assert.Equal(4, summaryUtc0.AllOpenCount);
        Assert.Equal(2, summaryUtc0.CompletedCount);
        Assert.Equal(1, summaryUtc0.OverdueCount);
    }

    [Fact]
    public async Task TaskListOrdering_ShowsNewestTodosFirstWithinStatus_AndKeepsUpcomingByDueDate()
    {
        var clock = new FakeTimeProvider(new DateTimeOffset(2026, 12, 7, 10, 0, 0, TimeSpan.Zero));
        await using var factory = new TestWebApplicationFactory(customTimeProvider: clock);
        var admin = factory.CreateApiClient();

        var auth = await admin.RegisterAsync("order@team.dev", "Password123!", "Order Admin");
        var ws = auth.Workspaces[0];

        var project = await TestApiClient.ReadJsonAsync<ProjectDto>(
            await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/projects", new { name = "Ordered", color = "#4F46E5" }));

        var dueToday = new DateTimeOffset(2026, 12, 7, 18, 0, 0, TimeSpan.Zero);
        var dueTomorrow = new DateTimeOffset(2026, 12, 8, 12, 0, 0, TimeSpan.Zero);
        var dueNextWeek = new DateTimeOffset(2026, 12, 12, 12, 0, 0, TimeSpan.Zero);

        var todo0 = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new
        {
            title = "Todo 0",
            status = "todo",
            dueAt = dueToday
        }));
        clock.Advance(TimeSpan.FromMinutes(1));
        var todo1 = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new
        {
            title = "Todo 1",
            status = "todo",
            dueAt = dueToday
        }));
        var ip0 = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new
        {
            title = "InProgress 0",
            status = "in_progress",
            dueAt = dueToday
        }));
        var ip1 = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new
        {
            title = "InProgress 1",
            status = "in_progress",
            dueAt = dueToday
        }));
        var done0 = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new
        {
            title = "Done 0",
            status = "done",
            dueAt = dueToday
        }));

        // Keep in-progress tasks in position order ahead of the newest-first todo group.
        foreach (var query in new[] { "view=all", "view=inbox", "view=today&tzOffsetMinutes=0" })
        {
            var listed = await TestApiClient.ReadJsonAsync<ListResponse<TaskDto>>(
                await admin.GetAsync($"/api/workspaces/{ws.Id}/tasks?{query}"));
            Assert.Equal(
                [ip0.Id, ip1.Id, todo1.Id, todo0.Id],
                listed.Items.Select(t => t.Id).ToArray());
        }

        // With includeCompleted=true, done tasks come after todo
        var allWithDone = await TestApiClient.ReadJsonAsync<ListResponse<TaskDto>>(
            await admin.GetAsync($"/api/workspaces/{ws.Id}/tasks?view=all&includeCompleted=true"));
        Assert.Equal(
            [ip0.Id, ip1.Id, todo1.Id, todo0.Id, done0.Id],
            allWithDone.Items.Select(t => t.Id).ToArray());

        // Upcoming view: DueAt ASC first, then status group (in_progress -> todo -> done), then Position ASC
        var upcomingLaterIp = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new
        {
            title = "Upcoming Later InProgress",
            projectId = project.Id,
            status = "in_progress",
            dueAt = dueNextWeek
        }));
        var upcomingEarlierTodo0 = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new
        {
            title = "Upcoming Earlier Todo 0",
            projectId = project.Id,
            status = "todo",
            dueAt = dueTomorrow
        }));
        var upcomingEarlierIp = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new
        {
            title = "Upcoming Earlier InProgress",
            projectId = project.Id,
            status = "in_progress",
            dueAt = dueTomorrow
        }));
        clock.Advance(TimeSpan.FromMinutes(1));
        var upcomingEarlierTodo1 = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new
        {
            title = "Upcoming Earlier Todo 1",
            projectId = project.Id,
            status = "todo",
            dueAt = dueTomorrow
        }));

        var upcoming = await TestApiClient.ReadJsonAsync<ListResponse<TaskDto>>(
            await admin.GetAsync($"/api/workspaces/{ws.Id}/tasks?view=upcoming&tzOffsetMinutes=0"));
        Assert.Equal(
            [upcomingEarlierIp.Id, upcomingEarlierTodo0.Id, upcomingEarlierTodo1.Id, upcomingLaterIp.Id],
            upcoming.Items.Select(t => t.Id).ToArray());

        // The project list uses the default order even for tasks with the same due date.
        var byProject = await TestApiClient.ReadJsonAsync<ListResponse<TaskDto>>(
            await admin.GetAsync($"/api/workspaces/{ws.Id}/tasks?projectId={project.Id}"));
        Assert.Equal(
            [upcomingLaterIp.Id, upcomingEarlierIp.Id, upcomingEarlierTodo1.Id, upcomingEarlierTodo0.Id],
            byProject.Items.Select(t => t.Id).ToArray());
    }
}
