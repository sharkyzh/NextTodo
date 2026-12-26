using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using NextTodo.Domain;

namespace NextTodo.Infrastructure.Persistence;

public sealed record BoardColumnRequest(Guid? Id, string? Name, string? Color, int? Index, bool Remove = false);
public sealed record BoardMoveRequest(Guid TaskId, Guid? ColumnId, Guid[]? OrderedTaskIds, bool Remove = false);
public sealed record BoardColumnDto(Guid Id, string Name, string Color);
public sealed record BoardCardDto(Guid TaskId, Guid? ColumnId);
public sealed record BoardLayout(BoardColumnDto[] Columns, BoardCardDto[] Cards);

internal sealed class BoardColumn
{
    public Guid BoardId { get; set; }
    public Guid Id { get; set; }
    public required string Name { get; set; }
    public required string Color { get; set; }
    public int Position { get; set; }
}

internal sealed class BoardTaskPosition
{
    public Guid BoardId { get; set; }
    public Guid TaskId { get; set; }
    public Guid? ColumnId { get; set; }
    public int Position { get; set; }
}

public sealed partial class WorkspaceLibrary
{
    internal const string BoardSchemaSql = """
        CREATE TABLE IF NOT EXISTS BoardColumns (
            BoardId TEXT NOT NULL, Id TEXT NOT NULL, Name TEXT NOT NULL, Color TEXT NOT NULL, Position INTEGER NOT NULL,
            PRIMARY KEY (BoardId, Id), FOREIGN KEY (BoardId) REFERENCES LibraryEntries(Id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS BoardTaskPositions (
            BoardId TEXT NOT NULL, TaskId TEXT NOT NULL, ColumnId TEXT, Position INTEGER NOT NULL,
            PRIMARY KEY (BoardId, TaskId), FOREIGN KEY (BoardId) REFERENCES LibraryEntries(Id) ON DELETE CASCADE,
            FOREIGN KEY (TaskId) REFERENCES Tasks(Id) ON DELETE CASCADE,
            FOREIGN KEY (BoardId, ColumnId) REFERENCES BoardColumns(BoardId, Id)
        );
        CREATE INDEX IF NOT EXISTS IX_BoardTaskPositions_TaskId ON BoardTaskPositions(TaskId);
        CREATE INDEX IF NOT EXISTS IX_BoardTaskPositions_BoardId_ColumnId ON BoardTaskPositions(BoardId, ColumnId);
        """;

    private static void ConfigureBoards(ModelBuilder modelBuilder)
    {
        var columns = modelBuilder.Entity<BoardColumn>();
        columns.ToTable("BoardColumns");
        columns.HasKey(x => new { x.BoardId, x.Id });
        columns.HasOne<LibraryEntry>().WithMany().HasForeignKey(x => x.BoardId).OnDelete(DeleteBehavior.Cascade);
        var cards = modelBuilder.Entity<BoardTaskPosition>();
        cards.ToTable("BoardTaskPositions");
        cards.HasKey(x => new { x.BoardId, x.TaskId });
        cards.HasOne<LibraryEntry>().WithMany().HasForeignKey(x => x.BoardId).OnDelete(DeleteBehavior.Cascade);
        cards.HasOne<TodoTask>().WithMany().HasForeignKey(x => x.TaskId).OnDelete(DeleteBehavior.Cascade);
        cards.HasOne<BoardColumn>().WithMany().HasForeignKey(x => new { x.BoardId, x.ColumnId })
            .OnDelete(DeleteBehavior.NoAction);
    }

    private static bool IsCustomBoard(JsonElement data) =>
        Field(data, "presentation") == "board" && Field(data, "groupBy") == "custom";

    private static bool IsManual(JsonElement data) =>
        data.TryGetProperty("manual", out var value) && value.ValueKind == JsonValueKind.True;

    private async Task<JsonElement> RequireBoardAsync(Guid user, Guid wid, string kind, Guid id, bool ownerOnly, CancellationToken ct)
    {
        await access.RequireMembershipAsync(wid, user, ct);
        if (kind != "views") throw Missing();
        var entry = await Entries(wid, kind).AsNoTracking()
            .SingleOrDefaultAsync(x => x.Id == id && (x.OwnerId == user || (!ownerOnly && x.Shared)), ct)
            ?? throw Missing();
        var data = entry.ToItem().Data;
        if (!IsCustomBoard(data)) throw Missing();
        return data;
    }

    private async Task<BoardLayout> LayoutAsync(Guid wid, Guid id, CancellationToken ct)
    {
        var columns = await db.Set<BoardColumn>().Where(x => x.BoardId == id).OrderBy(x => x.Position)
            .Select(x => new BoardColumnDto(x.Id, x.Name, x.Color)).ToArrayAsync(ct);
        var cards = await (from card in db.Set<BoardTaskPosition>()
                           join task in db.Tasks on card.TaskId equals task.Id
                           where card.BoardId == id && task.WorkspaceId == wid
                           orderby card.Position, card.TaskId
                           select new BoardCardDto(card.TaskId, card.ColumnId)).ToArrayAsync(ct);
        return new BoardLayout(columns, cards);
    }

