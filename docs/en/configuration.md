# Production configuration

[Help center](README.md) · [Install on Windows](../../Deploy/DEPLOY-WINDOWS.en.md) · [Install on Linux](../../Deploy/linux/DEPLOY-LINUX.en.md) · [Backup and recovery](operations.md)

Use this guide to check the settings your backend actually uses. For a new site, follow the installation guide for your platform first. On an existing site, preserve the current paths, configuration, and keys. Never overwrite production settings with sample files. This guide uses environment variable names. In configuration files, use the corresponding nested sections and keys. Restart the affected service after changing its environment. For containers, follow the deployment guide to recreate the container.

## First deployment checklist

| Setting | What to check |
| --- | --- |
| `ASPNETCORE_ENVIRONMENT`, `Seed__EnableDemoData` | Set the environment to `Production` and demo data to `false`. Restrict access to the people installing the site. |
| `Jwt__SigningKey` | Generate a dedicated random key of at least 32 bytes. Store it securely in the service environment and back it up. Never use a development key. |
| `Cors__AllowedOrigins__0` | Enter the HTTPS origin users open in their browser, such as `https://todo.example.com`. Include any nonstandard port. Omit the path and trailing slash. Production sign-in requires HTTPS. |
| `ConnectionStrings__Default`, `Attachments__RootPath` | Use persistent storage for the SQLite database and attachment directory. The Windows example for new installations uses `C:/tools/NextTodo/data/nexttodo.db` and `C:/tools/NextTodo/data/attachments`. For Linux, see the [installation paths](../../Deploy/linux/DEPLOY-LINUX.en.md#first-installation). |
| Data Protection keys | Check that the actual service account can persist and decrypt the key ring. Preserve both the application identifier and key ring during upgrades so the backend can still read saved credentials for services such as push notifications. |
| Reverse proxy | Serve only the frontend from the site root. Forward `/api` to the backend and use `index.html` as the fallback for frontend routes. Check that reloading `/admin` works and that `/api/health` returns JSON. |

## Administrator setup

**New site.** When the backend creates a database on disk for the first time, it generates a one-time setup code for the built-in `admin` account. You can leave registration and demo data disabled and skip email configuration. Keep the site isolated until you have set the password and verified sign-in.

1. On the server, find the actual SQLite database file and append `.admin-init.txt` to its full path. For example, look for `site.db.admin-init.txt` alongside `site.db`. Restrict read access to the backend service and authorized administrators. Keep the file out of the web root, logs, and source control.
2. Open the sign-in page over HTTPS. Choose **Reset password → Set up the admin password**. Enter a new password of 8–128 characters and the 32-character hexadecimal **Admin setup code** from the file. Select **Set up the admin password**. The password must differ from the code even when you ignore letter case.
3. Sign in as `admin` with the new password. Open `/admin` to check registration and invitation policies. Successful setup invalidates the code immediately. The backend tries to remove the original file if its contents are unchanged. Protect any remaining copies as sensitive credentials.

| Installation | Default setup file | Read access |
| --- | --- | --- |
| [Windows](../../Deploy/DEPLOY-WINDOWS.en.md#first-sign-in-and-verification) | `C:\tools\NextTodo\data\nexttodo.db.admin-init.txt` | The file inherits the data directory’s access control list. Check inherited permissions before startup. |
| [Linux or Docker Compose](../../Deploy/linux/DEPLOY-LINUX.en.md#first-sign-in-and-verification) | `/var/lib/nexttodo/nexttodo.db.admin-init.txt` | The backend creates the file with mode `0600`. For containers, check the host mount and user mapping. |

**An unused code has no time limit. Restarting the backend does not issue another code.** Moving the file does not revoke the code. If a file with the same name already exists when the backend first creates the database, startup stops. Check the database path and file ownership, move the conflicting file to a restricted location, and retry. If you lose the code, check the path, service identity, and protected copies. If you cannot recover it, keep the site isolated, preserve the data, and contact the person responsible for deployment. Do not delete and recreate the database or try an email reset.

**Existing site.** Keep using your current accounts and passwords. Upgrading does not create a missing built-in account, issue another code, or reset a password. If an older site still uses its initial password, restrict access, sign in, and change it immediately in your personal settings. Verify the identity and permissions of anyone you want to designate as an additional administrator.

Set the backend environment variable `SystemAdmin__UserIds__0` to the GUID of an existing account. For additional accounts, continue with `__1`, `__2`, and so on. You can also add the GUIDs to the `SystemAdmin.UserIds` array in `appsettings.Production.json`. To find your own GUID after signing in, read `user.id` in the response to a same-origin `GET /api/auth/me` request. Restart the backend after changing the administrator configuration. Refresh the page and select **Administration** from your account menu or open `/admin`. Configure static hosting to fall back to `index.html` for that route.

Site roles are independent of workspace roles. For Administrator, Operator, and Auditor permissions, application reviews, password resets, and team management, see [Administration](guide/administration.md).

## Registration and approval

Registration requires an email address, username, display name, and password. Usernames must be unique across the site. They are 2–32 characters long and may contain common Chinese characters, English letters, digits, underscores, and hyphens. English letters are case-insensitive. The username `admin` is reserved. Multiple users may have the same display name, and changing it has no effect on sign-in. Password resets by email still require an email address.

Before the first time you save these settings in Administration, `Registration__Mode` accepts `Open` (default), `InviteOnly`, or `Disabled`. The default for `Registration__ReviewRequired` is `true`. You can also use the `Registration` section of the backend configuration file. An invalid mode prevents startup. Once you save the policy in Administration, the database settings take precedence and apply immediately. See [Registration options](guide/administration.md#registration-options) for joining and approval workflows.

## Quotas, invitations, and notifications

- See [Teams and quotas](guide/administration.md#teams-and-quotas) for team limits, invite codes, and attachment limits. For backup and reverse proxy requirements, see [Attachment storage and backups](#attachment-storage-and-backups).
- To configure email, set `Smtp__Host`, `Smtp__Port` (default 587), `Smtp__From` and, if needed, `Smtp__User` and `Smtp__Password`. The server must support STARTTLS. See [Email and notifications](guide/administration.md#email-and-notifications) to enable review emails, password resets, and task reminders.
- You can point `SystemAdmin__BackupMarker` to a marker file that an external backup job updates only after a successful backup. **Diagnostics** uses the file’s modification time as the latest backup time. Without a marker, NextTodo cannot determine the backup status.

## Third-party notifications

| Role | Where to go | What to configure |
| --- | --- | --- |
| Administrator | Administration → Settings → Services → Notification services | [Site-wide direct messaging apps and connection tests](guide/notifications.md#enable-direct-messaging) |
| Workspace administrator | Team settings → Team push | [Group bots, projects, and event subscriptions](guide/notifications.md#set-up-group-notifications) · [Outbound webhooks, signatures, and private networks](guide/notifications.md#set-up-team-webhooks) |
| Each member | Settings → Notifications → Personal | [Verify your own account and choose what to receive](guide/notifications.md#connect-a-personal-account) |

NextTodo saves personal connections separately for each workspace. Existing manual Telegram direct messages and older group bots can continue to work. To change your personal destination, you need to verify it by direct message. Review the [instructions for migrating existing channels](guide/notifications.md#migrate-legacy-channels) first.

## Optional integrations

To [enable browser-based OAuth for MCP](guide/mcp.md#enable-oauth), set `Mcp__PublicOrigin=https://your-domain.example` and restart the backend. Use the frontend origin users visit, without `/api/mcp`. Update the proxy rules for OAuth discovery as described in the [Windows](../../Deploy/DEPLOY-WINDOWS.en.md#mcp-connection-checks) or [Linux](../../Deploy/linux/DEPLOY-LINUX.en.md#mcp-connection-checks) guide. Personal access tokens remain available in production without this setting.

See [Where data is sent](data-and-privacy.md#where-data-is-sent) for information shared with groups, webhooks, and AI clients. For webhooks on a private network, also check [which destinations are allowed](guide/notifications.md#allow-internal-receivers).

## Attachment storage and backups

By default, the backend saves attachments under `data/attachments/` in its content root, organized by upload date in UTC. SQLite stores the metadata and relative paths. In production, use `Attachments__RootPath` to select a persistent directory outside the application release directory. Relative paths resolve from the application’s content root. Give each database a separate attachment directory and grant the backend read and write access.

If a reverse proxy handles `/api`, set the request body limit to at least 11,000,000 bytes to allow a 10 MB file plus multipart form data.

Back up and restore the SQLite database and the entire attachment directory together at the same point in time. Stop the backend before copying the files, or take a consistent storage snapshot of both. If copying files, include any SQLite WAL file still present alongside the database.

Include `.nexttodo-store` in the attachment directory backup. It holds the identifier that links the directory to its database. The backend refuses to start if the identifiers do not match. On first use, it also refuses to associate a directory containing managed files with a database that has no matching records. Check both paths, restore the matching backup, and keep the original identifier file.

When the database still contains attachment records, startup checks move unreferenced managed files to `.quarantine/<UTC timestamp>/`, preserving their relative paths. A subsequent startup check deletes files only if they remain unreferenced after at least seven days in quarantine. When there are no attachment records, the checks skip both quarantine and deletion.
