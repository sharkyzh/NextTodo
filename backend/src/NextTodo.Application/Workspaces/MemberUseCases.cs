using NextTodo.Application.Common;
using NextTodo.Application.Contracts;
using NextTodo.Application.Persistence;
using NextTodo.Domain;

namespace NextTodo.Application.Workspaces;

public sealed class MemberUseCases(
    IWorkspaceStore workspaces,
    ITaskStore tasks,
    INotificationStore notifications,
    WorkspaceAccessService access,
    IUnitOfWork unitOfWork,
    TimeProvider timeProvider)
{
    public async Task<ListResponse<WorkspaceMemberDto>> ListAsync(
        Guid userId,
        Guid wid,
        CancellationToken cancellationToken)
    {
        await access.RequireMembershipAsync(wid, userId, cancellationToken);

        var members = await workspaces.ListMembersAsync(wid, cancellationToken);

        var items = members
            .OrderBy(m => m.Role == WorkspaceRole.Admin ? 0 : 1)
            .ThenBy(m => m.JoinedAt)
            .Select(m => m.ToDto())
            .ToList();

        return new ListResponse<WorkspaceMemberDto>(items);
    }

    public async Task<WorkspaceMemberDto> UpdateRoleAsync(
        Guid actorId,
        Guid wid,
        Guid uid,
        UpdateMemberRoleRequest request,
        CancellationToken cancellationToken)
    {

        if (request.Role is null)
        {
            await access.RequireAdminAsync(wid, actorId, cancellationToken);
            throw UseCaseException.ValidationField("role", BackendMessages.RoleRequired);
        }

        await using var tx = await unitOfWork.BeginWriteAsync(cancellationToken);

        await access.RequireAdminAsync(wid, actorId, cancellationToken);

        var member = await workspaces.FindMemberForUpdateAsync(wid, uid, cancellationToken, includeUser: true)
            ?? throw UseCaseException.NotFound("MEMBER_NOT_FOUND", BackendMessages.MemberNotFound);

        if (member.Role == WorkspaceRole.Admin && request.Role.Value == WorkspaceRole.Member)
        {
            var adminCount = await workspaces.CountAdminsAsync(wid, cancellationToken);

            if (adminCount <= 1)
            {
                throw UseCaseException.Conflict("LAST_ADMIN_CONFLICT", BackendMessages.CannotDemoteLastAdmin);
            }
        }

        member.Role = request.Role.Value;
        await unitOfWork.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        return member.ToDto();
    }

    public async Task RemoveAsync(
        Guid actorId,
        Guid wid,
        Guid uid,
        CancellationToken cancellationToken)
    {
        await using var tx = await unitOfWork.BeginWriteAsync(cancellationToken);

        await access.RequireAdminAsync(wid, actorId, cancellationToken);

        var targetMember = await workspaces.FindMemberForUpdateAsync(wid, uid, cancellationToken)
            ?? throw UseCaseException.NotFound("MEMBER_NOT_FOUND", BackendMessages.MemberNotFound);

        if (targetMember.Role == WorkspaceRole.Admin)
        {
            var adminCount = await workspaces.CountAdminsAsync(wid, cancellationToken);

            if (adminCount <= 1)
            {
                throw UseCaseException.Conflict("LAST_ADMIN_CONFLICT", BackendMessages.CannotRemoveLastAdmin);
            }
        }

        var now = timeProvider.GetUtcNow().UtcDateTime;
        var assignedTasks = await tasks.ListAssignedTasksForUpdateAsync(wid, uid, cancellationToken);

        foreach (var task in assignedTasks)
        {
            task.AssigneeId = null;
            task.UpdatedAt = now;
        }

        await notifications.RemoveMemberNotificationsAsync(wid, uid, cancellationToken);
        workspaces.Remove(targetMember);

        await unitOfWork.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);
    }
}
