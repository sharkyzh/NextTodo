using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using NextTodo.Application.Common;
using NextTodo.Application.Persistence;
using NextTodo.Application.Workspaces;
using NextTodo.Domain;

namespace NextTodo.Infrastructure.Persistence;

public sealed record PushAppInfo(string Platform, Guid Revision);
public sealed record ConfigurePushApp(string Platform, Guid? Revision, bool Enabled, string? AppId, string? Secret, string? AgentId)
{
    public override string ToString() => "[redacted]";
}
public sealed record StartPushBinding(string Platform, string? Recipient);
public sealed record PushChallengeDto(Guid Id, string? StartUrl, DateTime ExpiresAt, string? BindingCode, string? BotName)
{
    public override string ToString() => "[redacted]";
}
public sealed record PushProof(Guid Id, string? Code)
{
    public override string ToString() => "[redacted]";
}

internal sealed class PushApp
{
    public required string Platform { get; set; }
    public Guid Revision { get; set; }
    public required string Keys { get; set; }
    public long Offset { get; set; }
}

internal sealed class PushChallenge
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid WorkspaceId { get; set; }
    public Guid UserId { get; set; }
    public required string Platform { get; set; }
    public Guid Revision { get; set; }
    public required string Target { get; set; }
    public string? Code { get; set; }
    public DateTime ExpiresAt { get; set; }
    public int Attempts { get; set; }
}

