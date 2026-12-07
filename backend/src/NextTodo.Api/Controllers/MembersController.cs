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
[Route("api/workspaces/{wid:guid}/members")]
public sealed class MembersController(
    NextTodoDbContext db,
    WorkspaceAccessService access,
    TimeProvider timeProvider) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<ListResponse<WorkspaceMemberDto>>> List(
        Guid wid,
        CancellationToken cancellationToken)
    {
        var userId = WorkspaceAccessService.GetRequiredUserId(User);
        await access.RequireMembershipAsync(wid, userId, cancellationToken);

        var members = await db.WorkspaceMembers
            .AsNoTracking()
            .Include(m => m.User)
            .Where(m => m.WorkspaceId == wid)
            .OrderBy(m => m.JoinedAt)
            .ToListAsync(cancellationToken);

        var items = members
            .OrderBy(m => m.Role == WorkspaceRole.Admin ? 0 : 1)
            .ThenBy(m => m.JoinedAt)
            .Select(m => m.ToDto())
            .ToList();

        return Ok(new ListResponse<WorkspaceMemberDto>(items));
    }

    [HttpPatch("{uid:guid}")]
    public async Task<ActionResult<WorkspaceMemberDto>> UpdateRole(
        Guid wid,
        Guid uid,
        [FromBody] UpdateMemberRoleRequest request,
        CancellationToken cancellationToken)
    {
        var actorId = WorkspaceAccessService.GetRequiredUserId(User);

        if (request.Role is null)
        {
            await access.RequireAdminAsync(wid, actorId, cancellationToken);
            throw ApiException.ValidationField("role", "Role is required.");
        }

        await using var tx = await SqliteTransactionHelper.BeginImmediateAsync(db, cancellationToken);

        await access.RequireAdminAsync(wid, actorId, cancellationToken);

        var member = await db.WorkspaceMembers
            .Include(m => m.User)
            .FirstOrDefaultAsync(m => m.WorkspaceId == wid && m.UserId == uid, cancellationToken)
            ?? throw ApiException.NotFound("MEMBER_NOT_FOUND", "Workspace member not found.");

        if (member.Role == WorkspaceRole.Admin && request.Role.Value == WorkspaceRole.Member)
        {
            var adminCount = await db.WorkspaceMembers
                .CountAsync(m => m.WorkspaceId == wid && m.Role == WorkspaceRole.Admin, cancellationToken);

            if (adminCount <= 1)
            {
                throw ApiException.Conflict("LAST_ADMIN_CONFLICT", "Cannot demote the last admin of a workspace.");
            }
        }

        member.Role = request.Role.Value;
        await db.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        return Ok(member.ToDto());
    }

    [HttpDelete("{uid:guid}")]
    public async Task<IActionResult> Remove(
        Guid wid,
        Guid uid,
        CancellationToken cancellationToken)
    {
        var actorId = WorkspaceAccessService.GetRequiredUserId(User);

        await using var tx = await SqliteTransactionHelper.BeginImmediateAsync(db, cancellationToken);

        var actorMembership = await access.RequireMembershipAsync(wid, actorId, cancellationToken);

        if (actorMembership.Role != WorkspaceRole.Admin && actorId != uid)
        {
            throw ApiException.Forbidden("ADMIN_REQUIRED", "Only workspace admins can remove other members.");
        }

        var targetMember = await db.WorkspaceMembers
            .FirstOrDefaultAsync(m => m.WorkspaceId == wid && m.UserId == uid, cancellationToken)
            ?? throw ApiException.NotFound("MEMBER_NOT_FOUND", "Workspace member not found.");

        if (targetMember.Role == WorkspaceRole.Admin)
        {
            var adminCount = await db.WorkspaceMembers
                .CountAsync(m => m.WorkspaceId == wid && m.Role == WorkspaceRole.Admin, cancellationToken);

            if (adminCount <= 1)
            {
                throw ApiException.Conflict("LAST_ADMIN_CONFLICT", "Cannot remove the last admin of a workspace.");
            }
        }

        var now = timeProvider.GetUtcNow().UtcDateTime;
        var assignedTasks = await db.Tasks
            .Where(t => t.WorkspaceId == wid && t.AssigneeId == uid)
            .ToListAsync(cancellationToken);

        foreach (var task in assignedTasks)
        {
            task.AssigneeId = null;
            task.UpdatedAt = now;
        }

        var memberNotifications = await db.Notifications
            .Where(n => n.WorkspaceId == wid && n.UserId == uid)
            .ToListAsync(cancellationToken);

        if (memberNotifications.Count > 0)
        {
            db.Notifications.RemoveRange(memberNotifications);
        }

        db.WorkspaceMembers.Remove(targetMember);

        await db.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        return NoContent();
    }
}
