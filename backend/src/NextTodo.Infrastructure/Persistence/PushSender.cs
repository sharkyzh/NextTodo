using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Configuration;
using NextTodo.Application.Common;

namespace NextTodo.Infrastructure.Persistence;

public sealed record PushCredentials(string Address, string? ChatId = null, string? Secret = null)
{
    public override string ToString() => "[redacted]";

    internal void ValidateGroup(string platform)
    {
        var pattern = platform switch
        {
            "telegram" => @"[0-9]{5,20}:[a-zA-Z0-9_-]{20,128}",
            "feishu" => @"https://open\.feishu\.cn/open-apis/bot/v2/hook/[a-zA-Z0-9_-]{8,128}",
            "wecom" => @"https://qyapi\.weixin\.qq\.com/cgi-bin/webhook/send\?key=[a-zA-Z0-9_-]{8,128}",
            "dingtalk" => @"https://oapi\.dingtalk\.com/robot/send\?access_token=[a-zA-Z0-9_-]{8,128}",
            _ => throw Invalid()
        };
        if (Address is not { Length: > 0 and <= 256 } || !Regex.IsMatch(Address, @"\A" + pattern + @"\z")
            || (platform == "telegram"
                ? !Regex.IsMatch(ChatId ?? "", @"\A-[1-9][0-9]{0,18}\z")
                : ChatId != null)
            || Secret != null && (platform is "telegram" or "wecom" || string.IsNullOrWhiteSpace(Secret)
                || Secret.Length > 256 || Secret.Any(char.IsControl)))
            throw Invalid();
    }

    private static UseCaseException Invalid() => UseCaseException.InvalidInput("PUSH_CREDENTIALS",
        new("请检查平台地址、密钥和聊天 ID。", "Check the provider URL, credentials and chat ID."));
}

internal sealed record PushResult(string? Failure = null, TimeSpan? RetryAfter = null);

