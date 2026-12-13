using System.Globalization;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using NextTodo.Application.Persistence;
using NextTodo.Application.Tasks;

namespace NextTodo.Infrastructure.Persistence;

internal sealed partial class LocalAttachmentFileStore : IAttachmentFileStore
{
    private readonly string _root;
    private readonly ILogger<LocalAttachmentFileStore> _logger;
    private readonly TimeProvider _clock;
    private const string Quarantine = ".quarantine";
    private const string TimestampFormat = "yyyyMMddHHmmss";

    public LocalAttachmentFileStore(IConfiguration configuration, IHostEnvironment environment,
        ILogger<LocalAttachmentFileStore> logger, TimeProvider clock)
    {
        var configuredRoot = configuration["Attachments:RootPath"];
        _root = Path.TrimEndingDirectorySeparator(Path.GetFullPath(
            string.IsNullOrWhiteSpace(configuredRoot) ? "data/attachments" : configuredRoot,
            environment.ContentRootPath));
        _logger = logger;
        _clock = clock;

        var configuredWebRoot = configuration["webroot"];
        var webRoot = Path.GetFullPath(string.IsNullOrWhiteSpace(configuredWebRoot) ? "wwwroot" : configuredWebRoot,
            environment.ContentRootPath);
        var relativeToWebRoot = Path.GetRelativePath(webRoot, _root);
        if (!Path.IsPathRooted(relativeToWebRoot) && relativeToWebRoot != ".."
            && !relativeToWebRoot.StartsWith($"..{Path.DirectorySeparatorChar}", StringComparison.Ordinal))
        {
            throw new InvalidOperationException("The attachment directory must be outside the web root.");
        }
    }

    public async Task<StagedAttachment> StageAsync(Guid id, Stream content, CancellationToken ct)
    {
        var path = ResolvePath(StagingPath(id));
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        await using var output = new FileStream(path, FileMode.CreateNew, FileAccess.ReadWrite, FileShare.None, 81920, useAsync: true);
        var buffer = new byte[81920];
        long size = 0;
        int read;
        while ((read = await content.ReadAsync(buffer, ct)) != 0)
        {
            size += read;
            if (size > AttachmentUseCases.MaxFileBytes)
            {
                return new StagedAttachment(size, null);
            }

            await output.WriteAsync(buffer.AsMemory(0, read), ct);
        }

        output.Position = 0;
        var signatureLength = await output.ReadAtLeastAsync(buffer.AsMemory(0, 12), 12, false, ct);
        return new StagedAttachment(size, DetectPreviewType(buffer.AsSpan(0, signatureLength)));
    }

    public void Publish(Guid id, string storagePath)
    {
        var path = ResolvePath(storagePath);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.Move(ResolvePath(StagingPath(id)), path);
    }

    public Stream? OpenRead(string storagePath)
    {
        try
        {
            return new FileStream(ResolvePath(storagePath), FileMode.Open, FileAccess.Read,
                FileShare.Read | FileShare.Delete, 81920, useAsync: true);
        }
        catch (IOException exception) when (exception is FileNotFoundException or DirectoryNotFoundException)
        {
            return null;
        }
    }

    public void TryDeleteStaged(Guid id) => TryDelete(StagingPath(id));

    public void TryDelete(string storagePath)
    {
        try
        {
            File.Delete(ResolvePath(storagePath));
        }
        catch (DirectoryNotFoundException)
        {
            // The file has already been removed.
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            _logger.LogWarning(exception, "Could not remove attachment file {StoragePath}", storagePath);
        }
    }

