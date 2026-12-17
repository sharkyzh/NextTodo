using System.Net;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using NextTodo.Application.Contracts;
using NextTodo.Application.Notifications;
using NextTodo.Domain;
using NextTodo.Infrastructure.Persistence;

namespace NextTodo.Api.Tests;

public sealed class TaskSchedulingTests
{
    private sealed class Mailbox : IAdminMail
    {
        public bool Configured => true;
        public Task<SmtpConfiguration?> ReadConfigurationAsync(NextTodoDbContext db, CancellationToken ct)
            => Task.FromResult<SmtpConfiguration?>(new());
        public List<string> Addresses { get; } = [];
        public List<string> Messages { get; } = [];
        public Task<bool> SendAsync(string address, string subject, string message, CancellationToken ct)
        {
            Addresses.Add(address);
            Messages.Add(subject + message);
            return Task.FromResult(true);
        }
    }

    [Fact]
    public async Task Scanner_SendsOneMailPerTimeToOptedInMember_IndependentlyOfOpenPages()
    {
        var clock = new FakeTimeProvider(DateTimeOffset.UtcNow);
        var mailbox = new Mailbox();
        await using var factory = new TestWebApplicationFactory(customTimeProvider: clock);
        await using var host = factory.WithWebHostBuilder(web =>
            web.ConfigureTestServices(services => services.AddSingleton<IAdminMail>(mailbox)));
        var owner = new TestApiClient(host.CreateClient());
        var member = new TestApiClient(host.CreateClient());
        var auth = await owner.RegisterAsync("planner@team.test", Guid.NewGuid().ToString("N"), "Planner");
        var assignee = await member.RegisterAsync("person@team.test", Guid.NewGuid().ToString("N"), "Member");
        var team = auth.Workspaces[0];
        (await member.PostJsonAsync("/api/workspaces/join", new { inviteCode = team.InviteCode })).EnsureSuccessStatusCode();
        var path = $"/api/workspaces/{team.Id}/tasks";
        var due = clock.GetUtcNow().AddHours(2);
        var task = await TestApiClient.ReadJsonAsync<TaskDto>(await owner.PostJsonAsync(path, new
        {
            title = "Presentation", dueAt = due, assigneeId = assignee.User.Id,
            remindAt = due.AddMinutes(-15), reminderOffsets = new[] { 0, 15, 60 }
        }));
        path += $"/{task.Id}";
        Assert.Equal(due.AddHours(-1).UtcDateTime, task.NextRelativeReminderAt);
        Assert.Equal(HttpStatusCode.Forbidden, (await owner.PatchJsonAsync(path, new { emailReminder = true })).StatusCode);
        (await member.PatchJsonAsync(path, new { emailReminder = true })).EnsureSuccessStatusCode();

        async Task<int> Scan()
        {
            using var scope = host.Services.CreateScope();
            return await scope.ServiceProvider.GetRequiredService<IReminderScanner>().ScanDueRemindersAsync();
        }
        Assert.Equal(0, await Scan());
        clock.Advance(TimeSpan.FromMinutes(60));
        Assert.Equal(1, await Scan());
        Assert.Equal(0, await Scan());
        clock.Advance(TimeSpan.FromMinutes(45));
        Assert.Equal(1, await Scan()); // coincident absolute and relative reminders
        Assert.Equal(0, await Scan());
        Assert.Equal(new[] { assignee.User.Email, assignee.User.Email }, mailbox.Addresses);
        Assert.All(mailbox.Messages, message => Assert.DoesNotContain("Presentation", message));

        var moved = await TestApiClient.ReadJsonAsync<TaskMutationResponse>(
            await member.PatchJsonAsync(path, new { dueAt = due.AddHours(2), assigneeId = (Guid?)null }));
        Assert.False(moved.Task.EmailReminder);
        Assert.Equal(due.AddHours(1).UtcDateTime, moved.Task.NextRelativeReminderAt);
        clock.Advance(TimeSpan.FromHours(3));
        Assert.Equal(1, await Scan());
        Assert.Equal(0, await Scan());
        Assert.Equal(2, mailbox.Addresses.Count);
    }

    [Fact]
    public async Task Scheduling_ValidatesPartialUpdates_AndLimitsSelectedDaysSeries()
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        var auth = await client.RegisterAsync("agenda@team.test", Guid.NewGuid().ToString("N"), "Agenda");
        var path = $"/api/workspaces/{auth.Workspaces[0].Id}/tasks";
        var monday = new DateTimeOffset(2030, 1, 7, 0, 0, 0, TimeSpan.Zero);
        var task = await TestApiClient.ReadJsonAsync<TaskDto>(await client.PostJsonAsync(path, new
        {
            title = "Daily sync", plannedStartAt = monday, plannedEndAt = monday.AddHours(1),
            dueAt = monday.AddHours(2), recurrenceRule = "weekly_days", recurrenceWeekdays = new[] { 1, 3, 5 },
            recurrenceRemaining = 2, recurrenceTimeZone = "Asia/Shanghai", reminderOffsets = new[] { 30 }
        }));
        var id = $"{path}/{task.Id}";
        foreach (var patch in new object[]
        {
            new { plannedEndAt = monday }, new { plannedStartAt = (string?)null },
            new { reminderOffsets = new[] { 1, 1 } }, new { reminderOffsets = new[] { -5 } },
            new { recurrenceWeekdays = new[] { 7 } }, new { recurrenceWeekdays = Array.Empty<int>() },
            new { recurrenceTimeZone = "No/Such_Zone" }, new { recurrenceRemaining = 0 }, new { emailReminder = true }
        })
            Assert.Equal(HttpStatusCode.BadRequest, (await client.PatchJsonAsync(id, patch)).StatusCode);

