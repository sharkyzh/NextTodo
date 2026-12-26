using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using NextTodo.Application.Common;
using NextTodo.Application.Persistence;
using NextTodo.Application.Workspaces;
using NextTodo.Domain;

namespace NextTodo.Infrastructure.Persistence;

public sealed record LibraryRequest(string Name, bool Shared, JsonElement? View, Guid? TaskId, int? DueInDays);
public sealed record LibraryItem(Guid Id, Guid OwnerId, string Name, bool Shared, JsonElement Data);

internal sealed class LibraryEntry
{
    public Guid Id { get; set; }
    public Guid WorkspaceId { get; set; }
    public Guid OwnerId { get; set; }
    public bool Shared { get; set; }
    public required string Kind { get; set; }
    public required string Name { get; set; }
    public required string Data { get; set; }

    public LibraryItem ToItem() => new(Id, OwnerId, Name, Shared, JsonSerializer.Deserialize<JsonElement>(Data));
}

public sealed partial class WorkspaceLibrary(NextTodoDbContext db, WorkspaceAccessService access, ITaskStore tasks, IUnitOfWork unit)
{
    internal const string SchemaSql = """
        CREATE TABLE IF NOT EXISTS LibraryEntries (
            Id TEXT PRIMARY KEY, WorkspaceId TEXT NOT NULL, OwnerId TEXT NOT NULL, Shared INTEGER NOT NULL,
            Kind TEXT NOT NULL, Name TEXT NOT NULL, Data TEXT NOT NULL,
            FOREIGN KEY (WorkspaceId, OwnerId) REFERENCES WorkspaceMembers(WorkspaceId, UserId) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS IX_LibraryEntries_WorkspaceId_OwnerId ON LibraryEntries(WorkspaceId, OwnerId);
        """;

    internal static void Configure(ModelBuilder modelBuilder)
    {
        var entity = modelBuilder.Entity<LibraryEntry>();
        entity.ToTable("LibraryEntries");
        ConfigureBoards(modelBuilder);
        entity.HasOne<WorkspaceMember>().WithMany().HasForeignKey(x => new { x.WorkspaceId, x.OwnerId })
            .OnDelete(DeleteBehavior.Cascade);
    }

    private static UseCaseException Missing() => UseCaseException.NotFound("ITEM_NOT_FOUND",
        new("未找到视图或模板。", "View or template not found."));

    private static UseCaseException Invalid() => UseCaseException.InvalidInput("INVALID_LIBRARY_ITEM",
        new("请检查名称、筛选条件或模板设置。", "Check the name, filters or template settings."));

    private IQueryable<LibraryEntry> Entries(Guid wid, string kind)
    {
        if (kind is not ("views" or "templates")) throw Missing();
        return db.Set<LibraryEntry>().Where(x => x.WorkspaceId == wid && x.Kind == kind);
    }

    public async Task<LibraryItem[]> ListAsync(Guid user, Guid wid, string kind, CancellationToken ct)
    {
        await access.RequireMembershipAsync(wid, user, ct);
        var items = await Entries(wid, kind).AsNoTracking().Where(x => x.OwnerId == user || x.Shared)
            .OrderBy(x => x.Name).ToListAsync(ct);
        return items.Select(x => x.ToItem()).ToArray();
    }

    private static string? Field(JsonElement obj, string name) =>
        obj.ValueKind == JsonValueKind.Object && obj.TryGetProperty(name, out var value) &&
        value.ValueKind == JsonValueKind.String ? value.GetString() : null;

    private static void ValidateSort(JsonElement sort)
    {
        if (sort.ValueKind != JsonValueKind.Array || sort.GetArrayLength() > 5) throw Invalid();
        var seen = new HashSet<string>();
        foreach (var rule in sort.EnumerateArray())
        {
            var field = Field(rule, "field");
            if (field is not ("priority" or "dueAt" or "createdAt" or "updatedAt" or "title") ||
                !seen.Add(field) || Field(rule, "direction") is not ("asc" or "desc") ||
                rule.EnumerateObject().Count() != 2)
                throw Invalid();
        }
    }

    private IQueryable<LibraryEntry> Sorts(Guid user, Guid wid) =>
        db.Set<LibraryEntry>().Where(x => x.WorkspaceId == wid && x.OwnerId == user && x.Kind == "task-sort");

    public async Task<Dictionary<string, JsonElement>> ReadSortsAsync(Guid user, Guid wid, CancellationToken ct)
    {
        await access.RequireMembershipAsync(wid, user, ct);
        var entries = await Sorts(user, wid).AsNoTracking().ToListAsync(ct);
        return entries.ToDictionary(x => x.Name, x => x.ToItem().Data);
    }

    public async Task SaveSortAsync(Guid user, Guid wid, string kind, string scope, JsonElement sort, CancellationToken ct)
    {
        if (kind != "views") throw Missing();
        await using var tx = await unit.BeginWriteAsync(ct);
        await access.RequireMembershipAsync(wid, user, ct);
        ValidateSort(sort);
        if (scope is not ("all" or "today" or "inbox" or "upcoming" or "completed" or "archived" or "my-tasks"))
        {
            if (!Guid.TryParseExact(scope, "D", out var projectId)) throw Invalid();
            await access.ValidateProjectInWorkspaceAsync(wid, projectId, ct);
            scope = projectId.ToString();
        }

        var entry = await Sorts(user, wid).SingleOrDefaultAsync(x => x.Name == scope, ct);
        if (sort.GetArrayLength() == 0)
        {
            if (entry != null) db.Remove(entry);
        }
        else
        {
            var data = JsonSerializer.Serialize(sort);
            if (entry != null) entry.Data = data;
            else db.Add(new LibraryEntry
            {
                Id = Guid.NewGuid(), WorkspaceId = wid, OwnerId = user, Kind = "task-sort", Name = scope, Data = data
            });
        }
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }

