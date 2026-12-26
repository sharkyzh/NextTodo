# NextTodo

[简体中文](README.md) · English · [Apache-2.0](LICENSE)

**Free, open-source task and calendar management for teams that want to self-host.** Keep deadlines, assignees, conversations, and attachments together. Plan your day in a list, follow a project on a board, and set aside time for focused work on the calendar.

[Get started in five minutes](docs/en/guide/quick-start.md) · [Help center](docs/en/README.md) · [Download a release](https://github.com/sharkyzh/NextTodo/releases) · [Deployment](#deployment) · [Upgrades and backups](docs/en/operations.md)

![The NextTodo board groups tasks by status. Cards show the assignee, deadline, priority, and subtask progress.](docs/assets/en/task-board.png)

## Start with one task

If your team already runs NextTodo, open your site or [join a workspace](docs/en/guide/workspaces.md#join-an-existing-team). Open **Inbox** and choose **New Task**. On a phone, tap **+**. On a keyboard, press `N`.

Try this line, replacing the date with tomorrow's date in `YYYY-MM-DD` format.

> 2026-12-27 15:00 Review the homepage design !high

Check the deadline and priority in the preview, select **Add**, and assign the task. To get a reminder before the review, choose **Reminder → 15m before**. [Follow the illustrated guide](docs/en/guide/quick-start.md).

## Features

| What you want to do | How to do it in NextTodo |
| --- | --- |
| [Organize daily work](docs/en/guide/tasks.md) | Paste a list of tasks, sort your inbox into projects, add tags, and save frequently used filters. |
| [Import or export tasks](docs/en/guide/transfer.md) | Move standard tasks in the current workspace using CSV or JSON. Preview the data and correct any errors before importing. |
| [Block out time](docs/en/guide/tasks.md#set-a-deadline-a-time-slot-and-a-reminder) | Set a deadline, schedule a work session, and choose a reminder. Move the session on the week plan without changing the deadline. |
| [Follow a release](docs/en/guide/practices.md#track-a-release-on-a-board) | Assign work, move cards, and mention teammates in comments. Check the team dashboard for project progress and workload. |
| [Get notified](docs/en/guide/notifications.md) | Use in-app, desktop, email, Telegram, Feishu, WeCom, or DingTalk notifications. Teams can also subscribe to events with webhooks. |
| [Connect an AI assistant](docs/en/guide/mcp.md) | Let Codex, Claude Code, or Cursor read tasks through MCP. Grant permission to create, edit, or complete tasks separately. |

**Workspace visibility** applies to everyone on the team. Members can view and edit tasks in their workspace, even when someone uses a personal view. Self-hosting lets you choose where the database and attachments live. Review [what leaves your site](docs/en/data-and-privacy.md#where-data-is-sent) before connecting external services.

## Deployment

Choose a version on [GitHub Releases](https://github.com/sharkyzh/NextTodo/releases). Download the full ZIP for your platform and its matching `.sha256` file. Each archive includes the frontend, backend, and installation guides in English and Simplified Chinese. For production, start with the stable channel. Review [upgrade and rollback options](docs/en/operations.md#choose-a-release-and-upgrade-method) before trying a beta.

| Environment | Package | Instructions |
| --- | --- | --- |
| Windows x64 with IIS and the ASP.NET Core 11 runtime | `*-windows-x64.zip` | [Install](Deploy/DEPLOY-WINDOWS.en.md#first-installation) · [Upgrade manually](Deploy/DEPLOY-WINDOWS.en.md#manual-upgrades) · [Set up online updates](Deploy/DEPLOY-WINDOWS.en.md#online-updates-in-administration) |
| Linux x64 with glibc, systemd, Nginx, and the ASP.NET Core 11 runtime | `*-linux-x64.zip` | [Install with systemd](Deploy/linux/DEPLOY-LINUX.en.md#option-1-systemd-and-nginx) · [Upgrade manually](Deploy/linux/DEPLOY-LINUX.en.md#verification-upgrades-and-rollback) |
| Linux x64 with Docker Engine and Compose v2 or later | `*-linux-x64.zip` | [Prepare the host](Deploy/linux/DEPLOY-LINUX.en.md#first-installation) · [Start the containers](Deploy/linux/DEPLOY-LINUX.en.md#option-2-docker-compose) |

> **For a new site**, set up HTTPS and restrict access first. On the server, retrieve the one-time setup code from the file ending in `.admin-init.txt` next to the database. Choose **Reset password → Set up the admin password**. Verify that you can sign in as `admin` before opening the site to users. Existing sites keep their accounts and passwords. [Administrator setup](docs/en/configuration.md#administrator-setup)

## Get help

- Open **Help center** on the sign-in page, in the account menu, or under **Settings → About NextTodo**. For a direct link to the English manual, append `/help/?lang=en` to your site's origin.
- [Common questions](docs/en/README.md#common-questions) · [Administration](docs/en/guide/administration.md) · [Report a problem safely](docs/en/data-and-privacy.md#report-a-problem)
- Check the installed version and changelog in **Settings → About NextTodo**. [Verify your backup](docs/en/operations.md#prepare-a-recoverable-backup) before upgrading.
- [Develop from source](docs/en/development.md) · [Build and release NextTodo](Deploy/README.en.md)

## License and contributions

NextTodo uses the [Apache License 2.0](LICENSE). Self-hosting requires no subscription or activation. Individuals and businesses can use, modify, host, and redistribute NextTodo, including as part of a closed-source product.

When redistributing, include the full license, mark modified files prominently, and retain applicable copyright, patent, trademark, and attribution notices, including relevant entries from [NOTICE](NOTICE). The license grants no general right to use trademarks. [Third-party components](THIRD_PARTY_NOTICES.md) retain their own licenses.

We welcome bug reports and feature requests on [GitHub Issues](https://github.com/sharkyzh/NextTodo/issues). To improve the docs, translations, or code, read the [contribution guide](CONTRIBUTING.md#contributing-in-english) and [code of conduct](CODE_OF_CONDUCT.md#code-of-conduct). [Report security issues privately](SECURITY.md#report-a-security-issue).
