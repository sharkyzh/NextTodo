using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Options;
using NextTodo.Api.Contracts;

namespace NextTodo.Api.Infrastructure;

public sealed class ApiExceptionMiddleware(
    RequestDelegate next,
    ILogger<ApiExceptionMiddleware> logger,
    IOptions<Microsoft.AspNetCore.Mvc.JsonOptions> jsonOptions)
{
    public async Task InvokeAsync(HttpContext context)
    {
        try
        {
            await next(context);
        }
        catch (ApiException ex)
        {
            if (context.Response.HasStarted)
            {
                throw;
            }

            var locale = LocaleHelper.ResolveRequestLocale(context);
            await WriteErrorAsync(context, ex.StatusCode, ex.ToErrorResponse(locale));
        }
        catch (BadHttpRequestException ex)
        {
            if (context.Response.HasStarted)
            {
                throw;
            }

            logger.LogWarning(ex, "Bad HTTP request");
            await WriteErrorAsync(context, StatusCodes.Status400BadRequest, "BAD_REQUEST", BackendMessages.BadRequest);
        }
        catch (JsonException ex)
        {
            if (context.Response.HasStarted)
            {
                throw;
            }

            logger.LogWarning(ex, "Invalid JSON payload");
            await WriteErrorAsync(context, StatusCodes.Status400BadRequest, "VALIDATION_ERROR", BackendMessages.InvalidJson);
        }
        catch (Exception ex)
        {
            if (context.Response.HasStarted)
            {
                throw;
            }

            logger.LogError(ex, "Unhandled exception while processing {Method} {Path}", context.Request.Method, context.Request.Path);
            await WriteErrorAsync(context, StatusCodes.Status500InternalServerError, "INTERNAL_SERVER_ERROR", BackendMessages.UnexpectedError);
        }
    }

    private Task WriteErrorAsync(HttpContext context, int statusCode, string code, BackendMessage message)
        => WriteErrorAsync(context, statusCode, new ApiErrorResponse(
            new ApiErrorBody(code, message.In(LocaleHelper.ResolveRequestLocale(context)))));

    private Task WriteErrorAsync(HttpContext context, int statusCode, ApiErrorResponse payload)
    {
        context.Response.StatusCode = statusCode;
        context.Response.ContentType = "application/json; charset=utf-8";
        return JsonSerializer.SerializeAsync(context.Response.Body, payload, jsonOptions.Value.JsonSerializerOptions);
    }
}
