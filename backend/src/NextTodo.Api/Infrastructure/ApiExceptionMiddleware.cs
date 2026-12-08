using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Options;
using NextTodo.Api.Contracts;
using NextTodo.Application.Common;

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
        catch (UseCaseException ex)
        {
            if (context.Response.HasStarted)
            {
                throw;
            }

            var locale = RequestLocale.Resolve(context);
            var statusCode = ex.Error switch
            {
                UseCaseError.InvalidInput => StatusCodes.Status400BadRequest,
                UseCaseError.Unauthorized => StatusCodes.Status401Unauthorized,
                UseCaseError.Forbidden => StatusCodes.Status403Forbidden,
                UseCaseError.NotFound => StatusCodes.Status404NotFound,
                UseCaseError.Conflict => StatusCodes.Status409Conflict,
                _ => StatusCodes.Status500InternalServerError
            };
            var payload = new ApiErrorResponse(new ApiErrorBody(
                ex.Code,
                ex.LocalizedMessage.In(locale),
                ex.Details?.ToDictionary(
                    entry => entry.Key,
                    entry => entry.Value.Select(reason => reason.In(locale)).ToArray())));
            await WriteErrorAsync(context, statusCode, payload);
        }
        catch (BadHttpRequestException ex)
        {
            if (context.Response.HasStarted)
            {
                throw;
            }

            logger.LogWarning(ex, "Bad HTTP request");
            await WriteErrorAsync(context, StatusCodes.Status400BadRequest, "BAD_REQUEST", HttpMessages.BadRequest);
        }
        catch (JsonException ex)
        {
            if (context.Response.HasStarted)
            {
                throw;
            }

            logger.LogWarning(ex, "Invalid JSON payload");
            await WriteErrorAsync(context, StatusCodes.Status400BadRequest, "VALIDATION_ERROR", HttpMessages.InvalidJson);
        }
        catch (Exception ex)
        {
            if (context.Response.HasStarted)
            {
                throw;
            }

            logger.LogError(ex, "Unhandled exception while processing {Method} {Path}", context.Request.Method, context.Request.Path);
            await WriteErrorAsync(context, StatusCodes.Status500InternalServerError, "INTERNAL_SERVER_ERROR", HttpMessages.UnexpectedError);
        }
    }

    private Task WriteErrorAsync(HttpContext context, int statusCode, string code, BackendMessage message)
        => WriteErrorAsync(context, statusCode, new ApiErrorResponse(
            new ApiErrorBody(code, message.In(RequestLocale.Resolve(context)))));

    private Task WriteErrorAsync(HttpContext context, int statusCode, ApiErrorResponse payload)
    {
        context.Response.StatusCode = statusCode;
        context.Response.ContentType = "application/json; charset=utf-8";
        return JsonSerializer.SerializeAsync(context.Response.Body, payload, jsonOptions.Value.JsonSerializerOptions);
    }
}
