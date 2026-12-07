using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

namespace NextTodo.Api.Data;

public static class DatabaseInitializer
{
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

        await db.Database.EnsureCreatedAsync(cancellationToken);

        var csb = new SqliteConnectionStringBuilder(resolvedConnectionString);
        var isFileBacked = !string.IsNullOrWhiteSpace(csb.DataSource)
            && !string.Equals(csb.DataSource, ":memory:", StringComparison.OrdinalIgnoreCase)
            && csb.Mode != SqliteOpenMode.Memory;

        if (isFileBacked)
        {
            await db.Database.ExecuteSqlRawAsync("PRAGMA journal_mode=WAL;", cancellationToken);
        }

        if (enableDemoSeed)
        {
            var seeder = scope.ServiceProvider.GetRequiredService<DemoDataSeeder>();
            await seeder.SeedIfEmptyAsync(cancellationToken);
        }
    }
}
