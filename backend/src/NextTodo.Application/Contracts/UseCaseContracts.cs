using NextTodo.Domain;

namespace NextTodo.Application.Contracts;

public sealed record ListResponse<T>(IReadOnlyList<T> Items);

// ============================================================================
// Auth & Users
// ============================================================================

public sealed record UserDto(
    Guid Id,
    string Email,
    string? Username,
    string DisplayName,
    string AvatarColor,
    string Locale,
    string ThemeMode,
    string ThemePalette,
    bool LiquidGlassEnabled,
    string TaskDetailsPlacement,
    string TaskDetailsWidth,
    string ListDensity,
    string DefaultView,
    DateTime CreatedAt);

public sealed record WorkspaceSummaryDto(
    Guid Id,
    string Name,
    string? InviteCode,
    WorkspaceRole Role,
    int MemberCount,
    DateTime CreatedAt);

public sealed record AuthResponse(
    UserDto User,
    IReadOnlyList<WorkspaceSummaryDto> Workspaces,
    string AdminRole, int CreatedCount, int CreateLimit, string Announcement, string Popup);

public enum RegistrationMode
{
    Open,
    InviteOnly,
    Disabled
}

public sealed record AuthConfigResponse(RegistrationMode RegistrationMode, bool ReviewRequired,
    bool AllowReapply, string Announcement, bool Maintenance);

public sealed class RegisterRequest
{
    public string? Reason { get; set; }
    public string? Email { get; set; }
    public string? Username { get; set; }
    public string? Password { get; set; }
    public string? DisplayName { get; set; }
    public string? Locale { get; set; }
    public string? InviteCode { get; set; }
}

public sealed class UpdateUserPreferencesRequest
{
    public Optional<string?> Locale { get; set; }
    public Optional<string?> ThemeMode { get; set; }
    public Optional<string?> ThemePalette { get; set; }
    public Optional<bool?> LiquidGlassEnabled { get; set; }
    public Optional<string?> TaskDetailsPlacement { get; set; }
    public Optional<string?> TaskDetailsWidth { get; set; }
    public Optional<string?> ListDensity { get; set; }
    public Optional<string?> DefaultView { get; set; }
}

public sealed class UpdateProfileRequest
{
    public Optional<string?> Username { get; set; }
    public Optional<string?> DisplayName { get; set; }
    public Optional<string?> AvatarColor { get; set; }
}

public sealed class ChangePasswordRequest
{
    public string? CurrentPassword { get; set; }
    public string? NewPassword { get; set; }
}

public sealed class LoginRequest
{
    // The existing wire field accepts either an email address or a username.
    public string? Email { get; set; }
    public string? Password { get; set; }
}

// ============================================================================
// Workspaces & Members
// ============================================================================

public sealed class CreateWorkspaceRequest
{
    public string? Name { get; set; }
}

public sealed class UpdateWorkspaceRequest
{
    public string? Name { get; set; }
}

public sealed class JoinWorkspaceRequest
{
    public string? InviteCode { get; set; }
}

public sealed record InvitePreviewResponse(string Name, bool CanRegister, bool ReviewRequired, Guid? MemberWorkspaceId);

public sealed record RegenerateInviteCodeResponse(string InviteCode);

public sealed record WorkspaceMemberDto(
    Guid UserId,
    string Email,
    string DisplayName,
    string AvatarColor,
    WorkspaceRole Role,
    DateTime JoinedAt);

public sealed class UpdateMemberRoleRequest
{
    public WorkspaceRole? Role { get; set; }
}

// ============================================================================
// Projects & Tags
// ============================================================================

public sealed record ProjectDto(
    Guid Id,
    Guid WorkspaceId,
    string Name,
    string Color,
    string? Description,
    int SortOrder,
    bool IsArchived,
    int OpenTaskCount,
    DateTime CreatedAt);

public sealed class CreateProjectRequest
{
    public string? Name { get; set; }
    public string? Color { get; set; }
    public string? Description { get; set; }
}

public sealed record ReorderProjectsRequest(Guid[] OrderedProjectIds);

public sealed class UpdateProjectRequest
{
    public Optional<string?> Name { get; set; }
    public Optional<string?> Color { get; set; }
    public Optional<string?> Description { get; set; }
    public Optional<bool> IsArchived { get; set; }
    public Optional<int> SortOrder { get; set; }
}

public sealed record TagDto(
    Guid Id,
    Guid WorkspaceId,
    string Name,
    string Color,
    DateTime CreatedAt);

public sealed class CreateTagRequest
{
    public string? Name { get; set; }
    public string? Color { get; set; }
}

public sealed class UpdateTagRequest
{
    public Optional<string?> Name { get; set; }
    public Optional<string?> Color { get; set; }
}

// ============================================================================
// Summary, Tasks & Subtasks
// ============================================================================

public sealed record WorkspaceSummaryCountsDto(
    int InboxCount,
    int TodayCount,
    int UpcomingCount,
    int AllOpenCount,
    int CompletedCount,
    int OverdueCount,
    int UnreadNotificationCount);

public sealed record SubtaskDto(
    Guid Id,
    Guid TaskId,
    string Title,
    bool IsCompleted,
    int Position,
    DateTime CreatedAt);

public sealed record TaskAssigneeDto(
    Guid UserId,
    string DisplayName,
    string AvatarColor,
    string Email);

