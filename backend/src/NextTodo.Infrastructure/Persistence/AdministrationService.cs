using System.ComponentModel.DataAnnotations;
using System.Net.Mail;
using System.Security.Cryptography;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;
using NextTodo.Application.Accounts;
using NextTodo.Application.Common;
using NextTodo.Application.Contracts;
using NextTodo.Application.Persistence;
using NextTodo.Application.Workspaces;
using NextTodo.Domain;
using NextTodo.Infrastructure.Security;

namespace NextTodo.Infrastructure.Persistence;

public sealed class AdministrationService(NextTodoDbContext db, IUnitOfWork unit, AccountUseCases accounts,
    SiteDefaults defaults, SitePolicy policy, InviteCodeGenerator codes, IAccountPasswordHasher hasher,
    IAdminMail mail, ISmtpSecretProtector secrets, TimeProvider clock)
{
    private static readonly EmailAddressAttribute EmailValidator = new();
    private static readonly JsonSerializerOptions AuditJson = new()
    {
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.SnakeCaseLower) }
    };
    private static readonly JsonSerializerOptions AuditTextJson = new()
    {
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping
    };

    private DateTime Now => clock.GetUtcNow().UtcDateTime;
    private static UseCaseException Invalid() => UseCaseException.InvalidInput("INVALID_REQUEST", BackendMessages.InvalidValue);
    private static UseCaseException Denied() => UseCaseException.Forbidden("ADMIN_REQUIRED", BackendMessages.PermissionDenied);
    private static UseCaseException MailUnavailable() => UseCaseException.Conflict("MAIL_UNAVAILABLE",
        new("邮件服务不可用，请检查 SMTP 设置。", "Mail service unavailable. Check SMTP settings."));

    private async Task<User> RequireActiveUserAsync(Guid actor, CancellationToken ct)
        => await db.Users.AsNoTracking().SingleOrDefaultAsync(u => u.Id == actor && u.Status == "active", ct)
            ?? throw Denied();

    public async Task<string> RequireAdminAsync(Guid actor, bool write, CancellationToken ct)
    {
        var role = defaults.Role(await RequireActiveUserAsync(actor, ct));
        if (role is "root" or "operator" || (!write && role == "auditor")) return role;
        throw Denied();
    }

    private void Log(Guid actor, string action, string target, string detail)
        => db.AdminEvents.Add(new AdminEvent { ActorId = actor, Action = action, Target = target, Detail = detail, At = Now });

    private static string Changes<T>(T before, T after)
    {
        static string Format(string name, JsonElement value)
            => name is "LoginNotice" or "Banner" or "Popup"
                ? JsonSerializer.Serialize(value.GetString() ?? "", AuditTextJson)
                : value.ToString();

        var old = JsonSerializer.SerializeToElement(before, AuditJson);
        return string.Join(" · ", JsonSerializer.SerializeToElement(after, AuditJson).EnumerateObject()
            .Where(p => !JsonElement.DeepEquals(old.GetProperty(p.Name), p.Value))
            .Select(p => $"{p.Name} {Format(p.Name, old.GetProperty(p.Name))} → {Format(p.Name, p.Value)}"));
    }

    public async Task SettingsAsync(Guid actor, SiteSettings input, CancellationToken ct)
    {
        await using var tx = await unit.BeginWriteAsync(ct);
        if (await RequireAdminAsync(actor, true, ct) != "root") throw Denied();
        input.Validate();
        if (input.EmailNotifications && !mail.Configured) throw MailUnavailable();
        var before = await policy.ReadAsync(ct);
        var row = await db.SiteConfigurations.SingleOrDefaultAsync(s => s.Id == 1, ct);
        if (row is null)
        {
            row = new SiteConfiguration();
            db.SiteConfigurations.Add(row);
        }
        row.Json = JsonSerializer.Serialize(input);
        Log(actor, "settings", "NextTodo", Changes(before, input));
        await unit.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }

    public async Task TestMailAsync(Guid actor, AdminTestMailRequest input, CancellationToken ct)
    {
        var actorUser = await RequireActiveUserAsync(actor, ct);
        if (defaults.Role(actorUser) != "root") throw Denied();

        if (input?.To is not { } raw || raw.Any(char.IsControl)) throw Invalid();
        var to = raw.Trim();
        if (to.Length is 0 or > 254 || to.Contains(',') || to.Contains(';')
            || !EmailValidator.IsValid(to) || !MailAddress.TryCreate(to, out var parsed)
            || !string.Equals(parsed.Address, to, StringComparison.OrdinalIgnoreCase)) throw Invalid();
        if (!mail.Configured) throw MailUnavailable();

        var en = actorUser.Locale == "en";
        var sent = await mail.SendAsync(to, en ? "NextTodo SMTP test" : "NextTodo 邮件服务测试",
            en ? "This is a test email from NextTodo Administration. Your SMTP settings are working."
               : "这是一封来自 NextTodo 系统管理的测试邮件，说明当前 SMTP 配置工作正常。", ct);

        // Only hold the write lock for the audit, even if the request was cancelled during delivery.
        await using var tx = await unit.BeginWriteAsync(CancellationToken.None);
        Log(actor, sent ? "mail.test" : "mail.failed", to, sent ? "" : "test");
        await unit.SaveChangesAsync(CancellationToken.None);
        await tx.CommitAsync(CancellationToken.None);
        if (!sent) throw MailUnavailable();
    }

    public async Task SmtpAsync(Guid actor, AdminSmtpRequest input, CancellationToken ct)
    {
        await using var tx = await unit.BeginWriteAsync(ct);
        if (await RequireAdminAsync(actor, true, ct) != "root") throw Denied();
        if (input?.Host is not { } rawHost || input.From is not { } rawFrom || input.Port is not { } port)
            throw Invalid();
        var host = rawHost.Trim();
        var from = rawFrom.Trim();
        var user = input.User?.Trim();
        if (host.Length is 0 or > 254 || port is < 1 or > 65535
            || !MailAddress.TryCreate(from, out var parsedFrom) || from.Length > 254
            || !string.Equals(parsedFrom.Address, from, StringComparison.OrdinalIgnoreCase)
            || user?.Length > 254 || input.Password?.Length > 512)
            throw Invalid();

        var row = await db.SmtpConfigurations.SingleOrDefaultAsync(s => s.Id == 1, ct);
        if (row is null)
        {
            row = new SmtpConfiguration();
            db.SmtpConfigurations.Add(row);
        }
        var before = new { row.Host, row.Port, row.From, row.User, PasswordConfigured = row.Password is not null };
        row.Host = host;
        row.Port = port;
        row.From = from;
        row.User = string.IsNullOrEmpty(user) ? null : user;
        if (input.Password is not null) row.Password = secrets.Protect(input.Password);
        var after = new { row.Host, row.Port, row.From, row.User, PasswordConfigured = row.Password is not null };
        Log(actor, "smtp", "NextTodo", Changes(before, after));
        await unit.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }

    public async Task ReviewAsync(Guid actor, ReviewRequest input, CancellationToken ct)
    {
        var recipients = new List<User>();
        await using (var tx = await unit.BeginWriteAsync(ct))
        {
            await RequireAdminAsync(actor, true, ct);
            if (input.Ids is not { Length: > 0 and <= 100 } || input.Reason?.Length > 500
                || input.Ids.Distinct().Count() != input.Ids.Length) throw Invalid();
            var settings = await policy.ReadAsync(ct);
            foreach (var id in input.Ids)
            {
                var user = await db.Users.SingleOrDefaultAsync(u => u.Id == id, ct);
                if (user is null || user.Status != "pending" || defaults.Role(user) != "none")
                    throw UseCaseException.Conflict("NOT_PENDING", new("申请状态已变更，请刷新。", "Application is no longer pending."));
                user.ReviewedAt = Now;
                if (input.Approve)
                    await accounts.ActivateAsync(user, settings, ct);
                else
                {
                    user.Status = "rejected";
                    user.Rejection = input.Reason?.Trim() ?? "";
                    user.PendingInviteHash = null;
                }
                Log(actor, input.Approve ? "review.approve" : "review.reject", user.Id.ToString(),
                    $"pending → {user.Status} {user.Rejection}".Trim());
                // Later applications in this batch must see prior invite and membership usage.
                await unit.SaveChangesAsync(ct);
                if (settings.EmailNotifications) recipients.Add(user);
            }
            await tx.CommitAsync(ct);
        }

        // Mail failure cannot undo a committed review.
        foreach (var user in recipients)
        {
            var en = user.Locale == "en";
            var body = input.Approve
                ? (en ? "Your registration was approved. You can now sign in." : "注册申请已通过，现在可以登录。")
                : (en ? $"Your registration was declined. {user.Rejection}" : $"注册申请未通过。{user.Rejection}");
            if (!await mail.SendAsync(user.Email, en ? "NextTodo registration" : "NextTodo 注册审核", body, CancellationToken.None))
            {
                Log(actor, "mail.failed", user.Id.ToString(), "review");
                await unit.SaveChangesAsync(CancellationToken.None);
            }
        }
    }

    public async Task UserAsync(Guid actor, AdminUserRequest input, CancellationToken ct)
    {
        string? resetCode = null;
        User user;
        await using (var tx = await unit.BeginWriteAsync(ct))
        {
            var role = await RequireAdminAsync(actor, true, ct);
            user = await db.Users.SingleOrDefaultAsync(u => u.Id == input.Id, ct) ?? throw Invalid();
            if (actor == input.Id || defaults.Roots.Contains(input.Id)
                || (input.Action != "role" && role != "root" && user.AdminRole != "none")) throw Denied();
            var previous = UserState(user);
            switch (input.Action)
            {
                case "delete":
                    if (role != "root" || defaults.Role(user) == "root") throw Denied();
                    await DeleteUserAsync(user, input.DeleteTeamId, ct);
                    if (input.DeleteTeamId is Guid teamId) Log(actor, "team.delete", teamId.ToString(), "");
                    break;
                case "disable" when user.Status == "active":
                    user.Status = "disabled";
                    user.TokenVersion++;
                    user.ResetHash = null;
                    user.ResetExpiresAt = null;
                    break;
                case "enable" when user.Status == "disabled":
                    user.Status = "active";
                    break;
                case "logout" when user.Status == "active":
                    user.TokenVersion++;
                    break;
                case "quota":
                    SiteSettings.ValidateLimit(input.CreateLimit);
                    SiteSettings.ValidateLimit(input.UserMb);
                    user.CreateLimit = input.CreateLimit;
                    user.UserMb = input.UserMb;
                    break;
                case "role":
                    if (role != "root") throw Denied();
                    if (input.Role is not ("operator" or "auditor" or "none") || user.Status != "active") throw Invalid();
                    user.AdminRole = input.Role;
                    user.TokenVersion++;
                    user.ResetHash = null;
                    user.ResetExpiresAt = null;
                    break;
                case "reset" when user.Status == "active":
                    if (role != "root") throw Denied();
                    if (!mail.Configured) throw MailUnavailable();
                    resetCode = Convert.ToHexString(RandomNumberGenerator.GetBytes(16));
                    user.ResetHash = AccountUseCases.HashCodeValue(resetCode);
                    user.ResetExpiresAt = Now.AddMinutes(15);
                    break;
                case "password" when user.Status == "active":
                    if (role != "root") throw Denied();
                    if (input.Password is not { Length: >= 8 and <= 128 })
                        throw UseCaseException.ValidationField("password", BackendMessages.InvalidPasswordLength);
                    user.PasswordHash = hasher.HashPassword(user, input.Password);
                    user.ResetHash = null;
                    user.ResetExpiresAt = null;
                    user.TokenVersion++;
                    break;
                default:
                    throw Invalid();
            }
            Log(actor, "user." + input.Action, user.Id.ToString(), Changes(previous, UserState(user)));
            await unit.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
        }
        if (resetCode is not null)
        {
            var en = user.Locale == "en";
            if (!await mail.SendAsync(user.Email, en ? "NextTodo password reset" : "NextTodo 密码重置",
                en ? $"Your single-use code expires in 15 minutes. {resetCode}" : $"一次性重置码 15 分钟内有效。{resetCode}", ct))
            {
                await using var tx = await unit.BeginWriteAsync(CancellationToken.None);
                await db.Users.Where(u => u.Id == user.Id && u.ResetHash == user.ResetHash)
                    .ExecuteUpdateAsync(s => s.SetProperty(u => u.ResetHash, (string?)null)
                        .SetProperty(u => u.ResetExpiresAt, (DateTime?)null), CancellationToken.None);
                Log(actor, "mail.failed", user.Id.ToString(), "reset");
                await unit.SaveChangesAsync(CancellationToken.None);
                await tx.CommitAsync(CancellationToken.None);
                throw MailUnavailable();
            }
        }
    }

    private async Task DeleteUserAsync(User user, Guid? deleteTeamId, CancellationToken ct)
    {
        var id = user.Id;
        if (await db.Workspaces.AnyAsync(w => w.CreatedByUserId == id && w.Id != deleteTeamId, ct))
            throw UseCaseException.Conflict("USER_OWNS_TEAM",
                new("该用户仍拥有未确认删除的团队，请刷新或先移交团队。",
                    "This user owns a team outside the confirmed deletion. Refresh or transfer ownership first."));
        if (deleteTeamId is Guid teamId)
        {
            var team = await db.EmptySoloWorkspaces.SingleOrDefaultAsync(w => w.Id == teamId && w.CreatedByUserId == id, ct)
                ?? throw UseCaseException.Conflict("TEAM_NOT_EMPTY_OR_CHANGED",
                    new("团队已变更或不再是单人空团队，请刷新后重试。",
                        "The team has changed or is no longer an empty one-person team. Refresh and try again."));
            db.Workspaces.Remove(team);
        }
        if (await db.Projects.AnyAsync(p => p.CreatedByUserId == id, ct)
            || await db.Tasks.IgnoreQueryFilters().AnyAsync(t => t.CreatedByUserId == id, ct))
            throw UseCaseException.Conflict("USER_HAS_CONTENT",
                new("该用户创建的项目或任务仍存在（含回收站），无法永久删除账号。",
                    "This user still has projects or tasks they created, including tasks in the trash."));
        if (await db.WorkspaceMembers.AnyAsync(m => m.WorkspaceId != deleteTeamId && m.UserId == id && m.Role == WorkspaceRole.Admin
            && !db.WorkspaceMembers.Any(other => other.WorkspaceId == m.WorkspaceId
                && other.UserId != id && other.Role == WorkspaceRole.Admin), ct))
            throw UseCaseException.Conflict("LAST_ADMIN_CONFLICT", BackendMessages.CannotRemoveLastAdmin);

        await db.Tasks.IgnoreQueryFilters().Where(t => t.AssigneeId == id)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.AssigneeId, (Guid?)null)
                .SetProperty(t => t.EmailReminder, false)
                .SetProperty(t => t.UpdatedAt, Now), ct);
        db.Users.Remove(user);
    }

    private static object UserState(User user)
        => new { user.Status, user.AdminRole, user.CreateLimit, user.UserMb, user.TokenVersion, user.ResetExpiresAt };

    public async Task ResetAsync(ResetRequest input, CancellationToken ct)
    {
        if (input.Email is not { Length: > 0 and <= 254 } || input.Code is not { Length: 32 }
            || input.Password is not { Length: >= 8 and <= 128 }) throw Invalid();
        var email = input.Email.Trim().ToLowerInvariant();
        var code = input.Code.ToUpperInvariant();
        var hash = AccountUseCases.HashCodeValue(code);
        await using var tx = await unit.BeginWriteAsync(ct);
        var user = await db.Users.SingleOrDefaultAsync(u => u.Email == email, ct);
        if (user is null || user.Status != "active") throw Invalid();
        var initializing = user is { Email: "admin", Username: "admin", AdminRole: "root",
            TokenVersion: 0, LastLoginAt: null, ResetExpiresAt: null }
            && user.ResetHash == AdminInitialization.HashPrefix + hash;
        if (initializing)
        {
            if (input.Password.Equals(code, StringComparison.OrdinalIgnoreCase)) throw Invalid();
        }
        else if (user.ResetHash != hash || user.ResetExpiresAt is null
            || user.ResetExpiresAt <= Now || defaults.Role(user) != "none") throw Invalid();
        user.PasswordHash = hasher.HashPassword(user, input.Password);
        user.ResetHash = null;
        user.ResetExpiresAt = null;
        user.TokenVersion++;
        Log(user.Id, "user.password", user.Id.ToString(), "");
        await unit.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        if (initializing) AdminInitialization.RemoveIfUnchanged(db.Database.GetDbConnection().DataSource, code);
    }

    private static object TeamState(Workspace team) => new
    {
        team.CreatedByUserId, team.Disabled, team.MemberLimit, team.TeamMb, team.InviteRevoked,
        team.InviteExpiresAt, team.InviteLimit, team.InviteUses, team.AllowRegistration
    };

    public async Task TeamAsync(Guid actor, AdminTeamRequest input, CancellationToken ct)
    {
        await using var tx = await unit.BeginWriteAsync(ct);
        await RequireAdminAsync(actor, true, ct);
        var team = await db.Workspaces.SingleOrDefaultAsync(w => w.Id == input.Id, ct) ?? throw Invalid();
        var previous = TeamState(team);
        var settings = await policy.ReadAsync(ct);
        switch (input.Action)
        {
            case "disable":
                team.Disabled = true;
                break;
            case "enable":
                team.Disabled = false;
                break;
            case "transfer" when input.OwnerId is Guid next && next != team.CreatedByUserId:
                var member = await db.WorkspaceMembers.SingleOrDefaultAsync(m => m.WorkspaceId == team.Id
                    && m.UserId == next && m.User.Status == "active", ct) ?? throw Invalid();
                await policy.CheckCreationAsync(next, settings, ct);
                member.Role = WorkspaceRole.Admin;
                team.CreatedByUserId = next;
                break;
            case "quota":
                SiteSettings.ValidateLimit(input.MemberLimit, true);
                SiteSettings.ValidateLimit(input.TeamMb);
                team.MemberLimit = input.MemberLimit;
                team.TeamMb = input.TeamMb;
                break;
            case "revoke":
                team.InviteRevoked = true;
                break;
            case "rotate":
                settings.ApplyInvite(team, Now, input.InviteDays, input.InviteUses);
                team.InviteCode = await codes.GenerateUniqueAsync(ct);
                break;
            case "registration" when input.AllowRegistration is bool allow:
                team.AllowRegistration = allow;
                break;
            default:
                throw Invalid();
        }
        Log(actor, "team." + input.Action, team.Id.ToString(), Changes(previous, TeamState(team)));
        await unit.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }
}
