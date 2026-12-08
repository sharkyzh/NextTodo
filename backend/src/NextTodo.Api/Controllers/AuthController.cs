using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ModelBinding;
using Microsoft.EntityFrameworkCore;
using NextTodo.Api.Contracts;
using NextTodo.Api.Data;
using NextTodo.Api.Domain;
using NextTodo.Api.Infrastructure;
using NextTodo.Api.Services;

namespace NextTodo.Api.Controllers;

[ApiController]
[Route("api/auth")]
public sealed class AuthController(
    NextTodoDbContext db,
    IPasswordHasher<User> passwordHasher,
    JwtTokenService jwtTokenService,
    AuthCookieService authCookieService,
    InviteCodeGenerator inviteCodeGenerator,
    TimeProvider timeProvider) : ControllerBase
{
    private static readonly string[] AvatarPalette =
    [
        "#4F46E5",
        "#0EA5E9",
        "#10B981",
        "#F59E0B",
        "#EF4444",
        "#8B5CF6",
        "#EC4899",
        "#14B8A6"
    ];

    private static readonly EmailAddressAttribute EmailValidator = new();

    [HttpPost("register")]
    [AllowAnonymous]
    public async Task<ActionResult<AuthResponse>> Register(
        [FromBody] RegisterRequest request,
        CancellationToken cancellationToken)
    {
        var errors = new Dictionary<string, List<BackendMessage>>();
        var email = request.Email?.Trim().ToLowerInvariant() ?? string.Empty;
        var password = request.Password ?? string.Empty;
        var displayName = request.DisplayName?.Trim() ?? string.Empty;

        if (string.IsNullOrWhiteSpace(email) || email.Length > 254 || !EmailValidator.IsValid(email))
        {
            ApiValidation.AddError(errors, "email", BackendMessages.InvalidEmail);
        }

        if (password.Length < 8 || password.Length > 128)
        {
            ApiValidation.AddError(errors, "password", BackendMessages.InvalidPasswordLength);
        }

        if (string.IsNullOrWhiteSpace(displayName) || displayName.Length > 100)
        {
            ApiValidation.AddError(errors, "displayName", BackendMessages.InvalidDisplayName);
        }

        var locale = LocaleHelper.ResolveRequestLocale(HttpContext);
        if (request.Locale is not null && !LocaleHelper.TryNormalizeStrictLocale(request.Locale, out locale))
        {
            ApiValidation.AddError(errors, "locale", BackendMessages.InvalidLocale);
        }

        ApiValidation.ThrowIfErrors(errors);

        var now = timeProvider.GetUtcNow().UtcDateTime;

        var user = new User
        {
            Id = Guid.NewGuid(),
            Email = email,
            DisplayName = displayName,
            AvatarColor = PickAvatarColor(email),
            Locale = locale,
            CreatedAt = now
        };
        user.PasswordHash = passwordHasher.HashPassword(user, password);

        var starterWorkspaceName = BackendMessages.Truncate(BackendMessages.StarterWorkspaceName(displayName).In(locale), 100);
        Workspace workspace;

        try
        {
            await using var tx = await SqliteTransactionHelper.BeginImmediateAsync(db, cancellationToken);

            var emailTaken = await db.Users
                .AsNoTracking()
                .AnyAsync(u => u.Email == email, cancellationToken);

            if (emailTaken)
            {
                throw ApiException.Conflict("EMAIL_ALREADY_EXISTS", BackendMessages.EmailAlreadyExists);
            }

            var inviteCode = await inviteCodeGenerator.GenerateUniqueAsync(cancellationToken);

            workspace = new Workspace
            {
                Id = Guid.NewGuid(),
                Name = starterWorkspaceName,
                InviteCode = inviteCode,
                CreatedByUserId = user.Id,
                CreatedAt = now
            };

            var membership = new WorkspaceMember
            {
                WorkspaceId = workspace.Id,
                UserId = user.Id,
                Role = WorkspaceRole.Admin,
                JoinedAt = now
            };

            db.Users.Add(user);
            db.Workspaces.Add(workspace);
            db.WorkspaceMembers.Add(membership);
            await db.SaveChangesAsync(cancellationToken);
            await tx.CommitAsync(cancellationToken);
        }
        catch (DbUpdateException ex) when (SqliteTransactionHelper.IsConstraintViolation(ex))
        {
            db.ChangeTracker.Clear();
            throw ApiException.Conflict("EMAIL_ALREADY_EXISTS", BackendMessages.EmailAlreadyExists);
        }

        var token = jwtTokenService.CreateToken(user);
        authCookieService.SetAuthCookie(HttpContext, token);

        var response = new AuthResponse(
            user.ToDto(),
            [workspace.ToSummaryDto(WorkspaceRole.Admin, memberCount: 1)]);

        return StatusCode(StatusCodes.Status201Created, response);
    }

    [HttpPost("login")]
    [AllowAnonymous]
    public async Task<ActionResult<AuthResponse>> Login(
        [FromBody] LoginRequest request,
        CancellationToken cancellationToken)
    {
        var email = request.Email?.Trim().ToLowerInvariant() ?? string.Empty;
        var password = request.Password ?? string.Empty;

        if (string.IsNullOrWhiteSpace(email) || string.IsNullOrEmpty(password))
        {
            throw ApiException.Unauthorized("INVALID_CREDENTIALS", BackendMessages.InvalidCredentials);
        }

        var user = await db.Users.FirstOrDefaultAsync(u => u.Email == email, cancellationToken);
        if (user is null)
        {
            throw ApiException.Unauthorized("INVALID_CREDENTIALS", BackendMessages.InvalidCredentials);
        }

        var existingPasswordHash = user.PasswordHash;
        var verification = passwordHasher.VerifyHashedPassword(user, existingPasswordHash, password);
        if (verification == PasswordVerificationResult.Failed)
        {
            throw ApiException.Unauthorized("INVALID_CREDENTIALS", BackendMessages.InvalidCredentials);
        }

        if (verification == PasswordVerificationResult.SuccessRehashNeeded)
        {
            var rehashed = passwordHasher.HashPassword(user, password);
            await db.Users
                .Where(u => u.Id == user.Id && u.PasswordHash == existingPasswordHash)
                .ExecuteUpdateAsync(setters => setters.SetProperty(u => u.PasswordHash, rehashed), cancellationToken);
        }

        var token = jwtTokenService.CreateToken(user);
        authCookieService.SetAuthCookie(HttpContext, token);

        var workspaces = await db.GetUserWorkspaceSummariesAsync(user.Id, cancellationToken);
        return Ok(new AuthResponse(user.ToDto(), workspaces));
    }

    [HttpPost("logout")]
    [Authorize]
    public IActionResult Logout()
    {
        authCookieService.ClearAuthCookie(HttpContext);
        return NoContent();
    }

    [HttpGet("me")]
    [Authorize]
    public async Task<ActionResult<AuthResponse>> Me(CancellationToken cancellationToken)
    {
        var userId = WorkspaceAccessService.GetRequiredUserId(User);
        var user = await db.Users
            .AsNoTracking()
            .FirstOrDefaultAsync(u => u.Id == userId, cancellationToken);

        if (user is null)
        {
            authCookieService.ClearAuthCookie(HttpContext);
            throw ApiException.Unauthorized();
        }

        var workspaces = await db.GetUserWorkspaceSummariesAsync(user.Id, cancellationToken);
        return Ok(new AuthResponse(user.ToDto(), workspaces));
    }

    [HttpPatch("me/preferences")]
    [Authorize]
    public async Task<ActionResult<UserDto>> UpdatePreferences(
        [FromBody(EmptyBodyBehavior = EmptyBodyBehavior.Allow)] UpdateUserPreferencesRequest? request,
        CancellationToken cancellationToken)
    {
        if (request is null || !(request.Locale.HasValue || request.ThemeMode.HasValue || request.ThemePalette.HasValue
            || request.TaskDetailsPlacement.HasValue || request.TaskDetailsWidth.HasValue
            || request.ListDensity.HasValue || request.DefaultView.HasValue))
        {
            throw ApiException.ValidationField("preferences", BackendMessages.AtLeastOnePreferenceRequired);
        }

        var errors = new Dictionary<string, List<BackendMessage>>();
        if (request.Locale.HasValue && !LocaleHelper.TryNormalizeStrictLocale(request.Locale.Value, out _))
        {
            ApiValidation.AddError(errors, "locale", BackendMessages.InvalidLocale);
        }
        if (request.ThemeMode.HasValue && !UserPreferenceHelper.TryNormalizeStrictThemeMode(request.ThemeMode.Value, out _))
        {
            ApiValidation.AddError(errors, "themeMode", BackendMessages.InvalidThemeMode);
        }
        if (request.ThemePalette.HasValue && !UserPreferenceHelper.TryNormalizeStrictThemePalette(request.ThemePalette.Value, out _))
        {
            ApiValidation.AddError(errors, "themePalette", BackendMessages.InvalidThemePalette);
        }
        if (request.TaskDetailsPlacement.HasValue && !UserPreferenceHelper.TryNormalizeStrictTaskDetailsPlacement(request.TaskDetailsPlacement.Value, out _))
        {
            ApiValidation.AddError(errors, "taskDetailsPlacement", BackendMessages.InvalidTaskDetailsPlacement);
        }
        if (request.TaskDetailsWidth.HasValue && !UserPreferenceHelper.TryNormalizeStrictTaskDetailsWidth(request.TaskDetailsWidth.Value, out _))
        {
            ApiValidation.AddError(errors, "taskDetailsWidth", BackendMessages.InvalidTaskDetailsWidth);
        }
        if (request.ListDensity.HasValue && !UserPreferenceHelper.TryNormalizeStrictListDensity(request.ListDensity.Value, out _))
        {
            ApiValidation.AddError(errors, "listDensity", BackendMessages.InvalidListDensity);
        }
        if (request.DefaultView.HasValue && !UserPreferenceHelper.TryNormalizeStrictDefaultView(request.DefaultView.Value, out _))
        {
            ApiValidation.AddError(errors, "defaultView", BackendMessages.InvalidDefaultView);
        }

        ApiValidation.ThrowIfErrors(errors);

        var user = await GetTrackedUserAsync(cancellationToken);
        if (request.Locale.HasValue)
        {
            user.Locale = request.Locale.Value!;
        }
        if (request.ThemeMode.HasValue)
        {
            user.ThemeMode = request.ThemeMode.Value!;
        }
        if (request.ThemePalette.HasValue)
        {
            user.ThemePalette = request.ThemePalette.Value!;
        }
        if (request.TaskDetailsPlacement.HasValue)
        {
            user.TaskDetailsPlacement = request.TaskDetailsPlacement.Value!;
        }
        if (request.TaskDetailsWidth.HasValue)
        {
            user.TaskDetailsWidth = request.TaskDetailsWidth.Value!;
        }
        if (request.ListDensity.HasValue)
        {
            user.ListDensity = request.ListDensity.Value!;
        }
        if (request.DefaultView.HasValue)
        {
            user.DefaultView = request.DefaultView.Value!;
        }

        await SaveTrackedUserOrThrowUnauthorizedAsync(user.Id, cancellationToken);
        return Ok(user.ToDto());
    }

    [HttpPatch("me/profile")]
    [Authorize]
    public async Task<ActionResult<UserDto>> UpdateProfile(
        [FromBody(EmptyBodyBehavior = EmptyBodyBehavior.Allow)] UpdateProfileRequest? request,
        CancellationToken cancellationToken)
    {
        if (request is null || !(request.DisplayName.HasValue || request.AvatarColor.HasValue))
        {
            throw ApiException.ValidationField("profile", BackendMessages.AtLeastOneProfileFieldRequired);
        }

        var errors = new Dictionary<string, List<BackendMessage>>();
        var displayName = request.DisplayName.Value?.Trim() ?? string.Empty;
        var avatarColor = request.AvatarColor.Value?.Trim() ?? string.Empty;
        if (request.DisplayName.HasValue && displayName.Length is < 1 or > 100)
        {
            ApiValidation.AddError(errors, "displayName", BackendMessages.InvalidDisplayName);
        }
        if (request.AvatarColor.HasValue && (avatarColor.Length != 7 || !ApiValidation.IsValidColor(avatarColor)))
        {
            ApiValidation.AddError(errors, "avatarColor", BackendMessages.InvalidAvatarColor);
        }

        ApiValidation.ThrowIfErrors(errors);

        var user = await GetTrackedUserAsync(cancellationToken);
        var displayNameChanged = request.DisplayName.HasValue
            && !string.Equals(user.DisplayName, displayName, StringComparison.Ordinal);
        if (displayNameChanged)
        {
            user.DisplayName = displayName;
        }
        if (request.AvatarColor.HasValue)
        {
            user.AvatarColor = avatarColor.ToUpperInvariant();
        }

        await SaveTrackedUserOrThrowUnauthorizedAsync(user.Id, cancellationToken);
        if (displayNameChanged)
        {
            var token = jwtTokenService.CreateToken(user);
            authCookieService.SetAuthCookie(HttpContext, token);
        }

        return Ok(user.ToDto());
    }

    [HttpPost("me/password")]
    [Authorize]
    public async Task<IActionResult> ChangePassword(
        [FromBody(EmptyBodyBehavior = EmptyBodyBehavior.Allow)] ChangePasswordRequest? request,
        CancellationToken cancellationToken)
    {
        var errors = new Dictionary<string, List<BackendMessage>>();
        var currentPassword = request?.CurrentPassword ?? string.Empty;
        var newPassword = request?.NewPassword ?? string.Empty;
        if (string.IsNullOrEmpty(currentPassword))
        {
            ApiValidation.AddError(errors, "currentPassword", BackendMessages.CurrentPasswordRequired);
        }
        if (newPassword.Length is < 8 or > 128)
        {
            ApiValidation.AddError(errors, "newPassword", BackendMessages.InvalidPasswordLength);
        }

        ApiValidation.ThrowIfErrors(errors);

        var user = await GetTrackedUserAsync(cancellationToken);
        var existingPasswordHash = user.PasswordHash;
        if (passwordHasher.VerifyHashedPassword(user, existingPasswordHash, currentPassword) == PasswordVerificationResult.Failed)
        {
            throw InvalidCurrentPassword();
        }
        if (string.Equals(currentPassword, newPassword, StringComparison.Ordinal))
        {
            throw ApiException.ValidationField("newPassword", BackendMessages.NewPasswordMustDiffer);
        }

        var newHash = passwordHasher.HashPassword(user, newPassword);
        var affectedRows = await db.Users
            .Where(u => u.Id == user.Id && u.PasswordHash == existingPasswordHash)
            .ExecuteUpdateAsync(setters => setters.SetProperty(u => u.PasswordHash, newHash), cancellationToken);

        if (affectedRows != 1)
        {
            if (!await db.Users.AnyAsync(u => u.Id == user.Id, cancellationToken))
            {
                throw ApiException.Unauthorized();
            }

            throw InvalidCurrentPassword();
        }

        var token = jwtTokenService.CreateToken(user);
        authCookieService.SetAuthCookie(HttpContext, token);
        return NoContent();
    }

    private static ApiException InvalidCurrentPassword()
        => ApiException.BadRequest("INVALID_CURRENT_PASSWORD", BackendMessages.InvalidCurrentPassword,
            new Dictionary<string, BackendMessage[]> { ["currentPassword"] = [BackendMessages.InvalidCurrentPassword] });

    private async Task<User> GetTrackedUserAsync(CancellationToken cancellationToken)
    {
        var userId = WorkspaceAccessService.GetRequiredUserId(User);
        return await db.Users.FirstOrDefaultAsync(u => u.Id == userId, cancellationToken)
            ?? throw ApiException.Unauthorized();
    }

    private async Task SaveTrackedUserOrThrowUnauthorizedAsync(Guid userId, CancellationToken cancellationToken)
    {
        try
        {
            await db.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateConcurrencyException)
        {
            db.ChangeTracker.Clear();
            if (!await db.Users.AsNoTracking().AnyAsync(u => u.Id == userId, cancellationToken))
            {
                throw ApiException.Unauthorized();
            }

            throw;
        }
    }

    private static string PickAvatarColor(string email)
    {
        uint hash = 2166136261;
        foreach (var ch in email)
        {
            hash ^= ch;
            hash *= 16777619;
        }

        return AvatarPalette[hash % (uint)AvatarPalette.Length];
    }

}
