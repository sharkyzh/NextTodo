# Notifications and reminders

[Help center](../README.md) · [Tasks and scheduling](tasks.md) · [Team collaboration](workspaces.md) · [Administration](administration.md)

**To receive your own reminders**, set a reminder time on a task, then choose how you want to receive it. Personal accounts and team channels work independently. You can receive direct messages without creating a group bot.

| What you want | Where to set it up | Who controls it | With the page closed |
| --- | --- | --- | --- |
| In-app messages | Notification center | Each person manages their own messages | Read them next time you open NextTodo |
| Desktop alerts and the completion sound | Settings → Notifications → This device | User of the current browser | Requires the page to stay open |
| Task reminder emails | Task details → email reminder option | The reminder recipient | Available while the backend runs and email is configured |
| Direct messages on Telegram, Feishu, WeCom or DingTalk | Settings → Notifications → Personal | Each person verifies their account and subscribes | Available while the backend runs and the channel works |
| Team or project group messages | Team settings → Team push | Current workspace administrator | Available while the backend runs and the channel works |
| [Webhook events](#set-up-team-webhooks) | Team settings → Team push → Webhook | Current workspace administrator | The backend sends signed JSON to the receiver |
| Site-wide apps for direct messages | Administration → Settings → Services → Notification services | Site administrators only | Members can verify their accounts through the configured apps |

[Set reminders](#set-task-reminders) · [Connect a personal account](#connect-a-personal-account) · [Group notifications](#set-up-group-notifications) · [Enable direct messaging](#enable-direct-messaging) · [Migrate legacy channels](#migrate-legacy-channels) · [Troubleshoot delivery](#troubleshoot-delivery)

## Set task reminders

1. Open the task details and check the assignee. Reminders go to the assignee or, for unassigned tasks, the creator.
2. **A deadline alone does not trigger a reminder.** To get an alert at 20:10 when the task is due, set the deadline to 20:10 and select **At deadline** under **Reminder**. You can also select earlier times, such as 15 minutes before the deadline. Choose up to five distinct offsets. You can set an independent reminder time on its own or alongside these options.
3. For email delivery, the recipient must enable the email option in the task details. This requires SMTP. After reassignment, the new recipient must opt in again. This setting is independent of email for registration decisions.
4. At the scheduled time, check the **Notification center**. Filter by read status, open the task or snooze a reminder for 15 minutes or one hour. **Clear read** permanently removes your read notifications in the current workspace.

Reminders that fall due in the same scan are combined. Changing a deadline recalculates relative reminders and skips times that have already passed. Reminder emails prompt you to check the Notification center and omit task titles and body text. The in-app reminder remains available if email delivery fails.

### Enable desktop alerts

Open NextTodo over HTTPS or on localhost. In **This device**, turn on **Desktop reminder alerts**, allow browser notifications and select **Send test notification**. If the status is **Blocked**, allow notifications in the browser’s site settings, then switch back to NextTodo. You can turn the task completion sound on or off separately.

## Connect a personal account

Switch to the correct workspace and open **Settings → Notifications → Personal**. Each member can connect one destination per platform in each workspace. Set up accounts and subscriptions separately for each workspace.

1. Find the platform, select **Bind account** and enter an account label you will recognize. If the button is unavailable, ask a site administrator to [enable direct messaging](#enable-direct-messaging).
2. Verify your account using the instructions below. **Never forward verification codes, binding codes or personal links.** They expire after five minutes. Wait one minute before requesting another. You have up to five verification attempts.
3. Choose the message content and select **Save channel**. Check for **Verified direct message** and confirm that the channel is enabled.
4. Select events under **Subscriptions**. Changes save automatically. Only **Task reminder** is selected by default. Enable **Assigned to me** and **Mentions of me** separately if you want those alerts.

**To receive a Telegram message as soon as you create a task**, turn on **Task creation** in the Telegram column. Personal channels notify you only about tasks you create, including unassigned tasks and those assigned to yourself. You need no deadline or reminder. This option starts off disabled and does not send alerts for earlier tasks or the automatically generated next occurrence of a recurring task. For a second alert when a task is due, keep **Task reminder** selected and choose **At deadline** on the task.

**To follow task progress**, turn on **Task status change**. When a task moves between To do, In progress and Completed, the alert goes to the assignee after the change, or the creator if there is no assignee. Your own actions count. Dragging a card across status columns, completing a task or reopening it triggers an alert. Reordering within a column, editing just the title or checking off a subtask does not. This option starts off disabled and is independent of task creation and reminders.

**To track deletions**, turn on **Task deletion**. When a task moves to Trash, both the creator and assignee receive alerts if subscribed. If they are the same person, each subscribed channel receives one message. Your own deletions count. This option starts off disabled. Delivery is skipped if the task is restored or you unsubscribe before sending. Cleanup after the retention period triggers no further alert.

| Platform | How to verify in Personal |
| --- | --- |
| Telegram | Select **Generate link and code**. Open the personal link and tap **Start**, or find the bot named on the page and send the six-digit code in a private chat. Keep the original page open and return there to select **Save channel** after verification |
| Feishu | Enter your Open ID or user ID for that app, select **Send code** and enter the code from the direct message |
| WeCom | Enter your corporate user ID and enter the verification code sent by direct message |
| DingTalk | Enter your user ID for the organization and enter the verification code sent by direct message |

Personal connections require no bot token, webhook or app secret from you. To change the recipient, edit the channel and verify the new account. If you select **Mute mentions too** on a task, personal comment and mention subscriptions respect that choice.

### Telegram bot menu

Send `/start` in a private chat with the bot to open its menu. Choose the account binding option for instructions. Send the six digits directly or use `/bind 123456`, replacing the example with your own code. Use either the link or the code. Both expire after successful verification. The bot prompts you to return to NextTodo and confirms the connection once you save it. If you closed the original page without saving, request a new code.

The bot displays shortcuts below the message field. Saving switches to the connected account menu. Disconnecting your last account restores the initial menu. If you hid the keyboard, use Telegram’s **Menu** to select a command or send `/start` to show it again.

| Menu action | Command | Purpose |
| --- | --- | --- |
| Main menu | `/start` | Refresh the keyboard and current account connections |
| Bind or add an account | `/bind` | Show connection instructions |
| Binding status | `/status` | Check personal channels and whether they are enabled in each workspace |
| Test push | `/test` | Send a test message to this private chat |
| Push settings | `/settings` | Show the settings path and a direct link if the site URL is configured |
| Unbind account | `/unbind` | Disconnect the selected channel after confirmation |
| Help | `/help` | Show instructions and precautions |

If you have several channels, select the workspace and channel name before testing or disconnecting one. Confirm disconnection again within two minutes. This removes the selected channel, its subscriptions and delivery history. Other channels stay connected.

## Set up group notifications

As a workspace administrator, open **Settings → Workspaces** and select **Team settings → Team push** for the current workspace. You can also open **Team settings** from the sidebar.

1. Select **Connect** next to a platform and name the group. Each workspace supports one group destination on each of the four platforms below. You can configure multiple generic webhooks.
2. Under **Projects**, keep **All projects** or search for and select one or more projects, then enter the bot credentials below. **All projects** includes future projects automatically. Selecting every existing project individually covers only those selected projects. After clearing the selection, choose a scope before saving.
3. Start with **Private** content, review the preview and save. Check that everyone in the group may see task details before switching to **Summary** or **Details**.
4. In **Subscriptions**, choose task reminders, creation, status changes, deletion, assignment, mentions and other comments as needed. Creation, status change and deletion are off by default. Enabling them covers actions by all members within the channel’s project scope. Only **All projects** covers Inbox tasks without a project. Creating a task and assigning it to someone else produces two messages if both creation and assignment are enabled. Each comment produces one delivery per team channel. Comments containing mentions count as **Mentions**.

| Platform | Group credentials provided by the workspace administrator |
| --- | --- |
| Telegram | Add the bot to the group first. Enter the bot token and a **negative** group chat ID. Positive private chat IDs are invalid |
| Feishu | Custom bot v2 webhook URL and optional signing secret |
| WeCom | Group bot webhook URL |
| DingTalk | Group bot webhook URL and optional signing secret |

Deleting one selected project leaves delivery active for the rest. Deleting the last selected project also deletes the channel.

**Everyone in the group can read messages.** Selecting projects limits which tasks trigger messages. It cannot limit the audience within the group. Enter all credentials when replacing them. Leaving a previously configured signing secret blank removes signing.

### Message content and tests

| Mode | Information sent |
| --- | --- |
| Private | Event type and a prompt to open NextTodo, without the title. Default for new team channels |
| Summary | Also includes the task title and any due time. Default for newly verified direct messages |
| Details | Also shows information such as the project, assignee and priority |

For status changes, Summary and Details include the actual transition, such as “To do → In progress”. A retry still reports the original change even if someone has since completed the task. Private mode omits the specific statuses.

Due times in messages use the server’s local time zone at delivery and display the UTC offset for the due time. Personal messages use the recipient’s language. Team messages use the workspace owner’s language. **History** displays times in the viewer’s local time zone.

On a personal or team channel, select **Test** and confirm **Send test**. **A real message without task details goes to the selected account or group.** Success confirms that the platform accepted the request. Check the actual chat to verify delivery.

## Set up team webhooks

Workspace administrators can send events to automation services through outgoing webhooks. The receiver must accept HTTP POST and JSON. Its response never changes the task in NextTodo.

Check [what data the receiver gets](../data-and-privacy.md#where-data-is-sent) before connecting. Even **Private** mode includes the workspace ID, event type and occurrence time.

1. In **Team settings → Team push**, select **Connect** next to Webhook. Give each URL a distinct channel name and choose projects using the same [project rules as group notifications](#set-up-group-notifications).
2. Enter a public HTTPS URL. Select **Generate** or supply a 16–256 character signing secret and copy it securely to the receiver. NextTodo encrypts the URL and secret and hides them after saving. To replace credentials, enter both values again.
3. Choose the content mode, check the sample JSON and save. Only task reminders are selected by default. In **Subscriptions**, choose events by channel name. You can pause, edit or remove each channel independently.
4. Select **Test** beside the channel and confirm. The receiver gets a real `webhook.test` event with an empty `data` object. Tests are never retried. Look up the channel name in **History** to check the result.

### Receive events

| Subscription | JSON `event` value |
| --- | --- |
| Task reminder | `task.reminder` |
| Task creation | `task.created` |
| Task status change | `task.status_changed` |
| Task deletion (moved to Trash) | `task.deleted` |
| Task assignment | `task.assigned` |
| Mentions | `comment.mentioned` |
| Other comments | `comment.created` |

This example shows a status change in Summary mode. All timestamps use UTC.

```json
{
  "version": "1.0",
  "eventId": "65e1164a-eba1-4acb-9142-b75d976c66b0",
  "event": "task.status_changed",
  "occurredAt": "2026-01-15T08:00:00Z",
  "workspaceId": "d938700a-79b6-49b7-84e4-e737421a2932",
  "data": {
    "taskId": "7960c7f5-2711-42ae-b5fc-fcdda2335b9c",
    "title": "Review the homepage design",
    "dueAt": "2026-01-15T09:30:00Z",
    "previousStatus": "inProgress",
    "newStatus": "done"
  }
}
```

- **Private** keeps the outer event fields and sets `data` to `{}`.
- **Summary** includes the task ID, title and due time if set. A status change includes the previous and new values, each one of `todo`, `inProgress` or `done`.
- **Details** adds `priority` and, when available, `projectId`, `projectName`, `assigneeId` and `assignee`. Every mode excludes task descriptions, comment text and attachments.

### Verify signatures and handle retries

1. Read the Unix timestamp in seconds from `X-NextTodo-Timestamp`. Consider rejecting requests more than five minutes away from the receiver’s clock.
2. Concatenate the original timestamp text, a literal period and the **raw request body bytes**, in that order. Use the UTF-8 bytes of the signing secret as the HMAC-SHA256 key. Encode the result as lowercase hexadecimal, prepend `sha256=` and use a constant-time comparison with `X-NextTodo-Signature`. Do not parse and reserialize the JSON before verification.
3. Read the body after verification. The headers `X-NextTodo-Event` and `X-NextTodo-Event-Id` correspond to `event` and `eventId`. Deliveries of the same event to multiple channels share an event ID. To process them separately, deduplicate using the receiver and event ID together.
4. Return any 2xx response, such as 204, within 10 seconds. For network errors, 408, 429 or 5xx responses, NextTodo retries up to three times after 1, 5 and 15 minutes respectively. A 429 response can extend the wait with `Retry-After`. Other non-2xx responses fail immediately. NextTodo does not follow redirects.

The task operation and event snapshot are saved in the same transaction. Retries reuse the body with a new timestamp and signature. Expect possible duplicates and out-of-order delivery. Later edits, moves to Trash or restores leave past events unchanged. Before delivery, NextTodo still checks the workspace, project scope and task existence and skips expired reminders. Disabling a channel or changing its destination, content mode or scope cancels pending messages on that channel. Unsubscribing affects only that event type. NextTodo clears the snapshot when delivery finishes or is canceled.

### Allow internal receivers

Internal addresses are blocked by default. A site administrator can allow exact URLs individually for each workspace in backend configuration. Replace the workspace UUID and URL in this environment variable example. Number additional destinations 0, 1, 2 and so on. Restart the backend after making changes.

```text
Webhooks__InternalTargets__d938700a-79b6-49b7-84e4-e737421a2932__0=https://automation.internal/hooks/nexttodo
```

The URL must match exactly, including its path and query. The allowlist permits private IPv4 or unique local IPv6 destinations only. Prefer HTTPS. HTTP is available on trusted, isolated networks. Loopback, link-local and reserved cloud metadata addresses remain blocked. Each connection checks the resolved addresses and rejects a hostname with a mix of permitted and prohibited results. Webhooks connect directly without using a system proxy. Protect the configuration and keep complete URLs and message content out of access logs.

## Enable direct messaging

Only site administrators can open **Administration → Settings → Services → Notification services**. Each platform uses one set of site-wide direct messaging credentials. Check that the app’s audience includes the intended recipients.

| Platform | Preparation and credentials |
| --- | --- |
| Telegram | Enter the bot token for a dedicated bot. NextTodo uses [getUpdates](https://core.telegram.org/bots/api#getupdates) in the background for private messages and button actions. Disable the bot’s webhook and any other update consumers |
| Feishu | Enable the bot in a custom app, publish it and grant [permission to send messages](https://open.feishu.cn/document/server-docs/im-v1/message/create). Enter the App ID and App Secret |
| WeCom | Enter the Corp ID, Agent ID and application secret. Configure trusted IP addresses according to the [application messaging requirements](https://developer.work.weixin.qq.com/document/path/90236) |
| DingTalk | Enable the bot and [direct messaging permission](https://open.dingtalk.com/document/development/chatbots-send-one-on-one-chat-messages-in-batches) for an internal app. Enter the App Key, App Secret and Robot Code |

After saving, reopen **Notification services**, choose the platform and select **Test saved connection**. This checks authentication with the saved credentials only. It ignores unsaved edits and sends no message. To check actual delivery permissions, bind your own account and send a test from the personal channel.

Telegram polling is on by default and the menu works with the web page closed. After the first successful poll, NextTodo sets the dedicated bot’s private chat commands, replacing the default Chinese and English command lists for that scope. For multiple instances, use just one receiver. Set `Telegram__EnablePolling=false` on the others. Set `Telegram__SiteUrl` on the receiver to the user-facing HTTPS root URL, without query parameters or a fragment, to show a button that opens NextTodo push settings. Without a URL, the bot provides text instructions.

**Replacing or removing a site-wide app invalidates existing verified connections on that platform.** Notify affected members in advance. After reconfiguration, ask them to bind their accounts in each workspace again. Saved secrets are hidden.

## Migrate legacy channels

You can continue using, adjusting or disconnecting manually configured Telegram direct messages. Personal channels no longer accept manually entered bot tokens, private chat IDs or group webhooks. **Legacy personal group bots still send to the original group, where everyone can read the messages.**

1. Pause the old channel if you want to stop delivery to the original destination. Pausing preserves subscriptions.
2. After a site administrator enables the platform, edit the old channel under **Personal** and select **Switch to a personal account**.
3. Complete private verification and save. Existing subscriptions and the enabled or paused state carry over. Pending messages for the previous destination are skipped. Re-enable a previously paused channel manually.

Unbinding or removing a channel deletes its credentials, subscriptions and history. Leaving a workspace removes your personal channels there. Deleting a project also removes team channels scoped exclusively to that project.

## Troubleshoot delivery

Check the workspace and notification type first. In **Personal** or **Team push**, select **History** for the past 30 days of deliveries, newest first, 25 per page.

Combine channel, status and event filters. To investigate failures, select **Failed** and check the reason and attempt count. On narrow screens, open **Filter**, choose criteria and apply them. **Refresh** preserves the current filters and page. **Back** returns to channel settings.

| Symptom | What to check |
| --- | --- |
| No history entry | Check the reminder, recipient, enabled channel and event subscription. Then check project scope and whether the task’s comments are muted |
| Pending | Check that the backend is running. Network errors and rate limits normally trigger retries after 1, 5 and 15 minutes, with longer delays if requested by the platform. Retries after timeouts can produce duplicates |
| Skipped | Check whether the task was completed, reassigned or deleted. Review any changes to the destination, message content, channel state or subscriptions |
| Failed | Follow the reported reason. Check credentials, group permissions, app audience, connectivity and platform security settings. If the app changed, bind the account again |
| Sent but missing | Verify the destination account or group, then check the platform’s message history and Do Not Disturb settings |

Site operators should keep the backend running, enable `Reminders__EnableBackgroundScanner` and allow HTTPS access to the platform APIs. The backend checks pending deliveries every five seconds. Persist and back up the Data Protection key ring, keep the application identity stable, and exclude request bodies and full destination URLs from proxy and diagnostic logs. See [upgrades and backups](../operations.md).
