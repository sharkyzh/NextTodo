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
            throw ApiException.NotFound("WORKSPACE_NOT_FOUND", "Workspace not found.");
        }

        throw ApiException.Forbidden("FORBIDDEN", "You do not have access to this workspace.");
    }

    public async Task<WorkspaceMember> RequireAdminAsync(
        Guid workspaceId,
        Guid userId,
        CancellationToken cancellationToken = default)
    {
        var membership = await RequireMembershipAsync(workspaceId, userId, cancellationToken);
        if (membership.Role != WorkspaceRole.Admin)
        {
            throw ApiException.Forbidden("ADMIN_REQUIRED", "Workspace admin permissions are required for this action.");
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
                "Referenced project does not belong to this workspace.",
                new Dictionary<string, string[]> { ["projectId"] = ["Project does not exist in this workspace."] });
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
                "Referenced assignee is not a member of this workspace.",
                new Dictionary<string, string[]> { ["assigneeId"] = ["User is not a member of this workspace."] });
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
                "One or more referenced tags do not belong to this workspace.",
                new Dictionary<string, string[]> { ["tagIds"] = ["One or more tags do not exist in this workspace."] });
        }

        return distinct;
    }
}
