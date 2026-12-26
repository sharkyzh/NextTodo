using System.Net;
using Microsoft.AspNetCore.Hosting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using NextTodo.Application.Accounts;
using NextTodo.Infrastructure.Persistence;

namespace NextTodo.Api.Tests;

public sealed class AdminInitializationTests
{
    [Fact]
    public async Task FreshProductionDatabase_IssuesLocalCodeOnce_AndConsumesItAcrossRestarts()
    {
        await using var factory = new TestWebApplicationFactory(registrationMode: "Disabled");
        await using var first = factory.WithWebHostBuilder(builder => builder.UseEnvironment("Production"));
        var client = new TestApiClient(first.CreateClient());
        Assert.True(first.Services.GetRequiredService<IHostEnvironment>().IsProduction());
        var path = factory.DatabasePath + ".admin-init.txt";
        var code = await File.ReadAllTextAsync(path);
        Assert.Matches("^[A-F0-9]{32}$", code);
        if (!OperatingSystem.IsWindows())
            Assert.Equal(UnixFileMode.UserRead | UnixFileMode.UserWrite, File.GetUnixFileMode(path));
        using (var scope = first.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();
            var admin = await db.Users.SingleAsync(u => u.Email == "admin");
            Assert.DoesNotContain(code, admin.PasswordHash);
            Assert.DoesNotContain(code, admin.ResetHash!);
        }

        const string reset = "/api/auth/reset";
        const string email = "admin";
        var password = Guid.NewGuid().ToString("N");
        Assert.Equal(HttpStatusCode.Unauthorized,
            (await client.PostJsonAsync("/api/auth/login", new { email, password = code })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,
            (await client.PostJsonAsync(reset, new { email, code = Guid.NewGuid().ToString("N"), password })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,
            (await client.PostJsonAsync(reset, new { email, code, password = code })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,
            (await client.PostJsonAsync(reset, new { email, code, password = "short" })).StatusCode);

        await using var restarted = first.WithWebHostBuilder(_ => { });
        var other = new TestApiClient(restarted.CreateClient());
        Assert.Equal(code, await File.ReadAllTextAsync(path));
        var request = new { email, code = code.ToLowerInvariant(), password };
        var attempts = await Task.WhenAll(client.PostJsonAsync(reset, request), other.PostJsonAsync(reset, request));
        Assert.Single(attempts, response => response.StatusCode == HttpStatusCode.NoContent);
        Assert.Single(attempts, response => response.StatusCode == HttpStatusCode.BadRequest);
        Assert.False(File.Exists(path));

        await using var afterSetup = first.WithWebHostBuilder(_ => { });
        var ready = new TestApiClient(afterSetup.CreateClient());
        Assert.False(File.Exists(path));
        Assert.Equal(HttpStatusCode.BadRequest, (await ready.PostJsonAsync(reset, request)).StatusCode);
        Assert.Equal("root", (await ready.LoginAsync(email, password)).AdminRole);
    }

    [Fact]
    public async Task SetupCode_IsScopedToTheOriginalDatabase_AndDoesNotDeleteReplacementFiles()
    {
        await using var first = new TestWebApplicationFactory();
        await using var second = new TestWebApplicationFactory(enableDemoSeed: true);
        var client = first.CreateApiClient();
        var other = second.CreateApiClient();
        var path = first.DatabasePath + ".admin-init.txt";
        var code = await File.ReadAllTextAsync(path);
        var reset = new { email = "admin", code, password = Guid.NewGuid().ToString("N") };
        Assert.Equal(HttpStatusCode.BadRequest, (await other.PostJsonAsync("/api/auth/reset", reset)).StatusCode);
        Assert.True(File.Exists(second.DatabasePath + ".admin-init.txt"));
        await File.WriteAllTextAsync(path, new string('X', 32));
        Assert.Equal(HttpStatusCode.NoContent, (await client.PostJsonAsync("/api/auth/reset", reset)).StatusCode);
        Assert.Equal(new string('X', 32), await File.ReadAllTextAsync(path));
    }

    [Fact]
    public async Task ExistingSetupFile_StopsBeforeCreatingTables_AndAllowsRetryAfterConflictIsResolved()
    {
        await using var factory = new TestWebApplicationFactory();
        var path = factory.DatabasePath + ".admin-init.txt";
        const string existing = "do not overwrite";
        await File.WriteAllTextAsync(path, existing);
        await using var attempt = factory.WithWebHostBuilder(_ => { });
        Assert.ThrowsAny<IOException>(() => attempt.CreateClient());
        Assert.Equal(existing, await File.ReadAllTextAsync(path));
        Assert.False(File.Exists(factory.DatabasePath));
        File.Delete(path);
        factory.CreateApiClient();
        Assert.Matches("^[A-F0-9]{32}$", await File.ReadAllTextAsync(path));
    }

    [Fact]
    public async Task PublicDataDirectory_DoesNotReceiveAnAdministratorCredential()
    {
        await using var factory = new TestWebApplicationFactory();
        await using var app = factory.WithWebHostBuilder(builder => builder.ConfigureAppConfiguration((_, config) =>
            config.AddInMemoryCollection(new Dictionary<string, string?> { ["webroot"] = Path.GetTempPath() })));
        var error = Assert.Throws<InvalidOperationException>(() => app.CreateClient());
        Assert.Contains("outside the web root", error.Message);
        Assert.False(File.Exists(factory.DatabasePath + ".admin-init.txt"));
    }

    [Fact]
    public async Task InitialAttachmentValidationFailure_DoesNotStrandThePendingAdministrator()
    {
        await using var factory = new TestWebApplicationFactory();
        Directory.CreateDirectory(factory.AttachmentRootPath);
        var marker = Path.Combine(factory.AttachmentRootPath, ".nexttodo-store");
        await File.WriteAllTextAsync(marker, "unrelated");
        await using var attempt = factory.WithWebHostBuilder(_ => { });
        var error = Assert.Throws<InvalidOperationException>(() => attempt.CreateClient());
        Assert.Contains("another database", error.Message);
        var code = await File.ReadAllTextAsync(factory.DatabasePath + ".admin-init.txt");
        File.Delete(marker);
        var client = factory.CreateApiClient();
        var response = await client.PostJsonAsync("/api/auth/reset",
            new { email = "admin", code, password = Guid.NewGuid().ToString("N") });
        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
    }

    [Fact]
    public async Task OrdinaryMailReset_CannotUnlockRootOrConsumeLocalSetup()
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        var password = Guid.NewGuid().ToString("N");
        var code = Guid.NewGuid().ToString("N").ToUpperInvariant();
        var member = await client.RegisterAsync("member@example.test", password, "Member");
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();
            foreach (var user in await db.Users.ToListAsync())
            {
                user.ResetHash = AccountUseCases.HashCodeValue(code);
                user.ResetExpiresAt = DateTime.UtcNow.AddMinutes(15);
            }
            await db.SaveChangesAsync();
        }
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostJsonAsync("/api/auth/reset",
            new { email = "admin", code, password })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await client.PostJsonAsync("/api/auth/reset",
            new { email = member.User.Email, code, password })).StatusCode);
        Assert.True(File.Exists(factory.DatabasePath + ".admin-init.txt"));
    }
}
