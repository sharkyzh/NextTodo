using Microsoft.EntityFrameworkCore;
using NextTodo.Domain;

namespace NextTodo.Infrastructure.Persistence;

internal sealed class PushChannel
{
    public Guid Id { get; set; }
    public Guid WorkspaceId { get; set; }
    public Guid? UserId { get; set; } // Null means a workspace-managed destination.
    public Guid? ProjectId { get; set; }
    public required string Platform { get; set; }
    public string Name { get; set; } = "";
    public string Credentials { get; set; } = "";
    public string Mode { get; set; } = "private";
    public string TimeZone { get; set; } = "UTC";
    public bool Enabled { get; set; }
    public bool Reminder { get; set; }
    public bool Assignment { get; set; }
    public bool Mention { get; set; }
    public bool Comment { get; set; }

    public bool Subscribes(string kind) => Enabled && kind switch
    {
        "reminder" => Reminder, "assignment" => Assignment,
        "mention" => Mention, "comment" => Comment, _ => false
    };
}

internal sealed class PushDelivery
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid ChannelId { get; set; }
    public Guid EventId { get; set; }
    public Guid? TaskId { get; set; }
    public Guid? RecipientId { get; set; }
    public required string Kind { get; set; }
    public string State { get; set; } = "pending";
    public int Attempts { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime NextAttemptAt { get; set; }
    public string? Failure { get; set; }
}

internal sealed record PushEvent(Guid Id, Guid WorkspaceId, Guid TaskId, Guid? ProjectId,
    DateTime At, string TeamKind, IReadOnlyDictionary<Guid, string> Personal);

internal static class PushQueue
{
    public const string SchemaSql = """
        CREATE TABLE IF NOT EXISTS PushChannels (
            Id TEXT PRIMARY KEY NOT NULL, WorkspaceId TEXT NOT NULL REFERENCES Workspaces(Id) ON DELETE CASCADE,
            UserId TEXT, ProjectId TEXT REFERENCES Projects(Id) ON DELETE CASCADE,
            Platform TEXT NOT NULL, Name TEXT NOT NULL, Credentials TEXT NOT NULL, Mode TEXT NOT NULL,
            TimeZone TEXT NOT NULL, Enabled INTEGER NOT NULL, Reminder INTEGER NOT NULL,
            Assignment INTEGER NOT NULL, Mention INTEGER NOT NULL, Comment INTEGER NOT NULL,
            FOREIGN KEY (WorkspaceId, UserId) REFERENCES WorkspaceMembers(WorkspaceId, UserId) ON DELETE CASCADE);
        CREATE UNIQUE INDEX IF NOT EXISTS IX_PushChannels_WorkspaceId_UserId_Platform
            ON PushChannels (WorkspaceId, UserId, Platform);
        CREATE UNIQUE INDEX IF NOT EXISTS IX_PushChannels_WorkspaceId_Platform
            ON PushChannels (WorkspaceId, Platform) WHERE UserId IS NULL;
        CREATE INDEX IF NOT EXISTS IX_PushChannels_ProjectId ON PushChannels (ProjectId);
        CREATE TABLE IF NOT EXISTS PushDeliveries (
            Id TEXT PRIMARY KEY NOT NULL, ChannelId TEXT NOT NULL REFERENCES PushChannels(Id) ON DELETE CASCADE,
            EventId TEXT NOT NULL, TaskId TEXT, RecipientId TEXT, Kind TEXT NOT NULL,
            State TEXT NOT NULL, Attempts INTEGER NOT NULL, CreatedAt TEXT NOT NULL, NextAttemptAt TEXT NOT NULL, Failure TEXT);
        CREATE UNIQUE INDEX IF NOT EXISTS IX_PushDeliveries_ChannelId_EventId ON PushDeliveries (ChannelId, EventId);
        CREATE INDEX IF NOT EXISTS IX_PushDeliveries_State_NextAttemptAt ON PushDeliveries (State, NextAttemptAt);
        CREATE INDEX IF NOT EXISTS IX_PushDeliveries_CreatedAt ON PushDeliveries (CreatedAt);
        """;

    public static void Configure(ModelBuilder model)
    {
        PushBindings.Configure(model);
        var channels = model.Entity<PushChannel>();
        channels.ToTable("PushChannels");
        channels.HasOne<Workspace>().WithMany().HasForeignKey(c => c.WorkspaceId).OnDelete(DeleteBehavior.Cascade);
        channels.HasOne<WorkspaceMember>().WithMany().HasForeignKey(c => new { c.WorkspaceId, c.UserId }).OnDelete(DeleteBehavior.Cascade);
        channels.HasOne<Project>().WithMany().HasForeignKey(c => c.ProjectId).OnDelete(DeleteBehavior.Cascade);
        channels.HasIndex(c => new { c.WorkspaceId, c.UserId, c.Platform }).IsUnique();
        channels.HasIndex(c => new { c.WorkspaceId, c.Platform }).IsUnique().HasFilter("UserId IS NULL");
        var deliveries = model.Entity<PushDelivery>();
        deliveries.ToTable("PushDeliveries");
        deliveries.HasOne<PushChannel>().WithMany().HasForeignKey(d => d.ChannelId).OnDelete(DeleteBehavior.Cascade);
        deliveries.HasIndex(d => new { d.ChannelId, d.EventId }).IsUnique();
        deliveries.HasIndex(d => new { d.State, d.NextAttemptAt });
        deliveries.HasIndex(d => d.CreatedAt);
    }

    // Called inside the same transaction as the originating task or comment.
    public static async Task EnqueueAsync(NextTodoDbContext db, List<PushEvent> events, CancellationToken ct)
    {
        if (events.Count == 0) return;
        var workspaces = events.Select(e => e.WorkspaceId).Distinct().ToArray();
        var users = events.SelectMany(e => e.Personal.Keys).Distinct().ToArray();
        var channels = await db.Set<PushChannel>().AsNoTracking()
            .Where(c => c.Enabled && workspaces.Contains(c.WorkspaceId) &&
                (c.UserId == null || users.Contains(c.UserId.Value))).ToListAsync(ct);
        foreach (var item in events)
        foreach (var channel in channels)
        {
            if (channel.WorkspaceId != item.WorkspaceId ||
                channel.ProjectId != null && channel.ProjectId != item.ProjectId) continue;
            var kind = channel.UserId is Guid user ? item.Personal.GetValueOrDefault(user) : item.TeamKind;
            if (kind == null || !channel.Subscribes(kind)) continue;
            db.Add(new PushDelivery
            {
                ChannelId = channel.Id, EventId = item.Id, TaskId = item.TaskId, Kind = kind,
                RecipientId = kind is "assignment" or "reminder" ? item.Personal.Keys.Single() : channel.UserId,
                CreatedAt = item.At, NextAttemptAt = item.At
            });
        }
    }
}
