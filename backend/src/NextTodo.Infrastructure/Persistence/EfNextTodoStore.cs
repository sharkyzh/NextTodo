using Microsoft.EntityFrameworkCore;
using NextTodo.Application.Persistence;

namespace NextTodo.Infrastructure.Persistence;

internal sealed partial class EfNextTodoStore(NextTodoDbContext db)
    : IUnitOfWork, IUserStore, IWorkspaceStore, IProjectStore, ITagStore, ITaskStore, ISubtaskStore, INotificationStore, ITaskAttachmentStore
{
    private readonly NextTodoDbContext _db = db;

    public void ClearTracking()
    {
        _pushEvents.Clear();
        _db.ChangeTracker.Clear();
    }

    public async Task<IWriteTransaction> BeginWriteAsync(CancellationToken cancellationToken)
        => await SqliteTransactionHelper.BeginImmediateAsync(_db, cancellationToken);

    public async Task SaveChangesAsync(CancellationToken cancellationToken)
    {
        try
        {
            await PushQueue.EnqueueAsync(_db, _pushEvents, cancellationToken);
            _pushEvents.Clear();
            await _db.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateConcurrencyException ex)
        {
            _db.ChangeTracker.Clear();
            throw new StoreConcurrencyException(ex);
        }
        catch (DbUpdateException ex) when (SqliteTransactionHelper.IsConstraintViolation(ex))
        {
            _db.ChangeTracker.Clear();
            throw new StoreConstraintException(ex);
        }
    }
}
