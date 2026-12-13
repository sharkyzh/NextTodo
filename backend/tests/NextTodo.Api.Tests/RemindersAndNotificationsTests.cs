using System.Net;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using NextTodo.Application.Contracts;
using NextTodo.Application.Notifications;
using NextTodo.Domain;
using NextTodo.Infrastructure.Persistence;

namespace NextTodo.Api.Tests;

public sealed class RemindersAndNotificationsTests
{
    [Fact]
    public async Task Scanner_DrainsMultipleBatchesOnce_AndIdleScanNeedsNoWriteTransaction()
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        var auth = await client.RegisterAsync("batch@team.test", Guid.NewGuid().ToString("N"), "Batch");
        var wid = auth.Workspaces[0].Id;
        var now = DateTime.UtcNow;
        using (var seed = factory.Services.CreateScope())
        {
            var db = seed.ServiceProvider.GetRequiredService<NextTodoDbContext>();
            db.Tasks.AddRange(Enumerable.Range(0, 129).Select(i => new TodoTask
            {
                Id = Guid.NewGuid(), WorkspaceId = wid, CreatedByUserId = auth.User.Id,
                Title = $"Reminder {i}", RemindAt = now.AddMinutes(-1), CreatedAt = now, UpdatedAt = now
            }));
            await db.SaveChangesAsync();
        }

