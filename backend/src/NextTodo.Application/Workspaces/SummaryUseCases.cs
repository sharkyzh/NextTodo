using NextTodo.Application.Common;
using NextTodo.Application.Contracts;
using NextTodo.Application.Persistence;

namespace NextTodo.Application.Workspaces;

public sealed class SummaryUseCases(
    IWorkspaceStore workspaces,
    WorkspaceAccessService access,
    TimeProvider timeProvider)
{
    public async Task<WorkspaceSummaryCountsDto> GetAsync(
        Guid userId,
        Guid wid,
        int? tzOffsetMinutes,
        CancellationToken cancellationToken)
    {
        await access.RequireMembershipAsync(wid, userId, cancellationToken);

        var utcNow = timeProvider.GetUtcNow().UtcDateTime;
        var localTomorrowStartUtc = TimeZoneHelper.GetLocalTomorrowStartUtc(utcNow, tzOffsetMinutes);

        return await workspaces.GetSummaryCountsAsync(wid, userId, utcNow, localTomorrowStartUtc, cancellationToken);
    }
}
