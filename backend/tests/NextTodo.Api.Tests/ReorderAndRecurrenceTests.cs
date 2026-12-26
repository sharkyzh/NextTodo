using System.Net;
using NextTodo.Application.Contracts;
using NextTodo.Domain;

namespace NextTodo.Api.Tests;

public sealed class ReorderAndRecurrenceTests
{
    [Fact]
    public async Task Reorder_RejectsStaleStatusAndMultipleTransitionsWithoutPartialWrites()
    {
        var clock = new FakeTimeProvider(DateTimeOffset.UtcNow);
        await using var factory = new TestWebApplicationFactory(customTimeProvider: clock);
        var client = factory.CreateApiClient();
        var other = factory.CreateApiClient();
        var password = Guid.NewGuid().ToString("N");
        var auth = await client.RegisterAsync("stale@team.test", password, "User");
        await other.LoginAsync(auth.User.Email, password);
        var path = $"/api/workspaces/{auth.Workspaces[0].Id}/tasks";
        async Task<TaskDto> CreateAsync(string title) => await TestApiClient.ReadJsonAsync<TaskDto>(
            await client.PostJsonAsync(path, new { title, recurrenceRule = "daily" }));
        var first = await CreateAsync("A");
        clock.Advance(TimeSpan.FromMinutes(1));
        var second = await CreateAsync("B");
        var order = new[] { first.Id, second.Id };

        async Task AssertConflictAsync(string status, Guid? movedTaskId)
        {
            using var response = await client.PostJsonAsync($"{path}/reorder", new { status, orderedTaskIds = order, movedTaskId });
            Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
            Assert.Equal("TASK_ORDER_CONFLICT", (await TestApiClient.ReadErrorAsync(response)).Error.Code);
        }

        await AssertConflictAsync("done", second.Id);
        var original = await TestApiClient.ReadJsonAsync<ListResponse<TaskDto>>(await client.GetAsync(path));
        Assert.Equal([second.Id, first.Id], original.Items.Select(task => task.Id).ToArray());

        clock.Advance(TimeSpan.FromMinutes(1));
        var completed = await TestApiClient.ReadJsonAsync<TaskMutationResponse>(
            await other.PatchJsonAsync($"{path}/{first.Id}", new { status = "done" }));
        await AssertConflictAsync("todo", second.Id);
        await AssertConflictAsync("todo", null);
        var saved = await TestApiClient.ReadJsonAsync<TaskDto>(await client.GetAsync($"{path}/{first.Id}"));
        Assert.Equal(TodoTaskStatus.Done, saved.Status);
        Assert.Equal(completed.SpawnedRecurringTask!.Id, saved.RecurrenceSpawnedTaskId);
        var open = await TestApiClient.ReadJsonAsync<ListResponse<TaskDto>>(await client.GetAsync(path));
        Assert.Equal([completed.SpawnedRecurringTask.Id, second.Id], open.Items.Select(task => task.Id).ToArray());
    }

