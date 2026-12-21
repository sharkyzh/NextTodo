using Microsoft.EntityFrameworkCore;
using NextTodo.Application.Common;
using NextTodo.Application.Persistence;
using NextTodo.Application.Workspaces;

namespace NextTodo.Infrastructure.Persistence;

public sealed record PushChannelDto(Guid Id, string Platform, string Name, string Mode, string TimeZone, Guid? ProjectId,
    bool Enabled, bool Reminder, bool Assignment, bool Mention, bool Comment);

public sealed record SavePushChannel(Guid? Id, string Platform, string Name, string Mode, string TimeZone,
    Guid? ProjectId, bool Enabled, bool Reminder, bool Assignment, bool Mention, bool Comment,
    PushCredentials? Credentials);

public sealed record PushLogDto(string Platform, string Kind, DateTime CreatedAt, string State, int Attempts, string? Failure);

public sealed class PushSettings(NextTodoDbContext db, WorkspaceAccessService access, IUnitOfWork unit,
    PushSender sender, TimeProvider clock)
{
    private async Task<IQueryable<PushChannel>> ChannelsAsync(Guid wid, Guid user, string scope, CancellationToken ct)
    {
        var query = db.Set<PushChannel>().Where(c => c.WorkspaceId == wid);
        if (scope == "team")
        {
            await access.RequireAdminAsync(wid, user, ct);
            return query.Where(c => c.UserId == null);
        }
        if (scope != "personal") throw Invalid();
        await access.RequireMembershipAsync(wid, user, ct);
        return query.Where(c => c.UserId == user);
    }

    private static UseCaseException Invalid() => UseCaseException.InvalidInput("INVALID_PUSH",
        new("请检查渠道名称、平台、时区及消息设置。", "Check the name, platform, time zone and message settings."));

    private static UseCaseException Missing() => UseCaseException.NotFound("PUSH_NOT_FOUND",
        new("渠道不存在，请刷新后重试。", "Channel not found. Refresh and try again."));

    private static PushChannelDto ToDto(PushChannel c) => new(c.Id, c.Platform, c.Name, c.Mode, c.TimeZone, c.ProjectId,
        c.Enabled, c.Reminder, c.Assignment, c.Mention, c.Comment);

    public async Task<List<PushChannelDto>> ListAsync(Guid wid, Guid user, string scope, CancellationToken ct)
    {
        var channels = await ChannelsAsync(wid, user, scope, ct);
        return (await channels.AsNoTracking().ToListAsync(ct)).ConvertAll(ToDto);
    }

    public async Task<PushChannelDto> SaveAsync(Guid wid, Guid user, string scope, SavePushChannel input, CancellationToken ct)
    {
        await using var tx = await unit.BeginWriteAsync(ct);
        var channels = await ChannelsAsync(wid, user, scope, ct);
        if (input.Platform is not ("telegram" or "feishu" or "wecom" or "dingtalk")
            || input.Mode is not ("private" or "brief" or "detail")
            || string.IsNullOrWhiteSpace(input.Name) || input.Name.Length > 60 || input.Name.Any(char.IsControl)
            || input.TimeZone is not { Length: > 0 and <= 128 } || !TimeZoneInfo.TryFindSystemTimeZoneById(input.TimeZone, out _)
            || scope != "team" && input.ProjectId != null)
            throw Invalid();
        await access.ValidateProjectInWorkspaceAsync(wid, input.ProjectId, ct);
        var channel = await channels.SingleOrDefaultAsync(c => c.Platform == input.Platform, ct);
        if (input.Id != null && channel?.Id != input.Id) throw Missing();
        if (channel == null)
        {
            if (input.Credentials == null) throw Invalid();
            channel = new PushChannel { Id = Guid.NewGuid(), Platform = input.Platform, WorkspaceId = wid,
                UserId = scope == "personal" ? user : null };
            db.Add(channel);
        }
        else if (input.Id == null)
            throw UseCaseException.Conflict("PUSH_EXISTS", new("此平台已配置。", "This platform is already configured."));

        if (input.Credentials != null)
        {
            input.Credentials.Validate(channel.Platform, scope == "team");
            channel.Credentials = sender.Protect(channel.Id, input.Credentials);
        }
        // A pending notification must never be redirected to a new destination or gain more detail.
        var cancelAll = input.Credentials != null || input.ProjectId != channel.ProjectId ||
            input.Mode != channel.Mode || !input.Enabled;
        if (input.Id != null)
        {
            await db.Set<PushDelivery>().Where(d => d.ChannelId == channel.Id && d.State == "pending" &&
                (cancelAll || d.Kind == "reminder" && !input.Reminder || d.Kind == "assignment" && !input.Assignment ||
                 d.Kind == "mention" && !input.Mention || d.Kind == "comment" && !input.Comment))
                .ExecuteUpdateAsync(s => s.SetProperty(d => d.State, "skipped"), ct);
        }
        channel.Name = input.Name.Trim();
        channel.ProjectId = input.ProjectId;
        channel.Mode = input.Mode;
        channel.TimeZone = input.TimeZone;
        channel.Enabled = input.Enabled;
        channel.Reminder = input.Reminder;
        channel.Assignment = input.Assignment;
        channel.Mention = input.Mention;
        channel.Comment = input.Comment;
        await unit.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return ToDto(channel);
    }

    public async Task RemoveAsync(Guid wid, Guid user, string scope, Guid id, CancellationToken ct)
    {
        await using var tx = await unit.BeginWriteAsync(ct);
        var channels = await ChannelsAsync(wid, user, scope, ct);
        if (await channels.Where(c => c.Id == id).ExecuteDeleteAsync(ct) == 0) throw Missing();
        await tx.CommitAsync(ct);
    }

    public async Task<List<PushLogDto>> HistoryAsync(Guid wid, Guid user, string scope, CancellationToken ct)
    {
        var channels = await ChannelsAsync(wid, user, scope, ct);
        return await (from d in db.Set<PushDelivery>()
                      join c in channels on d.ChannelId equals c.Id
                      orderby d.CreatedAt descending, d.Id descending
                      select new PushLogDto(c.Platform, d.Kind, d.CreatedAt, d.State, d.Attempts, d.Failure))
            .Take(50).ToListAsync(ct);
    }

    public async Task<PushLogDto> TestAsync(Guid wid, Guid user, string scope, Guid id, CancellationToken ct)
    {
        var channels = await ChannelsAsync(wid, user, scope, ct);
        var channel = await channels.AsNoTracking().SingleOrDefaultAsync(c => c.Id == id, ct) ?? throw Missing();
        var now = clock.GetUtcNow().UtcDateTime;
        if (await db.Set<PushDelivery>().AnyAsync(d => d.ChannelId == id && d.Kind == "test" && d.CreatedAt > now.AddSeconds(-10), ct))
            throw UseCaseException.Conflict("PUSH_TEST_LIMIT", new("请在 10 秒后再测试。", "Wait 10 seconds before testing again."));
        var locale = await db.Users.Where(u => u.Id == user).Select(u => u.Locale).SingleAsync(ct);
        var result = await sender.SendAsync(channel, locale == "en" ? "NextTodo · Test message" : "NextTodo · 推送测试", ct);
        var state = result.Failure == null ? "sent" : "failed";
        await using var tx = await unit.BeginWriteAsync(ct);
        if (!await channels.AnyAsync(c => c.Id == id, ct)) throw Missing();
        db.Add(new PushDelivery { ChannelId = id, EventId = Guid.NewGuid(), Kind = "test", State = state,
            Attempts = 1, CreatedAt = now, NextAttemptAt = now, Failure = result.Failure });
        await unit.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return new PushLogDto(channel.Platform, "test", now, state, 1, result.Failure);
    }
}
