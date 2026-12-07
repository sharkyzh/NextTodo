using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using NextTodo.Api.Data;
using NextTodo.Api.Domain;

namespace NextTodo.Api.Infrastructure;

public sealed class WorkspaceAccessService(NextTodoDbContext db)
{
    public static Guid GetRequiredUserId(ClaimsPrincipal principal)
    {
        var raw = principal.FindFirstValue(JwtRegisteredClaimNames.Sub)
            ?? principal.FindFirstValue(ClaimTypes.NameIdentifier);

        if (!Guid.TryParse(raw, out var userId))
        {
            throw ApiException.Unauthorized();
        }

        return userId;
    }

    public async Task<WorkspaceMember> RequireMembershipAsync(
        Guid workspaceId,
        Guid userId,
        CancellationToken cancellationToken = default)
    {
        var membership = await db.WorkspaceMembers
            .AsNoTracking()
            .FirstOrDefaultAsync(m => m.WorkspaceId == workspaceId && m.UserId == userId, cancellationToken);

        if (membership is not null)
        {
            return membership;
        }

        var workspaceExists = await db.Workspaces
            .AsNoTracking()
            .AnyAsync(w => w.Id == workspaceId, cancellationToken);

        if (!workspaceExists)
        {
            throw ApiException.NotFound("WORKSPACE_NOT_FOUND", BackendMessages.WorkspaceNotFound);
        }

        throw ApiException.Forbidden("FORBIDDEN", BackendMessages.WorkspaceAccessDenied);
    }

    public async Task<WorkspaceMember> RequireAdminAsync(
        Guid workspaceId,
        Guid userId,
        CancellationToken cancellationToken = default)
    {
        var membership = await RequireMembershipAsync(workspaceId, userId, cancellationToken);
        if (membership.Role != WorkspaceRole.Admin)
        {
            throw ApiException.Forbidden("ADMIN_REQUIRED", BackendMessages.AdminRequired);
        }

        return membership;
    }

    public async Task ValidateProjectInWorkspaceAsync(
        Guid workspaceId,
        Guid? projectId,
        CancellationToken cancellationToken = default)
    {
        if (projectId is null)
        {
            return;
        }

        var exists = await db.Projects
            .AsNoTracking()
            .AnyAsync(p => p.Id == projectId.Value && p.WorkspaceId == workspaceId, cancellationToken);

        if (!exists)
        {
            throw ApiException.BadRequest(
                "INVALID_REFERENCE",
                BackendMessages.ProjectOutsideWorkspace,
                new Dictionary<string, BackendMessage[]> { ["projectId"] = [BackendMessages.InvalidProjectReference] });
        }
    }

    public async Task ValidateAssigneeInWorkspaceAsync(
        Guid workspaceId,
        Guid? assigneeId,
        CancellationToken cancellationToken = default)
    {
        if (assigneeId is null)
        {
            return;
        }

        var isMember = await db.WorkspaceMembers
            .AsNoTracking()
            .AnyAsync(m => m.WorkspaceId == workspaceId && m.UserId == assigneeId.Value, cancellationToken);

        if (!isMember)
        {
            throw ApiException.BadRequest(
                "INVALID_REFERENCE",
                BackendMessages.AssigneeOutsideWorkspace,
                new Dictionary<string, BackendMessage[]> { ["assigneeId"] = [BackendMessages.InvalidAssigneeReference] });
        }
    }

    public async Task<List<Guid>> ValidateTagsInWorkspaceAsync(
        Guid workspaceId,
        IEnumerable<Guid>? tagIds,
        CancellationToken cancellationToken = default)
    {
        if (tagIds is null)
        {
            return [];
        }

        var distinct = tagIds.Distinct().ToList();
        if (distinct.Count == 0)
        {
            return distinct;
        }

        var validCount = await db.Tags
            .AsNoTracking()
            .CountAsync(t => t.WorkspaceId == workspaceId && distinct.Contains(t.Id), cancellationToken);

        if (validCount != distinct.Count)
        {
            throw ApiException.BadRequest(
                "INVALID_REFERENCE",
                BackendMessages.TagsOutsideWorkspace,
                new Dictionary<string, BackendMessage[]> { ["tagIds"] = [BackendMessages.InvalidTagReferences] });
        }

        return distinct;
    }
}