    internal void CleanOrphans(string storageId, HashSet<string> referencedPaths, CancellationToken ct)
    {
        Directory.CreateDirectory(_root);
        var marker = Path.Combine(_root, ".nexttodo-store");
        if (IsReparsePoint(_root) || IsReparsePoint(marker))
        {
            throw new InvalidOperationException("The attachment directory and its identity file must not be symbolic links.");
        }

        var options = new EnumerationOptions
        {
            RecurseSubdirectories = true,
            MaxRecursionDepth = 3,
            AttributesToSkip = FileAttributes.ReparsePoint
        };
        var paths = Directory.EnumerateFiles(_root, "*", options)
            .Select(path => Path.GetRelativePath(_root, path).Replace(Path.DirectorySeparatorChar, '/'))
            .Where(path => ManagedPath().IsMatch(path));

        if (!File.Exists(marker))
        {
            // Only adopt a pre-versioning directory if the database can identify its files.
            if (paths.Any() && !paths.Any(referencedPaths.Contains))
            {
                throw new InvalidOperationException("The attachment directory contains files unrelated to this database. Check Attachments:RootPath and ConnectionStrings:Default.");
            }

            using var stream = new FileStream(marker, FileMode.CreateNew, FileAccess.Write, FileShare.None);
            using var writer = new StreamWriter(stream);
            writer.Write(storageId);
        }
        else if (File.ReadAllText(marker) != storageId)
        {
            throw new InvalidOperationException("The attachment directory belongs to another database. Check Attachments:RootPath and ConnectionStrings:Default.");
        }

        if (referencedPaths.Count == 0)
        {
            return;
        }

        try
        {
            var now = _clock.GetUtcNow().UtcDateTime;
            var stamp = now.ToString(TimestampFormat, CultureInfo.InvariantCulture);
            foreach (var path in paths)
            {
                ct.ThrowIfCancellationRequested();
                if (!referencedPaths.Contains(path))
                {
                    var destination = ResolvePath(path, stamp);
                    Directory.CreateDirectory(Path.GetDirectoryName(destination)!);
                    File.Move(ResolvePath(path), destination);
                }
            }

            var quarantine = Path.Combine(_root, Quarantine);
            if (!Directory.Exists(quarantine) || IsReparsePoint(quarantine))
            {
                return;
            }

            foreach (var folder in Directory.EnumerateDirectories(quarantine))
            {
                ct.ThrowIfCancellationRequested();
                var batch = Path.GetFileName(folder);
                if (IsReparsePoint(folder) || !DateTime.TryParseExact(batch, TimestampFormat, CultureInfo.InvariantCulture,
                    DateTimeStyles.None, out var created) || now - created < TimeSpan.FromDays(7))
                {
                    continue;
                }
                foreach (var file in Directory.EnumerateFiles(folder, "*", options))
                {
                    ct.ThrowIfCancellationRequested();
                    var path = Path.GetRelativePath(folder, file).Replace(Path.DirectorySeparatorChar, '/');
                    if (ManagedPath().IsMatch(path) && !referencedPaths.Contains(path))
                    {
                        File.Delete(ResolvePath(path, batch));
                    }
                }
            }
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            _logger.LogWarning(exception, "Could not reconcile the attachment directory");
        }
    }

    private string ResolvePath(string relativePath, string? batch = null)
    {
        if (!ManagedPath().IsMatch(relativePath))
        {
            throw new IOException("Invalid attachment storage path.");
        }

        var path = Path.GetFullPath(relativePath, batch is null ? _root : Path.Combine(_root, Quarantine, batch));
        for (string? entry = path; entry is not null; entry = Path.GetDirectoryName(entry))
        {
            if (IsReparsePoint(entry))
            {
                throw new IOException("Attachment storage paths cannot contain symbolic links or junctions.");
            }
            if (entry == _root)
            {
                return path;
            }
        }

        throw new IOException("Attachment storage path is outside the attachment directory.");
    }

    private static bool IsReparsePoint(string path)
    {
        try
        {
            return (File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0;
        }
        catch (IOException exception) when (exception is FileNotFoundException or DirectoryNotFoundException)
        {
            return false;
        }
    }

    private static string StagingPath(Guid id) => $".staging/{id:N}.tmp";

    [GeneratedRegex(@"\A(?:\.staging/[a-f0-9]{32}\.tmp|[0-9]{4}/[0-9]{2}/[0-9]{2}/[a-f0-9]{32}(?:\.[\p{L}\p{Nd}_-]{1,222}|\.(?i:tar\.(?:gz|bz2|xz|zst)))?)\z", RegexOptions.CultureInvariant)]
    private static partial Regex ManagedPath();

    private static string? DetectPreviewType(ReadOnlySpan<byte> signature)
    {
        if (signature.StartsWith(new ReadOnlySpan<byte>([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
        {
            return "image/png";
        }
        if (signature.StartsWith(new ReadOnlySpan<byte>([0xff, 0xd8, 0xff])))
        {
            return "image/jpeg";
        }
        if (signature.StartsWith("GIF87a"u8) || signature.StartsWith("GIF89a"u8))
        {
            return "image/gif";
        }
        if (signature.Length >= 12 && signature.StartsWith("RIFF"u8) && signature[8..12].SequenceEqual("WEBP"u8))
        {
            return "image/webp";
        }

        return null;
    }
}
