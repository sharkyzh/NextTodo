using System.Net;
using System.Net.Mail;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using NextTodo.Domain;
using NextTodo.Infrastructure.Security;

namespace NextTodo.Infrastructure.Persistence;

public interface IAdminMail
{
    bool Configured { get; }
    Task<bool> SendAsync(string address, string subject, string message, CancellationToken ct);
    Task<SmtpConfiguration?> ReadConfigurationAsync(NextTodoDbContext db, CancellationToken ct);
}

public sealed class AdminMail(NextTodoDbContext db, IConfiguration config, ISmtpSecretProtector secrets,
    ILogger<AdminMail> logger) : IAdminMail
{
    public bool Configured => !string.IsNullOrWhiteSpace(config["Smtp:Host"])
        && MailAddress.TryCreate(config["Smtp:From"], out _);

    private static bool IsConfigured(string? host, string? from)
        => !string.IsNullOrWhiteSpace(host) && MailAddress.TryCreate(from, out _);

    public async Task<bool> SendAsync(string address, string subject, string message, CancellationToken ct)
    {
        var row = await ReadConfigurationAsync(db, ct);
        if (!IsConfigured(row?.Host, row?.From)) return false;
        try
        {
            using var mail = new MailMessage(new MailAddress(row!.From), new MailAddress(address))
            {
                Subject = subject, Body = message
            };
            using var client = new SmtpClient(row.Host, row.Port)
            {
                EnableSsl = true,
                Credentials = string.IsNullOrEmpty(row.User) ? null : new NetworkCredential(row.User, row.Password)
            };
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeout.CancelAfter(TimeSpan.FromSeconds(15));
            await client.SendMailAsync(mail, timeout.Token);
            return true;
        }
        catch (Exception ex) when (ex is SmtpException or FormatException or InvalidOperationException
            or ArgumentException or OperationCanceledException or IOException)
        {
            logger.LogWarning("NextTodo mail delivery failed ({ErrorType}).", ex.GetType().Name);
            return false;
        }
    }

    public async Task<SmtpConfiguration?> ReadConfigurationAsync(NextTodoDbContext db, CancellationToken ct)
    {
        var row = await db.SmtpConfigurations.AsNoTracking().SingleOrDefaultAsync(s => s.Id == 1, ct);
        if (row is not null)
        {
            row.Password = row.Password is null ? null : secrets.Unprotect(row.Password);
            return row;
        }
        return IsConfigured(config["Smtp:Host"], config["Smtp:From"])
            ? new SmtpConfiguration
            {
                Host = config["Smtp:Host"]!,
                Port = config.GetValue("Smtp:Port", 587),
                From = config["Smtp:From"]!,
                User = config["Smtp:User"],
                Password = config["Smtp:Password"]
            }
            : null;
    }
}
