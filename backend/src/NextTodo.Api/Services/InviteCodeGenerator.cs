using System.Security.Cryptography;
using Microsoft.EntityFrameworkCore;
using NextTodo.Api.Data;

namespace NextTodo.Api.Services;

public sealed class InviteCodeGenerator(NextTodoDbContext db)
{
    private const string Alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    private const int CodeLength = 10;

    public async Task<string> GenerateUniqueAsync(CancellationToken cancellationToken = default)
    {
        for (var attempt = 0; attempt < 20; attempt++)
        {
            var code = GenerateRandomCode();
            var exists = await db.Workspaces
                .AsNoTracking()
                .AnyAsync(w => w.InviteCode == code, cancellationToken);
            if (!exists)
            {
                return code;
            }
        }

        throw new InvalidOperationException("Failed to generate a unique workspace invite code.");
    }

    private static string GenerateRandomCode()
    {
        return RandomNumberGenerator.GetString(Alphabet, CodeLength);
    }
}