        var result = await TestApiClient.ReadJsonAsync<TaskMutationResponse>(await client.PatchJsonAsync(id, new { status = "done" }));
        var next = Assert.IsType<TaskDto>(result.SpawnedRecurringTask);
        Assert.Equal(monday.AddDays(2).UtcDateTime, next.PlannedStartAt);
        Assert.Equal(monday.AddDays(2).AddHours(1).UtcDateTime, next.PlannedEndAt);
        Assert.Equal(monday.AddDays(2).AddHours(2).UtcDateTime, next.DueAt);
        Assert.Equal(1, next.RecurrenceRemaining);
        var done = await TestApiClient.ReadJsonAsync<TaskMutationResponse>(
            await client.PatchJsonAsync($"{path}/{next.Id}", new { status = "done" }));
        Assert.Null(done.SpawnedRecurringTask);
    }

    [Fact]
    public async Task Skip_ReschedulesInPlaceWithoutCompletingOrSendingMissedReminders()
    {
        var clock = new FakeTimeProvider(DateTimeOffset.UtcNow);
        await using var factory = new TestWebApplicationFactory(customTimeProvider: clock);
        var client = factory.CreateApiClient();
        var auth = await client.RegisterAsync("skip@team.test", Guid.NewGuid().ToString("N"), "Skip");
        var path = $"/api/workspaces/{auth.Workspaces[0].Id}/tasks";
        var due = clock.GetUtcNow().AddHours(-23);
        var task = await TestApiClient.ReadJsonAsync<TaskDto>(await client.PostJsonAsync(path, new
        {
            title = "Check", recurrenceRule = "daily", recurrenceRemaining = 2,
            dueAt = due, reminderOffsets = new[] { 0, 120 }, remindAt = due.AddHours(-2),
            plannedStartAt = due.AddHours(-1), plannedEndAt = due
        }));
        var route = $"{path}/{task.Id}";
        var response = await TestApiClient.ReadJsonAsync<TaskMutationResponse>(
            await client.PatchJsonAsync(route, new { skipOccurrence = true }));
        Assert.Null(response.SpawnedRecurringTask);
        Assert.Equal(task.Id, response.Task.Id);
        Assert.Null(response.Task.CompletedAt);
        Assert.Equal(due.AddDays(1).UtcDateTime, response.Task.DueAt);
        Assert.Equal(response.Task.DueAt, response.Task.PlannedEndAt);
        Assert.Equal(response.Task.DueAt, response.Task.NextRelativeReminderAt);
        Assert.Equal(1, response.Task.RecurrenceRemaining);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PatchJsonAsync(route, new { skipOccurrence = true })).StatusCode);
        using var scope = factory.Services.CreateScope();
        var scanner = scope.ServiceProvider.GetRequiredService<IReminderScanner>();
        Assert.Equal(0, await scanner.ScanDueRemindersAsync());
        clock.Advance(TimeSpan.FromHours(1));
        Assert.Equal(1, await scanner.ScanDueRemindersAsync());
    }

    [Theory]
    [InlineData(RecurrenceRule.Yearly, "2024-02-29", "2025-02-28")]
    [InlineData(RecurrenceRule.Weekdays, "2026-12-18", "2026-12-21")]
    [InlineData(RecurrenceRule.LastWeekday, "2026-12-31", "2027-01-29")]
    [InlineData(RecurrenceRule.MonthEnd, "2026-12-31", "2027-01-31")]
    [InlineData(RecurrenceRule.FirstMonday, "2026-12-07", "2027-01-04")]
    public void Recurrence_UsesLocalCalendar(RecurrenceRule rule, string start, string expected)
    {
        static DateTime ShanghaiMidnight(string date) => DateTimeOffset.Parse(date + "T00:00:00+08:00").UtcDateTime;
        var task = new TodoTask { DueAt = ShanghaiMidnight(start), RecurrenceRule = rule, RecurrenceTimeZone = "Asia/Shanghai" };
        Assert.Equal(ShanghaiMidnight(expected), RecurrenceSchedule.Next(task, DateTime.UtcNow)?.DueAt);
    }

    [Fact]
    public void Recurrence_UsesCompletionAndKeepsWallClockAcrossDST()
    {
        var completed = new DateTime(2027, 3, 13, 14, 0, 0, DateTimeKind.Utc);
        var task = new TodoTask
        {
            DueAt = completed.AddDays(-7), RepeatFromCompletion = true,
            RecurrenceRule = RecurrenceRule.Daily, RecurrenceTimeZone = "America/New_York"
        };
        Assert.Equal(completed.AddHours(23), RecurrenceSchedule.Next(task, completed)?.DueAt);
    }
}
