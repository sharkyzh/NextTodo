using Microsoft.EntityFrameworkCore;
using NextTodo.Domain;

namespace NextTodo.Infrastructure.Persistence;

internal sealed class PushChannel
{
    public Guid Id { get; set; }
    public Guid WorkspaceId { get; set; }
    public Guid? UserId { get; set; } // Null means a workspace-managed destination.
    public Guid? ProjectId { get; set; }
    // Keep the first project in the original FK. Null still means all projects.
    public List<PushChannelProject> AdditionalProjects { get; } = [];

    public Guid[]? SelectedProjects() => ProjectId is Guid first
        ? [first, .. AdditionalProjects.Select(p => p.ProjectId)] : null;

    public bool IncludesProject(Guid? id) =>
        ProjectId == null || ProjectId == id || AdditionalProjects.Any(p => p.ProjectId == id);

    public required string Platform { get; set; }
    public string Name { get; set; } = "";
    public string Credentials { get; set; } = "";
    public string Mode { get; set; } = "private";
    public string TimeZone { get; set; } = "UTC";
    public bool Enabled { get; set; }
    public bool Reminder { get; set; }
    public bool Creation { get; set; }
    public bool StatusChange { get; set; }
    public bool Deletion { get; set; }
    public bool Assignment { get; set; }
    public bool Mention { get; set; }
    public bool Comment { get; set; }

    public bool Subscribes(string kind) => Enabled && kind switch
    {
        "reminder" => Reminder, "creation" => Creation, "statusChange" => StatusChange,
        "deletion" => Deletion, "assignment" => Assignment,
        "mention" => Mention, "comment" => Comment, _ => false
    };
}

internal sealed class PushChannelProject
{
    public Guid ChannelId { get; set; }
    public Guid ProjectId { get; set; }
}

internal sealed class PushDelivery
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid ChannelId { get; set; }
    public Guid EventId { get; set; }
    public Guid? TaskId { get; set; }
    public Guid? RecipientId { get; set; }
    public required string Kind { get; set; }
    public TodoTaskStatus? PreviousStatus { get; set; }
    public TodoTaskStatus? NewStatus { get; set; }
    public string? WebhookPayload { get; set; }
    public string State { get; set; } = "pending";
    public int Attempts { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime NextAttemptAt { get; set; }
    public string? Failure { get; set; }
}

internal sealed record PushEvent(Guid Id, Guid WorkspaceId, Guid TaskId, Guid? ProjectId,
    DateTime At, string TeamKind, IReadOnlyDictionary<Guid, string> Personal,
    TodoTaskStatus? PreviousStatus = null, TodoTaskStatus? NewStatus = null);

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

    // Promote a remaining project before the original FK cascades. Deleting the last
    // project still removes the channel, never turning a restricted scope into all.
    public const string ProjectScopeSql = """
        CREATE TABLE IF NOT EXISTS PushChannelProjects (
            ChannelId TEXT NOT NULL REFERENCES PushChannels(Id) ON DELETE CASCADE,
            ProjectId TEXT NOT NULL REFERENCES Projects(Id) ON DELETE CASCADE,
            PRIMARY KEY (ChannelId, ProjectId));
        CREATE INDEX IF NOT EXISTS IX_PushChannelProjects_ProjectId ON PushChannelProjects(ProjectId);
        CREATE TRIGGER IF NOT EXISTS PromotePushChannelProject BEFORE DELETE ON Projects
        BEGIN
            UPDATE PushChannels SET ProjectId = (
                SELECT MIN(ProjectId) FROM PushChannelProjects WHERE ChannelId = PushChannels.Id)
            WHERE ProjectId = OLD.Id AND EXISTS (
                SELECT 1 FROM PushChannelProjects WHERE ChannelId = PushChannels.Id);
            DELETE FROM PushChannelProjects WHERE (ChannelId, ProjectId) IN (
                SELECT Id, ProjectId FROM PushChannels WHERE WorkspaceId = OLD.WorkspaceId);
        END;
        """;

    public static void Configure(ModelBuilder model)
    {
        PushBindings.Configure(model);
        var channels = model.Entity<PushChannel>();
        channels.ToTable("PushChannels");
        channels.Property(c => c.Creation).HasDefaultValue(false);
        channels.Property(c => c.StatusChange).HasDefaultValue(false);
        channels.Property(c => c.Deletion).HasDefaultValue(false);
        channels.HasOne<Workspace>().WithMany().HasForeignKey(c => c.WorkspaceId).OnDelete(DeleteBehavior.Cascade);
        channels.HasOne<WorkspaceMember>().WithMany().HasForeignKey(c => new { c.WorkspaceId, c.UserId }).OnDelete(DeleteBehavior.Cascade);
        channels.HasOne<Project>().WithMany().HasForeignKey(c => c.ProjectId).OnDelete(DeleteBehavior.Cascade);
        channels.HasIndex(c => new { c.WorkspaceId, c.UserId, c.Platform }).IsUnique();
        channels.HasIndex(c => new { c.WorkspaceId, c.Platform }).IsUnique().HasFilter("UserId IS NULL AND Platform <> 'webhook'");
        var extra = model.Entity<PushChannelProject>();
        extra.ToTable("PushChannelProjects");
        extra.HasKey(p => new { p.ChannelId, p.ProjectId });
        extra.HasOne<PushChannel>().WithMany(c => c.AdditionalProjects).HasForeignKey(p => p.ChannelId).OnDelete(DeleteBehavior.Cascade);
        extra.HasOne<Project>().WithMany().HasForeignKey(p => p.ProjectId).OnDelete(DeleteBehavior.Cascade);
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
        var channels = await db.Set<PushChannel>().AsNoTracking().Include(c => c.AdditionalProjects)
            .Where(c => c.Enabled && workspaces.Contains(c.WorkspaceId) &&
                (c.UserId == null || users.Contains(c.UserId.Value))).ToListAsync(ct);
        foreach (var item in events)
        {
            // Creation uses the task ID for legacy notifications. Keep it out of private Webhook payloads.
            var webhookEventId = item.TeamKind == "creation" ? Guid.NewGuid() : item.Id;
            Dictionary<string, string>? snapshots = null;
            foreach (var channel in channels)
            {
                if (channel.WorkspaceId != item.WorkspaceId || !channel.IncludesProject(item.ProjectId)) continue;
                var kind = channel.UserId is Guid user ? item.Personal.GetValueOrDefault(user) : item.TeamKind;
                if (kind == null || !channel.Subscribes(kind)) continue;
                string? payload = null;
                if (channel.Platform == "webhook")
                {
                    if (channel.UserId != null) continue;
                    snapshots ??= [];
                    if (!snapshots.TryGetValue(channel.Mode, out payload))
                        snapshots[channel.Mode] = payload = await WebhookPayload.CreateAsync(db, item, webhookEventId, channel.Mode, ct);
                }
                db.Add(new PushDelivery
                {
                    ChannelId = channel.Id, EventId = payload == null ? item.Id : webhookEventId, TaskId = item.TaskId, Kind = kind,
                    WebhookPayload = payload,
                    PreviousStatus = item.PreviousStatus, NewStatus = item.NewStatus,
                    RecipientId = kind is "assignment" or "reminder" ? item.Personal.Keys.Single() : channel.UserId,
                    CreatedAt = item.At, NextAttemptAt = item.At
                });
            }
        }
    }
}
