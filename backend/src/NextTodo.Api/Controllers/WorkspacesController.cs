using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NextTodo.Api.Contracts;
using NextTodo.Api.Data;
using NextTodo.Api.Domain;
using NextTodo.Api.Infrastructure;
using NextTodo.Api.Services;

namespace NextTodo.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/workspaces")]
public sealed class WorkspacesController(
    NextTodoDbContext db,
    WorkspaceAccessService access,
    InviteCodeGenerator inviteCodeGenerator,
    TimeProvider timeProvider) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<ListResponse<WorkspaceSummaryDto>>> List(CancellationToken cancellationToken)
    {
        var userId = WorkspaceAccessService.GetRequiredUserId(User);
        var workspaces = await db.GetUserWorkspaceSummariesAsync(userId, cancellationToken);
        return Ok(new ListResponse<WorkspaceSummaryDto>(workspaces));
    }

    [HttpPost]
    public async Task<ActionResult<WorkspaceSummaryDto>> Create(
        [FromBody] CreateWorkspaceRequest request,
        CancellationToken cancellationToken)
    {
        var userId = WorkspaceAccessService.GetRequiredUserId(User);
        var name = request.Name?.Trim() ?? string.Empty;
        if (string.IsNullOrWhiteSpace(name) || name.Length > 100)
        {
            throw ApiException.ValidationField("name", "Workspace name is required and must be at most 100 characters.");
        }

        var now = timeProvider.GetUtcNow().UtcDateTime;

        await using var tx = await SqliteTransactionHelper.BeginImmediateAsync(db, cancellationToken);

        var inviteCode = await inviteCodeGenerator.GenerateUniqueAsync(cancellationToken);

        var workspace = new Workspace
        {
            Id = Guid.NewGuid(),
            Name = name,
            InviteCode = inviteCode,
            CreatedByUserId = userId,
            CreatedAt = now
        };

        var membership = new WorkspaceMember
        {
            WorkspaceId = workspace.Id,
            UserId = userId,
            Role = WorkspaceRole.Admin,
            JoinedAt = now
        };

        db.Workspaces.Add(workspace);
        db.WorkspaceMembers.Add(membership);
        await db.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        return StatusCode(
            StatusCodes.Status201Created,
            workspace.ToSummaryDto(WorkspaceRole.Admin, memberCount: 1));
    }

    [HttpPatch("{wid:guid}")]
    public async Task<ActionResult<WorkspaceSummaryDto>> Update(
        Guid wid,
        [FromBody] UpdateWorkspaceRequest request,
        CancellationToken cancellationToken)
    {
        var userId = WorkspaceAccessService.GetRequiredUserId(User);
        var membership = await access.RequireAdminAsync(wid, userId, cancellationToken);

        var name = request.Name?.Trim() ?? string.Empty;
        if (string.IsNullOrWhiteSpace(name) || name.Length > 100)
        {
            throw ApiException.ValidationField("name", "Workspace name is required and must be at most 100 characters.");
        }

        var workspace = await db.Workspaces.FirstOrDefaultAsync(w => w.Id == wid, cancellationToken)
            ?? throw ApiException.NotFound("WORKSPACE_NOT_FOUND", "Workspace not found.");

        workspace.Name = name;
        await db.SaveChangesAsync(cancellationToken);

        var memberCount = await db.WorkspaceMembers
            .AsNoTracking()
            .CountAsync(m => m.WorkspaceId == wid, cancellationToken);

        return Ok(workspace.ToSummaryDto(membership.Role, memberCount));
    }

    [HttpPost("join")]
    public async Task<ActionResult<WorkspaceSummaryDto>> Join(
        [FromBody] JoinWorkspaceRequest request,
        CancellationToken cancellationToken)
    {
        var userId = WorkspaceAccessService.GetRequiredUserId(User);
        var inviteCode = request.InviteCode?.Trim().ToUpperInvariant() ?? string.Empty;
        if (string.IsNullOrWhiteSpace(inviteCode))
        {
            throw ApiException.ValidationField("inviteCode", "Invite code is required.");
        }

        Workspace? workspace = null;
        WorkspaceRole role;
        int memberCount;

        try
        {
            await using var tx = await SqliteTransactionHelper.BeginImmediateAsync(db, cancellationToken);

            workspace = await db.Workspaces
                .AsNoTracking()
                .FirstOrDefaultAsync(w => w.InviteCode == inviteCode, cancellationToken);

            if (workspace is null)
            {
                throw ApiException.NotFound("INVALID_INVITE_CODE", "Workspace invite code is invalid.");
            }

            var existingMembership = await db.WorkspaceMembers
                .AsNoTracking()
                .FirstOrDefaultAsync(m => m.WorkspaceId == workspace.Id && m.UserId == userId, cancellationToken);

            if (existingMembership is not null)
            {
                role = existingMembership.Role;
            }
            else
            {
                role = WorkspaceRole.Member;
                db.WorkspaceMembers.Add(new WorkspaceMember
                {
                    WorkspaceId = workspace.Id,
                    UserId = userId,
                    Role = role,
                    JoinedAt = timeProvider.GetUtcNow().UtcDateTime
                });
                await db.SaveChangesAsync(cancellationToken);
            }

            memberCount = await db.WorkspaceMembers
                .AsNoTracking()
                .CountAsync(m => m.WorkspaceId == workspace.Id, cancellationToken);

            await tx.CommitAsync(cancellationToken);
        }
        catch (DbUpdateException ex) when (SqliteTransactionHelper.IsConstraintViolation(ex))
        {
            db.ChangeTracker.Clear();

            if (workspace is not null)
            {
                var concurrentMembership = await db.WorkspaceMembers
                    .AsNoTracking()
                    .FirstOrDefaultAsync(m => m.WorkspaceId == workspace.Id && m.UserId == userId, cancellationToken);

                if (concurrentMembership is not null)
                {
                    var concurrentMemberCount = await db.WorkspaceMembers
                        .AsNoTracking()
                        .CountAsync(m => m.WorkspaceId == workspace.Id, cancellationToken);

                    return Ok(workspace.ToSummaryDto(concurrentMembership.Role, concurrentMemberCount));
                }
            }

            throw;
        }

        return Ok(workspace.ToSummaryDto(role, memberCount));
    }

    [HttpPost("{wid:guid}/invite-code/regenerate")]
    public async Task<ActionResult<RegenerateInviteCodeResponse>> RegenerateInviteCode(
        Guid wid,
        CancellationToken cancellationToken)
    {
        var userId = WorkspaceAccessService.GetRequiredUserId(User);

        await using var tx = await SqliteTransactionHelper.BeginImmediateAsync(db, cancellationToken);

        await access.RequireAdminAsync(wid, userId, cancellationToken);

        var workspace = await db.Workspaces.FirstOrDefaultAsync(w => w.Id == wid, cancellationToken)
            ?? throw ApiException.NotFound("WORKSPACE_NOT_FOUND", "Workspace not found.");

        string nextCode;
        do
        {
            nextCode = await inviteCodeGenerator.GenerateUniqueAsync(cancellationToken);
        }
        while (string.Equals(nextCode, workspace.InviteCode, StringComparison.Ordinal));

        workspace.InviteCode = nextCode;
        await db.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        return Ok(new RegenerateInviteCodeResponse(nextCode));
    }
}
