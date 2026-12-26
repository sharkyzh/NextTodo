# Build and release NextTodo

[简体中文](README.md)

**Installing or upgrading a site?** Follow the [Windows installation guide](DEPLOY-WINDOWS.en.md) or [Linux installation guide](linux/DEPLOY-LINUX.en.md). Each full ZIP includes English and Simplified Chinese guides for its platform at the archive root. Before upgrading an existing site, review [how to choose a version and test a restore](../docs/en/operations.md).

This guide is for maintainers who build packages from source, manage release channels, or maintain the Windows updater. See the [development guide](../docs/en/development.md) for local setup and test commands.

## Software version

Set the base version only in `version.json` at the repository root, for example `{ "version": "1.0.0" }`. Each of the three numbers must be an integer from 0 to 65534. Omit leading zeros, the `v` prefix, prerelease suffixes, and build numbers. The database schema has a separate version.

- `master` uses the base version. Only `Dev` automatically appends `-beta.N`. The last commit that changed `version.json` counts as 1. Each subsequent commit along the first-parent chain adds 1, including a merge as a single commit. Edit this file only to change the base version. Uncommitted version changes preview as `beta.1`. Beta builds require the full commit history. For release builds, check out the appropriate branch and avoid a detached HEAD.
- Run `node Deploy/version.cjs` to preview the current version. **Settings → About NextTodo** shows the build version of the static frontend. The `version` field in `/api/health`, **Diagnostics**, and **System updates** show the running backend version. These versions may differ after a single-component release.
- Online updates check published packages only. A stable release requires a new base version. Local hooks or the release push script tag beta releases automatically. If the same commit produces different versions on different channels, the new version can still be installed. The assembly product version includes the full Git commit ID so you can verify the build’s origin.

## Changelog

Open **Settings → About NextTodo** to browse the changelog bundled with the current build. Filter by all releases, stable releases, or beta releases. The changelog includes every stable release and the 100 most recent beta releases across all base versions. It works without connecting to GitHub. Use the update history in Administration to troubleshoot installations.

The current version appears separately. Category labels show the number of changes in each historical release. The all-releases and beta views group releases by base version. The current series initially shows its three most recent historical releases. Other series start collapsed and show ten releases when expanded. Load up to ten more releases at a time. The stable view lists up to 20 releases at a time without grouping.

From the repository root, run `node Deploy/install-changelog-hook.cjs` once per clone. It installs `post-commit`, `post-merge`, and `pre-push` hooks and sets up branch-specific includes for `.git/nexttodo-Dev.inc` and `.git/nexttodo-master.inc` in the local Git configuration. It can upgrade unmodified earlier NextTodo changelog hooks. The installer stops if it finds custom hooks, a custom hooks directory, or conflicting push settings. You can still use the release script below.

Each commit regenerates `Deploy/dist/changelog.json` and `Deploy/dist/release-notes.md`. Keep both files out of Git. Run `node Deploy/changelog.cjs` to preview them manually. Starting the frontend development server or building the frontend regenerates them as well. Restart a running development server to load a new version.

- On `Dev`, beta numbering follows the first-parent chain. Changes brought in by a merge belong to that merge. Pushing several commits together publishes a package and release notes for the last version only. The in-app changelog retains intermediate versions. Beta packages show abbreviated commit IDs and engineering changes.
- Stable releases include changes since the previous reachable, published stable tag, including unreleased features added before the base version changed. The first release includes all reachable history. CI gets the list of published, non-draft stable releases from GitHub. Local previews use only the stable tags you have fetched. Without those tags, local previews cannot reconstruct the boundaries of past stable releases. Stable packages filter all entries using the public changelog rules and hide abbreviated commit IDs.
- Use `type(scope): summary` for the commit subject, with a Simplified Chinese summary. By default, stable releases include `feat`, `fix`, `perf`, `ui`, `security`, breaking changes marked with `!` or `BREAKING CHANGE:`, and `style` and `refactor` changes scoped to `frontend` or `ui`. Routine documentation, tests, builds, and internal maintenance appear only in beta releases. Identical descriptions within a version appear once.
- To replace the subject, put `Changelog: custom summary` on a separate line in the commit body or use a continuous list as shown below. Use `Changelog: skip` to hide the description. Other body paragraphs stay out of the changelog. Subjects and custom descriptions may become public. Keep sensitive information out of both.

```text
feat(notifications): 支持个人通知

Changelog:
- 支持接收个人任务提醒
- 支持验证通知账号
```

