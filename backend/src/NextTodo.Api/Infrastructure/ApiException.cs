using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Http;
using NextTodo.Api.Contracts;

namespace NextTodo.Api.Infrastructure;

public sealed class ApiException(
    int statusCode,
    string code,
    BackendMessage message,
    Dictionary<string, BackendMessage[]>? details = null) : Exception(message.English)
{
    public int StatusCode { get; } = statusCode;
    public string Code { get; } = code;
    public Dictionary<string, BackendMessage[]>? Details { get; } = details;

    public ApiErrorResponse ToErrorResponse(string locale) => new(new ApiErrorBody(
        Code,
        message.In(locale),
        Details?.ToDictionary(entry => entry.Key, entry => entry.Value.Select(reason => reason.In(locale)).ToArray())));

    public static ApiException BadRequest(string code, BackendMessage message, Dictionary<string, BackendMessage[]>? details = null)
        => new(StatusCodes.Status400BadRequest, code, message, details);

    public static ApiException Validation(BackendMessage message, Dictionary<string, BackendMessage[]> details)
        => new(StatusCodes.Status400BadRequest, "VALIDATION_ERROR", message, details);

    public static ApiException ValidationField(string field, BackendMessage reason)
        => new(
            StatusCodes.Status400BadRequest,
            "VALIDATION_ERROR",
            reason,
            new Dictionary<string, BackendMessage[]> { [field] = [reason] });

    public static ApiException Unauthorized(string code = "UNAUTHORIZED", BackendMessage? message = null)
        => new(StatusCodes.Status401Unauthorized, code, message ?? BackendMessages.AuthenticationRequired);

    public static ApiException Forbidden(string code, BackendMessage message)
        => new(StatusCodes.Status403Forbidden, code, message);

    public static ApiException NotFound(string code, BackendMessage message)
        => new(StatusCodes.Status404NotFound, code, message);

    public static ApiException Conflict(string code, BackendMessage message)
        => new(StatusCodes.Status409Conflict, code, message);
}

public static partial class ApiValidation
{
    [GeneratedRegex("^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$", RegexOptions.CultureInvariant)]
    private static partial Regex HexColorRegex();

    public static void ThrowIfErrors(Dictionary<string, List<BackendMessage>> errors)
    {
        if (errors.Count == 0)
        {
            return;
        }

        var materialized = errors.ToDictionary(kvp => kvp.Key, kvp => kvp.Value.ToArray());
        throw ApiException.Validation(BackendMessages.ValidationFailed, materialized);
    }

    public static void AddError(Dictionary<string, List<BackendMessage>> errors, string field, BackendMessage reason)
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
