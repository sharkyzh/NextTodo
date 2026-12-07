using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Http;
using NextTodo.Api.Contracts;

namespace NextTodo.Api.Infrastructure;

public sealed class ApiException(
    int statusCode,
    string code,
    string message,
    Dictionary<string, string[]>? details = null) : Exception(message)
{
    public int StatusCode { get; } = statusCode;
    public string Code { get; } = code;
    public Dictionary<string, string[]>? Details { get; } = details;

    public ApiErrorResponse ToErrorResponse() => new(new ApiErrorBody(Code, Message, Details));

    public static ApiException BadRequest(string code, string message, Dictionary<string, string[]>? details = null)
        => new(StatusCodes.Status400BadRequest, code, message, details);

    public static ApiException Validation(string message, Dictionary<string, string[]> details)
        => new(StatusCodes.Status400BadRequest, "VALIDATION_ERROR", message, details);

    public static ApiException ValidationField(string field, string reason)
        => new(
            StatusCodes.Status400BadRequest,
            "VALIDATION_ERROR",
            reason,
            new Dictionary<string, string[]> { [field] = [reason] });

    public static ApiException Unauthorized(string code = "UNAUTHORIZED", string message = "Authentication required.")
        => new(StatusCodes.Status401Unauthorized, code, message);

    public static ApiException Forbidden(string code = "FORBIDDEN", string message = "You do not have permission to perform this action.")
        => new(StatusCodes.Status403Forbidden, code, message);

    public static ApiException NotFound(string code, string message)
        => new(StatusCodes.Status404NotFound, code, message);

    public static ApiException Conflict(string code, string message)
        => new(StatusCodes.Status409Conflict, code, message);
}

public static partial class ApiValidation
{
    [GeneratedRegex("^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$", RegexOptions.CultureInvariant)]
    private static partial Regex HexColorRegex();

    public static void ThrowIfErrors(Dictionary<string, List<string>> errors, string message = "One or more validation errors occurred.")
    {
        if (errors.Count == 0)
        {
            return;
        }

        var materialized = errors.ToDictionary(kvp => kvp.Key, kvp => kvp.Value.ToArray());
        throw ApiException.Validation(message, materialized);
    }

    public static void AddError(Dictionary<string, List<string>> errors, string field, string reason)
    {
        if (!errors.TryGetValue(field, out var list))
        {
            list = [];
            errors[field] = list;
        }

        list.Add(reason);
    }

    public static bool IsValidColor(string value)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return false;
        }

        return HexColorRegex().IsMatch(value.Trim());
    }
}
