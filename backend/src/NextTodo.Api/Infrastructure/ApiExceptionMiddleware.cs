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

            await WriteErrorAsync(context, ex.StatusCode, ex.ToErrorResponse());
        }
        catch (BadHttpRequestException ex)
        {
            if (context.Response.HasStarted)
            {
                throw;
            }

            logger.LogWarning(ex, "Bad HTTP request");
            await WriteErrorAsync(
                context,
                StatusCodes.Status400BadRequest,
                new ApiErrorResponse(new ApiErrorBody("BAD_REQUEST", ex.Message)));
        }
        catch (JsonException ex)
        {
            if (context.Response.HasStarted)
            {
                throw;
            }

            logger.LogWarning(ex, "Invalid JSON payload");
            await WriteErrorAsync(
                context,
                StatusCodes.Status400BadRequest,
                new ApiErrorResponse(new ApiErrorBody("VALIDATION_ERROR", "Malformed or invalid JSON payload.")));
        }
        catch (Exception ex)
        {
            if (context.Response.HasStarted)
            {
                throw;
            }

            logger.LogError(ex, "Unhandled exception while processing {Method} {Path}", context.Request.Method, context.Request.Path);
            await WriteErrorAsync(
                context,
                StatusCodes.Status500InternalServerError,
                new ApiErrorResponse(new ApiErrorBody("INTERNAL_SERVER_ERROR", "An unexpected error occurred.")));
        }
    }

    private Task WriteErrorAsync(HttpContext context, int statusCode, ApiErrorResponse payload)
    {
        context.Response.StatusCode = statusCode;
        context.Response.ContentType = "application/json; charset=utf-8";
        return JsonSerializer.SerializeAsync(context.Response.Body, payload, jsonOptions.Value.JsonSerializerOptions);
    }
}
