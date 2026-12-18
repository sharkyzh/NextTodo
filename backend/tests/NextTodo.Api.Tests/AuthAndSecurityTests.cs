using System.Data.Common;
using System.Net;
using System.Text.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using NextTodo.Api.Contracts;
using NextTodo.Api.Infrastructure;
using NextTodo.Application.Contracts;
using NextTodo.Domain;
using NextTodo.Infrastructure.Persistence;

namespace NextTodo.Api.Tests;

public sealed class AuthAndSecurityTests
{
    [Fact]
    public async Task HealthEndpoint_ReturnsOkWithoutAuthOrCsrf()
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient(includeCsrfHeader: false);

        var response = await client.GetAsync("/api/health");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var health = await TestApiClient.ReadJsonAsync<HealthResponse>(response);
        Assert.Equal("ok", health.Status);
        Assert.Matches(@"^\d+\.\d+\.\d+(-beta\.[1-9]\d*)?$", health.Version);
        Assert.Equal(DateTimeKind.Utc, health.Timestamp.Kind);
    }

    [Fact]
    public async Task UnknownRegistrationMode_StopsStartup()
    {
        await using var factory = new TestWebApplicationFactory(registrationMode: "InvteOnly");
        var error = Assert.Throws<InvalidOperationException>(() => factory.CreateApiClient());
        Assert.Contains("Registration:Mode", error.Message);
        Assert.False(File.Exists(factory.DatabasePath));
    }

    [Theory]
    [InlineData("Open", "open")]
    [InlineData("InviteOnly", "invite_only")]
    [InlineData("Disabled", "disabled")]
    public async Task AuthConfig_ReturnsPublicModeWithoutLogin(string mode, string expected)
    {
        await using var factory = new TestWebApplicationFactory(registrationMode: mode);
        var client = factory.CreateApiClient(includeCsrfHeader: false);
        var config = await TestApiClient.ReadJsonAsync<JsonElement>(await client.GetAsync("/api/auth/config"));
        Assert.Equal(expected, config.GetProperty("registrationMode").GetString());
    }

    [Fact]
    public async Task InviteOnly_RequiresCurrentCodeAndRegistersAsMemberWithoutStarterWorkspace()
    {
        await using var factory = new TestWebApplicationFactory(enableDemoSeed: true, registrationMode: "InviteOnly");
        var admin = factory.CreateApiClient();
        var team = Assert.Single((await admin.LoginAsync("alex@nexttodo.dev", DemoDataSeeder.DemoPassword)).Workspaces);
        var rotated = await TestApiClient.ReadJsonAsync<RegenerateInviteCodeResponse>(
            await admin.PostEmptyAsync($"/api/workspaces/{team.Id}/invite-code/regenerate"));

        var client = factory.CreateApiClient();
        var request = new RegisterRequest
        {
            Email = "invited@example.com", Username = "invited", Password = DemoDataSeeder.DemoPassword, DisplayName = "Invited"
        };
        var missing = await client.PostJsonAsync("/api/auth/register", request);
        Assert.Equal(HttpStatusCode.BadRequest, missing.StatusCode);
        Assert.True((await TestApiClient.ReadErrorAsync(missing)).Error.Details!.ContainsKey("inviteCode"));

        request.InviteCode = team.InviteCode;
        var expired = await client.PostJsonAsync("/api/auth/register", request);
        Assert.Equal(HttpStatusCode.NotFound, expired.StatusCode);
        Assert.Equal("INVALID_INVITE_CODE", (await TestApiClient.ReadErrorAsync(expired)).Error.Code);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/auth/me")).StatusCode);

        request.InviteCode = $" {rotated.InviteCode.ToLowerInvariant()} ";
        var registration = await client.PostJsonAsync("/api/auth/register", request);
        Assert.Equal(HttpStatusCode.Created, registration.StatusCode);
        var joined = Assert.Single((await TestApiClient.ReadJsonAsync<AuthResponse>(registration)).Workspaces);
        Assert.Equal(team.Id, joined.Id);
        Assert.Equal(WorkspaceRole.Member, joined.Role);
        Assert.Null(joined.InviteCode);
        Assert.Equal(team.MemberCount + 1, joined.MemberCount);
        var me = await TestApiClient.ReadJsonAsync<AuthResponse>(await client.GetAsync("/api/auth/me"));
        Assert.Equal(joined, Assert.Single(me.Workspaces));

        var created = await client.PostJsonAsync("/api/workspaces", new { name = "New team" });
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        Assert.Equal(WorkspaceRole.Admin, (await TestApiClient.ReadJsonAsync<WorkspaceSummaryDto>(created)).Role);
    }

    [Fact]
    public async Task Disabled_RejectsRegistrationEvenWithCodeButAllowsLoginCreationAndJoining()
    {
        await using var factory = new TestWebApplicationFactory(enableDemoSeed: true, registrationMode: "Disabled");
        var client = factory.CreateApiClient();
        var response = await client.PostJsonAsync("/api/auth/register", new
        {
            email = "blocked@example.com", password = DemoDataSeeder.DemoPassword, displayName = "Blocked",
            inviteCode = DemoDataSeeder.DemoWorkspaceInviteCode
        });
        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.Equal("REGISTRATION_DISABLED", (await TestApiClient.ReadErrorAsync(response)).Error.Code);
        Assert.False(response.Headers.Contains("Set-Cookie"));

        await client.LoginAsync("maya@nexttodo.dev", DemoDataSeeder.DemoPassword);
        var created = await TestApiClient.ReadJsonAsync<WorkspaceSummaryDto>(
            await client.PostJsonAsync("/api/workspaces", new { name = "Another team" }));
        var other = factory.CreateApiClient();
        await other.LoginAsync("alex@nexttodo.dev", DemoDataSeeder.DemoPassword);
        var joined = await TestApiClient.ReadJsonAsync<WorkspaceSummaryDto>(
            await other.PostJsonAsync("/api/workspaces/join", new { created.InviteCode }));
        Assert.Equal(created.Id, joined.Id);
        Assert.Equal(WorkspaceRole.Member, joined.Role);
    }

    [Fact]
    public async Task RegisterLoginMeLogout_FlowSetsAndClearsHttpOnlyCookie()
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();

        var regResponse = await client.PostJsonAsync("/api/auth/register", new
        {
            email = "  Alice@Example.com ",
            username = "alice-vance",
            password = "StrongPassword123!",
            displayName = "Alice Vance"
        });

        Assert.Equal(HttpStatusCode.Created, regResponse.StatusCode);
        Assert.True(regResponse.Headers.TryGetValues("Set-Cookie", out var setCookies));
        var authCookie = Assert.Single(setCookies, c => c.StartsWith($"{AuthCookieService.CookieName}=", StringComparison.Ordinal));
        Assert.Contains("httponly", authCookie, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("samesite=lax", authCookie, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("path=/", authCookie, StringComparison.OrdinalIgnoreCase);

        var regPayload = await TestApiClient.ReadJsonAsync<AuthResponse>(regResponse);
        Assert.Equal("alice@example.com", regPayload.User.Email);
        Assert.Equal("Alice Vance", regPayload.User.DisplayName);
        var starterWorkspace = Assert.Single(regPayload.Workspaces);
        Assert.Equal(WorkspaceRole.Admin, starterWorkspace.Role);
        Assert.Equal(1, starterWorkspace.MemberCount);
        Assert.NotNull(starterWorkspace.InviteCode);
        Assert.Equal(10, starterWorkspace.InviteCode!.Length);

        var meResponse = await client.GetAsync("/api/auth/me");
        Assert.Equal(HttpStatusCode.OK, meResponse.StatusCode);
        var mePayload = await TestApiClient.ReadJsonAsync<AuthResponse>(meResponse);
        Assert.Equal(regPayload.User.Id, mePayload.User.Id);
        Assert.Single(mePayload.Workspaces);

        var logoutResponse = await client.PostEmptyAsync("/api/auth/logout");
        Assert.Equal(HttpStatusCode.NoContent, logoutResponse.StatusCode);

        var meAfterLogout = await client.GetAsync("/api/auth/me");
        Assert.Equal(HttpStatusCode.Unauthorized, meAfterLogout.StatusCode);
        var unauthError = await TestApiClient.ReadErrorAsync(meAfterLogout);
        Assert.Equal("UNAUTHORIZED", unauthError.Error.Code);

        var badLogin = await client.PostJsonAsync("/api/auth/login", new
        {
            email = "alice@example.com",
            password = "WrongPassword!"
        });
        Assert.Equal(HttpStatusCode.Unauthorized, badLogin.StatusCode);
        Assert.Equal("INVALID_CREDENTIALS", (await TestApiClient.ReadErrorAsync(badLogin)).Error.Code);

        var goodLogin = await client.PostJsonAsync("/api/auth/login", new
        {
            email = "ALICE@example.com",
            password = "StrongPassword123!"
        });
        Assert.Equal(HttpStatusCode.OK, goodLogin.StatusCode);

        var meAfterLogin = await client.GetAsync("/api/auth/me");
        Assert.Equal(HttpStatusCode.OK, meAfterLogin.StatusCode);
    }

    [Fact]
    public async Task Login_UsernameAndEmailIdentifyTheSameAccount_WithoutUsingDisplayName()
    {
        await using var factory = new TestWebApplicationFactory();
        var password = DemoDataSeeder.DemoPassword;
        var account = await factory.CreateApiClient().RegisterAsync("alice@example.com", password, "林晚", "  林_Alice-1  ");
        Assert.Equal("林_Alice-1", account.User.Username);
        var client = factory.CreateApiClient();
        foreach (var (email, candidate) in new[] { ("林晚", password), ("林_alice-1", password + "wrong"), ("unknown", password) })
        {
            var denied = await client.PostJsonAsync("/api/auth/login", new { email, password = candidate });
            Assert.Equal(HttpStatusCode.Unauthorized, denied.StatusCode);
            Assert.Equal("INVALID_CREDENTIALS", (await TestApiClient.ReadErrorAsync(denied)).Error.Code);
            Assert.False(denied.Headers.Contains("Set-Cookie"));
        }

        var byName = await client.LoginAsync("  林_aLiCe-1 ", password);
        Assert.Equal(account.User.Id, byName.User.Id);
        Assert.Equal("none", byName.AdminRole);
        Assert.Equal(account.User.Id, (await TestApiClient.ReadJsonAsync<AuthResponse>(await client.GetAsync("/api/auth/me"))).User.Id);
        Assert.Equal(account.User.Id, (await client.LoginAsync("ALICE@example.com", password)).User.Id);
    }

    [Fact]
    public async Task Register_RejectsDuplicateAndReservedUsernamesRegardlessOfCase()
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        var password = DemoDataSeeder.DemoPassword;
        await client.RegisterAsync("first@example.com", password, "Same", "First");
        foreach (var username in new[] { " FIRST ", "Admin" })
        {
            var duplicate = await client.PostJsonAsync("/api/auth/register",
                new { email = "other@example.com", username, password, displayName = "Same" });
            Assert.Equal(HttpStatusCode.Conflict, duplicate.StatusCode);
            Assert.Equal("USERNAME_ALREADY_EXISTS", (await TestApiClient.ReadErrorAsync(duplicate)).Error.Code);
        }
        await client.RegisterAsync("other@example.com", password, "Same", "其他");
    }

    [Theory]
    [InlineData(" ")]
    [InlineData("a")]
    [InlineData("a b")]
    [InlineData("a@b")]
    [InlineData("123456789012345678901234567890123")]
    public async Task Register_RejectsInvalidUsername(string username)
    {
        await using var factory = new TestWebApplicationFactory();
        var invalid = await factory.CreateApiClient().PostJsonAsync("/api/auth/register",
            new { email = "user@example.com", username, password = DemoDataSeeder.DemoPassword, displayName = "User" });
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        Assert.True((await TestApiClient.ReadErrorAsync(invalid)).Error.Details!.ContainsKey("username"));
    }

    [Fact]
    public async Task Register_ValidatesInputsAndRejectsDuplicateEmail()
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();

        var invalid = await client.PostJsonAsync("/api/auth/register", new
        {
            email = "not-an-email",
            password = "short",
            displayName = "   "
        });
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        var err = await TestApiClient.ReadErrorAsync(invalid);
        Assert.Equal("VALIDATION_ERROR", err.Error.Code);
        Assert.NotNull(err.Error.Details);
        Assert.True(err.Error.Details!.ContainsKey("email"));
        Assert.True(err.Error.Details.ContainsKey("username"));
        Assert.True(err.Error.Details.ContainsKey("password"));
        Assert.True(err.Error.Details.ContainsKey("displayName"));

        await client.RegisterAsync("dup@example.com", "Password123!", "First User");
        var duplicate = await client.PostJsonAsync("/api/auth/register", new
        {
            email = "DUP@example.com",
            username = "second",
            password = "Password123!",
            displayName = "Second User"
        });
        Assert.Equal(HttpStatusCode.Conflict, duplicate.StatusCode);
        Assert.Equal("EMAIL_ALREADY_EXISTS", (await TestApiClient.ReadErrorAsync(duplicate)).Error.Code);
    }

    [Fact]
    public async Task CsrfMiddleware_BlocksMutatingRequestsWithoutExactHeader()
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient(includeCsrfHeader: false);

        var missingHeader = await client.PostJsonAsync("/api/auth/login", new
        {
            email = "nobody@example.com",
            password = "Password123!"
        });
        Assert.Equal(HttpStatusCode.Forbidden, missingHeader.StatusCode);
        var error = await TestApiClient.ReadErrorAsync(missingHeader);
        Assert.Equal("CSRF_HEADER_MISSING", error.Error.Code);

        using var wrongHeaderReq = new HttpRequestMessage(HttpMethod.Post, "/api/auth/login")
        {
            Content = new StringContent("{}", System.Text.Encoding.UTF8, "application/json")
        };
        wrongHeaderReq.Headers.Add("X-Requested-With", "XMLHttpRequest");
        var wrongHeader = await client.Http.SendAsync(wrongHeaderReq);
        Assert.Equal(HttpStatusCode.Forbidden, wrongHeader.StatusCode);
        Assert.Equal("CSRF_HEADER_MISSING", (await TestApiClient.ReadErrorAsync(wrongHeader)).Error.Code);
    }

    [Fact]
    public async Task CorsPolicy_AllowsConfiguredOriginAndBlocksUnknownOrigin()
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient(includeCsrfHeader: false);

        using var allowedReq = new HttpRequestMessage(HttpMethod.Get, "/api/health");
        allowedReq.Headers.Add("Origin", "http://localhost:15173");
        var allowedRes = await client.Http.SendAsync(allowedReq);
        Assert.Equal(HttpStatusCode.OK, allowedRes.StatusCode);
        Assert.Equal("http://localhost:15173", allowedRes.Headers.GetValues("Access-Control-Allow-Origin").Single());
        Assert.Equal("true", allowedRes.Headers.GetValues("Access-Control-Allow-Credentials").Single());

        using var blockedReq = new HttpRequestMessage(HttpMethod.Get, "/api/health");
        blockedReq.Headers.Add("Origin", "https://evil.example.com");
        var blockedRes = await client.Http.SendAsync(blockedReq);
        Assert.Equal(HttpStatusCode.OK, blockedRes.StatusCode);
        Assert.False(blockedRes.Headers.Contains("Access-Control-Allow-Origin"));
    }

    [Fact]
    public void JwtOptions_FailsFastInProductionForMissingShortOrDevKey()
    {
        var missing = new JwtOptions { SigningKey = "" };
        Assert.Throws<InvalidOperationException>(() => missing.ValidateOrThrow(isDevelopment: false));

        var tooShort = new JwtOptions { SigningKey = "short-key" };
        Assert.Throws<InvalidOperationException>(() => tooShort.ValidateOrThrow(isDevelopment: false));

        var devDefault = new JwtOptions { SigningKey = JwtOptions.DevDefaultSigningKey };
        Assert.Throws<InvalidOperationException>(() => devDefault.ValidateOrThrow(isDevelopment: false));

        // Dev key is allowed in Development
        devDefault.ValidateOrThrow(isDevelopment: true);

        // Unique >=32 byte key is allowed in Production
        var prodKey = new JwtOptions { SigningKey = "production-secret-key-with-plenty-of-entropy-123456" };
        prodKey.ValidateOrThrow(isDevelopment: false);
    }

    [Fact]
    public async Task SqliteDatabase_EnablesForeignKeysAndWalMode()
    {
        await using var factory = new TestWebApplicationFactory();
        _ = factory.CreateApiClient();

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();
        var conn = db.Database.GetDbConnection();
        await conn.OpenAsync();

        await using var fkCmd = conn.CreateCommand();
        fkCmd.CommandText = "PRAGMA foreign_keys;";
        var fkValue = Convert.ToInt64(await fkCmd.ExecuteScalarAsync());
        Assert.Equal(1L, fkValue);

        await using var walCmd = conn.CreateCommand();
        walCmd.CommandText = "PRAGMA journal_mode;";
        var walValue = (await walCmd.ExecuteScalarAsync())?.ToString();
        Assert.Equal("wal", walValue, ignoreCase: true);
    }

    [Fact]
    public async Task DemoDataSeeder_SeedsDemoUsersWorkspaceProjectsTagsAndTasksWhenEnabled()
    {
        await using var factory = new TestWebApplicationFactory(enableDemoSeed: true);
        var alexClient = factory.CreateApiClient();
        var mayaClient = factory.CreateApiClient();

        var alexAuth = await alexClient.LoginAsync("alex@nexttodo.dev", DemoDataSeeder.DemoPassword);
        var alexWs = Assert.Single(alexAuth.Workspaces);
        Assert.Equal("NextTodo 团队", alexWs.Name);
        Assert.Equal(WorkspaceRole.Admin, alexWs.Role);
        Assert.Equal(DemoDataSeeder.DemoWorkspaceInviteCode, alexWs.InviteCode);
        Assert.Equal(2, alexWs.MemberCount);

        var mayaAuth = await mayaClient.LoginAsync("maya@nexttodo.dev", DemoDataSeeder.DemoPassword);
        var mayaWs = Assert.Single(mayaAuth.Workspaces);
        Assert.Equal(WorkspaceRole.Member, mayaWs.Role);
        Assert.Null(mayaWs.InviteCode);

        var projects = await TestApiClient.ReadJsonAsync<ListResponse<ProjectDto>>(
            await alexClient.GetAsync($"/api/workspaces/{alexWs.Id}/projects"));
        Assert.Equal(3, projects.Items.Count);

        var tags = await TestApiClient.ReadJsonAsync<ListResponse<TagDto>>(
            await alexClient.GetAsync($"/api/workspaces/{alexWs.Id}/tags"));
        Assert.Equal(4, tags.Items.Count);

        var allTasks = await TestApiClient.ReadJsonAsync<ListResponse<TaskDto>>(
            await alexClient.GetAsync($"/api/workspaces/{alexWs.Id}/tasks?view=all&includeCompleted=true"));
        Assert.Equal(9, allTasks.Items.Count);
    }

    [Fact]
    public async Task DemoDataSeeder_ConcurrentAndRepeatedCallsSeedOnlyOnce()
    {
        await using var factory = new TestWebApplicationFactory();
        var options = new DbContextOptionsBuilder<NextTodoDbContext>()
            .UseSqlite($"Data Source={factory.DatabasePath}")
            .AddInterceptors(new ConcurrentSeedReads())
            .Options;
        await using var db = new NextTodoDbContext(options);
        await db.Database.EnsureCreatedAsync();

        async Task SeedAsync()
        {
            await using var seedDb = new NextTodoDbContext(options);
            var seeder = new DemoDataSeeder(seedDb, new PasswordHasher<User>(), TimeProvider.System);
            await seeder.SeedIfEmptyAsync();
        }

        await Task.WhenAll(Task.Run(SeedAsync), Task.Run(SeedAsync));

        var workspaceId = await db.Workspaces.Select(workspace => workspace.Id).SingleAsync();
        await SeedAsync();

        Assert.Equal(workspaceId, await db.Workspaces.Select(workspace => workspace.Id).SingleAsync());
        Assert.Equal(2, await db.Users.CountAsync());
        Assert.Equal(2, await db.WorkspaceMembers.CountAsync());
        Assert.Equal(9, await db.Tasks.CountAsync());
    }

    [Fact]
    public async Task ApiExceptionMiddleware_PreservesCorsHeadersOnCrossOriginErrors()
    {
        await using var factory = new TestWebApplicationFactory();
        var admin = factory.CreateApiClient();
        var outsider = factory.CreateApiClient();

        var adminAuth = await admin.RegisterAsync("corsadmin@example.com", "Password123!", "CORS Admin");
        await outsider.RegisterAsync("corsoutsider@example.com", "Password123!", "CORS Outsider");
        var wsId = adminAuth.Workspaces[0].Id;

        // 400 Validation error with Origin
        using var badRequest = new HttpRequestMessage(HttpMethod.Post, "/api/auth/register")
        {
            Content = new StringContent("""{"email":"bad","password":"123","displayName":""}""", System.Text.Encoding.UTF8, "application/json")
        };
        badRequest.Headers.Add("Origin", "http://localhost:15173");
        badRequest.Headers.Add(CsrfHeaderMiddleware.HeaderName, CsrfHeaderMiddleware.ExpectedValue);
        var badResponse = await admin.Http.SendAsync(badRequest);
        Assert.Equal(HttpStatusCode.BadRequest, badResponse.StatusCode);
        Assert.Equal("http://localhost:15173", badResponse.Headers.GetValues("Access-Control-Allow-Origin").Single());
        Assert.Equal("true", badResponse.Headers.GetValues("Access-Control-Allow-Credentials").Single());
        Assert.Equal("VALIDATION_ERROR", (await TestApiClient.ReadErrorAsync(badResponse)).Error.Code);

        // 401 Unauthorized error with Origin (thrown via ApiException in Login)
        using var unauthRequest = new HttpRequestMessage(HttpMethod.Post, "/api/auth/login")
        {
            Content = new StringContent("""{"email":"corsadmin@example.com","password":"WrongPassword123!"}""", System.Text.Encoding.UTF8, "application/json")
        };
        unauthRequest.Headers.Add("Origin", "http://localhost:15173");
        unauthRequest.Headers.Add(CsrfHeaderMiddleware.HeaderName, CsrfHeaderMiddleware.ExpectedValue);
        var unauthResponse = await admin.Http.SendAsync(unauthRequest);
        Assert.Equal(HttpStatusCode.Unauthorized, unauthResponse.StatusCode);
        Assert.Equal("http://localhost:15173", unauthResponse.Headers.GetValues("Access-Control-Allow-Origin").Single());
        Assert.Equal("true", unauthResponse.Headers.GetValues("Access-Control-Allow-Credentials").Single());
        Assert.Equal("INVALID_CREDENTIALS", (await TestApiClient.ReadErrorAsync(unauthResponse)).Error.Code);

        // 403 Forbidden error with Origin (thrown via ApiException in WorkspaceAccessService)
        using var forbiddenRequest = new HttpRequestMessage(HttpMethod.Get, $"/api/workspaces/{wsId}/tasks");
        forbiddenRequest.Headers.Add("Origin", "http://localhost:15173");
        var forbiddenResponse = await outsider.Http.SendAsync(forbiddenRequest);
        Assert.Equal(HttpStatusCode.Forbidden, forbiddenResponse.StatusCode);
        Assert.Equal("http://localhost:15173", forbiddenResponse.Headers.GetValues("Access-Control-Allow-Origin").Single());
        Assert.Equal("true", forbiddenResponse.Headers.GetValues("Access-Control-Allow-Credentials").Single());
        Assert.Equal("FORBIDDEN", (await TestApiClient.ReadErrorAsync(forbiddenResponse)).Error.Code);
    }

    [Fact]
    public async Task AuthMe_WithSignedJwtForDeletedUser_Returns401AndPreservesSetCookieAndCorsHeaders()
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient(includeCsrfHeader: false);

        var jwtService = factory.Services.GetRequiredService<JwtTokenService>();
        var ghostUser = new User
        {
            Id = Guid.NewGuid(),
            Email = "ghost@example.com",
            DisplayName = "Deleted User"
        };
        var signedToken = jwtService.CreateToken(ghostUser);

        using var req = new HttpRequestMessage(HttpMethod.Get, "/api/auth/me");
        req.Headers.Add("Origin", "http://localhost:15173");
        req.Headers.Add("Cookie", $"{AuthCookieService.CookieName}={signedToken}");

        var res = await client.Http.SendAsync(req);
        Assert.Equal(HttpStatusCode.Unauthorized, res.StatusCode);
        Assert.Equal("UNAUTHORIZED", (await TestApiClient.ReadErrorAsync(res)).Error.Code);

        Assert.Equal("http://localhost:15173", res.Headers.GetValues("Access-Control-Allow-Origin").Single());
        Assert.Equal("true", res.Headers.GetValues("Access-Control-Allow-Credentials").Single());

        Assert.True(res.Headers.TryGetValues("Set-Cookie", out var setCookies));
        var clearedCookie = Assert.Single(setCookies, c => c.StartsWith($"{AuthCookieService.CookieName}=", StringComparison.Ordinal));
        Assert.StartsWith($"{AuthCookieService.CookieName}=;", clearedCookie, StringComparison.Ordinal);
        Assert.Contains("expires=Thu, 01 Jan 1970", clearedCookie, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task SqliteTransactionHelper_BeginImmediateAcquiresWriteLockImmediately_AndRollsBackWhenUncommitted()
    {
        await using var factory = new TestWebApplicationFactory();
        _ = factory.CreateApiClient();

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();

        await using (var tx = await SqliteTransactionHelper.BeginImmediateAsync(db))
        {
            await using var contendingConn = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={factory.DatabasePath}")
            {
                DefaultTimeout = 1
            };
            await contendingConn.OpenAsync();
            await using (var pragmaCmd = contendingConn.CreateCommand())
            {
                pragmaCmd.CommandText = "PRAGMA busy_timeout=0;";
                await pragmaCmd.ExecuteNonQueryAsync();
            }

            // Because BeginImmediateAsync executed BEGIN IMMEDIATE (not DEFERRED),
            // another connection trying BEGIN IMMEDIATE must immediately hit SQLITE_BUSY (5).
            var busyEx = Assert.Throws<Microsoft.Data.Sqlite.SqliteException>(() => contendingConn.BeginTransaction(deferred: false));
            Assert.Equal(5, busyEx.SqliteErrorCode);

            // Insert a user and do NOT commit -> DisposeAsync must roll back cleanly.
            db.Users.Add(new User
            {
                Id = Guid.NewGuid(),
                Email = "rolledback@example.com",
                DisplayName = "Rolled Back",
                PasswordHash = "hash",
                CreatedAt = DateTime.UtcNow
            });
            await db.SaveChangesAsync();
        }

        var persisted = await db.Users.AsNoTracking().AnyAsync(u => u.Email == "rolledback@example.com");
        Assert.False(persisted);
    }

    [Fact]
    public async Task ConcurrentRegister_SameEmail_ReturnsOneCreatedAndRestConflictWithoutServerError()
    {
        await using var factory = new TestWebApplicationFactory();
        var clients = Enumerable.Range(0, 4).Select(_ => factory.CreateApiClient()).ToList();

        var responses = await Task.WhenAll(clients.Select((c, i) => c.PostJsonAsync("/api/auth/register", new
        {
            email = "race@example.com",
            username = $"race-{i}",
            password = "Password123!",
            displayName = $"Race User {i}"
        })));

        Assert.Equal(1, responses.Count(r => r.StatusCode == HttpStatusCode.Created));
        Assert.Equal(3, responses.Count(r => r.StatusCode == HttpStatusCode.Conflict));

        foreach (var conflict in responses.Where(r => r.StatusCode == HttpStatusCode.Conflict))
        {
            Assert.Equal("EMAIL_ALREADY_EXISTS", (await TestApiClient.ReadErrorAsync(conflict)).Error.Code);
        }
    }

    private sealed class ConcurrentSeedReads : DbCommandInterceptor
    {
        private readonly TaskCompletionSource _bothReadsCompleted = new(TaskCreationOptions.RunContinuationsAsynchronously);
        private int _readsCompleted;

        public override async ValueTask<DbDataReader> ReaderExecutedAsync(
            DbCommand command,
            CommandExecutedEventData eventData,
            DbDataReader result,
            CancellationToken cancellationToken = default)
        {
            // Let both unprotected checks see the empty database before either call can seed it.
            if (command.Transaction is null && command.CommandText.StartsWith("SELECT EXISTS", StringComparison.Ordinal))
            {
                if (Interlocked.Increment(ref _readsCompleted) == 2)
                {
                    _bothReadsCompleted.SetResult();
                }

                await _bothReadsCompleted.Task.WaitAsync(TimeSpan.FromSeconds(10), cancellationToken);
            }

            return result;
        }
    }
}
