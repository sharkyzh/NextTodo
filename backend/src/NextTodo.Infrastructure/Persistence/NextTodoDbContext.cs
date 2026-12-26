using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;
using NextTodo.Domain;

namespace NextTodo.Infrastructure.Persistence;

public sealed class NextTodoDbContext(DbContextOptions<NextTodoDbContext> options) : DbContext(options)
{
    public DbSet<User> Users => Set<User>();
    public DbSet<SiteConfiguration> SiteConfigurations => Set<SiteConfiguration>();
    public DbSet<SmtpConfiguration> SmtpConfigurations => Set<SmtpConfiguration>();
    public DbSet<AdminEvent> AdminEvents => Set<AdminEvent>();
    public DbSet<InviteUse> InviteUses => Set<InviteUse>();
    public DbSet<Workspace> Workspaces => Set<Workspace>();
    public DbSet<WorkspaceMember> WorkspaceMembers => Set<WorkspaceMember>();
    public DbSet<Project> Projects => Set<Project>();
    public DbSet<Tag> Tags => Set<Tag>();
    public DbSet<TodoTask> Tasks => Set<TodoTask>();
    public DbSet<TaskAttachment> TaskAttachments => Set<TaskAttachment>();
    public DbSet<Subtask> Subtasks => Set<Subtask>();
    public DbSet<TaskTag> TaskTags => Set<TaskTag>();
    public DbSet<Notification> Notifications => Set<Notification>();

    // The dashboard and the delete transaction must agree, including tasks in the trash.
    internal IQueryable<Workspace> EmptySoloWorkspaces => Workspaces.Where(w =>
        w.Members.Any(m => m.UserId == w.CreatedByUserId)
        && !w.Members.Any(m => m.UserId != w.CreatedByUserId)
        && !w.Projects.Any() && !w.Tags.Any()
        && !Tasks.IgnoreQueryFilters().Any(t => t.WorkspaceId == w.Id)
        && !Set<LibraryEntry>().Any(e => e.WorkspaceId == w.Id)
        && !Set<PushChannel>().Any(c => c.WorkspaceId == w.Id)
        && !Users.Any(u => u.InvitedTeamId == w.Id && u.Status == "pending"));

