using System.Data.Common;
using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Text.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Microsoft.Net.Http.Headers;
using NextTodo.Api.Contracts;
using NextTodo.Api.Infrastructure;
using NextTodo.Application.Common;
using NextTodo.Application.Contracts;
using NextTodo.Domain;
using NextTodo.Infrastructure.Persistence;

namespace NextTodo.Api.Tests;

public sealed class UserSettingsAndProfileTests
{
    private const string PreferencesPath = "/api/auth/me/preferences";
    private const string ProfilePath = "/api/auth/me/profile";
    private const string PasswordPath = "/api/auth/me/password";
    private const string AccountEmail = "settings@example.com";
    private const string OriginalName = "Settings User";
    private const string OriginalPassword = "  Settings-original!  ";
    private const string NewPassword = "  Settings-replacement!  ";
    private const string English = "en";

    [Fact]
    public async Task Preferences_PartialAndMultiFieldUpdatesPersistInMeAndFreshLogin()
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        var registered = await client.RegisterAsync(AccountEmail, OriginalPassword, OriginalName);

        using var partial = await client.PatchJsonAsync(PreferencesPath, new { themeMode = "dark" });
        Assert.Equal(HttpStatusCode.OK, partial.StatusCode);
        var afterPartial = registered.User with { ThemeMode = "dark" };
        Assert.Equal(afterPartial, await TestApiClient.ReadJsonAsync<UserDto>(partial));

        using var glassOnly = await client.PatchJsonAsync(PreferencesPath, new { liquidGlassEnabled = true });
        Assert.Equal(HttpStatusCode.OK, glassOnly.StatusCode);
        var withGlass = afterPartial with { LiquidGlassEnabled = true };
        Assert.Equal(withGlass, await TestApiClient.ReadJsonAsync<UserDto>(glassOnly));

        using var multiple = await client.PatchJsonAsync(PreferencesPath, new
        {
            locale = "en",
            themePalette = "teal",
            taskDetailsPlacement = "right",
            taskDetailsWidth = "standard",
            listDensity = "compact",
            defaultView = "all"
        });
        var expected = withGlass with
        {
            Locale = "en",
            ThemePalette = "teal",
            TaskDetailsPlacement = "right",
            TaskDetailsWidth = "standard",
            ListDensity = "compact",
            DefaultView = "all"
        };
        Assert.Equal(HttpStatusCode.OK, multiple.StatusCode);
        Assert.Equal(expected, await TestApiClient.ReadJsonAsync<UserDto>(multiple));
        Assert.Equal(expected, await ReadMeAsync(client));

        var login = await factory.CreateApiClient().LoginAsync(AccountEmail, OriginalPassword);
        Assert.Equal(expected, login.User);