Run `node --test Deploy/changelog.test.cjs` to verify changelogs, hooks, release pushes, and tag checks in temporary Git repositories.

### Stable release notes

Keep the generated categories and entries. Start the release notes with any actions users need to take and link to the guides for **that release**. When upgrading across multiple versions, check the requirements for each intervening release.

| Section | What to verify before publishing |
| --- | --- |
| Highlights | Choose the most important changes. Explain who can use them, where to find them, and whether they are enabled by default. |
| Before upgrading | List the starting versions you tested, downtime requirements, data and configuration compatibility, and any separate Windows updater or reverse proxy changes. |
| Known limitations and rollback | Identify affected platforms, workarounds, required recovery points, and which data might be lost. |
| Downloads and verification | Check both full ZIPs, checksum files, bundled guides, health checks, and version numbers. |

## Automated releases with GitHub Actions

Complete the release checks first. Confirm that your current branch is `Dev` or `master` and that `origin` points to Gitea. With the hooks installed, commits and merges prepare releases locally. On `Dev` they create the corresponding lightweight tag. On `master` a base version change prepares the last commit in the push for a stable release. Only the final version in a batch is pushed. Other branches keep their existing default push settings.

**A plain `git push` can trigger a public release.** Once prepared, the default push includes both the branch and the release tag. Specifying a branch explicitly, as in `git push origin Dev`, bypasses this default. The `pre-push` hook blocks a push if a required tag is missing. Avoid `git push --tags` because it may publish historical versions. A regular push does not guarantee atomicity.

For an atomic push, run the following command from the repository root. It also works if you skipped hook installation, installed the hooks after committing, or need to publish a missing tag for the current version.

```sh
node Deploy/push-release.cjs
```

