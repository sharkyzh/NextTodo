# Install and maintain NextTodo on Windows x64

This guide ships with the Windows ZIP. Use a full package for a new site. For an existing site, start with [Backup and recovery](#backup-and-recovery), then choose [manual upgrades](#manual-upgrades) or [online updates in Administration](#online-updates-in-administration). If you connect AI clients, also run the [MCP connection checks](#mcp-connection-checks).

## First installation

> The backend generates a one-time admin setup code on the server when it creates the database. **Restrict access to the site and the database directory before starting the backend.** Open the site to users only after you set the password and verify sign-in. Existing sites keep their accounts and passwords.

### Prepare the server and verify the package

- Install the ASP.NET Core 11 x64 runtime. Run `dotnet --list-runtimes` and check for `Microsoft.AspNetCore.App 11.x`. The full package runs without the SDK, Node.js, or Git.
- Prepare a domain, a valid HTTPS certificate, and IIS. Install URL Rewrite 2.0 and Application Request Routing (ARR). Enable the ARR proxy at the IIS server level.
- Get `*-windows-x64.zip` and the matching `.zip.sha256` file from the same trusted release. Run the following PowerShell commands in a download directory containing only one Windows ZIP.

```powershell
$zip = @(Get-ChildItem -File -Filter "*-windows-x64.zip")
if ($zip.Count -ne 1) { throw "Expected one Windows ZIP" }
$package = $zip[0].FullName
$checksum = Get-Content -LiteralPath "$package.sha256" -Raw -ErrorAction Stop
$hash = (Get-FileHash -LiteralPath $package -Algorithm SHA256 -ErrorAction Stop).Hash
if ($checksum.Trim() -ne "$hash  $($zip[0].Name)") { throw "Check ZIP name and SHA256" }
Write-Output "ZIP verified"
```

Continue only after you see `ZIP verified`. If verification fails, check the source, filename, and version. Extract the ZIP into a new `C:\tools\NextTodo` directory. The root should contain `backend`, `frontend`, `Deploy`, and `version.json`. Confirm that `manifest.env` contains `TARGET=windows-x64` and `COMPONENT=All`. A single-component package cannot install a complete site.

### Configure the backend

1. Create `data` and `data\attachments` under the installation root. For a new installation only, copy `appsettings.Production.json.example` from the root to `backend\appsettings.Production.json`.
2. Replace the example in `Cors.AllowedOrigins` with the actual frontend origin, such as `https://todo.example.com`. Include a nonstandard port if needed. Omit the path and trailing slash. Keep `Seed.EnableDemoData` set to `false`.
3. Check that `ConnectionStrings.Default` is `Data Source=C:/tools/NextTodo/data/nexttodo.db` and `Attachments.RootPath` is `C:/tools/NextTodo/data/attachments`. If you use a separate data drive, enter its absolute paths and back it up separately.
4. Run the backend under a dedicated low-privilege account. Grant read access to the program and configuration, and read/write access to the data directory. Restrict other accounts’ access to data and keys. Persist `ASPNETCORE_ENVIRONMENT=Production` and `Jwt__SigningKey` in the environment of the **actual backend process**. For a new installation, use a password manager to generate at least 32 secure random bytes. For example, encode 32 random bytes as 64 hexadecimal characters. Keep the key out of command history, web directories, and installation packages. Keep the original key for an existing site.

### Choose how to host the backend

| Goal | Steps |
| --- | --- |
| Check that the backend starts | Open a terminal with the environment above, go to `C:\tools\NextTodo\backend`, and run `dotnet NextTodo.Api.dll --urls http://127.0.0.1:15180`. Closing the terminal stops the service. |
| Use the bundled upgrade scripts or online updates | Register a Windows service named `NextTodo.Api` with a trusted service manager such as NSSM. Use the absolute path to the x64 `dotnet.exe`, set the working directory to `C:\tools\NextTodo\backend`, and set the arguments to `NextTodo.Api.dll --urls http://127.0.0.1:15180`. Configure the service account, environment variables, and automatic startup, then start the service. |
| Host the backend in IIS | Install the .NET 11 Hosting Bundle. Create a separate site pointing to `backend` and bind it to `127.0.0.1:15180`. Follow the manual package replacement instructions when upgrading. |

The ZIP does not include a service manager. Installing the updater does not register the API service. Stop the original process before switching hosts so two instances cannot write to the same database. Verify that the account you will use in production can persist Data Protection keys.

On the server, run `Invoke-RestMethod -Uri "http://127.0.0.1:15180/api/health"`. Check that `status` is `ok` and `version` matches `version.json` in the ZIP. If this fails, check the runtime, working directory, signing key, and data directory permissions.

### Configure the frontend and HTTPS

1. Set the physical path of the IIS HTTPS site to `C:\tools\NextTodo\frontend`. Grant the frontend site account only the read access it needs. Never publish the installation root or the data directory.
2. Keep `frontend\web.config`. It forwards `/api` and OAuth discovery requests to the local backend and falls back to `index.html` for frontend routes. Set the request body limit on every reverse proxy to at least 11,000,000 bytes to accommodate a 10 MB attachment.
3. From the restricted network, open `/api/health` on your actual HTTPS domain. You should see the same JSON as on the server. If you get HTML or a proxy error, check URL Rewrite, the ARR proxy setting, the backend address, and rule order.

### First sign-in and verification

1. On the server, use a trusted administrator account to open `C:\tools\NextTodo\data\nexttodo.db.admin-init.txt`. For a custom database path, append `.admin-init.txt` to the full SQLite filename. The file inherits permissions from the database directory. Check that only the backend service and authorized administrators can read it. Keep it out of the site, logs, and support tickets.
2. Open the sign-in page over HTTPS. Choose **Reset password → Set up the admin password**. Enter a new password of 8–128 characters and the 32-character hexadecimal **Admin setup code** from the file. Select **Set up the admin password**. The password must differ from the code even when you ignore letter case.
3. Sign in as `admin` with the new password. Open and refresh `/admin`. Check registration, approval requirements, team quotas, and attachment limits. Select **Closed** for registration if you are not accepting new users.
4. Create a task with no sensitive content in a test workspace and upload a small attachment. Restart the backend, sign in again, and verify that the task is still there and the attachment downloads. Check the frontend version in **About NextTodo** and the backend version at `/api/health`.
5. Review the backup checklist below before opening the site. If you see an empty workspace or existing data appears to be missing, stop writes and check the actual database path. Do not reinitialize the site.

**Missing setup code?** Check which database the service uses and who can read the file. An unused code has no time limit. Successful setup invalidates it immediately, and the backend tries to remove the original file if its contents are unchanged. Restarting does not issue another code. Upgrading an existing database does not add a missing admin account. If a file with the same name blocks first-time database creation, verify its owner and purpose, move it somewhere secure, and retry. If you lost an unused code, keep the site isolated and look for a protected copy that matches the database. Do not delete the database or try an email reset.

## Backup and recovery

### Save a complete recovery point before upgrading

Ask members to pause work, turn off daily updates, and make sure no upgrade is running. Restrict external access and stop the backend service or IIS backend application pool. Back up the following items together at the same point in time to a separate, protected location.

| Item | What to check |
| --- | --- |
| Database and attachments | Check the effective absolute paths, including environment overrides. Save the SQLite database, any remaining WAL and companion files, and the entire attachment directory, including the hidden `.nexttodo-store` file. |
| Application and configuration | Keep the old frontend and backend, production settings, both `web.config` files, service account details, environment settings, IIS bindings, and proxy rules. Store the JWT signing key separately and securely. |
| Data Protection key ring | Locate the keys under the backend’s actual identity. With a user profile, they are often in `%LOCALAPPDATA%\ASP.NET\DataProtection-Keys`. IIS may use the registry. Check what Windows Data Protection (DPAPI) requires for decryption. Copying key files alone may leave them unreadable on another computer or under another account. |

**The upgrade script backs up a limited set of directories.** A full upgrade archives `backend`, `data`, and `frontend` under `backups` in the installation root. It keeps up to three of the newest ZIPs that match its naming rules. A frontend-only upgrade with the backend running backs up only the frontend. Account separately for external drives, environment variables, the system key ring, and the updater. Leave enough space for temporary copies, ZIPs, and rollback.

### Restore a site or move servers

1. Verify the backup in isolation. Block outbound traffic to real recipients, bots, and webhooks. Never connect a test instance to the production database or attachment directory.
2. Stop the target backend and preserve the failed installation for diagnosis. Restore the program, configuration, database, attachments, and keys from one recovery point. On a new server, recheck the domain, absolute paths, service identity, read/write permissions, proxy settings, and key decryption.
3. Start one backend instance and check its version. Sign in with an existing account. Check older tasks, attachments, and services that use encrypted credentials. If the attachment identifiers do not match, check the database and attachment directory pairing. Keep the original identifier file.
4. Resume writes only after checking data integrity. Assess the impact first. Rolling back loses changes since the backup. Older software cannot open a database upgraded to a newer, unsupported schema.

## Manual upgrades

Read the target release’s upgrade notes and complete the backup above. Verify the ZIP as for a first installation and extract it into a separate directory to keep the running site intact.

**First upgrade to a version with the documentation center.** Use the upgrade script from the new package. Older updaters skip `frontend\help\index.html`. For an online upgrade, first [update the installed worker and its scripts](#online-updates-in-administration). After upgrading, open `/help/` and search for “Import and export”. If only `/help/index.html` works, check the default document settings in IIS.

**If you use the standard directory and Windows service**, open an elevated Windows PowerShell session at the root of the newly extracted package. Replace the example path with the actual verified ZIP path. Preview the upgrade first.

```powershell
$package = "D:\Downloads\nexttodo-windows-x64.zip"
.\Deploy\upgrade.ps1 -PackagePath $package -WhatIf
```

Confirm the target is `C:\tools\NextTodo`, the service is `NextTodo.Api`, and the backup covers the intended directories. The installation must already contain `backend\appsettings.Production.json`, `frontend\web.config`, and a `data` directory. The script rejects backup directories containing junctions or symbolic links. Once the maintenance window begins, run the upgrade from the same session.

```powershell
.\Deploy\upgrade.ps1 -PackagePath $package
```

The script keeps server settings and both `web.config` files. It starts the backend after upgrading even if the service was previously stopped. When you see `NextTodo upgrade succeeded.`, check for changes in the new configuration and repeat the verification steps. Maintain the updater separately.

**If you use custom paths or host the backend in IIS**, keep the site stopped. Deploy the new frontend and backend in separate directories and keep the old programs. Transfer your production configuration and merge the new proxy rules. Check the service or site paths, data locations, runtime identity, and keys before starting. If verification fails, restore the full recovery point.

**If the upgrade fails**, the script attempts to restore the backed-up directories and the prior service state. Check the service, version, actual data directory, and `backups\failed-<timestamp>`. If you see `Recovery failed` or keep data outside the installation, leave the site isolated. Verify that the program and data versions match before restoring. Avoid repeated retries.

## Online updates in Administration

Only site administrators can open `/admin/updates`. Online updates require the standard installation directory, Windows service, and health endpoint described above, plus Windows PowerShell 5.1. Allow the updater account to reach `api.github.com`, `github.com`, and the hosts serving GitHub release assets.

### Install the updater

1. Create `updater\inbox` and `backups` under the installation root. Use a dedicated non-administrator account that can log on as a batch job. Grant it permission to create and restore directories in the installation root, modify `backend`, `frontend`, `data`, `backups`, and `updater`, and query, enumerate dependencies, stop, and start the `NextTodo.Api` service.
2. Within the updater directory, the API account needs read access to `state.json` and `worker.lock` and modify access to `inbox`. Check inherited permissions. Prevent the web process and unrelated accounts from modifying updater scripts, state, downloads, or backups. The installation script does not grant permissions.
3. From the extracted root of the verified full ZIP, run the following command in an elevated Windows PowerShell session. Supply the updater account’s credentials.

```powershell
.\Deploy\install-update-worker.ps1 -Credential (Get-Credential)
```

The installer copies the two scripts, registers the `NextTodo Update Worker` scheduled task to run at startup, and starts it. On a personal computer where updates only need to run during a signed-in session, you can instead run `.\Deploy\install-update-worker.ps1 -CurrentUser` from a regular terminal. Grant the same file and service permissions. The updater goes offline when you sign out. Choose one method and leave **Run with highest privileges** unchecked.

**Verify the installation.** Run `.\Deploy\install-update-worker.ps1 -CheckOnly` from the extracted root. Open `/admin/updates` to confirm you can check for updates. The command can only verify access for the account that runs it. If the page still shows the updater as offline, check the API account’s permissions and confirm that `Updates:Directory` points to the actual `updater` directory.

### Choose a release channel and maintenance window

- The default Stable channel checks GitHub Latest. Beta checks Beta prereleases. Switching saves the channel and checks again. If enabled, daily updates follow the new channel. Switching back to Stable does not force a downgrade. The updater skips older candidates and releases that do not include the installed commit.
- Before a manual installation, confirm the channel, commit, and ZIP SHA256. Confirm again if the package changes. The updater invokes only the installed upgrade script.
- Daily updates are off by default. When enabled, the updater checks during the 03:00 minute in the server’s local time. It skips missed checks. Schedule a maintenance window that avoids manual upgrades and backups. Leave daily updates off if external directories require manual backups.

### Update the scripts separately and troubleshoot

Upgrading the site leaves the installed updater unchanged. Wait until the scheduled task is idle, stop it, and back up the old scripts. Copy both `update-worker.ps1` and `upgrade.ps1` from the new package’s `Deploy` directory into the installed `updater` directory. Preserve permissions, `inbox`, and `state.json`. Restart the task and verify the channel, daily update setting, and connection. You do not need to register the task again.

| Symptom | What to do |
| --- | --- |
| GitHub rate limit | Anonymous requests share a quota per public IP address. If the page shows a reset time, it uses the browser’s local time. Wait for the countdown to finish before checking again or switching channels. |
| Access denied | Check the updater account’s proxy and permissions. Look in **Recent activity** for the reason the check failed. For request paths, HTTP status, and rate limit details, see `updater\worker.log`. Older records may show only a general message. |
| Missing progress or diagnostic details | Update both scripts as described above and restart the task. The download percentage tracks only the ZIP transfer. The page tries to reconnect while the backend restarts. |

## MCP connection checks

Configure this only if external AI clients need access. Personal access tokens work directly in production. To enable browser authorization with OAuth, set `Mcp__PublicOrigin=https://todo.example.com` on the backend. Use your actual HTTPS origin, including any nonstandard port, without a path or trailing slash. Restart the backend.

1. For an existing site, inspect the installed `frontend\web.config` and merge the new `NextTodo API` and `Prevent framing MCP consent` rules. Keep custom destinations and access restrictions. Preserve `Authorization`, `Origin`, and the `WWW-Authenticate` header on 401 responses. Never log tokens or cache authorization responses.
2. With OAuth enabled, visit `/.well-known/oauth-protected-resource/api/mcp` and `/.well-known/oauth-protected-resource`. Both should return JSON with the full HTTPS service URL ending in `/api/mcp` as `resource`. The `issuer` at `/.well-known/oauth-authorization-server` must match the public origin. Proxy `/api/mcp-oauth/` endpoints to the API. The frontend authorization page at `/mcp/authorize` should include `Content-Security-Policy: frame-ancestors 'none'`.
3. Use a short-lived read-only token or OAuth grant in an approved, isolated workspace. Copy the service address from **Settings → MCP access tokens**. Call `nexttodo_list_workspaces` in a Streamable HTTP client. It should return only the authorized workspace. Revoke the grant after the test. For a 403 response, check maintenance mode and whether the client’s `Origin` is trusted.
