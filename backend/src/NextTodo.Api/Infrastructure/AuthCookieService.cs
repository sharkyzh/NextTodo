using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Options;

namespace NextTodo.Api.Infrastructure;

public sealed class AuthCookieService(
    IHostEnvironment environment,
    IOptions<JwtOptions> jwtOptions,
    TimeProvider timeProvider)
{
    public const string CookieName = "nexttodo_auth";

    public void SetAuthCookie(HttpContext context, string jwtToken)
    {
        var lifetime = TimeSpan.FromDays(jwtOptions.Value.ExpirationDays);
        context.Response.Cookies.Append(CookieName, jwtToken, new CookieOptions
        {
            HttpOnly = true,
            SameSite = SameSiteMode.Lax,
            Path = "/",
            Secure = !environment.IsDevelopment() || context.Request.IsHttps,
            IsEssential = true,
            Expires = timeProvider.GetUtcNow().Add(lifetime),
            MaxAge = lifetime
        });
    }

    public void ClearAuthCookie(HttpContext context)
    {
        context.Response.Cookies.Delete(CookieName, new CookieOptions
        {
            HttpOnly = true,
            SameSite = SameSiteMode.Lax,
            Path = "/",
            Secure = !environment.IsDevelopment() || context.Request.IsHttps,
            IsEssential = true
        });
    }
}
