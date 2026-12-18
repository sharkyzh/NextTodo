using System.Net;
using System.Text.Json;
using NextTodo.Application.Contracts;

namespace NextTodo.Api.Tests;

public sealed class ContractWireFidelityTests
{
    [Fact]
    public async Task JsonWireFormat_MatchesContractsApiTsExactly_IncludingExplicitNullsAndSnakeCaseEnums()
    {
        await using var factory = new TestWebApplicationFactory();
        var admin = factory.CreateApiClient();
        var member = factory.CreateApiClient();

        var adminAuth = await admin.RegisterAsync("wireadmin@team.dev", "Password123!", "Wire Admin");
        await member.RegisterAsync("wiremember@team.dev", "Password123!", "Wire Member");
        var ws = adminAuth.Workspaces[0];

        using (var meResponse = await admin.GetAsync("/api/auth/me"))
        {
            Assert.Equal(HttpStatusCode.OK, meResponse.StatusCode);
            using var doc = JsonDocument.Parse(await meResponse.Content.ReadAsStringAsync());
            var user = doc.RootElement.GetProperty("user");
            string[] expectedFields =
            [
                "id", "email", "username", "displayName", "avatarColor", "locale", "themeMode", "themePalette", "liquidGlassEnabled",
                "taskDetailsPlacement", "taskDetailsWidth", "listDensity", "defaultView", "createdAt"
            ];
            var properties = user.EnumerateObject().ToArray();
            Assert.Equal(expectedFields.Order(StringComparer.Ordinal), properties.Select(p => p.Name).Order(StringComparer.Ordinal));
            Assert.All(properties.Where(property => property.Name != "liquidGlassEnabled"),
                property => Assert.Equal(JsonValueKind.String, property.Value.ValueKind));
            Assert.False(user.GetProperty("liquidGlassEnabled").GetBoolean());
            Assert.Equal("zh-CN", user.GetProperty("locale").GetString());
            Assert.Equal("system", user.GetProperty("themeMode").GetString());
            Assert.Equal("indigo", user.GetProperty("themePalette").GetString());
            Assert.Equal("center", user.GetProperty("taskDetailsPlacement").GetString());
            Assert.Equal("wide", user.GetProperty("taskDetailsWidth").GetString());
            Assert.Equal("comfortable", user.GetProperty("listDensity").GetString());
            Assert.Equal("today", user.GetProperty("defaultView").GetString());
        }

        // Member joins -> raw JSON must explicitly include "inviteCode": null
        var joinRes = await member.PostJsonAsync("/api/workspaces/join", new { inviteCode = ws.InviteCode });
        var joinRaw = await joinRes.Content.ReadAsStringAsync();
        using (var doc = JsonDocument.Parse(joinRaw))
        {
            var root = doc.RootElement;
            Assert.True(root.TryGetProperty("inviteCode", out var inviteCodeProp));
            Assert.Equal(JsonValueKind.Null, inviteCodeProp.ValueKind);
            Assert.Equal("member", root.GetProperty("role").GetString());
        }

        // Create task with in_progress, urgent, weekly -> verify exact camelCase keys & snake_case enum strings
        var createRes = await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new
        {
            title = "Wire format check",
            status = "in_progress",
            priority = "urgent",
            recurrenceRule = "weekly"
        });
        var taskRaw = await createRes.Content.ReadAsStringAsync();
        using (var doc = JsonDocument.Parse(taskRaw))
        {
            var root = doc.RootElement;
            Assert.Equal("in_progress", root.GetProperty("status").GetString());
            Assert.Equal("urgent", root.GetProperty("priority").GetString());
            Assert.Equal("weekly", root.GetProperty("recurrenceRule").GetString());

            // Nullable properties must be explicitly serialized as null (not omitted)
            foreach (var nullableKey in new[]
            {
                "projectId", "dueAt", "remindAt", "reminderSentAt",
                "recurrenceEndAt", "recurrenceSpawnedTaskId", "assigneeId", "assignee", "completedAt"
            })
            {
                Assert.True(root.TryGetProperty(nullableKey, out var prop), $"Expected property '{nullableKey}' in TaskDto JSON.");
                Assert.Equal(JsonValueKind.Null, prop.ValueKind);
            }
        }

        // Non-recurring PATCH returns explicit "spawnedRecurringTask": null
        var created = await TestApiClient.ReadJsonAsync<TaskDto>(createRes);
        var patchRes = await admin.PatchRawJsonAsync($"/api/workspaces/{ws.Id}/tasks/{created.Id}", """{"title": "Updated wire check"}""");
        var patchRaw = await patchRes.Content.ReadAsStringAsync();
        using (var doc = JsonDocument.Parse(patchRaw))
        {
            var root = doc.RootElement;
            Assert.True(root.TryGetProperty("task", out _));
            Assert.True(root.TryGetProperty("spawnedRecurringTask", out var spawnedProp));
            Assert.Equal(JsonValueKind.Null, spawnedProp.ValueKind);
        }

