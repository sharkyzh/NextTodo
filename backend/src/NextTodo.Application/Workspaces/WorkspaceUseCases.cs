using NextTodo.Application.Common;
using NextTodo.Application.Contracts;
using NextTodo.Application.Persistence;
using NextTodo.Domain;

namespace NextTodo.Application.Workspaces;

public sealed class WorkspaceUseCases(
    IWorkspaceStore workspaces,
    ISitePolicy policy,
    WorkspaceAccessService access,
    InviteCodeGenerator inviteCodeGenerator,
    IUnitOfWork unitOfWork,
    TimeProvider timeProvider)
{
    public async Task<ListResponse<WorkspaceSummaryDto>> ListAsync(
        Guid userId,
        CancellationToken cancellationToken)
    {
        var items = await workspaces.ListUserWorkspacesAsync(userId, cancellationToken);
        return new ListResponse<WorkspaceSummaryDto>(items);
    }

    public async Task<WorkspaceSummaryDto> CreateAsync(
        Guid userId,
        CreateWorkspaceRequest request,
        CancellationToken cancellationToken)
    {
        var name = request.Name?.Trim() ?? string.Empty;
        if (string.IsNullOrWhiteSpace(name) || name.Length > 100)
        {
            throw UseCaseException.ValidationField("name", BackendMessages.InvalidWorkspaceName);
        }

        var now = timeProvider.GetUtcNow().UtcDateTime;

        await using var tx = await unitOfWork.BeginWriteAsync(cancellationToken);

        var settings = await policy.ReadAsync(cancellationToken);
        await policy.CheckCreationAsync(userId, settings, cancellationToken);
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

        settings.ApplyInvite(workspace, now);
        workspaces.Add(workspace);
        workspaces.Add(membership);
        await unitOfWork.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        return workspace.ToSummaryDto(WorkspaceRole.Admin, memberCount: 1);
    }

    public async Task<WorkspaceSummaryDto> UpdateAsync(
        Guid userId,
        Guid wid,
        UpdateWorkspaceRequest request,
        CancellationToken cancellationToken)
    {
        var membership = await access.RequireAdminAsync(wid, userId, cancellationToken);

        var name = request.Name?.Trim() ?? string.Empty;
        if (string.IsNullOrWhiteSpace(name) || name.Length > 100)
        {
            throw UseCaseException.ValidationField("name", BackendMessages.InvalidWorkspaceName);
        }

        var workspace = await workspaces.FindWorkspaceForUpdateAsync(wid, cancellationToken)
            ?? throw UseCaseException.NotFound("WORKSPACE_NOT_FOUND", BackendMessages.WorkspaceNotFound);

        workspace.Name = name;
        await unitOfWork.SaveChangesAsync(cancellationToken);

        var memberCount = await workspaces.CountMembersAsync(wid, cancellationToken);

        return workspace.ToSummaryDto(membership.Role, memberCount);
    }

    public async Task<InvitePreviewResponse> PreviewInviteAsync(
        Guid? userId, JoinWorkspaceRequest request, CancellationToken cancellationToken)
    {
        var code = request.InviteCode?.Trim().ToUpperInvariant();
        if (string.IsNullOrEmpty(code) || code.Length > 64)
            throw UseCaseException.ValidationField("inviteCode", BackendMessages.InviteCodeRequired);

        var team = await workspaces.FindWorkspaceByInviteCodeAsync(code, cancellationToken);
        if (team is null || team.Disabled)
            throw UseCaseException.NotFound("INVALID_INVITE_CODE", BackendMessages.InvalidInviteCode);

        if (userId is Guid id && await workspaces.FindMembershipAsync(team.Id, id, cancellationToken) is not null)
            return new(team.Name, false, false, team.Id);

        var settings = await policy.ReadAsync(cancellationToken);
        await policy.CheckInviteAsync(team, userId ?? Guid.Empty, settings, registration: false, consume: false, cancellationToken);
        var canRegister = !settings.Maintenance && settings.RegistrationMode != RegistrationMode.Disabled
            && settings.AllowInvitedRegistration && team.AllowRegistration;
        return new(team.Name, canRegister, canRegister && settings.NeedsReview(invited: true), null);
    }

    public async Task<WorkspaceSummaryDto> JoinAsync(
        Guid userId,
        JoinWorkspaceRequest request,
        CancellationToken cancellationToken)
    {
        var inviteCode = request.InviteCode?.Trim().ToUpperInvariant() ?? string.Empty;
        if (string.IsNullOrWhiteSpace(inviteCode))
        {
            throw UseCaseException.ValidationField("inviteCode", BackendMessages.InviteCodeRequired);
        }

        Workspace? workspace = null;
        WorkspaceRole role;
        int memberCount;

        try
        {
            await using var tx = await unitOfWork.BeginWriteAsync(cancellationToken);

            workspace = await workspaces.FindWorkspaceByInviteCodeAsync(inviteCode, cancellationToken);

            if (workspace is null)
            {
                throw UseCaseException.NotFound("INVALID_INVITE_CODE", BackendMessages.InvalidInviteCode);
            }

            var existingMembership = await workspaces.FindMembershipAsync(workspace.Id, userId, cancellationToken);

            if (existingMembership is not null)
            {
                role = existingMembership.Role;
            }
            else
            {
                role = WorkspaceRole.Member;
                await policy.CheckInviteAsync(workspace, userId, await policy.ReadAsync(cancellationToken),
                    registration: false, consume: true, cancellationToken);
                workspaces.Add(new WorkspaceMember
                {
                    WorkspaceId = workspace.Id,
                    UserId = userId,
                    Role = role,
                    JoinedAt = timeProvider.GetUtcNow().UtcDateTime
                });
                await unitOfWork.SaveChangesAsync(cancellationToken);
            }

            memberCount = await workspaces.CountMembersAsync(workspace.Id, cancellationToken);

            await tx.CommitAsync(cancellationToken);
        }
        catch (StoreConstraintException)
        {

            if (workspace is not null)
            {
                var concurrentMembership = await workspaces.FindMembershipAsync(workspace.Id, userId, cancellationToken);

                if (concurrentMembership is not null)
                {
                    var concurrentMemberCount = await workspaces.CountMembersAsync(workspace.Id, cancellationToken);

                    return workspace.ToSummaryDto(concurrentMembership.Role, concurrentMemberCount);
                }
            }

            throw;
        }

        return workspace.ToSummaryDto(role, memberCount);
    }

    public async Task<RegenerateInviteCodeResponse> RegenerateInviteCodeAsync(
        Guid userId,
        Guid wid,
        CancellationToken cancellationToken)
    {
        await using var tx = await unitOfWork.BeginWriteAsync(cancellationToken);

        await access.RequireAdminAsync(wid, userId, cancellationToken);

        var workspace = await workspaces.FindWorkspaceForUpdateAsync(wid, cancellationToken)
            ?? throw UseCaseException.NotFound("WORKSPACE_NOT_FOUND", BackendMessages.WorkspaceNotFound);

        string nextCode;
        do
        {
            nextCode = await inviteCodeGenerator.GenerateUniqueAsync(cancellationToken);
        }
        while (string.Equals(nextCode, workspace.InviteCode, StringComparison.Ordinal));

        if (workspace.InviteRevoked)
            throw UseCaseException.Forbidden("INVITE_REVOKED", new("系统管理员已停用邀请。", "Invitations were revoked by the site administrator."));
        workspace.InviteCode = nextCode;
        (await policy.ReadAsync(cancellationToken)).ApplyInvite(workspace, timeProvider.GetUtcNow().UtcDateTime);
        await unitOfWork.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        return new RegenerateInviteCodeResponse(nextCode);
    }
}
