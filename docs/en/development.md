# Develop NextTodo from source

[简体中文](../development.md) · [Help center](README.md) · [Install a release](../../README.en.md#deployment) · [Build and release NextTodo](../../Deploy/README.en.md)

Run the commands below from the repository root. If you are installing a release package, follow the installation guide for your platform for its runtime requirements.

## Requirements

The frontend in `frontend/` uses React 19, TypeScript, Vite, Tailwind CSS 4, and shadcn/ui components built on Radix UI. The backend in `backend/` uses .NET 11, ASP.NET Core, EF Core, and SQLite. Both share the [API contract](../../contracts/api.ts). Sign-in uses an `HttpOnly` JWT cookie, with a request header for CSRF protection.

To develop and build from source, install the following tools.

- [.NET SDK](https://dotnet.microsoft.com/) `11.0.100` or later
- Node.js `22` or later and `pnpm` `9` or later

## Local development

Open two terminals at the repository root. Start the backend in one and the frontend in the other.

```powershell
# Terminal 1. Start the API and create the local SQLite database automatically.
dotnet run --project backend/src/NextTodo.Api

# Terminal 2. Install frontend dependencies and start Vite.
pnpm --dir frontend install --frozen-lockfile
pnpm --dir frontend dev
```

Open [NextTodo locally](http://localhost:15173). In development, [Vite](../../frontend/vite.config.ts) proxies `/api` requests to `http://localhost:15190`, as specified in the [backend launch settings](../../backend/src/NextTodo.Api/Properties/launchSettings.json). The release package examples use port `15180`.

### Local demo accounts

With the default development settings and an empty user table, the backend creates a team (`NextTodo 团队`), a workspace administrator (陈宇), and a member (林雅). It adds sample projects, tasks, tags, and notifications in Chinese. On the sign-in page, select a demo account to fill in its credentials. These accounts have workspace roles only, so you cannot use them to test site administrator permissions. The demo workspace invite code is `NEXTTEAM01`.

Use demo data only with an isolated development database in `Development` with `Seed:EnableDemoData=true`. Keep the instance disconnected from production data, real notification channels, and email services.

When creating a local database on disk for the first time, the backend generates a separate setup code for the built-in site administrator, `admin`. The default file is `backend/src/NextTodo.Api/data/nexttodo.db.admin-init.txt`. On the local sign-in page, choose **Reset password → Set up the admin password**. Enter a new password and the 32-character hexadecimal code from the file. Submit the form, then sign in as `admin` with the new password. Never commit the setup file or log its contents. Restarting does not issue a new code. Existing databases keep their original accounts and passwords. See [Administrator setup](configuration.md#administrator-setup).

### Reset local demo data

If you use the default SQLite path, stop the backend and move the entire `backend/src/NextTodo.Api/data/` directory to a backup location. This keeps `nexttodo.db` and its SQLite journal files together. Restart the backend to create a new database and populate it with demo data. Sign in again.

## Frontend components

Import common controls such as buttons, dialogs, drawers, and selects from `@/components/ui`. The command palette uses cmdk, date controls use React DayPicker, and toast notifications use Sonner. See the [component source](../../frontend/src/components/ui).

The [component configuration](../../frontend/components.json) defines the shadcn/ui path aliases and stylesheet entry point. The [global stylesheet](../../frontend/src/index.css) defines CSS variables for light and dark modes and five color schemes. See also the [frontend development guidelines](../frontend-spec.md) and [UI consistency guidelines](../ui-consistency.md), both in Chinese.

## Backend structure

| Project | Responsibilities |
| --- | --- |
| `NextTodo.Api` | HTTP routes, JSON contracts, cookie authentication, middleware, and dependency injection |
| `NextTodo.Application` | Task, workspace, account, and notification use cases, plus interfaces for persistence and password hashing |
| `NextTodo.Domain` | Domain entities, task status transitions, and recurrence calculations |
| `NextTodo.Infrastructure` | EF Core and SQLite storage, database initialization, password hashing, and background reminder scheduling |

`Application` depends on `Domain`. `Infrastructure` implements the interfaces defined by `Application`, and `Api` wires the two together. Run the backend as a single process through `NextTodo.Api`.

## Build and test

```powershell
# Build the backend and run the xUnit integration tests.
dotnet build backend/NextTodo.slnx
dotnet test backend/NextTodo.slnx --no-build

# Check frontend types, build for production, and run Vitest unit and component tests.
pnpm --dir frontend typecheck
pnpm --dir frontend build
pnpm --dir frontend test
```

## Build the bilingual help center

In development, open `http://localhost:15173/help/`. The help center follows the app language by default. Open `/help/?lang=en` for English, or switch between English and Simplified Chinese in the help center. Switching the help language leaves your account language unchanged.

The regular frontend build writes `frontend/dist/help/index.html` and shares static assets with the app. After deployment, anyone can open `/help/` without signing in. Use only text and demo data suitable for public access.

To host the help center separately on another domain or under a subdirectory, run this command from the repository root.

```bash
pnpm --dir frontend build:docs
```

Deploy the entire contents of `frontend/dist-docs/`, including `index.html`, `assets/`, `licenses/`, and the icon files at the root. Set `index.html` as the default document and verify that the server returns `nexttodo.svg` with the content type `image/svg+xml`. The standalone site uses relative asset paths and works without the NextTodo API. Replace the entire set of files together on each update.

The list in `frontend/src/components/help/helpArticles.ts` controls the articles, images, and chapter order. After editing the guides, rebuild and check full-text search, tables, screenshots, and section links in both languages. Links to other repository resources open on GitHub.

## Package a release

Set the base version, such as `1.0.0`, in the root [version.json](../../version.json). Use `master` for stable releases. The `Dev` branch generates prerelease versions such as `1.0.0-beta.1` automatically. Both frontend and backend builds require Node.js 22 or later to calculate the version. Running a published backend does not require Node.js. See [Software version](../../Deploy/README.en.md#software-version) for the numbering rules.

Before publishing, GitHub Actions verifies both platform ZIP checksums. On Ubuntu, it starts Docker Compose from the Linux package with temporary data and checks the API version and frontend routes. See [Deployment](../../README.en.md#deployment) for downloads.

Run `.\Deploy\build.ps1 -IncludeLinux` from the repository root to create both full packages in `Deploy/dist/`. Each ZIP includes English and Simplified Chinese installation guides for its platform. Omit `-IncludeLinux` to build only the Windows package. Use `-Component Frontend` or `-Component Backend` to package a single component. See [Build ZIP packages](../../Deploy/README.en.md#build-zip-packages) and [Configure the frontend and HTTPS in IIS](../../Deploy/DEPLOY-WINDOWS.en.md#configure-the-frontend-and-https).

If you only need the frontend and backend output directories, run the following command.

```powershell
.\Publish.ps1
```

Each successful run creates a new `artifacts/publish/<timestamp>/` directory. If the build fails, the `.pending-*` directory retains intermediate files for troubleshooting.

- `frontend/` contains the static site built by Vite. Configure the same site to forward `/api` requests to the backend.
- `backend/` contains the .NET Release output. On a host with the ASP.NET Core 11 runtime, open this directory and run `dotnet NextTodo.Api.dll`.

## Database upgrade history

NextTodo tracks the database schema version separately from the software version. On first startup with an older database, the current backend upgrades SQLite `PRAGMA user_version` to 15 in a transaction. It refuses to start if the database version is newer than it supports. Follow the [upgrade and rollback guide](operations.md) for deployments. The notes below cover selected changes that can affect compatibility.

Version 4 added time slots, multiple reminders, recurrence rules, discussions and activity, Trash, templates, and synced views. Deleted tasks and attachments remain in Trash for 30 days. Attachments still count toward quotas during this time. The backend checks for expired items at startup and every hour. Task emails use the existing SMTP configuration. Each reminder recipient can enable them in the task details independently of registration review emails.

Version 6 added usernames and a unique index. The built-in `admin` account still signs in as before. Older accounts without a username can continue to sign in by email.

Version 7 added `PushChannels` and `PushDeliveries`. Version 8 added `PushApps` and `PushChallenges` for encrypted app settings and temporary account verification. Version 9 added the `Creation` field to `PushChannels` for task creation subscriptions. It defaults to off.

Version 10 added `PushChannels.StatusChange`, which defaults to off, and began storing the previous and new task statuses in `PushDeliveries`. Version 11 added `PushChannelProjects` to store additional projects selected for team channels. Existing all-project and single-project scopes remain unchanged.

Version 12 added `PushChannels.Deletion` to subscribe to task deletion notifications when a task moves to Trash. It defaults to off.

Version 13 added board layout data. Version 14 added a nullable `WebhookPayload` to `PushDeliveries` and changed the unique index for team channels. Only webhooks allow multiple destinations in the same workspace. Existing channels, subscriptions, and records are preserved. The upgrade does not enable apps or send past notifications automatically.

Version 15 added `McpAccessTokens` for personal authorizations and `McpCreateRequests` for request IDs that prevent duplicate task creation. Upgrading does not issue tokens automatically.

Valid sign-in credentials issued before the upgrade are treated as the initial credential version. After a password change, the current client receives new credentials and other clients must sign in again.
