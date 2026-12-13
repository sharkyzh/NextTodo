using System.Data.Common;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore.Diagnostics;

namespace NextTodo.Infrastructure.Persistence;

public sealed class SqliteForeignKeyInterceptor : DbConnectionInterceptor
{
    private const string PragmaSql = "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;";

    private static void RegisterSearch(DbConnection connection)
    {
        if (connection is SqliteConnection sqlite)
        {
            sqlite.CreateFunction<string, string, bool>("nexttodo_contains_ignore_case",
                NextTodoDbContext.ContainsIgnoreCase, isDeterministic: true);
        }
    }

    public override void ConnectionOpened(DbConnection connection, ConnectionEndEventData eventData)
    {
        RegisterSearch(connection);
        using var command = connection.CreateCommand();
        command.CommandText = PragmaSql;
        command.ExecuteNonQuery();
    }

    public override async Task ConnectionOpenedAsync(
        DbConnection connection,
        ConnectionEndEventData eventData,
        CancellationToken cancellationToken = default)
    {
        RegisterSearch(connection);
        await using var command = connection.CreateCommand();
        command.CommandText = PragmaSql;
        await command.ExecuteNonQueryAsync(cancellationToken);
    }
}
