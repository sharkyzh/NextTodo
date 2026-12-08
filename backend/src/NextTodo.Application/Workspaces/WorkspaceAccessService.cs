using NextTodo.Application.Common;
using NextTodo.Application.Persistence;
using NextTodo.Domain;

namespace NextTodo.Application.Workspaces;

public sealed class WorkspaceAccessService(IWorkspaceStore workspaces, IProjectStore projects, ITagStore tags)
{
    public async Task<WorkspaceMember> RequireMembershipAsync(
        Guid workspaceId,
        Guid userId,
        CancellationToken cancellationToken = default)
    {
        var membership = await workspaces.FindMembershipAsync(workspaceId, userId, cancellationToken);

        if (membership is not null)
        {
            return membership;
        }

        var workspaceExists = await workspaces.WorkspaceExistsAsync(workspaceId, cancellationToken);

        if (!workspaceExists)
        {
            throw UseCaseException.NotFound("WORKSPACE_NOT_FOUND", BackendMessages.WorkspaceNotFound);
        }

        throw UseCaseException.Forbidden("FORBIDDEN", BackendMessages.WorkspaceAccessDenied);
    }

    public async Task<WorkspaceMember> RequireAdminAsync(
        Guid workspaceId,
        Guid userId,
        CancellationToken cancellationToken = default)
    {
        var membership = await RequireMembershipAsync(workspaceId, userId, cancellationToken);
        if (membership.Role != WorkspaceRole.Admin)
        {
            throw UseCaseException.Forbidden("ADMIN_REQUIRED", BackendMessages.AdminRequired);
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

        var exists = await projects.ProjectExistsAsync(workspaceId, projectId.Value, cancellationToken);

        if (!exists)
        {
            throw UseCaseException.InvalidInput(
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

        var isMember = await workspaces.MemberExistsAsync(workspaceId, assigneeId.Value, cancellationToken);

        if (!isMember)
        {
            throw UseCaseException.InvalidInput(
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

        var validCount = await tags.CountTagsAsync(workspaceId, distinct, cancellationToken);

        if (validCount != distinct.Count)
        {
            throw UseCaseException.InvalidInput(
                "INVALID_REFERENCE",
                BackendMessages.TagsOutsideWorkspace,
                new Dictionary<string, BackendMessage[]> { ["tagIds"] = [BackendMessages.InvalidTagReferences] });
        }

        return distinct;
    }
}
