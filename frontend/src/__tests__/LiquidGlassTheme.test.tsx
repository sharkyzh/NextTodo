import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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
import { I18nProvider, LOCALE_STORAGE_KEY } from "@/lib/i18n";
import {
  LIQUID_GLASS_STORAGE_KEY,
  THEME_MODE_STORAGE_KEY,
  THEME_PALETTE_STORAGE_KEY,
  ThemeProvider,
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
    expect(paletteOptions.getAllByRole("radio")).toHaveLength(4);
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

    await user.click(screen.getByRole("radio", { name: "琥珀" }));
    expect(glassSwitch).toBeChecked();
    expect(document.documentElement).toHaveAttribute("data-liquid-glass");
    expect(document.documentElement).toHaveAttribute("data-theme-palette", "amber");
    expect(window.localStorage.getItem(THEME_PALETTE_STORAGE_KEY)).toBe("amber");

    await user.click(glassSwitch);
    expect(glassSwitch).not.toBeChecked();
    expect(document.documentElement).not.toHaveAttribute("data-liquid-glass");
    expect(document.documentElement).toHaveAttribute("data-theme-palette", "amber");
    expect(window.localStorage.getItem(LIQUID_GLASS_STORAGE_KEY)).toBe("false");
    await waitFor(() =>
      expect(prefRequests.map(({ body }) => body)).toEqual([
        { liquidGlassEnabled: true },
        { themePalette: "amber" },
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

    const extractCssBlock = (css: string, marker: string): string => {
      const start = css.indexOf(marker);
      expect(start).toBeGreaterThanOrEqual(0);
      const braceStart = css.indexOf("{", start);
      expect(braceStart).toBeGreaterThan(start);
      let depth = 0;
      for (let i = braceStart; i < css.length; i += 1) {
        if (css[i] === "{") depth += 1;
        else if (css[i] === "}") {
          depth -= 1;
          if (depth === 0) {
            return css.slice(start, i + 1);
          }
        }
      }
      throw new Error(`Unclosed CSS block for marker: ${marker}`);
    };

    // 1. Verify Glasswork @property declarations, light/dark materials, and strict surface-only C2 contract
    for (const prop of [
      "--m-tint",
      "--m-k",
      "--m-thin",
      "--m-dense",
      "--m-blur",
      "--m-sat",
      "--m-bri",
      "--m-con",
      "--m-catch",
      "--m-bevel",
      "--m-shadow",
      "--density",
      "--keep",
      "--floor",
      "--ink",
      "--ink-2",
      "--ink-solid",
      "--ink-a",
      "--well",
      "--row-hover",
      "--row-active",
    ]) {
      expect(liquidGlassCss).toContain(`@property ${prop}`);
    }

    const scopedLightMaterialBlock = extractCssBlock(
      liquidGlassCss,
      ":root[data-liquid-glass] {",
    );
    expect(scopedLightMaterialBlock).toContain("--u: 1px;");
    expect(scopedLightMaterialBlock).toContain("--m-sat: 1.8;");
    expect(scopedLightMaterialBlock).toContain("--m-bri: 1.06;");
    expect(scopedLightMaterialBlock).not.toContain("--radius");

    const scopedDarkMaterialBlock = extractCssBlock(
      liquidGlassCss,
      ":root.dark[data-liquid-glass] {",
    );
    expect(scopedDarkMaterialBlock).toContain("--m-sat: 1.6;");
    expect(scopedDarkMaterialBlock).toContain("--m-bri: 0.8;");
    expect(scopedDarkMaterialBlock).toContain("#1e1e22");

    // Local per-surface material overrides and 4 core optical declarations with lens hook
    expect(liquidGlassCss).toContain('[data-kind="light"]');
    expect(liquidGlassCss).toContain('[data-kind="dark"]');

    const coreMaterialBlock = extractCssBlock(
      liquidGlassCss,
      ':root[data-liquid-glass] aside[data-sidebar-surface="desktop"],',
    );
    expect(coreMaterialBlock).toContain("--glass-lens: initial;");
    expect(coreMaterialBlock).toContain(
      "backdrop-filter: var(--filter) var(--glass-lens,);",
    );
    expect(coreMaterialBlock).toContain("-webkit-backdrop-filter: var(--filter);");
    expect(coreMaterialBlock).toContain("box-shadow: var(--glass-box-shadow);");
    expect(coreMaterialBlock).toContain("color: var(--ink);");
    expect(coreMaterialBlock).toContain("isolation: isolate;");
    expect(coreMaterialBlock).not.toContain('[data-glass-surface="segmented"]');

    // Calibrated Sonner toast glass rules (high floor + high-contrast description/close button)
    const toastLightBlock = extractCssBlock(
      liquidGlassCss,
      ':root[data-liquid-glass]\n  [data-sonner-toaster]\n  [data-sonner-toast][data-styled="true"] {',
    );
    expect(toastLightBlock).toContain("--density: 0.82;");
    expect(toastLightBlock).toContain("--floor: 0.82;");
    expect(toastLightBlock).toContain("--m-blur: 14;");
    expect(toastLightBlock).toContain("--muted-foreground: var(--glass-overlay-muted);");
    expect(toastLightBlock).toContain("--text-secondary: var(--glass-overlay-secondary);");

    const toastDarkBlock = extractCssBlock(
      liquidGlassCss,
      ':root.dark[data-liquid-glass]\n  [data-sonner-toaster]\n  [data-sonner-toast][data-styled="true"] {',
    );
    expect(toastDarkBlock).toContain("--density: 0.84;");
    expect(toastDarkBlock).toContain("--floor: 0.84;");
    expect(toastDarkBlock).toContain("--m-blur: 14;");

    const toastDescriptionBlock = extractCssBlock(
      liquidGlassCss,
      ':root[data-liquid-glass]\n  [data-sonner-toaster]\n  [data-sonner-toast][data-styled="true"]\n  [data-description] {',
    );
    expect(toastDescriptionBlock).toContain(
      "color: color-mix(in srgb, var(--text-primary) 78%, var(--text-secondary));",
    );

    const toastCloseButtonBlock = extractCssBlock(
      liquidGlassCss,
      ':root[data-liquid-glass]\n  [data-sonner-toaster]\n  [data-sonner-toast][data-styled="true"]\n  [data-close-button] {',
    );
    expect(toastCloseButtonBlock).toContain("color: var(--text-primary);");

    // The shared material does not change geometry. Workspace controls own their pill shape.
    expect(liquidGlassCss).not.toContain("--radius: 0.875rem");
    expect(coreMaterialBlock).not.toMatch(/\bborder-radius\s*:/);
    expect(liquidGlassCss).not.toMatch(/\bmargin\s*:/);
    expect(liquidGlassCss).not.toMatch(/\bpadding\s*:/);
    expect(liquidGlassCss).not.toContain('[data-sidebar-shell="desktop"]');
    expect(liquidGlassCss).not.toContain('[data-glass-button]');
    expect(liquidGlassCss).not.toContain('[data-slot="tabs-list"]');
    expect(liquidGlassCss).not.toContain('[data-slot="input"]');
    expect(liquidGlassCss).not.toMatch(
      /^\s*:root\[data-liquid-glass\]\s+\[data-slot="select-trigger"\]/m,
    );
    expect(liquidGlassCss).not.toContain('[data-glass-surface="inspector-well"]');

    // Safari & iOS WebKit corner-shape: round guard (C4)
    const webkitGuardBlock = extractCssBlock(
      liquidGlassCss,
      ':root[data-engine="webkit"][data-liquid-glass]',
    );
    expect(webkitGuardBlock).toContain("corner-shape: round;");
    expect(webkitGuardBlock).toContain('aside[data-sidebar-surface="desktop"]');
    expect(webkitGuardBlock).toContain('[data-slot="dialog-content"]');
    expect(webkitGuardBlock).toContain('[data-glass-surface="task-row"]');

    // Focus-visible protection on glass surfaces & inner interactive controls (C3)
    const focusVisibleBlock = extractCssBlock(
      liquidGlassCss,
      ":root[data-liquid-glass]\n  [data-glass-surface=\"settings-pane\"]\n  .rounded-xl.border:focus-visible,",
    );
    expect(focusVisibleBlock).toContain("outline: 2px solid var(--glass-focus-ring);");
    expect(focusVisibleBlock).toContain("outline-offset: 2px;");
    expect(focusVisibleBlock).toContain(
      "label.rounded-xl.border:has(:focus-visible)",
    );
    expect(focusVisibleBlock).toContain(
      '[data-sonner-toast][data-styled="true"]:focus-visible',
    );
    expect(focusVisibleBlock).toContain("[data-button]:focus-visible");
    expect(focusVisibleBlock).toContain("[data-close-button]:focus-visible");
    expect(focusVisibleBlock).toContain(
      '[data-glass-surface="segmented"] button:focus-visible',
    );
    expect(focusVisibleBlock).toContain(
      '[data-glass-surface="composer"] :focus-visible',
    );
    expect(focusVisibleBlock).toContain(
      '[data-glass-surface="kanban-column"] :focus-visible',
    );
    expect(focusVisibleBlock).toContain(
      '[data-glass-surface="task-row"]:focus-visible',
    );
    expect(focusVisibleBlock).toContain(
      '[data-glass-surface="task-row"] :focus-visible',
    );
    expect(focusVisibleBlock).toContain(
      '[data-glass-surface="kanban-card"] :focus-visible',
    );
    expect(focusVisibleBlock).toContain(
      '[data-glass-surface="header"] :focus-visible',
    );
    expect(focusVisibleBlock).toContain(
      "aside[data-sidebar-surface] :focus-visible",
    );
    expect(focusVisibleBlock).toContain(
      '[data-glass-surface="settings-nav"] :focus-visible',
    );
    expect(focusVisibleBlock).toContain(
      '[data-glass-surface="settings-pane"] :focus-visible',
    );
    expect(focusVisibleBlock).toContain(
      '[data-slot="dialog-content"] :focus-visible',
    );
    expect(focusVisibleBlock).toContain(
      '[data-slot="alert-dialog-content"] :focus-visible',
    );
    expect(focusVisibleBlock).toContain(
      '[data-slot="sheet-content"] :focus-visible',
    );
    expect(focusVisibleBlock).toContain(
      '[data-slot="popover-content"] :focus-visible',
    );
    expect(focusVisibleBlock).toContain(
      '[data-slot="dropdown-menu-content"] :focus-visible',
    );
    expect(focusVisibleBlock).toContain(
      '[data-slot="select-content"] :focus-visible',
    );
    expect(focusVisibleBlock).toContain(
      '[data-glass-surface="notification-panel"] :focus-visible',
    );
    expect(focusVisibleBlock).toContain(
      '[data-glass-surface="auth-card"] :focus-visible',
    );
    expect(liquidGlassCss).toContain(
      '[data-slot="badge"][data-variant="brand"]',
    );
    expect(liquidGlassCss).toContain(".rdp-outside:not(.rdp-selected)");

    // Block-scoped assertions for @supports not, prefers-reduced-transparency, forced-colors, and prefers-reduced-motion
    const supportsFallbackBlock = extractCssBlock(
      liquidGlassCss,
      "@supports not (",
    );
    const supportsCondition = supportsFallbackBlock
      .slice(0, supportsFallbackBlock.indexOf("{"))
      .replace(/\s+/g, " ")
      .trim();
    expect(supportsCondition).toContain("(backdrop-filter: blur(1px))");
    expect(supportsCondition).toContain("(-webkit-backdrop-filter: blur(1px))");
    expect(supportsFallbackBlock).toContain("--floor: 0.96;");
    expect(supportsFallbackBlock).toContain(
      "background: color-mix(in srgb, var(--m-tint) 96%, var(--bg-surface));",
    );

    const reducedTransparencyBlock = extractCssBlock(
      liquidGlassCss,
      "@media (prefers-reduced-transparency: reduce)",
    );
    expect(reducedTransparencyBlock).toContain("--floor: 0.96;");
    expect(reducedTransparencyBlock).toContain(
      "background: color-mix(in srgb, var(--m-tint) 96%, var(--bg-surface));",
    );
    expect(reducedTransparencyBlock).toContain(
      '[data-glass-surface="notification-overlay"]',
    );
    expect(reducedTransparencyBlock).toContain("backdrop-filter: none;");
    expect(reducedTransparencyBlock).toContain("-webkit-backdrop-filter: none;");

    const forcedColorsBlock = extractCssBlock(
      liquidGlassCss,
      "@media (forced-colors: active)",
    );
    expect(forcedColorsBlock).toContain("border-color: CanvasText;");
    expect(forcedColorsBlock).toContain("outline: 1px solid CanvasText;");
    expect(forcedColorsBlock).toContain("outline-offset: -1px;");
    expect(forcedColorsBlock).not.toContain("border: 1px solid");
    expect(forcedColorsBlock).toContain("background: Canvas;");
    expect(forcedColorsBlock).toContain("color: CanvasText;");
    expect(forcedColorsBlock).toContain("backdrop-filter: none;");
    expect(forcedColorsBlock).toContain("box-shadow: none;");

    const reducedMotionBlock = extractCssBlock(
      liquidGlassCss,
      "@media (prefers-reduced-motion: reduce)",
    );
    expect(reducedMotionBlock).toContain('[data-slot="dialog-content"]');
    expect(reducedMotionBlock).toContain('[data-slot="sheet-content"]');
    expect(reducedMotionBlock).toContain('[data-slot="switch"]');
    expect(reducedMotionBlock).toContain('[data-slot="switch-thumb"]');
    expect(reducedMotionBlock).toContain(".animate-check-pop");
    expect(reducedMotionBlock).toContain(".animate-fade-up");
    expect(reducedMotionBlock).toContain(".animate-scale-in");
    expect(reducedMotionBlock).toContain(".animate-slide-in-right");
    expect(reducedMotionBlock).toContain("transition: none;");
    expect(reducedMotionBlock).toContain("animation: none;");

    window.history.replaceState(null, "", "#/settings/appearance");
    const { container } = render(<App />);

    const glassSwitch = await screen.findByRole("switch", {
      name: "液态玻璃",
    });
    expect(document.documentElement).not.toHaveAttribute("data-liquid-glass");

    // Brand badge exposes data-variant="brand" for high-contrast Liquid Glass styling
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

  it("maintains >= 4.5:1 WCAG contrast for calibrated glass toast [data-description] over pure black (light) and pure white (dark) across all 4 palettes", () => {
    type Rgb = [number, number, number];

    const parseHex = (hex: string): Rgb => {
      const clean = hex.trim().replace(/^#/, "");
      expect(clean).toMatch(/^[0-9a-fA-F]{6}$/);
      return [
        Number.parseInt(clean.slice(0, 2), 16),
        Number.parseInt(clean.slice(2, 4), 16),
        Number.parseInt(clean.slice(4, 6), 16),
      ];
    };

    const mixSrgb = (a: Rgb, b: Rgb, weightA: number): Rgb => [
      a[0] * weightA + b[0] * (1 - weightA),
      a[1] * weightA + b[1] * (1 - weightA),
      a[2] * weightA + b[2] * (1 - weightA),
    ];

    const relativeLuminance = ([r, g, b]: Rgb): number => {
      const toLinear = (channel: number) => {
        const s = channel / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
    };

    const contrastRatio = (c1: Rgb, c2: Rgb): number => {
      const l1 = relativeLuminance(c1);
      const l2 = relativeLuminance(c2);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };

    const extractBlock = (css: string, marker: string): string => {
      const start = css.indexOf(marker);
      expect(start).toBeGreaterThanOrEqual(0);
      const braceStart = css.indexOf("{", start);
      let depth = 0;
      for (let i = braceStart; i < css.length; i += 1) {
        if (css[i] === "{") depth += 1;
        else if (css[i] === "}") {
          depth -= 1;
          if (depth === 0) return css.slice(start, i + 1);
        }
      }
      throw new Error(`Unclosed CSS block: ${marker}`);
    };

    const extractHexVar = (block: string, varName: string): Rgb => {
      const match = new RegExp(`${varName}:\\s*(#[0-9a-fA-F]{6})\\s*;`).exec(block);
      expect(match, `Missing ${varName} in block`).not.toBeNull();
      return parseHex(match![1]);
    };

    const extractNumberVar = (block: string, varName: string): number => {
      const match = new RegExp(`${varName}:\\s*([0-9.]+)\\s*;`).exec(block);
      expect(match, `Missing ${varName} in block`).not.toBeNull();
      return Number.parseFloat(match![1]);
    };

    const lightRoot = extractBlock(indexCss, ":root {");
    const darkRoot = extractBlock(indexCss, ".dark {");

    const lightTextPrimary = extractHexVar(lightRoot, "--text-primary");
    const lightTextSecondary = extractHexVar(lightRoot, "--text-secondary");
    const lightTextMuted = extractHexVar(lightRoot, "--text-muted");
    const darkTextPrimary = extractHexVar(darkRoot, "--text-primary");
    const darkTextSecondary = extractHexVar(darkRoot, "--text-secondary");
    const darkTextMuted = extractHexVar(darkRoot, "--text-muted");

    const lightGlassBlock = extractBlock(liquidGlassCss, ":root[data-liquid-glass] {");
    const darkGlassBlock = extractBlock(liquidGlassCss, ":root.dark[data-liquid-glass] {");
    const popoverLightBlock = extractBlock(
      liquidGlassCss,
      '/* Tier 2 — Overlays: Popovers, Menus, Select, Drag Overlay (lens) */\n:root[data-liquid-glass] [data-slot="popover-content"],',
    );
    const popoverDarkBlock = extractBlock(
      liquidGlassCss,
      ':root.dark[data-liquid-glass] [data-slot="popover-content"],',
    );
    expect(popoverLightBlock).toContain("--muted-foreground: var(--glass-overlay-muted);");
    expect(popoverLightBlock).toContain("--text-secondary: var(--glass-overlay-secondary);");

    const toastLightBlock = extractBlock(
      liquidGlassCss,
      ':root[data-liquid-glass]\n  [data-sonner-toaster]\n  [data-sonner-toast][data-styled="true"] {',
    );
    const toastDarkBlock = extractBlock(
      liquidGlassCss,
      ':root.dark[data-liquid-glass]\n  [data-sonner-toaster]\n  [data-sonner-toast][data-styled="true"] {',
    );
    const toastDescBlock = extractBlock(
      liquidGlassCss,
      ':root[data-liquid-glass]\n  [data-sonner-toaster]\n  [data-sonner-toast][data-styled="true"]\n  [data-description] {',
    );

    const lightTintMatch = /--m-tint:\s*color-mix\(in srgb,\s*var\(--bg-surface\)\s*(\d+)%,\s*(#[0-9a-fA-F]{6})\)/.exec(
      lightGlassBlock,
    );
    const darkTintMatch = /--m-tint:\s*color-mix\(in srgb,\s*var\(--bg-surface\)\s*(\d+)%,\s*(#[0-9a-fA-F]{6})\)/.exec(
      darkGlassBlock,
    );
    const descMixMatch = /color:\s*color-mix\(in srgb,\s*var\(--text-primary\)\s*(\d+)%,\s*var\(--text-secondary\)\)/.exec(
      toastDescBlock,
    );
    const lightOverlayMutedMatch = /--glass-overlay-muted:\s*color-mix\(in srgb,\s*var\(--text-primary\)\s*(\d+)%,\s*var\(--text-muted\)\)/.exec(
      lightGlassBlock,
    );
    const darkOverlayMutedMatch = /--glass-overlay-muted:\s*color-mix\(in srgb,\s*var\(--text-primary\)\s*(\d+)%,\s*var\(--text-muted\)\)/.exec(
      darkGlassBlock,
    );
    expect(lightTintMatch).not.toBeNull();
    expect(darkTintMatch).not.toBeNull();
    expect(descMixMatch).not.toBeNull();
    expect(lightOverlayMutedMatch).not.toBeNull();
    expect(darkOverlayMutedMatch).not.toBeNull();

    const lightTintWeight = Number.parseInt(lightTintMatch![1], 10) / 100;
    const lightTintAnchor = parseHex(lightTintMatch![2]);
    const darkTintWeight = Number.parseInt(darkTintMatch![1], 10) / 100;
    const darkTintAnchor = parseHex(darkTintMatch![2]);
    const descWeight = Number.parseInt(descMixMatch![1], 10) / 100;
    const lightOverlayMutedWeight = Number.parseInt(lightOverlayMutedMatch![1], 10) / 100;
    const darkOverlayMutedWeight = Number.parseInt(darkOverlayMutedMatch![1], 10) / 100;

    const lightFloor = extractNumberVar(toastLightBlock, "--floor");
    const darkFloor = extractNumberVar(toastDarkBlock, "--floor");
    const popoverLightFloor = extractNumberVar(popoverLightBlock, "--floor");
    const popoverDarkFloor = extractNumberVar(popoverDarkBlock, "--floor");

    const lightDescColor = mixSrgb(lightTextPrimary, lightTextSecondary, descWeight);
    const darkDescColor = mixSrgb(darkTextPrimary, darkTextSecondary, descWeight);
    const lightOverlayMutedColor = mixSrgb(
      lightTextPrimary,
      lightTextMuted,
      lightOverlayMutedWeight,
    );
    const darkOverlayMutedColor = mixSrgb(
      darkTextPrimary,
      darkTextMuted,
      darkOverlayMutedWeight,
    );

    const pureBlack: Rgb = [0, 0, 0];
    const pureWhite: Rgb = [255, 255, 255];

    const paletteMarkers: Record<
      (typeof THEME_PALETTES)[number],
      { light: string; dark: string }
    > = {
      indigo: {
        light: ':root,\n[data-theme-palette="indigo"]',
        dark: ':root.dark,\n.dark [data-theme-palette="indigo"]',
      },
      teal: {
        light: '[data-theme-palette="teal"] {',
        dark: '.dark[data-theme-palette="teal"],',
      },
      amber: {
        light: '[data-theme-palette="amber"] {',
        dark: '.dark[data-theme-palette="amber"],',
      },
      rose: {
        light: '[data-theme-palette="rose"] {',
        dark: '.dark[data-theme-palette="rose"],',
      },
    };

    const composerLightBlock = extractBlock(
      liquidGlassCss,
      ':root[data-liquid-glass] [data-glass-surface="composer"] {',
    );
    const composerDarkBlock = extractBlock(
      liquidGlassCss,
      ':root.dark[data-liquid-glass] [data-glass-surface="composer"] {',
    );
    const dataKindLightBlock = extractBlock(
      liquidGlassCss,
      ':root[data-liquid-glass] [data-kind="light"] {',
    );
    const dataKindDarkBlock = extractBlock(
      liquidGlassCss,
      ':root[data-liquid-glass] [data-kind="dark"] {',
    );

    const lightFocusRingMatch = /--glass-focus-ring:\s*color-mix\(in srgb,\s*var\(--brand\)\s*(\d+)%,\s*(#[0-9a-fA-F]{6})\)/.exec(
      lightGlassBlock,
    );
    const darkFocusRingMatch = /--glass-focus-ring:\s*color-mix\(in srgb,\s*var\(--brand\)\s*(\d+)%,\s*(#[0-9a-fA-F]{6})\)/.exec(
      darkGlassBlock,
    );
    expect(lightFocusRingMatch).not.toBeNull();
    expect(darkFocusRingMatch).not.toBeNull();

    const lightFocusRingWeight = Number.parseInt(lightFocusRingMatch![1], 10) / 100;
    const lightFocusRingAnchor = parseHex(lightFocusRingMatch![2]);
    const darkFocusRingWeight = Number.parseInt(darkFocusRingMatch![1], 10) / 100;
    const darkFocusRingAnchor = parseHex(darkFocusRingMatch![2]);

    const composerLightFloor = extractNumberVar(composerLightBlock, "--floor");
    const composerDarkFloor = extractNumberVar(composerDarkBlock, "--floor");
    const dataKindLightMuted = extractHexVar(dataKindLightBlock, "--glass-overlay-muted");
    const dataKindDarkMuted = extractHexVar(dataKindDarkBlock, "--glass-overlay-muted");
    expect(dataKindLightBlock).toContain("--muted-foreground:");
    expect(dataKindDarkBlock).toContain("--muted-foreground:");

    // Local data-kind="light" / "dark" overrides must keep >= 4.5:1 even over extreme #000/#fff
    expect(
      contrastRatio(
        dataKindLightMuted,
        mixSrgb(parseHex("#ffffff"), pureBlack, popoverLightFloor),
      ),
      'Local [data-kind="light"] muted text contrast over #000000',
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(
        dataKindDarkMuted,
        mixSrgb(parseHex("#1e1e22"), pureWhite, popoverDarkFloor),
      ),
      'Local [data-kind="dark"] muted text contrast over #FFFFFF',
    ).toBeGreaterThanOrEqual(4.5);

    for (const palette of THEME_PALETTES) {
      const lightPaletteBlock = extractBlock(
        indexCss,
        paletteMarkers[palette].light,
      );
      const darkPaletteBlock = extractBlock(
        indexCss,
        paletteMarkers[palette].dark,
      );

      const lightSurface = extractHexVar(lightPaletteBlock, "--bg-surface");
      const darkSurface = extractHexVar(darkPaletteBlock, "--bg-surface");
      const lightBrand = extractHexVar(lightPaletteBlock, "--brand");
      const darkBrand = extractHexVar(darkPaletteBlock, "--brand");

      const lightTint = mixSrgb(lightSurface, lightTintAnchor, lightTintWeight);
      const darkTint = mixSrgb(darkSurface, darkTintAnchor, darkTintWeight);
      const lightFocusRing = mixSrgb(lightBrand, lightFocusRingAnchor, lightFocusRingWeight);
      const darkFocusRing = mixSrgb(darkBrand, darkFocusRingAnchor, darkFocusRingWeight);

      const lightToastOverBlack = mixSrgb(lightTint, pureBlack, lightFloor);
      const darkToastOverWhite = mixSrgb(darkTint, pureWhite, darkFloor);
      const lightPopoverOverBlack = mixSrgb(lightTint, pureBlack, popoverLightFloor);
      const darkPopoverOverWhite = mixSrgb(darkTint, pureWhite, popoverDarkFloor);
      const lightComposerOverBlack = mixSrgb(lightTint, pureBlack, composerLightFloor);
      const darkComposerOverWhite = mixSrgb(darkTint, pureWhite, composerDarkFloor);

      expect(
        contrastRatio(lightDescColor, lightToastOverBlack),
        `Light toast description contrast for ${palette} over #000000`,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(darkDescColor, darkToastOverWhite),
        `Dark toast description contrast for ${palette} over #FFFFFF`,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(lightOverlayMutedColor, lightPopoverOverBlack),
        `Light popover & outside-month calendar muted text contrast for ${palette} over #000000`,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(darkOverlayMutedColor, darkPopoverOverWhite),
        `Dark popover & outside-month calendar muted text contrast for ${palette} over #FFFFFF`,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(lightFocusRing, lightPopoverOverBlack),
        `Light popover focus ring contrast for ${palette} over #000000`,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(darkFocusRing, darkPopoverOverWhite),
        `Dark popover focus ring contrast for ${palette} over #FFFFFF`,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(lightFocusRing, lightComposerOverBlack),
        `Light composer focus ring contrast for ${palette} over #000000`,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(darkFocusRing, darkComposerOverWhite),
        `Dark composer focus ring contrast for ${palette} over #FFFFFF`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("migrates the old local palette to indigo with glass enabled before sign-in", () => {
    window.localStorage.setItem(THEME_PALETTE_STORAGE_KEY, "liquid-glass");
    render(<ThemeProvider><div /></ThemeProvider>);

    expect(document.documentElement).toHaveAttribute("data-theme-palette", "indigo");
    expect(document.documentElement).toHaveAttribute("data-liquid-glass");
    expect(window.localStorage.getItem(THEME_PALETTE_STORAGE_KEY)).toBe("indigo");
    expect(window.localStorage.getItem(LIQUID_GLASS_STORAGE_KEY)).toBe("true");
  });
});
