using Microsoft.EntityFrameworkCore;
using NextTodo.Application.Common;
using NextTodo.Application.Persistence;
using NextTodo.Application.Workspaces;

namespace NextTodo.Infrastructure.Persistence;

public sealed record PushChannelDto(Guid Id, string Platform, string Name, string Mode, string TimeZone, Guid? ProjectId,
    bool Enabled, bool Reminder, bool Assignment, bool Mention, bool Comment, string Destination, bool Creation, bool StatusChange,
    Guid[]? ProjectIds, bool Deletion);

public sealed record PersonalPushOverview(List<PushChannelDto> Channels, string[] Platforms);

public sealed record SavePushChannel(Guid? Id, string Platform, string Name, string Mode, string? TimeZone,
    Guid? ProjectId, bool Enabled, bool Reminder, bool Assignment, bool Mention, bool Comment,
    PushCredentials? Credentials, PushProof? Binding = null, bool? Creation = null, bool? StatusChange = null,
    Guid[]? ProjectIds = null, bool? Deletion = null);

public sealed record PushLogDto(string Platform, string Kind, DateTime CreatedAt, string State, int Attempts, string? Failure,
    Guid ChannelId, string ChannelName);

public sealed record PushLogQuery(int Page, int PageSize, Guid? ChannelId = null, string? State = null, string? Kind = null);
public sealed record PushLogPage(IReadOnlyList<PushLogDto> Items, int Total);

