using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using NextTodo.Application.Common;
using NextTodo.Application.Contracts;
using NextTodo.Application.Persistence;
using NextTodo.Domain;

namespace NextTodo.Infrastructure.Persistence;

public sealed class SitePolicy(NextTodoDbContext db, SiteDefaults defaults, TimeProvider clock) : ISitePolicy
{
    public async Task<SiteSettings> ReadAsync(CancellationToken ct)
    {
        var json = await db.SiteConfigurations.Where(s => s.Id == 1).Select(s => s.Json).SingleOrDefaultAsync(ct);
        return json is null ? defaults.Settings : Parse(json);
    }

    internal static SiteSettings Parse(string json) => JsonSerializer.Deserialize<SiteSettings>(json)
        ?? throw new InvalidOperationException("Invalid site configuration.");

    public Task<int> CountCreatedAsync(Guid userId, CancellationToken ct)
        => db.Workspaces.CountAsync(w => w.CreatedByUserId == userId, ct);

    public async Task CheckCreationAsync(Guid userId, SiteSettings settings, CancellationToken ct)
    {
        var limit = await db.Users.Where(u => u.Id == userId).Select(u => u.CreateLimit).SingleAsync(ct)
            ?? settings.CreateLimit;
        if (limit >= 0 && await CountCreatedAsync(userId, ct) >= limit)
            throw UseCaseException.Forbidden("CREATE_LIMIT", new("已达到团队创建上限。", "Team creation limit reached."));
    }

    public async Task CheckInviteAsync(Workspace team, Guid userId, SiteSettings settings, bool registration,
        bool consume, CancellationToken ct)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        if (team.Disabled || team.InviteRevoked || team.InviteExpiresAt <= now
            || team.InviteLimit >= 0 && team.InviteUses >= team.InviteLimit
            || registration && (!team.AllowRegistration || !settings.AllowInvitedRegistration))
            throw UseCaseException.NotFound("INVALID_INVITE_CODE", BackendMessages.InvalidInviteCode);

        var capacity = team.MemberLimit ?? settings.MemberLimit;
        if (capacity >= 0 && await db.WorkspaceMembers.CountAsync(m => m.WorkspaceId == team.Id, ct) >= capacity)
            throw UseCaseException.Conflict("MEMBER_LIMIT", new("团队成员已满。", "Team member limit reached."));
        if (settings.JoinLimit >= 0 && await db.WorkspaceMembers
                .CountAsync(m => m.UserId == userId && m.Workspace.CreatedByUserId != userId, ct) >= settings.JoinLimit)
            throw UseCaseException.Forbidden("JOIN_LIMIT", new("已达到加入团队的上限。", "Team join limit reached."));

        if (!consume) return;
        team.InviteUses++;
        db.InviteUses.Add(new InviteUse { WorkspaceId = team.Id, UserId = userId, At = now });
    }

    internal IQueryable<StorageUsage> Usage =>
        from file in db.TaskAttachments
        // Trash retains files until expiry and must continue consuming the same quota.
        join task in db.Tasks.IgnoreQueryFilters() on file.TaskId equals task.Id
        select new StorageUsage
        {
            UserId = file.UploadedByUserId ?? task.CreatedByUserId,
            WorkspaceId = task.WorkspaceId,
            Bytes = file.SizeBytes
        };

    public async Task<UploadPolicy> GetUploadPolicyAsync(Guid userId, Guid teamId, long bytes, CancellationToken ct)
    {
        var settings = await ReadAsync(ct);
        if (bytes > 0 && !settings.UploadsEnabled)
            throw UseCaseException.Forbidden("UPLOAD_DISABLED", new("已暂停上传附件。", "Uploads are disabled."));
        var personal = await db.Users.Where(u => u.Id == userId).Select(u => u.UserMb).SingleAsync(ct) ?? settings.UserMb;
        var shared = await db.Workspaces.Where(w => w.Id == teamId).Select(w => w.TeamMb).SingleAsync(ct) ?? settings.TeamMb;
        var remaining = long.MaxValue;
        var nearLimit = false;
        async Task MeasureAsync(int limitMb, IQueryable<StorageUsage> files)
        {
            if (limitMb < 0) return;
            var used = await files.SumAsync(x => x.Bytes, ct);
            var capacity = limitMb * 1_000_000L;
            remaining = Math.Min(remaining, capacity - used);
            nearLimit |= used >= capacity * settings.WarningPercent / 100;
        }
        await MeasureAsync(personal, Usage.Where(x => x.UserId == userId));
        await MeasureAsync(shared, Usage.Where(x => x.WorkspaceId == teamId));
        await MeasureAsync(settings.TotalMb, Usage);
        if (bytes > 0 && (bytes > settings.FileMb * 1_000_000L || bytes > remaining))
            throw UseCaseException.Conflict("STORAGE_LIMIT", new("文件大小或存储空间超限。", "File size or storage quota exceeded."));
        return new(settings.UploadsEnabled, settings.FileMb, remaining != long.MaxValue, nearLimit, remaining <= 0);
    }
}

internal sealed class StorageUsage
{
    public Guid UserId { get; init; }
    public Guid WorkspaceId { get; init; }
    public long Bytes { get; init; }
}
