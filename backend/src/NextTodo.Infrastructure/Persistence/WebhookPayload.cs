using System.Text.Json;
using Microsoft.EntityFrameworkCore;

namespace NextTodo.Infrastructure.Persistence;

internal static class WebhookPayload
{
    public static string EventName(string kind) => kind switch
    {
        "creation" => "task.created",
        "statusChange" => "task.status_changed",
        "deletion" => "task.deleted",
        "assignment" => "task.assigned",
        "reminder" => "task.reminder",
        "mention" => "comment.mentioned",
        "comment" => "comment.created",
        "test" => "webhook.test",
        _ => throw new ArgumentOutOfRangeException(nameof(kind))
    };

    public static string Test(Guid workspaceId, Guid eventId, DateTime now)
        => Serialize(workspaceId, eventId, now, "test", []);

    private static string Serialize(Guid workspaceId, Guid eventId, DateTime occurredAt, string kind,
        Dictionary<string, object?> data) => JsonSerializer.Serialize(new
        {
            version = "1.0", eventId, @event = EventName(kind), occurredAt, workspaceId, data
        });

    public static async Task<string> CreateAsync(NextTodoDbContext db, PushEvent item, Guid eventId,
        string mode, CancellationToken ct)
    {
        var data = new Dictionary<string, object?>();
        if (mode is "brief" or "detail")
        {
            // FindAsync sees the tracked task, including changes not yet written to SQLite.
            var task = await db.Tasks.FindAsync([item.TaskId], ct);
            if (task == null || task.WorkspaceId != item.WorkspaceId)
                throw new InvalidOperationException("Missing Webhook event task.");

            data["taskId"] = task.Id;
            data["title"] = task.Title;
            if (task.DueAt.HasValue) data["dueAt"] = task.DueAt.Value.ToUniversalTime();
            if (item.PreviousStatus is { } previous && item.NewStatus is { } next)
            {
                data["previousStatus"] = JsonNamingPolicy.CamelCase.ConvertName(previous.ToString());
                data["newStatus"] = JsonNamingPolicy.CamelCase.ConvertName(next.ToString());
            }
            if (mode == "detail")
            {
                data["priority"] = JsonNamingPolicy.CamelCase.ConvertName(task.Priority.ToString());
                if (item.ProjectId is Guid project)
                {
                    data["projectId"] = project;
                    data["projectName"] = await db.Projects.Where(p => p.Id == project && p.WorkspaceId == item.WorkspaceId)
                        .Select(p => p.Name).SingleOrDefaultAsync(ct);
                }
                if (task.AssigneeId is Guid assignee)
                {
                    data["assigneeId"] = assignee;
                    data["assignee"] = await db.WorkspaceMembers.Where(m => m.WorkspaceId == item.WorkspaceId && m.UserId == assignee)
                        .Select(m => m.User.DisplayName).SingleOrDefaultAsync(ct);
                }
            }
        }
        return Serialize(item.WorkspaceId, eventId, item.At, item.TeamKind, data);
    }
}
