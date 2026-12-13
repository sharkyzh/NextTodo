using Microsoft.EntityFrameworkCore;
using NextTodo.Domain;

namespace NextTodo.Infrastructure.Persistence;

internal sealed partial class EfNextTodoStore
{
    public Task<User?> FindUserByEmailAsync(string email, CancellationToken cancellationToken)
        => _db.Users.FirstOrDefaultAsync(user => user.Email == email, cancellationToken);

    public Task<User?> FindUserAsync(Guid userId, CancellationToken cancellationToken)
        => _db.Users.AsNoTracking().FirstOrDefaultAsync(user => user.Id == userId, cancellationToken);

    public Task<User?> FindUserForUpdateAsync(Guid userId, CancellationToken cancellationToken)
        => _db.Users.FirstOrDefaultAsync(user => user.Id == userId, cancellationToken);

    public Task<bool> UserExistsAsync(Guid userId, CancellationToken cancellationToken)
        => _db.Users.AsNoTracking().AnyAsync(user => user.Id == userId, cancellationToken);

    public Task<bool> EmailExistsAsync(string email, CancellationToken cancellationToken)
        => _db.Users.AsNoTracking().AnyAsync(user => user.Email == email, cancellationToken);

    public Task<int?> GetTokenVersionAsync(Guid userId, CancellationToken cancellationToken)
        => _db.Users.Where(user => user.Id == userId)
            .Select(user => (int?)user.TokenVersion).SingleOrDefaultAsync(cancellationToken);

    public async Task<bool> ChangePasswordHashAsync(
        Guid userId, string oldHash, string newHash, bool revokeSessions, CancellationToken cancellationToken)
        => await _db.Users
            .Where(user => user.Id == userId && user.PasswordHash == oldHash)
            .ExecuteUpdateAsync(setters => setters
                .SetProperty(user => user.PasswordHash, newHash)
                .SetProperty(user => user.TokenVersion, user => user.TokenVersion + (revokeSessions ? 1 : 0)),
                cancellationToken) == 1;

    public Task<string?> GetUserDisplayNameAsync(Guid userId, CancellationToken cancellationToken)
        => _db.Users.AsNoTracking().Where(user => user.Id == userId)
            .Select(user => (string?)user.DisplayName).FirstOrDefaultAsync(cancellationToken);

    public Task<string?> GetUserLocaleAsync(Guid userId, CancellationToken cancellationToken)
        => _db.Users.AsNoTracking().Where(user => user.Id == userId)
            .Select(user => (string?)user.Locale).FirstOrDefaultAsync(cancellationToken);

    public void Add(User user) => _db.Users.Add(user);
}
