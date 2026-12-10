using Microsoft.EntityFrameworkCore;
using NextTodo.Application.Contracts;
using NextTodo.Domain;

namespace NextTodo.Infrastructure.Persistence;

internal sealed partial class EfNextTodoStore
{
    public Task<bool> WorkspaceExistsAsync(Guid workspaceId, CancellationToken cancellationToken)
        => _db.Workspaces.AsNoTracking().AnyAsync(workspace => workspace.Id == workspaceId, cancellationToken);

    public Task<bool> InviteCodeExistsAsync(string inviteCode, CancellationToken cancellationToken)
        => _db.Workspaces.AsNoTracking().AnyAsync(workspace => workspace.InviteCode == inviteCode, cancellationToken);

    public Task<Workspace?> FindWorkspaceByInviteCodeAsync(string inviteCode, CancellationToken cancellationToken)
        => _db.Workspaces.AsNoTracking().FirstOrDefaultAsync(workspace => workspace.InviteCode == inviteCode, cancellationToken);

    public Task<Workspace?> FindWorkspaceForUpdateAsync(Guid workspaceId, CancellationToken cancellationToken)
        => _db.Workspaces.FirstOrDefaultAsync(workspace => workspace.Id == workspaceId, cancellationToken);

    public Task<WorkspaceMember?> FindMembershipAsync(Guid workspaceId, Guid userId, CancellationToken cancellationToken)
        => _db.WorkspaceMembers.AsNoTracking()
            .FirstOrDefaultAsync(member => member.WorkspaceId == workspaceId && member.UserId == userId, cancellationToken);

    public Task<bool> MemberExistsAsync(Guid workspaceId, Guid userId, CancellationToken cancellationToken)
        => _db.WorkspaceMembers.AsNoTracking()
            .AnyAsync(member => member.WorkspaceId == workspaceId && member.UserId == userId, cancellationToken);

    public Task<WorkspaceMember?> FindMemberForUpdateAsync(
        Guid workspaceId, Guid userId, CancellationToken cancellationToken, bool includeUser = false)
    {
        IQueryable<WorkspaceMember> members = _db.WorkspaceMembers;
        if (includeUser)
        {
            members = members.Include(member => member.User);
        }

        return members.FirstOrDefaultAsync(member => member.WorkspaceId == workspaceId && member.UserId == userId, cancellationToken);
    }

    public Task<List<WorkspaceMember>> ListMembersAsync(Guid workspaceId, CancellationToken cancellationToken)
        => _db.WorkspaceMembers.AsNoTracking().Include(member => member.User)
            .Where(member => member.WorkspaceId == workspaceId)
            .OrderBy(member => member.JoinedAt)
            .ToListAsync(cancellationToken);

    public Task<int> CountMembersAsync(Guid workspaceId, CancellationToken cancellationToken)
        => _db.WorkspaceMembers.AsNoTracking().CountAsync(member => member.WorkspaceId == workspaceId, cancellationToken);

    public Task<int> CountAdminsAsync(Guid workspaceId, CancellationToken cancellationToken)
        => _db.WorkspaceMembers.CountAsync(
            member => member.WorkspaceId == workspaceId && member.Role == WorkspaceRole.Admin, cancellationToken);

    public Task<Dictionary<(Guid WorkspaceId, Guid UserId), string>> GetMemberLocalesAsync(
        IReadOnlyCollection<Guid> workspaceIds, IReadOnlyCollection<Guid> userIds, CancellationToken cancellationToken)
        => _db.WorkspaceMembers.AsNoTracking()
            .Where(member => workspaceIds.Contains(member.WorkspaceId) && userIds.Contains(member.UserId))
            .Select(member => new { member.WorkspaceId, member.UserId, member.User.Locale })
            .ToDictionaryAsync(member => (member.WorkspaceId, member.UserId), member => member.Locale, cancellationToken);

    public async Task<List<WorkspaceSummaryDto>> ListUserWorkspacesAsync(Guid userId, CancellationToken cancellationToken)
    {
        var rows = await _db.WorkspaceMembers
            .AsNoTracking()
            .Where(m => m.UserId == userId)
            .OrderBy(m => m.JoinedAt)
            .Select(m => new
            {
                m.Workspace.Id,
                m.Workspace.Name,
                m.Workspace.InviteCode,
                m.Role,
                MemberCount = m.Workspace.Members.Count,
                m.Workspace.CreatedAt
            })
            .ToListAsync(cancellationToken);

        return rows
            .Select(r => new WorkspaceSummaryDto(
                r.Id,
                r.Name,
                r.Role == WorkspaceRole.Admin ? r.InviteCode : null,
                r.Role,
                r.MemberCount,
                r.CreatedAt))
            .ToList();
    }

    public async Task<WorkspaceSummaryCountsDto> GetSummaryCountsAsync(
        Guid wid, Guid userId, DateTime utcNow, DateTime localTomorrowStartUtc, CancellationToken cancellationToken)
    {
        var workspaceTasks = _db.Tasks
            .AsNoTracking()
            .Where(t => t.WorkspaceId == wid);

        var openTasks = workspaceTasks.Where(t => t.Status != TodoTaskStatus.Done);

        var inboxCount = await openTasks.CountAsync(
            t => t.ProjectId == null,
            cancellationToken);

        var todayCount = await openTasks.CountAsync(
            t => t.DueAt != null && t.DueAt < localTomorrowStartUtc,
            cancellationToken);

        var upcomingCount = await openTasks.CountAsync(
            t => t.DueAt != null && t.DueAt >= localTomorrowStartUtc,
            cancellationToken);

        var allOpenCount = await openTasks.CountAsync(cancellationToken);

        var completedCount = await FilterByArchiveStatus(workspaceTasks, utcNow, archived: false).CountAsync(
            t => t.Status == TodoTaskStatus.Done,
            cancellationToken);

        var overdueCount = await openTasks.CountAsync(
            t => t.DueAt != null && t.DueAt < utcNow,
            cancellationToken);

        var unreadNotificationCount = await _db.Notifications
            .AsNoTracking()
            .CountAsync(
                n => n.WorkspaceId == wid && n.UserId == userId && !n.IsRead,
                cancellationToken);

        return new WorkspaceSummaryCountsDto(
            inboxCount,
            todayCount,
            upcomingCount,
            allOpenCount,
            completedCount,
            overdueCount,
            unreadNotificationCount);
    }

    public void Add(Workspace workspace) => _db.Workspaces.Add(workspace);
    public void Add(WorkspaceMember member) => _db.WorkspaceMembers.Add(member);
    public void Remove(WorkspaceMember member) => _db.WorkspaceMembers.Remove(member);
}
