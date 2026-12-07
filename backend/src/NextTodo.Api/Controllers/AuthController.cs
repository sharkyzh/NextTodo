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

        var verification = passwordHasher.VerifyHashedPassword(user, user.PasswordHash, password);
        if (verification == PasswordVerificationResult.Failed)
        {
            throw ApiException.Unauthorized("INVALID_CREDENTIALS", BackendMessages.InvalidCredentials);
        }

        if (verification == PasswordVerificationResult.SuccessRehashNeeded)
        {
            user.PasswordHash = passwordHasher.HashPassword(user, password);
            await db.SaveChangesAsync(cancellationToken);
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
        if (!LocaleHelper.TryNormalizeStrictLocale(request?.Locale, out var locale))
        {
            throw ApiException.ValidationField("locale", BackendMessages.InvalidLocale);
        }

        var userId = WorkspaceAccessService.GetRequiredUserId(User);
        var user = await db.Users.FirstOrDefaultAsync(u => u.Id == userId, cancellationToken);
        if (user is null)
        {
            throw ApiException.Unauthorized();
        }

        user.Locale = locale;
        await db.SaveChangesAsync(cancellationToken);
        return Ok(user.ToDto());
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