The script uses the committed version and the current branch tip. It sends the branch and the lightweight tag for this release to Gitea in a single `git push --atomic`, then keeps the tag locally after success. Gitea mirrors branches and tags to [sharkyzh/NextTodo](https://github.com/sharkyzh/NextTodo). GitHub Actions builds packages only when a new version tag appears. GitHub needs no credentials for writing to Gitea.

| Push | Result |
| --- | --- |
| The version value in `version.json` changes on `master` | Publishes `vX.Y.Z` as a stable release marked **Latest** |
| The version value stays the same on `master` | Pushes only the branch, including JSON formatting changes or the initial workflow sync |
| `Dev` has new commits | Publishes `vX.Y.Z-beta.N` for the final commit as a **Pre-release** |
| The remote branch already points to the current commit | The script can publish a missing `Dev` tag. On `master` it can do so only if the current commit sets the version for the first time or changes its value relative to the first parent. |
| The tag already points to the current commit | Skips duplicate publication. The script can recreate a missing local tag. |

1. Enable Actions in the GitHub repository and allow the publishing job to obtain `contents: write`. Check that the Gitea push mirror syncs branches, tags, and `.github/workflows`. Protect both release branches and version tags. Pay particular attention to workflow files.
2. The Windows build job checks out the full history with read-only access. It runs type checks, frontend and backend tests, and offline upgrade tests before running `Deploy/package-release.ps1`. If any check fails, the publishing job cannot start. The frontend test process uses the New York time zone to cover daylight saving transitions.
3. The Ubuntu job verifies both ZIPs against their SHA-256 checksums. It starts Docker Compose from the Linux package with temporary data and checks the API version and frontend routes. Once these checks pass, a separate publishing job uses GitHub’s built-in `GITHUB_TOKEN` to verify the tag and create a [release](https://github.com/sharkyzh/NextTodo/releases). It uploads both full ZIPs, their `.sha256` files, and both manifests. The Windows updater reads `manifest.json`. Linux uses `manifest-linux-x64.json`. Before publishing, make sure the packages contain no server-specific settings, real data, or secrets. Anyone can download release assets from a public repository.
4. Check the result in [Actions](https://github.com/sharkyzh/NextTodo/actions/workflows/release.yml). For the first stable release, bump the base version to an unpublished value and sync it to `master`. If no stable release exists, the stable channel reports that no package is available. It never switches to beta automatically.

### Tag verification and retries

A full Gitea push mirror deletes tags that exist only on GitHub. Keep release tags in Gitea. GitHub verifies the tag, commit, branch membership, and version and rechecks the tag target before publication. When first adopting this workflow, include the updated workflow and scripts in the release commit. Merge them into `master` before using this workflow there.

- The script stops if the branch cannot fast-forward, the tag points to another object, or the server cannot accept atomic pushes. Inspect the remote branch and tags first. Avoid force pushing.
- A failed build leaves its tag in place. For transient failures, rerun the original job in Actions. If a code change is needed, commit the fix and use a new version tag. For a stable release, bump the base version as well.
- An existing release or draft with the same name is never overwritten. Before restoring missing historical tags or drafts, check the original commits and assets individually.

## Build ZIP packages

Use Windows PowerShell 5.1 or PowerShell 7 from the repository root. Version calculation requires Node.js 22 or later and Git. The frontend also requires pnpm 9 or later, and the backend needs the .NET 11 SDK.

```powershell
.\Deploy\build.ps1
.\Deploy\build.ps1 -IncludeLinux
.\Deploy\build.ps1 -Component Frontend -SkipInstall
.\Deploy\build.ps1 -Component Backend -SkipRestore -OutputDirectory ".\artifacts\packages"
```

The default output is `Deploy/dist/nexttodo-v<version>-<timestamp>-windows-x64.zip`. Inside the archive, `version.json` records the full software version. In `manifest.env`, `VERSION` is the software version and `BUILD_ID` is the build timestamp. The script creates files without starting any services.

Every ZIP includes [LICENSE](../LICENSE), [NOTICE](../NOTICE), the [third-party notice index](../THIRD_PARTY_NOTICES.md#third-party-notices), and both sets of third-party terms at its root. Keep the `licenses/` directory when distributing the frontend or standalone help center separately. [Review the notices](../THIRD_PARTY_NOTICES.md#when-dependencies-change) before packaging changes to dependencies or third-party assets.

- `-IncludeLinux` works only with `-Component All`. It reuses the same frontend and backend build to create an additional `*-linux-x64.zip` with the same version and timestamp. The Linux package includes systemd, Nginx, and Compose configuration and omits IIS configuration and Windows upgrade scripts. For GitHub releases, `package-release.ps1` generates separate checksums and manifests.
- `-Component` defaults to `All`. Single-component packages include only the selected component, its supporting files, the manifest, and the Windows guides. Use a full package for a first installation.
- `-Configuration` selects the backend publish configuration, either `Release` (default) or `Debug`. The frontend always uses a Vite production build.
- Use `-SkipInstall` only when dependencies are already installed and the lockfile is unchanged. Use `-SkipRestore` only after restoring .NET dependencies.
- Relative paths for `-OutputDirectory` resolve from the directory where you run the script. `-KeepStaging` preserves the current `staging-<timestamp>/` directory. On failure, intermediate files remain available for troubleshooting.
- Each build uses a new directory, so there is no prompt to clean old directories. The script accepts `-NonInteractive` for Nexus compatibility.

## Upgrade a local installation

If your site is installed at `C:\tools\NextTodo` and uses the `NextTodo.Api` Windows service, double-click `Upgrade.cmd` at the repository root. It first runs `Publish.ps1` to build the frontend and backend using the tools listed above. After a successful build, accept the administrator prompt to upgrade from the newly created `artifacts/publish/<timestamp>/` directory. A failed build leaves the service running and never uses an older package.

After a successful site upgrade, `Upgrade.cmd` runs a read-only check of the updater in its default directory. If the scheduled task is missing, it shows first-time setup instructions. It also reports a stopped task or abnormal status. This check cannot install, start, or overwrite a task or change the site upgrade’s exit code. To check separately without publishing the site again, run `.\Deploy\install-update-worker.ps1 -CheckOnly` from the repository root.

Run `Deploy/upgrade.ps1` directly to skip the build. By default, the script selects the newest timestamp in the names of publish directories under `artifacts/publish/<timestamp>/` and Windows ZIPs under `Deploy/dist/`. It recognizes both older and current ZIP naming formats. Preview the upgrade first, or specify a trusted publish directory or ZIP in an elevated PowerShell session.

```powershell
.\Deploy\upgrade.ps1 -WhatIf
.\Deploy\upgrade.ps1 -PackagePath ".\artifacts\publish\20261217-114408-635"
```

- For packages that include the backend, the script stops the service before backing up `backend` and `data`, including any local database in `backend\data` and attachments in `data\attachments`. If the package includes the frontend, it backs up `frontend` too. A frontend-only upgrade keeps an already running backend online. If the service was stopped, the script also backs up the backend and data and starts the service after upgrading.
- The script preserves the server’s `appsettings*.json` files, both `web.config` files, `nssm.exe`, and logs. It overwrites files individually and leaves obsolete files in place. Review any configuration changes required by the new version separately.
- Wait for `http://127.0.0.1:15180/api/health` to return `status=ok` and for the script to print `NextTodo upgrade succeeded.` If file updates or the health check fail, the script tries to restore the backup it just made and the original service state. Pause writes during upgrades. Rollback restores data to the backup time.
- Backups use `C:\tools\NextTodo\backups\nexttodo-v<previous-backend-version>-<timestamp>.zip`. If the installed version cannot be identified, the name uses only the timestamp after `nexttodo-`. After each successful compression, the script keeps the three newest ZIP backups by timestamp across both naming formats. Older directory backups are left alone. During rollback, the script moves the failed installation to `backups\failed-<timestamp>\`. Allow space for temporary copies and ZIPs and restrict access to backups. Back up and restore any databases or attachments outside these directories separately.

## Online updates in Administration

Only users with the Administrator (`root`) role can open **Administration → System updates** at `/admin/updates`. If your site predates support for GitHub Releases, upgrade it manually once using `Upgrade.cmd` or a verified stable release ZIP. The `Deploy` directory in the full Windows ZIP contains scripts to install and maintain the scheduled task. Check the ZIP against the SHA-256 checksum on GitHub before extracting it into a separate directory.

### Migrate from the source-based updater

Wait for the `NextTodo Update Worker` task to become idle, then stop it. Copy `Deploy/update-worker.ps1` and `Deploy/upgrade.ps1` from a trusted release into `C:\tools\NextTodo\updater`. Preserve the existing permissions, `inbox`, and `state.json`. Restart the existing task without registering it again. The migration preserves the channel, automatic update preference, and history. It clears the old pending commit. The worker no longer reads `origin.txt`, `repository.git`, or `version.cjs`. If you are not ready for automatic installation, turn off daily updates before migrating.

### One-time setup

1. This setup uses `C:\tools\NextTodo`, the `NextTodo.Api` service, the local health check, and the backup policy above. Use Windows PowerShell 5.1, the ASP.NET Core 11 runtime, and a dedicated non-administrator account with permission to log on as a batch job. Allow access to `api.github.com`, `github.com`, and GitHub release asset download hosts. Allow space for downloads, extraction, and backups. The deployment server can run the updater without Git, Node.js, pnpm, or the .NET SDK.
2. As an administrator, create `C:\tools\NextTodo\updater\inbox` and `C:\tools\NextTodo\backups`. Grant the updater account permission to create and restore directories under the installation root and modify `backend`, `frontend`, `data`, `backups`, and `updater`. Grant it permissions to query the service, enumerate dependent services, stop, and start only `NextTodo.Api`. The scripts leave service and directory access controls unchanged. The worker uses `-Delegated` to run with permissions already granted to its account. Windows still enforces those permissions.
3. Run the API service under a separate low-privilege identity. Within the updater directory, grant it only read access to `state.json` and `worker.lock` and permission to modify `inbox`. Prevent web processes and other ordinary users from modifying the updater scripts, state, download directory, or backups. Restrict read access to logs and backups.
4. Open Windows PowerShell as an administrator at the root of a trusted repository or an extracted, verified full ZIP. Run the following command and enter the dedicated account’s Windows credentials. The installer copies two PowerShell scripts, registers the `NextTodo Update Worker` startup task, and starts it. Windows Task Scheduler manages the credentials. Installing the worker does not install a new site version automatically.

```powershell
.\Deploy\install-update-worker.ps1 -Credential (Get-Credential)
```

### Use your signed-in account on a personal computer

If the updater only needs to run while you are signed in, you can use your current account. Follow steps 1–3 above for network and directory permissions. You can skip batch logon rights. First restrict inherited permissions on `updater` to keep other ordinary users from changing the task scripts. In place of step 4, run the following command in Windows PowerShell under your account.

```powershell
.\Deploy\install-update-worker.ps1 -CurrentUser
```

The task starts immediately and runs with standard privileges each time you sign in. It does not store a password. After sign-out or before the first sign-in after a restart, the page shows the updater as disconnected. Checking for updates does not require stopping or starting the service. Installing updates still requires the service permissions in step 2. Even members of the Administrators group may lack those rights when running with standard privileges. Leave **Run with highest privileges** unchecked. The updater refuses to start with administrator privileges.

### Operation and troubleshooting

- **Connection.** `-CheckOnly` checks the task status, the channel in `state.json`, and the exclusive lock on `worker.lock`. If the task is running and checks pass but the page still reports a disconnected worker, check the API’s `Updates:Directory` setting and the API service account’s read access to the files above. The default is the `updater` directory next to the backend directory. The check runs under your current account and cannot verify the API account’s permissions.
- **Channels.** The default is **Stable (master)**. An administrator can switch to **Beta (Dev)**. Changing the channel saves the selection and checks the selected branch without installing anything immediately. If **Daily updates** is on, future updates will use the selected channel. To migrate from a Dev-only worker, stop the task, replace the installed updater scripts, and restart the task. The first time the worker reads an old state without a channel, it clears the old candidate, selects Stable, and disables daily updates. Check the settings before enabling them again.
- **Release selection.** **Check for updates** reads public GitHub Releases metadata, tags, and commit ancestry. Stable checks **Latest**. Beta considers only non-draft beta prereleases. For manual installation, confirm the channel, commit, and ZIP SHA-256 checksum. Confirm again if the package changes. The worker skips older versions and releases that do not include the installed commit.
- **Rate limits.** Anonymous GitHub API requests share a quota across the same public IP address. When GitHub returns a valid retry time after rate limiting, the page shows the expected recovery time in the browser’s local time. Manual checks and channel changes pause until the countdown ends. Retry manually afterward. If access is denied, check the updater account’s proxy settings and access permissions.
- **Failed checks.** The current `update-worker.ps1` records the cause of a failed check in its history entry. The `worker.log` file includes the request path, HTTP status, and available rate limit details. For existing installations, follow the migration steps above to replace the scripts and restart the scheduled task. Older entries keep their generic messages.
- **Daily updates.** Automatic updates are off by default. Once an administrator confirms activation, the worker checks once during the 03:00 minute each day in the server’s local time. It skips missed runs. If the worker was offline, check manually when it reconnects. Manual operations remain available with daily updates off. Plan a maintenance window and pause writes. Avoid running `Upgrade.cmd` during an upgrade. The page retries during a service restart and reloads the new frontend after success.
- **Requests and verification.** The separate worker process checks local requests every three seconds. Requests expire after 120 seconds. The worker contacts GitHub only during checks or upgrades. Before installation, it verifies the manifest and ZIP checksums from GitHub, package size, channel, components, version, commit ID, and DLL product version. Download or verification failures leave the service running. SHA-256 checks integrity. Protect release permissions as well.
- **Installation and recovery.** After verification, the worker runs only the installed `upgrade.ps1`. It never runs a script from the ZIP. Site upgrades leave the updater itself unchanged. Maintain it manually using the migration steps above. The page shows the latest 20 upgrade or failure records. See `updater\worker.log` for details. If a deployment fails or stops unexpectedly, check the service, data, and rollback status first. To turn off the feature entirely, disable and stop the scheduled task.
- **Progress.** To enable detailed progress, replace both `update-worker.ps1` and `upgrade.ps1` after upgrading the site, following the migration steps above. Earlier GitHub workers show four stages covering checks, download, verification, and deployment. The new percentage measures only the fraction of ZIP bytes downloaded. While the service is stopped, the page keeps the last received progress and reconnects automatically. It may skip intermediate steps such as backup and installation. It refreshes automatically once it sees that the current upgrade succeeded.
- **Offline tests.** Run `.\Deploy\test-update-worker.ps1` from the repository root to verify scheduling, download byte counts, version confirmation, and failure handling. The test simulates remote access and deployment and reads and writes state only in temporary directories.

## Package delivery checklist

- Follow the [Windows](DEPLOY-WINDOWS.en.md#first-installation) and [Linux](linux/DEPLOY-LINUX.en.md#first-installation) installation guides. Check the root of each full ZIP for the platform files and both guides. Windows includes `DEPLOY-WINDOWS.md` and `DEPLOY-WINDOWS.en.md`. Linux includes `DEPLOY-LINUX.md` and `DEPLOY-LINUX.en.md`. The documented commands should work after extraction without a source checkout.
- The Windows example for new sites puts the database and attachments in `C:\tools\NextTodo\data`. Keep existing paths when upgrading. Back up data, configuration, and keys outside the installation directory separately.
- In an isolated environment, verify first sign-in on [Windows](DEPLOY-WINDOWS.en.md#first-sign-in-and-verification) and [Linux](linux/DEPLOY-LINUX.en.md#first-sign-in-and-verification). If you enable OAuth, check the [IIS](DEPLOY-WINDOWS.en.md#mcp-connection-checks) and [Nginx](linux/DEPLOY-LINUX.en.md#mcp-connection-checks) rules for each platform.
