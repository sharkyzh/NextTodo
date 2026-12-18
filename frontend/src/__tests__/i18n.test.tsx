import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  API_CSRF_HEADER,
  API_CSRF_HEADER_VALUE,
  API_LOCALE_HEADER,
  DEFAULT_LOCALE,
  type AuthResponse,
  type NotificationDto,
  type TaskDto,
  type UserDto,
  type WorkspaceMemberDto,
  type WorkspaceSummaryCountsDto,
  type WorkspaceSummaryDto,
} from "@contracts/api";
import {
  ApiError,
  apiRequest,
  getErrorMessage,
  setRequestLocale,
} from "@/api/client";
import { App } from "@/App";
import { AuthView } from "@/components/auth/AuthView";
import { TeamSettingsModal } from "@/components/modals/TeamSettingsModal";
import { CommandPalette } from "@/components/overlays/CommandPalette";
import { NotificationCenter } from "@/components/overlays/NotificationCenter";
import { Sidebar } from "@/components/sidebar/Sidebar";
import { KanbanBoardView } from "@/components/tasks/KanbanBoardView";
import { QuickAddBar } from "@/components/tasks/QuickAddBar";
import { TaskInspector } from "@/components/tasks/TaskInspector";
import { TaskListView } from "@/components/tasks/TaskListView";
import { ToastProvider } from "@/components/ui/ToastProvider";
import { formatDueDate, formatRelativeTime } from "@/lib/dates";
import {
  I18nProvider,
  LOCALE_STORAGE_KEY,
  useI18n,
} from "@/lib/i18n";
import {
  formatRecurrenceSummary,
  getInitials,
  truncateUtf16Safe,
} from "@/lib/taskMeta";
import { ThemeProvider } from "@/lib/theme";

const ADMIN_USER_ZH: UserDto = {
  id: "u-admin",
  email: "alex@nexttodo.dev",
  displayName: "林晚",
  avatarColor: "#4F46E5",
  locale: "zh-CN",
  themeMode: "system",
  themePalette: "indigo",
  liquidGlassEnabled: false,
  taskDetailsPlacement: "center",
  taskDetailsWidth: "wide",
  listDensity: "comfortable",
  defaultView: "today",
  createdAt: "2026-01-01T00:00:00Z",
};

const WORKSPACE: WorkspaceSummaryDto = {
  id: "w-1",
  name: "NextTodo 团队",
  inviteCode: "NEXTTEAM01",
  role: "admin",
  memberCount: 2,
  createdAt: "2026-01-01T00:00:00Z",
};

const MEMBERS: WorkspaceMemberDto[] = [
  {
    userId: ADMIN_USER_ZH.id,
    email: ADMIN_USER_ZH.email,
    displayName: ADMIN_USER_ZH.displayName,
    avatarColor: ADMIN_USER_ZH.avatarColor,
    role: "admin",
    joinedAt: "2026-01-01T00:00:00Z",
  },
];

const SUMMARY: WorkspaceSummaryCountsDto = {
  inboxCount: 1,
  todayCount: 1,
  upcomingCount: 0,
  allOpenCount: 2,
  completedCount: 0,
  overdueCount: 0,
  unreadNotificationCount: 0,
};

