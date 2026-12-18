using NextTodo.Application.Contracts;
using NextTodo.Domain;

namespace NextTodo.Application.Common;

public static class MappingExtensions
{
    public static UserDto ToDto(this User user) => new(
        user.Id,
        user.Email,
        user.Username,
        user.DisplayName,
        user.AvatarColor,
        LocaleHelper.NormalizeStoredLocale(user.Locale),
        UserPreferenceHelper.NormalizeStoredThemeMode(user.ThemeMode),
        UserPreferenceHelper.NormalizeStoredThemePalette(user.ThemePalette),
        user.LiquidGlassEnabled,
        UserPreferenceHelper.NormalizeStoredTaskDetailsPlacement(user.TaskDetailsPlacement),
        UserPreferenceHelper.NormalizeStoredTaskDetailsWidth(user.TaskDetailsWidth),
        UserPreferenceHelper.NormalizeStoredListDensity(user.ListDensity),
        UserPreferenceHelper.NormalizeStoredDefaultView(user.DefaultView),
        user.CreatedAt);

    public static WorkspaceSummaryDto ToSummaryDto(this Workspace workspace, WorkspaceRole role, int memberCount) => new(
        workspace.Id,
        workspace.Name,
        role == WorkspaceRole.Admin ? workspace.InviteCode : null,
        role,
        memberCount,
        workspace.CreatedAt);

    public static WorkspaceMemberDto ToDto(this WorkspaceMember member) => new(
        member.UserId,
        member.User.Email,
        member.User.DisplayName,
        member.User.AvatarColor,
        member.Role,
        member.JoinedAt);

    public static ProjectDto ToDto(this Project project, int openTaskCount) => new(
        project.Id,
        project.WorkspaceId,
        project.Name,
        project.Color,
        project.Description,
        project.SortOrder,
        project.IsArchived,
        openTaskCount,
        project.CreatedAt);

    public static TagDto ToDto(this Tag tag) => new(
        tag.Id,
        tag.WorkspaceId,
        tag.Name,
        tag.Color,
        tag.CreatedAt);

    public static SubtaskDto ToDto(this Subtask subtask) => new(
        subtask.Id,
        subtask.TaskId,
        subtask.Title,
        subtask.IsCompleted,
        subtask.Position,
        subtask.CreatedAt);

    public static TaskDto ToDto(this TodoTask task, DateTime utcNow) => new(
        task.Id,
        task.WorkspaceId,
        task.ProjectId,
        task.Title,
        task.Description,
        task.Status,
        task.Priority,
        task.Position,
        task.DueAt,
        task.RemindAt,
        task.ReminderSentAt,
        task.RecurrenceRule,
        task.RecurrenceInterval,
        task.RecurrenceEndAt,
        task.RecurrenceSpawnedTaskId,
        task.AssigneeId,
        task.Assignee is null
            ? null
            : new TaskAssigneeDto(
                task.Assignee.Id,
                task.Assignee.DisplayName,
                task.Assignee.AvatarColor,
                task.Assignee.Email),
        task.CreatedByUserId,
        task.CompletedAt,
        task.IsArchived(utcNow),
        task.CreatedAt,
        task.UpdatedAt,
        task.TaskTags
            .Where(tt => tt.Tag is not null)
            .Select(tt => tt.Tag.ToDto())
            .OrderBy(t => t.Name, StringComparer.OrdinalIgnoreCase)
            .ToList(),
        task.Subtasks
            .OrderBy(s => s.Position)
            .ThenBy(s => s.CreatedAt)
            .Select(s => s.ToDto())
            .ToList(),
        task.PlannedStartAt,
        task.PlannedEndAt,
        RecurrenceSchedule.Decode(task.ReminderOffsets),
        task.NextRelativeReminderAt,
        task.EmailReminder,
        RecurrenceSchedule.Decode(task.RecurrenceWeekdays),
        task.RecurrenceTimeZone,
        task.RepeatFromCompletion,
        task.RecurrenceRemaining);

    public static NotificationDto ToDto(this Notification notification) => new(
        notification.Id,
        notification.WorkspaceId,
        notification.UserId,
        notification.TaskId,
        notification.Type,
        notification.Title,
        notification.Message,
        notification.ActorDisplayName,
        notification.TaskTitle,
        notification.HasDueAt,
        notification.IsRead,
        notification.CreatedAt,
        notification.ReadAt);
}
