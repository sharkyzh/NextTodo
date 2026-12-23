using System.Data;
using System.Net;
using System.Text;
using Microsoft.AspNetCore.Http;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using NextTodo.Api.Contracts;
using NextTodo.Api.Infrastructure;
using NextTodo.Application.Common;
using NextTodo.Application.Contracts;
using NextTodo.Application.Notifications;
using NextTodo.Domain;
using NextTodo.Infrastructure.Persistence;

namespace NextTodo.Api.Tests;

public sealed class LocalizationTests
{
    private const string PreferencesPath = "/api/auth/me/preferences";
    private const string Password = DemoDataSeeder.DemoPassword;

    [Fact]
    public async Task Preferences_PersistInMeAndLoginAfterSwitchingBothWays()
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        const string email = "preferences@example.com";
        var registered = await client.RegisterAsync(email, Password, "Locale User");
        Assert.Equal("zh-CN", registered.User.Locale);

        foreach (var locale in new[] { "en", "zh-CN" })
        {
            using var changed = await client.PatchJsonAsync(PreferencesPath, new { locale });
            Assert.Equal(HttpStatusCode.OK, changed.StatusCode);
            var user = await TestApiClient.ReadJsonAsync<UserDto>(changed);
            Assert.Equal(registered.User.Id, user.Id);
            Assert.Equal(locale, user.Locale);

            var me = await TestApiClient.ReadJsonAsync<AuthResponse>(await client.GetAsync("/api/auth/me"));
            Assert.Equal(locale, me.User.Locale);
            var login = await factory.CreateApiClient().LoginAsync(email, Password);
            Assert.Equal(locale, login.User.Locale);
            Assert.Equal(Assert.Single(registered.Workspaces).Name, Assert.Single(login.Workspaces).Name);
        }
    }

    [Theory]
    [InlineData("{}")]
    [InlineData("null")]
    [InlineData("")]
    public async Task Preferences_RejectEmptyPayload(string body)
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        await client.RegisterAsync("empty-preference@example.com", Password, "Locale User");
        client.Http.DefaultRequestHeaders.AcceptLanguage.ParseAdd("en");

        using var rejected = await client.PatchRawJsonAsync(PreferencesPath, body);
        var error = await AssertErrorAsync(rejected, HttpStatusCode.BadRequest, "VALIDATION_ERROR");
        Assert.NotNull(error.Details);
        var detail = Assert.Single(error.Details);
        Assert.Equal("preferences", detail.Key);
        Assert.Equal(BackendMessages.AtLeastOnePreferenceRequired.English, Assert.Single(detail.Value));
        var me = await TestApiClient.ReadJsonAsync<AuthResponse>(await client.GetAsync("/api/auth/me"));
        Assert.Equal("zh-CN", me.User.Locale);
    }

    [Theory]
    [InlineData("""{"locale":null}""")]
    [InlineData("""{"locale":""}""")]
    [InlineData("""{"locale":"EN"}""")]
    [InlineData("""{"locale":"en-US"}""")]
    [InlineData("""{"locale":" zh-CN "}""")]
    [InlineData("""{"locale":123}""")]
    public async Task Preferences_RejectMissingOrUnsupportedLocale(string body)
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        await client.RegisterAsync("invalid-preference@example.com", Password, "Locale User");
        client.Http.DefaultRequestHeaders.AcceptLanguage.ParseAdd("en");

        using var rejected = await client.PatchRawJsonAsync(PreferencesPath, body);
        var error = await AssertErrorAsync(rejected, HttpStatusCode.BadRequest, "VALIDATION_ERROR");
        Assert.NotNull(error.Details);
        Assert.Equal("Locale must be zh-CN or en.", Assert.Single(error.Details["locale"]));
        var me = await TestApiClient.ReadJsonAsync<AuthResponse>(await client.GetAsync("/api/auth/me"));
        Assert.Equal("zh-CN", me.User.Locale);
    }

    [Fact]
    public async Task Preferences_RequireAuthenticationAndCsrf()
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        var body = new { locale = "en" };
        using var unauthenticated = await client.PatchJsonAsync(PreferencesPath, body);
        await AssertErrorAsync(unauthenticated, HttpStatusCode.Unauthorized, "UNAUTHORIZED", "请先登录。");

        await client.RegisterAsync("csrf-preferences@example.com", Password, "Locale User");
        client.Http.DefaultRequestHeaders.AcceptLanguage.ParseAdd("en");
        using var noCsrf = await client.PatchJsonAsync(PreferencesPath, body, includeCsrf: false);
        await AssertErrorAsync(noCsrf, HttpStatusCode.Forbidden, "CSRF_HEADER_MISSING",
            "Missing or invalid 'X-Requested-With' header. Expected 'NextTodo'.");
    }

    [Fact]
    public async Task Preferences_ReturnsUnauthorizedWithoutClearingCookieIfAuthenticatedUserNoLongerExists()
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        var tokenService = factory.Services.GetRequiredService<JwtTokenService>();
        var token = tokenService.CreateToken(new User { Id = Guid.NewGuid(), Email = "deleted@example.com" });
        client.Http.DefaultRequestHeaders.Add("Cookie", $"{AuthCookieService.CookieName}={token}");
        client.Http.DefaultRequestHeaders.AcceptLanguage.ParseAdd("en");

        using var response = await client.PatchJsonAsync(PreferencesPath, new { locale = "en" });
        await AssertErrorAsync(response, HttpStatusCode.Unauthorized, "UNAUTHORIZED", "Authentication required.");
        Assert.False(response.Headers.Contains("Set-Cookie"));
    }

    [Theory]
    [InlineData("en", "zh-CN", "en", "Sam's Workspace")]
    [InlineData("zh-CN", "en-US", "zh-CN", "Sam 的工作区")]
    [InlineData(null, null, "zh-CN", "Sam 的工作区")]
    [InlineData(null, "en-US;q=0.9, zh-CN;q=0.5", "en", "Sam's Workspace")]
    [InlineData(null, "zh-CN;q=0.5, en-US;q=0.9", "en", "Sam's Workspace")]
    [InlineData(null, "ZH_TW;q=0.8, en;q=0.8", "zh-CN", "Sam 的工作区")]
    [InlineData(null, "EN_GB;q=0.8, zh;q=0.8", "en", "Sam's Workspace")]
    [InlineData(null, "en;q=0, zh-Hans;q=0.2", "zh-CN", "Sam 的工作区")]
    [InlineData(null, "fr-FR, *;q=0.5, en;q=0", "zh-CN", "Sam 的工作区")]
    [InlineData(null, "fr;q=en, zh;q=0.8", "zh-CN", "Sam 的工作区")]
    [InlineData(null, "en-, zh;q=0.8", "zh-CN", "Sam 的工作区")]
    [InlineData(null, "en_, zh;q=0.8", "zh-CN", "Sam 的工作区")]
    [InlineData(null, "en--US, zh;q=0.8", "zh-CN", "Sam 的工作区")]
    [InlineData(null, "fr;q=abc, en;q=0.5", "en", "Sam's Workspace")]
    [InlineData(null, "en;q=1.5, zh-CN;q=0.5", "zh-CN", "Sam 的工作区")]
    [InlineData(null, "en;q=0, zh-CN;q=0.1", "zh-CN", "Sam 的工作区")]
    [InlineData(null, "en;q=1;q=0.8, zh;q=0.1", "zh-CN", "Sam 的工作区")]
    [InlineData(null, "en;q=1;mode=test, zh;q=0.1", "zh-CN", "Sam 的工作区")]
    [InlineData(null, "en;q=+1, zh;q=0.1", "zh-CN", "Sam 的工作区")]
    [InlineData(null, "en;q=-0.1, zh;q=0.1", "zh-CN", "Sam 的工作区")]
    [InlineData(null, "en-US; Q=1.000, zh;q=0.999", "en", "Sam's Workspace")]
    [InlineData(null, "en;q=1., zh;q=0.8", "en", "Sam's Workspace")]
    [InlineData(null, "en;q=0., zh;q=0.8", "zh-CN", "Sam 的工作区")]
    public async Task Register_PrefersExplicitLocaleThenWeightedHeaderThenChinese(
        string? requestedLocale,
        string? acceptLanguage,
        string expectedLocale,
        string expectedWorkspace)
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        SetAcceptLanguage(client, acceptLanguage);

        using var response = await client.PostJsonAsync("/api/auth/register", new
        {
            email = "register-locale@example.com",
            username = "sam",
            password = Password,
            displayName = "Sam",
            locale = requestedLocale // The test client serializes null as an explicit JSON value.
        });

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var registered = await TestApiClient.ReadJsonAsync<AuthResponse>(response);
        Assert.Equal(expectedLocale, registered.User.Locale);
        Assert.Equal(expectedWorkspace, Assert.Single(registered.Workspaces).Name);
    }

    [Theory]
    [InlineData("en;q= 1, zh;q=0.1")]
    [InlineData("en;q=0.9001, zh;q=0.1")]
    public void ResolveRequestLocale_DiscardsMalformedRawQuality(string acceptLanguage)
    {
        var context = new DefaultHttpContext();
        context.Request.Headers.AcceptLanguage = acceptLanguage;

        Assert.Equal("zh-CN", RequestLocale.Resolve(context));
    }

    [Fact]
    public void ResolveRequestLocale_DefaultsWhenCombinedHeaderValuesAreTooLarge()
    {
        var context = new DefaultHttpContext();
        context.Request.Headers.AcceptLanguage = new[]
        {
            "en" + new string(',', 10_000),
            new string(',', 10_000)
        };

        Assert.Equal("zh-CN", RequestLocale.Resolve(context));
    }

    [Theory]
    [InlineData("")]
    [InlineData("zh")]
    [InlineData("en-US")]
    [InlineData("en ")]
    [InlineData("ZH-CN")]
    public async Task Register_RejectsLocaleOutsideExactAllowlist(string locale)
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();

        using var response = await client.PostJsonAsync("/api/auth/register", new
        {
            email = "invalid-locale@example.com",
            username = "locale-user",
            password = Password,
            displayName = "Locale User",
            locale
        });

        var error = await AssertErrorAsync(response, HttpStatusCode.BadRequest, "VALIDATION_ERROR");
        Assert.NotNull(error.Details);
        Assert.Equal("语言必须为 zh-CN 或 en。", Assert.Single(error.Details["locale"]));
    }

    [Theory]
    [InlineData(null, "邮箱、用户名或密码不正确。", "请先登录。", "未找到请求的资源。", "此接口不支持该 HTTP 方法。", "不支持此 Content-Type 请求头。")]
    [InlineData("en", "Invalid email, username or password.", "Authentication required.", "The requested resource was not found.", "HTTP method is not allowed for this endpoint.", "Unsupported Content-Type header.")]
    public async Task Errors_UseRequestLocaleAndStableCodes(
        string? acceptLanguage,
        string invalidCredentials,
        string unauthorized,
        string notFound,
        string methodNotAllowed,
        string unsupportedMediaType)
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        SetAcceptLanguage(client, acceptLanguage);

        using var login = await client.PostJsonAsync("/api/auth/login", new { email = "unknown@example.com", password = Password });
        await AssertErrorAsync(login, HttpStatusCode.Unauthorized, "INVALID_CREDENTIALS", invalidCredentials);
        using var me = await client.GetAsync("/api/auth/me");
        await AssertErrorAsync(me, HttpStatusCode.Unauthorized, "UNAUTHORIZED", unauthorized);
        using var unknown = await client.GetAsync("/api/unknown-endpoint");
        await AssertErrorAsync(unknown, HttpStatusCode.NotFound, "NOT_FOUND", notFound);
        using var invalidMethod = await client.GetAsync("/api/auth/login");
        await AssertErrorAsync(invalidMethod, HttpStatusCode.MethodNotAllowed, "METHOD_NOT_ALLOWED", methodNotAllowed);

        using var unsupportedRequest = new HttpRequestMessage(HttpMethod.Post, "/api/auth/register")
        {
            Content = new StringContent("{}", Encoding.UTF8, "text/plain")
        };
        unsupportedRequest.Headers.Add(CsrfHeaderMiddleware.HeaderName, CsrfHeaderMiddleware.ExpectedValue);
        using var unsupported = await client.Http.SendAsync(unsupportedRequest);
        await AssertErrorAsync(unsupported, HttpStatusCode.UnsupportedMediaType, "UNSUPPORTED_MEDIA_TYPE", unsupportedMediaType);
    }

    [Theory]
    [InlineData(null, "一个或多个字段未通过验证。", "输入值无效。", "引用的项目不属于此工作区。", "此工作区中不存在该项目。")]
    [InlineData("en", "One or more validation errors occurred.", "Invalid value.", "Referenced project does not belong to this workspace.", "Project does not exist in this workspace.")]
    public async Task Validation_LocalizesModelBindingAndWorkspaceReferenceDetails(
        string? acceptLanguage,
        string validationMessage,
        string invalidValue,
        string invalidReference,
        string projectDetail)
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        var registered = await client.RegisterAsync("reference@example.com", Password, "Locale User");
        SetAcceptLanguage(client, acceptLanguage);
        var tasksPath = $"/api/workspaces/{Assert.Single(registered.Workspaces).Id}/tasks";

        using var binding = await client.PostJsonAsync(tasksPath, new { title = "Review", status = 1 });
        var bindingError = await AssertErrorAsync(binding, HttpStatusCode.BadRequest, "VALIDATION_ERROR", validationMessage);
        Assert.NotNull(bindingError.Details);
        Assert.Equal(invalidValue, Assert.Single(bindingError.Details["status"]));

        using var reference = await client.PostJsonAsync(tasksPath, new { title = "Review", projectId = Guid.NewGuid() });
        var referenceError = await AssertErrorAsync(reference, HttpStatusCode.BadRequest, "INVALID_REFERENCE", invalidReference);
        Assert.NotNull(referenceError.Details);
        Assert.Equal(projectDetail, Assert.Single(referenceError.Details["projectId"]));
    }

    [Theory]
    [InlineData("zh-CN", "en", true, "Sam 给你指派了任务", "提醒：Review", "任务「Review」的提醒时间已到。")]
    [InlineData("zh-CN", "en", false, "Sam 给你指派了任务", "提醒：Review", "该查看任务「Review」了。")]
    [InlineData("en", "zh-CN", true, "Sam assigned you a task", "Reminder: Review", "Reminder due for \"Review\".")]
    [InlineData("en", "zh-CN", false, "Sam assigned you a task", "Reminder: Review", "Time to check \"Review\".")]
    public async Task Notifications_UseRecipientLocaleAndIncludeStructuredMetadata(
        string recipientLocale,
        string requestLocale,
        bool hasDueAt,
        string assignmentTitle,
        string reminderTitle,
        string reminderMessage)
    {
        var clock = new FakeTimeProvider(DateTimeOffset.UtcNow);
        await using var factory = new TestWebApplicationFactory(customTimeProvider: clock);
        var sender = factory.CreateApiClient();
        var recipient = factory.CreateApiClient();
        SetAcceptLanguage(sender, requestLocale);
        var admin = await sender.RegisterAsync("sender@example.com", Password, "Sam");
        var member = await recipient.RegisterAsync("recipient@example.com", Password, "Morgan");
        using var changed = await recipient.PatchJsonAsync(PreferencesPath, new { locale = recipientLocale });
        Assert.Equal(HttpStatusCode.OK, changed.StatusCode);
        SetAcceptLanguage(recipient, requestLocale);

        var workspace = Assert.Single(admin.Workspaces);
        using var joined = await recipient.PostJsonAsync("/api/workspaces/join", new { workspace.InviteCode });
        joined.EnsureSuccessStatusCode();

        using var created = await sender.PostJsonAsync($"/api/workspaces/{workspace.Id}/tasks", new
        {
            title = "Review",
            assigneeId = member.User.Id,
            dueAt = hasDueAt ? clock.GetUtcNow().AddHours(1) : (DateTimeOffset?)null,
            remindAt = clock.GetUtcNow().AddMinutes(-1)
        });
        var task = await TestApiClient.ReadJsonAsync<TaskDto>(created);

        using var scope = factory.Services.CreateScope();
        var scanner = scope.ServiceProvider.GetRequiredService<IReminderScanner>();
        Assert.Equal(1, await scanner.ScanDueRemindersAsync());

        using var response = await recipient.GetAsync($"/api/workspaces/{workspace.Id}/notifications");
        var notifications = await TestApiClient.ReadJsonAsync<NotificationListResponse>(response);
        Assert.Equal(2, notifications.Items.Count);
        var assigned = Assert.Single(notifications.Items, n => n.Type == NotificationType.TaskAssigned);
        Assert.Equal(task.Id, assigned.TaskId);
        Assert.Equal(assignmentTitle, assigned.Title);
        Assert.Equal(task.Title, assigned.Message);
        Assert.Equal("Sam", assigned.ActorDisplayName);
        Assert.Equal(task.Title, assigned.TaskTitle);
        Assert.Null(assigned.HasDueAt);

        var reminder = Assert.Single(notifications.Items, n => n.Type == NotificationType.ReminderDue);
        Assert.Equal(task.Id, reminder.TaskId);
        Assert.Equal(reminderTitle, reminder.Title);
        Assert.Equal(reminderMessage, reminder.Message);
        Assert.Null(reminder.ActorDisplayName);
        Assert.Equal(task.Title, reminder.TaskTitle);
        Assert.Equal(hasDueAt, reminder.HasDueAt);
    }

    [Fact]
    public async Task ReminderTitle_DoesNotSplitSurrogatePairAtLengthLimit()
    {
        var clock = new FakeTimeProvider(DateTimeOffset.UtcNow);
        await using var factory = new TestWebApplicationFactory(customTimeProvider: clock);
        var client = factory.CreateApiClient();
        var registered = await client.RegisterAsync("unicode-reminder@example.com", Password, "Locale User");
        var workspace = Assert.Single(registered.Workspaces);
        var prefix = new string('A', 195);
        var taskTitle = $"{prefix}🚀xyz";

        using var created = await client.PostJsonAsync($"/api/workspaces/{workspace.Id}/tasks",
            new { title = taskTitle, remindAt = clock.GetUtcNow() });
        created.EnsureSuccessStatusCode();

        using var scope = factory.Services.CreateScope();
        var scanner = scope.ServiceProvider.GetRequiredService<IReminderScanner>();
        Assert.Equal(1, await scanner.ScanDueRemindersAsync());

        using var response = await client.GetAsync($"/api/workspaces/{workspace.Id}/notifications");
        var notifications = await TestApiClient.ReadJsonAsync<NotificationListResponse>(response);
        var reminder = Assert.Single(notifications.Items);
        Assert.Equal($"提醒：{prefix}…", reminder.Title);
        Assert.Equal(taskTitle, reminder.TaskTitle);
    }

    [Fact]
    public async Task DatabaseInitializer_RefusesNewerDatabaseWithoutChangingVersion()
    {
        await using var factory = new TestWebApplicationFactory();
        await using var db = new SqliteConnection($"Data Source={factory.DatabasePath};Pooling=False");
        await db.OpenAsync();
        await using var command = db.CreateCommand();
        command.CommandText = "CREATE TABLE FutureSchema (Id INTEGER PRIMARY KEY); PRAGMA user_version = 99;";
        await command.ExecuteNonQueryAsync();
        var error = Assert.Throws<InvalidOperationException>(() => factory.CreateClient());
        Assert.Contains("Unsupported NextTodo database version 99", error.Message);
        command.CommandText = "PRAGMA user_version;";
        Assert.Equal(99L, await command.ExecuteScalarAsync());
        Assert.False(Directory.Exists(factory.AttachmentRootPath));
    }

    [Theory]
    [InlineData(false, false, null)]
    [InlineData(true, false, null)]
    [InlineData(false, true, null)]
    [InlineData(false, true, "liquid-glass")]
    [InlineData(true, true, "teal")]
    public async Task DatabaseInitializer_UpgradesLegacySchemaIdempotentlyAndPreservesRows(
        bool useSharedMemory, bool hasLocale, string? themePalette)
    {
        await using var factory = new TestWebApplicationFactory();
        var userId = Guid.NewGuid();
        var workspaceId = Guid.NewGuid();
        var notificationId = Guid.NewGuid();
        var createdAt = new DateTime(2026, 1, 2, 3, 4, 5, DateTimeKind.Utc);
        var connectionString = new SqliteConnectionStringBuilder
        {
            DataSource = useSharedMemory ? ":memory:" : factory.DatabasePath,
            Pooling = false,
            ForeignKeys = true
        }.ToString();
        await using var connection = new SqliteConnection(connectionString);
        await connection.OpenAsync();
        await using (var command = connection.CreateCommand())
        {
            command.CommandText = """
                CREATE TABLE "Users" (
                    "Id" TEXT NOT NULL PRIMARY KEY, "Email" TEXT NOT NULL, "DisplayName" TEXT NOT NULL,
                    "AvatarColor" TEXT NOT NULL, "PasswordHash" TEXT NOT NULL, "CreatedAt" TEXT NOT NULL
                );
                CREATE TABLE "Workspaces" (
                    "Id" TEXT NOT NULL PRIMARY KEY, "Name" TEXT NOT NULL, "InviteCode" TEXT NOT NULL,
                    "CreatedByUserId" TEXT NOT NULL REFERENCES "Users" ("Id"), "CreatedAt" TEXT NOT NULL
                );
                CREATE TABLE "Projects" (
                    "Id" TEXT NOT NULL PRIMARY KEY, "WorkspaceId" TEXT NOT NULL REFERENCES "Workspaces" ("Id")
                );
                CREATE TABLE "Notifications" (
                    "Id" TEXT NOT NULL PRIMARY KEY, "WorkspaceId" TEXT NOT NULL REFERENCES "Workspaces" ("Id"),
                    "UserId" TEXT NOT NULL REFERENCES "Users" ("Id"), "TaskId" TEXT NULL, "Type" TEXT NOT NULL,
                    "Title" TEXT NOT NULL, "Message" TEXT NOT NULL, "IsRead" INTEGER NOT NULL,
                    "CreatedAt" TEXT NOT NULL, "ReadAt" TEXT NULL
                );
                INSERT INTO "Users" VALUES ($userId, 'legacy@example.com', 'Legacy User', '#4F46E5', 'legacy-hash', $createdAt);
                INSERT INTO "Workspaces" VALUES ($workspaceId, 'Legacy Workspace', 'LEGACY0001', $userId, $createdAt);
                INSERT INTO "Notifications" VALUES (
                    $notificationId, $workspaceId, $userId, NULL, 'TaskAssigned',
                    'Legacy title', 'Legacy message', 1, $createdAt, $createdAt
                );
                """;
            command.Parameters.AddWithValue("$userId", userId);
            command.Parameters.AddWithValue("$workspaceId", workspaceId);
            command.Parameters.AddWithValue("$notificationId", notificationId);
            command.Parameters.AddWithValue("$createdAt", createdAt);
            await command.ExecuteNonQueryAsync();
        }

        if (hasLocale)
        {
            await using var command = connection.CreateCommand();
            command.CommandText = """
                ALTER TABLE "Users" ADD COLUMN "Locale" TEXT NOT NULL DEFAULT 'zh-CN';
                UPDATE "Users" SET "Locale" = 'en';
                """;
            await command.ExecuteNonQueryAsync();
        }

        if (themePalette is not null)
        {
            await using var command = connection.CreateCommand();
            command.CommandText = """
                ALTER TABLE "Users" ADD COLUMN "ThemePalette" TEXT NOT NULL DEFAULT 'indigo';
                UPDATE "Users" SET "ThemePalette" = $themePalette;
                """;
            command.Parameters.AddWithValue("$themePalette", themePalette);
            await command.ExecuteNonQueryAsync();
        }

        var services = new ServiceCollection();
        if (useSharedMemory)
        {
            services.AddDbContext<NextTodoDbContext>(options => options.UseSqlite(connection));
        }
        else
        {
            await connection.CloseAsync();
            services.AddDbContext<NextTodoDbContext>(options => options.UseSqlite(connectionString));
        }

        await using var provider = services.BuildServiceProvider();
        await DatabaseInitializer.InitializeAsync(provider, connectionString, enableDemoSeed: false);
        await DatabaseInitializer.InitializeAsync(provider, connectionString, enableDemoSeed: false);
        Assert.Equal(useSharedMemory ? ConnectionState.Open : ConnectionState.Closed, connection.State);

        using var scope = provider.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();
        var user = Assert.Single(await db.Users.AsNoTracking().ToListAsync());
        Assert.Equal(userId, user.Id);
        Assert.Equal("legacy@example.com", user.Email);
        Assert.Equal("Legacy User", user.DisplayName);
        Assert.Equal("#4F46E5", user.AvatarColor);
        Assert.Equal("legacy-hash", user.PasswordHash);
        Assert.Equal(0, user.TokenVersion);
        Assert.Equal("active", user.Status);
        Assert.Equal("none", user.AdminRole);
        Assert.Null(user.Username);
        Assert.Equal(11L, await db.Database.SqlQueryRaw<long>("PRAGMA user_version").AsAsyncEnumerable().SingleAsync());
        Assert.Equal(createdAt, user.CreatedAt);
        Assert.Equal(hasLocale ? "en" : "zh-CN", user.Locale);
        Assert.Equal("system", user.ThemeMode);
        Assert.Equal(themePalette is null or "liquid-glass" ? "indigo" : themePalette, user.ThemePalette);
        Assert.Equal(themePalette == "liquid-glass", user.LiquidGlassEnabled);
        Assert.Equal("center", user.TaskDetailsPlacement);
        Assert.Equal("wide", user.TaskDetailsWidth);
        Assert.Equal("comfortable", user.ListDensity);
        Assert.Equal("today", user.DefaultView);

        var workspace = Assert.Single(await db.Workspaces.AsNoTracking().ToListAsync());
        Assert.Equal(workspaceId, workspace.Id);
        Assert.Equal(userId, workspace.CreatedByUserId);
        Assert.Equal("Legacy Workspace", workspace.Name);

        var notification = Assert.Single(await db.Notifications.AsNoTracking().ToListAsync());
        Assert.Equal(notificationId, notification.Id);
        Assert.Equal(workspaceId, notification.WorkspaceId);
        Assert.Equal(userId, notification.UserId);
        Assert.Null(notification.TaskId);
        Assert.Equal(NotificationType.TaskAssigned, notification.Type);
        Assert.Equal("Legacy title", notification.Title);
        Assert.Equal("Legacy message", notification.Message);
        Assert.True(notification.IsRead);
        Assert.Equal(createdAt, notification.CreatedAt);
        Assert.Equal(createdAt, notification.ReadAt);
        Assert.Null(notification.ActorDisplayName);
        Assert.Null(notification.TaskTitle);
        Assert.Null(notification.HasDueAt);
    }

    private static void SetAcceptLanguage(TestApiClient client, string? acceptLanguage)
    {
        if (acceptLanguage is not null)
        {
            Assert.True(client.Http.DefaultRequestHeaders.TryAddWithoutValidation("Accept-Language", acceptLanguage));
        }
    }

    private static async Task<ApiErrorBody> AssertErrorAsync(
        HttpResponseMessage response,
        HttpStatusCode status,
        string code,
        string? message = null)
    {
        Assert.Equal(status, response.StatusCode);
        var payload = await TestApiClient.ReadErrorAsync(response);
        Assert.Equal(code, payload.Error.Code);
        if (message is not null)
        {
            Assert.Equal(message, payload.Error.Message);
        }

        return payload.Error;
    }
}
