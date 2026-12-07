using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Options;
using NextTodo.Api.Contracts;

namespace NextTodo.Api.Infrastructure;

public sealed class CsrfHeaderMiddleware(
    RequestDelegate next,
    IOptions<Microsoft.AspNetCore.Mvc.JsonOptions> jsonOptions)
{
    public const string HeaderName = "X-Requested-With";
    public const string ExpectedValue = "NextTodo";

    private static readonly HashSet<string> MutatingMethods = new(StringComparer.OrdinalIgnoreCase)
    {
        HttpMethods.Post,
        HttpMethods.Put,
        HttpMethods.Patch,
        HttpMethods.Delete
    };

    public async Task InvokeAsync(HttpContext context)
    {
        if (context.Request.Path.StartsWithSegments("/api", StringComparison.OrdinalIgnoreCase)
            && MutatingMethods.Contains(context.Request.Method))
        {
            var headerValue = context.Request.Headers[HeaderName].ToString();
            if (!string.Equals(headerValue, ExpectedValue, StringComparison.Ordinal))
            {
                context.Response.StatusCode = StatusCodes.Status403Forbidden;
                context.Response.ContentType = "application/json; charset=utf-8";
                var locale = LocaleHelper.ResolveRequestLocale(context);
                var payload = new ApiErrorResponse(new ApiErrorBody(
                    "CSRF_HEADER_MISSING",
                    BackendMessages.MissingCsrfHeader(HeaderName, ExpectedValue).In(locale)));
                await JsonSerializer.SerializeAsync(
                    context.Response.Body,
                    payload,
                    jsonOptions.Value.JsonSerializerOptions);
                return;
            }
        }

        await next(context);
    }
}
