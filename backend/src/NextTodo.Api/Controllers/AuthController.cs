using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ModelBinding;
using NextTodo.Api.Infrastructure;
using NextTodo.Application.Accounts;
using NextTodo.Application.Common;
using NextTodo.Application.Contracts;
using NextTodo.Application.Persistence;
using NextTodo.Infrastructure.Persistence;

namespace NextTodo.Api.Controllers;

[ApiController]
[Route("api/auth")]
public sealed class AuthController(
    AccountUseCases useCases,
    ISitePolicy policy,
    JwtTokenService jwtTokenService,
    AuthCookieService authCookieService) : ControllerBase
{
    [HttpGet("config")]
    [AllowAnonymous]
    public async Task<ActionResult<AuthConfigResponse>> Config(CancellationToken ct)
    {
        var settings = await policy.ReadAsync(ct);
        return Ok(settings.PublicConfig());
    }

    [HttpPost("reset")]
    [AllowAnonymous]
    public async Task<IActionResult> Reset([FromBody] ResetRequest request,
        [FromServices] AdministrationService administration, CancellationToken ct)
    {
        await administration.ResetAsync(request, ct);
        return NoContent();
    }

    [HttpPost("register")]
    [AllowAnonymous]
    public async Task<ActionResult<AuthResponse>> Register(
        [FromBody] RegisterRequest request,
        CancellationToken cancellationToken)
    {
        var result = await useCases.RegisterAsync(request, RequestLocale.Resolve(HttpContext), cancellationToken);
        if (result is null) return Accepted(new { pending = true });
        SetAuthCookie(result.User, tokenVersion: 0);
        return StatusCode(StatusCodes.Status201Created, result);
    }

    [HttpPost("login")]
    [AllowAnonymous]
    public async Task<ActionResult<AuthResponse>> Login(
        [FromBody] LoginRequest request,
        CancellationToken cancellationToken)
    {
        var (result, tokenVersion) = await useCases.LoginAsync(request, cancellationToken);
        SetAuthCookie(result.User, tokenVersion);
        return Ok(result);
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
        var result = await useCases.MeAsync(CurrentUser.RequireId(User), cancellationToken);
        if (result is null)
        {
            authCookieService.ClearAuthCookie(HttpContext);
            throw UseCaseException.Unauthorized();
        }

        return Ok(result);
    }

    [HttpPatch("me/preferences")]
    [Authorize]
    public async Task<ActionResult<UserDto>> UpdatePreferences(
        [FromBody(EmptyBodyBehavior = EmptyBodyBehavior.Allow)] UpdateUserPreferencesRequest? request,
        CancellationToken cancellationToken)
        => Ok(await useCases.UpdatePreferencesAsync(CurrentUser.FindId(User), request, cancellationToken));

    [HttpPatch("me/profile")]
    [Authorize]
    public async Task<ActionResult<UserDto>> UpdateProfile(
        [FromBody(EmptyBodyBehavior = EmptyBodyBehavior.Allow)] UpdateProfileRequest? request,
        CancellationToken cancellationToken)
    {
        var (user, displayNameChanged) = await useCases.UpdateProfileAsync(CurrentUser.FindId(User), request, cancellationToken);
        if (displayNameChanged)
        {
            SetAuthCookie(user, CurrentUser.TokenVersion(User));
        }

        return Ok(user);
    }

    [HttpPost("me/password")]
    [Authorize]
    public async Task<IActionResult> ChangePassword(
        [FromBody(EmptyBodyBehavior = EmptyBodyBehavior.Allow)] ChangePasswordRequest? request,
        CancellationToken cancellationToken)
    {
        var (user, tokenVersion) = await useCases.ChangePasswordAsync(CurrentUser.FindId(User), request, cancellationToken);
        SetAuthCookie(user, tokenVersion);
        return NoContent();
    }

    private void SetAuthCookie(UserDto user, int tokenVersion)
        => authCookieService.SetAuthCookie(HttpContext, jwtTokenService.CreateToken(user.Id, user.Email, user.DisplayName, tokenVersion));
}
