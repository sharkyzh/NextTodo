using System.Globalization;
using Microsoft.EntityFrameworkCore;
using NextTodo.Application.Common;
using NextTodo.Application.Persistence;
using NextTodo.Application.Workspaces;
using NextTodo.Domain;

namespace NextTodo.Infrastructure.Persistence;

public sealed record TaskCommentRequest(string Text, Guid[]? Mentions = null, long? ReplyTo = null);
public sealed record CommentNotificationRequest(string Mode);
public sealed record DiscussionDto(List<TaskEntryDto> Entries, string Notification);
public sealed record TaskEntryDto(long Id, string Author, string Kind, string? Before, string? After, DateTime At, long? ReplyTo);
public sealed record TrashedTaskDto(Guid Id, string Title, DateTime DeletedAt, DateTime ExpiresAt);

internal sealed class TaskEntry
{
    public long Id { get; set; }
    public Guid TaskId { get; set; }
    public Guid ActorId { get; set; }
    public required string Kind { get; set; }
    public string? Before { get; set; }
    public string? After { get; set; }
    public DateTime At { get; set; }
    public long? ReplyTo { get; set; }
}

internal sealed class CommentPreference
{
    public Guid TaskId { get; set; }
    public Guid WorkspaceId { get; set; }
    public Guid UserId { get; set; }
    public bool Muted { get; set; }
}

