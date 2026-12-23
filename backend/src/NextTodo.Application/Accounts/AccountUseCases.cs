using System.ComponentModel.DataAnnotations;
using System.Text.RegularExpressions;
using NextTodo.Application.Common;
using NextTodo.Application.Contracts;
using NextTodo.Application.Persistence;
using NextTodo.Application.Workspaces;
using NextTodo.Domain;

namespace NextTodo.Application.Accounts;

public sealed class AccountUseCases(
    IUserStore users,
    ISitePolicy policy,
    SiteDefaults defaults,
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
    private static readonly Regex UsernamePattern = new(@"\A[a-zA-Z0-9_\u4e00-\u9fff-]{2,32}\z");

    public async Task<AuthResponse?> RegisterAsync(RegisterRequest request, string requestLocale, CancellationToken cancellationToken)
    {
        var config = await policy.ReadAsync(cancellationToken);
        CheckMaintenance(config, false);
        if (config.PublicConfig().RegistrationMode == RegistrationMode.Disabled)
        {
            throw UseCaseException.Forbidden("REGISTRATION_DISABLED", BackendMessages.RegistrationDisabled);
        }

        var errors = new Dictionary<string, List<BackendMessage>>();
        if (request.Reason?.Length > 500)
            InputValidation.AddError(errors, "reason", BackendMessages.InvalidValue);
        var inviteOnly = config.RegistrationMode == RegistrationMode.InviteOnly;
        var inviteCode = request.InviteCode?.Trim().ToUpperInvariant() ?? string.Empty;
        if (inviteOnly && inviteCode.Length == 0)
        {
            InputValidation.AddError(errors, "inviteCode", BackendMessages.InviteCodeRequired);
        }

        var email = request.Email?.Trim().ToLowerInvariant() ?? string.Empty;
        var username = request.Username?.Trim() ?? string.Empty;
        var password = request.Password ?? string.Empty;
        var displayName = request.DisplayName?.Trim() ?? string.Empty;

        if (string.IsNullOrWhiteSpace(email) || email.Length > 254 || !EmailValidator.IsValid(email))
        {
            InputValidation.AddError(errors, "email", BackendMessages.InvalidEmail);
        }

        if (!UsernamePattern.IsMatch(username))
        {
            InputValidation.AddError(errors, "username", BackendMessages.InvalidUsername);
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

        try
        {
            await using var tx = await unitOfWork.BeginWriteAsync(cancellationToken);
            if (config != await policy.ReadAsync(cancellationToken))
                throw UseCaseException.Conflict("POLICY_CHANGED", new("注册设置已更改，请刷新。", "Registration settings changed. Refresh and try again."));

            var previous = await users.FindUserByEmailAsync(email, cancellationToken);
            if (previous is not null)
            {
                if (!config.AllowReapply || previous.Status != "rejected"
                    || passwordHasher.VerifyHashedPassword(previous, previous.PasswordHash, password) == PasswordHashVerification.Failed)
                    throw UseCaseException.Conflict("EMAIL_ALREADY_EXISTS", BackendMessages.EmailAlreadyExists);
                user = previous;
                user.DisplayName = displayName;
                user.Locale = locale;
                user.Rejection = "";
                user.ReviewedAt = null;
            }

            await SetUsernameAsync(user, username, cancellationToken);

            var team = inviteCode.Length > 0
                ? await workspaces.FindWorkspaceByInviteCodeAsync(inviteCode, cancellationToken)
                    ?? throw UseCaseException.NotFound("INVALID_INVITE_CODE", BackendMessages.InvalidInviteCode)
                : null;
            user.InvitedTeamId = team?.Id;
            user.PendingInviteHash = team is null ? null : HashCodeValue(team.InviteCode);
            user.Reason = request.Reason?.Trim() ?? "";
            if (previous is null) users.Add(user);

            if (config.NeedsReview(team is not null))
            {
                if (team is not null)
                    await policy.CheckInviteAsync(team, user.Id, config, true, false, cancellationToken);
                user.Status = "pending";
            }
            else
            {
                await ActivateAsync(user, config, cancellationToken);
                user.LastLoginAt = now;
            }
            await unitOfWork.SaveChangesAsync(cancellationToken);
            await tx.CommitAsync(cancellationToken);
        }
        catch (StoreConstraintException)
        {
            throw UseCaseException.Conflict("EMAIL_ALREADY_EXISTS", BackendMessages.EmailAlreadyExists);
        }

        return user.Status == "pending" ? null : await SessionAsync(user, config, cancellationToken);
    }

    public static string HashCodeValue(string value)
        => Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(value)));

    // Both direct registration and approval provision membership inside the caller's write transaction.
    public async Task ActivateAsync(User user, SiteSettings settings, CancellationToken ct)
    {
        var now = timeProvider.GetUtcNow().UtcDateTime;
        user.Status = "active";
        Workspace team;
        if (user.InvitedTeamId is Guid teamId)
        {
            team = await workspaces.FindWorkspaceForUpdateAsync(teamId, ct)
                ?? throw UseCaseException.NotFound("INVALID_INVITE_CODE", BackendMessages.InvalidInviteCode);
            if (HashCodeValue(team.InviteCode) != user.PendingInviteHash)
                throw UseCaseException.NotFound("INVALID_INVITE_CODE", BackendMessages.InvalidInviteCode);
            await policy.CheckInviteAsync(team, user.Id, settings, true, true, ct);
            user.PendingInviteHash = null;
        }
        else
        {
            if ((user.CreateLimit ?? settings.CreateLimit) == 0) return;
            team = new Workspace
            {
                Id = Guid.NewGuid(),
                Name = BackendMessages.Truncate(BackendMessages.StarterWorkspaceName(user.DisplayName).In(user.Locale), 100),
                InviteCode = await inviteCodeGenerator.GenerateUniqueAsync(ct),
                CreatedByUserId = user.Id,
                CreatedAt = now
            };
            settings.ApplyInvite(team, now);
            workspaces.Add(team);
        }
        workspaces.Add(new WorkspaceMember
        {
            WorkspaceId = team.Id, UserId = user.Id, JoinedAt = now,
            Role = user.InvitedTeamId is null ? WorkspaceRole.Admin : WorkspaceRole.Member
        });
    }

    private static void CheckMaintenance(SiteSettings settings, bool root)
    {
        if (settings.Maintenance && !root)
            throw UseCaseException.Forbidden("MAINTENANCE", new("系统维护中，请稍后再试。", "Maintenance in progress. Try again later."));
    }

    private async Task<AuthResponse> SessionAsync(User user, SiteSettings settings, CancellationToken ct)
        => new(user.ToDto(), await workspaces.ListUserWorkspacesAsync(user.Id, ct), defaults.Role(user),
            await policy.CountCreatedAsync(user.Id, ct), user.CreateLimit ?? settings.CreateLimit,
            settings.Banner, settings.Popup);

    public async Task<(AuthResponse Response, int TokenVersion)> LoginAsync(LoginRequest request, CancellationToken cancellationToken)
    {
        var identifier = request.Email?.Trim() ?? string.Empty;
        var password = request.Password ?? string.Empty;
        var isEmail = identifier.Contains('@');

        if (string.IsNullOrEmpty(password) || (!isEmail && !UsernamePattern.IsMatch(identifier)))
        {
            throw UseCaseException.Unauthorized("INVALID_CREDENTIALS", BackendMessages.InvalidCredentials);
        }

        var user = isEmail
            ? await users.FindUserByEmailAsync(identifier.ToLowerInvariant(), cancellationToken)
            : await users.FindUserByUsernameAsync(identifier, cancellationToken);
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

        var settings = await policy.ReadAsync(cancellationToken);
        CheckMaintenance(settings, defaults.Roots.Contains(user.Id));
        switch (user.Status)
        {
            case "pending":
                throw UseCaseException.Forbidden("ACCOUNT_PENDING", new("注册申请待审核。", "Registration is awaiting review."));
            case "rejected":
                throw UseCaseException.Forbidden("ACCOUNT_REJECTED", new($"申请已拒绝。{user.Rejection}", $"Application declined. {user.Rejection}"));
            case "active":
                break;
            default:
                throw UseCaseException.Forbidden("ACCOUNT_DISABLED", new("账号已禁用。", "Account disabled."));
        }

        if (verification == PasswordHashVerification.RehashNeeded)
        {
            var rehashed = passwordHasher.HashPassword(user, password);
            await users.ChangePasswordHashAsync(user.Id, existingPasswordHash, rehashed, revokeSessions: false, cancellationToken);
        }

        user.LastLoginAt = timeProvider.GetUtcNow().UtcDateTime;
        await unitOfWork.SaveChangesAsync(cancellationToken);
        return (await SessionAsync(user, settings, cancellationToken), user.TokenVersion);
    }

    public async Task<AuthResponse?> MeAsync(Guid userId, CancellationToken cancellationToken)
    {
        var user = await users.FindUserAsync(userId, cancellationToken);

        if (user is null)
        {
            return null;
        }

        return await SessionAsync(user, await policy.ReadAsync(cancellationToken), cancellationToken);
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

    private async Task SetUsernameAsync(User user, string username, CancellationToken cancellationToken)
    {
        if (user.Email == "admin")
            throw UseCaseException.ValidationField("username", BackendMessages.BuiltInUsernameFixed);

        var owner = await users.FindUserByUsernameAsync(username, cancellationToken);
        if (username.Equals("admin", StringComparison.OrdinalIgnoreCase) || (owner is not null && owner.Id != user.Id))
            throw UseCaseException.Conflict("USERNAME_ALREADY_EXISTS", BackendMessages.UsernameAlreadyExists);
        user.Username = username;
    }

    public async Task<(UserDto User, bool DisplayNameChanged)> UpdateProfileAsync(
        Guid? userId, UpdateProfileRequest? request, CancellationToken cancellationToken)
    {
        if (request is null || !(request.Username.HasValue || request.DisplayName.HasValue || request.AvatarColor.HasValue))
        {
            throw UseCaseException.ValidationField("profile", BackendMessages.AtLeastOneProfileFieldRequired);
        }

        var errors = new Dictionary<string, List<BackendMessage>>();
        var username = request.Username.Value?.Trim() ?? string.Empty;
        var displayName = request.DisplayName.Value?.Trim() ?? string.Empty;
        var avatarColor = request.AvatarColor.Value?.Trim() ?? string.Empty;
        if (request.Username.HasValue && !UsernamePattern.IsMatch(username))
        {
            InputValidation.AddError(errors, "username", BackendMessages.InvalidUsername);
        }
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
        var usernameChanged = request.Username.HasValue && user.Username != username;
        if (usernameChanged)
        {
            await SetUsernameAsync(user, username, cancellationToken);
        }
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

        try
        {
            await SaveTrackedUserOrThrowUnauthorizedAsync(user.Id, cancellationToken);
        }
        catch (StoreConstraintException) when (usernameChanged)
        {
            throw UseCaseException.Conflict("USERNAME_ALREADY_EXISTS", BackendMessages.UsernameAlreadyExists);
        }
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
