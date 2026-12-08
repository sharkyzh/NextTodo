using System.Net;
using NextTodo.Application.Contracts;
using NextTodo.Domain;

namespace NextTodo.Api.Tests;

public sealed class TasksAndViewsTests
{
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
        Assert.Equal([overdueTask.Id, due1545.Id], todayUtc8.Items.Select(t => t.Id).ToArray());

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
    public async Task TaskListOrdering_GroupsOpenTasksByStatusThenPosition_AndOrdersUpcomingByDueAtThenStatusThenPosition()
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

        // Create tasks with overlapping dense positions across todo (0, 1), in_progress (0, 1), and done (0)
        var todo0 = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new
        {
            title = "Todo 0",
            status = "todo",
            dueAt = dueToday
        }));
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

        // All / Inbox / Today views must group in_progress (pos 0, 1) before todo (pos 0, 1) — never interleaved!
        foreach (var query in new[] { "view=all", "view=inbox", "view=today&tzOffsetMinutes=0" })
        {
            var listed = await TestApiClient.ReadJsonAsync<ListResponse<TaskDto>>(
                await admin.GetAsync($"/api/workspaces/{ws.Id}/tasks?{query}"));
            Assert.Equal(
                [ip0.Id, ip1.Id, todo0.Id, todo1.Id],
                listed.Items.Select(t => t.Id).ToArray());
        }

        // With includeCompleted=true, done tasks come after todo
        var allWithDone = await TestApiClient.ReadJsonAsync<ListResponse<TaskDto>>(
            await admin.GetAsync($"/api/workspaces/{ws.Id}/tasks?view=all&includeCompleted=true"));
        Assert.Equal(
            [ip0.Id, ip1.Id, todo0.Id, todo1.Id, done0.Id],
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

        // Project view (no view parameter) orders by status group then Position
        var byProject = await TestApiClient.ReadJsonAsync<ListResponse<TaskDto>>(
            await admin.GetAsync($"/api/workspaces/{ws.Id}/tasks?projectId={project.Id}"));
        Assert.Equal(
            [upcomingLaterIp.Id, upcomingEarlierIp.Id, upcomingEarlierTodo0.Id, upcomingEarlierTodo1.Id],
            byProject.Items.Select(t => t.Id).ToArray());
    }
}
