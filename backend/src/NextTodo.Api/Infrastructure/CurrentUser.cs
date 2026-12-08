using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using NextTodo.Application.Common;

namespace NextTodo.Api.Infrastructure;

internal static class CurrentUser
{
    public static Guid? FindId(ClaimsPrincipal principal)
    {
        var raw = principal.FindFirstValue(JwtRegisteredClaimNames.Sub)
            ?? principal.FindFirstValue(ClaimTypes.NameIdentifier);
        return Guid.TryParse(raw, out var userId) ? userId : null;
    }

    public static Guid RequireId(ClaimsPrincipal principal)
        => FindId(principal) ?? throw UseCaseException.Unauthorized();
}