    private static string ViewData(JsonElement? input)
    {
        if (input is not { ValueKind: JsonValueKind.Object } view ||
            Field(view, "presentation") is not ("list" or "calendar" or "board") ||
            !view.TryGetProperty("includeCompleted", out var done) || done.ValueKind is not (JsonValueKind.True or JsonValueKind.False) ||
            !view.TryGetProperty("scope", out var scope) ||
            !(Field(scope, "kind") == "project" && Guid.TryParse(Field(scope, "projectId"), out _) ||
              Field(scope, "kind") == "view" && Field(scope, "view") is "inbox" or "today" or "upcoming" or "all") ||
            !view.TryGetProperty("filters", out var filters) ||
            Field(filters, "priority") is not ("" or "none" or "low" or "medium" or "high" or "urgent") ||
            Field(filters, "status") is not ("" or "todo" or "in_progress" or "done") ||
            (Field(filters, "assigneeId") is not ("" or "me" or "unassigned") && !Guid.TryParse(Field(filters, "assigneeId"), out _)) ||
            (Field(filters, "tagId") != "" && !Guid.TryParse(Field(filters, "tagId"), out _)))
            throw Invalid();
        if (Field(view, "presentation") == "board")
        {
            if (Field(view, "groupBy") is not ("status" or "assignee" or "priority" or "custom") ||
                Field(filters, "status") != "" ||
                (view.TryGetProperty("manual", out var manual) &&
                 (manual.ValueKind is not (JsonValueKind.True or JsonValueKind.False) ||
                  (manual.GetBoolean() && (Field(view, "groupBy") != "custom" ||
                    Field(scope, "kind") != "view" || Field(scope, "view") != "all")))))
                throw Invalid();
        }
        else if (view.TryGetProperty("groupBy", out _) || view.TryGetProperty("manual", out _)) throw Invalid();
        if (view.TryGetProperty("sort", out var sort)) ValidateSort(sort);
        var json = view.GetRawText();
        if (json.Length > 8192) throw Invalid();
        return json;
    }

    public async Task<LibraryItem> SaveAsync(Guid user, Guid wid, string kind, Guid? id, LibraryRequest input, CancellationToken ct)
    {
        await access.RequireMembershipAsync(wid, user, ct);
        var name = input.Name?.Trim();
        if (string.IsNullOrEmpty(name) || name.Length > 60) throw Invalid();
        var entries = Entries(wid, kind).Where(x => x.OwnerId == user);
        var item = id.HasValue
            ? await entries.SingleOrDefaultAsync(x => x.Id == id, ct) ?? throw Missing()
            : new LibraryEntry { Id = Guid.NewGuid(), WorkspaceId = wid, OwnerId = user, Kind = kind, Name = name, Data = "" };
        if (await entries.AnyAsync(x => x.Id != item.Id && x.Name == name, ct))
            throw UseCaseException.Conflict("DUPLICATE_NAME", new("名称已存在。", "Name already exists."));
        item.Name = name;
        item.Shared = input.Shared;
        if (kind == "views")
        {
            var data = ViewData(input.View);
            var view = input.View!.Value;
            if (id.HasValue)
            {
                var existing = item.ToItem().Data;
                if (IsCustomBoard(existing) && (!IsCustomBoard(view) || IsManual(view) != IsManual(existing))) throw Invalid();
            }
            if (Field(view, "presentation") == "board" && Field(view.GetProperty("scope"), "kind") == "project")
                await access.ValidateProjectInWorkspaceAsync(wid, Guid.Parse(Field(view.GetProperty("scope"), "projectId")!), ct);
            item.Data = data;
        }
        else
        {
            if (input.TaskId is not Guid taskId || input.DueInDays is < 0 or > 3650) throw Invalid();
            var task = await tasks.FindTaskAsync(wid, taskId, ct)
                ?? throw UseCaseException.NotFound("TASK_NOT_FOUND", BackendMessages.TaskNotFound);
            if (task.Subtasks.Count > 200) throw Invalid();
            // Snapshot only reusable fields. Never carry over completion, conversations or reminder recipients.
            item.Data = JsonSerializer.Serialize(new
            {
                title = task.Title, description = task.Description, projectId = task.ProjectId,
                priority = task.Priority.ToString().ToLowerInvariant(), tagIds = task.TaskTags.Select(t => t.TagId),
                subtaskTitles = task.Subtasks.OrderBy(s => s.Position).Select(s => s.Title), dueInDays = input.DueInDays
            });
        }
        if (!id.HasValue) db.Set<LibraryEntry>().Add(item);
        await db.SaveChangesAsync(ct);
        return item.ToItem();
    }

    public async Task DeleteAsync(Guid user, Guid wid, string kind, Guid id, CancellationToken ct)
    {
        await access.RequireMembershipAsync(wid, user, ct);
        var item = await Entries(wid, kind).SingleOrDefaultAsync(x => x.Id == id && x.OwnerId == user, ct)
            ?? throw Missing();
        db.Remove(item);
        await db.SaveChangesAsync(ct);
    }
}
