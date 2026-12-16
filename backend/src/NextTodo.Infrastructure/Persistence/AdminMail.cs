using System.Net;
using System.Net.Mail;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;

namespace NextTodo.Infrastructure.Persistence;

public interface IAdminMail
{
    bool Configured { get; }
    Task<bool> SendAsync(string address, string subject, string message, CancellationToken ct);
}

public sealed class AdminMail(IConfiguration config, ILogger<AdminMail> logger) : IAdminMail
{
    public bool Configured => !string.IsNullOrWhiteSpace(config["Smtp:Host"])
        && MailAddress.TryCreate(config["Smtp:From"], out _);

    public async Task<bool> SendAsync(string address, string subject, string message, CancellationToken ct)
    {
        if (!Configured) return false;
        try
        {
            using var mail = new MailMessage(new MailAddress(config["Smtp:From"]!), new MailAddress(address))
            {
                Subject = subject, Body = message
            };
            using var client = new SmtpClient(config["Smtp:Host"], config.GetValue("Smtp:Port", 587))
            {
                EnableSsl = true,
                Credentials = string.IsNullOrEmpty(config["Smtp:User"]) ? null
                    : new NetworkCredential(config["Smtp:User"], config["Smtp:Password"])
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
}
