using System.Diagnostics;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using NextTodo.Application.Contracts;

namespace NextTodo.Infrastructure.Persistence;

public sealed class AdminDashboard(NextTodoDbContext db, SitePolicy policy, SiteDefaults defaults,
    TimeProvider clock, IConfiguration config, IAdminMail mail)
{
    public async Task<AdminSnapshotDto> ReadAsync(CancellationToken ct)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        var settings = await policy.ReadAsync(ct);
        var people = await db.Users.AsNoTracking().OrderByDescending(u => u.CreatedAt).ToListAsync(ct);
        var groups = await db.Workspaces.AsNoTracking().OrderByDescending(w => w.CreatedAt).ToListAsync(ct);
        var names = groups.ToDictionary(w => w.Id, w => w.Name);
        var members = (await db.WorkspaceMembers.AsNoTracking().Select(m => new { m.WorkspaceId, m.UserId }).ToListAsync(ct))
            .ToLookup(m => m.WorkspaceId, m => m.UserId);
        var history = await db.InviteUses.AsNoTracking().GroupBy(i => i.WorkspaceId)
            .Select(g => new
            {
                WorkspaceId = g.Key,
                Entries = g.OrderByDescending(i => i.Id).Take(50)
                    .Select(i => new AdminInviteUseDto(i.UserId, i.At)).ToList()
            }).ToDictionaryAsync(g => g.WorkspaceId, g => g.Entries, ct);
        var counts = await db.Tasks.GroupBy(t => t.WorkspaceId).Select(g => new { Id = g.Key, Count = g.Count() })
            .ToDictionaryAsync(g => g.Id, g => g.Count, ct);
        var usage = await policy.Usage.GroupBy(x => new { x.UserId, x.WorkspaceId })
            .Select(g => new { g.Key.UserId, g.Key.WorkspaceId, Bytes = g.Sum(x => x.Bytes) }).ToListAsync(ct);
        var personal = usage.ToLookup(x => x.UserId);
        var shared = usage.ToLookup(x => x.WorkspaceId);
        var users = people.Select(u => new AdminUserDto(
            u.Id, u.Email, u.DisplayName, u.AvatarColor, u.Status, defaults.Role(u), u.CreatedAt, u.LastLoginAt,
            u.ReviewedAt, u.Reason, u.Rejection, names.GetValueOrDefault(u.InvitedTeamId ?? Guid.Empty),
            u.CreateLimit, u.UserMb, personal[u.Id].Sum(x => x.Bytes))).ToList();
        var teams = groups.Select(w => new AdminTeamDto(
            w.Id, w.Name, w.CreatedByUserId, w.CreatedAt, w.Disabled, w.MemberLimit, w.TeamMb,
            counts.GetValueOrDefault(w.Id), shared[w.Id].Sum(x => x.Bytes), members[w.Id].ToList(),
            w.InviteRevoked, w.InviteExpiresAt, w.InviteUses, w.InviteLimit, w.AllowRegistration,
            history.GetValueOrDefault(w.Id) ?? [])).ToList();
        var start = now.Date.AddDays(-29);
        var end = now.Date.AddDays(1);
        var taskCounts = await db.Tasks.Where(t => t.CreatedAt >= start && t.CreatedAt < end)
            .GroupBy(t => t.CreatedAt.Date).Select(g => new { Date = g.Key, Count = g.Count() })
            .ToDictionaryAsync(g => g.Date, g => g.Count, ct);
        var registrations = people.ToLookup(u => u.CreatedAt.Date);
        var trend = Enumerable.Range(0, 30).Select(i => start.AddDays(i)).Select(day => new AdminTrendPointDto(
            day.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture),
            registrations[day].Count(), taskCounts.GetValueOrDefault(day))).ToList();
        var logs = await db.AdminEvents.AsNoTracking().OrderByDescending(e => e.Id).Take(500)
            .Select(e => new AdminLogDto(e.At, e.ActorId, e.Action, e.Target, e.Detail)).ToListAsync(ct);
        var path = db.Database.GetDbConnection().DataSource;
        var fileBacked = !string.IsNullOrWhiteSpace(path) && !string.Equals(path, ":memory:", StringComparison.OrdinalIgnoreCase);
        var marker = config["SystemAdmin:BackupMarker"];
        using var process = Process.GetCurrentProcess();
        var diagnostics = new AdminDiagnosticsDto(
            Version: typeof(AdminDashboard).Assembly.GetName().Version?.ToString() ?? "",
            SchemaVersion: DatabaseInitializer.SchemaVersion,
            UptimeSeconds: Math.Max(0L, (long)(now - process.StartTime.ToUniversalTime()).TotalSeconds),
            DatabaseBytes: fileBacked ? FileBytes(path) : 0,
            DatabaseWalBytes: fileBacked ? FileBytes(path + "-wal") + FileBytes(path + "-shm") : 0,
            AttachmentBytes: usage.Sum(x => x.Bytes),
            MailConfigured: mail.Configured,
            LastBackupAt: File.Exists(marker) ? File.GetLastWriteTimeUtc(marker) : null,
            Healthy: await db.Database.CanConnectAsync(ct),
            GeneratedAt: now,
            TotalLogsCount: await db.AdminEvents.AsNoTracking().CountAsync(ct));
        var smtp = await mail.ReadConfigurationAsync(db, ct);
        var smtpDto = smtp is null
            ? new AdminSmtpDto(null, 587, null, null, false)
            : new AdminSmtpDto(smtp.Host, smtp.Port, smtp.From, smtp.User, smtp.Password is not null);
        return new(settings, users, teams, logs, trend, diagnostics, smtpDto);
    }

    private static long FileBytes(string path)
    {
        try
        {
            return File.Exists(path) ? new FileInfo(path).Length : 0;
        }
        catch (IOException)
        {
            // SQLite can remove a sidecar between the existence and length checks.
            return 0;
        }
    }
}