public sealed class PushSettings(NextTodoDbContext db, WorkspaceAccessService access, IUnitOfWork unit,
    PushSender sender, TimeProvider clock, PushBindings bindings)
{
    private async Task<IQueryable<PushChannel>> ChannelsAsync(Guid wid, Guid user, string scope, CancellationToken ct)
    {
        var query = db.Set<PushChannel>().Where(c => c.WorkspaceId == wid);
        if (scope == "team")
        {
            await access.RequireAdminAsync(wid, user, ct);
            return query.Where(c => c.UserId == null).Include(c => c.AdditionalProjects);
        }
        if (scope != "personal") throw Invalid();
        await access.RequireMembershipAsync(wid, user, ct);
        return query.Where(c => c.UserId == user);
    }

    private static UseCaseException Invalid() => UseCaseException.InvalidInput("INVALID_PUSH",
        new("请检查渠道名称、平台及消息设置。", "Check the name, platform and message settings."));

    private static UseCaseException Missing() => UseCaseException.NotFound("PUSH_NOT_FOUND",
        new("渠道不存在，请刷新后重试。", "Channel not found. Refresh and try again."));

    private PushChannelDto ToDto(PushChannel c, List<PushAppInfo> apps)
    {
        var destination = c.Platform == "webhook" ? "webhook" : c.UserId != null && c.Platform == "telegram" ? "manual" : "group";
        if (PushBindings.IsDirect(c))
            destination = apps.Any(a => a.Platform == c.Platform && PushBindings.Matches(c, a.Revision)) ? "direct" : "rebind";
        return new(c.Id, c.Platform, c.Name, c.Mode, clock.LocalTimeZone.Id, c.ProjectId,
            c.Enabled, c.Reminder, c.Assignment, c.Mention, c.Comment, destination, c.Creation, c.StatusChange, c.SelectedProjects(), c.Deletion);
    }

    public async Task<PersonalPushOverview> OverviewAsync(Guid wid, Guid user, CancellationToken ct)
    {
        var channels = await ChannelsAsync(wid, user, "personal", ct);
        var apps = await bindings.EnabledAsync(ct);
        var rows = await channels.AsNoTracking().ToListAsync(ct);
        return new(rows.ConvertAll(c => ToDto(c, apps)), apps.Select(a => a.Platform).ToArray());
    }

    public async Task<List<PushChannelDto>> ListAsync(Guid wid, Guid user, string scope, CancellationToken ct)
    {
        var channels = await ChannelsAsync(wid, user, scope, ct);
        var apps = scope == "personal" ? await bindings.EnabledAsync(ct) : [];
        return (await channels.AsNoTracking().ToListAsync(ct)).ConvertAll(c => ToDto(c, apps));
    }

    public async Task<PushChannelDto> SaveAsync(Guid wid, Guid user, string scope, SavePushChannel input, CancellationToken ct)
    {
        var webhook = input.Platform == "webhook";
        if (webhook && scope != "team") throw Invalid();
        if (input.Binding != null)
        {
            if (scope != "personal" || input.Credentials != null) throw Invalid();
            await bindings.CountAttemptAsync(wid, user, input.Platform, input.Binding, ct);
        }
        await using var tx = await unit.BeginWriteAsync(ct);
        var channels = await ChannelsAsync(wid, user, scope, ct);
        // Existing personal destinations may be retained, but changes require verified binding.
        if (scope == "personal" && input.Credentials != null) throw Invalid();
        if (!webhook && input.Platform is not ("telegram" or "feishu" or "wecom" or "dingtalk")
            || input.Mode is not ("private" or "brief" or "detail")
            || string.IsNullOrWhiteSpace(input.Name) || input.Name.Length > 60 || input.Name.Any(char.IsControl)
            || scope != "team" && (input.ProjectId != null || input.ProjectIds != null))
            throw Invalid();
        if (input.ProjectIds is { } ids)
        {
            if (ids.Length == 0 || input.ProjectId != null && ids[0] != input.ProjectId ||
                await db.Projects.CountAsync(p => p.WorkspaceId == wid && ids.Contains(p.Id), ct) != ids.Length)
                throw Invalid();
        }
        else await access.ValidateProjectInWorkspaceAsync(wid, input.ProjectId, ct);
        var channel = await channels.SingleOrDefaultAsync(c => c.Platform == input.Platform && (!webhook || c.Id == input.Id), ct);
        if (input.Id != null && channel?.Id != input.Id) throw Missing();
        if (webhook && await channels.AnyAsync(c => c.Platform == "webhook" && c.Id != input.Id && c.Name == input.Name.Trim(), ct))
            throw UseCaseException.Conflict("WEBHOOK_NAME", new("请为每个 Webhook 使用不同的名称。", "Choose a distinct name for each webhook."));
        if (channel == null)
        {
            if (input.Credentials == null && input.Binding == null) throw Invalid();
            channel = new PushChannel { Id = Guid.NewGuid(), Platform = input.Platform, WorkspaceId = wid,
                UserId = scope == "personal" ? user : null };
            db.Add(channel);
        }
        else if (input.Id == null)
            throw UseCaseException.Conflict("PUSH_EXISTS", new("此平台已配置。", "This platform is already configured."));

        if (input.Binding != null)
            channel.Credentials = await bindings.ConsumeAsync(channel, input.Binding, ct);
        else if (input.Credentials != null)
        {
            sender.ValidateTeam(channel, input.Credentials);
            channel.Credentials = sender.Protect(channel.Id, input.Credentials);
        }
        // Legacy clients echo only the first project when toggling subscriptions.
        var previous = channel.SelectedProjects();
        var selected = input.ProjectIds;
        if (selected == null && input.ProjectId is Guid id)
            selected = id == channel.ProjectId ? previous : [id];
        var scopeChanged = !(selected ?? []).ToHashSet().SetEquals(previous ?? []);
        // A pending notification must never be redirected to a new destination or gain more detail.
        var cancelAll = input.Credentials != null || input.Binding != null || scopeChanged ||
            input.Mode != channel.Mode || !input.Enabled;
        if (input.Id != null)
        {
            await db.Set<PushDelivery>().Where(d => d.ChannelId == channel.Id && d.State == "pending" &&
                (cancelAll || d.Kind == "reminder" && !input.Reminder || d.Kind == "assignment" && !input.Assignment ||
                 d.Kind == "creation" && input.Creation == false ||
                 d.Kind == "statusChange" && input.StatusChange == false ||
                 d.Kind == "deletion" && input.Deletion == false ||
                 d.Kind == "mention" && !input.Mention || d.Kind == "comment" && !input.Comment))
                .ExecuteUpdateAsync(s => s.SetProperty(d => d.State, "skipped").SetProperty(d => d.WebhookPayload, (string?)null), ct);
        }
        channel.Name = input.Name.Trim();
        if (scopeChanged)
        {
            channel.ProjectId = selected?[0];
            var extra = selected?.Skip(1).ToHashSet() ?? [];
            channel.AdditionalProjects.RemoveAll(p => !extra.Contains(p.ProjectId));
            foreach (var projectId in extra.Except(channel.AdditionalProjects.Select(p => p.ProjectId)))
                channel.AdditionalProjects.Add(new PushChannelProject { ProjectId = projectId });
        }
        channel.Mode = input.Mode;
        channel.TimeZone = clock.LocalTimeZone.Id;
        channel.Enabled = input.Enabled;
        channel.Reminder = input.Reminder;
        channel.Creation = input.Creation ?? channel.Creation;
        channel.StatusChange = input.StatusChange ?? channel.StatusChange;
        channel.Deletion = input.Deletion ?? channel.Deletion;
        channel.Assignment = input.Assignment;
        channel.Mention = input.Mention;
        channel.Comment = input.Comment;
        await unit.SaveChangesAsync(ct);
        var result = ToDto(channel, PushBindings.IsDirect(channel) ? await bindings.EnabledAsync(ct) : []);
        await tx.CommitAsync(ct);
        if (input.Binding != null && channel.Platform == "telegram")
        {
            var locale = await db.Users.Where(u => u.Id == user).Select(u => u.Locale).SingleAsync(ct);
            await sender.SendAsync(channel, locale == "en" ? "NextTodo personal notifications linked successfully."
                : "NextTodo 个人推送绑定成功。", ct, TelegramBot.Keyboard(locale == "en", linked: true));
        }
        return result;
    }

    public async Task RemoveAsync(Guid wid, Guid user, string scope, Guid id, CancellationToken ct)
    {
        await using var tx = await unit.BeginWriteAsync(ct);
        var channels = await ChannelsAsync(wid, user, scope, ct);
        var telegram = scope == "personal"
            ? await channels.AsNoTracking().SingleOrDefaultAsync(c => c.Id == id && c.Platform == "telegram", ct)
            : null;
        if (await channels.Where(c => c.Id == id).ExecuteDeleteAsync(ct) == 0) throw Missing();
        await tx.CommitAsync(ct);
        if (telegram != null && PushBindings.IsDirect(telegram))
            await bindings.NotifyTelegramUnlinkedAsync(telegram, ct);
    }

    private static IQueryable<PushLogDto> HistoryQuery(IQueryable<PushChannel> channels, IQueryable<PushDelivery> deliveries)
        => from d in deliveries
           join c in channels on d.ChannelId equals c.Id
           orderby d.CreatedAt descending, d.Id descending
           select new PushLogDto(c.Platform, d.Kind, d.CreatedAt, d.State, d.Attempts, d.Failure, c.Id, c.Name);

    public async Task<List<PushLogDto>> HistoryAsync(Guid wid, Guid user, string scope, CancellationToken ct)
    {
        var channels = await ChannelsAsync(wid, user, scope, ct);
        return await HistoryQuery(channels, db.Set<PushDelivery>()).Take(50).ToListAsync(ct);
    }

    public async Task<PushLogPage> SearchHistoryAsync(Guid wid, Guid user, string scope, PushLogQuery request, CancellationToken ct)
    {
        var channels = await ChannelsAsync(wid, user, scope, ct);
        if (request.Page < 1 || request.PageSize is < 1 or > 500 ||
            (long)(request.Page - 1) * request.PageSize > int.MaxValue || request.ChannelId == Guid.Empty ||
            request.State is not (null or "pending" or "sent" or "failed" or "skipped") ||
            request.Kind is not (null or "reminder" or "creation" or "statusChange" or "deletion" or "assignment" or "mention" or "comment" or "test"))
            throw UseCaseException.InvalidInput("INVALID_REQUEST", BackendMessages.InvalidValue);

        var cutoff = clock.GetUtcNow().UtcDateTime.AddDays(-30);
        var deliveries = db.Set<PushDelivery>().Where(d => d.CreatedAt >= cutoff);
        if (request.ChannelId is { } channelId) deliveries = deliveries.Where(d => d.ChannelId == channelId);
        if (request.State is { } state) deliveries = deliveries.Where(d => d.State == state);
        if (request.Kind is { } kind) deliveries = deliveries.Where(d => d.Kind == kind);

        var logs = HistoryQuery(channels, deliveries);
        var total = await logs.CountAsync(ct);
        var items = await logs.Skip((request.Page - 1) * request.PageSize).Take(request.PageSize).ToListAsync(ct);
        return new PushLogPage(items, total);
    }

    public async Task<PushLogDto> TestAsync(Guid wid, Guid user, string scope, Guid id, CancellationToken ct)
    {
        var channels = await ChannelsAsync(wid, user, scope, ct);
        var channel = await channels.AsNoTracking().SingleOrDefaultAsync(c => c.Id == id, ct) ?? throw Missing();
        return await TestChannelAsync(channel, user, ct);
    }

    internal async Task<PushLogDto> TestChannelAsync(PushChannel channel, Guid user, CancellationToken ct)
    {
        var id = channel.Id;
        var now = clock.GetUtcNow().UtcDateTime;
        if (await db.Set<PushDelivery>().AnyAsync(d => d.ChannelId == id && d.Kind == "test" && d.CreatedAt > now.AddSeconds(-10), ct))
            throw UseCaseException.Conflict("PUSH_TEST_LIMIT", new("请在 10 秒后再测试。", "Wait 10 seconds before testing again."));
        var delivery = new PushDelivery { ChannelId = id, EventId = Guid.NewGuid(), Kind = "test",
            Attempts = 1, CreatedAt = now, NextAttemptAt = now };
        PushResult result;
        if (channel.Platform == "webhook")
        {
            delivery.WebhookPayload = WebhookPayload.Test(channel.WorkspaceId, delivery.EventId, now);
            result = await sender.SendWebhookAsync(channel, delivery, ct);
            delivery.WebhookPayload = null;
        }
        else
        {
            var locale = await db.Users.Where(u => u.Id == user).Select(u => u.Locale).SingleAsync(ct);
            result = await sender.SendAsync(channel, locale == "en" ? "NextTodo · Test message" : "NextTodo · 推送测试", ct);
        }
        var state = result.Failure == null ? "sent" : "failed";
        await using var tx = await unit.BeginWriteAsync(ct);
        if (!await db.Set<PushChannel>().AnyAsync(c => c.Id == id && c.Credentials == channel.Credentials, ct)) throw Missing();
        delivery.State = state;
        delivery.Failure = result.Failure;
        db.Add(delivery);
        await unit.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return new PushLogDto(channel.Platform, "test", now, state, 1, result.Failure, id, channel.Name);
    }
}
