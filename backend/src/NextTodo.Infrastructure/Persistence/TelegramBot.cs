using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Configuration;
using NextTodo.Application.Common;
using NextTodo.Application.Persistence;

namespace NextTodo.Infrastructure.Persistence;

public sealed class TelegramBot(NextTodoDbContext db, IUnitOfWork unit, PushBindings bindings, PushSettings settings,
    DirectPushClient client, IMemoryCache cache, IConfiguration config)
{
    private sealed record Confirmation(Guid Token, Guid ChannelId, string Credentials);

    private static readonly Dictionary<string, (string Zh, string En)> Commands = new()
    {
        ["start"] = ("🏠 主菜单", "🏠 Main menu"),
        ["bind"] = ("🔗 绑定账号", "🔗 Link account"),
        ["status"] = ("📋 绑定状态", "📋 Binding status"),
        ["test"] = ("🔔 测试推送", "🔔 Test notification"),
        ["settings"] = ("⚙️ 推送设置", "⚙️ Settings"),
        ["unbind"] = ("🔓 解除绑定", "🔓 Unlink"),
        ["help"] = ("❓ 使用帮助", "❓ Help")
    };
    private const string AddZh = "🔗 新增绑定";
    private const string AddEn = "🔗 Link another account";

    internal static string[][] Keyboard(bool en, bool linked)
    {
        string Label(string action) => en ? Commands[action].En : Commands[action].Zh;
        return linked
            ? [[Label("status"), Label("test")], [Label("settings"), Label("help")], [en ? AddEn : AddZh, Label("unbind")]]
            : [[Label("bind")], [Label("status"), Label("help")]];
    }

    private static string? Command(string text)
    {
        if (text == "/menu") return "menu";
        if (text is AddZh or AddEn) return "bind";
        foreach (var (name, labels) in Commands)
        {
            if (text == "/" + name || text == labels.Zh || text == labels.En)
                return name switch { "start" => "menu", "unbind" => "unlink", _ => name };
        }
        return null;
    }

    private async Task RegisterCommandsAsync(PushApp app, PushAppKeys keys, CancellationToken ct)
    {
        foreach (var language in new[] { "", "en" })
        {
            var key = ("telegram-commands", language);
            if (cache.Get<Guid>(key) == app.Revision) continue;
            var commands = Commands.Select(c => (c.Key, language == "en" ? c.Value.En : c.Value.Zh));
            var result = await client.SetCommandsAsync(keys, language, commands, ct);
            if (result.Failure == null) cache.Set(key, app.Revision);
            else cache.Set(key, app.Revision, TimeSpan.FromMinutes(1));
        }
    }

    public async Task<bool> PollAsync(CancellationToken ct)
    {
        var app = await db.Set<PushApp>().AsNoTracking().SingleOrDefaultAsync(a => a.Platform == "telegram", ct);
        if (app == null) return false;
        var keys = bindings.Keys(app);
        var updates = await client.UpdatesAsync(keys, app.Offset, ct);
        if (updates == null) return false;
        foreach (var (next, input) in updates)
        {
            string? verification = null;
            // Persist the update cursor and any successful verification together, before replying.
            await using (var tx = await unit.BeginWriteAsync(ct))
            {
                if (await db.Set<PushApp>().Where(a => a.Revision == app.Revision && a.Offset == app.Offset)
                    .ExecuteUpdateAsync(s => s.SetProperty(a => a.Offset, next), ct) != 1) return false;
                if (input is { CallbackId: null })
                    verification = await VerifyAsync(app.Revision, input, ct);
                await tx.CommitAsync(ct);
            }
            app.Offset = next;
            if (input == null) continue;
            if (input.CallbackId != null) await client.AnswerAsync(keys, input.CallbackId, ct);
            if (verification != null)
            {
                await VerificationReplyAsync(keys, input, verification, ct);
                continue;
            }
            // Plain text may only request known commands, never a channel or confirmation callback.
            var action = input.CallbackId != null ? input.Text : Command(input.Text);
            if (action != null) await MenuAsync(app, keys, input, action, ct);
        }
        await RegisterCommandsAsync(app, keys, ct);
        return true;
    }

    private async Task<string?> VerifyAsync(Guid revision, TelegramInput input, CancellationToken ct)
    {
        var text = input.Text;
        if (text.StartsWith("/start ", StringComparison.Ordinal))
        {
            if (!Guid.TryParseExact(text[7..], "N", out var id)) return "invalid";
            return await bindings.VerifyTelegramAsync(revision, id, null, input.Chat, input.SentAt, ct) ?? "invalid";
        }
        var command = text.StartsWith("/bind ", StringComparison.Ordinal);
        var code = (command ? text[6..] : text).Replace(" ", "");
        if (!Regex.IsMatch(code, @"\A[0-9]{6}\z")) return command || code.All(char.IsAsciiDigit) ? "invalid" : null;
        // A wrong code has no associated account. Limit guesses per chat and across the bot.
        var chatKey = ("telegram-code", revision, input.Chat);
        var botKey = ("telegram-code", revision);
        var failures = cache.Get<int>(chatKey);
        var total = cache.Get<int>(botKey);
        if (failures >= 5 || total >= 100) return "limited";
        var locale = await bindings.VerifyTelegramAsync(revision, Guid.Empty, code, input.Chat, input.SentAt, ct);
        if (locale != null) return locale;
        cache.Set(chatKey, failures + 1, TimeSpan.FromMinutes(5));
        cache.Set(botKey, total + 1, TimeSpan.FromMinutes(1));
        return "invalid";
    }

    private static TelegramButton[][] HomeButtons(bool en) =>
        [[new(en ? "Binding status" : "绑定状态", "status"), new(en ? "Main menu" : "主菜单", "menu")]];

    private TelegramButton[][] WithSettings(bool en, TelegramButton[][] rows)
    {
        if (!Uri.TryCreate(config["Telegram:SiteUrl"], UriKind.Absolute, out var site) ||
            site.Scheme != Uri.UriSchemeHttps || site.UserInfo != "" || site.Query != "" || site.Fragment != "") return rows;
        var url = site.AbsoluteUri.TrimEnd('/') + "/#/settings/notifications";
        return [[new(en ? "Open NextTodo settings" : "打开 NextTodo 推送设置", null, url)], .. rows];
    }

    private Task<PushResult> VerificationReplyAsync(PushAppKeys keys, TelegramInput input, string result, CancellationToken ct)
    {
        var en = result is "invalid" or "limited" ? input.English : result == "en";
        var text = result switch
        {
            "invalid" => en ? "Invalid or expired link or code. Start again in NextTodo."
                : "链接或绑定码无效、已使用或已过期，请在 NextTodo 重新申请。",
            "limited" => en ? "Too many attempts. Try again later." : "尝试次数过多，请稍后重试。",
            _ => en ? "Private chat verified. Return to the open NextTodo form and click Save channel to finish linking."
                : "私聊验证成功。请返回原来的 NextTodo 页面，点击「保存渠道」完成个人推送绑定。"
        };
        return client.SendAsync("telegram", keys, input.Chat, text, ct, WithSettings(en, HomeButtons(en)));
    }

    private async Task MenuAsync(PushApp app, PushAppKeys keys, TelegramInput input, string action, CancellationToken ct)
    {
        var chat = input.Chat;
        var confirmationKey = ("telegram-unlink", app.Revision, chat);
        var confirmation = cache.Get<Confirmation>(confirmationKey);
        cache.Remove(confirmationKey);
        var parts = action.Split(':', 2);
        var target = parts.Length == 2 && Guid.TryParseExact(parts[1], "N", out var token) ? token : Guid.Empty;
        var confirm = parts[0] == "confirm" && target != Guid.Empty && confirmation?.Token == target;
        Guid? filter = confirm ? confirmation!.ChannelId : parts.Length == 2 ? target : null;
        var links = await bindings.TelegramLinksAsync(app.Revision, chat, filter, ct);
        var en = links.Count > 0 ? links[0].Locale == "en" : input.English;
        string T(string zh, string english) => en ? english : zh;
        Task<PushResult> Reply(string text, TelegramButton[][] buttons) =>
            client.SendAsync("telegram", keys, chat, text, ct, buttons);
        Task<PushResult> ShowKeyboard(string text, bool linked) =>
            client.SendAsync("telegram", keys, chat, text, ct, keyboard: Keyboard(en, linked));

        if (action == "settings")
        {
            await Reply(T("在 NextTodo 切换到目标工作区，打开「设置 → 通知提醒 → 个人推送」管理渠道和订阅。",
                "In NextTodo, select a workspace and open Settings → Notifications → Personal push to manage subscriptions."),
                WithSettings(en, HomeButtons(en)));
            return;
        }

        if (action is "help" or "bind")
        {
            var guide = T("在 NextTodo 打开「设置 → 通知提醒 → 个人推送」，选择 Telegram 并生成绑定信息。\n\n点击专属链接并按「开始」，或直接把六位绑定码发到本私聊。请在 5 分钟内返回原页面保存。切勿转发链接或绑定码。",
                "In NextTodo, open Settings → Notifications → Personal push and generate a Telegram link and code.\n\nOpen the link and tap Start, or send the six-digit code in this chat. Save in the original form within 5 minutes. Never share the link or code.");
            await Reply(guide, WithSettings(en, HomeButtons(en)));
            return;
        }

        var chooseChannel = action is "test" or "unlink";
        if (action is "menu" or "status" || chooseChannel && links.Count != 1)
        {
            if (action == "menu")
                await ShowKeyboard(T("请选择下方的常用操作。", "Choose an action on the keyboard."), links.Count > 0);
            if (chooseChannel && links.Count > 1)
            {
                foreach (var link in links)
                {
                    var label = action == "test" ? T("测试推送", "Test notification") : T("解除绑定", "Unlink");
                    await Reply($"{link.Workspace} · {link.Channel.Name}", [[new(label, $"{action}:{link.Channel.Id:N}")]]);
                }
                return;
            }
            var intro = links.Count == 0
                ? T("欢迎使用 NextTodo。当前私聊尚未绑定，请选择「绑定账号」。如果已通过验证，请回到原页面保存渠道。",
                    "Welcome to NextTodo. No account linked yet. Choose Link account or, if verified, save the channel in the original form.")
                : T("NextTodo 个人推送 · 已绑定", "NextTodo personal notifications · Linked");
            await Reply(intro, WithSettings(en, [
                [new(T("绑定账号", "Link account"), "bind")],
                [new(T("绑定状态", "Binding status"), "status"), new(T("使用帮助", "Help"), "help")]
            ]));
            foreach (var link in links)
            {
                var c = link.Channel;
                var state = c.Enabled ? T("已启用", "Enabled") : T("已暂停", "Paused");
                await Reply($"{link.Workspace} · {c.Name}\n{state}", [[
                    new(T("测试推送", "Test notification"), $"test:{c.Id:N}"),
                    new(T("解除绑定", "Unlink"), $"unlink:{c.Id:N}")
                ]]);
            }
            return;
        }

        if (links.Count == 1 && (parts.Length == 2 || chooseChannel))
        {
            var link = links[0];
            var channel = link.Channel;
            if (parts[0] == "test")
            {
                try
                {
                    var log = await settings.TestChannelAsync(channel, channel.UserId!.Value, ct);
                    if (log.State == "sent") return;
                    await Reply(T("测试发送失败。", "Test delivery failed."), HomeButtons(en));
                }
                catch (UseCaseException)
                {
                    await Reply(T("请稍后重试或刷新绑定状态。", "Try again later or refresh the binding status."), HomeButtons(en));
                }
                return;
            }
            if (parts[0] == "unlink")
            {
                var nonce = Guid.NewGuid();
                cache.Set(confirmationKey, new Confirmation(nonce, channel.Id, channel.Credentials), TimeSpan.FromMinutes(2));
                await Reply($"{link.Workspace} · {channel.Name}\n" +
                    T("确认解除绑定？该渠道的订阅和推送记录也将删除。", "Unlink this channel? Its subscriptions and delivery history will be deleted."),
                    [[new(T("取消", "Cancel"), "menu"), new(T("确认解绑", "Confirm unlink"), $"confirm:{nonce:N}")]]);
                return;
            }
            if (confirm && channel.Credentials == confirmation!.Credentials &&
                await db.Set<PushChannel>().Where(c => c.Id == channel.Id && c.UserId == channel.UserId &&
                    c.WorkspaceId == channel.WorkspaceId && c.Credentials == channel.Credentials &&
                    db.Set<PushApp>().Any(a => a.Revision == app.Revision)).ExecuteDeleteAsync(ct) == 1)
            {
                await bindings.NotifyTelegramUnlinkedAsync(channel, ct);
                return;
            }
        }
        await Reply(T("操作已失效，请刷新绑定状态。", "Action expired. Refresh the binding status."), HomeButtons(en));
    }
}
