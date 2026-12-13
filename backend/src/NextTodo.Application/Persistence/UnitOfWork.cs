namespace NextTodo.Application.Persistence;

public interface IUnitOfWork
{
    Task<IWriteTransaction> BeginWriteAsync(CancellationToken cancellationToken);
    Task SaveChangesAsync(CancellationToken cancellationToken);
    void ClearTracking();
}

public interface IWriteTransaction : IAsyncDisposable
{
    Task CommitAsync(CancellationToken cancellationToken);
}

public sealed class StoreConstraintException(Exception innerException)
    : Exception("The data store rejected a constraint violation.", innerException);

public sealed class StoreConcurrencyException(Exception innerException)
    : Exception("The data changed before the update could be saved.", innerException);
