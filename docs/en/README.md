# NextTodo Help Center

[简体中文](../README.md) · [Product overview](../../README.en.md) · [Quick start](guide/quick-start.md) · [Examples](guide/practices.md) · [Common questions](#common-questions) · [Deployment and upgrades](#deployment-and-upgrades)

Open **Help center** from the sign-in page or account menu to search the manual for your version of NextTodo. On a phone, open the menu in the top left. Search runs in your browser. Use the language switch in the header to change the manual without changing your account preferences.

| What brings you here? | Start here |
| --- | --- |
| A teammate invited me | [Join the team](guide/workspaces.md#join-an-existing-team) and [create your first task](guide/quick-start.md). |
| I'm organizing a new team | [Choose a workspace or project](guide/workspaces.md#choose-a-workspace-or-a-project), [invite teammates](guide/workspaces.md#invite-teammates-to-a-new-workspace), then [assign work](guide/workspaces.md#collaborate-on-a-task). |
| I'm installing NextTodo | [Choose a package](../../README.en.md#deployment), [check production settings](configuration.md), and [sign in as an administrator](guide/administration.md#first-sign-in). |
| I'm taking over an existing site | [Review releases and backups](operations.md), [check data visibility](data-and-privacy.md), and [manage accounts and quotas](guide/administration.md). |

## Key concepts

| Term | How it works |
| --- | --- |
| Site and account | A site is the NextTodo service your team uses. One account can belong to several workspaces on that site, with a different role in each. |
| Team and workspace | Creating a team gives it a workspace. All members can see its tasks. Use separate workspaces when different clients need separate access. |
| Project, Inbox, and tag | A task can belong to one project. Tasks without a project go to Inbox. Tags like “Frontend” or “Needs review” can span projects. |
| View and board | The same task can appear in several views and boards. Editing it updates every view. A personal view keeps the layout private while the tasks remain visible to teammates. |
| Deadline, planned time, and reminder | A deadline tells you when work is due. Planned time reserves a slot to do the work. A reminder tells NextTodo when to notify you. |

## Everyday tasks

| Topic | Guides |
| --- | --- |
| [Create and organize tasks](guide/tasks.md) | [Quick add and bulk entry](guide/tasks.md#create-your-first-task) · [Save a filter](guide/tasks.md#save-a-filter) · [Keyboard shortcuts](guide/tasks.md#keyboard-shortcuts) |
| [Import and export](guide/transfer.md) | [What's included](guide/transfer.md#what-the-file-contains) · [CSV and JSON examples](guide/transfer.md#file-examples) · [Resume an interrupted import](guide/transfer.md#resume-after-an-interruption) |
| [Boards and calendars](guide/tasks.md#choose-a-view) | [Custom boards](guide/tasks.md#create-a-custom-board) · [Scheduling](guide/tasks.md#set-a-deadline-a-time-slot-and-a-reminder) · [Recurring tasks and templates](guide/tasks.md#repeat-or-reuse-a-task) |
| [Teamwork](guide/workspaces.md) | [Roles and permissions](guide/workspaces.md#who-can-do-what) · [Comments and attachments](guide/workspaces.md#collaborate-on-a-task) · [Handovers](guide/workspaces.md#hand-over-work-before-a-member-leaves) · [Personal settings](guide/workspaces.md#personal-settings) |
| [Notifications and reminders](guide/notifications.md) | [Set a reminder](guide/notifications.md#set-task-reminders) · [Connect an account](guide/notifications.md#connect-a-personal-account) · [Troubleshoot delivery](guide/notifications.md#troubleshoot-delivery) |
| [Data and privacy](data-and-privacy.md) | [Visibility](data-and-privacy.md#who-can-see-what) · [What happens to your data](data-and-privacy.md#what-happens-to-your-data) · [External services](data-and-privacy.md#where-data-is-sent) |

## Connect other services

- **Workspace admins** can [configure group notifications](guide/notifications.md#set-up-group-notifications) or [send events to a webhook](guide/notifications.md#set-up-team-webhooks). Check who can read the messages first.
- **Team members** can [review MCP permissions](guide/mcp.md) and [connect Codex, Claude Code, or Cursor](guide/mcp.md#connect-a-client).
- **Site admins** can [configure email](guide/administration.md#email-and-notifications), [enable direct messaging](guide/notifications.md#enable-direct-messaging), and [set up OAuth](guide/mcp.md#enable-oauth).

## Deployment and upgrades

Check **Settings → About NextTodo** for your version. Use the installation guide that came with your package. A preview build may include features that haven't reached the stable channel yet.

| Task | Instructions |
| --- | --- |
| First installation | [Windows and IIS](../../Deploy/DEPLOY-WINDOWS.en.md) · [Linux or Docker Compose](../../Deploy/linux/DEPLOY-LINUX.en.md) · [Production configuration](configuration.md) |
| Site administration | [Site roles](guide/administration.md#site-roles) · [Registration](guide/administration.md#registration-options) · [Team quotas](guide/administration.md#teams-and-quotas) |
| Upgrades and recovery | [Choose a release](operations.md#choose-a-release-and-upgrade-method) · [Back up the site](operations.md#prepare-a-recoverable-backup) · [Restore or move servers](operations.md#test-a-restore-or-move-servers) · [Verify or roll back](operations.md#verification-and-rollback) |

## Common questions

| Problem | What to check |
| --- | --- |
| I registered but can't sign in | Your account may be waiting for approval. Check the [registration policy](guide/administration.md#registration-options) with the site admin. |
| A task disappeared | Check the workspace, project, and filters, then look in Completed, Archived, and [Trash](guide/tasks.md#archive-and-restore-tasks). |
| A task is due but I got no reminder | Check the reminder, assignee, and delivery channel. Desktop notifications need the page to stay open. [Troubleshoot reminders](guide/notifications.md#troubleshoot-delivery). |
| An attachment won't upload | Check [permissions](data-and-privacy.md#who-can-see-what), file size, free quota, and [proxy limits](configuration.md#attachment-storage-and-backups). |
| How do I bring tasks over from another tool? | Paste a few titles as separate lines. For priorities, statuses, and dates, [prepare a file](guide/transfer.md#field-reference) and preview it under **Settings → Import and export**. |
| My AI assistant reports a permissions error | Check the selected workspace, token expiry, and approved operations. [Troubleshoot MCP](guide/mcp.md#troubleshoot-connections). |
| The update worker is offline | Linux uses manual upgrades. On Windows, [check the worker and service account](../../Deploy/DEPLOY-WINDOWS.en.md#online-updates-in-administration). |

Still need help? [Remove sensitive details](data-and-privacy.md#report-a-problem) before contacting your site admin.

---

For maintainers · [Develop from source](development.md) · [Package builds and releases](../../Deploy/README.en.md)

Community · [License](../../README.en.md#license-and-contributions) · [Third-party notices](../../THIRD_PARTY_NOTICES.md) · [Contribute](../../CONTRIBUTING.md#contributing-in-english) · [Report a security issue privately](../../SECURITY.md#report-a-security-issue)
