using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using NextTodo.Api.Infrastructure;
using NextTodo.Infrastructure.Persistence;

namespace NextTodo.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/workspaces/{wid:guid}/tasks")]
public sealed class TaskCollaborationController(TaskCollaboration collaboration) : ControllerBase
{
    [HttpGet("{tid:guid}/discussion")]
    public Task<DiscussionDto> Discussion(Guid wid, Guid tid, CancellationToken ct)
        => collaboration.DiscussionAsync(CurrentUser.RequireId(User), wid, tid, ct);

    [HttpPost("{tid:guid}/discussion/notification")]
    public async Task<IActionResult> SetNotification(Guid wid, Guid tid, CommentNotificationRequest request, CancellationToken ct)
    {
        await collaboration.SetNotificationAsync(CurrentUser.RequireId(User), wid, tid, request.Mode, ct);
        return NoContent();
    }

    [HttpPost("{tid:guid}/discussion")]
    public Task<TaskEntryDto> Comment(Guid wid, Guid tid, TaskCommentRequest request, CancellationToken ct)
        => collaboration.CommentAsync(CurrentUser.RequireId(User), wid, tid, request, ct);

    [HttpGet("trash")]
    public Task<List<TrashedTaskDto>> Trash(Guid wid, CancellationToken ct)
        => collaboration.TrashAsync(CurrentUser.RequireId(User), wid, ct);

    [HttpPost("{tid:guid}/restore")]
    public async Task<IActionResult> Restore(Guid wid, Guid tid, CancellationToken ct)
    {
        await collaboration.RestoreAsync(CurrentUser.RequireId(User), wid, tid, ct);
        return NoContent();
    }
}
