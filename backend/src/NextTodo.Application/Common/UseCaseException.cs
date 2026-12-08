using System.Text.RegularExpressions;

namespace NextTodo.Application.Common;

public enum UseCaseError
{
    InvalidInput,
    Unauthorized,
    Forbidden,
    NotFound,
    Conflict
}

public sealed class UseCaseException(
    UseCaseError error,
    string code,
    BackendMessage message,
    Dictionary<string, BackendMessage[]>? details = null) : Exception(message.English)
{
    public UseCaseError Error { get; } = error;
    public string Code { get; } = code;
    public BackendMessage LocalizedMessage { get; } = message;
    public Dictionary<string, BackendMessage[]>? Details { get; } = details;

    public static UseCaseException InvalidInput(string code, BackendMessage message, Dictionary<string, BackendMessage[]>? details = null)
        => new(UseCaseError.InvalidInput, code, message, details);

    public static UseCaseException Validation(BackendMessage message, Dictionary<string, BackendMessage[]> details)
        => new(UseCaseError.InvalidInput, "VALIDATION_ERROR", message, details);

    public static UseCaseException ValidationField(string field, BackendMessage reason)
        => new(
            UseCaseError.InvalidInput,
            "VALIDATION_ERROR",
            reason,
            new Dictionary<string, BackendMessage[]> { [field] = [reason] });

    public static UseCaseException Unauthorized(string code = "UNAUTHORIZED", BackendMessage? message = null)
        => new(UseCaseError.Unauthorized, code, message ?? BackendMessages.AuthenticationRequired);

    public static UseCaseException Forbidden(string code, BackendMessage message)
        => new(UseCaseError.Forbidden, code, message);

    public static UseCaseException NotFound(string code, BackendMessage message)
        => new(UseCaseError.NotFound, code, message);

    public static UseCaseException Conflict(string code, BackendMessage message)
        => new(UseCaseError.Conflict, code, message);
}

public static partial class InputValidation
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
        throw UseCaseException.Validation(BackendMessages.ValidationFailed, materialized);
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