function okJson(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeSampleTask(overrides: Partial<TaskDto> = {}): TaskDto {
  return {
    id: "t-i18n-1",
    workspaceId: "w-1",
    projectId: null,
    title: "评审发布清单",
    description: "",
    status: "todo",
    priority: "medium",
    position: 0,
    dueAt: null,
    remindAt: null,
    reminderSentAt: null,
    recurrenceRule: "daily",
    recurrenceInterval: 1,
    recurrenceEndAt: null,
    recurrenceSpawnedTaskId: null,
    assigneeId: null,
    assignee: null,
    createdByUserId: ADMIN_USER_ZH.id,
    completedAt: null,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-02T00:00:00Z",
    tags: [],
    subtasks: [
      {
        id: "st-i18n-1",
        taskId: "t-i18n-1",
        title: "核对文档",
        isCompleted: false,
        position: 0,
        createdAt: "2026-01-01T00:00:00Z",
      },
    ],
    ...overrides,
  };
}

async function openWorkspaceLanguageAction(
  user: ReturnType<typeof userEvent.setup>,
) {
  await user.keyboard("{Control>}k{/Control}");
  return screen.findByRole("option", {
    name: /^(切换语言|Switch language) \(/,
  });
}

async function switchWorkspaceLanguage(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await openWorkspaceLanguageAction(user));
}

async function signOutFromAccountMenu(user: ReturnType<typeof userEvent.setup>) {
  await user.click(
    screen.getByRole("button", { name: /^(打开账户菜单（|Open account menu \()/ }),
  );
  await user.click(screen.getByRole("menuitem", { name: /^(退出登录|Sign out)$/ }));
}

describe("Full-stack frontend i18n (zh-CN default + en)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("defaults to zh-CN when localStorage is empty, syncs html lang/title, and sends Accept-Language: zh-CN on initial /auth/me", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        okJson(
          { error: { code: "UNAUTHORIZED", message: "未登录" } },
          401,
        ),
      );

    render(<App />);

    expect(
      await screen.findByRole("heading", { name: "欢迎回来" }),
    ).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("zh-CN");
    expect(document.title).toBe("NextTodo — 专注高效的团队待办");

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/auth/me");
    expect((init?.headers as Record<string, string>)[API_LOCALE_HEADER]).toBe(
      "zh-CN",
    );
  });

  it("switches live between zh-CN and en on AuthView, persists to localStorage, and sends locale & Accept-Language on register", async () => {
    const user = userEvent.setup();
    const onAuthenticated = vi.fn();

    const registerResp: AuthResponse = {
      user: {
        id: "u-new",
        email: "claire@nexttodo.dev",
        displayName: "Claire",
        avatarColor: "#0891B2",
        locale: "en",
        themeMode: "system",
        themePalette: "indigo",
        liquidGlassEnabled: false,
        taskDetailsPlacement: "center",
        taskDetailsWidth: "wide",
        listDensity: "comfortable",
        defaultView: "today",
        createdAt: "2026-01-01T00:00:00Z",
      },
      workspaces: [],
    };

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(okJson({ registrationMode: "open" }))
      .mockResolvedValueOnce(okJson(registerResp, 201));

    render(
      <I18nProvider>
        <ThemeProvider>
          <AuthView onAuthenticated={onAuthenticated} />
        </ThemeProvider>
      </I18nProvider>,
    );

    // Starts in Simplified Chinese
    expect(screen.getByRole("heading", { name: "欢迎回来" })).toBeInTheDocument();
    expect(screen.getByText("今天，先做哪件事？")).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("zh-CN");

    // Switch to English via top-right toggle
    await user.click(screen.getByRole("button", { name: "切换语言为 English" }));

    expect(
      screen.getByRole("heading", { name: "Welcome back" }),
    ).toBeInTheDocument();
    expect(screen.getByText("What comes first today?")).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("en");
    expect(document.title).toBe("NextTodo — Focused Team Tasks");
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe("en");

    // Register with active English locale
    await user.click(screen.getByRole("button", { name: "Create account" }));
    await user.type(screen.getByLabelText("Display name"), "Claire");
    await user.type(screen.getByLabelText("Username"), "claire_s");
    await user.type(screen.getByLabelText("Email"), "claire@nexttodo.dev");
    await user.type(screen.getByLabelText("Password"), "Password123!");
    await user.click(
      screen.getByRole("button", { name: "Create workspace & continue" }),
    );

    await waitFor(() => {
      expect(onAuthenticated).toHaveBeenCalledWith(registerResp);
    });

    expect(fetchMock.mock.calls[0][0]).toBe("/api/auth/config");
    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toBe("/api/auth/register");
    expect((init?.headers as Record<string, string>)[API_LOCALE_HEADER]).toBe(
      "en",
    );
    expect((init?.headers as Record<string, string>)[API_CSRF_HEADER]).toBe(
      API_CSRF_HEADER_VALUE,
    );
    expect(JSON.parse(String(init?.body))).toEqual({
      email: "claire@nexttodo.dev",
      username: "claire_s",
      password: "Password123!",
      displayName: "Claire",
      locale: "en",
    });
  });

  it("persists authenticated language switching via CommandPalette and SettingsPage (reached from TeamSettingsModal) with PATCH /api/auth/me/preferences and CSRF header", async () => {
    const user = userEvent.setup();
    const prefRequests: {
      url: string;
      method?: string;
      headers: Record<string, string>;
      body: unknown;
    }[] = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url === "/api/auth/me") {
        const resp: AuthResponse = {
          user: ADMIN_USER_ZH,
          workspaces: [WORKSPACE],
        };
        return okJson(resp);
      }
      if (url === "/api/auth/me/preferences" && method === "PATCH") {
        const parsedBody = JSON.parse(String(init?.body ?? "{}"));
        prefRequests.push({
          url,
          method,
          headers: (init?.headers ?? {}) as Record<string, string>,
          body: parsedBody,
        });
        return okJson({
          ...ADMIN_USER_ZH,
          ...parsedBody,
        });
      }
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/projects")) return okJson({ items: [] });
      if (url.includes("/tags")) return okJson({ items: [] });
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      if (url.includes("/notifications"))
        return okJson({ items: [], unreadCount: 0 });
      if (url.includes("/tasks")) return okJson({ items: [] });
      return okJson({});
    });

    render(<App />);

    // Wait for authenticated workspace to load in zh-CN
    expect(await screen.findByRole("heading", { name: "今天" })).toBeInTheDocument();

    // 1. Switch from zh-CN -> en via the CommandPalette action
    await switchWorkspaceLanguage(user);

    expect(screen.getByRole("heading", { name: "Today" })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("en");
    expect(document.title).toBe("NextTodo — Focused Team Tasks");

    await waitFor(() => expect(prefRequests).toHaveLength(1));
    expect(prefRequests[0].body).toEqual({ locale: "en" });
    expect(prefRequests[0].headers[API_CSRF_HEADER]).toBe(
      API_CSRF_HEADER_VALUE,
    );
    expect(prefRequests[0].headers[API_LOCALE_HEADER]).toBe("en");

    // 2. Open Team Settings modal -> use "Open Settings" link to jump to Settings Appearance section
    await user.click(screen.getByRole("button", { name: "Team settings" }));
    expect(
      screen.getByText(
        "Personal language, theme, and layout preferences are managed in Settings.",
      ),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Open Settings" }));

    const settingsMain = within(screen.getByRole("main", { name: "Settings" }));
    expect(window.location.hash).toBe("#/settings/appearance");
    expect(
      settingsMain.getByRole("radio", { name: "English" }),
    ).toBeChecked();

    await user.click(settingsMain.getByRole("radio", { name: "简体中文" }));

    expect(
      screen.getByRole("heading", { name: "设置" }),
    ).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("zh-CN");
    await waitFor(() => expect(prefRequests).toHaveLength(2));
    expect(prefRequests[1].body).toEqual({ locale: "zh-CN" });

    await user.click(screen.getByRole("button", { name: "返回任务" }));
    expect(await screen.findByRole("heading", { name: "今天" })).toBeInTheDocument();
  });

  it("rolls back optimistic locale switch and displays error toast when PATCH /api/auth/me/preferences fails", async () => {
    const user = userEvent.setup();

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url === "/api/auth/me") {
        const resp: AuthResponse = {
          user: ADMIN_USER_ZH,
          workspaces: [WORKSPACE],
        };
        return okJson(resp);
      }
      if (url === "/api/auth/me/preferences" && method === "PATCH") {
        // Server responds in targetLocale ("en") because Accept-Language: en was sent
        return okJson(
          {
            error: {
              code: "INTERNAL_ERROR",
              message: "Service temporarily unavailable",
            },
          },
          500,
        );
      }
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/projects")) return okJson({ items: [] });
      if (url.includes("/tags")) return okJson({ items: [] });
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      if (url.includes("/notifications"))
        return okJson({ items: [], unreadCount: 0 });
      if (url.includes("/tasks")) return okJson({ items: [] });
      return okJson({});
    });

    render(<App />);

    expect(await screen.findByRole("heading", { name: "今天" })).toBeInTheDocument();

    await switchWorkspaceLanguage(user);

    // Rolls back to zh-CN and surfaces 100% Chinese error toast (no English leak from targetLocale)
    expect(await screen.findByText("无法保存语言偏好")).toBeInTheDocument();
    expect(
      screen.getByText("保存语言设置失败，已恢复之前的语言，请稍后重试。"),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Service temporarily unavailable"),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "今天" })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("zh-CN");
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe("zh-CN");
  });

  it("filters notifications by read status and localizes both views", async () => {
    const user = userEvent.setup();
    const notifications: NotificationDto[] = [
      {
        id: "n-assign",
        workspaceId: "w-1",
        userId: "u-admin",
        taskId: "t-1",
        type: "task_assigned",
        title: "Stored assigned title",
        message: "Stored assigned message",
        actorDisplayName: "林晚",
        taskTitle: "评审架构方案",
        hasDueAt: null,
        isRead: false,
        createdAt: new Date().toISOString(),
        readAt: null,
      },
      {
        id: "n-rem-due",
        workspaceId: "w-1",
        userId: "u-admin",
        taskId: "t-2",
        type: "reminder_due",
        title: "Stored reminder title",
        message: "Stored reminder message",
        actorDisplayName: null,
        taskTitle: "发布 v2",
        hasDueAt: true,
        isRead: false,
        createdAt: new Date().toISOString(),
        readAt: null,
      },
      {
        id: "n-rem-check",
        workspaceId: "w-1",
        userId: "u-admin",
        taskId: "t-3",
        type: "reminder_due",
        title: "Stored check title",
        message: "Stored check message",
        actorDisplayName: null,
        taskTitle: "梳理需求清单",
        hasDueAt: false,
        isRead: true,
        createdAt: new Date().toISOString(),
        readAt: new Date().toISOString(),
      },
      {
        id: "n-legacy",
        workspaceId: "w-1",
        userId: "u-admin",
        taskId: null,
        type: "task_assigned",
        title: "Legacy stored title",
        message: "Legacy stored body",
        actorDisplayName: null,
        taskTitle: null,
        hasDueAt: null,
        isRead: true,
        createdAt: new Date().toISOString(),
        readAt: new Date().toISOString(),
      },
    ];

    function NotificationHarness({ items }: { items: NotificationDto[] }) {
      const { toggleLocale } = useI18n();
      return (
        <>
          <button type="button" onClick={toggleLocale}>
            Toggle Test Locale
          </button>
          <NotificationCenter
            open
            notifications={items}
            unreadCount={items.filter((item) => !item.isRead).length}
            desktopEnabled={false}
            desktopSupported={false}
            desktopPermission="unsupported"
            onClose={vi.fn()}
            onToggleDesktop={vi.fn().mockResolvedValue(undefined)}
            onMarkRead={vi.fn().mockResolvedValue(undefined)}
            onMarkAllRead={vi.fn().mockResolvedValue(undefined)}
            onClearRead={vi.fn().mockResolvedValue(undefined)}
            onJumpToTask={vi.fn().mockResolvedValue(undefined)}
            onSnoozeNotificationTask={vi.fn().mockResolvedValue(undefined)}
          />
        </>
      );
    }

    const { rerender } = render(
      <I18nProvider>
        <NotificationHarness items={notifications} />
      </I18nProvider>,
    );

    // Simplified Chinese (default)
    expect(screen.getByRole("button", { name: "未读消息", pressed: true })).toBeVisible();
    expect(screen.getByText("林晚 将一项任务指派给了你")).toBeInTheDocument();
    expect(screen.getByText("评审架构方案")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "发布 v2" })).toBeInTheDocument();
    expect(screen.getByText("提醒时间到了。")).toBeInTheDocument();
    expect(screen.queryByText("Legacy stored title")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "已读消息", pressed: false }));
    expect(screen.queryByRole("button", { name: "发布 v2" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "梳理需求清单" })).toBeInTheDocument();
    expect(screen.getByText("Legacy stored title")).toBeInTheDocument();
    expect(screen.getByText("Legacy stored body")).toBeInTheDocument();

    // Switch live to English
    await user.click(
      screen.getByRole("button", { name: "Toggle Test Locale" }),
    );

    expect(screen.getByRole("button", { name: "Read notifications", pressed: true })).toBeVisible();
    expect(screen.getByRole("button", { name: "梳理需求清单" })).toBeInTheDocument();
    expect(screen.getByText("Your reminder is due.")).toBeInTheDocument();
    // Legacy notification remains unchanged
    expect(screen.getByText("Legacy stored title")).toBeInTheDocument();
    expect(screen.getByText("Legacy stored body")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Unread notifications" }));
    expect(screen.getByText("林晚 assigned you a task")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "发布 v2" })).toBeInTheDocument();

    rerender(
      <I18nProvider>
        <NotificationHarness items={notifications.map((item) => ({ ...item, isRead: true }))} />
      </I18nProvider>,
    );
    expect(screen.getByText("No unread notifications in this list")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Read notifications" }));
    expect(screen.getByRole("button", { name: "发布 v2" })).toBeVisible();
  });

  it("formats due dates, relative times, and recurrence summaries in both zh-CN and en", () => {
    const now = new Date(2026, 4, 10, 12, 0, 0); // 2026-05-10 12:00 local
    const todayEnd = new Date(2026, 4, 10, 23, 59, 0).toISOString();
    const tomorrowTimed = new Date(2026, 4, 11, 14, 30, 0).toISOString();
    const yesterdayEnd = new Date(2026, 4, 9, 23, 59, 0).toISOString();

    expect(formatDueDate(todayEnd, now, "zh-CN")).toBe("今天");
    expect(formatDueDate(todayEnd, now, "en")).toBe("Today");
    expect(formatDueDate(tomorrowTimed, now, "zh-CN")).toBe("明天 14:30");
    expect(formatDueDate(tomorrowTimed, now, "en")).toMatch(/^Tomorrow /);
    expect(formatDueDate(yesterdayEnd, now, "zh-CN")).toBe("昨天");
    expect(formatDueDate(yesterdayEnd, now, "en")).toBe("Yesterday");

    const tenSecAgo = new Date(now.getTime() - 10_000).toISOString();
    const fiveMinAgo = new Date(now.getTime() - 5 * 60_000).toISOString();
    const threeHrAgo = new Date(now.getTime() - 3 * 3_600_000).toISOString();
    const twoDaysAgo = new Date(now.getTime() - 2 * 86_400_000).toISOString();

    expect(formatRelativeTime(tenSecAgo, now, "zh-CN")).toBe("刚刚");
    expect(formatRelativeTime(tenSecAgo, now, "en")).toBe("Just now");
    expect(formatRelativeTime(fiveMinAgo, now, "zh-CN")).toBe("5 分钟前");
    expect(formatRelativeTime(fiveMinAgo, now, "en")).toBe("5m ago");
    expect(formatRelativeTime(threeHrAgo, now, "zh-CN")).toBe("3 小时前");
    expect(formatRelativeTime(threeHrAgo, now, "en")).toBe("3h ago");
    expect(formatRelativeTime(twoDaysAgo, now, "zh-CN")).toBe("2 天前");
    expect(formatRelativeTime(twoDaysAgo, now, "en")).toBe("2d ago");

    expect(formatRecurrenceSummary("none", 1, "zh-CN")).toBeNull();
    expect(formatRecurrenceSummary("daily", 1, "zh-CN")).toBe("每天");
    expect(formatRecurrenceSummary("weekly", 1, "zh-CN")).toBe("每周");
    expect(formatRecurrenceSummary("monthly", 1, "zh-CN")).toBe("每月");
    expect(formatRecurrenceSummary("daily", 3, "zh-CN")).toBe("每 3 天");
    expect(formatRecurrenceSummary("weekly", 2, "zh-CN")).toBe("每 2 周");
    expect(formatRecurrenceSummary("monthly", 6, "zh-CN")).toBe("每 6 个月");

    expect(formatRecurrenceSummary("daily", 1, "en")).toBe("Daily");
    expect(formatRecurrenceSummary("weekly", 1, "en")).toBe("Weekly");
    expect(formatRecurrenceSummary("monthly", 1, "en")).toBe("Monthly");
    expect(formatRecurrenceSummary("daily", 3, "en")).toBe("Every 3 days");
    expect(formatRecurrenceSummary("weekly", 2, "en")).toBe("Every 2 weeks");
    expect(formatRecurrenceSummary("monthly", 6, "en")).toBe("Every 6 months");
  });

  it("includes language toggle action in CommandPalette and localizes client network errors", async () => {
    const user = userEvent.setup();
    const onToggleLanguage = vi.fn();
    const onClose = vi.fn();

    render(
      <I18nProvider>
        <CommandPalette
          open
          workspaceId="w-1"
          projects={[]}
          displayMode="list"
          onClose={onClose}
          onSelectTask={vi.fn()}
          onSelectNavigation={vi.fn()}
          onQuickAdd={vi.fn()}
          onToggleDisplayMode={vi.fn()}
          onCycleTheme={vi.fn()}
          onToggleLanguage={onToggleLanguage}
          onOpenTeamSettings={vi.fn()}
          onOpenNotifications={vi.fn()}
        />
      </I18nProvider>,
    );

    const langAction = screen.getByRole("option", {
      name: "切换语言 (English)",
    });
    await user.click(langAction);
    expect(onToggleLanguage).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);

    // Client-originated network error localization
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new TypeError("offline"));
    setRequestLocale(DEFAULT_LOCALE);
    await expect(apiRequest("/health")).rejects.toMatchObject({
      code: "NETWORK_ERROR",
      message: "无法连接到服务器，请检查网络后重试。",
    });
    expect(getErrorMessage(null)).toBe("操作失败，请稍后重试。");

    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new TypeError("offline"));
    setRequestLocale("en");
    await expect(apiRequest("/health")).rejects.toMatchObject({
      code: "NETWORK_ERROR",
      message: "Unable to reach the server. Check your connection and try again.",
    });
    expect(getErrorMessage(new ApiError(500, "HTTP_500", ""))).toBe(
      "Something went wrong. Please try again.",
    );
  });

  it("prevents in-flight locale PATCH from resurrecting a logged-out user and blocks stale 401s from expiring a new session (B1)", async () => {
    const user = userEvent.setup();
    const pref1Deferred = createDeferred<Response>();
    const pref2Deferred = createDeferred<Response>();
    const pref3Deferred = createDeferred<Response>();
    const pref4Deferred = createDeferred<Response>();
    let prefCallCount = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url === "/api/auth/me") {
        return okJson({
          user: ADMIN_USER_ZH,
          workspaces: [WORKSPACE],
        } satisfies AuthResponse);
      }
      if (url === "/api/auth/me/preferences" && method === "PATCH") {
        prefCallCount += 1;
        // Intentionally ignore init.signal to simulate a late response arriving after logout/re-login
        if (prefCallCount === 1) return pref1Deferred.promise;
        if (prefCallCount === 2) return pref2Deferred.promise;
        if (prefCallCount === 3) return pref3Deferred.promise;
        return pref4Deferred.promise;
      }
      if (url === "/api/auth/logout" && method === "POST") {
        return new Response(null, { status: 204 });
      }
      if (url === "/api/auth/login" && method === "POST") {
        return okJson({
          user: ADMIN_USER_ZH,
          workspaces: [WORKSPACE],
        } satisfies AuthResponse);
      }
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/projects")) return okJson({ items: [] });
      if (url.includes("/tags")) return okJson({ items: [] });
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      if (url.includes("/notifications"))
        return okJson({ items: [], unreadCount: 0 });
      if (url.includes("/tasks")) return okJson({ items: [] });
      return okJson({});
    });

    const flushAsync = async () => {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    };

    render(<App />);
    expect(await screen.findByRole("heading", { name: "今天" })).toBeInTheDocument();

    // 1. Trigger locale switch -> PATCH 1 is in flight
    await switchWorkspaceLanguage(user);
    expect(prefCallCount).toBe(1);

    // 2. Sign out while PATCH 1 is still pending
    await signOutFromAccountMenu(user);
    expect(
      await screen.findByRole("heading", { name: "Welcome back" }),
    ).toBeInTheDocument();

    // 3. Resolve PATCH 1 late and wait full async settlement -> MUST NOT resurrect logged-out user
    pref1Deferred.resolve(okJson({ ...ADMIN_USER_ZH, locale: "en" }));
    await flushAsync();

    expect(
      screen.getByRole("heading", { name: "Welcome back" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Today" })).not.toBeInTheDocument();

    // 4. Sign in again, start PATCH 2, log out, log in as fresh session, start active PATCH 3,
    //    then settle stale PATCH 2 with 401 -> MUST NOT expire new session or break PATCH 3
    await user.type(screen.getByLabelText("Email or username"), "alex@nexttodo.dev");
    await user.type(screen.getByLabelText("Password"), "Password123!");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("heading", { name: "今天" })).toBeInTheDocument();

    await switchWorkspaceLanguage(user);
    expect(prefCallCount).toBe(2);

    await signOutFromAccountMenu(user);
    expect(
      await screen.findByRole("heading", { name: "Welcome back" }),
    ).toBeInTheDocument();

    // Re-authenticate as a new session
    await user.type(screen.getByLabelText("Email or username"), "alex@nexttodo.dev");
    await user.type(screen.getByLabelText("Password"), "Password123!");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("heading", { name: "今天" })).toBeInTheDocument();

    // Start active PATCH 3 in new session before stale PATCH 2 finishes
    await switchWorkspaceLanguage(user);
    expect(prefCallCount).toBe(3);

    // Stale 401 from old session's PATCH 2 must NOT expire the new session or clear PATCH 3 in-flight guard
    pref2Deferred.resolve(
      okJson({ error: { code: "UNAUTHORIZED", message: "Expired" } }, 401),
    );
    await flushAsync();

    expect(screen.getByRole("heading", { name: "Today" })).toBeInTheDocument();
    expect(
      screen.queryByText("登录会话已过期，请重新登录。"),
    ).not.toBeInTheDocument();

    // Clicking toggle back to zh-CN then back to en while PATCH 3 is still pending MUST NOT fire
    // a duplicate PATCH 4 (since desired "en" !== confirmed "zh-CN", a cleared in-flight flag would fire immediately!)
    await switchWorkspaceLanguage(user);
    await switchWorkspaceLanguage(user);
    expect(prefCallCount).toBe(3);

    // Flip desired back to zh-CN while PATCH 3 is still pending, then resolve PATCH 3 -> sequential PATCH 4 fires
    await switchWorkspaceLanguage(user);
    expect(prefCallCount).toBe(3);

    // Once PATCH 3 resolves, single-flight loop sequentially issues PATCH 4 for "zh-CN"
    pref3Deferred.resolve(okJson({ ...ADMIN_USER_ZH, locale: "en" }));
    await waitFor(() => expect(prefCallCount).toBe(4));

    pref4Deferred.resolve(okJson({ ...ADMIN_USER_ZH, locale: "zh-CN" }));
    await flushAsync();
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe("zh-CN");
    expect(screen.getByRole("heading", { name: "今天" })).toBeInTheDocument();
  });

  it("keeps user signed in and displays localized error toast when POST /api/auth/logout fails (B4)", async () => {
    const user = userEvent.setup();

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url === "/api/auth/me") {
        return okJson({
          user: ADMIN_USER_ZH,
          workspaces: [WORKSPACE],
        } satisfies AuthResponse);
      }
      if (url === "/api/auth/logout" && method === "POST") {
        throw new TypeError("Failed to fetch");
      }
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/projects")) return okJson({ items: [] });
      if (url.includes("/tags")) return okJson({ items: [] });
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      if (url.includes("/notifications"))
        return okJson({ items: [], unreadCount: 0 });
      if (url.includes("/tasks")) return okJson({ items: [] });
      return okJson({});
    });

    render(<App />);
    expect(await screen.findByRole("heading", { name: "今天" })).toBeInTheDocument();

    await signOutFromAccountMenu(user);

    expect(await screen.findByText("退出登录失败")).toBeInTheDocument();
    expect(
      screen.getByText("无法连接到服务器，请检查网络后重试。"),
    ).toBeInTheDocument();
    // User MUST remain authenticated on client when server cookie could not be cleared
    expect(screen.getByRole("heading", { name: "今天" })).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "欢迎回来" }),
    ).not.toBeInTheDocument();
  });

  it("serializes rapid locale toggles single-flight and rolls back to latest confirmed locale with single-language toast (B2 + I5)", async () => {
    const user = userEvent.setup();
    const deferreds = [
      createDeferred<Response>(),
      createDeferred<Response>(),
      createDeferred<Response>(),
      createDeferred<Response>(),
    ];
    const requestedLocales: string[] = [];
    let inFlightCount = 0;
    let maxInFlightCount = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url === "/api/auth/me") {
        return okJson({
          user: ADMIN_USER_ZH,
          workspaces: [WORKSPACE],
        } satisfies AuthResponse);
      }
      if (url === "/api/auth/me/preferences" && method === "PATCH") {
        const idx = requestedLocales.length;
        const parsed = JSON.parse(String(init?.body ?? "{}"));
        requestedLocales.push(parsed.locale);
        inFlightCount += 1;
        maxInFlightCount = Math.max(maxInFlightCount, inFlightCount);
        try {
          return await deferreds[idx].promise;
        } finally {
          inFlightCount -= 1;
        }
      }
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/projects")) return okJson({ items: [] });
      if (url.includes("/tags")) return okJson({ items: [] });
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      if (url.includes("/notifications"))
        return okJson({ items: [], unreadCount: 0 });
      if (url.includes("/tasks")) return okJson({ items: [] });
      return okJson({});
    });

    render(<App />);
    expect(await screen.findByRole("heading", { name: "今天" })).toBeInTheDocument();

    // Part A: Rapid toggle zh-CN -> en -> zh-CN while PATCH #1 ("en") is pending
    await switchWorkspaceLanguage(user);
    expect(screen.getByRole("heading", { name: "Today" })).toBeInTheDocument();
    expect(requestedLocales).toEqual(["en"]);

    await switchWorkspaceLanguage(user);
    expect(screen.getByRole("heading", { name: "今天" })).toBeInTheDocument();
    // Single-flight: second PATCH must NOT start while first is still pending
    expect(requestedLocales).toEqual(["en"]);
    expect(maxInFlightCount).toBe(1);

    // Resolve PATCH #1 ("en") -> triggers PATCH #2 ("zh-CN") strictly sequentially
    deferreds[0].resolve(okJson({ ...ADMIN_USER_ZH, locale: "en" }));
    await waitFor(() => expect(requestedLocales).toEqual(["en", "zh-CN"]));
    expect(maxInFlightCount).toBe(1);

    deferreds[1].resolve(okJson({ ...ADMIN_USER_ZH, locale: "zh-CN" }));
    await waitFor(() => expect(inFlightCount).toBe(0));
    expect(screen.getByRole("heading", { name: "今天" })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("zh-CN");

    // Part B: Click 1 ("en") succeeds, then Click 2 ("zh-CN") fails with Chinese server message
    await switchWorkspaceLanguage(user);
    await waitFor(() => expect(requestedLocales).toEqual(["en", "zh-CN", "en"]));
    deferreds[2].resolve(okJson({ ...ADMIN_USER_ZH, locale: "en" }));
    await waitFor(() => expect(inFlightCount).toBe(0));

    await switchWorkspaceLanguage(user);
    await waitFor(() =>
      expect(requestedLocales).toEqual(["en", "zh-CN", "en", "zh-CN"]),
    );
    deferreds[3].resolve(
      okJson(
        {
          error: {
            code: "INTERNAL_ERROR",
            message: "服务器内部错误",
          },
        },
        500,
      ),
    );

    // Rolls back to LATEST confirmed locale ("en", NOT original "zh-CN") with 100% English toast
    expect(
      await screen.findByText("Could not save language preference"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Could not save your language setting. Your previous language was restored. Please try again.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText("服务器内部错误")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Today" })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("en");
    expect(maxInFlightCount).toBe(1);
  });

  it("disables AuthView language switcher while registration request is in flight (I2)", async () => {
    const user = userEvent.setup();
    const onAuthenticated = vi.fn();
    const registerDeferred = createDeferred<Response>();

    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(okJson({ registrationMode: "open" }))
      .mockReturnValueOnce(registerDeferred.promise);

    render(
      <I18nProvider>
        <ThemeProvider>
          <AuthView onAuthenticated={onAuthenticated} />
        </ThemeProvider>
      </I18nProvider>,
    );

    await user.click(await screen.findByRole("button", { name: "注册账号" }));
    await user.type(screen.getByLabelText("显示名称"), "林晚");
    await user.type(screen.getByLabelText("用户名"), "lin_wan");
    await user.type(screen.getByLabelText("邮箱"), "lin@nexttodo.dev");
    await user.type(screen.getByLabelText("密码"), "Password123!");

    const langToggle = screen.getByRole("button", { name: "切换语言为 English" });
    expect(langToggle).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "创建工作区并继续" }));
    expect(langToggle).toBeDisabled();
    expect(screen.getByRole("button", { name: "返回登录" })).toBeDisabled();

    registerDeferred.resolve(
      okJson(
        {
          user: { ...ADMIN_USER_ZH, email: "lin@nexttodo.dev" },
          workspaces: [WORKSPACE],
        } satisfies AuthResponse,
        201,
      ),
    );
    await waitFor(() => expect(onAuthenticated).toHaveBeenCalledTimes(1));
  });

  it("ignores IME composition Enter keydowns in CommandPalette and TaskInspector (I3)", async () => {
    const user = userEvent.setup();
    const onClosePalette = vi.fn();
    const onSelectNavigation = vi.fn();

    const { unmount } = render(
      <I18nProvider>
        <CommandPalette
          open
          workspaceId="w-1"
          projects={[]}
          displayMode="list"
          onClose={onClosePalette}
          onSelectTask={vi.fn()}
          onSelectNavigation={onSelectNavigation}
          onQuickAdd={vi.fn()}
          onToggleDisplayMode={vi.fn()}
          onCycleTheme={vi.fn()}
          onOpenTeamSettings={vi.fn()}
          onOpenNotifications={vi.fn()}
        />
      </I18nProvider>,
    );

    const searchInput = screen.getByPlaceholderText(/搜索任务/);
    const getSelectedOptionName = () =>
      screen
        .getAllByRole("option")
        .find((el) => el.getAttribute("data-selected") === "true")
        ?.textContent;

    const initialSelected = getSelectedOptionName();
    expect(initialSelected).toBeTruthy();

    fireEvent.keyDown(searchInput, { key: "Enter", isComposing: true });
    fireEvent.keyDown(searchInput, { key: "Enter", keyCode: 229 });
    expect(onClosePalette).not.toHaveBeenCalled();
    expect(onSelectNavigation).not.toHaveBeenCalled();

    // After compositionStart, ArrowDown, Escape, and Enter are blocked even when synthetic isComposing is false
    fireEvent.compositionStart(searchInput);
    fireEvent.keyDown(searchInput, { key: "ArrowDown", isComposing: false });
    expect(getSelectedOptionName()).toBe(initialSelected);
    fireEvent.keyDown(searchInput, { key: "Escape", isComposing: false });
    expect(onClosePalette).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "命令面板" })).toBeInTheDocument();
    fireEvent.keyDown(searchInput, { key: "Enter", isComposing: false });
    expect(onSelectNavigation).not.toHaveBeenCalled();
    fireEvent.compositionEnd(searchInput);

    // Non-composing Enter executes the active command normally
    fireEvent.keyDown(searchInput, { key: "Enter", isComposing: false });
    expect(onSelectNavigation).toHaveBeenCalledTimes(1);
    expect(onClosePalette).toHaveBeenCalledTimes(1);
    unmount();

    // TaskInspector title & subtask rename inputs ignore IME composition Enter
    const onPatchTask = vi.fn().mockResolvedValue(undefined);
    const onUpdateSubtask = vi.fn().mockResolvedValue(undefined);
    render(
      <I18nProvider>
        <TaskInspector
          task={makeSampleTask()}
          user={ADMIN_USER_ZH}
          workspaceRole="admin"
          projects={[]}
          tags={[]}
          members={MEMBERS}
          onClose={vi.fn()}
          onPatchTask={onPatchTask}
          onSnoozeTask={vi.fn().mockResolvedValue(undefined)}
          onDeleteTask={vi.fn().mockResolvedValue(undefined)}
          onCreateSubtask={vi.fn().mockResolvedValue(undefined)}
          onUpdateSubtask={onUpdateSubtask}
          onReorderSubtasks={vi.fn().mockResolvedValue(undefined)}
          onDeleteSubtask={vi.fn().mockResolvedValue(undefined)}
        />
      </I18nProvider>,
    );

    const titleInput = screen.getByLabelText("任务标题");
    titleInput.focus();
    fireEvent.change(titleInput, { target: { value: "新标题草稿" } });
    fireEvent.keyDown(titleInput, { key: "Enter", isComposing: true });
    expect(document.activeElement).toBe(titleInput);
    expect(onPatchTask).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "核对文档" }));
    const renameInput = screen.getByDisplayValue("核对文档");
    fireEvent.change(renameInput, { target: { value: "核对发布文档" } });
    fireEvent.keyDown(renameInput, { key: "Enter", isComposing: true });
    expect(screen.getByDisplayValue("核对发布文档")).toBeInTheDocument();
    expect(onUpdateSubtask).not.toHaveBeenCalled();
  });

  it("falls back to stored title/message for reminder_due notifications with null hasDueAt (I4)", () => {
    const partialReminder: NotificationDto = {
      id: "n-partial",
      workspaceId: "w-1",
      userId: "u-admin",
      taskId: "t-9",
      type: "reminder_due",
      title: "已存储的提醒标题",
      message: "已存储的原始提醒内容",
      actorDisplayName: null,
      taskTitle: "发版检查",
      hasDueAt: null,
      isRead: false,
      createdAt: new Date().toISOString(),
      readAt: null,
    };

    render(
      <I18nProvider>
        <NotificationCenter
          open
          notifications={[partialReminder]}
          unreadCount={1}
          desktopEnabled={false}
          desktopSupported={false}
          desktopPermission="unsupported"
          onClose={vi.fn()}
          onToggleDesktop={vi.fn().mockResolvedValue(undefined)}
          onMarkRead={vi.fn().mockResolvedValue(undefined)}
          onMarkAllRead={vi.fn().mockResolvedValue(undefined)}
          onClearRead={vi.fn().mockResolvedValue(undefined)}
          onJumpToTask={vi.fn().mockResolvedValue(undefined)}
          onSnoozeNotificationTask={vi.fn().mockResolvedValue(undefined)}
        />
      </I18nProvider>,
    );

    expect(screen.getByText("已存储的提醒标题")).toBeInTheDocument();
    expect(screen.getByText("已存储的原始提醒内容")).toBeInTheDocument();
    expect(screen.queryByText("提醒时间到了。")).not.toBeInTheDocument();
  });

  it("localizes non-JSON proxy 502 error messages in zh-CN without leaking raw statusText (I5)", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response("<html>502 Bad Gateway</html>", {
          status: 502,
          statusText: "Bad Gateway",
          headers: { "Content-Type": "text/html" },
        }),
      )
      .mockResolvedValueOnce(
        new Response("<html>502 Bad Gateway</html>", {
          status: 502,
          statusText: "Bad Gateway",
          headers: { "Content-Type": "text/html" },
        }),
      );

    setRequestLocale("zh-CN");
    await expect(apiRequest("/workspaces")).rejects.toMatchObject({
      status: 502,
      code: "HTTP_502",
      message: "请求失败（状态码 502）",
    });

    setRequestLocale("en");
    await expect(apiRequest("/workspaces")).rejects.toMatchObject({
      status: 502,
      code: "HTTP_502",
      message: "Bad Gateway (502)",
    });
  });

  it("renders singular and plural English recurrence units in TaskInspector (I10)", async () => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, "en");
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => okJson({ items: [] }));

    const baseProps = {
      user: ADMIN_USER_ZH,
      workspaceRole: "admin" as const,
      projects: [],
      tags: [],
      members: MEMBERS,
      onClose: vi.fn(),
      onPatchTask: vi.fn().mockResolvedValue(undefined),
      onSnoozeTask: vi.fn().mockResolvedValue(undefined),
      onDeleteTask: vi.fn().mockResolvedValue(undefined),
      onCreateSubtask: vi.fn().mockResolvedValue(undefined),
      onUpdateSubtask: vi.fn().mockResolvedValue(undefined),
      onReorderSubtasks: vi.fn().mockResolvedValue(undefined),
      onDeleteSubtask: vi.fn().mockResolvedValue(undefined),
    };

    const { rerender } = render(
      <I18nProvider>
        <TaskInspector
          task={makeSampleTask({ recurrenceRule: "daily", recurrenceInterval: 1 })}
          {...baseProps}
        />
      </I18nProvider>,
    );
    await screen.findByText("No attachments yet");
    expect(screen.getByText("day")).toBeInTheDocument();

    rerender(
      <I18nProvider>
        <TaskInspector
          task={makeSampleTask({ recurrenceRule: "daily", recurrenceInterval: 2 })}
          {...baseProps}
        />
      </I18nProvider>,
    );
    expect(screen.getByText("days")).toBeInTheDocument();

    rerender(
      <I18nProvider>
        <TaskInspector
          task={makeSampleTask({ recurrenceRule: "weekly", recurrenceInterval: 2 })}
          {...baseProps}
        />
      </I18nProvider>,
    );
    expect(screen.getByText("weeks")).toBeInTheDocument();

    rerender(
      <I18nProvider>
        <TaskInspector
          task={makeSampleTask({ recurrenceRule: "monthly", recurrenceInterval: 3 })}
          {...baseProps}
        />
      </I18nProvider>,
    );
    expect(screen.getByText("months")).toBeInTheDocument();
  });

  it("allows 1-char CJK display/workspace names, truncates 100-char starter names safely, fixes 45-59s relative time, and preserves surrogate pairs (I7, N1, N2)", async () => {
    const user = userEvent.setup();

    // 1. 1-char CJK display name in AuthView
    const onAuthenticated = vi.fn();
    const registerFetch = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(okJson({ registrationMode: "open" }))
      .mockResolvedValueOnce(
        okJson(
          {
            user: { ...ADMIN_USER_ZH, displayName: "李" },
            workspaces: [WORKSPACE],
          } satisfies AuthResponse,
          201,
        ),
      );

    const { unmount: unmountAuth } = render(
      <I18nProvider>
        <ThemeProvider>
          <AuthView onAuthenticated={onAuthenticated} />
        </ThemeProvider>
      </I18nProvider>,
    );
    await user.click(await screen.findByRole("button", { name: "注册账号" }));
    await user.type(screen.getByLabelText("显示名称"), "李");
    await user.type(screen.getByLabelText("用户名"), "li");
    await user.type(screen.getByLabelText("邮箱"), "li@nexttodo.dev");
    await user.type(screen.getByLabelText("密码"), "Password123!");
    await user.click(screen.getByRole("button", { name: "创建工作区并继续" }));
    await waitFor(() => expect(onAuthenticated).toHaveBeenCalledTimes(1));
    expect(JSON.parse(String(registerFetch.mock.calls[1][1]?.body)).displayName).toBe("李");
    unmountAuth();

    // 2. 1-char CJK workspace name in TeamSettingsModal
    const onWorkspaceCreatedOrJoined = vi.fn();
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      okJson({ ...WORKSPACE, id: "w-home", name: "家" }, 201),
    );

    const { unmount: unmountTeam } = render(
      <I18nProvider>
        <ToastProvider>
          <TeamSettingsModal
            open
            initialTab="create"
            user={ADMIN_USER_ZH}
            workspace={WORKSPACE}
            members={MEMBERS}
            onClose={vi.fn()}
            onWorkspaceUpdated={vi.fn()}
            onWorkspaceCreatedOrJoined={onWorkspaceCreatedOrJoined}
            onLeftWorkspace={vi.fn()}
            onMembersChanged={vi.fn().mockResolvedValue(undefined)}
          />
        </ToastProvider>
      </I18nProvider>,
    );
    const teamNameInput = screen.getByLabelText("新团队工作区名称");
    await user.type(teamNameInput, "家");
    await user.click(
      within(teamNameInput.closest("form")!).getByRole("button", {
        name: "创建团队",
      }),
    );
    await waitFor(() =>
      expect(onWorkspaceCreatedOrJoined).toHaveBeenCalledWith(
        expect.objectContaining({ name: "家" }),
      ),
    );
    unmountTeam();

    // 3. Surrogate-safe 100-unit UTF-16 truncation (I7)
    const boundaryEmoji = `${"a".repeat(99)}🚀`;
    const truncated = truncateUtf16Safe(boundaryEmoji, 100);
    expect(truncated.length).toBeLessThanOrEqual(100);
    expect(truncated).toBe("a".repeat(99));
    const longStarter = truncateUtf16Safe(`${"陈".repeat(100)} 的工作区`, 100);
    expect(longStarter.length).toBe(100);

    // 4. Relative time 45-59s threshold (N1)
    const now = new Date(2026, 4, 10, 12, 0, 0);
    const fortyFiveSecAgo = new Date(now.getTime() - 45_000).toISOString();
    const fiftyNineSecAgo = new Date(now.getTime() - 59_000).toISOString();
    const sixtySecAgo = new Date(now.getTime() - 60_000).toISOString();
    expect(formatRelativeTime(fortyFiveSecAgo, now, "zh-CN")).toBe("刚刚");
    expect(formatRelativeTime(fiftyNineSecAgo, now, "zh-CN")).toBe("刚刚");
    expect(formatRelativeTime(fortyFiveSecAgo, now, "en")).toBe("Just now");
    expect(formatRelativeTime(fiftyNineSecAgo, now, "en")).toBe("Just now");
    expect(formatRelativeTime(sixtySecAgo, now, "zh-CN")).toBe("1 分钟前");
    expect(formatRelativeTime(sixtySecAgo, now, "en")).toBe("1m ago");

    // 5. Surrogate-safe initials and Sidebar workspace emblem (N2)
    expect(getInitials("🚀 Team")).toBe("🚀T");
    expect(getInitials("🚀✨")).toBe("🚀✨");
    expect(getInitials("𠮷野")).toBe("𠮷野");
    expect(getInitials("𠮷 太郎")).toBe("𠮷太");

    render(
      <I18nProvider>
        <ThemeProvider>
          <Sidebar
            user={ADMIN_USER_ZH}
            workspaces={[{ ...WORKSPACE, name: "🚀 Rocket" }]}
            activeWorkspace={{ ...WORKSPACE, name: "🚀 Rocket" }}
            summary={SUMMARY}
            projects={[]}
            tags={[]}
            navigation={{ kind: "view", view: "today" }}
            selectedTagFilterId={null}
            unreadNotifications={0}
            isCollapsedDesktop={false}
            isOpenMobile={false}
            onToggleCollapseDesktop={vi.fn()}
            onCloseMobile={vi.fn()}
            onSelectWorkspace={vi.fn()}
            onSelectNavigation={vi.fn()}
            onToggleTagFilter={vi.fn()}
            onOpenCommandPalette={vi.fn()}
            onOpenNotifications={vi.fn()}
            onOpenSettings={vi.fn()}
            onOpenTeamModal={vi.fn()}
            onCreateProject={vi.fn()}
            onEditProject={vi.fn()}
            onToggleArchiveProject={vi.fn()}
            onDeleteProject={vi.fn()}
            onCreateTag={vi.fn()}
            onEditTag={vi.fn()}
            onDeleteTag={vi.fn()}
            onLogout={vi.fn()}
          />
        </ThemeProvider>
      </I18nProvider>,
    );
    expect(screen.getByText("🚀")).toBeInTheDocument();
  });

  it("lets in-flight locale PATCH finish naturally without calling /auth/me on 502 logout failure and never leaks Bad Gateway (B4 + I5)", async () => {
    const user = userEvent.setup();
    let meCallCount = 0;
    let patchSignal: AbortSignal | null | undefined;
    const pendingPatch = createDeferred<Response>();

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url === "/api/auth/me") {
        meCallCount += 1;
        return okJson({
          user: ADMIN_USER_ZH,
          workspaces: [WORKSPACE],
        } satisfies AuthResponse);
      }
      if (url === "/api/auth/me/preferences" && method === "PATCH") {
        patchSignal = init?.signal;
        return pendingPatch.promise;
      }
      if (url === "/api/auth/logout" && method === "POST") {
        return new Response("<html>Bad Gateway</html>", {
          status: 502,
          statusText: "Bad Gateway",
          headers: { "Content-Type": "text/html" },
        });
      }
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/projects")) return okJson({ items: [] });
      if (url.includes("/tags")) return okJson({ items: [] });
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      if (url.includes("/notifications"))
        return okJson({ items: [], unreadCount: 0 });
      if (url.includes("/tasks")) return okJson({ items: [] });
      return okJson({});
    });

    const { unmount } = render(<App />);
    expect(await screen.findByRole("heading", { name: "今天" })).toBeInTheDocument();
    expect(meCallCount).toBe(1);

    // Switch to English -> PATCH stays pending, then logout returns 502
    await switchWorkspaceLanguage(user);
    await signOutFromAccountMenu(user);

    expect(await screen.findByText("Could not sign out")).toBeInTheDocument();
    expect(screen.getByText("Request failed (502)")).toBeInTheDocument();
    // MUST NOT call /auth/me again and MUST NOT abort the in-flight PATCH on failed logout
    expect(meCallCount).toBe(1);
    expect(patchSignal?.aborted).toBe(false);

    // Server commits "en" (plus another device's preference update) AFTER logout 502 returned ->
    // in-flight PATCH response is actually applied without clobbering profile displayName
    pendingPatch.resolve(
      okJson({
        ...ADMIN_USER_ZH,
        displayName: "Stale Name From Prefs",
        locale: "en",
        themePalette: "teal",
      }),
    );
    await waitFor(() =>
      expect(document.documentElement).toHaveAttribute(
        "data-theme-palette",
        "teal",
      ),
    );
    expect(
      screen.getByRole("button", { name: "Open account menu (林晚)" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Stale Name From Prefs")).not.toBeInTheDocument();
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe("en");
    expect(screen.getByRole("heading", { name: "Today" })).toBeInTheDocument();
    unmount();

    // Case 2: Structured JSON 502 ({ code: "BAD_GATEWAY", message: "Bad Gateway" }) in zh-CN must NOT leak "Bad Gateway"
    vi.restoreAllMocks();
    window.localStorage.clear();

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url === "/api/auth/me") {
        return okJson({
          user: ADMIN_USER_ZH,
          workspaces: [WORKSPACE],
        } satisfies AuthResponse);
      }
      if (url === "/api/auth/logout" && method === "POST") {
        return okJson(
          { error: { code: "BAD_GATEWAY", message: "Bad Gateway" } },
          502,
        );
      }
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/projects")) return okJson({ items: [] });
      if (url.includes("/tags")) return okJson({ items: [] });
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      if (url.includes("/notifications"))
        return okJson({ items: [], unreadCount: 0 });
      if (url.includes("/tasks")) return okJson({ items: [] });
      return okJson({});
    });

    render(<App />);
    expect(await screen.findByRole("heading", { name: "今天" })).toBeInTheDocument();
    await signOutFromAccountMenu(user);

    expect(await screen.findByText("退出登录失败")).toBeInTheDocument();
    expect(screen.getByText("请求失败（状态码 502）")).toBeInTheDocument();
    expect(screen.queryByText(/Bad Gateway/i)).not.toBeInTheDocument();
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe("zh-CN");
  });

  it("handles synchronous double click on the same CommandPalette language action before React re-render without desyncing (B2)", async () => {
    const user = userEvent.setup();
    const patch1 = createDeferred<Response>();
    const patch2 = createDeferred<Response>();
    const sentLocales: string[] = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url === "/api/auth/me") {
        return okJson({
          user: ADMIN_USER_ZH,
          workspaces: [WORKSPACE],
        } satisfies AuthResponse);
      }
      if (url === "/api/auth/me/preferences" && method === "PATCH") {
        const parsed = JSON.parse(String(init?.body)) as { locale: string };
        sentLocales.push(parsed.locale);
        return sentLocales.length === 1 ? patch1.promise : patch2.promise;
      }
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/projects")) return okJson({ items: [] });
      if (url.includes("/tags")) return okJson({ items: [] });
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      if (url.includes("/notifications"))
        return okJson({ items: [], unreadCount: 0 });
      if (url.includes("/tasks")) return okJson({ items: [] });
      return okJson({});
    });

    render(<App />);
    expect(await screen.findByRole("heading", { name: "今天" })).toBeInTheDocument();

    // Activate the same language action twice synchronously before React commits.
    const languageAction = await openWorkspaceLanguageAction(user);
    act(() => {
      fireEvent.click(languageAction);
      fireEvent.click(languageAction);
    });

    // Only PATCH 1 ("en") is in flight; desired locale already flipped back to "zh-CN"
    expect(sentLocales).toEqual(["en"]);
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe("zh-CN");

    // When PATCH 1 resolves ("en"), single-flight loop immediately writes PATCH 2 ("zh-CN")
    patch1.resolve(okJson({ ...ADMIN_USER_ZH, locale: "en" }));
    await waitFor(() => expect(sentLocales).toEqual(["en", "zh-CN"]));

    patch2.resolve(okJson({ ...ADMIN_USER_ZH, locale: "zh-CN" }));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe("zh-CN");
    expect(document.documentElement.lang).toBe("zh-CN");
    expect(screen.getByRole("heading", { name: "今天" })).toBeInTheDocument();
  });

  it("prevents implicit form submission on post-compositionend keyCode=229 Enter and localizes sortable aria-roledescription (I3 + I6)", () => {
    const onCreateTask = vi.fn().mockResolvedValue(undefined);
    const inputRef = createRef<HTMLInputElement>();

    const { unmount } = render(
      <I18nProvider>
        <QuickAddBar
          inputRef={inputRef}
          navigation={{ kind: "view", view: "inbox" }}
          projects={[]}
          members={MEMBERS}
          onCreateTask={onCreateTask}
        />
      </I18nProvider>,
    );

    const input = screen.getByRole("textbox", { name: "任务标题" });
    fireEvent.change(input, { target: { value: "测试任务" } });
    fireEvent.compositionStart(input);
    fireEvent.compositionEnd(input);

    const enterEvent = new KeyboardEvent("keydown", {
      key: "Enter",
      keyCode: 229,
      bubbles: true,
      cancelable: true,
    });
    const notPrevented = input.dispatchEvent(enterEvent);
    expect(notPrevented).toBe(false);
    expect(enterEvent.defaultPrevented).toBe(true);
    expect(onCreateTask).not.toHaveBeenCalled();
    unmount();

    // Verify localized aria-roledescription on both TaskListView and KanbanBoardView drag handles
    const sampleTask: TaskDto = {
      id: "t-dnd",
      workspaceId: WORKSPACE.id,
      projectId: null,
      title: "拖拽任务",
      description: "",
      status: "todo",
      priority: "medium",
      position: 0,
      dueAt: null,
      remindAt: null,
      reminderSentAt: null,
      recurrenceRule: "none",
      recurrenceInterval: 1,
      recurrenceEndAt: null,
      recurrenceSpawnedTaskId: null,
      assigneeId: null,
      assignee: null,
      createdByUserId: ADMIN_USER_ZH.id,
      completedAt: null,
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
      tags: [],
      subtasks: [],
    };

    const { unmount: unmountList } = render(
      <I18nProvider>
        <TaskListView
          tasks={[sampleTask]}
          projectsById={new Map()}
          navigation={{ kind: "view", view: "inbox" }}
          selectedTaskId={null}
          hasActiveFilters={false}
          loading={false}
          onSelectTask={vi.fn()}
          onChangeTaskStatus={vi.fn()}
          onReorderTasks={vi.fn()}
          onResetFilters={vi.fn()}
        />
      </I18nProvider>,
    );
    expect(
      screen.getByRole("button", { name: "拖拽排序「拖拽任务」" }),
    ).toHaveAttribute("aria-roledescription", "可排序项");
    unmountList();

    render(
      <I18nProvider>
        <KanbanBoardView
          tasks={[sampleTask]}
          projectsById={new Map()}
          navigation={{ kind: "view", view: "inbox" }}
          selectedTaskId={null}
          loading={false}
          onSelectTask={vi.fn()}
          onToggleComplete={vi.fn()}
          onCreateTask={vi.fn().mockResolvedValue(undefined)}
          onReorderTasks={vi.fn()}
        />
      </I18nProvider>,
    );
    expect(
      screen.getByRole("button", { name: "移动「拖拽任务」" }),
    ).toHaveAttribute("aria-roledescription", "可排序项");
  });
});