    [DbFunction("nexttodo_contains_ignore_case")]
    public static bool ContainsIgnoreCase(string value, string term)
        => value.Contains(term, StringComparison.OrdinalIgnoreCase);

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Properties<DateTime>().HaveConversion<UtcDateTimeConverter>();
    }

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        WorkspaceLibrary.Configure(modelBuilder);
        TaskCollaboration.Configure(modelBuilder);
        PushQueue.Configure(modelBuilder);
        McpAccessToken.Configure(modelBuilder);

        modelBuilder.Entity<User>(entity =>
        {
            entity.ToTable("Users");
            entity.HasKey(u => u.Id);
            entity.Property(u => u.Email).IsRequired().HasMaxLength(254);
            entity.Property(u => u.Username).HasMaxLength(32).UseCollation("NOCASE");
            entity.Property(u => u.DisplayName).IsRequired().HasMaxLength(100);
            entity.Property(u => u.AvatarColor).IsRequired().HasMaxLength(32);
            entity.Property(u => u.Locale).IsRequired().HasMaxLength(16).HasDefaultValue("zh-CN");
            entity.Property(u => u.ThemeMode).IsRequired().HasMaxLength(16).HasDefaultValue("system");
            entity.Property(u => u.ThemePalette).IsRequired().HasMaxLength(16).HasDefaultValue("indigo");
            entity.Property(u => u.LiquidGlassEnabled).HasDefaultValue(false);
            entity.Property(u => u.TaskDetailsPlacement).IsRequired().HasMaxLength(16).HasDefaultValue("center");
            entity.Property(u => u.TaskDetailsWidth).IsRequired().HasMaxLength(16).HasDefaultValue("wide");
            entity.Property(u => u.ListDensity).IsRequired().HasMaxLength(16).HasDefaultValue("comfortable");
            entity.Property(u => u.DefaultView).IsRequired().HasMaxLength(16).HasDefaultValue("today");
            entity.Property(u => u.PasswordHash).IsRequired();
            entity.Property(u => u.TokenVersion).HasDefaultValue(0);
            entity.HasIndex(u => u.Email).IsUnique();
            entity.HasIndex(u => u.Username).IsUnique();
        });

        modelBuilder.Entity<Workspace>(entity =>
        {
            entity.ToTable("Workspaces");
            entity.HasKey(w => w.Id);
            entity.Property(w => w.Name).IsRequired().HasMaxLength(100);
            entity.Property(w => w.InviteCode).IsRequired().HasMaxLength(16);
            entity.HasIndex(w => w.InviteCode).IsUnique();
            entity.HasOne(w => w.CreatedByUser)
                .WithMany()
                .HasForeignKey(w => w.CreatedByUserId)
                .OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<WorkspaceMember>(entity =>
        {
            entity.ToTable("WorkspaceMembers");
            entity.HasKey(m => new { m.WorkspaceId, m.UserId });
            entity.Property(m => m.Role).HasConversion<string>().HasMaxLength(16);
            entity.HasOne(m => m.Workspace)
                .WithMany(w => w.Members)
                .HasForeignKey(m => m.WorkspaceId)
                .OnDelete(DeleteBehavior.Cascade);
            entity.HasOne(m => m.User)
                .WithMany(u => u.Memberships)
                .HasForeignKey(m => m.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<Project>(entity =>
        {
            entity.ToTable("Projects");
            entity.HasKey(p => p.Id);
            entity.Property(p => p.Name).IsRequired().HasMaxLength(100);
            entity.Property(p => p.Color).IsRequired().HasMaxLength(32);
            entity.Property(p => p.Description).HasMaxLength(500);
            entity.HasIndex(p => new { p.WorkspaceId, p.SortOrder });
            entity.HasOne(p => p.Workspace)
                .WithMany(w => w.Projects)
                .HasForeignKey(p => p.WorkspaceId)
                .OnDelete(DeleteBehavior.Cascade);
            entity.HasOne(p => p.CreatedByUser)
                .WithMany()
                .HasForeignKey(p => p.CreatedByUserId)
                .OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<Tag>(entity =>
        {
            entity.ToTable("Tags");
            entity.HasKey(t => t.Id);
            entity.Property(t => t.Name).IsRequired().HasMaxLength(50);
            entity.Property(t => t.NormalizedName).IsRequired().HasMaxLength(50);
            entity.Property(t => t.Color).IsRequired().HasMaxLength(32);
            entity.HasIndex(t => new { t.WorkspaceId, t.NormalizedName }).IsUnique();
            entity.HasOne(t => t.Workspace)
                .WithMany(w => w.Tags)
                .HasForeignKey(t => t.WorkspaceId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<TodoTask>(entity =>
        {
            entity.ToTable("Tasks");
            entity.HasQueryFilter(t => t.DeletedAt == null);
            entity.HasIndex(t => t.DeletedAt);
            entity.HasKey(t => t.Id);
            entity.Property(t => t.Title).IsRequired().HasMaxLength(200);
            entity.Property(t => t.Description).IsRequired();
            entity.Property(t => t.Status).HasConversion<string>().HasMaxLength(24);
            entity.Property(t => t.Priority).HasConversion<string>().HasMaxLength(24);
            entity.Property(t => t.RecurrenceRule).HasConversion<string>().HasMaxLength(24);

            entity.HasIndex(t => new { t.WorkspaceId, t.Status, t.Position });
            entity.HasIndex(t => new { t.WorkspaceId, t.DueAt });
            entity.HasIndex(t => new { t.RemindAt, t.ReminderSentAt });
            entity.HasIndex(t => new { t.WorkspaceId, t.ProjectId });

            entity.HasOne(t => t.Workspace)
                .WithMany(w => w.Tasks)
                .HasForeignKey(t => t.WorkspaceId)
                .OnDelete(DeleteBehavior.Cascade);
            entity.HasOne(t => t.Project)
                .WithMany(p => p.Tasks)
                .HasForeignKey(t => t.ProjectId)
                .OnDelete(DeleteBehavior.SetNull);
            entity.HasOne(t => t.Assignee)
                .WithMany()
                .HasForeignKey(t => t.AssigneeId)
                .OnDelete(DeleteBehavior.SetNull);
            entity.HasOne(t => t.CreatedByUser)
                .WithMany()
                .HasForeignKey(t => t.CreatedByUserId)
                .OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<TaskAttachment>(entity =>
        {
            entity.ToTable("TaskAttachments");
            entity.HasKey(attachment => attachment.Id);
            entity.Property(attachment => attachment.FileName).IsRequired().HasMaxLength(255);
            entity.Property(attachment => attachment.StoragePath).IsRequired().HasMaxLength(266);
            entity.Property(attachment => attachment.PreviewContentType).HasMaxLength(32);
            entity.HasIndex(attachment => new { attachment.TaskId, attachment.CreatedAt });
            entity.HasOne<TodoTask>().WithMany().HasForeignKey(attachment => attachment.TaskId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<Subtask>(entity =>
        {
            entity.ToTable("Subtasks");
            entity.HasQueryFilter(s => s.Task.DeletedAt == null);
            entity.HasKey(s => s.Id);
            entity.Property(s => s.Title).IsRequired().HasMaxLength(200);
            entity.HasIndex(s => new { s.TaskId, s.Position });
            entity.HasOne(s => s.Task)
                .WithMany(t => t.Subtasks)
                .HasForeignKey(s => s.TaskId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<TaskTag>(entity =>
        {
            entity.ToTable("TaskTags");
            entity.HasQueryFilter(tt => tt.Task.DeletedAt == null);
            entity.HasKey(tt => new { tt.TaskId, tt.TagId });
            entity.HasOne(tt => tt.Task)
                .WithMany(t => t.TaskTags)
                .HasForeignKey(tt => tt.TaskId)
                .OnDelete(DeleteBehavior.Cascade);
            entity.HasOne(tt => tt.Tag)
                .WithMany(t => t.TaskTags)
                .HasForeignKey(tt => tt.TagId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<Notification>(entity =>
        {
            entity.ToTable("Notifications");
            entity.HasKey(n => n.Id);
            entity.Property(n => n.Type).HasConversion<string>().HasMaxLength(32);
            entity.Property(n => n.Title).IsRequired().HasMaxLength(200);
            entity.Property(n => n.Message).IsRequired().HasMaxLength(1000);
            entity.Property(n => n.ActorDisplayName).HasMaxLength(100);
            entity.Property(n => n.TaskTitle).HasMaxLength(200);
            entity.Property(n => n.HasDueAt).IsRequired(false);
            entity.HasIndex(n => new { n.UserId, n.WorkspaceId, n.IsRead });
            entity.HasOne(n => n.Workspace)
                .WithMany(w => w.Notifications)
                .HasForeignKey(n => n.WorkspaceId)
                .OnDelete(DeleteBehavior.Cascade);
            entity.HasOne(n => n.User)
                .WithMany()
                .HasForeignKey(n => n.UserId)
                .OnDelete(DeleteBehavior.Cascade);
            entity.HasOne(n => n.Task)
                .WithMany()
                .HasForeignKey(n => n.TaskId)
                .OnDelete(DeleteBehavior.SetNull);
        });

        modelBuilder.Entity<SmtpConfiguration>(entity =>
        {
            entity.ToTable("SmtpConfigurations");
            entity.HasKey(s => s.Id);
            entity.Property(s => s.Host).IsRequired().HasMaxLength(254);
            entity.Property(s => s.From).IsRequired().HasMaxLength(254);
            entity.Property(s => s.User).HasMaxLength(254);
            entity.Property(s => s.Password).HasMaxLength(512);
        });
    }

    private sealed class UtcDateTimeConverter() : ValueConverter<DateTime, DateTime>(
        v => v.Kind == DateTimeKind.Utc ? v : v.ToUniversalTime(),
        v => DateTime.SpecifyKind(v, DateTimeKind.Utc));
}
