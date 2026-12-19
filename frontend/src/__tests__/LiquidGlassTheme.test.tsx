import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import {
  API_CSRF_HEADER,
  API_CSRF_HEADER_VALUE,
  THEME_PALETTES,
  type AuthResponse,
  type TaskDto,
  type UserDto,
  type WorkspaceMemberDto,
  type WorkspaceSummaryCountsDto,
  type WorkspaceSummaryDto,
} from "@contracts/api";
import { App } from "@/App";
import { AuthView } from "@/components/auth/AuthView";
import { CommandPalette } from "@/components/overlays/CommandPalette";
import { Sidebar } from "@/components/sidebar/Sidebar";
import { KanbanBoardView } from "@/components/tasks/KanbanBoardView";
import { PlanningTimeline } from "@/components/tasks/PlanningTimeline";
import { TaskCalendarView } from "@/components/tasks/TaskCalendarView";
import { EMPTY_TASK_FILTERS, WorkspaceHeader } from "@/components/tasks/WorkspaceHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { DatePicker } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, LOCALE_STORAGE_KEY } from "@/lib/i18n";
import {
  LIQUID_GLASS_STORAGE_KEY,
  THEME_MODE_STORAGE_KEY,
  THEME_PALETTE_STORAGE_KEY,
  ThemeProvider,
  useTheme,
} from "@/lib/theme";
import rawIndexCss from "@/index.css?raw";
import rawLiquidGlassCss from "@/styles/liquid-glass.css?raw";

const indexCss = rawIndexCss.replace(/\r\n/g, "\n");
const liquidGlassCss = rawLiquidGlassCss.replace(/\r\n/g, "\n");

const BASE_USER: UserDto = {
  id: "u-glass",
  email: "glass@nexttodo.dev",
  displayName: "林清",
  avatarColor: "#0EA5E9",
  locale: "zh-CN",
  themeMode: "light",
  themePalette: "indigo",
  liquidGlassEnabled: false,
  taskDetailsPlacement: "center",
  taskDetailsWidth: "wide",
  listDensity: "comfortable",
  defaultView: "today",
  createdAt: "2026-01-10T08:00:00Z",
};

const WORKSPACE: WorkspaceSummaryDto = {
  id: "w-glass",
  name: "液态玻璃体验组",
  inviteCode: "GLASS12345",
  role: "admin",
  memberCount: 1,
  createdAt: "2026-01-10T08:00:00Z",
};

const WORKSPACE_B: WorkspaceSummaryDto = {
  id: "w-glass-b",
  name: "协作产品组",
  inviteCode: "GLASS67890",
  role: "admin",
  memberCount: 2,
  createdAt: "2026-01-11T08:00:00Z",
};

const MEMBERS: WorkspaceMemberDto[] = [
  {
    userId: BASE_USER.id,
    email: BASE_USER.email,
    displayName: BASE_USER.displayName,
    avatarColor: BASE_USER.avatarColor,
    role: "admin",
    joinedAt: "2026-01-10T08:00:00Z",
  },
];

const SUMMARY: WorkspaceSummaryCountsDto = {
  inboxCount: 1,
  todayCount: 1,
  upcomingCount: 0,
  allOpenCount: 1,
  completedCount: 0,
  overdueCount: 0,
  unreadNotificationCount: 0,
};

const SAMPLE_TASK: TaskDto = {
  id: "t-glass-1",
  workspaceId: WORKSPACE.id,
  projectId: null,
  title: "验收液态玻璃视觉层次",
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
  assigneeId: BASE_USER.id,
  assignee: {
    userId: BASE_USER.id,
    displayName: BASE_USER.displayName,
    avatarColor: BASE_USER.avatarColor,
    email: BASE_USER.email,
  },
  createdByUserId: BASE_USER.id,
  completedAt: null,
  createdAt: "2026-01-10T08:00:00Z",
  updatedAt: "2026-01-10T08:00:00Z",
  tags: [],
  subtasks: [],
};

