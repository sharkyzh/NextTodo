using System.Data;
using System.Data.Common;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using NextTodo.Application.Persistence;

namespace NextTodo.Infrastructure.Persistence;

public static class SqliteTransactionHelper
{
    public const int SqliteConstraintErrorCode = 19;

    public static async Task<SqliteWriteTransaction> BeginImmediateAsync(
        NextTodoDbContext db,
        CancellationToken cancellationToken = default)
    {
        var connection = db.Database.GetDbConnection();
        if (connection is SqliteConnection sqliteConnection)
        {
            var openedConnection = false;
            SqliteTransaction? sqliteTx = null;
            IDbContextTransaction? efTx = null;

            try
            {
                if (sqliteConnection.State != ConnectionState.Open)
                {
                    await db.Database.OpenConnectionAsync(cancellationToken);
                    openedConnection = true;
                }

                cancellationToken.ThrowIfCancellationRequested();
                sqliteTx = sqliteConnection.BeginTransaction(deferred: false);
                efTx = await db.Database.UseTransactionAsync(sqliteTx, cancellationToken)
                    ?? throw new InvalidOperationException("Failed to enlist SQLite immediate transaction into DbContext.");

                return new SqliteWriteTransaction(db, efTx, sqliteTx, openedConnection);
            }
            catch
            {
                if (efTx is not null)
                {
                    await efTx.DisposeAsync();
                }

                if (sqliteTx is not null)
                {
                    await sqliteTx.DisposeAsync();
                }

                if (openedConnection)
                {
                    await db.Database.CloseConnectionAsync();
                }

                throw;
            }
        }

        var fallbackTx = await db.Database.BeginTransactionAsync(cancellationToken);
        return new SqliteWriteTransaction(db, fallbackTx, sqliteTransaction: null, openedConnection: false);
    }

    public static bool IsConstraintViolation(DbUpdateException exception)
        => exception.InnerException is SqliteException { SqliteErrorCode: SqliteConstraintErrorCode };
}

public sealed class SqliteWriteTransaction : IWriteTransaction
{
    private readonly NextTodoDbContext _db;
    private readonly IDbContextTransaction _efTransaction;
    private readonly DbTransaction? _sqliteTransaction;
    private readonly bool _openedConnection;
    private bool _committed;
    private bool _disposed;

    internal SqliteWriteTransaction(
        NextTodoDbContext db,
        IDbContextTransaction efTransaction,
        DbTransaction? sqliteTransaction,
        bool openedConnection)
    {
        _db = db;
        _efTransaction = efTransaction;
        _sqliteTransaction = sqliteTransaction;
        _openedConnection = openedConnection;
    }

    public async Task CommitAsync(CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);
        await _efTransaction.CommitAsync(cancellationToken);
        _committed = true;
    }

    public async ValueTask DisposeAsync()
    {
        if (_disposed)
        {
            return;
        }

        _disposed = true;

        try
        {
            if (!_committed && (_sqliteTransaction is null || _sqliteTransaction.Connection is not null))
            {
                await _efTransaction.RollbackAsync();
            }
        }
        finally
        {
            await _efTransaction.DisposeAsync();

            if (_sqliteTransaction is not null)
            {
                await _sqliteTransaction.DisposeAsync();
            }

            if (_openedConnection)
            {
                await _db.Database.CloseConnectionAsync();
            }
        }
    }
}
