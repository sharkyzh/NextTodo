using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using NextTodo.Api.Infrastructure;

namespace NextTodo.Api.Tests;

public sealed class FakeTimeProvider(DateTimeOffset initialUtcNow) : TimeProvider
{
    private DateTimeOffset _utcNow = initialUtcNow.ToUniversalTime();

    public TimeZoneInfo ServerTimeZone { get; set; } = TimeZoneInfo.Local;
    public override TimeZoneInfo LocalTimeZone => ServerTimeZone;

    public override DateTimeOffset GetUtcNow() => _utcNow;

    public void SetUtcNow(DateTimeOffset utcNow) => _utcNow = utcNow.ToUniversalTime();

    public void Advance(TimeSpan delta) => _utcNow = _utcNow.Add(delta);
}

public sealed class TestWebApplicationFactory : WebApplicationFactory<Program>
{
    private readonly string _dbPath = Path.Combine(
        Path.GetTempPath(),
        $"nexttodo-test-{Guid.NewGuid():N}.db");

    private readonly bool _enableDemoSeed;
    private readonly string _registrationMode;
    private readonly bool _reviewRequired;
    private readonly TimeProvider? _customTimeProvider;

    public TestWebApplicationFactory(
        bool enableDemoSeed = false,
        TimeProvider? customTimeProvider = null,
        string registrationMode = "Open",
        bool reviewRequired = false)
    {
        _enableDemoSeed = enableDemoSeed;
        _registrationMode = registrationMode;
        _reviewRequired = reviewRequired;
        _customTimeProvider = customTimeProvider;
    }

    public string DatabasePath => _dbPath;
    public string AttachmentRootPath => $"{_dbPath}.attachments";

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Development");

        builder.ConfigureAppConfiguration((_, config) =>
        {
            config.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["ConnectionStrings:Default"] = $"Data Source={_dbPath}",
                ["Attachments:RootPath"] = AttachmentRootPath,
                ["Jwt:SigningKey"] = "test-suite-jwt-signing-key-with-more-than-32-bytes-0123456789",
                ["Reminders:EnableBackgroundScanner"] = "false",
                ["Telegram:EnablePolling"] = "false",
                ["Seed:EnableDemoData"] = _enableDemoSeed ? "true" : "false",
                ["Registration:Mode"] = _registrationMode,
                ["Registration:ReviewRequired"] = _reviewRequired.ToString(),
                ["Smtp:Host"] = "",
                ["Cors:AllowedOrigins:0"] = "http://localhost:15173"
            });
        });

        if (_customTimeProvider is not null)
        {
            builder.ConfigureTestServices(services =>
            {
                services.RemoveAll<TimeProvider>();
                services.AddSingleton(_customTimeProvider);
                // HttpClient's cookie container uses wall time even when JWT and task clocks are simulated.
                services.AddSingleton(sp => ActivatorUtilities.CreateInstance<AuthCookieService>(sp, TimeProvider.System));
            });
        }
    }

    public TestApiClient CreateApiClient(bool includeCsrfHeader = true)
    {
        var httpClient = CreateClient(new WebApplicationFactoryClientOptions
        {
            HandleCookies = true,
            AllowAutoRedirect = false
        });

        return new TestApiClient(httpClient, includeCsrfHeader);
    }

    public override async ValueTask DisposeAsync()
    {
        await base.DisposeAsync();
        CleanupDbFiles();
    }

    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);
        if (disposing)
        {
            CleanupDbFiles();
        }
    }

    private void CleanupDbFiles()
    {
        SqliteConnection.ClearAllPools();
        foreach (var suffix in new[] { "", "-wal", "-shm", ".admin-init.txt" })
        {
            var path = _dbPath + suffix;
            if (File.Exists(path))
            {
                try
                {
                    File.Delete(path);
                }
                catch
                {
                    // Best-effort cleanup of temporary test SQLite files.
                }
            }
        }

        try
        {
            if (Directory.Exists(AttachmentRootPath))
            {
                Directory.Delete(AttachmentRootPath, recursive: true);
            }
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            // Best-effort cleanup of temporary attachment files.
        }
    }
}
