using Microsoft.AspNetCore.Identity;
using NextTodo.Application.Accounts;
using NextTodo.Domain;

namespace NextTodo.Infrastructure.Security;

internal sealed class AccountPasswordHasher(IPasswordHasher<User> passwordHasher) : IAccountPasswordHasher
{
    public string HashPassword(User user, string password) => passwordHasher.HashPassword(user, password);

    public PasswordHashVerification VerifyHashedPassword(User user, string hash, string password)
        => passwordHasher.VerifyHashedPassword(user, hash, password) switch
        {
            PasswordVerificationResult.Success => PasswordHashVerification.Success,
            PasswordVerificationResult.SuccessRehashNeeded => PasswordHashVerification.RehashNeeded,
            _ => PasswordHashVerification.Failed
        };
}