public sealed class PushSender(IHttpClientFactory clients, IDataProtectionProvider protection, TimeProvider clock,
    PushBindings bindings, IConfiguration configuration)
{
    private IDataProtector Protector(Guid id) => protection.CreateProtector("NextTodo.Push." + id);
    internal string Protect(Guid id, PushCredentials credentials)
        => Protector(id).Protect(JsonSerializer.Serialize(credentials));

    internal void ValidateTeam(PushChannel channel, PushCredentials credentials)
    {
        if (channel.Platform == "webhook") WebhookTarget.Validate(configuration, channel.WorkspaceId, credentials);
        else credentials.ValidateGroup(channel.Platform);
    }

    internal async Task<PushResult> SendWebhookAsync(PushChannel channel, PushDelivery delivery, CancellationToken ct)
    {
        if (channel.UserId != null || delivery.WebhookPayload is not string payload) return new("credentials");
        try
        {
            var credentials = JsonSerializer.Deserialize<PushCredentials>(Protector(channel.Id).Unprotect(channel.Credentials));
            if (credentials?.Secret is not string secret) return new("credentials");
            using var request = WebhookTarget.CreateRequest(configuration, channel.WorkspaceId, credentials.Address);
            if (request == null) return new("blocked");
            var now = clock.GetUtcNow();
            var timestamp = now.ToUnixTimeSeconds().ToString(System.Globalization.CultureInfo.InvariantCulture);
            var signature = HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), Encoding.UTF8.GetBytes(timestamp + "." + payload));
            request.Content = new StringContent(payload, Encoding.UTF8, "application/json");
            request.Headers.Add("X-NextTodo-Event", WebhookPayload.EventName(delivery.Kind));
            request.Headers.Add("X-NextTodo-Event-Id", delivery.EventId.ToString("D"));
            request.Headers.Add("X-NextTodo-Timestamp", timestamp);
            request.Headers.Add("X-NextTodo-Signature", "sha256=" + Convert.ToHexStringLower(signature));

            using var client = clients.CreateClient("webhook");
            using var response = await client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
            var status = (int)response.StatusCode;
            if (status == 429)
            {
                var retry = response.Headers.RetryAfter;
                return new("limited", retry?.Delta ?? (retry?.Date - now));
            }
            if (status >= 500 || status == 408) return new("network");
            return response.IsSuccessStatusCode ? new() : new("rejected");
        }
        catch (Exception ex) when (ex is CryptographicException or JsonException) { return new("credentials"); }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested) { return new("network"); }
        catch (HttpRequestException ex) when (ex.GetBaseException() is WebhookTarget.BlockedAddressException) { return new("blocked"); }
        catch (HttpRequestException) { return new("network"); }
    }

    private static string Sign(string key, string content) =>
        Convert.ToBase64String(HMACSHA256.HashData(Encoding.UTF8.GetBytes(key), Encoding.UTF8.GetBytes(content)));

    internal async Task<PushResult> SendAsync(PushChannel channel, string message, CancellationToken ct,
        string[][]? keyboard = null, IReadOnlyList<TelegramEntity>? entities = null)
    {
        try
        {
            if (PushBindings.IsDirect(channel)) return await bindings.SendAsync(channel, message, ct, keyboard, entities);
            var credentials = JsonSerializer.Deserialize<PushCredentials>(Protector(channel.Id).Unprotect(channel.Credentials))!;
            var now = clock.GetUtcNow();
            var url = credentials.Address;
            object body;
            switch (channel.Platform)
            {
                case "telegram":
                    if (string.IsNullOrEmpty(credentials.ChatId)) return new("credentials");
                    url = $"https://api.telegram.org/bot{url}/sendMessage";
                    body = new TelegramMessage(credentials.ChatId, message, entities);
                    break;
                case "feishu":
                    // Plain-text messages still interpret <at> tags in user-authored titles.
                    message = message.Replace("<at", "＜at", StringComparison.OrdinalIgnoreCase);
                    var timestamp = now.ToUnixTimeSeconds().ToString(System.Globalization.CultureInfo.InvariantCulture);
                    body = credentials.Secret is { } key
                        ? new { timestamp, sign = Sign($"{timestamp}\n{key}", ""), msg_type = "text", content = new { text = message } }
                        : new { msg_type = "text", content = new { text = message } };
                    break;
                case "dingtalk":
                case "wecom":
                    if (channel.Platform == "dingtalk" && credentials.Secret is { } secret)
                    {
                        var ms = now.ToUnixTimeMilliseconds();
                        var sig = Sign(secret, $"{ms}\n{secret}");
                        url += $"&timestamp={ms}&sign={Uri.EscapeDataString(sig)}";
                    }
                    body = new { msgtype = "text", text = new { content = message } };
                    break;
                default:
                    return new("credentials");
            }

            using var client = clients.CreateClient("push");
            using var response = await client.PostAsJsonAsync(url, body, ct);
            var status = (int)response.StatusCode;
            if (status >= 500 || status == 408) return new("network");
            if (status == 429)
            {
                var retry = response.Headers.RetryAfter;
                var delay = retry?.Delta ?? (retry?.Date - now);
                if (channel.Platform == "telegram" && delay == null)
                {
                    try
                    {
                        using var error = JsonDocument.Parse(await response.Content.ReadAsStringAsync(ct));
                        if (error.RootElement.TryGetProperty("parameters", out var p) &&
                            p.TryGetProperty("retry_after", out var value) && value.TryGetInt32(out var seconds))
                            delay = TimeSpan.FromSeconds(seconds);
                    }
                    catch (Exception ex) when (ex is JsonException or InvalidOperationException) { }
                }
                return new("limited", delay);
            }
            if (!response.IsSuccessStatusCode) return new("rejected");
            using var document = JsonDocument.Parse(await response.Content.ReadAsStringAsync(ct));
            var root = document.RootElement;
            if (channel.Platform == "telegram")
                return root.TryGetProperty("ok", out var ok) && ok.ValueKind == JsonValueKind.True ? new() : new("rejected");
            var field = channel.Platform == "feishu" ? "code" : "errcode";
            if (!root.TryGetProperty(field, out var code) || !code.TryGetInt32(out var number)) return new("rejected");
            return number switch
            {
                0 => new(),
                45009 or 45033 or 9499 or 130101 => new("limited"),
                _ => new("rejected")
            };
        }
        // Neither request URLs nor provider responses are safe to log.
        catch (CryptographicException) { return new("credentials"); }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested) { return new("network"); }
        catch (HttpRequestException) { return new("network"); }
        catch (Exception ex) when (ex is JsonException or InvalidOperationException) { return new("rejected"); }
    }
}
