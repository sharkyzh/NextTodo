using System.Diagnostics;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using NextTodo.Application.Contracts;

namespace NextTodo.Infrastructure.Persistence;

public sealed class AdminDashboard(NextTodoDbContext db, SitePolicy policy, SiteDefaults defaults,
    TimeProvider clock, IConfiguration config, IAdminMail mail)
{
    public async Task<object> ReadAsync(CancellationToken ct)
    {
        var settings = await policy.ReadAsync(ct);
        var people = await db.Users.AsNoTracking().OrderByDescending(u => u.CreatedAt).ToListAsync(ct);
        var groups = await db.Workspaces.AsNoTracking().OrderByDescending(w => w.CreatedAt).ToListAsync(ct);
        var names = groups.ToDictionary(w => w.Id, w => w.Name);
        var members = (await db.WorkspaceMembers.Select(m => new { m.WorkspaceId, m.UserId }).ToListAsync(ct))
            .ToLookup(m => m.WorkspaceId, m => m.UserId);
        var history = (await db.InviteUses.AsNoTracking().OrderByDescending(i => i.Id).ToListAsync(ct))
            .ToLookup(i => i.WorkspaceId, i => new { i.UserId, i.At });
        var counts = await db.Tasks.GroupBy(t => t.WorkspaceId).Select(g => new { Id = g.Key, Count = g.Count() })
            .ToDictionaryAsync(g => g.Id, g => g.Count, ct);
        var usage = await policy.Usage.GroupBy(x => new { x.UserId, x.WorkspaceId })
            .Select(g => new { g.Key.UserId, g.Key.WorkspaceId, Bytes = g.Sum(x => x.Bytes) }).ToListAsync(ct);
        var personal = usage.ToLookup(x => x.UserId);
        var shared = usage.ToLookup(x => x.WorkspaceId);
        var users = people.Select(u => new
        {
            u.Id, u.Email, u.DisplayName, u.Status, Role = defaults.Role(u), u.CreatedAt, u.LastLoginAt, u.ReviewedAt,
            u.Reason, u.Rejection, InvitedTeam = names.GetValueOrDefault(u.InvitedTeamId ?? Guid.Empty),
            u.CreateLimit, u.UserMb, Bytes = personal[u.Id].Sum(x => x.Bytes)
        });
        var teams = groups.Select(w => new
        {
            w.Id, w.Name, OwnerId = w.CreatedByUserId, w.CreatedAt, w.Disabled, w.MemberLimit, w.TeamMb,
            TaskCount = counts.GetValueOrDefault(w.Id), Bytes = shared[w.Id].Sum(x => x.Bytes),
            MemberIds = members[w.Id], w.InviteRevoked, w.InviteExpiresAt, w.InviteUses, w.InviteLimit,
            w.AllowRegistration, InviteHistory = history[w.Id]
        });
        var start = clock.GetUtcNow().UtcDateTime.Date.AddDays(-29);
        var taskDates = (await db.Tasks.Where(t => t.CreatedAt >= start).Select(t => t.CreatedAt).ToListAsync(ct))
            .ToLookup(d => d.Date);
        var registrations = people.ToLookup(u => u.CreatedAt.Date);
        var trend = Enumerable.Range(0, 30).Select(i => start.AddDays(i)).Select(day => new
        {
            Date = day.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture),
            Users = registrations[day].Count(), Tasks = taskDates[day].Count()
        });
        var logs = await db.AdminEvents.OrderByDescending(e => e.Id).Take(500)
            .Select(e => new { e.At, e.ActorId, e.Action, e.Target, e.Detail }).ToListAsync(ct);
        var path = db.Database.GetDbConnection().DataSource;
        var marker = config["SystemAdmin:BackupMarker"];
        using var process = Process.GetCurrentProcess();
        var diagnostics = new
        {
            Version = typeof(AdminDashboard).Assembly.GetName().Version?.ToString(),
            DatabaseInitializer.SchemaVersion,
            UptimeSeconds = (long)(DateTime.UtcNow - process.StartTime.ToUniversalTime()).TotalSeconds,
            DatabaseBytes = File.Exists(path) ? new FileInfo(path).Length : 0,
            AttachmentBytes = usage.Sum(x => x.Bytes),
            MailConfigured = mail.Configured,
            LastBackupAt = File.Exists(marker) ? File.GetLastWriteTimeUtc(marker) : (DateTime?)null,
            Healthy = await db.Database.CanConnectAsync(ct)
        };
        return new { settings, users, teams, logs, trend, diagnostics };
    }
}
