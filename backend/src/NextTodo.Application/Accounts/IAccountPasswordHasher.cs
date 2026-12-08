using NextTodo.Domain;

namespace NextTodo.Application.Accounts;

public interface IAccountPasswordHasher
{
    string HashPassword(User user, string password);
    PasswordHashVerification VerifyHashedPassword(User user, string hash, string password);
}

public enum PasswordHashVerification
{
    Failed,
    Success,
    RehashNeeded
}
