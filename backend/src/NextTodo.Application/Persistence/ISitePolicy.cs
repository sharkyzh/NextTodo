using NextTodo.Application.Contracts;
using NextTodo.Domain;

namespace NextTodo.Application.Persistence;

public interface ISitePolicy
{
    Task<SiteSettings> ReadAsync(CancellationToken ct);
    Task<int> CountCreatedAsync(Guid userId, CancellationToken ct);
    Task CheckCreationAsync(Guid userId, SiteSettings settings, CancellationToken ct);
    Task CheckInviteAsync(Workspace team, Guid userId, SiteSettings settings, bool registration, bool consume, CancellationToken ct);
    Task<UploadPolicy> GetUploadPolicyAsync(Guid userId, Guid teamId, long bytes, CancellationToken ct);
}
