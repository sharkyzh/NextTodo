using NextTodo.Application.Contracts;
using NextTodo.Domain;

namespace NextTodo.Application.Persistence;

public interface IUserStore
{
    Task<User?> FindUserByEmailAsync(string email, CancellationToken cancellationToken);
    Task<User?> FindUserByUsernameAsync(string username, CancellationToken cancellationToken);
    Task<User?> FindUserAsync(Guid userId, CancellationToken cancellationToken);
    Task<User?> FindUserForUpdateAsync(Guid userId, CancellationToken cancellationToken);
    Task<bool> UserExistsAsync(Guid userId, CancellationToken cancellationToken);
    Task<(int? Version, bool Maintenance)> GetSessionStateAsync(Guid userId, CancellationToken cancellationToken);
    Task<bool> ChangePasswordHashAsync(Guid userId, string oldHash, string newHash, bool revokeSessions, CancellationToken cancellationToken);
    Task<string?> GetUserDisplayNameAsync(Guid userId, CancellationToken cancellationToken);
    Task<string?> GetUserLocaleAsync(Guid userId, CancellationToken cancellationToken);
    void Add(User user);
}

public interface IWorkspaceStore
{
    Task<bool> WorkspaceExistsAsync(Guid workspaceId, CancellationToken cancellationToken);
    Task<bool> InviteCodeExistsAsync(string inviteCode, CancellationToken cancellationToken);
    Task<Workspace?> FindWorkspaceByInviteCodeAsync(string inviteCode, CancellationToken cancellationToken);
    Task<Workspace?> FindWorkspaceForUpdateAsync(Guid workspaceId, CancellationToken cancellationToken);
    Task<List<WorkspaceSummaryDto>> ListUserWorkspacesAsync(Guid userId, CancellationToken cancellationToken);
    Task<WorkspaceMember?> FindMembershipAsync(Guid workspaceId, Guid userId, CancellationToken cancellationToken);
    Task<bool> MemberExistsAsync(Guid workspaceId, Guid userId, CancellationToken cancellationToken);
    Task<WorkspaceMember?> FindMemberForUpdateAsync(Guid workspaceId, Guid userId, CancellationToken cancellationToken, bool includeUser = false);
    Task<List<WorkspaceMember>> ListMembersAsync(Guid workspaceId, CancellationToken cancellationToken);
    Task<int> CountMembersAsync(Guid workspaceId, CancellationToken cancellationToken);
    Task<int> CountAdminsAsync(Guid workspaceId, CancellationToken cancellationToken);
    Task<Dictionary<(Guid WorkspaceId, Guid UserId), string>> GetMemberLocalesAsync(
        IReadOnlyCollection<Guid> workspaceIds, IReadOnlyCollection<Guid> userIds, CancellationToken cancellationToken);
    Task<WorkspaceSummaryCountsDto> GetSummaryCountsAsync(
        Guid workspaceId, Guid userId, DateTime utcNow, DateTime localTomorrowStartUtc, CancellationToken cancellationToken);
    void Add(Workspace workspace);
    void Add(WorkspaceMember member);
    void Remove(WorkspaceMember member);
}
