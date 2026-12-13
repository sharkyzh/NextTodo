using System.ComponentModel.DataAnnotations;
using NextTodo.Application.Common;
using NextTodo.Application.Contracts;
using NextTodo.Application.Persistence;
using NextTodo.Application.Workspaces;
using NextTodo.Domain;

namespace NextTodo.Application.Accounts;

public sealed class AccountUseCases(
    IUserStore users,
    IWorkspaceStore workspaces,
    IAccountPasswordHasher passwordHasher,
    InviteCodeGenerator inviteCodeGenerator,
    IUnitOfWork unitOfWork,
    TimeProvider timeProvider)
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

    public async Task<AuthResponse> RegisterAsync(RegisterRequest request, string requestLocale, CancellationToken cancellationToken)
    {
        var errors = new Dictionary<string, List<BackendMessage>>();
        var email = request.Email?.Trim().ToLowerInvariant() ?? string.Empty;
        var password = request.Password ?? string.Empty;
        var displayName = request.DisplayName?.Trim() ?? string.Empty;

        if (string.IsNullOrWhiteSpace(email) || email.Length > 254 || !EmailValidator.IsValid(email))
        {
            InputValidation.AddError(errors, "email", BackendMessages.InvalidEmail);
        }

        if (password.Length < 8 || password.Length > 128)
        {
            InputValidation.AddError(errors, "password", BackendMessages.InvalidPasswordLength);
        }

        if (string.IsNullOrWhiteSpace(displayName) || displayName.Length > 100)
        {
            InputValidation.AddError(errors, "displayName", BackendMessages.InvalidDisplayName);
        }

        var locale = requestLocale;
        if (request.Locale is not null && !LocaleHelper.TryNormalizeStrictLocale(request.Locale, out locale))
        {
            InputValidation.AddError(errors, "locale", BackendMessages.InvalidLocale);
        }

        InputValidation.ThrowIfErrors(errors);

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
            await using var tx = await unitOfWork.BeginWriteAsync(cancellationToken);

            var emailTaken = await users.EmailExistsAsync(email, cancellationToken);

            if (emailTaken)
            {
                throw UseCaseException.Conflict("EMAIL_ALREADY_EXISTS", BackendMessages.EmailAlreadyExists);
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

            users.Add(user);
            workspaces.Add(workspace);
            workspaces.Add(membership);
            await unitOfWork.SaveChangesAsync(cancellationToken);
            await tx.CommitAsync(cancellationToken);
        }
        catch (StoreConstraintException)
        {
            throw UseCaseException.Conflict("EMAIL_ALREADY_EXISTS", BackendMessages.EmailAlreadyExists);
        }

        return new AuthResponse(
            user.ToDto(),
            [workspace.ToSummaryDto(WorkspaceRole.Admin, memberCount: 1)]);
    }

    public async Task<(AuthResponse Response, int TokenVersion)> LoginAsync(LoginRequest request, CancellationToken cancellationToken)
    {
        var email = request.Email?.Trim().ToLowerInvariant() ?? string.Empty;
        var password = request.Password ?? string.Empty;

        if (string.IsNullOrWhiteSpace(email) || string.IsNullOrEmpty(password))
        {
            throw UseCaseException.Unauthorized("INVALID_CREDENTIALS", BackendMessages.InvalidCredentials);
        }

        var user = await users.FindUserByEmailAsync(email, cancellationToken);
        if (user is null)
        {
            throw UseCaseException.Unauthorized("INVALID_CREDENTIALS", BackendMessages.InvalidCredentials);
        }

        var existingPasswordHash = user.PasswordHash;
        var verification = passwordHasher.VerifyHashedPassword(user, existingPasswordHash, password);
        if (verification == PasswordHashVerification.Failed)
        {
            throw UseCaseException.Unauthorized("INVALID_CREDENTIALS", BackendMessages.InvalidCredentials);
        }

        if (verification == PasswordHashVerification.RehashNeeded)
        {
            var rehashed = passwordHasher.HashPassword(user, password);
            await users.ChangePasswordHashAsync(user.Id, existingPasswordHash, rehashed, revokeSessions: false, cancellationToken);
        }

        var userWorkspaces = await workspaces.ListUserWorkspacesAsync(user.Id, cancellationToken);
        return (new AuthResponse(user.ToDto(), userWorkspaces), user.TokenVersion);
    }

    public async Task<AuthResponse?> MeAsync(Guid userId, CancellationToken cancellationToken)
    {
        var user = await users.FindUserAsync(userId, cancellationToken);

        if (user is null)
        {
            return null;
        }

        var userWorkspaces = await workspaces.ListUserWorkspacesAsync(user.Id, cancellationToken);
        return new AuthResponse(user.ToDto(), userWorkspaces);
    }

    public async Task<UserDto> UpdatePreferencesAsync(
        Guid? userId, UpdateUserPreferencesRequest? request, CancellationToken cancellationToken)
    {
        if (request is null || !(request.Locale.HasValue || request.ThemeMode.HasValue || request.ThemePalette.HasValue || request.LiquidGlassEnabled.HasValue
            || request.TaskDetailsPlacement.HasValue || request.TaskDetailsWidth.HasValue
            || request.ListDensity.HasValue || request.DefaultView.HasValue))
        {
            throw UseCaseException.ValidationField("preferences", BackendMessages.AtLeastOnePreferenceRequired);
        }

        var errors = new Dictionary<string, List<BackendMessage>>();
        if (request.Locale.HasValue && !LocaleHelper.TryNormalizeStrictLocale(request.Locale.Value, out _))
        {
            InputValidation.AddError(errors, "locale", BackendMessages.InvalidLocale);
        }
        if (request.ThemeMode.HasValue && !UserPreferenceHelper.TryNormalizeStrictThemeMode(request.ThemeMode.Value, out _))
        {
            InputValidation.AddError(errors, "themeMode", BackendMessages.InvalidThemeMode);
        }
        if (request.ThemePalette.HasValue && !UserPreferenceHelper.TryNormalizeStrictThemePalette(request.ThemePalette.Value, out _))
        {
            InputValidation.AddError(errors, "themePalette", BackendMessages.InvalidThemePalette);
        }
        if (request.LiquidGlassEnabled.HasValue && request.LiquidGlassEnabled.Value is null)
        {
            InputValidation.AddError(errors, "liquidGlassEnabled", BackendMessages.InvalidLiquidGlassEnabled);
        }
        if (request.TaskDetailsPlacement.HasValue && !UserPreferenceHelper.TryNormalizeStrictTaskDetailsPlacement(request.TaskDetailsPlacement.Value, out _))
        {
            InputValidation.AddError(errors, "taskDetailsPlacement", BackendMessages.InvalidTaskDetailsPlacement);
        }
        if (request.TaskDetailsWidth.HasValue && !UserPreferenceHelper.TryNormalizeStrictTaskDetailsWidth(request.TaskDetailsWidth.Value, out _))
        {
            InputValidation.AddError(errors, "taskDetailsWidth", BackendMessages.InvalidTaskDetailsWidth);
        }
        if (request.ListDensity.HasValue && !UserPreferenceHelper.TryNormalizeStrictListDensity(request.ListDensity.Value, out _))
        {
            InputValidation.AddError(errors, "listDensity", BackendMessages.InvalidListDensity);
        }
        if (request.DefaultView.HasValue && !UserPreferenceHelper.TryNormalizeStrictDefaultView(request.DefaultView.Value, out _))
        {
            InputValidation.AddError(errors, "defaultView", BackendMessages.InvalidDefaultView);
        }

        InputValidation.ThrowIfErrors(errors);

        var user = await GetTrackedUserAsync(userId, cancellationToken);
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
        if (request.LiquidGlassEnabled.Value is { } liquidGlassEnabled)
        {
            user.LiquidGlassEnabled = liquidGlassEnabled;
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
        return user.ToDto();
    }

    public async Task<(UserDto User, bool DisplayNameChanged)> UpdateProfileAsync(
        Guid? userId, UpdateProfileRequest? request, CancellationToken cancellationToken)
    {
        if (request is null || !(request.DisplayName.HasValue || request.AvatarColor.HasValue))
        {
            throw UseCaseException.ValidationField("profile", BackendMessages.AtLeastOneProfileFieldRequired);
        }

        var errors = new Dictionary<string, List<BackendMessage>>();
        var displayName = request.DisplayName.Value?.Trim() ?? string.Empty;
        var avatarColor = request.AvatarColor.Value?.Trim() ?? string.Empty;
        if (request.DisplayName.HasValue && displayName.Length is < 1 or > 100)
        {
            InputValidation.AddError(errors, "displayName", BackendMessages.InvalidDisplayName);
        }
        if (request.AvatarColor.HasValue && (avatarColor.Length != 7 || !InputValidation.IsValidColor(avatarColor)))
        {
            InputValidation.AddError(errors, "avatarColor", BackendMessages.InvalidAvatarColor);
        }

        InputValidation.ThrowIfErrors(errors);

        var user = await GetTrackedUserAsync(userId, cancellationToken);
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
        return (user.ToDto(), displayNameChanged);
    }

    public async Task<(UserDto User, int TokenVersion)> ChangePasswordAsync(
        Guid? userId, ChangePasswordRequest? request, CancellationToken cancellationToken)
    {
        var errors = new Dictionary<string, List<BackendMessage>>();
        var currentPassword = request?.CurrentPassword ?? string.Empty;
        var newPassword = request?.NewPassword ?? string.Empty;
        if (string.IsNullOrEmpty(currentPassword))
        {
            InputValidation.AddError(errors, "currentPassword", BackendMessages.CurrentPasswordRequired);
        }
        if (newPassword.Length is < 8 or > 128)
        {
            InputValidation.AddError(errors, "newPassword", BackendMessages.InvalidPasswordLength);
        }

        InputValidation.ThrowIfErrors(errors);

        var user = await GetTrackedUserAsync(userId, cancellationToken);
        var existingPasswordHash = user.PasswordHash;
        if (passwordHasher.VerifyHashedPassword(user, existingPasswordHash, currentPassword) == PasswordHashVerification.Failed)
        {
            throw InvalidCurrentPassword();
        }
        if (string.Equals(currentPassword, newPassword, StringComparison.Ordinal))
        {
            throw UseCaseException.ValidationField("newPassword", BackendMessages.NewPasswordMustDiffer);
        }

        var newHash = passwordHasher.HashPassword(user, newPassword);
        var passwordChanged = await users.ChangePasswordHashAsync(
            user.Id, existingPasswordHash, newHash, revokeSessions: true, cancellationToken);

        if (!passwordChanged)
        {
            if (!await users.UserExistsAsync(user.Id, cancellationToken))
            {
                throw UseCaseException.Unauthorized();
            }

            throw InvalidCurrentPassword();
        }

        return (user.ToDto(), user.TokenVersion + 1);
    }

    private static UseCaseException InvalidCurrentPassword()
        => UseCaseException.InvalidInput("INVALID_CURRENT_PASSWORD", BackendMessages.InvalidCurrentPassword,
            new Dictionary<string, BackendMessage[]> { ["currentPassword"] = [BackendMessages.InvalidCurrentPassword] });

    private async Task<User> GetTrackedUserAsync(Guid? userId, CancellationToken cancellationToken)
        => await users.FindUserForUpdateAsync(userId ?? throw UseCaseException.Unauthorized(), cancellationToken)
            ?? throw UseCaseException.Unauthorized();

    private async Task SaveTrackedUserOrThrowUnauthorizedAsync(Guid userId, CancellationToken cancellationToken)
    {
        try
        {
            await unitOfWork.SaveChangesAsync(cancellationToken);
        }
        catch (StoreConcurrencyException)
        {
            if (!await users.UserExistsAsync(userId, cancellationToken))
            {
                throw UseCaseException.Unauthorized();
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
