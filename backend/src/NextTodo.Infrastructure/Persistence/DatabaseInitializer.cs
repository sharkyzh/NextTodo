using System.Data;
using System.Security.Cryptography;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.DependencyInjection;
using NextTodo.Application.Accounts;
using NextTodo.Application.Contracts;
using NextTodo.Domain;

namespace NextTodo.Infrastructure.Persistence;

public static class DatabaseInitializer
{
    public const int SchemaVersion = 15;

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
            // Reserve the local credential before creating tables so a path/permission failure is retryable.
            string? initializationHash = null;
            if (!isInMemory && !string.IsNullOrWhiteSpace(csb.DataSource)
                && (!File.Exists(csb.DataSource)
                    || !await db.GetService<IRelationalDatabaseCreator>().HasTablesAsync(cancellationToken)))
            {
                initializationHash = AdminInitialization.Issue(csb.DataSource, scope.ServiceProvider);
            }
            var created = await db.Database.EnsureCreatedAsync(cancellationToken);
            var storageId = await EnsureSchemaUpgradesAsync(db, cancellationToken);

            if (!isInMemory && !string.IsNullOrWhiteSpace(csb.DataSource))
            {
                await db.Database.ExecuteSqlRawAsync("PRAGMA journal_mode=WAL;", cancellationToken);
            }

            if (enableDemoSeed)
            {
                var seeder = scope.ServiceProvider.GetRequiredService<DemoDataSeeder>();
                await seeder.SeedIfEmptyAsync(cancellationToken);
            }

            if (created)
            {
                var admin = new User
                {
                    Id = Guid.NewGuid(),
                    Email = "admin",
                    Username = "admin",
                    DisplayName = "admin",
                    AdminRole = "root",
                    ResetHash = initializationHash,
                    CreatedAt = scope.ServiceProvider.GetRequiredService<TimeProvider>().GetUtcNow().UtcDateTime
                };
                // Discard the random password. Only the one-time setup code can establish the first password.
                admin.PasswordHash = scope.ServiceProvider.GetRequiredService<IAccountPasswordHasher>()
                    .HashPassword(admin, Convert.ToHexString(RandomNumberGenerator.GetBytes(32)));
                db.Users.Add(admin);
                var accounts = scope.ServiceProvider.GetRequiredService<AccountUseCases>();
                await accounts.ActivateAsync(admin, scope.ServiceProvider.GetRequiredService<SiteDefaults>().Settings, cancellationToken);
                await db.SaveChangesAsync(cancellationToken);
            }

            // A bad attachment path can be fixed on restart, but EnsureCreated will only return true once.
            if (scope.ServiceProvider.GetService<LocalAttachmentFileStore>() is { } attachmentFiles)
            {
                var referencedFiles = await db.TaskAttachments.Select(attachment => attachment.StoragePath).ToListAsync(cancellationToken);
                var pathComparer = OperatingSystem.IsWindows() ? StringComparer.OrdinalIgnoreCase : StringComparer.Ordinal;
                attachmentFiles.CleanOrphans(storageId, referencedFiles.ToHashSet(pathComparer), cancellationToken);
            }

            // Maintenance access and administrator protection also check the configured root IDs.
            var adminId = await db.Users.Where(u => u.Email == "admin" && u.AdminRole == "root")
                .Select(u => (Guid?)u.Id).SingleOrDefaultAsync(cancellationToken);
            if (adminId is Guid id)
                scope.ServiceProvider.GetRequiredService<SiteDefaults>().Roots.Add(id);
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

        if (version < 3)
        {
            await UpgradeAdministrationAsync(db, ct);
        }

        if (version < 4)
        {
            var columns = await ReadColumnNamesAsync(db, "PRAGMA table_info('Tasks');", ct);
            string[] definitions =
            [
                "DeletedAt TEXT", "PlannedStartAt TEXT", "PlannedEndAt TEXT",
                "ReminderOffsets TEXT", "NextRelativeReminderAt TEXT", "EmailReminder INTEGER NOT NULL DEFAULT 0",
                "RecurrenceWeekdays TEXT", "RecurrenceTimeZone TEXT",
                "RepeatFromCompletion INTEGER NOT NULL DEFAULT 0", "RecurrenceRemaining INTEGER"
            ];
            // The earliest profile-only databases have no task tables.
            if (columns.Count > 0)
            {
                foreach (var definition in definitions)
                {
                    if (columns.Contains(definition.Split(' ')[0])) continue;
                    command.CommandText = $"ALTER TABLE [Tasks] ADD COLUMN {definition};";
                    await command.ExecuteNonQueryAsync(ct);
                }
                await db.Database.ExecuteSqlRawAsync(TaskCollaboration.SchemaSql, ct);
            }
            await db.Database.ExecuteSqlRawAsync(WorkspaceLibrary.SchemaSql, ct);
        }

        if (version < 5)
        {
            await db.Database.ExecuteSqlRawAsync("""
                CREATE TABLE IF NOT EXISTS "SmtpConfigurations" (
                    "Id" INTEGER PRIMARY KEY CHECK ("Id" = 1),
                    "Host" TEXT NOT NULL,
                    "Port" INTEGER NOT NULL DEFAULT 587,
                    "From" TEXT NOT NULL,
                    "User" TEXT NULL,
                    "Password" TEXT NULL
                );
                """, ct);
        }

