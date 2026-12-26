# Deploy NextTodo on Linux x64

Download `*-linux-x64.zip` and the matching `.sha256` file from the same GitHub release. Choose [systemd and Nginx](#option-1-systemd-and-nginx) if you already run Nginx and ASP.NET Core, or [Docker Compose](#option-2-docker-compose) if you manage containers. Both use the same ZIP and require an HTTPS endpoint. For an existing site, go to [Verification, upgrades, and rollback](#verification-upgrades-and-rollback).

> The backend generates a one-time admin setup code on the server when it creates the database. **Restrict the site and data directory to trusted installation staff** until you set the password and verify sign-in. Existing sites keep their accounts and passwords.

## First installation

Run these commands in a shell with administrator privileges. Start in a download directory containing only this release’s Linux ZIP and checksum file. Check the release source and version. Confirm that the installation, configuration, and data directories are unused. If you have an existing site, follow the upgrade steps at the end of this guide.

```sh
(
  set -eu
  umask 022
  sha256sum -c nexttodo-*-linux-x64.zip.sha256
  install -d -m 0755 /opt/nexttodo
  mkdir /opt/nexttodo/app
  unzip nexttodo-*-linux-x64.zip -d /opt/nexttodo/app
  install -d -m 0700 /etc/nexttodo
)
```

Stop if verification fails. In the following commands, replace the example origin with your site’s actual HTTPS origin. Include a nonstandard port if needed and omit the trailing slash. Generate a key only for a new installation. Keep your existing configuration on upgrades. Keep the environment file out of the web root and source control.

```sh
(
  set -euC
  umask 077
  key=$(openssl rand -hex 32)
  cat > /etc/nexttodo/nexttodo.env <<EOF
Jwt__SigningKey=$key
Cors__AllowedOrigins__0=https://todo.example.com
ConnectionStrings__Default=Data Source=/var/lib/nexttodo/nexttodo.db
Attachments__RootPath=/var/lib/nexttodo/attachments
Seed__EnableDemoData=false
EOF
)
```

## Option 1. systemd and Nginx

Use this method on x86-64 Linux with glibc. Install the ASP.NET Core 11 runtime and Nginx. Run `dotnet --list-runtimes` and check for `Microsoft.AspNetCore.App 11.x`. If `command -v dotnet` returns a different path from the one in the service file, update `ExecStart`. These commands create a dedicated service account. systemd prepares the persistent directory `/var/lib/nexttodo`.

```sh
cd /opt/nexttodo/app
useradd --system --user-group --home-dir /var/lib/nexttodo --no-create-home --shell /usr/sbin/nologin nexttodo
install -m 0644 nexttodo.service /etc/systemd/system/nexttodo.service
systemctl daemon-reload
systemctl enable --now nexttodo
curl -fsS --retry 10 --retry-delay 2 --retry-connrefused http://127.0.0.1:15180/api/health
```

Add the following lines to the Nginx HTTPS `server` block for your domain. Remove any conflicting default `location /` for that site. Grant Nginx read access to the frontend directory. Never serve the package root as the web root.

```nginx
set $nexttodo_api 127.0.0.1:15180;
include /opt/nexttodo/app/site.inc;
```

Run `nginx -t && systemctl reload nginx`. To inspect backend logs, run `journalctl -u nexttodo -n 100`.

## Option 2. Docker Compose

You need Linux x64, Docker Engine, and Compose v2 or later. Use the supplied `compose.yaml`. The host does not need .NET. The API runs as the unprivileged `app` account in the official ASP.NET 11 image. Its default UID and GID are 1654. For rootless Docker or user remapping, grant read/write access to the data directory using the mapped host IDs.

```sh
cd /opt/nexttodo/app
docker compose pull
install -d -m 0700 -o 1654 -g 1654 /var/lib/nexttodo
docker compose config --quiet
docker compose up -d
curl -fsS --retry 10 --retry-delay 2 --retry-connrefused http://127.0.0.1:15181/api/health
```

Nginx inside the container serves both the frontend and API. The host exposes HTTP only at `127.0.0.1:15181`. Forward your existing HTTPS endpoint to that address. If you use Nginx on the host, add these rules to your domain’s HTTPS `server` block. Test the configuration before reloading it.

```nginx
client_max_body_size 12m;
location / {
    proxy_set_header Host $http_host;
    proxy_pass http://127.0.0.1:15181;
}
```

Use `docker compose logs --tail=100` to diagnose startup issues. The environment file contains secrets. Do not share the full output of `docker compose config`.

## First sign-in and verification

1. From the restricted network, open `https://todo.example.com/api/health` using your own domain. Check that the status is `ok` and the version matches `version.json` in the package.
2. On the server, read `/var/lib/nexttodo/nexttodo.db.admin-init.txt` as the service account or an authorized system administrator. The backend creates the file with mode `0600`. Keep those permissions and keep the code out of the website, logs, and support tickets. With Compose, look in the host’s mounted data directory, especially if you changed `NEXTTODO_DATA_DIR`. For a custom database name, append `.admin-init.txt` to the full SQLite filename.
3. Open the sign-in page over HTTPS. Choose **Reset password → Set up the admin password**. Enter a new password of 8–128 characters and the 32-character hexadecimal **Admin setup code** from the file. Select **Set up the admin password**. The password must differ from the code even when you ignore letter case.
4. Sign in as `admin` with your new password. Open and refresh `/admin`. Check registration, invitation, and approval policies.
5. Create a task in a test workspace and upload a small attachment. Restart the service, sign in again, and download the attachment. Verify that the data persists and check backup paths and permissions before opening the site.

**Missing setup code?** Check the actual database, mount paths, and permissions. An unused code has no time limit. Successful setup invalidates it immediately, and the backend tries to remove the original file if its contents are unchanged. Restarting does not issue another code. Upgrading an existing database does not add a missing admin account. If a file with the same name blocks first-time database creation, verify its owner and purpose, move it somewhere secure, and retry. If you lost an unused code, keep the site isolated and look for a protected copy that matches the database. Do not delete the database or try an email reset.

## MCP connection checks

MCP uses `/api/mcp` on the existing HTTPS endpoint. No extra port is needed. With systemd, Nginx on the host proxies the request through `site.inc`. With Compose, check both the host’s HTTPS proxy and Nginx inside the container, which reads the mounted `site.inc`.

The API rules in the bundled `site.inc` already cover this path. Preserve the original path, `Authorization`, `Accept`, `Content-Type`, and the client’s `Origin` header. Never cache authorization responses, log authorization headers, or pass tokens in URLs.

**Optional OAuth browser authorization.** Add `Mcp__PublicOrigin=https://todo.example.com` to `/etc/nexttodo/nexttodo.env`. Use your actual HTTPS frontend origin, including a nonstandard port if applicable. Omit the path and trailing slash. Restart the systemd service or run `docker compose up -d` in the package directory. Preserve the Data Protection key ring. If you lose the keys, clients will need to register and authorize again. Personal access tokens work without a configured public origin.

- Visit `/.well-known/oauth-protected-resource/api/mcp` and `/.well-known/oauth-protected-resource` on the public domain. Both should return JSON with the full HTTPS service URL ending in `/api/mcp` as `resource`. At `/.well-known/oauth-authorization-server`, check that `issuer` matches the public origin. If the outer proxy blocks hidden directories, allow only these three discovery paths as exceptions and keep existing certificate validation rules.
- Proxy the endpoints under `/api/mcp-oauth/` through the existing API proxy. Preserve `WWW-Authenticate` on 401 responses. The frontend authorization page at `/mcp/authorize` should include `Content-Security-Policy: frame-ancestors 'none'`. This location sets its own response headers. Check any parent `add_header` directives and retain the existing security headers.
- Enter the service address in an MCP client that supports dynamic registration and PKCE S256. Start sign-in and grant read-only access. After verification, revoke the grant under **Settings → MCP access tokens**.

**Personal access tokens and proxy checks**

If a proxy overwrites authorization headers or delays streaming responses, add the following MCP-specific rule to the affected Nginx `server` block. The exact match takes precedence over the existing API rules, so carry over their access controls. This example assumes `site.inc` has access to `$nexttodo_api`. At the outer HTTPS proxy for Compose, use `proxy_pass http://127.0.0.1:15181;` instead.

```nginx
location = /api/mcp {
    proxy_pass http://$nexttodo_api;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header Authorization $http_authorization;
    proxy_buffering off;
    proxy_cache off;
}
```

Run `nginx -t` on the affected Nginx instance and reload only after validation passes. Compose upgrades replace `site.inc` in the application directory. Check your custom rules after each upgrade.

1. Create a short-lived read-only token under **Settings → MCP access tokens**. Connect a Streamable HTTP client to the HTTPS address shown there. Use Bearer authentication to call `nexttodo_list_workspaces`. It should return only the authorized workspace.
2. If the first call returns 401, check the token and header forwarding at every proxy. For 403, check maintenance mode and whether the client’s `Origin` is trusted in `Cors:AllowedOrigins`.
3. Revoke the test token. The same call should now return HTTP 401.

## Verification, upgrades, and rollback

- Open `https://todo.example.com/api/health` using your own domain. Check the status and compare the version with the package’s `version.json`. Sign in over HTTPS, refresh `/admin`, and verify attachment uploads and downloads. Production sign-in cookies require HTTPS.
- Upgrade Linux manually. The Windows updater on the **System updates** page stays offline. Verify the new ZIP and extract it to a fresh directory. Pause writes, then run `systemctl stop nexttodo` or run `docker compose down` from the old package directory. Once the service has stopped, securely back up all of `/var/lib/nexttodo` (SQLite, WAL, attachments, hidden files, and Data Protection keys) and `/etc/nexttodo`.
- Keep the old application directory and put the new directory at `/opt/nexttodo/app`. Preserve the original keys, data directory, and permissions. For systemd, review and update the service file, run `systemctl daemon-reload` and `systemctl start nexttodo`, then retest and reload Nginx. For Docker, run `docker compose up -d` from the new directory. Repeat verification before resuming writes.
- The first startup may upgrade the database. To roll back, stop the service, preserve the failed installation, and restore the old application with all data and configuration from one recovery point. Then restart. Never let two instances write to the same SQLite database and attachment directory at once.
