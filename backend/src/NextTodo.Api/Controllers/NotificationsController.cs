using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NextTodo.Api.Contracts;
using NextTodo.Api.Data;
using NextTodo.Api.Infrastructure;

namespace NextTodo.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/workspaces/{wid:guid}/notifications")]
public sealed class NotificationsController(
    NextTodoDbContext db,
    WorkspaceAccessService access,
    TimeProvider timeProvider) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<NotificationListResponse>> List(
        Guid wid,
        [FromQuery] bool unreadOnly = false,
        CancellationToken cancellationToken = default)
    {
        var userId = WorkspaceAccessService.GetRequiredUserId(User);
        await access.RequireMembershipAsync(wid, userId, cancellationToken);

        var baseQuery = db.Notifications
            .AsNoTracking()
            .Where(n => n.WorkspaceId == wid && n.UserId == userId);

        var unreadCount = await baseQuery.CountAsync(n => !n.IsRead, cancellationToken);

        var itemsQuery = unreadOnly
            ? baseQuery.Where(n => !n.IsRead)
            : baseQuery;

        var items = await itemsQuery
            .OrderByDescending(n => n.CreatedAt)
            .Take(100)
            .ToListAsync(cancellationToken);

        return Ok(new NotificationListResponse(items.Select(n => n.ToDto()).ToList(), unreadCount));
    }

    [HttpPost("{nid:guid}/read")]
    public async Task<ActionResult<NotificationDto>> MarkRead(
        Guid wid,
        Guid nid,
        CancellationToken cancellationToken)
    {
        var userId = WorkspaceAccessService.GetRequiredUserId(User);
        await access.RequireMembershipAsync(wid, userId, cancellationToken);

        var notification = await db.Notifications
            .FirstOrDefaultAsync(
                n => n.Id == nid && n.WorkspaceId == wid && n.UserId == userId,
                cancellationToken)
            ?? throw ApiException.NotFound("NOTIFICATION_NOT_FOUND", BackendMessages.NotificationNotFound);

        if (!notification.IsRead)
        {
            notification.IsRead = true;
            notification.ReadAt = timeProvider.GetUtcNow().UtcDateTime;
            await db.SaveChangesAsync(cancellationToken);
        }

        return Ok(notification.ToDto());
    }

    [HttpPost("read-all")]
    public async Task<IActionResult> MarkAllRead(
        Guid wid,
        CancellationToken cancellationToken)
    {
        var userId = WorkspaceAccessService.GetRequiredUserId(User);
        await access.RequireMembershipAsync(wid, userId, cancellationToken);

        var now = timeProvider.GetUtcNow().UtcDateTime;
        var unread = await db.Notifications
            .Where(n => n.WorkspaceId == wid && n.UserId == userId && !n.IsRead)
            .ToListAsync(cancellationToken);

        if (unread.Count > 0)
        {
            foreach (var notification in unread)
            {
                notification.IsRead = true;
                notification.ReadAt = now;
            }

            await db.SaveChangesAsync(cancellationToken);
        }

        return NoContent();
    }
}
