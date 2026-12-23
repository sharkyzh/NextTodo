using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace NextTodo.Infrastructure.Persistence;

internal sealed record TelegramEntity(string Type, int Offset, int Length);

internal sealed class TelegramMessage(string chatId, string text, IReadOnlyList<TelegramEntity>? entities, object? markup = null)
{
    [JsonPropertyName("chat_id")]
    public string ChatId => chatId;
    public string Text => text;
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public IReadOnlyList<TelegramEntity>? Entities => entities;
    [JsonPropertyName("reply_markup"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public object? ReplyMarkup => markup;
    [JsonPropertyName("link_preview_options")]
    public object LinkPreviewOptions => new { is_disabled = true };
}

internal sealed record TelegramButton(string Text,
    [property: JsonPropertyName("callback_data"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Data,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Url = null);

internal sealed record TelegramInput(string Chat, string Text, bool English, string? CallbackId, long? SentAt)
{
    public override string ToString() => "[redacted]";
}

internal sealed record PushAppKeys(string AppId, string Secret, string? AgentId)
{
    public override string ToString() => "[redacted]";
}

// Only fixed provider endpoints are allowed. The named client suppresses URL logging and redirects.
public sealed class DirectPushClient(IHttpClientFactory clients)
{
    private sealed class ProviderError(string reason) : Exception
    {
        public string Reason => reason;
    }

    private static async Task<JsonElement> Request(HttpClient client, string url, object? body, CancellationToken ct)
    {
        using var response = body == null ? await client.GetAsync(url, ct) : await client.PostAsJsonAsync(url, body, ct);
        if ((int)response.StatusCode == 429) throw new ProviderError("limited");
        if ((int)response.StatusCode >= 500 || (int)response.StatusCode == 408) throw new ProviderError("network");
        if (!response.IsSuccessStatusCode) throw new ProviderError("rejected");
        var json = await response.Content.ReadFromJsonAsync<JsonElement>(ct);
        if (json.ValueKind != JsonValueKind.Object) throw new ProviderError("rejected");
        return json;
    }

    private static void Check(JsonElement json, string key)
    {
        var code = json.GetProperty(key).GetInt32();
        if (code != 0) throw new ProviderError(code is 45009 or 45033 or 9499 or 130101 ? "limited" : "rejected");
    }

    private static string Token(JsonElement json, string key) =>
        json.GetProperty(key).GetString() is { Length: > 0 } token ? token : throw new ProviderError("credentials");

    private static async Task<PushResult> Attempt(Func<Task> action, CancellationToken ct)
    {
        try { await action(); return new(); }
        catch (ProviderError e) { return new(e.Reason); }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested) { return new("network"); }
        catch (HttpRequestException) { return new("network"); }
        catch (Exception e) when (e is KeyNotFoundException or InvalidOperationException or JsonException
            or FormatException or NotSupportedException or ArgumentException) { return new("rejected"); }
    }

    private const string WeComApi = "https://qyapi.weixin.qq.com/cgi-bin/";

    private static async Task<string> AccessTokenAsync(HttpClient client, string platform, PushAppKeys keys, CancellationToken ct)
    {
        switch (platform)
        {
            case "feishu":
                var tenant = await Request(client, "https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal",
                    new { app_id = keys.AppId, app_secret = keys.Secret }, ct);
                Check(tenant, "code");
                return Token(tenant, "tenant_access_token");
            case "wecom":
                var auth = await Request(client, WeComApi + $"gettoken?corpid={keys.AppId}&corpsecret={Uri.EscapeDataString(keys.Secret)}", null, ct);
                Check(auth, "errcode");
                return Token(auth, "access_token");
            case "dingtalk":
                var ding = await Request(client, "https://api.dingtalk.com/v1.0/oauth2/accessToken",
                    new { appKey = keys.AppId, appSecret = keys.Secret }, ct);
                return Token(ding, "accessToken");
            default: throw new ProviderError("credentials");
        }
    }

    internal async Task<bool> CanAuthenticateAsync(string platform, PushAppKeys keys, CancellationToken ct)
    {
        if (platform == "telegram") return await BotNameAsync(keys, ct) != null;
        using var client = clients.CreateClient("push");
        var result = await Attempt(() => AccessTokenAsync(client, platform, keys, ct), ct);
        return result.Failure == null;
    }

    internal Task<PushResult> SendAsync(string platform, PushAppKeys keys, string recipient, string text, CancellationToken ct,
        TelegramButton[][]? buttons = null, string[][]? keyboard = null, IReadOnlyList<TelegramEntity>? entities = null)
        => Attempt(async () =>
        {
            using var client = clients.CreateClient("push");
            switch (platform)
            {
                case "telegram":
                    object? markup = keyboard != null ? new
                    {
                        keyboard = keyboard.Select(row => row.Select(label => new { text = label })),
                        is_persistent = false,
                        resize_keyboard = true
                    } : buttons != null ? new { inline_keyboard = buttons } : null;
                    var sent = await Request(client, $"https://api.telegram.org/bot{keys.Secret}/sendMessage",
                        new TelegramMessage(recipient, text, entities, markup), ct);
                    if (!sent.GetProperty("ok").GetBoolean()) throw new ProviderError("rejected");
                    break;
                case "feishu":
                    client.DefaultRequestHeaders.Authorization = new("Bearer", await AccessTokenAsync(client, platform, keys, ct));
                    var idType = recipient.StartsWith("ou_", StringComparison.Ordinal) ? "open_id" : "user_id";
                    var message = await Request(client, $"https://open.feishu.cn/open-apis/im/v1/messages?receive_id_type={idType}",
                        new { receive_id = recipient, msg_type = "text", content = JsonSerializer.Serialize(new {
                            text = text.Replace("<at", "＜at", StringComparison.OrdinalIgnoreCase) }) }, ct);
                    Check(message, "code");
                    break;
                case "wecom":
                    var token = await AccessTokenAsync(client, platform, keys, ct);
                    var result = await Request(client, WeComApi + "message/send?access_token=" + Uri.EscapeDataString(token),
                        new { touser = recipient, msgtype = "text", agentid = long.Parse(keys.AgentId!, System.Globalization.CultureInfo.InvariantCulture),
                            text = new { content = text } }, ct);
                    Check(result, "errcode");
                    if (result.TryGetProperty("invaliduser", out var invalid) && !string.IsNullOrEmpty(invalid.GetString()) ||
                        result.TryGetProperty("unlicenseduser", out var unlicensed) && !string.IsNullOrEmpty(unlicensed.GetString()))
                        throw new ProviderError("rejected");
                    break;
                case "dingtalk":
                    client.DefaultRequestHeaders.Add("x-acs-dingtalk-access-token", await AccessTokenAsync(client, platform, keys, ct));
                    var receipt = await Request(client, "https://api.dingtalk.com/v1.0/robot/oToMessages/batchSend",
                        new { robotCode = keys.AgentId, userIds = new[] { recipient }, msgKey = "sampleText",
                            msgParam = JsonSerializer.Serialize(new { content = text }) }, ct);
                    if (string.IsNullOrEmpty(receipt.GetProperty("processQueryKey").GetString()) ||
                        receipt.TryGetProperty("invalidStaffIdList", out var staff) && staff.GetArrayLength() != 0 ||
                        receipt.TryGetProperty("flowControlledStaffIdList", out var limited) && limited.GetArrayLength() != 0)
                        throw new ProviderError("rejected");
                    break;
                default: throw new ProviderError("credentials");
            }
        }, ct);

    internal async Task<string?> BotNameAsync(PushAppKeys keys, CancellationToken ct)
    {
        string? name = null;
        await Attempt(async () =>
        {
            using var client = clients.CreateClient("push");
            var me = await Request(client, $"https://api.telegram.org/bot{keys.Secret}/getMe", new { }, ct);
            if (me.GetProperty("ok").GetBoolean()) name = me.GetProperty("result").GetProperty("username").GetString();
        }, ct);
        return name != null && Regex.IsMatch(name, @"\A[A-Za-z0-9_]{5,32}\z") ? name : null;
    }

    internal Task<PushResult> SetCommandsAsync(PushAppKeys keys, string language,
        IEnumerable<(string Command, string Description)> commands, CancellationToken ct) =>
        Attempt(async () =>
        {
            using var client = clients.CreateClient("push");
            var response = await Request(client, $"https://api.telegram.org/bot{keys.Secret}/setMyCommands", new
            {
                scope = new { type = "all_private_chats" },
                language_code = language,
                commands = commands.Select(c => new { command = c.Command, description = c.Description })
            }, ct);
            if (!response.GetProperty("ok").GetBoolean()) throw new ProviderError("rejected");
        }, ct);

    internal Task<PushResult> AnswerAsync(PushAppKeys keys, string callbackId, CancellationToken ct) =>
        Attempt(async () =>
        {
            using var client = clients.CreateClient("push");
            await Request(client, $"https://api.telegram.org/bot{keys.Secret}/answerCallbackQuery",
                new { callback_query_id = callbackId }, ct);
        }, ct);

    internal async Task<List<(long Next, TelegramInput? Input)>?> UpdatesAsync(PushAppKeys keys, long offset, CancellationToken ct)
    {
        var updates = new List<(long, TelegramInput?)>();
        var result = await Attempt(async () =>
        {
            using var client = clients.CreateClient("push");
            var response = await Request(client, $"https://api.telegram.org/bot{keys.Secret}/getUpdates",
                new { offset, limit = 10, timeout = 0, allowed_updates = new[] { "message", "callback_query" } }, ct);
            if (!response.GetProperty("ok").GetBoolean()) throw new ProviderError("rejected");
            foreach (var update in response.GetProperty("result").EnumerateArray())
            {
                var id = update.GetProperty("update_id").GetInt64();
                if (id < offset) continue;
                TelegramInput? input = null;
                try { input = ReadPrivateInput(update); }
                catch (Exception ex) when (ex is KeyNotFoundException or InvalidOperationException or FormatException)
                {
                    // Skip unsupported updates without blocking the rest of the bot's queue.
                }
                updates.Add((id + 1, input));
            }
        }, ct);
        return result.Failure == null ? updates : null;
    }

    private static TelegramInput? ReadPrivateInput(JsonElement update)
    {
        var callback = update.TryGetProperty("callback_query", out var query);
        if (!(callback ? query : update).TryGetProperty("message", out var message)) return null;
        var chat = message.GetProperty("chat");
        var from = (callback ? query : message).GetProperty("from");
        var user = from.GetProperty("id").GetInt64();
        if (user <= 0 || from.GetProperty("is_bot").GetBoolean() || chat.GetProperty("type").GetString() != "private" ||
            chat.GetProperty("id").GetInt64() != user) return null;
        var text = callback ? query.GetProperty("data").GetString() : message.GetProperty("text").GetString()?.Trim();
        if (string.IsNullOrEmpty(text) || text.Length > 128) return null;
        var english = from.TryGetProperty("language_code", out var lang) &&
            lang.GetString()?.StartsWith("en", StringComparison.OrdinalIgnoreCase) == true;
        return new(user.ToString(System.Globalization.CultureInfo.InvariantCulture), text, english,
            callback ? query.GetProperty("id").GetString() ?? throw new FormatException() : null,
            !callback && message.TryGetProperty("date", out var date) ? date.GetInt64() : null);
    }
}