public sealed class TaskCollaboration(
    NextTodoDbContext db, WorkspaceAccessService access, IUnitOfWork unitOfWork,
    TimeProvider clock, IAttachmentFileStore files)
{
    private const int RetentionDays = 30;

    public const string SchemaSql = """
        CREATE INDEX IF NOT EXISTS IX_Tasks_DeletedAt ON Tasks (DeletedAt);
        CREATE TABLE IF NOT EXISTS TaskEntries (
            Id INTEGER PRIMARY KEY AUTOINCREMENT,
            TaskId TEXT NOT NULL REFERENCES Tasks(Id) ON DELETE CASCADE,
            ActorId TEXT NOT NULL, Kind TEXT NOT NULL, Before TEXT, After TEXT,
            At TEXT NOT NULL, ReplyTo INTEGER);
        CREATE INDEX IF NOT EXISTS IX_TaskEntries_TaskId_Id ON TaskEntries (TaskId, Id);
        CREATE TABLE IF NOT EXISTS CommentPreferences (
            TaskId TEXT NOT NULL REFERENCES Tasks(Id) ON DELETE CASCADE,
            WorkspaceId TEXT NOT NULL, UserId TEXT NOT NULL, Muted INTEGER NOT NULL,
            PRIMARY KEY (TaskId, UserId),
            FOREIGN KEY (WorkspaceId, UserId) REFERENCES WorkspaceMembers(WorkspaceId, UserId) ON DELETE CASCADE);
        CREATE INDEX IF NOT EXISTS IX_CommentPreferences_WorkspaceId_UserId ON CommentPreferences (WorkspaceId, UserId);
        """;

    internal static void Configure(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<TaskEntry>(entity =>
        {
            entity.ToTable("TaskEntries");
            entity.HasIndex(e => new { e.TaskId, e.Id });
            entity.HasOne<TodoTask>().WithMany().HasForeignKey(e => e.TaskId).OnDelete(DeleteBehavior.Cascade);
        });
        modelBuilder.Entity<CommentPreference>(entity =>
        {
            entity.ToTable("CommentPreferences");
            entity.HasKey(p => new { p.TaskId, p.UserId });
            entity.HasOne<TodoTask>().WithMany().HasForeignKey(p => p.TaskId).OnDelete(DeleteBehavior.Cascade);
            entity.HasOne<WorkspaceMember>().WithMany().HasForeignKey(p => new { p.WorkspaceId, p.UserId })
                .OnDelete(DeleteBehavior.Cascade);
        });
    }

    internal static void RecordActivity(NextTodoDbContext context, Guid userId, DateTime now)
    {
        foreach (var entry in context.ChangeTracker.Entries<TodoTask>().ToArray())
        {
            void Log(string kind, string? before = null, string? after = null) =>
                context.Add(new TaskEntry
                {
                    TaskId = entry.Entity.Id, ActorId = userId, Kind = kind, At = now,
                    Before = before, After = after
                });

            if (entry.State == EntityState.Added)
            {
                Log("created");
                continue;
            }
            if (entry.State != EntityState.Modified) continue;
            if (entry.Property(t => t.DeletedAt).IsModified)
                Log(entry.Entity.DeletedAt.HasValue ? "trashed" : "restored");
            if (entry.Property(t => t.ManuallyArchivedAt).IsModified)
                Log(entry.Entity.ManuallyArchivedAt.HasValue ? "archived" : "unarchived");

            foreach (var field in new[] { nameof(TodoTask.Status), nameof(TodoTask.Priority), nameof(TodoTask.AssigneeId),
                         nameof(TodoTask.DueAt), nameof(TodoTask.Title), nameof(TodoTask.PlannedStartAt), nameof(TodoTask.PlannedEndAt) })
            {
                var property = entry.Property(field);
                if (property.IsModified && !Equals(property.OriginalValue, property.CurrentValue))
                    Log(field, Value(property.OriginalValue), Value(property.CurrentValue));
            }
        }

        static string? Value(object? value) => value is DateTime time
            ? time.ToString("O", CultureInfo.InvariantCulture) : value?.ToString();
    }

    private async Task<TodoTask> RequireTaskAsync(Guid userId, Guid wid, Guid tid, CancellationToken ct)
    {
        await access.RequireMembershipAsync(wid, userId, ct);
        return await db.Tasks.SingleOrDefaultAsync(t => t.WorkspaceId == wid && t.Id == tid, ct)
            ?? throw UseCaseException.NotFound("TASK_NOT_FOUND", BackendMessages.TaskNotFound);
    }

    public async Task<DiscussionDto> DiscussionAsync(Guid userId, Guid wid, Guid tid, CancellationToken ct)
    {
        await RequireTaskAsync(userId, wid, tid, ct);
        var mode = await db.Set<CommentPreference>()
            .Where(p => p.TaskId == tid && p.WorkspaceId == wid && p.UserId == userId)
            .Select(p => p.Muted ? "mute" : "watch").SingleOrDefaultAsync(ct);
        var entries = await (from entry in db.Set<TaskEntry>()
                      join user in db.Users on entry.ActorId equals user.Id into authors
                      from actor in authors.DefaultIfEmpty()
                      where entry.TaskId == tid
                      orderby entry.Id
                      select new TaskEntryDto(entry.Id, actor == null ? "" : actor.DisplayName, entry.Kind, entry.Before,
                          entry.After, entry.At, entry.ReplyTo)).ToListAsync(ct);
        return new DiscussionDto(entries, mode ?? "auto");
    }

    public async Task SetNotificationAsync(Guid userId, Guid wid, Guid tid, string mode, CancellationToken ct)
    {
        if (mode is not ("auto" or "watch" or "mute"))
            throw UseCaseException.InvalidInput("INVALID_MODE", new("无效的评论通知选项。", "Invalid comment notification setting."));
        await using var tx = await unitOfWork.BeginWriteAsync(ct);
        await RequireTaskAsync(userId, wid, tid, ct);
        var preference = await db.Set<CommentPreference>()
            .SingleOrDefaultAsync(p => p.TaskId == tid && p.WorkspaceId == wid && p.UserId == userId, ct);
        if (mode == "auto")
        {
            if (preference is not null) db.Remove(preference);
        }
        else
        {
            if (preference is null)
            {
                preference = new CommentPreference { TaskId = tid, WorkspaceId = wid, UserId = userId };
                db.Add(preference);
            }
            preference.Muted = mode == "mute";
        }
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }

    public async Task<TaskEntryDto> CommentAsync(
        Guid userId, Guid wid, Guid tid, TaskCommentRequest request, CancellationToken ct)
    {
        var text = request.Text?.Trim();
        if (string.IsNullOrEmpty(text) || text.Length > 2000)
            throw UseCaseException.InvalidInput("INVALID_COMMENT", new("评论应为 1 至 2000 字。", "Enter 1 to 2000 characters."));
        var mentions = (request.Mentions ?? []).Distinct().ToArray();
        await using var tx = await unitOfWork.BeginWriteAsync(ct);
        var task = await RequireTaskAsync(userId, wid, tid, ct);
        Guid? replyAuthor = null;
        if (request.ReplyTo.HasValue)
        {
            replyAuthor = await db.Set<TaskEntry>()
                .Where(e => e.TaskId == tid && e.Id == request.ReplyTo && e.Kind == "comment")
                .Select(e => (Guid?)e.ActorId).SingleOrDefaultAsync(ct)
                ?? throw UseCaseException.InvalidInput("INVALID_REPLY", new("回复的评论不存在。", "Comment not found."));
        }
        var preferences = await db.Set<CommentPreference>().Where(p => p.TaskId == tid && p.WorkspaceId == wid)
            .ToDictionaryAsync(p => p.UserId, p => p.Muted, ct);
        var watchers = preferences.Where(p => !p.Value).Select(p => p.Key).ToArray();
        var users = await db.WorkspaceMembers.Where(m => m.WorkspaceId == wid &&
            (m.UserId == userId || m.UserId == task.CreatedByUserId || m.UserId == task.AssigneeId ||
             m.UserId == replyAuthor || mentions.Contains(m.UserId) || watchers.Contains(m.UserId)))
            .Select(m => new { m.UserId, m.User.DisplayName, m.User.Locale }).ToDictionaryAsync(u => u.UserId, ct);
        if (mentions.Any(id => !users.ContainsKey(id)))
            throw UseCaseException.InvalidInput("INVALID_MENTION", new("只能提及工作区成员。", "Mention workspace members only."));

        var author = users[userId].DisplayName;
        var now = clock.GetUtcNow().UtcDateTime;
        var prefix = string.Concat(mentions.Select(id => $"@{users[id].DisplayName} "));
        var entry = new TaskEntry
        {
            TaskId = tid, ActorId = userId, Kind = "comment", After = prefix + text, At = now, ReplyTo = request.ReplyTo
        };
        db.Add(entry);
        task.UpdatedAt = now;
        var recipients = new Dictionary<Guid, string>();
        foreach (var recipient in users.Values.Where(u => u.UserId != userId && !preferences.GetValueOrDefault(u.UserId)))
        {
            recipients[recipient.UserId] = mentions.Contains(recipient.UserId) ? "mention" : "comment";
            var title = mentions.Contains(recipient.UserId)
                ? new BackendMessage($"{author} 在评论中提到了你", $"{author} mentioned you in a comment")
                : new BackendMessage($"{author} 评论了任务", $"{author} commented on a task");
            db.Notifications.Add(new Notification
            {
                Id = Guid.NewGuid(), WorkspaceId = wid, UserId = recipient.UserId, TaskId = tid,
                Type = NotificationType.TaskComment, Title = title.In(recipient.Locale), Message = task.Title,
                TaskTitle = task.Title, ActorDisplayName = author, CreatedAt = now
            });
        }

        await PushQueue.EnqueueAsync(db, [new PushEvent(Guid.NewGuid(), wid, tid, task.ProjectId, now,
            mentions.Length > 0 ? "mention" : "comment", recipients)], ct);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return new TaskEntryDto(entry.Id, author, entry.Kind, null, entry.After, now, entry.ReplyTo);
    }

    private async Task<IQueryable<TodoTask>> RestorableAsync(Guid userId, Guid wid, DateTime now, CancellationToken ct)
    {
        var membership = await access.RequireMembershipAsync(wid, userId, ct);
        var cutoff = now.AddDays(-RetentionDays);
        var tasks = db.Tasks.IgnoreQueryFilters().Where(t => t.WorkspaceId == wid && t.DeletedAt > cutoff);
        return membership.Role == WorkspaceRole.Admin ? tasks : tasks.Where(t => t.CreatedByUserId == userId);
    }

    public async Task<List<TrashedTaskDto>> TrashAsync(Guid userId, Guid wid, CancellationToken ct)
    {
        var tasks = await RestorableAsync(userId, wid, clock.GetUtcNow().UtcDateTime, ct);
        var items = await tasks.OrderByDescending(t => t.DeletedAt)
            .Select(t => new { t.Id, t.Title, DeletedAt = t.DeletedAt!.Value }).ToListAsync(ct);
        return items.Select(t => new TrashedTaskDto(t.Id, t.Title, t.DeletedAt, t.DeletedAt.AddDays(RetentionDays))).ToList();
    }

    public async Task RestoreAsync(Guid userId, Guid wid, Guid tid, CancellationToken ct)
    {
        await using var tx = await unitOfWork.BeginWriteAsync(ct);
        var now = clock.GetUtcNow().UtcDateTime;
        var tasks = await RestorableAsync(userId, wid, now, ct);
        var task = await tasks.SingleOrDefaultAsync(t => t.Id == tid, ct)
            ?? throw UseCaseException.NotFound("TASK_NOT_FOUND", BackendMessages.TaskNotFound);
        task.DeletedAt = null;
        task.UpdatedAt = now;
        RecordActivity(db, userId, now);
        await unitOfWork.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }

    public async Task PurgeExpiredAsync(CancellationToken ct)
    {
        var cutoff = clock.GetUtcNow().UtcDateTime.AddDays(-RetentionDays);
        var expired = db.Tasks.IgnoreQueryFilters().Where(t => t.DeletedAt <= cutoff);
        while (await expired.AnyAsync(ct))
        {
            await using var tx = await unitOfWork.BeginWriteAsync(ct);
            var ids = await expired.OrderBy(t => t.DeletedAt).Select(t => t.Id).Take(100).ToListAsync(ct);
            var paths = await db.TaskAttachments.Where(a => ids.Contains(a.TaskId)).Select(a => a.StoragePath).ToListAsync(ct);
            await expired.Where(t => ids.Contains(t.Id)).ExecuteDeleteAsync(ct);
            await tx.CommitAsync(ct);
            foreach (var path in paths) files.TryDelete(path);
        }
    }
}