    public async Task<BoardLayout> ReadBoardAsync(Guid user, Guid wid, string kind, Guid id, CancellationToken ct)
    {
        await RequireBoardAsync(user, wid, kind, id, false, ct);
        return await LayoutAsync(wid, id, ct);
    }

    public async Task<BoardLayout> ChangeColumnAsync(Guid user, Guid wid, string kind, Guid id, BoardColumnRequest input, CancellationToken ct)
    {
        await using var tx = await unit.BeginWriteAsync(ct);
        await RequireBoardAsync(user, wid, kind, id, true, ct);
        var columns = await db.Set<BoardColumn>().Where(x => x.BoardId == id).OrderBy(x => x.Position).ToListAsync(ct);
        var column = input.Id.HasValue ? columns.SingleOrDefault(x => x.Id == input.Id) ?? throw Missing() : null;
        if (column != null) columns.Remove(column);
        if (input.Remove)
        {
            if (column == null) throw Invalid();
            // Keep manual membership, including tasks currently in the recycle bin.
            await db.Set<BoardTaskPosition>().Where(x => x.BoardId == id && x.ColumnId == column.Id)
                .ExecuteUpdateAsync(set => set.SetProperty(x => x.ColumnId, (Guid?)null), ct);
            db.Remove(column);
        }
        else
        {
            var name = input.Name?.Trim();
            if (string.IsNullOrEmpty(name) || name.Length > 60 ||
                input.Color is not ("primary" or "success" or "warning" or "destructive" or "muted") ||
                input.Index is not int index || index < 0 || index > columns.Count ||
                columns.Any(x => string.Equals(x.Name, name, StringComparison.OrdinalIgnoreCase))) throw Invalid();
            if (column == null)
            {
                column = new BoardColumn { BoardId = id, Id = Guid.NewGuid(), Name = name, Color = input.Color };
                db.Add(column);
            }
            column.Name = name;
            column.Color = input.Color;
            columns.Insert(index, column);
        }
        for (var i = 0; i < columns.Count; i++) columns[i].Position = i;
        await db.SaveChangesAsync(ct);
        var result = await LayoutAsync(wid, id, ct);
        await tx.CommitAsync(ct);
        return result;
    }

    public async Task<BoardLayout> MoveCardAsync(Guid user, Guid wid, string kind, Guid id, BoardMoveRequest input, CancellationToken ct)
    {
        await using var tx = await unit.BeginWriteAsync(ct);
        var board = await RequireBoardAsync(user, wid, kind, id, false, ct);
        var cards = db.Set<BoardTaskPosition>().Where(x => x.BoardId == id);
        if (input.Remove)
        {
            if (!IsManual(board)) throw Invalid();
            var card = await cards.SingleOrDefaultAsync(x => x.TaskId == input.TaskId, ct) ?? throw Missing();
            db.Remove(card);
        }
        else
        {
            var ids = input.OrderedTaskIds;
            if (ids == null || !ids.Contains(input.TaskId) || ids.Distinct().Count() != ids.Length) throw Invalid();
            if (input.ColumnId.HasValue && !await db.Set<BoardColumn>().AnyAsync(
                x => x.BoardId == id && x.Id == input.ColumnId, ct)) throw Invalid();
            var candidates = db.Tasks.Where(x => x.WorkspaceId == wid && ids.Contains(x.Id));
            var scope = board.GetProperty("scope");
            if (Field(scope, "kind") == "project")
            {
                var projectId = Guid.Parse(Field(scope, "projectId")!);
                candidates = candidates.Where(x => x.ProjectId == projectId);
            }
            if (await candidates.CountAsync(ct) != ids.Length) throw Invalid();

            // A filtered reorder must not move hidden cards or undo another member's cross-column move.
            var positions = await cards.Where(x => x.ColumnId == input.ColumnId || ids.Contains(x.TaskId))
                .OrderBy(x => x.Position).ThenBy(x => x.TaskId).ToListAsync(ct);
            var targetSlots = positions.Where(x => x.ColumnId == input.ColumnId).ToArray();
            var byTask = positions.ToDictionary(x => x.TaskId);
            var ordered = new List<BoardTaskPosition>();
            foreach (var taskId in ids)
            {
                byTask.TryGetValue(taskId, out var card);
                if (taskId != input.TaskId && (card?.ColumnId != input.ColumnId || (card == null && IsManual(board))))
                    throw Invalid();
                if (card == null)
                {
                    card = new BoardTaskPosition { BoardId = id, TaskId = taskId };
                    db.Add(card);
                }
                card.ColumnId = input.ColumnId;
                ordered.Add(card);
            }
            var visible = ids.ToHashSet();
            // Replace only the visible slots, preserving the order and slots of filtered-out cards.
            var next = 0;
            var position = 0;
            foreach (var slot in targetSlots)
            {
                var card = visible.Contains(slot.TaskId) ? ordered[next++] : slot;
                card.Position = position++;
            }
            while (next < ordered.Count) ordered[next++].Position = position++;
        }
        await db.SaveChangesAsync(ct);
        var result = await LayoutAsync(wid, id, ct);
        await tx.CommitAsync(ct);
        return result;
    }
}