        using var turnOff = await client.PatchJsonAsync(PreferencesPath, new { liquidGlassEnabled = false });
        Assert.Equal(HttpStatusCode.OK, turnOff.StatusCode);
        var withoutGlass = expected with { LiquidGlassEnabled = false };
        Assert.Equal(withoutGlass, await TestApiClient.ReadJsonAsync<UserDto>(turnOff));
        Assert.Equal(withoutGlass, await ReadMeAsync(client));
    }

    [Theory]
    [InlineData("indigo")]
    [InlineData("teal")]
    [InlineData("amber")]
    [InlineData("rose")]
    [InlineData("cloud")]
    public async Task Preferences_PatchThemePaletteReturnsAndPersistsExactValue(string themePalette)
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        await client.RegisterAsync(AccountEmail, OriginalPassword, OriginalName);

        using var updated = await client.PatchJsonAsync(PreferencesPath, new { themePalette });
        Assert.Equal(HttpStatusCode.OK, updated.StatusCode);
        var updatedUser = await TestApiClient.ReadJsonAsync<JsonElement>(updated);
        Assert.Equal(themePalette, updatedUser.GetProperty("themePalette").GetString());

        using var me = await client.GetAsync("/api/auth/me");
        Assert.Equal(HttpStatusCode.OK, me.StatusCode);
        var session = await TestApiClient.ReadJsonAsync<JsonElement>(me);
        Assert.Equal(themePalette, session.GetProperty("user").GetProperty("themePalette").GetString());
    }

    [Theory]
    [InlineData("zh-CN", "主题配色必须为 indigo、teal、amber、rose 或 cloud。")]
    [InlineData(English, "Theme palette must be indigo, teal, amber, rose, or cloud.")]
    public async Task Preferences_RejectsRetiredLiquidGlassPalette(string locale, string expectedMessage)
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        var registered = await client.RegisterAsync(AccountEmail, OriginalPassword, OriginalName);
        client.Http.DefaultRequestHeaders.AcceptLanguage.ParseAdd(locale);

        using var rejected = await client.PatchJsonAsync(PreferencesPath, new { themePalette = "liquid-glass" });
        var error = await AssertErrorAsync(rejected, HttpStatusCode.BadRequest, "VALIDATION_ERROR");
        Assert.NotNull(error.Details);
        var detail = Assert.Single(error.Details);
        Assert.Equal("themePalette", detail.Key);
        Assert.Equal(expectedMessage, Assert.Single(detail.Value));

        Assert.Equal(registered.User, await ReadMeAsync(client));
    }

    [Theory]
    [InlineData("zh-CN")]
    [InlineData(English)]
    public async Task Preferences_RejectInvalidValuesAndLeaveAllStoredFieldsUnchanged(string locale)
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        var registered = await client.RegisterAsync(AccountEmail, OriginalPassword, OriginalName);
        client.Http.DefaultRequestHeaders.AcceptLanguage.ParseAdd(locale);

        using var invalid = await client.PatchRawJsonAsync(PreferencesPath, """
            {
                "locale": "EN",
                "themeMode": "Dark",
                "themePalette": " teal ",
                "liquidGlassEnabled": null,
                "taskDetailsPlacement": null,
                "taskDetailsWidth": "",
                "listDensity": "dense",
                "defaultView": "completed"
            }
            """);
        await AssertValidationAsync(invalid, locale,
            ("locale", BackendMessages.InvalidLocale),
            ("themeMode", BackendMessages.InvalidThemeMode),
            ("themePalette", BackendMessages.InvalidThemePalette),
            ("liquidGlassEnabled", BackendMessages.InvalidLiquidGlassEnabled),
            ("taskDetailsPlacement", BackendMessages.InvalidTaskDetailsPlacement),
            ("taskDetailsWidth", BackendMessages.InvalidTaskDetailsWidth),
            ("listDensity", BackendMessages.InvalidListDensity),
            ("defaultView", BackendMessages.InvalidDefaultView));

        using var mixed = await client.PatchJsonAsync(PreferencesPath, new
        {
            locale = "en",
            themeMode = "dark",
            themePalette = "ROSE",
            defaultView = "upcoming"
        });
        await AssertValidationAsync(mixed, locale, ("themePalette", BackendMessages.InvalidThemePalette));
        Assert.Equal(registered.User, await ReadMeAsync(client));
    }

    [Theory]
    [InlineData("""{"themeMode":1}""", "themeMode")]
    [InlineData("""{"liquidGlassEnabled":1}""", "liquidGlassEnabled")]
    [InlineData("""{"liquidGlassEnabled":"true"}""", "liquidGlassEnabled")]
    public async Task Preferences_RejectWrongValueTypesWithoutCoercingThem(string json, string field)
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        var registered = await client.RegisterAsync(AccountEmail, OriginalPassword, OriginalName);

        using var rejected = await client.PatchRawJsonAsync(PreferencesPath, json);
        var error = await AssertErrorAsync(rejected, HttpStatusCode.BadRequest, "VALIDATION_ERROR");
        Assert.NotNull(error.Details);
        Assert.Equal(field, Assert.Single(error.Details).Key);
        Assert.Equal(registered.User, await ReadMeAsync(client));
    }

    [Fact]
    public async Task Preferences_UseContractDefaultsForUnsupportedStoredValues()
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        var registered = await client.RegisterAsync(AccountEmail, OriginalPassword, OriginalName);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();
            var user = await db.Users.SingleAsync(u => u.Id == registered.User.Id);
            user.Locale = "EN";
            user.ThemeMode = "Dark";
            user.ThemePalette = " teal ";
            user.TaskDetailsPlacement = "left";
            user.TaskDetailsWidth = "";
            user.ListDensity = "dense";
            user.DefaultView = "completed";
            await db.SaveChangesAsync();
        }

        Assert.Equal(registered.User, await ReadMeAsync(client));
    }

    [Fact]
    public async Task Profile_LegacyAccountCanSetAndRenameUsernameWithoutChangingEmailOrDisplayName()
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        var account = await client.RegisterAsync(AccountEmail, OriginalPassword, OriginalName);
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();
            var legacy = await db.Users.SingleAsync(u => u.Id == account.User.Id);
            legacy.Username = null;
            await db.SaveChangesAsync();
        }

        var login = factory.CreateApiClient();
        Assert.Null((await login.LoginAsync(AccountEmail, OriginalPassword)).User.Username);
        using var added = await client.PatchJsonAsync(ProfilePath, new { username = "  林_Alex-1  " });
        Assert.Equal(HttpStatusCode.OK, added.StatusCode);
        Assert.False(added.Headers.Contains(HeaderNames.SetCookie));
        var expected = account.User with { Username = "林_Alex-1" };
        Assert.Equal(expected, await TestApiClient.ReadJsonAsync<UserDto>(added));
        Assert.Equal(expected, (await login.LoginAsync("林_alex-1", OriginalPassword)).User);

        using var casing = await client.PatchJsonAsync(ProfilePath, new { username = "林_ALEX-1" });
        Assert.Equal(HttpStatusCode.OK, casing.StatusCode);
        Assert.Equal("林_ALEX-1", (await ReadMeAsync(client)).Username);
        using var renamed = await client.PatchJsonAsync(ProfilePath, new { username = "new_name" });
        Assert.Equal(HttpStatusCode.OK, renamed.StatusCode);
        expected = expected with { Username = "new_name" };
        Assert.Equal(expected, (await login.LoginAsync("NEW_NAME", OriginalPassword)).User);
        Assert.Equal(expected, (await login.LoginAsync(AccountEmail, OriginalPassword)).User);
        using var old = await login.PostJsonAsync("/api/auth/login", new { email = "林_Alex-1", password = OriginalPassword });
        Assert.Equal(HttpStatusCode.Unauthorized, old.StatusCode);
    }

    [Fact]
    public async Task Profile_RejectsInvalidOrTakenUsernameWithoutSavingOtherFields()
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        var account = await client.RegisterAsync(AccountEmail, OriginalPassword, OriginalName);
        await factory.CreateApiClient().RegisterAsync("other@example.com", OriginalPassword, "Other", "Taken");
        client.Http.DefaultRequestHeaders.AcceptLanguage.ParseAdd(English);
        foreach (var username in new[] { null, " ", "a", "a.b", "a@b", new string('x', 33) })
        {
            using var invalid = await client.PatchJsonAsync(ProfilePath, new { username, displayName = "Invalid" });
            await AssertValidationAsync(invalid, English, ("username", BackendMessages.InvalidUsername));
        }
        foreach (var username in new[] { "  TAKEN ", "Admin" })
        {
            using var conflict = await client.PatchJsonAsync(ProfilePath, new { username, displayName = "Conflict" });
            Assert.Equal(HttpStatusCode.Conflict, conflict.StatusCode);
            Assert.Equal("USERNAME_ALREADY_EXISTS", (await TestApiClient.ReadErrorAsync(conflict)).Error.Code);
        }
        Assert.Equal(account.User, await ReadMeAsync(client));
    }

    [Fact]
    public async Task Profile_NormalizesValuesAndRefreshesCookieMembersAndTaskAssignees()
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        var observer = factory.CreateApiClient();
        using var registration = await RegisterAsync(client);
        var registered = await TestApiClient.ReadJsonAsync<AuthResponse>(registration);
        var originalToken = ReadAuthToken(registration);
        var workspace = Assert.Single(registered.Workspaces);
        var workspacePath = $"/api/workspaces/{workspace.Id}";

        await observer.RegisterAsync("observer@example.com", OriginalPassword, "Observer");
        using var joined = await observer.PostJsonAsync("/api/workspaces/join", new { workspace.InviteCode });
        joined.EnsureSuccessStatusCode();
        using var created = await client.PostJsonAsync($"{workspacePath}/tasks", new
        {
            title = "Review settings",
            assigneeId = registered.User.Id
        });
        var task = await TestApiClient.ReadJsonAsync<TaskDto>(created);

        using var updated = await client.PatchJsonAsync(ProfilePath, new
        {
            displayName = "  Updated Name  ",
            avatarColor = "  #ab12ef  "
        });
        Assert.Equal(HttpStatusCode.OK, updated.StatusCode);
        var expected = registered.User with { DisplayName = "Updated Name", AvatarColor = "#AB12EF" };
        Assert.Equal(expected, await TestApiClient.ReadJsonAsync<UserDto>(updated));
        var token = ReadAuthToken(updated);
        Assert.NotEqual(originalToken.Id, token.Id);
        Assert.Equal(expected.Id.ToString(), token.Subject);
        Assert.Equal(expected.DisplayName, Assert.Single(token.Claims, c => c.Type == JwtRegisteredClaimNames.Name).Value);
        Assert.Equal(expected, await ReadMeAsync(client));

        using var membersResponse = await observer.GetAsync($"{workspacePath}/members");
        var members = await TestApiClient.ReadJsonAsync<ListResponse<WorkspaceMemberDto>>(membersResponse);
        var member = Assert.Single(members.Items, m => m.UserId == expected.Id);
        Assert.Equal(expected.DisplayName, member.DisplayName);
        Assert.Equal(expected.AvatarColor, member.AvatarColor);

        using var taskResponse = await observer.GetAsync($"{workspacePath}/tasks/{task.Id}");
        var refreshedTask = await TestApiClient.ReadJsonAsync<TaskDto>(taskResponse);
        Assert.Equal(new TaskAssigneeDto(expected.Id, expected.DisplayName, expected.AvatarColor, expected.Email), refreshedTask.Assignee);
    }

    [Fact]
    public async Task Profile_UpdatesOnlyProvidedFieldsAndRefreshesCookieOnlyWhenNameChanges()
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        var registered = await client.RegisterAsync(AccountEmail, OriginalPassword, OriginalName);

        using var colorOnly = await client.PatchJsonAsync(ProfilePath, new { avatarColor = "#0ea5e9" });
        Assert.Equal(HttpStatusCode.OK, colorOnly.StatusCode);
        Assert.False(colorOnly.Headers.Contains(HeaderNames.SetCookie));
        var expected = registered.User with { AvatarColor = "#0EA5E9" };
        Assert.Equal(expected, await TestApiClient.ReadJsonAsync<UserDto>(colorOnly));

        using var sameName = await client.PatchJsonAsync(ProfilePath, new { displayName = $" {OriginalName} " });
        Assert.Equal(HttpStatusCode.OK, sameName.StatusCode);
        Assert.False(sameName.Headers.Contains(HeaderNames.SetCookie));
        Assert.Equal(expected, await TestApiClient.ReadJsonAsync<UserDto>(sameName));

        using var nameOnly = await client.PatchJsonAsync(ProfilePath, new { displayName = "Renamed" });
        Assert.Equal(HttpStatusCode.OK, nameOnly.StatusCode);
        Assert.True(nameOnly.Headers.Contains(HeaderNames.SetCookie));
        Assert.Equal(expected with { DisplayName = "Renamed" }, await TestApiClient.ReadJsonAsync<UserDto>(nameOnly));
    }

    [Theory]
    [InlineData("{}")]
    [InlineData("null")]
    [InlineData("")]
    public async Task Profile_RejectsEmptyPayload(string body)
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        await client.RegisterAsync(AccountEmail, OriginalPassword, OriginalName);
        client.Http.DefaultRequestHeaders.AcceptLanguage.ParseAdd(English);

        using var rejected = await client.PatchRawJsonAsync(ProfilePath, body);
        await AssertValidationAsync(rejected, English, ("profile", BackendMessages.AtLeastOneProfileFieldRequired));
    }

    [Fact]
    public async Task Profile_ReportsAllInvalidFieldsWithoutPartialWrites()
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        var registered = await client.RegisterAsync(AccountEmail, OriginalPassword, OriginalName);
        client.Http.DefaultRequestHeaders.AcceptLanguage.ParseAdd(English);

        using var invalid = await client.PatchRawJsonAsync(ProfilePath, """{"displayName":"  ","avatarColor":null}""");
        await AssertValidationAsync(invalid, English,
            ("displayName", BackendMessages.InvalidDisplayName), ("avatarColor", BackendMessages.InvalidAvatarColor));

        using var longName = await client.PatchJsonAsync(ProfilePath,
            new { displayName = new string('x', 101), avatarColor = "#AB12EF" });
        await AssertValidationAsync(longName, English, ("displayName", BackendMessages.InvalidDisplayName));

        foreach (var color in new[] { "red", "#xyzxyz", "#abc", "#12345678" })
        {
            using var badColor = await client.PatchJsonAsync(ProfilePath,
                new { displayName = "Should not save", avatarColor = color });
            await AssertValidationAsync(badColor, English, ("avatarColor", BackendMessages.InvalidAvatarColor));
            Assert.False(badColor.Headers.Contains(HeaderNames.SetCookie));
        }

        Assert.Equal(registered.User, await ReadMeAsync(client));
    }

    [Fact]
    public async Task Password_ChangesPasswordExactlyAsProvidedAndRefreshesCookie()
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        using var registration = await RegisterAsync(client);
        var registered = await TestApiClient.ReadJsonAsync<AuthResponse>(registration);
        var originalToken = ReadAuthToken(registration);
        var otherDevice = factory.CreateApiClient();
        await otherDevice.LoginAsync(AccountEmail, OriginalPassword);

        using var changed = await client.PostJsonAsync(PasswordPath,
            new { currentPassword = OriginalPassword, newPassword = NewPassword });
        Assert.Equal(HttpStatusCode.NoContent, changed.StatusCode);
        Assert.Empty(await changed.Content.ReadAsStringAsync());
        var token = ReadAuthToken(changed);
        Assert.Equal(originalToken.Subject, token.Subject);
        Assert.NotEqual(originalToken.Id, token.Id);
        Assert.Equal(registered.User, await ReadMeAsync(client));
        using var oldWorkspace = await otherDevice.GetAsync($"/api/workspaces/{registered.Workspaces[0].Id}/tasks");
        Assert.Equal(HttpStatusCode.Unauthorized, oldWorkspace.StatusCode);
        using var oldSession = await otherDevice.GetAsync("/api/auth/me");
        await AssertErrorAsync(oldSession, HttpStatusCode.Unauthorized, "UNAUTHORIZED");

        var freshClient = factory.CreateApiClient();
        foreach (var password in new[] { OriginalPassword, NewPassword.Trim() })
        {
            using var rejected = await freshClient.PostJsonAsync("/api/auth/login", new { email = AccountEmail, password });
            await AssertErrorAsync(rejected, HttpStatusCode.Unauthorized, "INVALID_CREDENTIALS");
        }
        var login = await freshClient.LoginAsync(AccountEmail, NewPassword);
        Assert.Equal(registered.User, login.User);
    }

    [Fact]
    public async Task Login_RehashDoesNotOverwriteAConcurrentPasswordChange()
    {
        await using var factory = new TestWebApplicationFactory();
        var passwordClient = factory.CreateApiClient();
        var registered = await passwordClient.RegisterAsync(AccountEmail, OriginalPassword, OriginalName);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();
        var account = db.Users.Where(u => u.Id == registered.User.Id);
        var user = await account.SingleAsync();
        var legacyHasher = new PasswordHasher<User>(Options.Create(new PasswordHasherOptions
        {
            CompatibilityMode = PasswordHasherCompatibilityMode.IdentityV2
        }));
        user.PasswordHash = legacyHasher.HashPassword(user, OriginalPassword);
        await db.SaveChangesAsync();

        // Only the login host pauses writes, so ChangePassword can commit while the rehash waits.
        var gate = new UserUpdateGate(nameof(User.PasswordHash), expectedUpdates: 1);
        await using var loginHost = factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
            services.ConfigureDbContext<NextTodoDbContext>(options => options.AddInterceptors(gate))));
        var loginClient = new TestApiClient(loginHost.CreateClient());
        var pendingLogin = loginClient.PostJsonAsync("/api/auth/login",
            new { email = AccountEmail, password = OriginalPassword });
        var storedHash = account.Select(u => u.PasswordHash);
        string replacementHash;
        try
        {
            await gate.WaitForUpdatesAsync();
            using var changed = await passwordClient.PostJsonAsync(PasswordPath,
                new { currentPassword = OriginalPassword, newPassword = NewPassword });
            Assert.Equal(HttpStatusCode.NoContent, changed.StatusCode);
            replacementHash = await storedHash.SingleAsync();
        }
        finally
        {
            gate.Release();
        }

        using var inFlightLogin = await pendingLogin;
        Assert.Equal(HttpStatusCode.OK, inFlightLogin.StatusCode);
        Assert.Equal(replacementHash, await storedHash.SingleAsync());

        var freshClient = factory.CreateApiClient();
        using var rejected = await freshClient.PostJsonAsync("/api/auth/login",
            new { email = AccountEmail, password = OriginalPassword });
        await AssertErrorAsync(rejected, HttpStatusCode.Unauthorized, "INVALID_CREDENTIALS");
        var login = await freshClient.LoginAsync(AccountEmail, NewPassword);
        Assert.Equal(registered.User, login.User);
    }

    [Fact]
    public async Task Password_ConcurrentChangesWithSameCurrentPasswordAllowOnlyOneUpdate()
    {
        const string otherPassword = "Settings-concurrent!";
        var gate = new UserUpdateGate(nameof(User.PasswordHash), expectedUpdates: 2);
        await using var factory = new TestWebApplicationFactory();
        await using var host = factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
            services.ConfigureDbContext<NextTodoDbContext>(options => options.AddInterceptors(gate))));
        var firstClient = new TestApiClient(host.CreateClient());
        var secondClient = new TestApiClient(host.CreateClient());
        var registered = await firstClient.RegisterAsync(AccountEmail, OriginalPassword, OriginalName);
        await secondClient.LoginAsync(AccountEmail, OriginalPassword);
        firstClient.Http.DefaultRequestHeaders.AcceptLanguage.ParseAdd(English);
        secondClient.Http.DefaultRequestHeaders.AcceptLanguage.ParseAdd(English);

        var firstUpdate = firstClient.PostJsonAsync(PasswordPath,
            new { currentPassword = OriginalPassword, newPassword = NewPassword });
        var secondUpdate = secondClient.PostJsonAsync(PasswordPath,
            new { currentPassword = OriginalPassword, newPassword = otherPassword });
        try
        {
            await gate.WaitForUpdatesAsync();
        }
        finally
        {
            gate.Release();
        }

        using var first = await firstUpdate;
        using var second = await secondUpdate;
        var attempts = new[] { (Response: first, Password: NewPassword), (Response: second, Password: otherPassword) };
        var winner = Assert.Single(attempts, attempt => attempt.Response.StatusCode == HttpStatusCode.NoContent);
        var loser = Assert.Single(attempts, attempt => attempt.Response != winner.Response);
        Assert.True(winner.Response.Headers.Contains(HeaderNames.SetCookie));

        var error = await AssertErrorAsync(loser.Response, HttpStatusCode.BadRequest, "INVALID_CURRENT_PASSWORD");
        Assert.NotNull(error.Details);
        var detail = Assert.Single(error.Details);
        Assert.Equal("currentPassword", detail.Key);
        Assert.Equal(BackendMessages.InvalidCurrentPassword.In(English), Assert.Single(detail.Value));
        Assert.False(loser.Response.Headers.Contains(HeaderNames.SetCookie));

        var freshClient = new TestApiClient(host.CreateClient());
        using var rejected = await freshClient.PostJsonAsync("/api/auth/login",
            new { email = AccountEmail, password = loser.Password });
        await AssertErrorAsync(rejected, HttpStatusCode.Unauthorized, "INVALID_CREDENTIALS");
        var login = await freshClient.LoginAsync(AccountEmail, winner.Password);
        Assert.Equal(registered.User, login.User);
    }

    [Fact]
    public async Task Password_ReturnsUnauthorizedWithoutSetCookieWhenUserIsDeletedBeforeUpdate()
    {
        var gate = new UserUpdateGate(nameof(User.PasswordHash), expectedUpdates: 1);
        await using var factory = new TestWebApplicationFactory();
        await using var host = factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
            services.ConfigureDbContext<NextTodoDbContext>(options => options.AddInterceptors(gate))));
        var client = new TestApiClient(host.CreateClient());
        var registered = await client.RegisterAsync(AccountEmail, OriginalPassword, OriginalName);
        var workspace = Assert.Single(registered.Workspaces);

        var update = client.PostJsonAsync(PasswordPath,
            new { currentPassword = OriginalPassword, newPassword = NewPassword });
        try
        {
            await gate.WaitForUpdatesAsync();
            using var scope = host.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();
            Assert.Equal(1, await db.Workspaces.Where(w => w.Id == workspace.Id).ExecuteDeleteAsync());
            Assert.Equal(1, await db.Users.Where(u => u.Id == registered.User.Id).ExecuteDeleteAsync());
        }
        finally
        {
            gate.Release();
        }

        using var response = await update;
        await AssertErrorAsync(response, HttpStatusCode.Unauthorized, "UNAUTHORIZED");
        Assert.False(response.Headers.Contains(HeaderNames.SetCookie));
    }

    [Theory]
    [InlineData("zh-CN")]
    [InlineData(English)]
    public async Task Password_RejectsIncorrectCurrentAndIdenticalNewPasswordsWithoutEndingSession(string locale)
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        var registered = await client.RegisterAsync(AccountEmail, OriginalPassword, OriginalName);
        client.Http.DefaultRequestHeaders.AcceptLanguage.ParseAdd(locale);

        using var wrong = await client.PostJsonAsync(PasswordPath,
            new { currentPassword = "   ", newPassword = NewPassword });
        var error = await AssertErrorAsync(wrong, HttpStatusCode.BadRequest, "INVALID_CURRENT_PASSWORD");
        var expectedMessage = BackendMessages.InvalidCurrentPassword.In(locale);
        Assert.Equal(expectedMessage, error.Message);
        Assert.NotNull(error.Details);
        var detail = Assert.Single(error.Details);
        Assert.Equal("currentPassword", detail.Key);
        Assert.Equal(expectedMessage, Assert.Single(detail.Value));
        Assert.False(wrong.Headers.Contains(HeaderNames.SetCookie));

        using var same = await client.PostJsonAsync(PasswordPath,
            new { currentPassword = OriginalPassword, newPassword = OriginalPassword });
        await AssertValidationAsync(same, locale, ("newPassword", BackendMessages.NewPasswordMustDiffer));
        Assert.False(same.Headers.Contains(HeaderNames.SetCookie));
        Assert.Equal(registered.User, await ReadMeAsync(client));
        Assert.Equal(registered.User, (await factory.CreateApiClient().LoginAsync(AccountEmail, OriginalPassword)).User);
    }

    [Fact]
    public async Task Password_RejectsEmptyBodiesAndMissingOrOutOfRangeFields()
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        await client.RegisterAsync(AccountEmail, OriginalPassword, OriginalName);
        client.Http.DefaultRequestHeaders.AcceptLanguage.ParseAdd(English);

        using var empty = await client.PostEmptyAsync(PasswordPath);
        var requiredFields = new[]
        {
            ("currentPassword", BackendMessages.CurrentPasswordRequired),
            ("newPassword", BackendMessages.InvalidPasswordLength)
        };
        await AssertValidationAsync(empty, English, requiredFields);
        using var nullBody = await client.PostJsonAsync<object?>(PasswordPath, null);
        await AssertValidationAsync(nullBody, English, requiredFields);
        using var emptyObject = await client.PostJsonAsync(PasswordPath, new { });
        await AssertValidationAsync(emptyObject, English, requiredFields);

        foreach (var currentPassword in new[] { "", null })
        {
            using var missing = await client.PostJsonAsync(PasswordPath, new { currentPassword, newPassword = NewPassword });
            await AssertValidationAsync(missing, English, ("currentPassword", BackendMessages.CurrentPasswordRequired));
        }
        foreach (var newPassword in new[] { "", new string('x', 7), new string('x', 129), null })
        {
            using var invalid = await client.PostJsonAsync(PasswordPath, new { currentPassword = OriginalPassword, newPassword });
            await AssertValidationAsync(invalid, English, ("newPassword", BackendMessages.InvalidPasswordLength));
        }
    }

    [Fact]
    public async Task ProfileAndPassword_RequireAuthenticationAndCsrf()
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        var profile = new { displayName = "Renamed" };
        var password = new { currentPassword = OriginalPassword, newPassword = NewPassword };

        using var anonymousProfile = await client.PatchJsonAsync(ProfilePath, profile);
        using var anonymousPassword = await client.PostJsonAsync(PasswordPath, password);
        await AssertErrorAsync(anonymousProfile, HttpStatusCode.Unauthorized, "UNAUTHORIZED");
        await AssertErrorAsync(anonymousPassword, HttpStatusCode.Unauthorized, "UNAUTHORIZED");

        var registered = await client.RegisterAsync(AccountEmail, OriginalPassword, OriginalName);
        using var noCsrfProfile = await client.PatchJsonAsync(ProfilePath, profile, includeCsrf: false);
        using var noCsrfPassword = await client.PostJsonAsync(PasswordPath, password, includeCsrf: false);
        await AssertErrorAsync(noCsrfProfile, HttpStatusCode.Forbidden, "CSRF_HEADER_MISSING");
        await AssertErrorAsync(noCsrfPassword, HttpStatusCode.Forbidden, "CSRF_HEADER_MISSING");
        Assert.Equal(registered.User, await ReadMeAsync(client));
    }

    [Fact]
    public async Task ProfileAndPassword_ReturnUnauthorizedWithoutClearingCookieForDeletedAccount()
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        var registered = await client.RegisterAsync(AccountEmail, OriginalPassword, OriginalName);
        var workspace = Assert.Single(registered.Workspaces);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();
            Assert.Equal(1, await db.Workspaces.Where(w => w.Id == workspace.Id).ExecuteDeleteAsync());
            Assert.Equal(1, await db.Users.Where(u => u.Id == registered.User.Id).ExecuteDeleteAsync());
        }

        using var profile = await client.PatchJsonAsync(ProfilePath, new { displayName = "Renamed" });
        using var password = await client.PostJsonAsync(PasswordPath,
            new { currentPassword = OriginalPassword, newPassword = NewPassword });
        await AssertErrorAsync(profile, HttpStatusCode.Unauthorized, "UNAUTHORIZED");
        await AssertErrorAsync(password, HttpStatusCode.Unauthorized, "UNAUTHORIZED");
        Assert.False(profile.Headers.Contains(HeaderNames.SetCookie));
        Assert.False(password.Headers.Contains(HeaderNames.SetCookie));
    }

    [Theory]
    [InlineData(PreferencesPath, """{"themeMode":"dark"}""", nameof(User.ThemeMode))]
    [InlineData(ProfilePath, """{"displayName":"Renamed"}""", nameof(User.DisplayName))]
    public async Task SettingsPatch_ReturnsUnauthorizedWithoutSetCookieWhenUserIsDeletedBeforeSave(
        string path, string body, string updatedColumn)
    {
        var gate = new UserUpdateGate(updatedColumn, expectedUpdates: 1);
        await using var factory = new TestWebApplicationFactory();
        await using var host = factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
            services.ConfigureDbContext<NextTodoDbContext>(options => options.AddInterceptors(gate))));
        var client = new TestApiClient(host.CreateClient());
        var registered = await client.RegisterAsync(AccountEmail, OriginalPassword, OriginalName);
        var workspace = Assert.Single(registered.Workspaces);

        var update = client.PatchRawJsonAsync(path, body);
        try
        {
            await gate.WaitForUpdatesAsync();
            using var scope = host.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<NextTodoDbContext>();
            Assert.Equal(1, await db.Workspaces.Where(w => w.Id == workspace.Id).ExecuteDeleteAsync());
            Assert.Equal(1, await db.Users.Where(u => u.Id == registered.User.Id).ExecuteDeleteAsync());
        }
        finally
        {
            gate.Release();
        }

        using var response = await update;
        await AssertErrorAsync(response, HttpStatusCode.Unauthorized, "UNAUTHORIZED");
        Assert.False(response.Headers.Contains(HeaderNames.SetCookie));
    }

    private static Task<HttpResponseMessage> RegisterAsync(TestApiClient client)
        => client.PostJsonAsync("/api/auth/register", new { email = AccountEmail, username = "profile", password = OriginalPassword, displayName = OriginalName });

    private static async Task<UserDto> ReadMeAsync(TestApiClient client)
    {
        using var response = await client.GetAsync("/api/auth/me");
        return (await TestApiClient.ReadJsonAsync<AuthResponse>(response)).User;
    }

    private static JwtSecurityToken ReadAuthToken(HttpResponseMessage response)
    {
        var cookie = SetCookieHeaderValue.Parse(Assert.Single(response.Headers.GetValues(HeaderNames.SetCookie)));
        Assert.Equal(AuthCookieService.CookieName, cookie.Name.Value);
        Assert.True(cookie.HttpOnly);
        return new JwtSecurityTokenHandler().ReadJwtToken(cookie.Value.Value);
    }

    private static async Task AssertValidationAsync(
        HttpResponseMessage response, string locale, params (string Field, BackendMessage Message)[] expected)
    {
        var error = await AssertErrorAsync(response, HttpStatusCode.BadRequest, "VALIDATION_ERROR");
        Assert.NotNull(error.Details);
        Assert.Equal(expected.Length, error.Details.Count);
        foreach (var (field, message) in expected)
        {
            Assert.Equal(message.In(locale), Assert.Single(error.Details[field]));
        }
    }

    private static async Task<ApiErrorBody> AssertErrorAsync(HttpResponseMessage response, HttpStatusCode status, string code)
    {
        Assert.Equal(status, response.StatusCode);
        var payload = await TestApiClient.ReadErrorAsync(response);
        Assert.Equal(code, payload.Error.Code);
        return payload.Error;
    }

    private sealed class UserUpdateGate(string updatedColumn, int expectedUpdates) : DbCommandInterceptor
    {
        private readonly TaskCompletionSource _updatesReady = new(TaskCreationOptions.RunContinuationsAsynchronously);
        private readonly TaskCompletionSource _release = new(TaskCreationOptions.RunContinuationsAsynchronously);
        private int _remainingUpdates = expectedUpdates;

        public Task WaitForUpdatesAsync() => _updatesReady.Task.WaitAsync(TimeSpan.FromSeconds(15));

        public void Release() => _release.SetResult();

        public override async ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<int> result,
            CancellationToken cancellationToken = default)
        {
            await PauseUserUpdateAsync(command, cancellationToken);
            return result;
        }

        // SQLite tracked updates use a reader for RETURNING, while ExecuteUpdateAsync uses a non-query.
        public override async ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result,
            CancellationToken cancellationToken = default)
        {
            await PauseUserUpdateAsync(command, cancellationToken);
            return result;
        }

        private async Task PauseUserUpdateAsync(DbCommand command, CancellationToken cancellationToken)
        {
            if (command.CommandText.StartsWith("UPDATE \"Users\"", StringComparison.Ordinal)
                && command.CommandText.Contains($"\"{updatedColumn}\"", StringComparison.Ordinal))
            {
                if (Interlocked.Decrement(ref _remainingUpdates) == 0)
                {
                    _updatesReady.SetResult();
                }
                await _release.Task.WaitAsync(cancellationToken);
            }
        }
    }
}