        // Unknown /api route returns structured JSON error payload without "details"
        var notFoundRes = await admin.GetAsync("/api/does-not-exist");
        Assert.Equal(HttpStatusCode.NotFound, notFoundRes.StatusCode);
        var notFoundRaw = await notFoundRes.Content.ReadAsStringAsync();
        using (var doc = JsonDocument.Parse(notFoundRaw))
        {
            var error = doc.RootElement.GetProperty("error");
            Assert.Equal("NOT_FOUND", error.GetProperty("code").GetString());
            Assert.False(error.TryGetProperty("details", out _));
        }

        // Integer enum value is strictly rejected (allowIntegerValues: false)
        var intEnumRes = await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new
        {
            title = "Numeric enum rejected",
            status = 1
        });
        Assert.Equal(HttpStatusCode.BadRequest, intEnumRes.StatusCode);
    }

    [Fact]
    public async Task TaskDeleteSetsNotificationTaskIdNull_AndPatchAssignmentNotifies_AndUnicodeSearchWorks()
    {
        await using var factory = new TestWebApplicationFactory();
        var admin = factory.CreateApiClient();
        var member = factory.CreateApiClient();

        var adminAuth = await admin.RegisterAsync("edgeadmin@team.dev", "Password123!", "Edge Admin");
        var memberAuth = await member.RegisterAsync("edgemember@team.dev", "Password123!", "Edge Member");
        var ws = adminAuth.Workspaces[0];
        await member.PostJsonAsync("/api/workspaces/join", new { inviteCode = ws.InviteCode });

        // Create unassigned Unicode task, then assign via PATCH -> triggers task_assigned notification
        var task = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new
        {
            title = "准备发布文档 Café"
        }));

        // Unicode search works case-insensitively
        var searchRes = await TestApiClient.ReadJsonAsync<ListResponse<TaskDto>>(
            await admin.GetAsync($"/api/workspaces/{ws.Id}/tasks?q={Uri.EscapeDataString("发布文档 café")}"));
        Assert.Single(searchRes.Items, t => t.Id == task.Id);

        // PATCH assigneeId to member sends notification
        await admin.PatchJsonAsync($"/api/workspaces/{ws.Id}/tasks/{task.Id}", new { assigneeId = memberAuth.User.Id });

        using var notificationsResponse = await member.GetAsync($"/api/workspaces/{ws.Id}/notifications");
        var notifsBeforeDelete = await TestApiClient.ReadJsonAsync<NotificationListResponse>(notificationsResponse);
        var notif = Assert.Single(notifsBeforeDelete.Items);
        Assert.Equal(task.Id, notif.TaskId);

        using (var doc = JsonDocument.Parse(await notificationsResponse.Content.ReadAsStringAsync()))
        {
            var notification = Assert.Single(doc.RootElement.GetProperty("items").EnumerateArray());
            Assert.Equal("task_assigned", notification.GetProperty("type").GetString());
            Assert.Equal("Edge Admin", notification.GetProperty("actorDisplayName").GetString());
            Assert.Equal(task.Title, notification.GetProperty("taskTitle").GetString());
            Assert.Equal(JsonValueKind.Null, notification.GetProperty("hasDueAt").ValueKind);
        }

        // Delete task -> SQLite FK ON DELETE SET NULL keeps notification with taskId == null
        Assert.Equal(HttpStatusCode.NoContent, (await admin.DeleteAsync($"/api/workspaces/{ws.Id}/tasks/{task.Id}")).StatusCode);

        var notifsAfterDelete = await TestApiClient.ReadJsonAsync<NotificationListResponse>(
            await member.GetAsync($"/api/workspaces/{ws.Id}/notifications"));
        var keptNotif = Assert.Single(notifsAfterDelete.Items);
        Assert.Equal(notif.Id, keptNotif.Id);
        Assert.Null(keptNotif.TaskId);
    }

    [Fact]
    public async Task PartialReorderInFilteredProject_PreservesOtherProjectsDensePositions()
    {
        await using var factory = new TestWebApplicationFactory();
        var admin = factory.CreateApiClient();
        var auth = await admin.RegisterAsync("partial@team.dev", "Password123!", "Partial User");
        var ws = auth.Workspaces[0];

        var pA = await TestApiClient.ReadJsonAsync<ProjectDto>(
            await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/projects", new { name = "PA", color = "#4F46E5" }));
        var pB = await TestApiClient.ReadJsonAsync<ProjectDto>(
            await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/projects", new { name = "PB", color = "#10B981" }));

        var a1 = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new { title = "A1", projectId = pA.Id }));
        var b1 = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new { title = "B1", projectId = pB.Id }));
        var a2 = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new { title = "A2", projectId = pA.Id }));

        // Reorder only Project A subset: [a2, a1]
        var res = await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks/reorder", new
        {
            status = "todo",
            orderedTaskIds = new[] { a2.Id, a1.Id }
        });
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);

        var allTasks = await TestApiClient.ReadJsonAsync<ListResponse<TaskDto>>(
            await admin.GetAsync($"/api/workspaces/{ws.Id}/tasks?view=all"));
        Assert.Equal([a2.Id, a1.Id, b1.Id], allTasks.Items.Select(t => t.Id).ToArray());
        Assert.Equal([0, 1, 2], allTasks.Items.Select(t => t.Position).ToArray());
    }
}
