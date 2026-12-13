using System.Data;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.DependencyInjection;

namespace NextTodo.Infrastructure.Persistence;

public static class DatabaseInitializer
{
    private const int SchemaVersion = 2;

    public static string ResolveConnectionString(string? configuredConnectionString, string contentRootPath)
    {
        var raw = string.IsNullOrWhiteSpace(configuredConnectionString)
            ? "Data Source=data/nexttodo.db"
            : configuredConnectionString;

        var builder = new SqliteConnectionStringBuilder(raw);
        if (!string.IsNullOrWhiteSpace(builder.DataSource)
            && !string.Equals(builder.DataSource, ":memory:", StringComparison.OrdinalIgnoreCase)
            && builder.Mode != SqliteOpenMode.Memory)
        {
            var fullPath = Path.IsPathRooted(builder.DataSource)
                ? builder.DataSource
                : Path.GetFullPath(Path.Combine(contentRootPath, builder.DataSource));

            var directory = Path.GetDirectoryName(fullPath);
            if (!string.IsNullOrWhiteSpace(directory))
            {
                Directory.CreateDirectory(directory);
            }

            builder.DataSource = fullPath;
        }

        return builder.ToString();
    }

    public static async Task InitializeAsync(
        IServiceProvider services,
        string resolvedConnectionString,
        bool enableDemoSeed,
        CancellationToken cancellationToken = default)
    {
        using var scope = services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();

        var csb = new SqliteConnectionStringBuilder(resolvedConnectionString);
        var isInMemory = string.Equals(csb.DataSource, ":memory:", StringComparison.OrdinalIgnoreCase)
            || csb.Mode == SqliteOpenMode.Memory;
        var openForInitialization = isInMemory && db.Database.GetDbConnection().State != ConnectionState.Open;
        if (openForInitialization)
        {
            await db.Database.OpenConnectionAsync(cancellationToken);
        }

        try
        {
            await db.Database.EnsureCreatedAsync(cancellationToken);
            var storageId = await EnsureSchemaUpgradesAsync(db, cancellationToken);

            if (scope.ServiceProvider.GetService<LocalAttachmentFileStore>() is { } attachmentFiles)
            {
                var referencedFiles = await db.TaskAttachments.Select(attachment => attachment.StoragePath).ToListAsync(cancellationToken);
                var pathComparer = OperatingSystem.IsWindows() ? StringComparer.OrdinalIgnoreCase : StringComparer.Ordinal;
                attachmentFiles.CleanOrphans(storageId, referencedFiles.ToHashSet(pathComparer), cancellationToken);
            }

            if (!isInMemory && !string.IsNullOrWhiteSpace(csb.DataSource))
            {
                await db.Database.ExecuteSqlRawAsync("PRAGMA journal_mode=WAL;", cancellationToken);
            }

            if (enableDemoSeed)
            {
                var seeder = scope.ServiceProvider.GetRequiredService<DemoDataSeeder>();
                await seeder.SeedIfEmptyAsync(cancellationToken);
            }
        }
        finally
        {
            if (openForInitialization)
            {
                await db.Database.CloseConnectionAsync();
            }
        }
    }

    private static async Task<string> EnsureSchemaUpgradesAsync(NextTodoDbContext db, CancellationToken ct)
    {
        await using var transaction = await SqliteTransactionHelper.BeginImmediateAsync(db, ct);
        await using var command = db.Database.GetDbConnection().CreateCommand();
        command.Transaction = db.Database.CurrentTransaction!.GetDbTransaction();
        command.CommandText = "PRAGMA user_version;";
        var version = Convert.ToInt32(await command.ExecuteScalarAsync(ct));
        if (version is < 0 or > SchemaVersion)
        {
            throw new InvalidOperationException($"Unsupported NextTodo database version {version}. Expected at most {SchemaVersion}.");
        }

        if (version < 1)
        {
            await UpgradeLegacySchemaAsync(db, ct);
        }

        if (version < 2)
        {
            var columns = await ReadColumnNamesAsync(db, "PRAGMA table_info('Users');", ct);
            if (!columns.Contains("TokenVersion"))
            {
                await db.Database.ExecuteSqlRawAsync("""ALTER TABLE "Users" ADD COLUMN "TokenVersion" INTEGER NOT NULL DEFAULT 0;""", ct);
            }

            await db.Database.ExecuteSqlRawAsync("""
                CREATE TABLE IF NOT EXISTS "AttachmentStorage" (
                    "Id" INTEGER PRIMARY KEY CHECK ("Id" = 1), "StorageId" TEXT NOT NULL
                );
                INSERT OR IGNORE INTO "AttachmentStorage" VALUES (1, lower(hex(randomblob(16))));
                """, ct);
        }

        command.CommandText = """SELECT "StorageId" FROM "AttachmentStorage" WHERE "Id" = 1;""";
        if (await command.ExecuteScalarAsync(ct) is not string storageId || !Guid.TryParseExact(storageId, "N", out _))
        {
            throw new InvalidOperationException("Missing or invalid attachment storage identity.");
        }

        if (version < SchemaVersion)
        {
            command.CommandText = $"PRAGMA user_version = {SchemaVersion};";
            await command.ExecuteNonQueryAsync(ct);
        }

        await transaction.CommitAsync(ct);
        return storageId;
    }

