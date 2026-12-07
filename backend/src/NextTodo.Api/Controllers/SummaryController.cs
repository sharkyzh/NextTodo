using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NextTodo.Api.Contracts;
using NextTodo.Api.Data;
using NextTodo.Api.Domain;
using NextTodo.Api.Infrastructure;

namespace NextTodo.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/workspaces/{wid:guid}/summary")]
public sealed class SummaryController(
    NextTodoDbContext db,
    WorkspaceAccessService access,
    TimeProvider timeProvider) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<WorkspaceSummaryCountsDto>> Get(
        Guid wid,
        [FromQuery] int? tzOffsetMinutes,
        CancellationToken cancellationToken)
    {
        var userId = WorkspaceAccessService.GetRequiredUserId(User);
        await access.RequireMembershipAsync(wid, userId, cancellationToken);

        var utcNow = timeProvider.GetUtcNow().UtcDateTime;
        var localTomorrowStartUtc = TimeZoneHelper.GetLocalTomorrowStartUtc(utcNow, tzOffsetMinutes);

        var workspaceTasks = db.Tasks
            .AsNoTracking()
            .Where(t => t.WorkspaceId == wid);

        var openTasks = workspaceTasks.Where(t => t.Status != TodoTaskStatus.Done);

        var inboxCount = await openTasks.CountAsync(
            t => t.ProjectId == null,
            cancellationToken);

        var todayCount = await openTasks.CountAsync(
            t => t.DueAt != null && t.DueAt < localTomorrowStartUtc,
            cancellationToken);

        var upcomingCount = await openTasks.CountAsync(
            t => t.DueAt != null && t.DueAt >= localTomorrowStartUtc,
            cancellationToken);

        var allOpenCount = await openTasks.CountAsync(cancellationToken);

        var completedCount = await workspaceTasks.CountAsync(
            t => t.Status == TodoTaskStatus.Done,
            cancellationToken);

        var overdueCount = await openTasks.CountAsync(
            t => t.DueAt != null && t.DueAt < utcNow,
            cancellationToken);

        var unreadNotificationCount = await db.Notifications
            .AsNoTracking()
            .CountAsync(
                n => n.WorkspaceId == wid && n.UserId == userId && !n.IsRead,
                cancellationToken);

        return Ok(new WorkspaceSummaryCountsDto(
            inboxCount,
            todayCount,
            upcomingCount,
            allOpenCount,
            completedCount,
            overdueCount,
            unreadNotificationCount));
    }
}
