# NextTodo

Minimalist small-team collaborative Todo application built with **React 19 + TypeScript + Vite + Tailwind CSS** (`frontend/`) and **ASP.NET Core on .NET 11 + EF Core + SQLite** (`backend/`), sharing a locked TypeScript API contract in `contracts/api.ts`.

## Features

- **Team Workspaces & RBAC**: Email/password authentication (`HttpOnly` JWT cookie + CSRF header protection), multi-workspace switching, invite-code joining, and `Admin` / `Member` roles with task assignment.
- **Smart Views & Multi-Facet Filters**: Inbox, Today, Upcoming, All, and Completed views with local timezone boundaries, live counts, overdue indicators, projects, tags, assignee/priority/status/tag filtering, and `Ctrl/Cmd+K` global search.
- **List & Kanban Board**: Drag-and-drop ordering within status groups in List view and cross-column (`Todo` / `In Progress` / `Done`) drag-and-drop in Kanban Board view.
- **Rich Task Details**: Safe Markdown notes (Write/Preview), interactive subtask checklists with reordering, priorities, due dates, completion-triggered recurring tasks (`daily` / `weekly` / `monthly`), and due reminders with in-app Notification Center, Snooze, and optional Browser Desktop Notifications.
- **Productivity UX**: Things 3 × Linear inspired Light / Dark / System themes, responsive desktop/mobile layout, and keyboard shortcuts (`N`, `Ctrl/Cmd+K`, `1`–`5`, `V`, `Esc`).

## Prerequisites

- [.NET 11 SDK](https://dotnet.microsoft.com/) (`11.0.100+`)
- Node.js `22+` / `24+` and `pnpm` `9+`

## Quick Start (Local Development)

Start the backend API (`http://localhost:5180`) and frontend dev server (`http://localhost:5173`) in two terminals:

```powershell
# Terminal 1: ASP.NET Core .NET 11 API + SQLite (auto-creates backend/src/NextTodo.Api/data/nexttodo.db)
dotnet run --project backend/src/NextTodo.Api

# Terminal 2: React + Vite dev server (proxies /api -> http://localhost:5180)
pnpm --dir frontend dev
```

Then open **http://localhost:5173**.

### Local Demo Accounts (`T1` — Development Only)

When the SQLite database is empty in Development (`Seed:EnableDemoData=true`), the backend seeds a sample workspace (`NextTodo Team`, invite code `NEXTTEAM01`) with two accounts (also available as quick-fill buttons on the login screen in dev mode only; stripped from production builds):

- **Admin**: `alex@nexttodo.dev` / `Password123!`
- **Member**: `maya@nexttodo.dev` / `Password123!`

You can also register a brand-new account directly from the login page.

## Verification & Tests

```powershell
# Backend build & xUnit integration tests
dotnet build backend/NextTodo.slnx
dotnet test backend/NextTodo.slnx --no-build

# Frontend typecheck, production build & Vitest unit/component tests
pnpm --dir frontend typecheck
pnpm --dir frontend build
pnpm --dir frontend test
```

## Production Configuration Notes (`T1`)

Before deploying outside `Development`:

1. Set a strong 32+ byte random signing secret via environment variable `Jwt__SigningKey` (the API fails fast on startup in non-Development environments if missing or using the dev key).
2. Disable demo seeding via `Seed__EnableDemoData=false`.
3. Configure allowed frontend origins via `Cors__AllowedOrigins__0=https://your-domain.example` and serve behind HTTPS so auth cookies carry the `Secure` attribute.