    private static async Task UpgradeLegacySchemaAsync(NextTodoDbContext db, CancellationToken ct)
    {
        var userColumns = await ReadColumnNamesAsync(db, "PRAGMA table_info('Users');", ct);
        if (!userColumns.Contains("Locale"))
        {
            await db.Database.ExecuteSqlRawAsync("""ALTER TABLE "Users" ADD COLUMN "Locale" TEXT NOT NULL DEFAULT 'zh-CN';""", ct);
        }
        if (!userColumns.Contains("ThemeMode"))
        {
            await db.Database.ExecuteSqlRawAsync("""ALTER TABLE "Users" ADD COLUMN "ThemeMode" TEXT NOT NULL DEFAULT 'system';""", ct);
        }
        if (!userColumns.Contains("ThemePalette"))
        {
            await db.Database.ExecuteSqlRawAsync("""ALTER TABLE "Users" ADD COLUMN "ThemePalette" TEXT NOT NULL DEFAULT 'indigo';""", ct);
        }
        if (!userColumns.Contains("LiquidGlassEnabled"))
        {
            await db.Database.ExecuteSqlRawAsync("""
                ALTER TABLE "Users" ADD COLUMN "LiquidGlassEnabled" INTEGER NOT NULL DEFAULT 0;
                UPDATE "Users" SET "LiquidGlassEnabled" = 1, "ThemePalette" = 'indigo' WHERE "ThemePalette" = 'liquid-glass';
                """, ct);
        }
        if (!userColumns.Contains("TaskDetailsPlacement"))
        {
            await db.Database.ExecuteSqlRawAsync("""ALTER TABLE "Users" ADD COLUMN "TaskDetailsPlacement" TEXT NOT NULL DEFAULT 'center';""", ct);
        }
        if (!userColumns.Contains("TaskDetailsWidth"))
        {
            await db.Database.ExecuteSqlRawAsync("""ALTER TABLE "Users" ADD COLUMN "TaskDetailsWidth" TEXT NOT NULL DEFAULT 'wide';""", ct);
        }
        if (!userColumns.Contains("ListDensity"))
        {
            await db.Database.ExecuteSqlRawAsync("""ALTER TABLE "Users" ADD COLUMN "ListDensity" TEXT NOT NULL DEFAULT 'comfortable';""", ct);
        }
        if (!userColumns.Contains("DefaultView"))
        {
            await db.Database.ExecuteSqlRawAsync("""ALTER TABLE "Users" ADD COLUMN "DefaultView" TEXT NOT NULL DEFAULT 'today';""", ct);
        }

        var taskColumns = await ReadColumnNamesAsync(db, "PRAGMA table_info('Tasks');", ct);
        if (taskColumns.Count > 0 && !taskColumns.Contains("ManuallyArchivedAt"))
        {
            await db.Database.ExecuteSqlRawAsync("""ALTER TABLE "Tasks" ADD COLUMN "ManuallyArchivedAt" TEXT NULL;""", ct);
        }

        var notificationColumns = await ReadColumnNamesAsync(db, "PRAGMA table_info('Notifications');", ct);
        if (!notificationColumns.Contains("ActorDisplayName"))
        {
            await db.Database.ExecuteSqlRawAsync("""ALTER TABLE "Notifications" ADD COLUMN "ActorDisplayName" TEXT NULL;""", ct);
        }
        if (!notificationColumns.Contains("TaskTitle"))
        {
            await db.Database.ExecuteSqlRawAsync("""ALTER TABLE "Notifications" ADD COLUMN "TaskTitle" TEXT NULL;""", ct);
        }
        if (!notificationColumns.Contains("HasDueAt"))
        {
            await db.Database.ExecuteSqlRawAsync("""ALTER TABLE "Notifications" ADD COLUMN "HasDueAt" INTEGER NULL;""", ct);
        }

        await db.Database.ExecuteSqlRawAsync("""
            CREATE TABLE IF NOT EXISTS "TaskAttachments" (
                "Id" TEXT NOT NULL PRIMARY KEY,
                "TaskId" TEXT NOT NULL REFERENCES "Tasks" ("Id") ON DELETE CASCADE,
                "FileName" TEXT NOT NULL,
                "StoragePath" TEXT NOT NULL,
                "SizeBytes" INTEGER NOT NULL,
                "PreviewContentType" TEXT NULL,
                "CreatedAt" TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS "IX_TaskAttachments_TaskId_CreatedAt" ON "TaskAttachments" ("TaskId", "CreatedAt");
            """, ct);
    }

    private static async Task<HashSet<string>> ReadColumnNamesAsync(NextTodoDbContext db, string pragma, CancellationToken ct)
    {
        await using var command = db.Database.GetDbConnection().CreateCommand();
        command.CommandText = pragma;
        command.Transaction = db.Database.CurrentTransaction!.GetDbTransaction();

        var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        await using var reader = await command.ExecuteReaderAsync(ct);
        var nameOrdinal = reader.GetOrdinal("name");
        while (await reader.ReadAsync(ct))
        {
            names.Add(reader.GetString(nameOrdinal));
        }

        return names;
    }
}