function okJson(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function clearHash() {
  const { pathname, search } = window.location;
  window.history.replaceState(null, "", `${pathname}${search}`);
}

describe("Liquid Glass appearance setting", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    clearHash();
  });

  it("syncs the glass switch separately from palette changes in Appearance", async () => {
    const user = userEvent.setup();
    const prefRequests: {
      body: Record<string, unknown>;
      headers: Record<string, string>;
    }[] = [];
    let currentUser: UserDto = { ...BASE_USER };

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url === "/api/auth/me") {
        return okJson({
          user: currentUser,
          workspaces: [WORKSPACE],
        } satisfies AuthResponse);
      }
      if (url === "/api/auth/me/preferences" && method === "PATCH") {
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<
          string,
          unknown
        >;
        prefRequests.push({
          body,
          headers: (init?.headers ?? {}) as Record<string, string>,
        });
        currentUser = { ...currentUser, ...body };
        return okJson(currentUser);
      }
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      if (url.includes("/tasks")) return okJson({ items: [SAMPLE_TASK] });
      return okJson({ items: [], unreadCount: 0 });
    });

    const { container } = render(<App />);

    expect(await screen.findByText(SAMPLE_TASK.title)).toBeInTheDocument();

    // Workspace glass hooks are rendered across the shell
    expect(container.querySelector('[data-glass-canvas="root"]')).not.toBeNull();
    expect(
      container.querySelector('[data-sidebar-shell="desktop"]'),
    ).not.toBeNull();
    expect(
      container.querySelector('[data-glass-surface="header"]'),
    ).not.toBeNull();
    expect(
      container.querySelector('[data-glass-surface="composer"]'),
    ).not.toBeNull();
    expect(
      container.querySelector('[data-glass-surface="task-row"]'),
    ).not.toBeNull();

    // Open Settings -> Appearance
    await user.click(
      screen.getByRole("button", { name: /^打开账户菜单（/ }),
    );
    await user.click(screen.getByRole("menuitem", { name: "设置" }));
    await user.click(screen.getByRole("button", { name: "外观与语言" }));

    expect(
      container.querySelector('[data-glass-surface="settings-nav"]'),
    ).not.toBeNull();
    expect(
      container.querySelector('[data-glass-surface="settings-pane"]'),
    ).not.toBeNull();

    const paletteOptions = within(screen.getByRole("group", { name: "主题配色" }));
    expect(paletteOptions.getAllByRole("radio")).toHaveLength(THEME_PALETTES.length);
    for (const palette of THEME_PALETTES) {
      expect(
        container.querySelector(`[data-theme-palette="${palette}"]`),
      ).not.toBeNull();
    }
    const glassSwitch = screen.getByRole("switch", { name: "液态玻璃" });
    expect(glassSwitch).not.toBeChecked();
    await user.click(glassSwitch);

    expect(glassSwitch).toBeChecked();
    expect(document.documentElement).toHaveAttribute("data-liquid-glass");
    expect(document.documentElement).toHaveAttribute("data-theme-palette", "indigo");
    expect(window.localStorage.getItem(LIQUID_GLASS_STORAGE_KEY)).toBe("true");

    await waitFor(() => expect(prefRequests).toHaveLength(1));
    expect(prefRequests[0].body).toEqual({ liquidGlassEnabled: true });
    expect(prefRequests[0].headers[API_CSRF_HEADER]).toBe(
      API_CSRF_HEADER_VALUE,
    );

    await user.click(screen.getByRole("radio", { name: "云蓝" }));
    expect(glassSwitch).toBeChecked();
    expect(document.documentElement).toHaveAttribute("data-liquid-glass");
    expect(document.documentElement).toHaveAttribute("data-theme-palette", "cloud");
    expect(window.localStorage.getItem(THEME_PALETTE_STORAGE_KEY)).toBe("cloud");

    await user.click(glassSwitch);
    expect(glassSwitch).not.toBeChecked();
    expect(document.documentElement).not.toHaveAttribute("data-liquid-glass");
    expect(document.documentElement).toHaveAttribute("data-theme-palette", "cloud");
    expect(window.localStorage.getItem(LIQUID_GLASS_STORAGE_KEY)).toBe("false");
    await waitFor(() =>
      expect(prefRequests.map(({ body }) => body)).toEqual([
        { liquidGlassEnabled: true },
        { themePalette: "cloud" },
        { liquidGlassEnabled: false },
      ]),
    );
  });

  it("hydrates liquid-glass + dark mode from /api/auth/me and preserves liquid-glass when switching between dark and light mode", async () => {
    const user = userEvent.setup();
    const prefBodies: Record<string, unknown>[] = [];
    let currentUser: UserDto = {
      ...BASE_USER,
      themeMode: "dark",
      themePalette: "rose",
      liquidGlassEnabled: true,
    };

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url === "/api/auth/me") {
        return okJson({
          user: currentUser,
          workspaces: [WORKSPACE],
        } satisfies AuthResponse);
      }
      if (url === "/api/auth/me/preferences" && method === "PATCH") {
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<
          string,
          unknown
        >;
        prefBodies.push(body);
        currentUser = { ...currentUser, ...body };
        return okJson(currentUser);
      }
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      if (url.includes("/tasks")) return okJson({ items: [] });
      return okJson({ items: [], unreadCount: 0 });
    });

    render(<App />);
    expect(await screen.findByRole("heading", { name: "今天" })).toBeInTheDocument();

    expect(document.documentElement).toHaveClass("dark");
    expect(document.documentElement).toHaveAttribute("data-liquid-glass");
    expect(document.documentElement).toHaveAttribute(
      "data-theme-palette",
      "rose",
    );
    expect(window.localStorage.getItem(THEME_MODE_STORAGE_KEY)).toBe("dark");
    expect(window.localStorage.getItem(THEME_PALETTE_STORAGE_KEY)).toBe(
      "rose",
    );

    // Open Settings -> Appearance and switch to Light mode
    await user.click(
      screen.getByRole("button", { name: /^打开账户菜单（/ }),
    );
    await user.click(screen.getByRole("menuitem", { name: "设置" }));
    await user.click(screen.getByRole("button", { name: "外观与语言" }));

    expect(screen.getByRole("switch", { name: "液态玻璃" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "深色" })).toBeChecked();

    await user.click(screen.getByRole("radio", { name: "浅色" }));

    expect(document.documentElement).not.toHaveClass("dark");
    expect(document.documentElement).toHaveAttribute("data-liquid-glass");
    expect(document.documentElement).toHaveAttribute(
      "data-theme-palette",
      "rose",
    );
    await waitFor(() => expect(prefBodies).toEqual([{ themeMode: "light" }]));
  });

  it("toggles glass from the command palette with teal selected", async () => {
    const user = userEvent.setup();
    const prefBodies: Record<string, unknown>[] = [];
    let currentUser: UserDto = {
      ...BASE_USER,
      themePalette: "teal",
    };

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url === "/api/auth/me") {
        return okJson({
          user: currentUser,
          workspaces: [WORKSPACE],
        } satisfies AuthResponse);
      }
      if (url === "/api/auth/me/preferences" && method === "PATCH") {
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<
          string,
          unknown
        >;
        prefBodies.push(body);
        currentUser = { ...currentUser, ...body };
        return okJson(currentUser);
      }
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      if (url.includes("/tasks")) return okJson({ items: [] });
      return okJson({ items: [], unreadCount: 0 });
    });

    render(<App />);
    expect(await screen.findByRole("heading", { name: "今天" })).toBeInTheDocument();
    expect(document.documentElement).toHaveAttribute(
      "data-theme-palette",
      "teal",
    );

    // 1. Open CommandPalette -> enable Liquid Glass (searchable by keyword)
    await user.keyboard("{Control>}k{/Control}");
    const palette1 = await screen.findByRole("dialog", { name: "命令面板" });
    await user.type(within(palette1).getByPlaceholderText(/搜索任务/), "毛玻璃");
    await user.click(
      within(palette1).getByRole("option", { name: "开启液态玻璃" }),
    );

    expect(document.documentElement).toHaveAttribute("data-liquid-glass");
    expect(document.documentElement).toHaveAttribute("data-theme-palette", "teal");
    await waitFor(() =>
      expect(prefBodies).toEqual([{ liquidGlassEnabled: true }]),
    );

    await user.keyboard("{Control>}k{/Control}");
    const palette2 = await screen.findByRole("dialog", { name: "命令面板" });
    await user.click(
      within(palette2).getByRole("option", {
        name: "关闭液态玻璃",
      }),
    );

    expect(document.documentElement).not.toHaveAttribute("data-liquid-glass");
    expect(document.documentElement).toHaveAttribute(
      "data-theme-palette",
      "teal",
    );
    await waitFor(() =>
      expect(prefBodies).toEqual([
        { liquidGlassEnabled: true },
        { liquidGlassEnabled: false },
      ]),
    );
  });

  it("rolls back the glass switch when saving fails and can retry", async () => {
    const user = userEvent.setup();
    let shouldFailPatch = true;
    const prefBodies: Record<string, unknown>[] = [];
    let currentUser: UserDto = {
      ...BASE_USER,
      liquidGlassEnabled: true,
    };

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url === "/api/auth/me") {
        return okJson({
          user: currentUser,
          workspaces: [WORKSPACE],
        } satisfies AuthResponse);
      }
      if (url === "/api/auth/me/preferences" && method === "PATCH") {
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<
          string,
          unknown
        >;
        prefBodies.push(body);
        if (shouldFailPatch) {
          return okJson(
            {
              error: {
                code: "INTERNAL_ERROR",
                message: "Server error",
              },
            },
            500,
          );
        }
        currentUser = { ...currentUser, ...body };
        return okJson(currentUser);
      }
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      if (url.includes("/tasks")) return okJson({ items: [] });
      return okJson({ items: [], unreadCount: 0 });
    });

    render(<App />);
    expect(await screen.findByRole("heading", { name: "今天" })).toBeInTheDocument();
    expect(document.documentElement).toHaveAttribute("data-liquid-glass");

    // 1. Attempt exit while server returns 500 -> rolls back to liquid-glass with error toast
    await user.keyboard("{Control>}k{/Control}");
    const paletteFail = await screen.findByRole("dialog", { name: "命令面板" });
    await user.click(
      within(paletteFail).getByRole("option", {
        name: "关闭液态玻璃",
      }),
    );

    expect(await screen.findByText("无法保存偏好设置")).toBeInTheDocument();
    expect(document.documentElement).toHaveAttribute("data-liquid-glass");
    expect(window.localStorage.getItem(LIQUID_GLASS_STORAGE_KEY)).toBe("true");

    // Retry after the server recovers.
    shouldFailPatch = false;
    await user.keyboard("{Control>}k{/Control}");
    const paletteOk = await screen.findByRole("dialog", { name: "命令面板" });
    await user.click(
      within(paletteOk).getByRole("option", {
        name: "关闭液态玻璃",
      }),
    );

    expect(document.documentElement).not.toHaveAttribute("data-liquid-glass");
    expect(document.documentElement).toHaveAttribute(
      "data-theme-palette",
      "indigo",
    );
    expect(window.localStorage.getItem(THEME_PALETTE_STORAGE_KEY)).toBe(
      "indigo",
    );
    await waitFor(() =>
      expect(prefBodies).toEqual([
        { liquidGlassEnabled: false },
        { liquidGlassEnabled: false },
      ]),
    );
  });

  it("supports bilingual labels and search keywords in both zh-CN and en, and renders AuthView glass hooks", async () => {
    const user = userEvent.setup();
    const onToggleLiquidGlass = vi.fn();

    // English CommandPalette + keyword search ("liquid glass" & "frosted")
    window.localStorage.setItem(LOCALE_STORAGE_KEY, "en");
    const { rerender, unmount } = render(
      <I18nProvider>
        <CommandPalette
          open
          workspaceId={WORKSPACE.id}
          projects={[]}
          displayMode="list"
          liquidGlassEnabled={false}
          onToggleLiquidGlass={onToggleLiquidGlass}
          onClose={vi.fn()}
          onSelectTask={vi.fn()}
          onSelectNavigation={vi.fn()}
          onQuickAdd={vi.fn()}
          onToggleDisplayMode={vi.fn()}
          onCycleTheme={vi.fn()}
          onOpenTeamSettings={vi.fn()}
          onOpenNotifications={vi.fn()}
        />
      </I18nProvider>,
    );

    const searchInput = screen.getByPlaceholderText(/Search tasks/i);
    await user.type(searchInput, "frosted");
    const enableOptionEn = screen.getByRole("option", {
      name: "Enable Liquid Glass",
    });
    expect(enableOptionEn).toBeInTheDocument();
    await user.click(enableOptionEn);
    expect(onToggleLiquidGlass).toHaveBeenCalledTimes(1);

    // The active state exposes the disable action.
    rerender(
      <I18nProvider>
        <CommandPalette
          open
          workspaceId={WORKSPACE.id}
          projects={[]}
          displayMode="list"
          liquidGlassEnabled
          onToggleLiquidGlass={onToggleLiquidGlass}
          onClose={vi.fn()}
          onSelectTask={vi.fn()}
          onSelectNavigation={vi.fn()}
          onQuickAdd={vi.fn()}
          onToggleDisplayMode={vi.fn()}
          onCycleTheme={vi.fn()}
          onOpenTeamSettings={vi.fn()}
          onOpenNotifications={vi.fn()}
        />
      </I18nProvider>,
    );

    expect(
      screen.getByRole("option", {
        name: "Disable Liquid Glass",
      }),
    ).toBeInTheDocument();
    unmount();

    const currentUserEn: UserDto = {
      ...BASE_USER,
      locale: "en",
      liquidGlassEnabled: true,
    };
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === "/api/auth/me") {
        return okJson({
          user: currentUserEn,
          workspaces: [WORKSPACE],
        } satisfies AuthResponse);
      }
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      return okJson({ items: [], unreadCount: 0 });
    });

    window.history.replaceState(null, "", "#/settings/appearance");
    const appEn = render(<App />);
    const glassSwitch = await screen.findByRole("switch", { name: "Liquid Glass" });
    expect(glassSwitch).toBeChecked();
    appEn.unmount();

    // AuthView renders root canvas and auth-card glass hooks
    const authRender = render(
      <I18nProvider>
        <ThemeProvider>
          <AuthView onAuthenticated={vi.fn()} />
        </ThemeProvider>
      </I18nProvider>,
    );
    expect(
      authRender.container.querySelector('[data-glass-canvas="root"]'),
    ).not.toBeNull();
    expect(
      authRender.container.querySelector('[data-glass-surface="auth-card"]'),
    ).not.toBeNull();
  });

  it("preserves both appearance settings across workspace switches", async () => {
    const user = userEvent.setup();
    const prefBodies: Record<string, unknown>[] = [];
    let currentUser: UserDto = {
      ...BASE_USER,
      themePalette: "teal",
    };

    const taskB: TaskDto = {
      ...SAMPLE_TASK,
      id: "t-glass-b-1",
      workspaceId: WORKSPACE_B.id,
      title: "工作区 B 验收任务",
    };

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url === "/api/auth/me") {
        return okJson({
          user: currentUser,
          workspaces: [WORKSPACE, WORKSPACE_B],
        } satisfies AuthResponse);
      }
      if (url === "/api/auth/me/preferences" && method === "PATCH") {
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<
          string,
          unknown
        >;
        prefBodies.push(body);
        currentUser = { ...currentUser, ...body };
        return okJson(currentUser);
      }
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      if (url.includes(`/workspaces/${WORKSPACE_B.id}/tasks`)) {
        return okJson({ items: [taskB] });
      }
      if (url.includes("/tasks")) return okJson({ items: [SAMPLE_TASK] });
      return okJson({ items: [], unreadCount: 0 });
    });

    const { container } = render(<App />);
    expect(await screen.findByText(SAMPLE_TASK.title)).toBeInTheDocument();
    expect(document.documentElement).toHaveAttribute(
      "data-theme-palette",
      "teal",
    );

    // 1. Enable Liquid Glass in Workspace A (confirmed)
    await user.keyboard("{Control>}k{/Control}");
    const palette1 = await screen.findByRole("dialog", { name: "命令面板" });
    await user.click(
      within(palette1).getByRole("option", { name: "开启液态玻璃" }),
    );
    expect(document.documentElement).toHaveAttribute("data-liquid-glass");
    await waitFor(() =>
      expect(prefBodies).toEqual([{ liquidGlassEnabled: true }]),
    );

    // 2. Switch to Workspace B (causes WorkspaceShell to remount with new key)
    const switcher = container.querySelector(
      '[data-sidebar-surface="desktop"] [data-sidebar-trigger="workspace-switcher"]',
    );
    expect(switcher).not.toBeNull();
    await user.click(switcher as HTMLElement);
    await user.click(
      await screen.findByRole("menuitem", { name: /协作产品组/ }),
    );
    expect(await screen.findByText(taskB.title)).toBeInTheDocument();
    expect(document.documentElement).toHaveAttribute("data-liquid-glass");
    expect(document.documentElement).toHaveAttribute("data-theme-palette", "teal");

    // Disable the effect in Workspace B.
    await user.keyboard("{Control>}k{/Control}");
    const palette2 = await screen.findByRole("dialog", { name: "命令面板" });
    await user.click(
      within(palette2).getByRole("option", {
        name: "关闭液态玻璃",
      }),
    );

    expect(document.documentElement).not.toHaveAttribute("data-liquid-glass");
    expect(document.documentElement).toHaveAttribute(
      "data-theme-palette",
      "teal",
    );
    await waitFor(() =>
      expect(prefBodies).toEqual([
        { liquidGlassEnabled: true },
        { liquidGlassEnabled: false },
      ]),
    );
  });

  it("rolls back a failed palette change independently of the glass switch", async () => {
    const user = userEvent.setup();
    const prefBodies: Record<string, unknown>[] = [];
    let currentUser: UserDto = {
      ...BASE_USER,
      themePalette: "teal",
    };

    let releaseFailedRosePatch!: () => void;
    const failedRoseGate = new Promise<void>((resolve) => {
      releaseFailedRosePatch = resolve;
    });
    let roseAttempted = false;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url === "/api/auth/me") {
        return okJson({
          user: currentUser,
          workspaces: [WORKSPACE],
        } satisfies AuthResponse);
      }
      if (url === "/api/auth/me/preferences" && method === "PATCH") {
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<
          string,
          unknown
        >;
        prefBodies.push(body);
        if (body.themePalette === "rose" && !roseAttempted) {
          roseAttempted = true;
          await failedRoseGate;
          return okJson(
            {
              error: {
                code: "INTERNAL_ERROR",
                message: "Simulated failure",
              },
            },
            500,
          );
        }
        currentUser = { ...currentUser, ...body };
        return okJson(currentUser);
      }
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      if (url.includes("/tasks")) return okJson({ items: [SAMPLE_TASK] });
      return okJson({ items: [], unreadCount: 0 });
    });

    render(<App />);
    expect(await screen.findByText(SAMPLE_TASK.title)).toBeInTheDocument();
    expect(document.documentElement).toHaveAttribute(
      "data-theme-palette",
      "teal",
    );

    // 1. Enable Liquid Glass (confirmed)
    await user.keyboard("{Control>}k{/Control}");
    const palette1 = await screen.findByRole("dialog", { name: "命令面板" });
    await user.click(
      within(palette1).getByRole("option", { name: "开启液态玻璃" }),
    );
    await waitFor(() =>
      expect(prefBodies).toEqual([{ liquidGlassEnabled: true }]),
    );

    // 2. Open Settings -> Appearance and click "暮莓" (rose) while PATCH is delayed & will 500
    await user.click(
      screen.getByRole("button", { name: /^打开账户菜单（/ }),
    );
    await user.click(screen.getByRole("menuitem", { name: "设置" }));
    await user.click(screen.getByRole("button", { name: "外观与语言" }));

    await user.click(screen.getByRole("radio", { name: "暮莓" }));

    // Optimistic state briefly applies "rose"
    expect(document.documentElement).toHaveAttribute(
      "data-theme-palette",
      "rose",
    );

    // Release the failed color update and verify the confirmed color and effect.
    releaseFailedRosePatch();
    expect(await screen.findByText("无法保存偏好设置")).toBeInTheDocument();
    await waitFor(() =>
      expect(document.documentElement).toHaveAttribute(
        "data-theme-palette",
        "teal",
      ),
    );

    expect(screen.getByRole("switch", { name: "液态玻璃" })).toBeChecked();
    expect(document.documentElement).toHaveAttribute("data-liquid-glass");

    await user.click(screen.getByRole("button", { name: "返回任务" }));
    await user.keyboard("{Control>}k{/Control}");
    const palette2 = await screen.findByRole("dialog", { name: "命令面板" });
    await user.click(
      within(palette2).getByRole("option", {
        name: "关闭液态玻璃",
      }),
    );

    expect(document.documentElement).toHaveAttribute(
      "data-theme-palette",
      "teal",
    );
    await waitFor(() =>
      expect(prefBodies).toEqual([
        { liquidGlassEnabled: true },
        { themePalette: "rose" },
        { liquidGlassEnabled: false },
      ]),
    );
  });

  it("scopes glass styling, keeps accessibility fallbacks, and tags the notifications overlay", async () => {
    const user = userEvent.setup();
    let currentUser: UserDto = {
      ...BASE_USER,
      themePalette: "indigo",
    };

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url === "/api/auth/me") {
        return okJson({
          user: currentUser,
          workspaces: [WORKSPACE],
        } satisfies AuthResponse);
      }
      if (url === "/api/auth/me/preferences" && method === "PATCH") {
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<
          string,
          unknown
        >;
        currentUser = { ...currentUser, ...body };
        return okJson(currentUser);
      }
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      if (url.includes("/tasks")) return okJson({ items: [] });
      return okJson({ items: [], unreadCount: 0 });
    });


    window.history.replaceState(null, "", "#/settings/appearance");
    const { container } = render(<App />);

    const glassSwitch = await screen.findByRole("switch", {
      name: "液态玻璃",
    });
    expect(document.documentElement).not.toHaveAttribute("data-liquid-glass");

    // The brand badge keeps its variant when glass is disabled.
    expect(
      container.querySelector('[data-slot="badge"][data-variant="brand"]'),
    ).not.toBeNull();

    await user.click(glassSwitch);
    expect(document.documentElement).toHaveAttribute("data-liquid-glass");

    // 3. Return to workspace, verify TooltipTrigger-wrapped primary button keeps data-glass-button, and open NotificationCenter
    await user.click(screen.getByRole("button", { name: "返回任务" }));
    const newTaskButton = await screen.findByRole("button", {
      name: "新建任务",
    });
    expect(newTaskButton).toHaveAttribute("data-glass-button", "");
    await user.keyboard("{Control>}k{/Control}");
    const palette = await screen.findByRole("dialog", { name: "命令面板" });
    await user.click(
      within(palette).getByRole("option", { name: "打开通知中心" }),
    );
    expect(
      await screen.findByRole("dialog", { name: "通知中心" }),
    ).toBeInTheDocument();
    expect(
      document.querySelector('[data-glass-surface="notification-overlay"]'),
    ).not.toBeNull();
  });

  it("keeps blur independent of OS transparency and disables it for forced colors", () => {
    expect(indexCss).toContain('@import "./styles/liquid-glass.css"');
    expect(liquidGlassCss).not.toContain("prefers-reduced-transparency");
    expect(liquidGlassCss).toMatch(
      /@media \(forced-colors: active\) \{[^}]*--glass-filter: none;/,
    );
  });

  it("preserves draft input and native button and link semantics when enabling glass", async () => {
    const user = userEvent.setup();
    const inputRef = createRef<HTMLInputElement>();

    function Controls() {
      const { setLiquidGlass } = useTheme();
      return (
        <>
          <Input ref={inputRef} aria-label="Draft" />
          <Button onClick={() => setLiquidGlass(true)}>Use glass</Button>
          <Button asChild>
            <a href="#target">Continue</a>
          </Button>
        </>
      );
    }

    render(<ThemeProvider><Controls /></ThemeProvider>);
    const input = screen.getByRole("textbox", { name: "Draft" });
    const button = screen.getByRole("button", { name: "Use glass" });
    const link = screen.getByRole("link", { name: "Continue" });
    expect(button).toHaveAttribute("type", "button");
    expect(link).toHaveAttribute("href", "#target");
    expect(link).not.toHaveAttribute("type");

    await user.type(input, "unfinished");
    await user.click(button);

    expect(document.documentElement).toHaveAttribute("data-liquid-glass");
    expect(inputRef.current).toBe(input);
    expect(input).toHaveValue("unfinished");
  });

  it("migrates the old local palette to indigo with glass enabled before sign-in", () => {
    window.localStorage.setItem(THEME_PALETTE_STORAGE_KEY, "liquid-glass");
    render(<ThemeProvider><div /></ThemeProvider>);

    expect(document.documentElement).toHaveAttribute("data-theme-palette", "indigo");
    expect(document.documentElement).toHaveAttribute("data-liquid-glass");
    expect(window.localStorage.getItem(THEME_PALETTE_STORAGE_KEY)).toBe("indigo");
    expect(window.localStorage.getItem(LIQUID_GLASS_STORAGE_KEY)).toBe("true");
  });

  it("keeps Cloud light muted surfaces isolated via --bg-muted and aligns admin glass, focus rings, and forced-colors rules", () => {
    // Cloud light separates --bg-muted from white sidebar while Cloud dark & other palettes reset it to --bg-sidebar
    expect(indexCss).toMatch(/:root,\s*\[data-theme-palette\]\s*\{[^}]*--bg-muted:\s*var\(--bg-sidebar\);/);
    expect(indexCss).toMatch(/\[data-theme-palette="cloud"\]\s*\{[^}]*--bg-muted:\s*#(?!ffffff\b)[0-9a-f]{6};/i);
    expect(indexCss).toMatch(
      /\.dark\[data-theme-palette="cloud"\],\s*\.dark \[data-theme-palette="cloud"\]\s*\{[^}]*--bg-muted:\s*var\(--bg-sidebar\);/,
    );
    expect(indexCss).toMatch(
      /:root,\s*\[data-theme-palette\]\s*\{[^}]*--secondary:\s*var\(--bg-muted\);[^}]*--muted:\s*var\(--bg-muted\);/,
    );

    // Semantic high-contrast warning-text token defined on both :root and .dark and bridged to Tailwind
    expect(indexCss).toMatch(/:root\s*\{[^}]*--warning-text:\s*#[0-9a-f]{6};/i);
    expect(indexCss).toMatch(/\.dark\s*\{[^}]*--warning-text:\s*#[0-9a-f]{6};/i);
    expect(indexCss).toContain("--color-warning-text: var(--warning-text);");

    // Global forced-colors keeps distinct selected (1px inset) vs focus (2px outer) outlines across standard & glass modes,
    // and preserves inset focus offset inside the clipped admin settings subnav
    const forcedColorsStart = indexCss.indexOf("@media (forced-colors: active)");
    expect(forcedColorsStart).toBeGreaterThan(-1);
    const forcedColorsOpen = indexCss.indexOf("{", forcedColorsStart);
    let depth = 0;
    let forcedColorsEnd = -1;
    for (let i = forcedColorsOpen; i < indexCss.length; i += 1) {
      if (indexCss[i] === "{") depth += 1;
      else if (indexCss[i] === "}") {
        depth -= 1;
        if (depth === 0) {
          forcedColorsEnd = i;
          break;
        }
      }
    }
    expect(forcedColorsEnd).toBeGreaterThan(forcedColorsOpen);
    const forcedColorsBlock = indexCss.slice(forcedColorsOpen + 1, forcedColorsEnd);

    expect(forcedColorsBlock).toMatch(
      /\[data-glass-surface="admin-pill-bar"\] \[role="radio"\]\[aria-checked="true"\][^)]*\):not\(:focus-visible\)\s*\{\s*outline:\s*1px solid Highlight;\s*outline-offset:\s*-1px;\s*\}/,
    );
    expect(forcedColorsBlock).toMatch(
      /:focus-visible\s*\{\s*outline:\s*2px solid Highlight;\s*outline-offset:\s*2px;\s*\}/,
    );
    expect(forcedColorsBlock).toMatch(
      /\[data-glass-surface="admin-subnav"\] :is\(button, a\):focus-visible\s*\{\s*outline-offset:\s*-3px;\s*\}/,
    );

    // Both themes use the same selection contrast, including when glass is disabled.
    expect(indexCss).toMatch(
      /\[data-glass-surface="segmented"\],\s*\[data-glass-surface="admin-pill-bar"\]\) > button:is\([^)]*\)\s*\{[^}]*background-color:\s*var\(--brand-soft\);/,
    );
    expect(liquidGlassCss).toContain('[data-glass-surface="admin-subnav"]');
    expect(liquidGlassCss).toContain('[data-glass-surface="admin-warning-card"]');
    const bannerFocusMatch = liquidGlassCss.match(
      /button\[data-glass-surface="admin-banner"\]:focus-visible\s*\{([^}]*)\}/,
    );
    expect(bannerFocusMatch).not.toBeNull();
    const bannerFocusBody = bannerFocusMatch![1];
    expect(bannerFocusBody).toContain("0 0 0 2px var(--ring)");
    expect(bannerFocusBody.match(/var\(--glass-edge,\s*transparent\)/g)).toHaveLength(2);
    expect(bannerFocusBody).not.toMatch(/var\(--glass-edge\)/);
    expect(bannerFocusBody).toMatch(/var\(--glass-shadow,\s*transparent\)/);
    expect(bannerFocusBody).not.toMatch(/var\(--glass-shadow\)/);

    expect(liquidGlassCss).toContain('button[data-glass-surface="admin-warning-banner"]:focus-visible');
    expect(liquidGlassCss).toContain(':is(button, a):is(:hover, :focus-visible) > [data-slot="card"]');
    expect(liquidGlassCss).toMatch(
      /:where\(\[data-slot="card"\],\s*\[data-slot="sheet-content"\]\)\s*\[data-slot="card"\]\s*\{[^}]*(?:^|;\s*|\n\s*)backdrop-filter:\s*none;[^}]*box-shadow:\s*none;/m,
    );
  });

  it("defines Deep Refresh semantic tokens, Cloud sky-blue sidebar active surface, and multi-option segmented glass rules", () => {
    // 1. Semantic tokens in light (:root) and dark (.dark) plus Tailwind @theme inline bridges
    expect(indexCss).toMatch(/:root\s*\{[^}]*--danger-text:\s*#991b1b;/i);
    for (const token of [
      "--danger-text:",
      "--brand-badge-bg:",
      "--danger-badge-bg:",
      "--success-text:",
      "--success-soft:",
      "--warning-soft:",
      "--info:",
      "--info-text:",
      "--info-soft:",
      "--on-brand:",
    ]) {
      expect(indexCss).toContain(token);
    }
    for (const bridge of [
      "--color-brand-badge-bg: var(--brand-badge-bg);",
      "--color-danger-badge-bg: var(--danger-badge-bg);",
      "--color-success-text: var(--success-text);",
      "--color-success-soft: var(--success-soft);",
      "--color-warning-soft: var(--warning-soft);",
      "--color-danger-text: var(--danger-text);",
      "--color-info: var(--info);",
      "--color-info-text: var(--info-text);",
      "--color-info-soft: var(--info-soft);",
    ]) {
      expect(indexCss).toContain(bridge);
    }

    // Badge and destructive / destructive-outline Button variants use opaque high-contrast tokens (no hover:opacity-90 fade)
    const uiRender = render(
      <>
        <Badge variant="brand">品牌</Badge>
        <Badge variant="destructive">逾期</Badge>
        <Button variant="destructive">确认退出</Button>
        <Button variant="destructive-outline">拒绝</Button>
      </>,
    );
    expect(uiRender.getByText("品牌")).toHaveClass("bg-brand-badge-bg", "text-primary");
    expect(uiRender.getByText("逾期")).toHaveClass("bg-danger-badge-bg", "text-danger-text");
    expect(uiRender.getByRole("button", { name: "确认退出" })).toHaveClass("hover:bg-destructive-hover");
    expect(uiRender.getByRole("button", { name: "确认退出" })).not.toHaveClass("hover:opacity-90");
    expect(uiRender.getByRole("button", { name: "拒绝" })).toHaveClass("text-danger-text");
    uiRender.unmount();

    // Amber keeps distinct warning-text contrast from its warm brand in both light and dark modes
    expect(indexCss).toMatch(
      /\[data-theme-palette="amber"\]\s*\{[^}]*--warning-text:\s*#9a3412;/i,
    );
    expect(indexCss).toMatch(
      /\.dark\[data-theme-palette="amber"\],\s*\.dark \[data-theme-palette="amber"\]\s*\{[^}]*--warning-text:\s*#fdba74;/i,
    );

    // Cloud light sidebar uses soft sky-blue active pill surface
    expect(indexCss).toMatch(
      /:root\[data-theme-palette="cloud"\]:not\(\.dark\)\s+\[data-sidebar-surface\]\s*\{[^}]*--bg-active:\s*#e8f1fd;/i,
    );

    // 2. Liquid Glass scopes 2-option sliding thumb away from multi-option segmented bars, preserves interactive states, and raises active nav tint specificity
    expect(liquidGlassCss).toContain(
      '[data-glass-surface="segmented"]:not([data-segmented-count="multi"])',
    );
    expect(liquidGlassCss).not.toContain(
      '[data-glass-surface="segmented"][data-segmented-count="multi"]::before',
    );
    expect(liquidGlassCss).toContain(
      '[data-glass-surface="planning-panel"][data-drop-over="true"]',
    );
    expect(liquidGlassCss).toContain(
      '[data-glass-surface="settings-pane"] :where(label.bg-card, div.bg-card):not(:hover, :focus-within)',
    );
    expect(liquidGlassCss).toContain(
      '[data-glass-surface="settings-pane"] label.bg-card:is(:hover, :focus-within)',
    );
    expect(liquidGlassCss).toMatch(
      /:root\[data-liquid-glass\] \[data-glass-surface="settings-nav"\] button\[aria-current="page"\]\s*\{[^}]*background-color:\s*color-mix\(in srgb, var\(--primary\) 15%, var\(--glass-panel, var\(--card\)\)\);/,
    );
    for (const surface of [
      "inspector-well",
      "settings-nav",
      "settings-pane",
      "planning-panel",
      "filter-toolbar",
      "site-notice",
    ]) {
      expect(liquidGlassCss).toContain(`[data-glass-surface="${surface}"]`);
    }

    // 3. TaskCalendarView marks its 4-button mode switcher with data-segmented-count="multi" and renders accessible non-color indicators
    const calendarDate = new Date("2026-12-16T12:00:00");
    const project = {
      id: "p-cal",
      workspaceId: WORKSPACE.id,
      name: "品牌焕新",
      description: null,
      color: "#0C7068",
      isArchived: false,
      sortOrder: 0,
      openTaskCount: 1,
      createdAt: "2026-01-10T08:00:00Z",
    };
    const calendarTask: TaskDto = {
      ...SAMPLE_TASK,
      id: "t-cal-1",
      projectId: project.id,
      title: "检查四键分段栏",
      priority: "urgent",
      dueAt: "2026-12-16T15:00:00",
      assigneeId: null,
      assignee: null,
      isArchived: false,
    };
    const { container, unmount: unmountCalendar } = render(
      <I18nProvider>
        <ThemeProvider>
          <TaskCalendarView
            date={calendarDate}
            mode="month"
            tasks={[calendarTask]}
            projectsById={new Map([[project.id, project]])}
            loading={false}
            onChangeDate={vi.fn()}
            onChangeMode={vi.fn()}
            onAddTask={vi.fn()}
            onSelectTask={vi.fn()}
            onMoveTask={vi.fn(async () => undefined)}
            onPatchTask={vi.fn(async () => true)}
          />
        </ThemeProvider>
      </I18nProvider>,
    );

    const modeGroup = container.querySelector('[data-glass-surface="segmented"]') as HTMLElement;
    expect(modeGroup).not.toBeNull();
    expect(modeGroup).toHaveAttribute("data-segmented-count", "multi");
    expect(within(modeGroup).getAllByRole("button")).toHaveLength(4);
    const taskButton = screen.getByRole("button", { name: /^检查四键分段栏/ });
    expect(taskButton.querySelector('[data-calendar-project-dot="p-cal"]')).not.toBeNull();
    const priorityDot = taskButton.querySelector('[data-calendar-priority-dot="urgent"]');
    expect(priorityDot).not.toBeNull();
    expect(priorityDot).toHaveClass("rotate-45");
    expect(taskButton).toHaveTextContent("品牌焕新");
    expect(taskButton).toHaveTextContent("紧急");
    expect(taskButton).toHaveAccessibleName(/品牌焕新/);
    expect(taskButton).toHaveAccessibleName(/紧急/);
    unmountCalendar();

    // 4. KanbanBoardView 3-option group-by switcher sets data-segmented-count="multi", while WorkspaceHeader 2-option switcher omits it
    const kanbanRender = render(
      <I18nProvider>
        <ThemeProvider>
          <TooltipProvider>
            <WorkspaceHeader
              navigation={{ kind: "view", view: "today" }}
              activeProject={null}
              displayMode="board"
              filters={{ ...EMPTY_TASK_FILTERS, priority: "high" }}
              members={MEMBERS}
              tags={[]}
              taskCount={1}
              completedTaskCount={0}
              sidebarCollapsedDesktop={false}
              onExpandDesktopSidebar={vi.fn()}
              onChangeDisplayMode={vi.fn()}
              onChangeFilters={vi.fn()}
              onNewTaskClick={vi.fn()}
              onOpenMobileSidebar={vi.fn()}
            />
            <KanbanBoardView
              tasks={[calendarTask]}
              projectsById={new Map([[project.id, project]])}
              members={MEMBERS}
              navigation={{ kind: "view", view: "today" }}
              selectedTaskId={null}
              loading={false}
              onSelectTask={vi.fn()}
              onToggleComplete={vi.fn()}
              onCreateTask={vi.fn(async () => undefined)}
              onPatchTask={vi.fn(async () => true)}
              onReorderTasks={vi.fn()}
            />
          </TooltipProvider>
        </ThemeProvider>
      </I18nProvider>,
    );

    expect(kanbanRender.container.querySelector('[data-glass-surface="filter-toolbar"]')).toBeInTheDocument();
    const headerSwitcher = within(kanbanRender.container).getByRole("group", { name: "视图模式" });
    expect(headerSwitcher).toHaveAttribute("data-glass-surface", "segmented");
    expect(headerSwitcher).not.toHaveAttribute("data-segmented-count", "multi");
    expect(within(headerSwitcher).getAllByRole("button")).toHaveLength(2);
    const headerCountBadge = within(kanbanRender.container).getByText("筛选结果 1 未完成 · 0 已完成");
    expect(headerCountBadge).toHaveClass("bg-brand-badge-bg", "text-primary");
    expect(headerCountBadge).not.toHaveClass("bg-brand-soft");
    const clearFiltersBtn = within(kanbanRender.container).getByRole("button", { name: "清除 (1)" });
    expect(clearFiltersBtn).toHaveClass("hover:bg-brand-badge-bg");
    expect(clearFiltersBtn).not.toHaveClass("hover:bg-brand-soft");

    const kanbanGroupBy = within(kanbanRender.container).getByRole("group", { name: "看板分组" });
    expect(kanbanGroupBy).toHaveAttribute("data-glass-surface", "segmented");
    expect(kanbanGroupBy).toHaveAttribute("data-segmented-count", "multi");
    expect(within(kanbanGroupBy).getAllByRole("button")).toHaveLength(3);
    kanbanRender.unmount();

    // 5. PlanningTimeline completed normal & conflict cards avoid opacity-60 washout and use accessible surface colors
    const day = new Date(2026, 11, 16, 0, 0, 0);
    const plannedStart = new Date(2026, 11, 16, 9, 0, 0).toISOString();
    const plannedEnd = new Date(2026, 11, 16, 10, 0, 0).toISOString();
    const doneNormalTask: TaskDto = {
      ...SAMPLE_TASK,
      id: "t-plan-done-normal",
      title: "已完成普通排期",
      status: "done",
      plannedStartAt: new Date(2026, 11, 16, 11, 0, 0).toISOString(),
      plannedEndAt: new Date(2026, 11, 16, 12, 0, 0).toISOString(),
    };
    const doneConflictA: TaskDto = {
      ...SAMPLE_TASK,
      id: "t-plan-done-conflict-a",
      title: "已完成冲突排期A",
      status: "done",
      plannedStartAt: plannedStart,
      plannedEndAt: plannedEnd,
    };
    const activeConflictB: TaskDto = {
      ...SAMPLE_TASK,
      id: "t-plan-conflict-b",
      title: "进行中冲突排期B",
      status: "todo",
      plannedStartAt: plannedStart,
      plannedEndAt: plannedEnd,
    };
    const planRender = render(
      <I18nProvider>
        <ThemeProvider>
          <PlanningTimeline
            days={[day]}
            tasks={[doneNormalTask, doneConflictA, activeConflictB]}
            loading={false}
            onPatchTask={vi.fn(async () => true)}
            onSelectTask={vi.fn()}
          />
        </ThemeProvider>
      </I18nProvider>,
    );
    const doneNormalCard = within(planRender.container)
      .getByRole("button", { name: /已完成普通排期/ })
      .closest("div") as HTMLElement;
    expect(doneNormalCard).toHaveClass("bg-muted", "text-text-secondary", "line-through");
    expect(doneNormalCard).not.toHaveClass("opacity-60");

    const doneConflictCard = within(planRender.container)
      .getByRole("button", { name: /已完成冲突排期A/ })
      .closest("div") as HTMLElement;
    expect(doneConflictCard).toHaveClass("bg-warning-soft", "text-warning-text", "line-through");
    expect(doneConflictCard).not.toHaveClass("opacity-60");
    planRender.unmount();
  });

  it("renders high-contrast opaque highlight mark for CommandPalette Dashboard search matches", async () => {
    const user = userEvent.setup();
    render(
      <I18nProvider>
        <ThemeProvider>
          <CommandPalette
            open
            workspaceId={WORKSPACE.id}
            projects={[]}
            displayMode="list"
            onClose={vi.fn()}
            onSelectTask={vi.fn()}
            onSelectNavigation={vi.fn()}
            onQuickAdd={vi.fn()}
            onToggleDisplayMode={vi.fn()}
            onCycleTheme={vi.fn()}
            onOpenTeamSettings={vi.fn()}
            onOpenNotifications={vi.fn()}
          />
        </ThemeProvider>
      </I18nProvider>,
    );
    const searchInput = await screen.findByRole("combobox", { name: "命令面板" });
    await user.type(searchInput, "工作台");
    const dashboardOption = await screen.findByRole("option", { name: /前往工作台/ });
    const highlightMark = dashboardOption.querySelector("mark");
    expect(highlightMark).not.toBeNull();
    expect(highlightMark).toHaveTextContent("工作台");
    expect(highlightMark).toHaveClass("bg-brand-badge-bg", "text-primary");
    expect(highlightMark).not.toHaveClass("bg-primary/15");
  });

  it("uses high-contrast hover:text-danger-text on DatePicker Clear button", async () => {
    const user = userEvent.setup();
    render(
      <I18nProvider>
        <ThemeProvider>
          <DatePicker
            value="2026-12-16"
            onChange={vi.fn()}
            placeholder="选择日期"
            ariaLabel="注册起始日期"
          />
        </ThemeProvider>
      </I18nProvider>,
    );
    await user.click(screen.getByRole("button", { name: "注册起始日期" }));
    const popover = await screen.findByRole("dialog", { name: "注册起始日期" });
    const clearBtn = within(popover).getByRole("button", { name: "清除" });
    expect(clearBtn).toHaveClass("hover:text-danger-text");
    expect(clearBtn).not.toHaveClass("hover:text-destructive");
  });

  it("meets WCAG AA (>= 4.5) on actual sRGB composite backgrounds across all 10 theme modes and component surfaces", () => {
    type Rgb = [number, number, number];
    const hexToRgb = (hex: string): Rgb => {
      const clean = hex.replace("#", "").trim();
      return [
        parseInt(clean.slice(0, 2), 16),
        parseInt(clean.slice(2, 4), 16),
        parseInt(clean.slice(4, 6), 16),
      ];
    };
    const mix = (c1: Rgb, c2: Rgb, p1: number): Rgb => [
      c1[0] * p1 + c2[0] * (1 - p1),
      c1[1] * p1 + c2[1] * (1 - p1),
      c1[2] * p1 + c2[2] * (1 - p1),
    ];
    const relLum = ([r, g, b]: Rgb) => {
      const channel = (v: number) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    };
    const contrastRatio = (c1: Rgb, c2: Rgb) => {
      const l1 = relLum(c1);
      const l2 = relLum(c2);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };

    const readBlock = (pattern: RegExp, source = indexCss) => {
      const match = source.match(pattern);
      expect(match).not.toBeNull();
      return match![1];
    };
    const readHexVar = (block: string, name: string) => {
      const match = block.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6});`));
      expect(match, `missing ${name}`).not.toBeNull();
      return hexToRgb(match![1]);
    };
    const readCssProp = (block: string, name: string) => {
      const match = block.match(new RegExp(`^\\s*${name}:\\s*([^;]+);`, "m"));
      expect(match, `missing ${name}`).not.toBeNull();
      return match![1].trim();
    };

    const readRgbaVar = (block: string, name: string): { rgb: Rgb; alpha: number } => {
      const match = block.match(
        new RegExp(`${name}:\\s*rgba\\((\\d+),\\s*(\\d+),\\s*(\\d+),\\s*([0-9.]+)\\);`),
      );
      expect(match, `missing ${name}`).not.toBeNull();
      return {
        rgb: [Number(match![1]), Number(match![2]), Number(match![3])],
        alpha: Number(match![4]),
      };
    };

    type Rgba = { rgb: Rgb; alpha: number };
    const over = (fg: Rgba, bg: Rgb): Rgb => mix(fg.rgb, bg, fg.alpha);
    const splitTopLevelCommas = (input: string): string[] => {
      const parts: string[] = [];
      let depth = 0;
      let start = 0;
      for (let i = 0; i < input.length; i++) {
        if (input[i] === "(") depth++;
        else if (input[i] === ")") depth--;
        else if (input[i] === "," && depth === 0) {
          parts.push(input.slice(start, i).trim());
          start = i + 1;
        }
      }
      parts.push(input.slice(start).trim());
      return parts;
    };
    const resolveCssColor = (raw: string, vars: Record<string, Rgba | string>): Rgba => {
      const expr = raw.trim();
      if (expr === "transparent") return { rgb: [0, 0, 0], alpha: 0 };
      if (/^#[0-9a-fA-F]{6}$/.test(expr)) return { rgb: hexToRgb(expr), alpha: 1 };
      if (/^#[0-9a-fA-F]{3}$/.test(expr)) {
        const expanded = `#${expr[1]}${expr[1]}${expr[2]}${expr[2]}${expr[3]}${expr[3]}`;
        return { rgb: hexToRgb(expanded), alpha: 1 };
      }
      const rgbMatch = expr.match(/^rgba?\(\s*(\d+)\s*[,\s]\s*(\d+)\s*[,\s]\s*(\d+)\s*(?:[,/]\s*([0-9.]+)\s*)?\)$/);
      if (rgbMatch) {
        return {
          rgb: [Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3])],
          alpha: rgbMatch[4] === undefined ? 1 : Number(rgbMatch[4]),
        };
      }
      if (expr.startsWith("var(") && expr.endsWith(")")) {
        const [varName, fallback] = splitTopLevelCommas(expr.slice(4, -1));
        const val = vars[varName];
        if (val !== undefined) {
          return typeof val === "string" ? resolveCssColor(val, vars) : val;
        }
        if (fallback !== undefined) return resolveCssColor(fallback, vars);
        throw new Error(`Unresolved CSS variable: ${varName}`);
      }
      if (expr.startsWith("color-mix(") && expr.endsWith(")")) {
        const parts = splitTopLevelCommas(expr.slice(10, -1));
        expect(parts[0]).toBe("in srgb");
        const parseSide = (side: string): { color: Rgba; weight: number | null } => {
          const pctMatch = side.match(/^(.*)\s+([0-9.]+)%$/);
          if (pctMatch) {
            return {
              color: resolveCssColor(pctMatch[1], vars),
              weight: Number(pctMatch[2]) / 100,
            };
          }
          return { color: resolveCssColor(side, vars), weight: null };
        };
        const a = parseSide(parts[1]);
        const b = parseSide(parts[2]);
        const w1 = a.weight ?? (b.weight !== null ? 1 - b.weight : 0.5);
        const w2 = b.weight ?? 1 - w1;
        const outAlpha = w1 * a.color.alpha + w2 * b.color.alpha;
        if (outAlpha === 0) return { rgb: [0, 0, 0], alpha: 0 };
        const rgb = [0, 1, 2].map(
          (i) => (w1 * a.color.alpha * a.color.rgb[i] + w2 * b.color.alpha * b.color.rgb[i]) / outAlpha,
        ) as Rgb;
        return { rgb, alpha: outAlpha };
      }
      throw new Error(`Unsupported CSS color expression: ${expr}`);
    };

    const lightGlassBlock = readBlock(/:root\[data-liquid-glass\]\s*\{([^}]*)\}/, liquidGlassCss);
    const darkGlassBlock = readBlock(/:root:where\(\.dark\)\[data-liquid-glass\]\s*\{([^}]*)\}/, liquidGlassCss);
    const glassActiveSettingsExpr = readCssProp(
      readBlock(
        /:root\[data-liquid-glass\] \[data-glass-surface="settings-nav"\] button\[aria-current="page"\]\s*\{([^}]*)\}/,
        liquidGlassCss,
      ),
      "background-color",
    );
    const sidebarSelection = readBlock(
      /:root\[data-liquid-glass\] \[data-sidebar-nav\] button\[aria-current="page"\]\s*\{([^}]*)\}/,
      liquidGlassCss,
    );
    const sidebarHighlight = readBlock(
      /:root\[data-liquid-glass\] \[data-sidebar-nav\] button\[aria-current="page"\]::before\s*\{([^}]*)\}/,
      liquidGlassCss,
    );
    const lightGlassSurfaceExpr = readCssProp(lightGlassBlock, "--glass-surface");
    const lightGlassPanelExpr = readCssProp(lightGlassBlock, "--glass-panel");
    const lightGlassNavExpr = readCssProp(lightGlassBlock, "--glass-navigation");
    const darkGlassSurfaceExpr = readCssProp(darkGlassBlock, "--glass-surface");
    const darkGlassPanelExpr = readCssProp(darkGlassBlock, "--glass-panel");
    const darkGlassNavExpr = readCssProp(darkGlassBlock, "--glass-navigation");

    const lightRoot = readBlock(/:root\s*\{([^}]*)\}/);
    const darkRoot = readBlock(/\.dark\s*\{([^}]*)\}/);
    const cloudSidebarActive = readHexVar(
      readBlock(/:root\[data-theme-palette="cloud"\]:not\(\.dark\)\s+\[data-sidebar-surface\]\s*\{([^}]*)\}/),
      "--bg-active",
    );

    const lightDanger = readHexVar(lightRoot, "--danger");
    const lightDangerHover = readHexVar(lightRoot, "--danger-hover");
    const lightDangerText = readHexVar(lightRoot, "--danger-text");
    const lightDangerSoft = readRgbaVar(lightRoot, "--danger-soft");
    const lightDangerFg = readHexVar(lightRoot, "--destructive-foreground");
    const lightSuccessText = readHexVar(lightRoot, "--success-text");
    const lightSuccessSoft = readRgbaVar(lightRoot, "--success-soft");
    const lightWarningText = readHexVar(lightRoot, "--warning-text");
    const lightWarningSoft = readRgbaVar(lightRoot, "--warning-soft");
    const lightInfoText = readHexVar(lightRoot, "--info-text");
    const lightInfoSoft = readRgbaVar(lightRoot, "--info-soft");
    const lightOnBrand = readHexVar(lightRoot, "--on-brand");

    const darkDanger = readHexVar(darkRoot, "--danger");
    const darkDangerHover = readHexVar(darkRoot, "--danger-hover");
    const darkDangerText = readHexVar(darkRoot, "--danger-text");
    const darkDangerSoft = readRgbaVar(darkRoot, "--danger-soft");
    const darkDangerFg = readHexVar(darkRoot, "--destructive-foreground");
    const darkSuccessText = readHexVar(darkRoot, "--success-text");
    const darkSuccessSoft = readRgbaVar(darkRoot, "--success-soft");
    const darkWarningText = readHexVar(darkRoot, "--warning-text");
    const darkWarningSoft = readRgbaVar(darkRoot, "--warning-soft");
    const darkInfoText = readHexVar(darkRoot, "--info-text");
    const darkInfoSoft = readRgbaVar(darkRoot, "--info-soft");
    const darkOnBrand = readHexVar(darkRoot, "--on-brand");

    expect(contrastRatio(lightDangerFg, lightDanger), "light destructive button").toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(lightDangerFg, lightDangerHover), "light destructive button hover").toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(darkDangerFg, darkDanger), "dark destructive button").toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(darkDangerFg, darkDangerHover), "dark destructive button hover").toBeGreaterThanOrEqual(4.5);

    for (const palette of THEME_PALETTES) {
      const lightBlock =
        palette === "indigo"
          ? readBlock(/:root,\s*\[data-theme-palette="indigo"\]\s*\{([^}]*)\}/)
          : readBlock(new RegExp(`(?<!\\.dark)\\[data-theme-palette="${palette}"\\]\\s*\\{([^}]*)\\}`));
      const darkBlock =
        palette === "indigo"
          ? readBlock(/:root\.dark,\s*\.dark\[data-theme-palette="indigo"\],\s*\.dark \[data-theme-palette="indigo"\]\s*\{([^}]*)\}/)
          : readBlock(new RegExp(`\\.dark\\[data-theme-palette="${palette}"\\],\\s*\\.dark \\[data-theme-palette="${palette}"\\]\\s*\\{([^}]*)\\}`));

      for (const [mode, block] of [
        ["light", lightBlock],
        ["dark", darkBlock],
      ] as const) {
        const isDark = mode === "dark";
        const canvas = readHexVar(block, "--bg-canvas");
        const sidebar = readHexVar(block, "--bg-sidebar");
        const surface = readHexVar(block, "--bg-surface");
        const popover = readHexVar(block, "--bg-elevated");
        const active = palette === "cloud" && !isDark ? cloudSidebarActive : readHexVar(block, "--bg-active");
        const brand = readHexVar(block, "--brand");
        const brandHover = readHexVar(block, "--brand-hover");
        const textPrimary = readHexVar(block, "--text-primary");
        const textSecondary = readHexVar(block, "--text-secondary");
        const textMuted = readHexVar(block, "--text-muted");
        const onBrand = isDark ? darkOnBrand : lightOnBrand;
        const danger = isDark ? darkDanger : lightDanger;
        const dangerText = isDark ? darkDangerText : lightDangerText;
        const dangerSoft = isDark ? darkDangerSoft : lightDangerSoft;
        const successText = isDark ? darkSuccessText : lightSuccessText;
        const successSoft = isDark ? darkSuccessSoft : lightSuccessSoft;
        const warningText =
          palette === "amber"
            ? readHexVar(block, "--warning-text")
            : isDark
              ? darkWarningText
              : lightWarningText;
        const warningSoft =
          palette === "amber"
            ? readRgbaVar(block, "--warning-soft")
            : isDark
              ? darkWarningSoft
              : lightWarningSoft;
        const infoText = isDark ? darkInfoText : lightInfoText;
        const infoSoft = isDark ? darkInfoSoft : lightInfoSoft;

        // Full base C2 WCAG AA matrix: primary/secondary/muted ink, brand/on-brand, and all 4 semantic soft pairs
        const mutedBg =
          palette === "cloud" && !isDark
            ? readHexVar(block, "--bg-muted")
            : sidebar;
        const cssVars: Record<string, Rgba | string> = {
          "--card": { rgb: surface, alpha: 1 },
          "--popover": { rgb: popover, alpha: 1 },
          "--bg-sidebar": { rgb: sidebar, alpha: 1 },
          "--primary": { rgb: brand, alpha: 1 },
          "--foreground": { rgb: textPrimary, alpha: 1 },
          "--glass-selection": readCssProp(isDark ? darkGlassBlock : lightGlassBlock, "--glass-selection"),
          "--glass-surface": isDark ? darkGlassSurfaceExpr : lightGlassSurfaceExpr,
          "--glass-panel": isDark ? darkGlassPanelExpr : lightGlassPanelExpr,
          "--glass-navigation": isDark ? darkGlassNavExpr : lightGlassNavExpr,
        };
        const glassSurfaceColor = resolveCssColor("var(--glass-surface)", cssVars);
        const glassPanelColor = resolveCssColor("var(--glass-panel)", cssVars);
        const glassNavColor = resolveCssColor("var(--glass-navigation)", cssVars);
        const glassSurfaceBg = over(glassSurfaceColor, canvas);
        const glassPopoverOverCanvas = over(glassPanelColor, canvas);
        const scrimOverCanvas = mix([0, 0, 0], canvas, 0.45);
        const scrimOverWhite = mix([0, 0, 0], [255, 255, 255], 0.45);
        const glassModalOverCanvas = over(glassPanelColor, scrimOverCanvas);
        const glassModalOverWhite = over(glassPanelColor, scrimOverWhite);
        const glassInspectorFooterBg = mix(canvas, glassModalOverCanvas, 0.7);
        for (const [label, fg, bg] of [
          ["primary on canvas", textPrimary, canvas],
          ["primary on sidebar", textPrimary, sidebar],
          ["primary on surface", textPrimary, surface],
          ["primary on popover", textPrimary, popover],
          ["primary on active", textPrimary, active],
          ["secondary on canvas", textSecondary, canvas],
          ["secondary on sidebar", textSecondary, sidebar],
          ["secondary on surface", textSecondary, surface],
          ["secondary on active", textSecondary, active],
          ["secondary on muted", textSecondary, mutedBg],
          ["muted on canvas", textMuted, canvas],
          ["muted on sidebar", textMuted, sidebar],
          ["muted on surface", textMuted, surface],
          ["muted on popover (calendar outside days)", textMuted, popover],
          ["muted on glass popover (calendar outside days)", textMuted, glassPopoverOverCanvas],
          ["muted on glass modal", textMuted, glassModalOverCanvas],
          ["muted on muted", textMuted, mutedBg],
          ["brand on surface", brand, surface],
          ["on-brand on brand", onBrand, brand],
          ["on-brand on brand-hover", onBrand, brandHover],
          ["danger-text on canvas (settings pane)", dangerText, canvas],
          ["danger-text on glass modal over white (dialogs)", dangerText, glassModalOverWhite],
          ["danger-text on glass modal over canvas (dialogs)", dangerText, glassModalOverCanvas],
          ["danger-text on glass inspector footer", dangerText, glassInspectorFooterBg],
          ["danger-text on danger-soft (surface)", dangerText, mix(dangerSoft.rgb, surface, dangerSoft.alpha)],
          ["danger-text on danger-soft (muted outside-month calendar)", dangerText, mix(dangerSoft.rgb, mutedBg, dangerSoft.alpha)],
          ["primary on danger-soft (muted outside-month calendar)", textPrimary, mix(dangerSoft.rgb, mutedBg, dangerSoft.alpha)],
          ["danger-text on danger-soft (glass)", dangerText, mix(dangerSoft.rgb, glassSurfaceBg, dangerSoft.alpha)],
          ["success-text on success-soft (surface)", successText, mix(successSoft.rgb, surface, successSoft.alpha)],
          ["success-text on success-soft (glass)", successText, mix(successSoft.rgb, glassSurfaceBg, successSoft.alpha)],
          ["warning-text on warning-soft (surface)", warningText, mix(warningSoft.rgb, surface, warningSoft.alpha)],
          ["warning-text on warning-soft (glass)", warningText, mix(warningSoft.rgb, glassSurfaceBg, warningSoft.alpha)],
          ["info-text on info-soft (surface)", infoText, mix(infoSoft.rgb, surface, infoSoft.alpha)],
          ["info-text on info-soft (glass)", infoText, mix(infoSoft.rgb, glassSurfaceBg, infoSoft.alpha)],
        ] as const) {
          expect(contrastRatio(fg, bg), `${palette}-${mode} ${label}`).toBeGreaterThanOrEqual(4.5);
        }

        const badgeMix = isDark ? 0.16 : 0.10;
        const brandBadgeBg = mix(brand, surface, badgeMix);
        const dangerBadgeBg = mix(danger, surface, badgeMix);
        expect(
          contrastRatio(brand, brandBadgeBg),
          `${palette}-${mode} brand badge & header count`,
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          contrastRatio(dangerText, dangerBadgeBg),
          `${palette}-${mode} danger badge`,
        ).toBeGreaterThanOrEqual(4.5);

        // Bulk review bar alert (>100 items) & selected count: bg-brand-soft/60 composited on canvas (and Cloud Light glow & haze)
        const bulkBarBg = mix(brand, canvas, badgeMix * 0.6);
        expect(
          contrastRatio(dangerText, bulkBarBg),
          `${palette}-${mode} bulk review error`,
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          contrastRatio(textPrimary, bulkBarBg),
          `${palette}-${mode} bulk review selected count`,
        ).toBeGreaterThanOrEqual(4.5);
        if (palette === "cloud" && !isDark) {
          const glow = readHexVar(block, "--cloud-glow");
          const haze = readHexVar(block, "--cloud-haze");
          expect(
            contrastRatio(dangerText, mix(brand, glow, badgeMix * 0.6)),
            "cloud-light bulk review error on glow",
          ).toBeGreaterThanOrEqual(4.5);
          expect(
            contrastRatio(textPrimary, mix(brand, glow, badgeMix * 0.6)),
            "cloud-light bulk review selected count on glow",
          ).toBeGreaterThanOrEqual(4.5);
          expect(
            contrastRatio(textPrimary, mix(brand, haze, badgeMix * 0.6)),
            "cloud-light bulk review selected count on haze",
          ).toBeGreaterThanOrEqual(4.5);
        }

        // Liquid Glass active sidebar surface parsed directly from liquid-glass.css
        const navBg = over(glassNavColor, canvas);
        const glassActiveSidebarColor = resolveCssColor(readCssProp(sidebarHighlight, "background-color"), cssVars);
        const glassActiveSidebarBg = over(glassActiveSidebarColor, navBg);
        const selectionText = resolveCssColor(readCssProp(sidebarSelection, "color"), cssVars);
        expect(
          contrastRatio(selectionText.rgb, glassActiveSidebarBg),
          `${palette}-${mode} selected sidebar label`,
        ).toBeGreaterThanOrEqual(4.5);
        const settingsBg = over(resolveCssColor(glassActiveSettingsExpr, cssVars), navBg);
        expect(
          contrastRatio(textSecondary, settingsBg),
          `${palette}-${mode} selected settings count`,
        ).toBeGreaterThanOrEqual(4.5);

        // Selected sidebar secondary count uses text-text-secondary on both standard and Liquid Glass active surfaces
        expect(
          contrastRatio(textSecondary, active),
          `${palette}-${mode} selected sidebar count (standard)`,
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          contrastRatio(textSecondary, glassActiveSidebarBg),
          `${palette}-${mode} selected sidebar count (liquid glass)`,
        ).toBeGreaterThanOrEqual(4.5);

        // PlanningTimeline completed normal card (text-text-secondary on --bg-muted) & conflict card (warning-text on warning-soft)
        expect(
          contrastRatio(textSecondary, mutedBg),
          `${palette}-${mode} completed planning card`,
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          contrastRatio(warningText, mix(warningSoft.rgb, surface, warningSoft.alpha)),
          `${palette}-${mode} completed conflict planning card`,
        ).toBeGreaterThanOrEqual(4.5);

        // DatePicker & TaskInspector Clear ghost button hover (text-danger-text on --bg-hover)
        const hoverBg = readHexVar(block, "--bg-hover");
        expect(
          contrastRatio(dangerText, hoverBg),
          `${palette}-${mode} clear button hover:text-danger-text on accent`,
        ).toBeGreaterThanOrEqual(4.5);

        // Destructive outline/ghost hover over bulk bar and Liquid Glass active sidebar
        const dangerSoftAlpha = isDark ? 0.14 : 0.10;
        expect(
          contrastRatio(dangerText, mix(danger, bulkBarBg, dangerSoftAlpha)),
          `${palette}-${mode} destructive hover on bulk bar`,
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          contrastRatio(dangerText, mix(danger, glassActiveSidebarBg, dangerSoftAlpha)),
          `${palette}-${mode} destructive hover on glass active sidebar`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }

    // Verify Sidebar renders selected count with text-text-secondary (not text-muted-foreground)
    const sidebarRender = render(
      <I18nProvider>
        <ThemeProvider>
          <TooltipProvider>
            <Sidebar
              user={BASE_USER}
              workspaces={[WORKSPACE]}
              activeWorkspace={WORKSPACE}
              summary={SUMMARY}
              projects={[
                {
                  id: "p-1",
                  workspaceId: WORKSPACE.id,
                  name: "核心项目",
                  description: null,
                  color: "#4f46e5",
                  isArchived: false,
                  sortOrder: 0,
                  openTaskCount: 7,
                  createdAt: "2026-01-10T08:00:00Z",
                },
              ]}
              tags={[]}
              navigation={{ kind: "view", view: "today" }}
              selectedTagFilterId={null}
              unreadNotifications={0}
              isCollapsedDesktop={false}
              isOpenMobile={false}
              settingsPageOpen={false}
              onToggleCollapseDesktop={vi.fn()}
              onCloseMobile={vi.fn()}
              onSelectWorkspace={vi.fn()}
              onSelectNavigation={vi.fn()}
              onToggleTagFilter={vi.fn()}
              onOpenCommandPalette={vi.fn()}
              onOpenNotifications={vi.fn()}
              onOpenTeamModal={vi.fn()}
              onCreateProject={vi.fn()}
              onEditProject={vi.fn()}
              onToggleArchiveProject={vi.fn()}
              onDeleteProject={vi.fn()}
              onCreateTag={vi.fn()}
              onEditTag={vi.fn()}
              onDeleteTag={vi.fn()}
              onOpenSettings={vi.fn()}
              onLogout={vi.fn()}
            />
          </TooltipProvider>
        </ThemeProvider>
      </I18nProvider>,
    );
    const selectedTodayBtn = within(sidebarRender.container).getByRole("button", { name: /^今天/ });
    expect(selectedTodayBtn).toHaveAttribute("aria-current", "page");
    const todayCountSpan = within(selectedTodayBtn).getByText(String(SUMMARY.todayCount));
    expect(todayCountSpan).toHaveClass("text-text-secondary");
    expect(todayCountSpan).not.toHaveClass("text-muted-foreground");
    sidebarRender.unmount();

    // Verify Calendar outside-month clickable days & today badge use WCAG AA tokens (no /50 fade or translucent bg-brand-soft)
    const calendarRender = render(
      <I18nProvider>
        <Calendar defaultMonth={new Date(2026, 11, 1)} today={new Date(2026, 11, 18)} />
      </I18nProvider>,
    );
    const outsideCell = calendarRender.container.querySelector("td.rdp-outside");
    expect(outsideCell).not.toBeNull();
    expect(outsideCell!.className).toContain("[&>button]:text-muted-foreground");
    expect(outsideCell!.className).not.toContain("text-muted-foreground/50");
    const todayCell = calendarRender.container.querySelector("td.rdp-today");
    expect(todayCell).not.toBeNull();
    expect(todayCell!.className).toContain("[&>button]:bg-brand-badge-bg");
    expect(todayCell!.className).not.toContain("[&>button]:bg-brand-soft");
    calendarRender.unmount();

    // Verify TaskCalendarView overdue task on an outside-month day uses text-foreground + text-danger-text (timezone-independent, passes Teal Light >= 4.5:1)
    vi.useFakeTimers({ now: new Date(2026, 11, 18, 12, 0, 0), shouldAdvanceTime: true });
    try {
      const originalMatchMedia = window.matchMedia;
      vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
        ...originalMatchMedia(query),
        matches: query === "(min-width: 1024px)",
      }));
      const localOverdueDue = new Date(2026, 10, 30, 12, 30, 0);
      const expectedLocalTime = localOverdueDue.toLocaleTimeString("zh-CN", {
        hour: "2-digit",
        minute: "2-digit",
      });
      const overdueTask: TaskDto = {
        id: "t-cal-overdue-outside",
        workspaceId: WORKSPACE.id,
        projectId: null,
        title: "Overdue Outside Task",
        description: "",
        status: "todo",
        priority: "high",
        position: 0,
        dueAt: localOverdueDue.toISOString(),
        remindAt: null,
        reminderSentAt: null,
        recurrenceRule: "none",
        recurrenceInterval: 1,
        recurrenceEndAt: null,
        recurrenceSpawnedTaskId: null,
        assigneeId: null,
        assignee: null,
        createdByUserId: BASE_USER.id,
        completedAt: null,
        createdAt: "2026-11-01T00:00:00Z",
        updatedAt: "2026-11-01T00:00:00Z",
        tags: [],
        subtasks: [],
      };
      const monthCalRender = render(
        <I18nProvider>
          <TaskCalendarView
            date={new Date(2026, 11, 18)}
            mode="month"
            tasks={[overdueTask]}
            loading={false}
            onChangeDate={vi.fn()}
            onChangeMode={vi.fn()}
            onAddTask={vi.fn()}
            onSelectTask={vi.fn()}
            onMoveTask={vi.fn(async () => {})}
            onPatchTask={vi.fn(async () => true)}
          />
        </I18nProvider>,
      );
      const outsideDayCell = monthCalRender.container.querySelector('[data-calendar-date="2026-11-30"]');
      expect(outsideDayCell).not.toBeNull();
      const overduePillBtn = within(outsideDayCell as HTMLElement).getByRole("button", { name: /^Overdue Outside Task/ });
      expect(overduePillBtn.parentElement).toHaveClass("text-foreground");
      const overdueTimeEl = within(overduePillBtn).getByText(expectedLocalTime);
      expect(overdueTimeEl.parentElement).toHaveClass("text-danger-text");
      expect(overdueTimeEl.parentElement).not.toHaveClass("text-muted-foreground");
      monthCalRender.unmount();
    } finally {
      vi.useRealTimers();
    }
  });
});