    [Theory]
    [InlineData("daily")]
    [InlineData("weekly")]
    [InlineData("monthly")]
    public async Task Recurrence_CompletesLastRepresentableOccurrence(string rule)
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        var auth = await client.RegisterAsync("last@team.test", Guid.NewGuid().ToString("N"), "Last");
        var path = $"/api/workspaces/{auth.Workspaces[0].Id}/tasks";
        var task = await TestApiClient.ReadJsonAsync<TaskDto>(await client.PostJsonAsync(path, new
        {
            title = "Last occurrence", recurrenceRule = rule, dueAt = "9999-12-31T00:00:00Z"
        }));
        var result = await TestApiClient.ReadJsonAsync<TaskMutationResponse>(
            await client.PatchJsonAsync($"{path}/{task.Id}", new { status = "done" }));
        Assert.Equal(TodoTaskStatus.Done, result.Task.Status);
        Assert.Null(result.SpawnedRecurringTask);
    }

    [Fact]
    public void Recurrence_KeepsValidDueDateWhenOnlyTheReminderOverflows()
    {
        var due = new DateTime(9999, 12, 30, 12, 0, 0, DateTimeKind.Utc);
        var task = new TodoTask { DueAt = due, RemindAt = due.AddDays(1), RecurrenceRule = RecurrenceRule.Daily };
        var next = RecurrenceSchedule.Next(task, due);
        Assert.NotNull(next);
        Assert.Equal(due.AddDays(1), next.Value.DueAt);
        Assert.Null(next.Value.RemindAt);
    }

    [Fact]
    public async Task TaskReorder_PersistsDensePositions_KanbanStatusTransitions_AndOptionalTargetProject()
    {
        await using var factory = new TestWebApplicationFactory();
        var admin = factory.CreateApiClient();
        var auth = await admin.RegisterAsync("reorder@team.dev", "Password123!", "Reorder User");
        var ws = auth.Workspaces[0];

        var projectA = await TestApiClient.ReadJsonAsync<ProjectDto>(
            await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/projects", new { name = "A", color = "#4F46E5" }));
        var projectB = await TestApiClient.ReadJsonAsync<ProjectDto>(
            await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/projects", new { name = "B", color = "#10B981" }));

        var t1 = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new { title = "T1", projectId = projectA.Id }));
        var t2 = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new { title = "T2", projectId = projectA.Id }));
        var t3 = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new { title = "T3", projectId = projectA.Id }));

        // Reorder within Todo: [t3, t1, t2]
        var reorderRes = await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks/reorder", new
        {
            status = "todo",
            orderedTaskIds = new[] { t3.Id, t1.Id, t2.Id }
        });
        Assert.Equal(HttpStatusCode.OK, reorderRes.StatusCode);
        var reordered = await TestApiClient.ReadJsonAsync<ReorderTasksResponse>(reorderRes);
        Assert.Equal([t3.Id, t1.Id, t2.Id], reordered.Items.Select(t => t.Id).ToArray());
        Assert.Equal([0, 1, 2], reordered.Items.Select(t => t.Position).ToArray());

        // GET tasks reflects persisted dense order
        var listed = await TestApiClient.ReadJsonAsync<ListResponse<TaskDto>>(
            await admin.GetAsync($"/api/workspaces/{ws.Id}/tasks?view=all"));
        Assert.Equal([t3.Id, t1.Id, t2.Id], listed.Items.Select(t => t.Id).ToArray());

        var newest = await TestApiClient.ReadJsonAsync<TaskDto>(
            await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new { title = "Newest" }));
        var afterCreate = await TestApiClient.ReadJsonAsync<ListResponse<TaskDto>>(
            await admin.GetAsync($"/api/workspaces/{ws.Id}/tasks?view=all"));
        Assert.Equal([newest.Id, t3.Id, t1.Id, t2.Id], afterCreate.Items.Select(t => t.Id).ToArray());

        // Move t2 to in_progress AND move to projectB
        var moveKanban = await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks/reorder", new
        {
            status = "in_progress",
            orderedTaskIds = new[] { t2.Id },
            movedTaskId = t2.Id,
            hasTargetProjectId = true,
            targetProjectId = projectB.Id
        });
        Assert.Equal(HttpStatusCode.OK, moveKanban.StatusCode);
        var moved = Assert.Single((await TestApiClient.ReadJsonAsync<ReorderTasksResponse>(moveKanban)).Items);
        Assert.Equal(TodoTaskStatus.InProgress, moved.Status);
        Assert.Equal(projectB.Id, moved.ProjectId);
        Assert.Equal(0, moved.Position);

        // Move t2 to done AND clear project to Inbox (targetProjectId: null)
        var moveDone = await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks/reorder", new
        {
            status = "done",
            orderedTaskIds = new[] { t2.Id },
            movedTaskId = t2.Id,
            hasTargetProjectId = true,
            targetProjectId = (Guid?)null
        });
        var doneMoved = Assert.Single((await TestApiClient.ReadJsonAsync<ReorderTasksResponse>(moveDone)).Items);
        Assert.Equal(TodoTaskStatus.Done, doneMoved.Status);
        Assert.NotNull(doneMoved.CompletedAt);
        Assert.Null(doneMoved.ProjectId);

        // Move t2 back to todo clears CompletedAt
        var reopen = await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks/reorder", new
        {
            status = "todo",
            orderedTaskIds = new[] { t2.Id, t3.Id, t1.Id },
            movedTaskId = t2.Id
        });
        var reopened = (await TestApiClient.ReadJsonAsync<ReorderTasksResponse>(reopen)).Items[0];
        Assert.Equal(TodoTaskStatus.Todo, reopened.Status);
        Assert.Null(reopened.CompletedAt);
    }

    [Fact]
    public async Task Recurrence_SpawnsNextOccurrenceOnPatchAndReorder_IsIdempotent_AndRespectsEndDate()
    {
        await using var factory = new TestWebApplicationFactory();
        var admin = factory.CreateApiClient();
        var auth = await admin.RegisterAsync("recur@team.dev", "Password123!", "Recur User");
        var ws = auth.Workspaces[0];

        var project = await TestApiClient.ReadJsonAsync<ProjectDto>(
            await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/projects", new { name = "Ops", color = "#4F46E5" }));
        var tag = await TestApiClient.ReadJsonAsync<TagDto>(
            await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tags", new { name = "routine", color = "#10B981" }));

        var dueAt = new DateTimeOffset(2026, 12, 10, 14, 0, 0, TimeSpan.Zero);
        var remindAt = dueAt.AddHours(-2); // 2 hours before due

        // 1. Weekly recurrence via PATCH with tags + completed subtasks
        var weeklyTask = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new
        {
            title = "Weekly release review",
            description = "Check telemetry",
            projectId = project.Id,
            priority = "high",
            dueAt,
            remindAt,
            recurrenceRule = "weekly",
            recurrenceInterval = 2,
            assigneeId = auth.User.Id,
            tagIds = new[] { tag.Id }
        }));

        var st1 = await TestApiClient.ReadJsonAsync<SubtaskDto>(
            await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks/{weeklyTask.Id}/subtasks", new { title = "Step 1" }));
        await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks/{weeklyTask.Id}/subtasks", new { title = "Step 2" });
        await admin.PatchRawJsonAsync($"/api/workspaces/{ws.Id}/tasks/{weeklyTask.Id}/subtasks/{st1.Id}", """{"isCompleted": true}""");

        // Mark done via PATCH
        var completeRes = await admin.PatchRawJsonAsync($"/api/workspaces/{ws.Id}/tasks/{weeklyTask.Id}", """{"status": "done"}""");
        Assert.Equal(HttpStatusCode.OK, completeRes.StatusCode);
        var mutation = await TestApiClient.ReadJsonAsync<TaskMutationResponse>(completeRes);

        Assert.Equal(TodoTaskStatus.Done, mutation.Task.Status);
        Assert.NotNull(mutation.Task.CompletedAt);
        Assert.NotNull(mutation.SpawnedRecurringTask);

        var spawned = mutation.SpawnedRecurringTask!;
        Assert.Equal(spawned.Id, mutation.Task.RecurrenceSpawnedTaskId);
        Assert.Equal(TodoTaskStatus.Todo, spawned.Status);
        Assert.Null(spawned.CompletedAt);
        Assert.Equal(dueAt.UtcDateTime.AddDays(14), spawned.DueAt);
        Assert.Equal(dueAt.UtcDateTime.AddDays(14).AddHours(-2), spawned.RemindAt);
        Assert.Null(spawned.ReminderSentAt);
        Assert.Equal(project.Id, spawned.ProjectId);
        Assert.Equal(TaskPriority.High, spawned.Priority);
        Assert.Equal(auth.User.Id, spawned.AssigneeId);
        Assert.Equal(RecurrenceRule.Weekly, spawned.RecurrenceRule);
        Assert.Equal(2, spawned.RecurrenceInterval);
        Assert.Single(spawned.Tags, t => t.Id == tag.Id);
        Assert.Equal(2, spawned.Subtasks.Count);
        Assert.All(spawned.Subtasks, s => Assert.False(s.IsCompleted));

        // Idempotency: reopen original and re-complete -> MUST NOT spawn again!
        await admin.PatchRawJsonAsync($"/api/workspaces/{ws.Id}/tasks/{weeklyTask.Id}", """{"status": "todo"}""");
        var recomplete = await TestApiClient.ReadJsonAsync<TaskMutationResponse>(
            await admin.PatchRawJsonAsync($"/api/workspaces/{ws.Id}/tasks/{weeklyTask.Id}", """{"status": "done"}"""));
        Assert.Null(recomplete.SpawnedRecurringTask);
        Assert.Equal(spawned.Id, recomplete.Task.RecurrenceSpawnedTaskId);

        // 2. Daily recurrence via Kanban reorder into Done
        var dailyDue = new DateTimeOffset(2026, 12, 10, 9, 0, 0, TimeSpan.Zero);
        var dailyTask = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new
        {
            title = "Daily standup",
            dueAt = dailyDue,
            recurrenceRule = "daily",
            recurrenceInterval = 3
        }));

        var reorderToDone = await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks/reorder", new
        {
            status = "done",
            orderedTaskIds = new[] { dailyTask.Id },
            movedTaskId = dailyTask.Id
        });
        var reorderPayload = await TestApiClient.ReadJsonAsync<ReorderTasksResponse>(reorderToDone);
        Assert.NotNull(reorderPayload.SpawnedRecurringTask);
        Assert.Equal(dailyDue.UtcDateTime.AddDays(3), reorderPayload.SpawnedRecurringTask!.DueAt);

        // 3. Monthly recurrence respecting RecurrenceEndAt
        var monthlyDue = new DateTimeOffset(2026, 12, 15, 10, 0, 0, TimeSpan.Zero);
        var endingTask = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new
        {
            title = "Monthly invoice (final)",
            dueAt = monthlyDue,
            recurrenceRule = "monthly",
            recurrenceInterval = 1,
            recurrenceEndAt = new DateTimeOffset(2027, 1, 1, 0, 0, 0, TimeSpan.Zero) // Next due is 2027-01-15 > endAt
        }));

        var endMutation = await TestApiClient.ReadJsonAsync<TaskMutationResponse>(
            await admin.PatchRawJsonAsync($"/api/workspaces/{ws.Id}/tasks/{endingTask.Id}", """{"status": "done"}"""));
        Assert.Null(endMutation.SpawnedRecurringTask);
        Assert.Null(endMutation.Task.RecurrenceSpawnedTaskId);
    }
}
