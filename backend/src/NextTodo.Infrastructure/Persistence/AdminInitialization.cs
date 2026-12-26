using System.Security.Cryptography;
using System.Text;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using NextTodo.Application.Accounts;

namespace NextTodo.Infrastructure.Persistence;

internal static class AdminInitialization
{
    // Distinguish a pending first sign-in from a time-limited mail reset, even for legacy accounts.
    internal const string HashPrefix = "admin-init:";
    private const string Suffix = ".admin-init.txt";

    internal static string Issue(string databasePath, IServiceProvider services)
    {
        var root = services.GetRequiredService<IHostEnvironment>().ContentRootPath;
        var configured = services.GetRequiredService<IConfiguration>()["webroot"];
        var webRoot = Path.GetFullPath(string.IsNullOrWhiteSpace(configured) ? "wwwroot" : configured, root);
        var path = databasePath + Suffix;
        foreach (var directory in new[] { webRoot, Path.GetFullPath("../frontend", root) })
        {
            var relative = Path.GetRelativePath(directory, path);
            if (!Path.IsPathRooted(relative) && !relative.StartsWith($"..{Path.DirectorySeparatorChar}", StringComparison.Ordinal))
                throw new InvalidOperationException("Store the database and administrator setup file outside the web root.");
        }

        var options = new FileStreamOptions { Mode = FileMode.CreateNew, Access = FileAccess.Write, Share = FileShare.None };
        if (!OperatingSystem.IsWindows()) options.UnixCreateMode = UnixFileMode.UserRead | UnixFileMode.UserWrite;
        var code = Convert.ToHexString(RandomNumberGenerator.GetBytes(16));
        using var file = new FileStream(path, options);
        file.Write(Encoding.ASCII.GetBytes(code));
        file.Flush(flushToDisk: true);
        return HashPrefix + AccountUseCases.HashCodeValue(code);
    }

    internal static void RemoveIfUnchanged(string databasePath, string code)
    {
        try
        {
            var file = new FileInfo(databasePath + Suffix);
            if (file.Exists && !file.Attributes.HasFlag(FileAttributes.ReparsePoint)
                && file.Length == code.Length && File.ReadAllText(file.FullName) == code)
            {
                file.Delete();
            }
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            // The committed reset already invalidated the code. Do not report a failed password change.
        }
    }
}
