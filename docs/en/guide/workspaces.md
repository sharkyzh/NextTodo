# Accounts and teamwork

[Documentation](../README.md) · [Quick start](quick-start.md) · [Tasks and scheduling](tasks.md) · [Notifications](notifications.md) · [Administration](administration.md)

## Choose a workspace or a project

Creating a team in NextTodo gives you a workspace. Your choice of workspace determines who you work with. **All workspace members can see and edit all tasks**, including tasks in **Inbox** that don't belong to a project yet.

| Goal | What to do |
| --- | --- |
| Work with a separate group of people | Create a team and invite only the people involved. |
| Manage a website redesign with your current team | Create a project in the current workspace and add the relevant tasks to it. |
| Flag tasks for review or follow-up across projects | Add tags. A task can have several tags. |
| Focus on your own assignments | [Save a personal view](tasks.md#save-a-filter) or create a personal board. Visibility controls who can open the view or board. The underlying tasks remain visible to the workspace. |

## Join an existing team

**If you have an invitation link**, open it and check the team name. If the site allows registration by invitation, new users can choose **Register and join team**. Once your account is active, you join as a regular member without creating an extra personal workspace. If approval is required, wait for it before signing in. Existing users can select **Back to sign in**, sign in, check the account, and select **Join team**. Signed-in members of the team go straight to the workspace.

**If you have an invite code**, sign in, select **Team settings** in the sidebar, and choose **Join Team** under **Team & Workspaces**. Enter the code. You can also go to **Settings → Workspaces → Join by Invite Code**. On an invitation-only site, new users can enter the code on the registration page. When registration is closed, both invitation links and codes are unavailable for creating accounts.

If a code fails, ask an admin whether the code has been replaced, expired, reached its usage limit, or been disabled. If the team or your account has reached a membership limit, ask a [site administrator to check the quotas](administration.md#teams-and-quotas).

## Invite teammates to a new workspace

1. Select **Team settings** in the sidebar. Under **Team & Workspaces**, choose **Create Team** and enter a name. NextTodo switches to the new workspace and makes you a workspace admin.
2. Open **Team settings** again. Under **Workspace settings**, select **Copy invite link** or copy the code. Share it privately with the people you want to invite.
3. Open **Members** to check who has joined. To share administrative duties, select **Make admin** for a member. Each workspace needs at least one admin.
4. Create projects and tags, add your first task, and choose an assignee in the task details. To send messages to a team chat, [set up group notifications](notifications.md#set-up-group-notifications).

The invitation link and code share an expiration date and usage limit. If either leaks, select **Regenerate invite code** under **Workspace settings** and confirm. Both the old link and the old code stop working. Existing members keep their access. If invitations are disabled, contact a site administrator.

## Who can do what

Your role can vary by workspace. In **Team & Workspaces**, switch teams under **Current workspace** to check your role and the member list. On a phone, choose a section first. Use the back arrow to return to the team menu.

| Action | Who can do it |
| --- | --- |
| Create, edit, and assign tasks, join discussions, and view or download attachments | Any member of this workspace |
| [Import and export standard tasks](transfer.md), including tasks created by other members | Any member of this workspace |
| Upload or delete attachments, delete tasks, and restore tasks from Trash | The task creator or a workspace admin |
| Manage projects and tags, rename the team, and manage invite codes and members | Workspace admins |
| Connect personal notification channels and change personal subscriptions | Each member for their own account, separately in each workspace |
| Manage group bots and choose which projects send notifications | Workspace admins |
| Configure site-wide direct messaging and email services | [System administrators](administration.md#site-roles) |

Owning a team uses one slot in the owner's team creation quota. Promoting a teammate to admin lets them manage members while ownership stays with the original owner. Contact a site administrator to [transfer ownership](administration.md#teams-and-quotas).

Site roles and workspace roles are independent. For example, a system administrator needs the admin role in a workspace to configure its group bot.

## Collaborate on a task

![Task details with subtasks, attachments, notes, and discussion, plus the assignee and schedule on the right](../../assets/en/task-details.png)

- **Hand off work.** Choose an assignee, list acceptance checks as subtasks, and add context, links, and instructions in Markdown notes. A task can have up to 10 attachments. Each file is limited to 10 MB and may have a lower limit depending on site settings and available storage.
- **Ask someone to confirm.** Under **Discussion**, select **@ Mention member** and send your question. Reply directly to a comment to follow up. Open **Activity** to see changes to the assignee, status, priority, and schedule.
- **Share a task.** Select **Copy link** in the details. The recipient must sign in and have workspace access. If the link won't open, check the account, workspace membership, and whether the task still exists.
- **Choose which comments to follow.** Under **Comment notifications**, select **Default**, **Watch comments**, or **Mute mentions too**. The default considers the creator, assignee, and anyone mentioned or replied to. Muting also silences mentions on that task. Admins configure group notifications separately.

## Share views and templates

[Save a filter](tasks.md#save-a-filter) for the **Entire workspace** or save a standard task as a team template. Teammates can use it under **Saved views** or **Templates**. If a new shared item is missing, refresh the page or reopen the workspace.

Only the creator can maintain their shared views and templates. To keep them available, [arrange a handover](#hand-over-work-before-a-member-leaves) before the creator leaves.

## Hand over work before a member leaves

1. **Choose a successor.** If the departing member is the only admin, go to **Team settings → Members** and make another member an admin first. The workspace must keep at least one admin. Arrange an ownership transfer separately if needed.
2. **Reassign open tasks.** Open **All Tasks**, filter by assignee, and reassign the tasks individually or with [bulk actions](tasks.md#save-a-filter). Tasks still assigned to a member become unassigned when you remove that member.
3. **Keep the views, templates, and boards the team uses.** Ask the successor to save their own copies of filters and templates and recreate custom boards with the same columns and card order. When the creator leaves, NextTodo removes their shared items, board layouts, and personal notification channels for this workspace. The tasks on the boards remain.
4. **Remove the member and check the handover.** Regular members should ask a workspace admin to remove them. In **Team settings → Members**, the admin checks the name and email address, selects **Remove member**, and confirms. Admins can leave by selecting **Leave** under **Workspace settings → Leave workspace**. Ask the successor to check tasks, boards, shared items, and any unassigned work.

Removing a member affects only this workspace. Their account remains active. Contact a system administrator to disable the account or [permanently delete a user](administration.md#permanently-delete-a-user).

## Personal settings

When you're signed in, your language, display mode, color theme, Liquid Glass effect, and layout preferences sync with your account. Allow desktop notifications separately in each browser. You can choose different personal notification subscriptions for each workspace.

| Settings page | What you can change |
| --- | --- |
| **Profile** | Check your username and change your display name, avatar color, or password. Display names can be shared by several people. Changing yours leaves your username unchanged. |
| **Appearance** | Choose Simplified Chinese or English, a light, dark, or system display mode, one of five color themes, and the Liquid Glass effect. |
| **Preferences** | Set the default view, list density, and the position and width of the task details panel. |
| **Notifications** | Manage desktop alerts and the completion sound in this browser and personal notifications for this workspace. |
| **Shortcuts** | Check shortcuts for search, task creation, switching views, and keyboard sorting. |
