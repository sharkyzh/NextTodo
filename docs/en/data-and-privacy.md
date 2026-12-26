# Data and privacy

[Help center](README.md) · [Team collaboration](guide/workspaces.md) · [Administration](guide/administration.md) · [Backups and recovery](operations.md)

**Check your workspace before creating a task.** Even if you use a personal board to view a team task, other workspace members can still find it in the task list. To keep different clients’ or teams’ work separate, use separate workspaces and check the membership of each one.

## Who can see what

| Content | Access and permissions |
| --- | --- |
| Tasks, notes, subtasks and discussions | Workspace members can view and edit tasks and join discussions. Assigning a task to yourself, putting it in the Inbox or adding a tag does not limit other members’ access. Anyone following a task link still needs to sign in and have access to the workspace |
| Task attachments | Members who can view the task can download its files. Only the task creator or a workspace administrator can upload or delete attachments |
| Personal and shared views | Saving a view in one browser, syncing it to your account or sharing it with the team determines who can use those view settings. Editing a task in a view changes the same task for everyone |
| Site administration | Depending on their role, site staff can see accounts, email addresses, applications, quotas and activity records. The administration interface does not show task or attachment contents. Site roles and [workspace roles](guide/workspaces.md#who-can-do-what) are granted separately |

The organization running the site manages its storage. SQLite holds accounts, tasks and attachment metadata. The files themselves are in the configured attachment directory. Anyone with direct access to server files or backups may be able to read this data. The operator should restrict access to databases, attachments, configuration, keys, logs and backups, define how long to keep logs and backups, and tell members whom to contact.

## What happens to your data

| Action | Effect | What to check |
| --- | --- | --- |
| Archive a task | The task remains available under **Archived**. Tasks are archived automatically 30 days after completion | Use archive to tidy up the list while keeping the task |
| Delete a task | The task moves to **Trash**. Attachments still count toward storage quotas. The task creator or a workspace administrator can restore it within 30 days. After that, recovery from Trash is unavailable | After [restoring a task](guide/tasks.md#archive-and-restore-tasks), check that its project and assignee are still available |
| Delete an attachment separately | The file is removed from the task. The 30-day recovery period for tasks does not apply | Check whether team policy requires you to keep a copy before deletion |
| Remove a workspace member | The member loses access. Tasks assigned to them become unassigned. Their personal push channels and the shared views and templates they created in that workspace are removed | Follow the [handover checklist](guide/workspaces.md#hand-over-work-before-a-member-leaves). Reassign tasks, have a successor save shared items the team still needs, and keep at least one administrator |
| Permanently delete an account | Previous sessions end. Comments, attachments, invitation usage records and activity logs remain. Existing comments show **Deleted user** as the author | Disable the account for temporary suspensions. Before permanent deletion, review team ownership, administrators and remaining projects and tasks. See [deletion requirements](guide/administration.md#permanently-delete-a-user) |

Deleting data on the site cannot retrieve downloaded files, messages already delivered to external recipients or copies in older backups. Ask the site operator and the relevant service administrators where these copies are stored and how long they are retained.

## Where data is sent

The app loads web fonts from an external service by default. Site configuration, workspace subscriptions and individual authorizations determine which other services receive data. Review team channels before handling sensitive tasks. Team subscriptions can deliver messages even when you turn off your own reminders.

| Feature | Recipients and data | How to control sharing |
| --- | --- | --- |
| Web fonts | The browser may request Inter from Google Fonts as soon as the app opens, even before sign-in. Google can receive the visitor’s IP address and request headers | To use system fonts without external font requests, remove the preconnect and stylesheet links to `fonts.googleapis.com` and `fonts.gstatic.com` from `frontend/index.html`, then rebuild and redeploy the frontend |
| Task reminder email | The mail service and recipient’s inbox receive a prompt to check notifications. The email omits the task title and body. Account review and password reset emails serve separate purposes | The reminder recipient enables email in the task details. After reassignment the new assignee must enable it again |
| Direct messages and group bots | Depending on the [message content](guide/notifications.md#message-content-and-tests), a message can include the event, title, due time, status change, project, assignee and priority. Everyone in the group can read group messages | Start new group channels in **Private** mode. Check group membership, projects and events. Verify your personal connections separately in each workspace |
| Team webhooks | The receiver gets the event type, event ID, timestamp and workspace ID. Depending on the content setting, it may also receive the task ID, title, project and assignee. Payloads exclude task descriptions, comment text and attachments | Administrators should check the [destination, projects and signing secret](guide/notifications.md#set-up-team-webhooks). Even **Private** mode includes the outer event fields |
| MCP and AI clients | Read-only access covers every task you can see in the authorized workspace, including other members’ tasks, notes and subtasks, plus projects and tags. The client may forward this content to its AI providers | Confirm that your team permits sharing and authorize each client separately. Write operations can trigger team notifications. [Revoke access](guide/mcp.md#revoke-access) when finished. Revocation cannot retrieve data already sent |
| Windows online updates | The updater contacts GitHub to check releases and compare commits. Installation also downloads a release manifest and package | The site administrator manages [update channels and automatic updates](operations.md) and reviews network access requirements |

## Import and export

- **For a simple list**, [paste multiple lines](guide/tasks.md#create-your-first-task) into an empty quick-add field, one task per line. Preview the dates, projects and assignees. Discussions, files and history from the original system do not transfer with the text.
- **For structured task data**, select CSV or JSON in **Settings → [Import and export](guide/transfer.md)**. Any current member can export ordinary tasks across the workspace, including tasks outside their own to-do list. The file contains plain-text task titles, notes and times. Check the recipients and store it securely. Exports from **Administration → Activity** contain only administrative records.
- **When importing team data**, the source file stays on your device. After confirmation, the browser sends the validated task fields one task at a time. Members of the destination workspace can see the new tasks. Task creation may trigger group messages or webhooks. Check [what the transfer excludes](guide/transfer.md#what-the-file-contains) and review notification subscriptions before you begin.
- **To move an entire site**, ask the operator to [restore its data and configuration together](operations.md#test-a-restore-or-move-servers). A full backup may include other members’ and workspaces’ data. Never distribute a site backup as a personal task export.

## Report a problem

Contact your site administrator first for account, permission or data issues. Include the frontend and backend versions, your browser, the time and time zone, steps to reproduce, and expected and actual results. Reproduce the issue with sample tasks. Hide names, email addresses, domains and task content in screenshots.

Notify your site operator privately about unauthorized access or exposed credentials right away. For suspected product vulnerabilities, use [GitHub Private Vulnerability Reporting](https://github.com/sharkyzh/NextTodo/security/advisories/new). If the form is unavailable, follow the [security reporting guide](../../SECURITY.md#report-a-security-issue) to contact a maintainer privately. Keep passwords, verification codes, invitations, cookies, access tokens, complete webhook URLs, configuration files and database backups out of public reports, screenshots and logs. If you suspect an MCP credential has leaked, revoke that authorization immediately.
