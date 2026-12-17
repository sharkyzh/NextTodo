using Microsoft.EntityFrameworkCore;
using NextTodo.Application.Notifications;
using NextTodo.Domain;

namespace NextTodo.Infrastructure.Persistence;

public sealed class ReminderMail(NextTodoDbContext db, IAdminMail mail) : IReminderMail
{
    public bool Configured => mail.Configured;

    public async Task SendAsync(Notification reminder, CancellationToken cancellationToken)
    {
        if (!Configured) return;
        // Revalidate after commit: neither a removed member nor the former assignee should
        // receive task data. Do not place user-supplied text in SMTP headers.
        var recipient = await db.WorkspaceMembers
            .Where(m => m.WorkspaceId == reminder.WorkspaceId && m.UserId == reminder.UserId
                && m.User.Status == "active" && !m.Workspace.Disabled
                && m.Workspace.Tasks.Any(t => t.Id == reminder.TaskId && t.EmailReminder
                    && t.Status != TodoTaskStatus.Done && (t.AssigneeId ?? t.CreatedByUserId) == m.UserId))
            .Select(m => new { m.User.Email, m.User.Locale })
            .SingleOrDefaultAsync(cancellationToken);
        if (recipient is null) return;
        var subject = recipient.Locale == "en" ? "NextTodo · Task reminder" : "NextTodo · 任务提醒";
        // Account addresses are not verified. Keep workspace content in the authenticated app.
        var message = recipient.Locale == "en"
            ? "A task reminder is due. Open the notification center in NextTodo for details."
            : "一项任务已到提醒时间，请打开 NextTodo 通知中心查看详情。";
        await mail.SendAsync(recipient.Email, subject, message, cancellationToken);
    }
}
