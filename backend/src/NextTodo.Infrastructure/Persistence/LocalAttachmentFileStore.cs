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

    public LocalAttachmentFileStore(IConfiguration configuration, IHostEnvironment environment, ILogger<LocalAttachmentFileStore> logger)
    {
        var configuredRoot = configuration["Attachments:RootPath"];
        _root = Path.TrimEndingDirectorySeparator(Path.GetFullPath(
            string.IsNullOrWhiteSpace(configuredRoot) ? "data/attachments" : configuredRoot,
            environment.ContentRootPath));
        _logger = logger;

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

    internal void CleanOrphans(HashSet<string> referencedPaths, CancellationToken ct)
    {
        try
        {
            if (!Directory.Exists(_root) || IsReparsePoint(_root))
            {
                return;
            }

            var options = new EnumerationOptions
            {
                RecurseSubdirectories = true,
                MaxRecursionDepth = 3,
                AttributesToSkip = FileAttributes.ReparsePoint
            };

            foreach (var path in Directory.EnumerateFiles(_root, "*", options))
            {
                ct.ThrowIfCancellationRequested();
                var relativePath = Path.GetRelativePath(_root, path).Replace(Path.DirectorySeparatorChar, '/');
                if (ManagedPath().IsMatch(relativePath) && !referencedPaths.Contains(relativePath))
                {
                    TryDelete(relativePath);
                }
            }
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            _logger.LogWarning(exception, "Could not reconcile the attachment directory");
        }
    }

    private string ResolvePath(string relativePath)
    {
        if (!ManagedPath().IsMatch(relativePath))
        {
            throw new IOException("Invalid attachment storage path.");
        }

        var path = Path.GetFullPath(relativePath, _root);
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