        if (version < 6)
        {
            var columns = await ReadColumnNamesAsync(db, "PRAGMA table_info('Users');", ct);
            if (!columns.Contains("Username"))
            {
                await db.Database.ExecuteSqlRawAsync("""
                    ALTER TABLE "Users" ADD COLUMN "Username" TEXT COLLATE NOCASE;
                    UPDATE "Users" SET "Username" = 'admin' WHERE "Email" = 'admin';
                    CREATE UNIQUE INDEX "IX_Users_Username" ON "Users" ("Username");
                    """, ct);
            }
        }

        if (version < 7)
        {
            await db.Database.ExecuteSqlRawAsync(PushQueue.SchemaSql, ct);
        }
        if (version < 8)
        {
            await db.Database.ExecuteSqlRawAsync(PushBindings.SchemaSql, ct);
        }
        if (version < 9)
        {
            await AddColumnsAsync(db, ct, "PushChannels", "Creation INTEGER NOT NULL DEFAULT 0");
        }
        if (version < 10)
        {
            await AddColumnsAsync(db, ct, "PushChannels", "StatusChange INTEGER NOT NULL DEFAULT 0");
            await AddColumnsAsync(db, ct, "PushDeliveries", "PreviousStatus INTEGER", "NewStatus INTEGER");
        }

        if (version < 11)
        {
            await db.Database.ExecuteSqlRawAsync(PushQueue.ProjectScopeSql, ct);
        }
        if (version < 12)
        {
            await AddColumnsAsync(db, ct, "PushChannels", "Deletion INTEGER NOT NULL DEFAULT 0");
        }

        command.CommandText = """SELECT "StorageId" FROM "AttachmentStorage" WHERE "Id" = 1;""";
        if (await command.ExecuteScalarAsync(ct) is not string storageId || !Guid.TryParseExact(storageId, "N", out _))
        {
            throw new InvalidOperationException("Missing or invalid attachment storage identity.");
        }

        if (version < 13)
        {
            await db.Database.ExecuteSqlRawAsync(WorkspaceLibrary.BoardSchemaSql, ct);
        }

        if (version < 14)
        {
            await AddColumnsAsync(db, ct, "PushDeliveries", "WebhookPayload TEXT");
            await db.Database.ExecuteSqlRawAsync("""
                DROP INDEX IF EXISTS IX_PushChannels_WorkspaceId_Platform;
                CREATE UNIQUE INDEX IX_PushChannels_WorkspaceId_Platform ON PushChannels (WorkspaceId, Platform)
                    WHERE UserId IS NULL AND Platform <> 'webhook';
                """, ct);
        }

        if (version < 15)
        {
            await db.Database.ExecuteSqlRawAsync(McpAccessToken.SchemaSql, ct);
        }

        if (version < SchemaVersion)
        {
            command.CommandText = $"PRAGMA user_version = {SchemaVersion};";
            await command.ExecuteNonQueryAsync(ct);
        }

        await transaction.CommitAsync(ct);
        return storageId;
    }

    private static async Task AddColumnsAsync(NextTodoDbContext db, CancellationToken ct, string table, params string[] definitions)
    {
        // EnsureCreated already includes these columns on a new database.
        var columns = await ReadColumnNamesAsync(db, $"PRAGMA table_info('{table}');", ct);
        await using var command = db.Database.GetDbConnection().CreateCommand();
        command.Transaction = db.Database.CurrentTransaction!.GetDbTransaction();
        foreach (var definition in definitions)
        {
            if (columns.Contains(definition.Split(' ')[0])) continue;
            command.CommandText = $"ALTER TABLE [{table}] ADD COLUMN {definition};";
            await command.ExecuteNonQueryAsync(ct);
        }
    }

    private static async Task UpgradeAdministrationAsync(NextTodoDbContext db, CancellationToken ct)
    {
        await AddColumnsAsync(db, ct, "Users", "Status TEXT NOT NULL DEFAULT 'active'", "AdminRole TEXT NOT NULL DEFAULT 'none'",
            "LastLoginAt TEXT", "ReviewedAt TEXT", "Reason TEXT NOT NULL DEFAULT ''", "Rejection TEXT NOT NULL DEFAULT ''",
            "InvitedTeamId TEXT", "PendingInviteHash TEXT", "CreateLimit INTEGER", "UserMb INTEGER",
            "ResetHash TEXT", "ResetExpiresAt TEXT");
        await AddColumnsAsync(db, ct, "Workspaces", "Disabled INTEGER NOT NULL DEFAULT 0", "MemberLimit INTEGER", "TeamMb INTEGER",
            "InviteRevoked INTEGER NOT NULL DEFAULT 0", "InviteExpiresAt TEXT", "InviteUses INTEGER NOT NULL DEFAULT 0",
            "InviteLimit INTEGER NOT NULL DEFAULT -1", "AllowRegistration INTEGER NOT NULL DEFAULT 1");
        await AddColumnsAsync(db, ct, "TaskAttachments", "UploadedByUserId TEXT");
        await db.Database.ExecuteSqlRawAsync("""
            CREATE TABLE IF NOT EXISTS SiteConfigurations (Id INTEGER PRIMARY KEY, Json TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS AdminEvents (Id INTEGER PRIMARY KEY AUTOINCREMENT, At TEXT NOT NULL,
                ActorId TEXT NOT NULL, Action TEXT NOT NULL, Target TEXT NOT NULL, Detail TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS InviteUses (Id INTEGER PRIMARY KEY AUTOINCREMENT, At TEXT NOT NULL,
                WorkspaceId TEXT NOT NULL, UserId TEXT NOT NULL);
            """, ct);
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
