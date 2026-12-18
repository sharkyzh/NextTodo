namespace NextTodo.Domain;

public sealed class User
{
    public Guid Id { get; set; }
    public string Email { get; set; } = string.Empty;
    public string? Username { get; set; }
    public string DisplayName { get; set; } = string.Empty;
    public string AvatarColor { get; set; } = "#4F46E5";
    public string Locale { get; set; } = "zh-CN";
    public string ThemeMode { get; set; } = "system";
    public string ThemePalette { get; set; } = "indigo";
    public bool LiquidGlassEnabled { get; set; }
    public string TaskDetailsPlacement { get; set; } = "center";
    public string TaskDetailsWidth { get; set; } = "wide";
    public string ListDensity { get; set; } = "comfortable";
    public string DefaultView { get; set; } = "today";
    public string PasswordHash { get; set; } = string.Empty;
    public int TokenVersion { get; set; }
    public string Status { get; set; } = "active";
    public string AdminRole { get; set; } = "none";
    public DateTime? LastLoginAt { get; set; }
    public DateTime? ReviewedAt { get; set; }
    public string Reason { get; set; } = "";
    public string Rejection { get; set; } = "";
    public Guid? InvitedTeamId { get; set; }
    public string? PendingInviteHash { get; set; }
    public int? CreateLimit { get; set; }
    public int? UserMb { get; set; }
    public string? ResetHash { get; set; }
    public DateTime? ResetExpiresAt { get; set; }
    public DateTime CreatedAt { get; set; }

    public ICollection<WorkspaceMember> Memberships { get; set; } = [];
}

public sealed class Workspace
{
    public Guid Id { get; set; }
    public string Name { get; set; } = string.Empty;
    public string InviteCode { get; set; } = string.Empty;
    public bool Disabled { get; set; }
    public int? MemberLimit { get; set; }
    public int? TeamMb { get; set; }
    public bool InviteRevoked { get; set; }
    public DateTime? InviteExpiresAt { get; set; }
    public int InviteUses { get; set; }
    public int InviteLimit { get; set; } = -1;
    public bool AllowRegistration { get; set; } = true;
    public Guid CreatedByUserId { get; set; }
    public DateTime CreatedAt { get; set; }

    public User? CreatedByUser { get; set; }
    public ICollection<WorkspaceMember> Members { get; set; } = [];
    public ICollection<Project> Projects { get; set; } = [];
    public ICollection<Tag> Tags { get; set; } = [];
    public ICollection<TodoTask> Tasks { get; set; } = [];
    public ICollection<Notification> Notifications { get; set; } = [];
}

public sealed class WorkspaceMember
{
    public Guid WorkspaceId { get; set; }
    public Guid UserId { get; set; }
    public WorkspaceRole Role { get; set; }
    public DateTime JoinedAt { get; set; }

    public Workspace Workspace { get; set; } = null!;
    public User User { get; set; } = null!;
}

public sealed class Project
{
    public Guid Id { get; set; }
    public Guid WorkspaceId { get; set; }
    public string Name { get; set; } = string.Empty;
    public string Color { get; set; } = "#4F46E5";
    public string? Description { get; set; }
    public int SortOrder { get; set; }
    public bool IsArchived { get; set; }
    public Guid CreatedByUserId { get; set; }
    public DateTime CreatedAt { get; set; }

    public Workspace Workspace { get; set; } = null!;
    public User? CreatedByUser { get; set; }
    public ICollection<TodoTask> Tasks { get; set; } = [];
}

public sealed class Tag
{
    public Guid Id { get; set; }
    public Guid WorkspaceId { get; set; }
    public string Name { get; set; } = string.Empty;
    public string NormalizedName { get; set; } = string.Empty;
    public string Color { get; set; } = "#6366F1";
    public DateTime CreatedAt { get; set; }

    public Workspace Workspace { get; set; } = null!;
    public ICollection<TaskTag> TaskTags { get; set; } = [];
}

public sealed class TodoTask
{
    public const int AutoArchiveAfterDays = 30;

    public Guid Id { get; set; }
    public Guid WorkspaceId { get; set; }
    public Guid? ProjectId { get; set; }
    public string Title { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public TodoTaskStatus Status { get; set; } = TodoTaskStatus.Todo;
    public TaskPriority Priority { get; set; } = TaskPriority.None;
    public int Position { get; set; }
    public DateTime? DueAt { get; set; }
    public DateTime? DeletedAt { get; set; }
    public DateTime? PlannedStartAt { get; set; }
    public DateTime? PlannedEndAt { get; set; }
    public string? ReminderOffsets { get; set; }
    public DateTime? NextRelativeReminderAt { get; set; }
    public bool EmailReminder { get; set; }
    public string? RecurrenceWeekdays { get; set; }
    public string? RecurrenceTimeZone { get; set; }
    public bool RepeatFromCompletion { get; set; }
    public int? RecurrenceRemaining { get; set; }
    public DateTime? RemindAt { get; set; }
    public DateTime? ReminderSentAt { get; set; }
    public RecurrenceRule RecurrenceRule { get; set; } = RecurrenceRule.None;
    public int RecurrenceInterval { get; set; } = 1;
    public DateTime? RecurrenceEndAt { get; set; }
    public Guid? RecurrenceSpawnedTaskId { get; set; }
    public Guid? AssigneeId { get; set; }
    public Guid CreatedByUserId { get; set; }
    public DateTime? CompletedAt { get; set; }
    public DateTime? ManuallyArchivedAt { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }

    public Workspace Workspace { get; set; } = null!;
    public Project? Project { get; set; }
    public User? Assignee { get; set; }
    public User? CreatedByUser { get; set; }
    public ICollection<Subtask> Subtasks { get; set; } = [];
    public ICollection<TaskTag> TaskTags { get; set; } = [];

    public bool IsArchived(DateTime utcNow) => Status == TodoTaskStatus.Done
        && (ManuallyArchivedAt.HasValue || CompletedAt <= utcNow.AddDays(-AutoArchiveAfterDays));

    public bool ChangeStatus(TodoTaskStatus status, DateTime utcNow)
    {
        if (Status == status)
        {
            return false;
        }

        var wasCompleted = Status == TodoTaskStatus.Done;
        Status = status;

        if (status == TodoTaskStatus.Done)
        {
            CompletedAt = utcNow;
            return true;
        }

        if (wasCompleted)
        {
            CompletedAt = null;
            ManuallyArchivedAt = null;
        }

        return false;
    }
}

public sealed class Subtask
{
    public Guid Id { get; set; }
    public Guid TaskId { get; set; }
    public string Title { get; set; } = string.Empty;
    public bool IsCompleted { get; set; }
    public int Position { get; set; }
    public DateTime CreatedAt { get; set; }

    public TodoTask Task { get; set; } = null!;
}

public sealed class TaskTag
{
    public Guid TaskId { get; set; }
    public Guid TagId { get; set; }

    public TodoTask Task { get; set; } = null!;
    public Tag Tag { get; set; } = null!;
}

public sealed class Notification
{
    public Guid Id { get; set; }
    public Guid WorkspaceId { get; set; }
    public Guid UserId { get; set; }
    public Guid? TaskId { get; set; }
    public NotificationType Type { get; set; }
    public string Title { get; set; } = string.Empty;
    public string Message { get; set; } = string.Empty;
    public string? ActorDisplayName { get; set; }
    public string? TaskTitle { get; set; }
    public bool? HasDueAt { get; set; }
    public bool IsRead { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? ReadAt { get; set; }

    public Workspace Workspace { get; set; } = null!;
    public User User { get; set; } = null!;
    public TodoTask? Task { get; set; }
}
