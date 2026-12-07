using System.Text;

namespace NextTodo.Api.Infrastructure;

public sealed class JwtOptions
{
    public const string SectionName = "Jwt";
    // T1: Known dev default signing key (forbidden outside Development)
    public const string DevDefaultSigningKey = "nexttodo-dev-only-jwt-signing-key-replace-in-production-32bytes+";

    public string Issuer { get; set; } = "NextTodo";
    public string Audience { get; set; } = "NextTodo";
    public string SigningKey { get; set; } = string.Empty;
    public int ExpirationDays { get; set; } = 7;

    public void ValidateOrThrow(bool isDevelopment)
    {
        if (string.IsNullOrWhiteSpace(SigningKey))
        {
            throw new InvalidOperationException(
                "Jwt:SigningKey is required. Provide a secret key of at least 32 UTF-8 bytes via configuration or the Jwt__SigningKey environment variable.");
        }

        if (Encoding.UTF8.GetByteCount(SigningKey) < 32)
        {
            throw new InvalidOperationException(
                "Jwt:SigningKey must be at least 32 UTF-8 bytes long for HMAC-SHA256.");
        }

        if (!isDevelopment && string.Equals(SigningKey, DevDefaultSigningKey, StringComparison.Ordinal))
        {
            throw new InvalidOperationException(
                "The development default Jwt:SigningKey cannot be used outside the Development environment. Configure a unique Jwt__SigningKey.");
        }

        if (ExpirationDays <= 0)
        {
            throw new InvalidOperationException("Jwt:ExpirationDays must be greater than zero.");
        }
    }
}
