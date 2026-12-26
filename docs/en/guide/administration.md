# Administration

[Help center](../README.md) · [Team collaboration](workspaces.md) · [Notifications](notifications.md) · [Deployment](../../../README.en.md#deployment)

## First sign-in

**New site.** The person who deployed the site can [retrieve the one-time admin setup code](../configuration.md#administrator-setup) directly on the server. On the sign-in page, choose **Reset password → Set up the admin password**. Enter the 32-character hexadecimal code and a new password, then select **Set up the admin password**. Once setup succeeds, sign in as `admin` with the new password. This process works without an email service.

![Admin setup code and new password fields on the Set up the admin password screen](../../assets/en/admin-setup.png)

**Existing site.** Sign in with an existing account that has a site role. Upgrades preserve passwords and do not issue a new setup code. To designate additional administrators, follow the [deployment configuration guide](../configuration.md#administrator-setup).

Open **Administration** from your account menu or go to `/admin` on your site. Before opening a new site to users, check registration, team quotas, attachment storage and email. If your team uses direct messages on other platforms, configure the notification services last and verify delivery with your own account.

## Site roles

| Role | Permissions |
| --- | --- |
| Administrator (`root`) | Configure site policies and services, assign site roles, review applications, manage accounts and teams, and use Administration during maintenance |
| Operator (`operator`) | Review applications and manage regular accounts, teams and quotas. Operators cannot configure site-wide notification apps or email |
| Auditor (`auditor`) | Read permitted information such as application notes, email addresses, usage and activity records. Auditors cannot view or test notification apps |

The built-in administrator and accounts designated in the [site configuration](../configuration.md#administrator-setup) have the Administrator role. An administrator can grant or remove the Operator and Auditor roles in **Users**. After a change, the affected user needs to sign in again.

Administration does not display the contents of tasks or attachments. To manage a workspace’s members, projects, tags or group notifications, open [Team settings](workspaces.md) as an administrator of that workspace.

## Registration options

In **Administration → Settings → Registration**, choose a mode and save. Refresh any sign-in page that was already open to see the new options. The server checks the rules in effect when a user submits the form.

| Goal | Registration mode | How new users get started |
| --- | --- | --- |
| Let people apply on their own | Open | For a self-registration, activation creates a first workspace and uses one team creation slot. With a creation limit of zero, the user can only join existing teams |
| Accept invited members only | Invitation only | A valid team invite code is required. Activation adds the user to that team as a regular member without creating an extra workspace |
| Stop accepting new accounts | Closed | Even a valid invitation cannot create a new account. Existing users can still join teams with valid codes |

For invited registrations, check **Allow invitations for new accounts** under **Invitations** and **Allow this team to invite new users** for the target team. Turn on **Review applications** for manual approval. You can also choose **Skip review for invited users**.

### Review applications

Open **Applications** to check the registration source, email, application note and target team. Choose **Approve** or **Reject**. Pending applicants cannot sign in. If you allow rejected users to reapply, they can submit another application using their original email and password.

Review up to 100 applications at a time. Approval rechecks invitation codes, team capacity and quotas. If any application fails these checks, the whole batch is rolled back. Resolve expired invitations or capacity issues before trying again.

### Restore account access

An administrator can open a regular account under **Users** and choose **Email a reset code** or **Set new password**. Email requires SMTP. A reset code works once and expires after 15 minutes. If SMTP is unavailable, set a temporary password directly, share it through a secure channel and ask the user to change it after signing in. Resetting a password invalidates previous sessions.

The built-in `admin` account cannot use the email reset flow for regular users. **Set up the admin password** is available for initial setup only and cannot recover a password after setup.

### Permanently delete a user

If a member is leaving one team, [hand over their work](workspaces.md#hand-over-work-before-a-member-leaves) and remove them from that workspace. Account deletion affects the entire site. First check [which records will remain](../data-and-privacy.md#what-happens-to-your-data).

Only an administrator (`root`) can permanently delete another account, and the target cannot be a root account. In **Administration → Users**, open the user, select **Permanently delete user** at the bottom of the details, verify the email address and confirm. For a temporary suspension, choose **Disable**.

If the user owns exactly one team, you can delete it with the account when the user is its only member and it has no projects, tasks (including Trash), tags, views, templates, push channels or pending applications to join. The same rules apply to teams created at registration and teams created manually. Check the team name in the confirmation dialog before proceeding.

Otherwise, transfer ownership first. If the user is the only administrator of a team you are keeping, appoint another administrator. You cannot delete an account while any project or task created by that user still exists, including tasks in Trash, even if the user has left the team.

**Deletion is permanent.** Previous sessions end immediately. The same email can be used to apply again under the current registration rules. NextTodo removes team memberships, personal notifications, connected push accounts, views and templates (including shared ones), and unassigns the user’s tasks. Comments, attachments, invitation usage records and activity logs remain. Existing comments show **Deleted user** as the author.

## Teams and quotas

- **Team quotas.** Under **Settings → Team quotas**, set default limits for creating teams, joining teams and members per team. Set exceptions under **Users** or **Teams**. By default, each user can own up to three teams and join any number of other teams. Use `-1` for unlimited or leave a custom limit blank to inherit the site default. Lower limits affect future actions. Existing members, teams and attachments remain.
- **Invitations.** New codes have unlimited uses and no expiration by default. Changes to the site-wide lifetime and usage limit apply to newly generated codes. For a single-use invitation, set **Maximum uses** to 1 and generate a new code. After revoking a code, generate a replacement in Administration. A team administrator can then copy it from **Team settings**.
- **Ownership transfer.** The recipient must be an active team member with an available team creation slot. They become a workspace administrator. The previous owner keeps their existing workspace role.
- **Attachment storage.** NextTodo uses decimal MB and caps files at 10 MB each. Files count toward the uploader’s usage. Older files without an uploader count toward the task creator’s usage. For upload failures, check the file size, user quota, team quota, site quota and [reverse proxy request limit](../configuration.md#attachment-storage-and-backups), in that order. Attachments in Trash still use storage.

## Email and notifications

In **Administration → Settings → Services**, choose the service for the messages you need.

| Purpose | Setup | Verify |
| --- | --- | --- |
| Review decisions | Configure **Email service**, then enable **Email review decisions** under **Registration** | Check the inbox and **Activity**. A delivery failure logs `mail.failed` and leaves the decision in effect |
| Password resets | Configure **Email service** and request a reset from the user’s details | Confirm that the user received the code |
| Task reminders | Configure **Email service**. Each recipient enables email in the task details | Check the reminder time, assignee and email option |
| Direct messages | [Enable direct messaging](notifications.md#enable-direct-messaging) in **Notification services** | Test the saved connection, then verify delivery through a personal channel |
| Project group messages | A workspace administrator configures [Team push](notifications.md#set-up-group-notifications) | Check the projects and subscriptions, then send a test to an approved group |

The mail server must support STARTTLS. Enter the server, port, sender email and required credentials. Save, then send a test to an address you have permission to use. If an SMTP password is already saved, leaving the password field blank keeps it. See [SMTP settings](../configuration.md#quotas-invitations-and-notifications) for the environment variables.

## Notices, diagnostics and updates

- In **Notices**, set the sign-in notice, workspace banner and pop-up separately. A pop-up appears once per account in the current browser for each version of its content.
- **Overview** groups new users and tasks from the last 30 days by UTC date, counting records that still exist. **Dashboard** uses the browser’s local date. Time boundaries and scope can both affect the totals.
- Filter **Activity** by time and actor to investigate failed review emails, permission changes or changes to site settings.
- **Diagnostics** shows the version, uptime, database usage and attachment usage. The latest backup time comes from a marker file maintained by an external backup job. Notify teams before enabling maintenance mode. Only administrators can access the site during maintenance.
- To use **System updates** on Windows, [configure the updater](../../../Deploy/DEPLOY-WINDOWS.en.md) first. Linux requires [manual upgrades and rollback](../../../Deploy/linux/DEPLOY-LINUX.en.md). Back up the database, attachments, configuration and keys together at the same point in time before upgrading.
