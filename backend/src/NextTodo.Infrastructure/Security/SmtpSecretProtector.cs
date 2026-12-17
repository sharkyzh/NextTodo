using Microsoft.AspNetCore.DataProtection;

namespace NextTodo.Infrastructure.Security;

public interface ISmtpSecretProtector
{
    string Protect(string value);
    string Unprotect(string value);
}

public sealed class DataProtectionSmtpSecretProtector(IDataProtectionProvider provider) : ISmtpSecretProtector
{
    private readonly IDataProtector _protector = provider.CreateProtector("NextTodo.Smtp.Password");

    public string Protect(string value) => _protector.Protect(value);
    public string Unprotect(string value) => _protector.Unprotect(value);
}