        using var scope = factory.Services.CreateScope();
        var scanner = scope.ServiceProvider.GetRequiredService<IReminderScanner>();
        Assert.Equal(129, await scanner.ScanDueRemindersAsync());
        var store = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();
        Assert.Equal(129, await store.Notifications.Select(n => n.TaskId).Distinct().CountAsync());
        Assert.Equal(129, await store.Notifications.CountAsync());
        await using var transaction = await store.Database.BeginTransactionAsync();
        Assert.Equal(0, await scanner.ScanDueRemindersAsync());
    }

    [Fact]
    public async Task ReminderScanner_Snooze_AssignmentNotifications_AndReadEndpoints()
    {
        var clock = new FakeTimeProvider(DateTimeOffset.UtcNow);
        await using var factory = new TestWebApplicationFactory(customTimeProvider: clock);
        var admin = factory.CreateApiClient();
        var member = factory.CreateApiClient();

        var adminAuth = await admin.RegisterAsync("remadmin@team.dev", "Password123!", "Reminder Admin");
        var memberAuth = await member.RegisterAsync("remmember@team.dev", "Password123!", "Reminder Member");
        var ws = adminAuth.Workspaces[0];
        await member.PostJsonAsync("/api/workspaces/join", new { inviteCode = ws.InviteCode });

        // 1. Creating a task assigned to another user sends a task_assigned notification
        var assignedTask = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new
        {
            title = "Assigned with due reminder",
            assigneeId = memberAuth.User.Id,
            dueAt = clock.GetUtcNow().AddHours(2),
            remindAt = clock.GetUtcNow().AddMinutes(-1) // Already due!
        }));

        // Creating a task assigned to self does NOT send task_assigned notification
        var selfTask = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new
        {
            title = "Self task with reminder",
            assigneeId = adminAuth.User.Id,
            remindAt = clock.GetUtcNow().AddMinutes(-5)
        }));

        // Completed task with past remindAt must NOT trigger reminder
        await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new
        {
            title = "Already done task",
            status = "done",
            remindAt = clock.GetUtcNow().AddMinutes(-10)
        });

        // Member has 1 unread task_assigned notification before scanner runs
        var memberNotifsBefore = await TestApiClient.ReadJsonAsync<NotificationListResponse>(
            await member.GetAsync($"/api/workspaces/{ws.Id}/notifications"));
        Assert.Equal(1, memberNotifsBefore.UnreadCount);
        var assignNotif = Assert.Single(memberNotifsBefore.Items);
        Assert.Equal(NotificationType.TaskAssigned, assignNotif.Type);
        Assert.Equal(assignedTask.Id, assignNotif.TaskId);

        // Admin cannot mark member's notification read
        Assert.Equal(HttpStatusCode.NotFound, (await admin.PostEmptyAsync($"/api/workspaces/{ws.Id}/notifications/{assignNotif.Id}/read")).StatusCode);

        // 2. Run IReminderScanner
        int firstScanCount;
        using (var scope = factory.Services.CreateScope())
        {
            var scanner = scope.ServiceProvider.GetRequiredService<IReminderScanner>();
            firstScanCount = await scanner.ScanDueRemindersAsync();
        }
        Assert.Equal(2, firstScanCount); // assignedTask (for member) + selfTask (for admin)

        // Second immediate scan is idempotent (0 new reminders)
        int secondScanCount;
        using (var scope = factory.Services.CreateScope())
        {
            var scanner = scope.ServiceProvider.GetRequiredService<IReminderScanner>();
            secondScanCount = await scanner.ScanDueRemindersAsync();
        }
        Assert.Equal(0, secondScanCount);

        // Verify ReminderSentAt was stamped
        var selfTaskAfterScan = await TestApiClient.ReadJsonAsync<TaskDto>(
            await admin.GetAsync($"/api/workspaces/{ws.Id}/tasks/{selfTask.Id}"));
        Assert.NotNull(selfTaskAfterScan.ReminderSentAt);

        // Member now has 2 unread notifications (task_assigned + reminder_due)
        var memberNotifsAfterScan = await TestApiClient.ReadJsonAsync<NotificationListResponse>(
            await member.GetAsync($"/api/workspaces/{ws.Id}/notifications?unreadOnly=true"));
        Assert.Equal(2, memberNotifsAfterScan.UnreadCount);
        Assert.Contains(memberNotifsAfterScan.Items, n => n.Type == NotificationType.ReminderDue && n.TaskId == assignedTask.Id);

        // 3. Snooze validation and behavior: snoozing marks reminder_due read, clears ReminderSentAt, updates RemindAt
        Assert.Equal(HttpStatusCode.BadRequest, (await member.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks/{assignedTask.Id}/snooze", new { minutes = 0 })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await member.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks/{assignedTask.Id}/snooze", new { minutes = 50000 })).StatusCode);

        var snoozedRes = await member.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks/{assignedTask.Id}/snooze", new { minutes = 30 });
        Assert.Equal(HttpStatusCode.OK, snoozedRes.StatusCode);
        var snoozedTask = await TestApiClient.ReadJsonAsync<TaskDto>(snoozedRes);
        Assert.Null(snoozedTask.ReminderSentAt);
        Assert.Equal(clock.GetUtcNow().UtcDateTime.AddMinutes(30), snoozedTask.RemindAt);

        // Member's reminder_due notification was marked read, leaving only task_assigned unread!
        var memberAfterSnooze = await TestApiClient.ReadJsonAsync<NotificationListResponse>(
            await member.GetAsync($"/api/workspaces/{ws.Id}/notifications?unreadOnly=true"));
        Assert.Equal(1, memberAfterSnooze.UnreadCount);
        Assert.Equal(NotificationType.TaskAssigned, Assert.Single(memberAfterSnooze.Items).Type);

        // 4. PATCH changing RemindAt clears ReminderSentAt so scanner fires again when due
        var newRemind = clock.GetUtcNow().AddMinutes(-2);
        var patchedSelf = (await TestApiClient.ReadJsonAsync<TaskMutationResponse>(
            await admin.PatchJsonAsync($"/api/workspaces/{ws.Id}/tasks/{selfTask.Id}", new { remindAt = newRemind }))).Task;
        Assert.Null(patchedSelf.ReminderSentAt);

        using (var scope = factory.Services.CreateScope())
        {
            var scanner = scope.ServiceProvider.GetRequiredService<IReminderScanner>();
            Assert.Equal(1, await scanner.ScanDueRemindersAsync());
        }

        // 5. Mark single notification read and mark all read
        var adminNotifs = await TestApiClient.ReadJsonAsync<NotificationListResponse>(
            await admin.GetAsync($"/api/workspaces/{ws.Id}/notifications"));
        Assert.Equal(2, adminNotifs.UnreadCount);

        var readOne = await TestApiClient.ReadJsonAsync<NotificationDto>(
            await admin.PostEmptyAsync($"/api/workspaces/{ws.Id}/notifications/{adminNotifs.Items[0].Id}/read"));
        Assert.True(readOne.IsRead);
        Assert.NotNull(readOne.ReadAt);

        var summaryAfterOne = await TestApiClient.ReadJsonAsync<WorkspaceSummaryCountsDto>(
            await admin.GetAsync($"/api/workspaces/{ws.Id}/summary"));
        Assert.Equal(1, summaryAfterOne.UnreadNotificationCount);

        Assert.Equal(HttpStatusCode.NoContent, (await admin.PostEmptyAsync($"/api/workspaces/{ws.Id}/notifications/read-all")).StatusCode);

        var adminNotifsFinal = await TestApiClient.ReadJsonAsync<NotificationListResponse>(
            await admin.GetAsync($"/api/workspaces/{ws.Id}/notifications?unreadOnly=true"));
        Assert.Equal(0, adminNotifsFinal.UnreadCount);
        Assert.Empty(adminNotifsFinal.Items);
    }

    [Fact]
    public async Task ClearReadNotifications_DeletesOnlyTheMembersReadHistoryInTheRequestedWorkspace()
    {
        await using var factory = new TestWebApplicationFactory();
        var admin = factory.CreateApiClient();
        var member = factory.CreateApiClient();
        var adminAuth = await admin.RegisterAsync("clearadmin@team.dev", "Password123!", "Clear Admin");
        var memberAuth = await member.RegisterAsync("clearmember@team.dev", "Password123!", "Clear Member");
        var workspace = adminAuth.Workspaces[0];
        var personalWorkspace = memberAuth.Workspaces[0];
        (await member.PostJsonAsync("/api/workspaces/join", new { inviteCode = workspace.InviteCode })).EnsureSuccessStatusCode();

        var now = DateTime.UtcNow;
        Notification CreateNotification(Guid workspaceId, Guid userId, bool isRead) => new()
        {
            Id = Guid.NewGuid(), WorkspaceId = workspaceId, UserId = userId,
            Type = NotificationType.TaskAssigned, Title = "Assigned task", Message = "Test assignment",
            IsRead = isRead, ReadAt = isRead ? now : null, CreatedAt = now
        };

        var unread = CreateNotification(workspace.Id, memberAuth.User.Id, false);
        var adminsRead = CreateNotification(workspace.Id, adminAuth.User.Id, true);
        var personalRead = CreateNotification(personalWorkspace.Id, memberAuth.User.Id, true);
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();
            db.Notifications.AddRange(Enumerable.Range(0, 101).Select(_ => CreateNotification(workspace.Id, memberAuth.User.Id, true)));
            db.Notifications.AddRange(unread, adminsRead, personalRead);
            await db.SaveChangesAsync();
        }

        var readRoute = $"/api/workspaces/{workspace.Id}/notifications/read";
        Assert.Equal(HttpStatusCode.Unauthorized, (await factory.CreateApiClient().DeleteAsync(readRoute)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await admin.DeleteAsync($"/api/workspaces/{personalWorkspace.Id}/notifications/read")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await member.DeleteAsync(readRoute)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await member.DeleteAsync(readRoute)).StatusCode);

        var remaining = await TestApiClient.ReadJsonAsync<NotificationListResponse>(
            await member.GetAsync($"/api/workspaces/{workspace.Id}/notifications"));
        Assert.Equal(1, remaining.UnreadCount);
        Assert.Equal(unread.Id, Assert.Single(remaining.Items).Id);

        var adminNotifications = await TestApiClient.ReadJsonAsync<NotificationListResponse>(
            await admin.GetAsync($"/api/workspaces/{workspace.Id}/notifications"));
        Assert.Equal(adminsRead.Id, Assert.Single(adminNotifications.Items).Id);

        var personalNotifications = await TestApiClient.ReadJsonAsync<NotificationListResponse>(
            await member.GetAsync($"/api/workspaces/{personalWorkspace.Id}/notifications"));
        Assert.Equal(personalRead.Id, Assert.Single(personalNotifications.Items).Id);
    }

    [Fact]
    public async Task ReminderScanner_TruncatesNotificationTitleTo200CharactersForLongTaskTitles()
    {
        var clock = new FakeTimeProvider(DateTimeOffset.UtcNow);
        await using var factory = new TestWebApplicationFactory(customTimeProvider: clock);
        var admin = factory.CreateApiClient();

        var auth = await admin.RegisterAsync("longrem@team.dev", "Password123!", "Long Title User");
        var ws = auth.Workspaces[0];

        var maxLenTitle = new string('A', 200);
        var task = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new
        {
            title = maxLenTitle,
            remindAt = clock.GetUtcNow().AddMinutes(-1)
        }));

        using (var scope = factory.Services.CreateScope())
        {
            var scanner = scope.ServiceProvider.GetRequiredService<IReminderScanner>();
            Assert.Equal(1, await scanner.ScanDueRemindersAsync());
        }

        var notifs = await TestApiClient.ReadJsonAsync<NotificationListResponse>(
            await admin.GetAsync($"/api/workspaces/{ws.Id}/notifications"));
        var notif = Assert.Single(notifs.Items, n => n.TaskId == task.Id);
        Assert.Equal(200, notif.Title.Length);
        Assert.StartsWith("提醒：", notif.Title, StringComparison.Ordinal);
        Assert.EndsWith("…", notif.Title, StringComparison.Ordinal);
    }
}
