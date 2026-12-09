using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using NextTodo.Api.Infrastructure;
using NextTodo.Application.Contracts;
using NextTodo.Application.Notifications;

namespace NextTodo.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/workspaces/{wid:guid}/notifications")]
public sealed class NotificationsController(NotificationUseCases useCases) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<NotificationListResponse>> List(
        Guid wid,
        [FromQuery] bool unreadOnly = false,
        CancellationToken cancellationToken = default)
        => Ok(await useCases.ListAsync(CurrentUser.RequireId(User), wid, unreadOnly, cancellationToken));

    [HttpPost("{nid:guid}/read")]
    public async Task<ActionResult<NotificationDto>> MarkRead(
        Guid wid,
        Guid nid,
        CancellationToken cancellationToken)
        => Ok(await useCases.MarkReadAsync(CurrentUser.RequireId(User), wid, nid, cancellationToken));

    [HttpPost("read-all")]
    public async Task<IActionResult> MarkAllRead(
        Guid wid,
        CancellationToken cancellationToken)
    {
        await useCases.MarkAllReadAsync(CurrentUser.RequireId(User), wid, cancellationToken);
        return NoContent();
    }

    [HttpDelete("read")]
    public async Task<IActionResult> ClearRead(Guid wid, CancellationToken cancellationToken)
    {
        await useCases.ClearReadAsync(CurrentUser.RequireId(User), wid, cancellationToken);
        return NoContent();
    }
}