public sealed record TaskDto(
    Guid Id,
    Guid WorkspaceId,
    Guid? ProjectId,
    string Title,
    string Description,
    TodoTaskStatus Status,
    TaskPriority Priority,
    int Position,
    DateTime? DueAt,
    DateTime? RemindAt,
    DateTime? ReminderSentAt,
    RecurrenceRule RecurrenceRule,
    int RecurrenceInterval,
    DateTime? RecurrenceEndAt,
    Guid? RecurrenceSpawnedTaskId,
    Guid? AssigneeId,
    TaskAssigneeDto? Assignee,
    Guid CreatedByUserId,
    DateTime? CompletedAt,
    bool IsArchived,
    DateTime CreatedAt,
    DateTime UpdatedAt,
    IReadOnlyList<TagDto> Tags,
    IReadOnlyList<SubtaskDto> Subtasks,
    DateTime? PlannedStartAt,
    DateTime? PlannedEndAt,
    int[] ReminderOffsets,
    DateTime? NextRelativeReminderAt,
    bool EmailReminder,
    int[] RecurrenceWeekdays,
    string? RecurrenceTimeZone,
    bool RepeatFromCompletion,
    int? RecurrenceRemaining);

public sealed class CreateTaskRequest
{
    public string[]? SubtaskTitles { get; set; }
    public DateTimeOffset? PlannedStartAt { get; set; }
    public DateTimeOffset? PlannedEndAt { get; set; }
    public int[]? ReminderOffsets { get; set; }
    public bool EmailReminder { get; set; }
    public int[]? RecurrenceWeekdays { get; set; }
    public string? RecurrenceTimeZone { get; set; }
    public bool RepeatFromCompletion { get; set; }
    public int? RecurrenceRemaining { get; set; }
    public string? Title { get; set; }
    public string? Description { get; set; }
    public Guid? ProjectId { get; set; }
    public TodoTaskStatus? Status { get; set; }
    public TaskPriority? Priority { get; set; }
    public DateTimeOffset? DueAt { get; set; }
    public DateTimeOffset? RemindAt { get; set; }
    public RecurrenceRule? RecurrenceRule { get; set; }
    public int? RecurrenceInterval { get; set; }
    public DateTimeOffset? RecurrenceEndAt { get; set; }
    public Guid? AssigneeId { get; set; }
    public List<Guid>? TagIds { get; set; }
}

public sealed class UpdateTaskRequest
{
    public bool SkipOccurrence { get; set; }
    public Optional<DateTimeOffset?> PlannedStartAt { get; set; }
    public Optional<DateTimeOffset?> PlannedEndAt { get; set; }
    public Optional<int[]?> ReminderOffsets { get; set; }
    public Optional<bool> EmailReminder { get; set; }
    public Optional<int[]?> RecurrenceWeekdays { get; set; }
    public Optional<string?> RecurrenceTimeZone { get; set; }
    public Optional<bool> RepeatFromCompletion { get; set; }
    public Optional<int?> RecurrenceRemaining { get; set; }
    public Optional<string?> Title { get; set; }
    public Optional<string?> Description { get; set; }
    public Optional<Guid?> ProjectId { get; set; }
    public Optional<TodoTaskStatus> Status { get; set; }
    public Optional<TaskPriority> Priority { get; set; }
    public Optional<DateTimeOffset?> DueAt { get; set; }
    public Optional<DateTimeOffset?> RemindAt { get; set; }
    public Optional<RecurrenceRule> RecurrenceRule { get; set; }
    public Optional<int> RecurrenceInterval { get; set; }
    public Optional<DateTimeOffset?> RecurrenceEndAt { get; set; }
    public Optional<Guid?> AssigneeId { get; set; }
    public Optional<List<Guid>?> TagIds { get; set; }
}

public sealed record TaskMutationResponse(
    TaskDto Task,
    TaskDto? SpawnedRecurringTask);

public sealed class ReorderTasksRequest
{
    public TodoTaskStatus? Status { get; set; }
    public List<Guid>? OrderedTaskIds { get; set; }
    public Guid? MovedTaskId { get; set; }
    public bool HasTargetProjectId { get; set; }
    public Guid? TargetProjectId { get; set; }
}

public sealed record ReorderTasksResponse(
    IReadOnlyList<TaskDto> Items,
    TaskDto? SpawnedRecurringTask);

public sealed class SnoozeTaskRequest
{
    public int? Minutes { get; set; }
}

public sealed class CreateSubtaskRequest
{
    public string? Title { get; set; }
}

public sealed class UpdateSubtaskRequest
{
    public Optional<string?> Title { get; set; }
    public Optional<bool> IsCompleted { get; set; }
}

public sealed class ReorderSubtasksRequest
{
    public List<Guid>? OrderedSubtaskIds { get; set; }
}

// ============================================================================
// Notifications
// ============================================================================

public sealed record NotificationDto(
    Guid Id,
    Guid WorkspaceId,
    Guid UserId,
    Guid? TaskId,
    NotificationType Type,
    string Title,
    string Message,
    string? ActorDisplayName,
    string? TaskTitle,
    bool? HasDueAt,
    bool IsRead,
    DateTime CreatedAt,
    DateTime? ReadAt);

public sealed record NotificationListResponse(
    IReadOnlyList<NotificationDto> Items,
    int UnreadCount);
