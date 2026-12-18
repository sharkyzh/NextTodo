using System.Text.Json.Serialization;

namespace NextTodo.Api.Contracts;

public sealed record ApiErrorBody(
    string Code,
    string Message,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    Dictionary<string, string[]>? Details = null);

public sealed record ApiErrorResponse(ApiErrorBody Error);

public sealed record HealthResponse(string Status, DateTime Timestamp, string Version);