public sealed class PushBindings(NextTodoDbContext db, WorkspaceAccessService access, IUnitOfWork unit,
    AdministrationService admin, IDataProtectionProvider protection, DirectPushClient client, TimeProvider clock)
{
    internal const string SchemaSql = """
        CREATE TABLE IF NOT EXISTS PushApps (
            Platform TEXT PRIMARY KEY NOT NULL, Revision TEXT NOT NULL, Keys TEXT NOT NULL, Offset INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS PushChallenges (
            Id TEXT PRIMARY KEY NOT NULL, WorkspaceId TEXT NOT NULL, UserId TEXT NOT NULL, Platform TEXT NOT NULL,
            Revision TEXT NOT NULL, Target TEXT NOT NULL, Code TEXT, ExpiresAt TEXT NOT NULL, Attempts INTEGER NOT NULL,
            FOREIGN KEY (WorkspaceId, UserId) REFERENCES WorkspaceMembers(WorkspaceId, UserId) ON DELETE CASCADE);
        CREATE UNIQUE INDEX IF NOT EXISTS IX_PushChallenges_WorkspaceId_UserId_Platform
            ON PushChallenges (WorkspaceId, UserId, Platform);
        CREATE INDEX IF NOT EXISTS IX_PushChallenges_ExpiresAt ON PushChallenges (ExpiresAt);
        """;

    internal static void Configure(ModelBuilder model)
    {
        var apps = model.Entity<PushApp>();
        apps.ToTable("PushApps");
        apps.HasKey(a => a.Platform);
        var pending = model.Entity<PushChallenge>();
        pending.ToTable("PushChallenges");
        pending.HasOne<WorkspaceMember>().WithMany().HasForeignKey(p => new { p.WorkspaceId, p.UserId }).OnDelete(DeleteBehavior.Cascade);
        pending.HasIndex(p => new { p.WorkspaceId, p.UserId, p.Platform }).IsUnique();
        pending.HasIndex(p => p.ExpiresAt);
    }

    private DateTime Now => clock.GetUtcNow().UtcDateTime;
    private IDataProtector Protector(string purpose) => protection.CreateProtector("NextTodo.DirectPush." + purpose);
    internal PushAppKeys Keys(PushApp app) =>
        JsonSerializer.Deserialize<PushAppKeys>(Protector("app." + app.Revision).Unprotect(app.Keys))!;
    private static UseCaseException Invalid() => UseCaseException.InvalidInput("PUSH_APP_INVALID",
        new("请检查应用配置或个人账号 ID。", "Check the application settings or personal account ID."));
    private static UseCaseException Expired() => UseCaseException.InvalidInput("PUSH_PROOF_INVALID",
        new("验证无效或已过期，请检查验证码或重新绑定。", "Invalid or expired verification. Check your code or start again."));
    private static UseCaseException Unavailable() => UseCaseException.Conflict("PUSH_APP_UNAVAILABLE",
        new("无法连接推送应用，请检查账号、应用权限及配置。", "Check the account, app permissions and configuration."));

    private async Task RequireRoot(Guid actor, CancellationToken ct)
    {
        if (await admin.RequireAdminAsync(actor, true, ct) != "root")
            throw UseCaseException.Forbidden("ADMIN_REQUIRED", new("需要系统管理员权限。", "Root access required."));
    }

    public async Task<List<PushAppInfo>> AppsAsync(Guid actor, CancellationToken ct)
    {
        await RequireRoot(actor, ct);
        return await EnabledAsync(ct);
    }

    private static UseCaseException AppChanged() => UseCaseException.Conflict("PUSH_APP_CHANGED",
        new("应用已变更，请重新打开设置。", "Reopen settings to load the current app."));

    public async Task TestAppAsync(Guid actor, PushAppInfo input, CancellationToken ct)
    {
        await RequireRoot(actor, ct);
        var app = await db.Set<PushApp>().AsNoTracking().SingleOrDefaultAsync(a => a.Platform == input.Platform, ct);
        if (app == null || app.Revision != input.Revision) throw AppChanged();
        try
        {
            if (!await client.CanAuthenticateAsync(app.Platform, Keys(app), ct)) throw Unavailable();
        }
        catch (CryptographicException) { throw Unavailable(); }
    }

    public async Task ConfigureAsync(Guid actor, ConfigurePushApp input, CancellationToken ct)
    {
        await using var tx = await unit.BeginWriteAsync(ct);
        await RequireRoot(actor, ct);
        if (input.Platform is not ("telegram" or "feishu" or "wecom" or "dingtalk")) throw Invalid();
        var row = await db.Set<PushApp>().SingleOrDefaultAsync(a => a.Platform == input.Platform, ct);
        if (row?.Revision != input.Revision) throw AppChanged();
        if (!input.Enabled)
        {
            if (row == null) throw Invalid();
            db.Remove(row);
        }
        else
        {
            var id = input.Platform == "telegram" ? "" : input.AppId?.Trim() ?? "";
            var secret = input.Secret?.Trim() ?? "";
            var agent = input.Platform is "wecom" or "dingtalk" ? input.AgentId?.Trim() : null;
            if (input.Platform == "telegram")
            {
                if (!Regex.IsMatch(secret, @"\A[0-9]{5,20}:[a-zA-Z0-9_-]{20,128}\z")) throw Invalid();
            }
            else if (!Regex.IsMatch(id, @"\A[a-zA-Z0-9_-]{2,128}\z") ||
                secret.Length is < 6 or > 256 || secret.Any(char.IsControl) ||
                input.Platform == "wecom" && !Regex.IsMatch(agent ?? "", @"\A[1-9][0-9]{0,17}\z") ||
                input.Platform == "dingtalk" && !Regex.IsMatch(agent ?? "", @"\A[a-zA-Z0-9_-]{2,128}\z"))
                throw Invalid();
            if (row == null)
            {
                row = new PushApp { Platform = input.Platform, Keys = "" };
                db.Add(row);
            }
            row.Offset = 0;
            row.Revision = Guid.NewGuid();
            row.Keys = Protector("app." + row.Revision).Protect(JsonSerializer.Serialize(new PushAppKeys(id, secret, agent)));
        }
        await db.Set<PushChallenge>().Where(p => p.Platform == input.Platform).ExecuteDeleteAsync(ct);
        db.AdminEvents.Add(new AdminEvent { ActorId = actor, Action = "settings", Target = "Push · " + input.Platform,
            Detail = input.Enabled ? "configured" : "disabled", At = Now });
        await unit.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }

    internal Task<List<PushAppInfo>> EnabledAsync(CancellationToken ct) =>
        db.Set<PushApp>().Select(a => new PushAppInfo(a.Platform, a.Revision)).ToListAsync(ct);

    public async Task<PushChallengeDto> StartAsync(Guid wid, Guid user, StartPushBinding input, CancellationToken ct)
    {
        await access.RequireMembershipAsync(wid, user, ct);
        var telegram = input.Platform == "telegram";
        var target = input.Recipient?.Trim() ?? "";
        // No lists, @all, departments, group IDs, or user-controlled URLs.
        if (telegram ? target != "" : !Regex.IsMatch(target, @"\A[a-zA-Z0-9_][a-zA-Z0-9_.:-]{0,127}\z") ||
            input.Platform == "feishu" && target.StartsWith("oc_", StringComparison.OrdinalIgnoreCase))
            throw Invalid();
        string code;
        PushApp app;
        PushChallenge pending;
        await using (var tx = await unit.BeginWriteAsync(ct))
        {
            app = await db.Set<PushApp>().AsNoTracking().SingleOrDefaultAsync(a => a.Platform == input.Platform, ct) ?? throw Unavailable();
            var now = Now;
            var requests = db.Set<PushChallenge>();
            await requests.Where(p => p.ExpiresAt <= now).ExecuteDeleteAsync(ct);
            if (await requests.AnyAsync(p => p.UserId == user && p.Platform == input.Platform && p.ExpiresAt > now.AddMinutes(4), ct))
                throw UseCaseException.Conflict("PUSH_BIND_LIMIT", new("请在一分钟后再申请验证。", "Wait one minute before requesting another verification."));
            await requests.Where(p => p.UserId == user && p.WorkspaceId == wid && p.Platform == input.Platform).ExecuteDeleteAsync(ct);
            pending = new PushChallenge { WorkspaceId = wid, UserId = user, Platform = app.Platform, Revision = app.Revision,
                Target = "", ExpiresAt = now.AddMinutes(5) };
            // Allocate a unique Telegram code inside the same write transaction as the challenge.
            var active = telegram ? await TelegramCodesAsync(app.Revision, ct) : [];
            do
            {
                code = RandomNumberGenerator.GetInt32(100000, 1000000).ToString(System.Globalization.CultureInfo.InvariantCulture);
            } while (active.ContainsKey(code));
            pending.Code = Protector("code." + pending.Id).Protect(code);
            if (!telegram) pending.Target = Protector("target." + pending.Id).Protect(target);
            db.Add(pending);
            await unit.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
        }

        string? url = null;
        string? bot = null;
        try
        {
            var keys = Keys(app);
            if (telegram)
            {
                bot = await client.BotNameAsync(keys, ct) ?? throw Unavailable();
                url = $"https://t.me/{bot}?start={pending.Id:N}";
            }
            else
            {
                var english = await db.Users.Where(u => u.Id == user).Select(u => u.Locale == "en").SingleAsync(ct);
                var message = english ? $"NextTodo verification code: {code}. Valid for 5 minutes. Do not share it."
                    : $"NextTodo 绑定验证码 {code}，5 分钟内有效。请勿转发或告知他人。";
                if ((await client.SendAsync(input.Platform, keys, target, message, ct)).Failure != null) throw Unavailable();
            }
        }
        catch (CryptographicException) { throw Unavailable(); }
        return new(pending.Id, url, pending.ExpiresAt, telegram ? code : null, bot);
    }

    private IQueryable<PushChallenge> Pending(Guid wid, Guid user, string platform, Guid id) =>
        db.Set<PushChallenge>().Where(p => p.Id == id && p.UserId == user && p.WorkspaceId == wid &&
            p.Platform == platform && p.Attempts < 5 && p.ExpiresAt > Now);

    public async Task<bool> CheckTelegramAsync(Guid wid, Guid user, Guid id, CancellationToken ct)
    {
        await access.RequireMembershipAsync(wid, user, ct);
        var target = await Pending(wid, user, "telegram", id).Select(p => p.Target).SingleOrDefaultAsync(ct);
        return (target ?? throw Expired()) != "";
    }

    private async Task<Dictionary<string, Guid>> TelegramCodesAsync(Guid revision, CancellationToken ct)
    {
        var rows = await db.Set<PushChallenge>().Where(p => p.Platform == "telegram" && p.Revision == revision &&
            p.Code != null && p.Target == "" && p.Attempts < 5 && p.ExpiresAt > Now)
            .Select(p => new { p.Id, p.Code }).ToListAsync(ct);
        var codes = new Dictionary<string, Guid>();
        foreach (var row in rows)
        {
            try { codes.Add(Protector("code." + row.Id).Unprotect(row.Code!), row.Id); }
            catch (CryptographicException) { /* A challenge with a retired key cannot be used. */ }
        }
        return codes;
    }

    // The bot owns the write transaction. Both entry points consume the same challenge.
    internal async Task<string?> VerifyTelegramAsync(Guid revision, Guid id, string? code, string recipient,
        long? sentAt, CancellationToken ct)
    {
        if (code != null && !(await TelegramCodesAsync(revision, ct)).TryGetValue(code, out id)) return null;
        var pending = await db.Set<PushChallenge>().SingleOrDefaultAsync(p => p.Id == id && p.Platform == "telegram" &&
            p.Revision == revision && p.Target == "" && p.Attempts < 5 && p.ExpiresAt > Now, ct);
        if (pending == null || sentAt < new DateTimeOffset(DateTime.SpecifyKind(pending.ExpiresAt, DateTimeKind.Utc))
            .AddMinutes(-5).ToUnixTimeSeconds()) return null;
        pending.Target = Protector("target." + id).Protect(recipient);
        pending.Code = null;
        await unit.SaveChangesAsync(ct);
        return await db.Users.Where(u => u.Id == pending.UserId).Select(u => u.Locale).SingleAsync(ct);
    }

    // Count guesses separately so a failed channel write cannot roll back the limit.
    internal async Task CountAttemptAsync(Guid wid, Guid user, string platform, PushProof proof, CancellationToken ct)
    {
        await access.RequireMembershipAsync(wid, user, ct);
        if (await Pending(wid, user, platform, proof.Id)
            .ExecuteUpdateAsync(s => s.SetProperty(p => p.Attempts, p => p.Attempts + 1), ct) != 1)
            throw Expired();
    }

    internal async Task<string> ConsumeAsync(PushChannel channel, PushProof proof, CancellationToken ct)
    {
        var now = Now;
        var row = await db.Set<PushChallenge>().SingleOrDefaultAsync(p => p.Id == proof.Id && p.UserId == channel.UserId &&
            p.WorkspaceId == channel.WorkspaceId && p.Platform == channel.Platform && p.ExpiresAt > now, ct);
        if (row == null || row.Target == "" || !await db.Set<PushApp>().AnyAsync(a => a.Revision == row.Revision, ct)) throw Expired();
        try
        {
            if (row.Code != null && Protector("code." + row.Id).Unprotect(row.Code) != proof.Code) throw Expired();
            var recipient = Protector("target." + row.Id).Unprotect(row.Target);
            // Retain only the throttle until expiry so a successful bind cannot bypass the send limit.
            row.Target = "";
            row.Code = null;
            row.Attempts = 5;
            return Prefix(row.Revision) + Protector("channel." + channel.Id + "." + row.Revision).Protect(recipient);
        }
        catch (CryptographicException) { throw Expired(); }
    }

    private static string Prefix(Guid revision) => $"direct:{revision:N}:";
    internal static bool IsDirect(PushChannel channel) => channel.Credentials.StartsWith("direct:", StringComparison.Ordinal);
    internal static bool Matches(PushChannel channel, Guid revision) => channel.Credentials.StartsWith(Prefix(revision), StringComparison.Ordinal);

    private string Recipient(PushChannel channel, Guid revision) =>
        Protector("channel." + channel.Id + "." + revision).Unprotect(channel.Credentials[Prefix(revision).Length..]);

    internal sealed record TelegramLink(PushChannel Channel, string Workspace, string Locale);

    internal async Task<List<TelegramLink>> TelegramLinksAsync(Guid revision, string chat, Guid? id, CancellationToken ct)
    {
        var query = from c in db.Set<PushChannel>().AsNoTracking()
                    join w in db.Workspaces on c.WorkspaceId equals w.Id
                    join u in db.Users on c.UserId equals u.Id
                    where c.Platform == "telegram" && c.UserId != null && !w.Disabled && u.Status == "active"
                        && (id == null || c.Id == id)
                    orderby w.Name, c.Id
                    select new TelegramLink(c, w.Name, u.Locale);
        var links = new List<TelegramLink>();
        foreach (var link in await query.ToListAsync(ct))
        {
            if (!Matches(link.Channel, revision)) continue;
            try
            {
                if (Recipient(link.Channel, revision) == chat) links.Add(link);
            }
            catch (CryptographicException) { /* Unreadable destinations cannot authorize a chat. */ }
        }
        return links;
    }

    internal async Task NotifyTelegramUnlinkedAsync(PushChannel channel, CancellationToken ct)
    {
        var app = await db.Set<PushApp>().AsNoTracking().SingleOrDefaultAsync(a => a.Platform == "telegram", ct);
        if (app == null || !Matches(channel, app.Revision)) return;
        try
        {
            var chat = Recipient(channel, app.Revision);
            var remaining = await TelegramLinksAsync(app.Revision, chat, null, ct);
            var locale = remaining.FirstOrDefault()?.Locale ??
                await db.Users.Where(u => u.Id == channel.UserId).Select(u => u.Locale).SingleOrDefaultAsync(ct);
            await client.SendAsync("telegram", Keys(app), chat, locale == "en" ? "Channel unlinked." : "已解除该渠道的绑定。",
                ct, keyboard: TelegramBot.Keyboard(locale == "en", remaining.Count > 0));
        }
        catch (CryptographicException) { /* Unlinking does not require readable credentials. */ }
    }

    internal async Task<PushResult> SendAsync(PushChannel channel, string message, CancellationToken ct,
        string[][]? keyboard = null, IReadOnlyList<TelegramEntity>? entities = null)
    {
        var app = await db.Set<PushApp>().AsNoTracking().SingleOrDefaultAsync(a => a.Platform == channel.Platform, ct);
        if (app == null || channel.UserId == null || !Matches(channel, app.Revision)) return new("credentials");
        return await client.SendAsync(channel.Platform, Keys(app), Recipient(channel, app.Revision), message, ct,
            keyboard: keyboard, entities: entities);
    }
}
