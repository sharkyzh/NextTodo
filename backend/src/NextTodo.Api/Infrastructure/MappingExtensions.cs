using Microsoft.EntityFrameworkCore;
using NextTodo.Api.Contracts;
using NextTodo.Api.Data;
using NextTodo.Api.Domain;

namespace NextTodo.Api.Infrastructure;

public static class MappingExtensions
{
    public static UserDto ToDto(this User user) => new(
        user.Id,
        user.Email,
        user.DisplayName,
        user.AvatarColor,
        LocaleHelper.NormalizeStoredLocale(user.Locale),
        UserPreferenceHelper.NormalizeStoredThemeMode(user.ThemeMode),
        UserPreferenceHelper.NormalizeStoredThemePalette(user.ThemePalette),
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

    public static TaskDto ToDto(this TodoTask task) => new(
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
            .ToList());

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

    public static IQueryable<TodoTask> IncludeTaskGraph(this IQueryable<TodoTask> query)
        => query
            .AsSplitQuery()
            .Include(t => t.Assignee)
            .Include(t => t.Subtasks)
            .Include(t => t.TaskTags)
                .ThenInclude(tt => tt.Tag);

    public static async Task<List<WorkspaceSummaryDto>> GetUserWorkspaceSummariesAsync(
        this NextTodoDbContext db,
        Guid userId,
        CancellationToken cancellationToken = default)
    {
        var rows = await db.WorkspaceMembers
            .AsNoTracking()
            .Where(m => m.UserId == userId)
            .OrderBy(m => m.JoinedAt)
            .Select(m => new
            {
                m.Workspace.Id,
                m.Workspace.Name,
                m.Workspace.InviteCode,
                m.Role,
                MemberCount = m.Workspace.Members.Count,
                m.Workspace.CreatedAt
            })
            .ToListAsync(cancellationToken);

        return rows
            .Select(r => new WorkspaceSummaryDto(
                r.Id,
                r.Name,
                r.Role == WorkspaceRole.Admin ? r.InviteCode : null,
                r.Role,
                r.MemberCount,
                r.CreatedAt))
            .ToList();
    }
}
