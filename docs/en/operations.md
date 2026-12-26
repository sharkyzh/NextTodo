# Upgrades, backups, and server migration

[Help center](README.md) · [Windows deployment](../../Deploy/DEPLOY-WINDOWS.en.md) · [Linux deployment](../../Deploy/linux/DEPLOY-LINUX.en.md) · [Data and privacy](data-and-privacy.md)

**Planning an upgrade?** Check that the target release is suitable, then verify your backup. **Site won’t start after an upgrade?** Stop writes, preserve the failed installation, and go to [Verification and rollback](#verification-and-rollback). **Moving to a new server?** Restore the current version on the new server first. Verify the site before scheduling a separate upgrade.

**When restoring or upgrading an existing site**, sign in with your original account and password. An existing database does not generate a new admin setup code. If a new `.admin-init.txt` file appears unexpectedly, stop writes and check whether the backend connected to an empty database. Do not use the new code to replace the original site’s credentials.

## Choose a release and upgrade method

Open **Settings → About NextTodo** to check the frontend version and release notes. For the backend version, open **Administration → Diagnostics** or visit `/api/health` on your site. Record both versions. They may differ if you updated the frontend or backend separately.

| Goal | How to choose |
| --- | --- |
| Everyday use | Prefer the stable release marked **Latest** on [GitHub Releases](https://github.com/sharkyzh/NextTodo/releases). If no stable package is available, the stable channel will not install a beta. |
| Try new features | Choose a prerelease with the suffix `-beta.N`. Use an isolated instance with demo data and make sure outbound notifications are disabled before testing. |
| Return from beta to stable | Check whether the stable release includes the changes in your current beta. If it is behind, wait for a stable release that includes them. For an immediate rollback, you need the application and matching data you saved before switching to beta. |

**Windows.** On sites with [online updates](../../Deploy/DEPLOY-WINDOWS.en.md#online-updates-in-administration) configured, administrators can open **Administration → System updates**. Switching channels checks for releases and leaves the current installation in place. **Daily updates** follows the new channel, so turn it off first if you only want to check availability. The updater skips packages with an older base version, a lower beta number in the same release series, or a history that excludes the current commit.

**Linux.** Both systemd and Docker Compose require [manual upgrades](../../Deploy/linux/DEPLOY-LINUX.en.md#verification-upgrades-and-rollback). Download the full ZIP for the target platform and its matching `.sha256` file. Verify the checksum before extracting into a new directory. If Administration reports that the Windows updater is disconnected, you can ignore that message on Linux.

Before upgrading, read the release notes for the target release and every version you are skipping. Check whether you need to perform either of these steps separately.

- Windows site upgrades preserve the existing `web.config`. Maintain the updater separately. Check the installed `update-worker.ps1` and `upgrade.ps1` against the release notes. Follow the Windows guide when no update job is running.
- If you use browser authorization for MCP, check the discovery routes in [IIS](../../Deploy/DEPLOY-WINDOWS.en.md#mcp-connection-checks) or [Nginx](../../Deploy/linux/DEPLOY-LINUX.en.md#mcp-connection-checks). Linux upgrades replace `site.inc` in the application directory. Save any custom rules so you can merge them afterward.

## Prepare a recoverable backup

Take your first production backup after [setting the administrator password](configuration.md#administrator-setup). An earlier snapshot may contain both an unused admin setup code and the corresponding database. Restoring that snapshot puts the site back into the state where it awaits administrator setup. Protect these copies as sensitive credentials and complete setup in isolation before opening the site.

1. Schedule a maintenance window and ask the team to pause work. Identify the active database connection, attachment directory, key locations, and service account. Block external writes, stop the backend, and check that no other process is writing to the same data. Background jobs can still run in maintenance mode.
2. Save the items below. Record the backup time, time zone, application version, and matching installation package. Keep another copy in separate storage with restricted access so a server failure cannot destroy both copies.
3. [Test a restore](#test-a-restore-or-move-servers) using a copy. If you use online updates on Windows, restart the service after the offline backup so you can use Administration. Keep team writes blocked until verification is complete.

| Item | What to save |
| --- | --- |
| SQLite and attachments | Save the database, any remaining WAL file, and the entire attachment directory at the same point in time. Include the hidden `.nexttodo-store` file that identifies the database paired with the directory. |
| Configuration and keys | Keep the production configuration, JWT signing key from the environment, Data Protection key ring, and everything needed to decrypt it. Check that the service identity can read and decrypt the original keys so email, push, and OAuth credentials remain usable. |
| Runtime environment | Save the matching frontend and backend, service and reverse proxy configuration, actual data paths, and permissions. Record any custom ports, domains, and certificate settings separately. |

**Windows backup scope.** For a full upgrade, the default script backs up `backend`, `data`, and `frontend` under `C:\tools\NextTodo` and keeps the three most recent upgrade backup ZIPs. A frontend-only upgrade while the backend is running backs up only the frontend. If your current site stores data in `D:\NextTodo\data`, back up that directory separately. Also save keys, environment settings, and any other data outside the installation directory. See [Backup and recovery](../../Deploy/DEPLOY-WINDOWS.en.md#backup-and-recovery).

**Linux backup scope.** For a default deployment, save all of `/var/lib/nexttodo` and `/etc/nexttodo`, including hidden files. If you changed `NEXTTODO_DATA_DIR` or `NEXTTODO_ENV_FILE` in Compose, back up the actual data directory and configuration file on the host.

The latest backup time in **Diagnostics** comes from a marker file that an external job updates. Check the contents of the backup and the results of a restore separately.

## Test a restore or move servers

| Scenario | Steps |
| --- | --- |
| Verify a backup | Use an isolated environment, a separate copy of the data, and the original application version. Before starting the backend, block outbound email, push notifications, webhooks, and Telegram polling to avoid sending real messages. Never point the test instance at production directories. |
| Restore on the original server | Preserve the failed installation. Restore the matching application, database, attachments, and configuration in a separate directory. Check paths, service identity, and keys before startup. |
| Move to a new server | Prepare the new runtime environment. Check directory permissions, the service account, key decryption, and proxy rules. Stop the old instance before switching over. Restore the final backup taken after shutdown. Keep the old instance stopped so the two servers cannot process the same jobs. |
| Change the domain during the move | Update the HTTPS certificate, proxy, allowed frontend origin, and any configured `Mcp__PublicOrigin` and `Telegram__SiteUrl` values. Ask users to switch to the new links. Update the server address in MCP clients and [authorize them again](guide/mcp.md#troubleshoot-connections). |

## Verification and rollback

Complete these checks before reopening the site.

- [ ] Visit `https://todo.example.com/api/health` using your domain. Check that `status` is `ok` and the backend version matches `version.json` in the target package. Reload the page and check the frontend version.
- [ ] Sign in with an existing account. Check that the expected workspace, recent tasks, and comments are visible. If the site looks empty, stop writes immediately and check the database path.
- [ ] Download an existing attachment. Use an approved test task to verify uploads, downloads, and read permissions.
- [ ] Review email, push, and authorization settings. Keep outbound traffic blocked during a restore test. At the production switchover, confirm that only the target instance is running, then verify each enabled service with an approved test account.

If startup reports an attachment identifier mismatch, restore the matching database and attachment directory. Keep the original identifier file. If the database version is newer than the application supports, check the application version actually running and the recovery point you selected.

**If you need to roll back**, stop the service and save the logs and current data. If Windows already attempted an automatic rollback, check what it restored first. For a manual rollback, restore the previous application together with the database, attachments, configuration, and keys from the same pre-upgrade backup. Repeat the checklist above. The new version may have upgraded the database, so replacing only the application is unsafe. An older backup cannot recover changes made after it was taken. If writes have already resumed, identify affected records and plan how to reapply those changes before rolling back.
