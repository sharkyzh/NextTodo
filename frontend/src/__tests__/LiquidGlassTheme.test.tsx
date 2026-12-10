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
  THEME_MODE_STORAGE_KEY,
  THEME_PALETTE_STORAGE_KEY,
  ThemeProvider,
} from "@/lib/theme";
import liquidGlassCss from "@/styles/liquid-glass.css?raw";

const BASE_USER: UserDto = {
  id: "u-glass",
  email: "glass@nexttodo.dev",
  displayName: "林清",
  avatarColor: "#0EA5E9",
  locale: "zh-CN",
  themeMode: "light",
  themePalette: "indigo",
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

describe("Apple Liquid Glass Theme (liquid-glass)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    clearHash();
  });

  it("renders all 5 palette previews in Settings -> Appearance, selects liquid-glass, persists via PATCH /api/auth/me/preferences, and exposes full-site glass hooks", async () => {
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

    // All 5 palettes render independent previews including the bespoke Liquid Glass preview
    for (const palette of THEME_PALETTES) {
      expect(
        container.querySelector(`[data-theme-palette="${palette}"]`),
      ).not.toBeNull();
    }
    expect(
      container.querySelector('[data-glass-preview="liquid-glass"]'),
    ).not.toBeNull();

    // Select liquid-glass
    const liquidGlassRadio = screen.getByRole("radio", { name: "液态玻璃" });
    await user.click(liquidGlassRadio);

    expect(liquidGlassRadio).toBeChecked();
    expect(document.documentElement).toHaveAttribute(
      "data-theme-palette",
      "liquid-glass",
    );
    expect(window.localStorage.getItem(THEME_PALETTE_STORAGE_KEY)).toBe(
      "liquid-glass",
    );

    await waitFor(() => expect(prefRequests).toHaveLength(1));
    expect(prefRequests[0].body).toEqual({ themePalette: "liquid-glass" });
    expect(prefRequests[0].headers[API_CSRF_HEADER]).toBe(
      API_CSRF_HEADER_VALUE,
    );
  });

  it("hydrates liquid-glass + dark mode from /api/auth/me and preserves liquid-glass when switching between dark and light mode", async () => {
    const user = userEvent.setup();
    const prefBodies: Record<string, unknown>[] = [];
    let currentUser: UserDto = {
      ...BASE_USER,
      themeMode: "dark",
      themePalette: "liquid-glass",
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
    expect(document.documentElement).toHaveAttribute(
      "data-theme-palette",
      "liquid-glass",
    );
    expect(window.localStorage.getItem(THEME_MODE_STORAGE_KEY)).toBe("dark");
    expect(window.localStorage.getItem(THEME_PALETTE_STORAGE_KEY)).toBe(
      "liquid-glass",
    );

    // Open Settings -> Appearance and switch to Light mode
    await user.click(
      screen.getByRole("button", { name: /^打开账户菜单（/ }),
    );
    await user.click(screen.getByRole("menuitem", { name: "设置" }));
    await user.click(screen.getByRole("button", { name: "外观与语言" }));

    expect(screen.getByRole("radio", { name: "液态玻璃" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "深色" })).toBeChecked();

    await user.click(screen.getByRole("radio", { name: "浅色" }));

    expect(document.documentElement).not.toHaveClass("dark");
    expect(document.documentElement).toHaveAttribute(
      "data-theme-palette",
      "liquid-glass",
    );
    await waitFor(() => expect(prefBodies).toEqual([{ themeMode: "light" }]));
  });

  it("toggles liquid-glass via CommandPalette (Ctrl+K), remembers and restores the previous classic palette (teal -> liquid-glass -> teal), and syncs via PATCH", async () => {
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
      within(palette1).getByRole("option", { name: "切换为液态玻璃主题" }),
    );

    expect(document.documentElement).toHaveAttribute(
      "data-theme-palette",
      "liquid-glass",
    );
    await waitFor(() =>
      expect(prefBodies).toEqual([{ themePalette: "liquid-glass" }]),
    );

    // 2. Open CommandPalette -> exit Liquid Glass -> restores previously active "teal"
    await user.keyboard("{Control>}k{/Control}");
    const palette2 = await screen.findByRole("dialog", { name: "命令面板" });
    await user.click(
      within(palette2).getByRole("option", {
        name: "退出液态玻璃主题（恢复经典配色）",
      }),
    );

    expect(document.documentElement).toHaveAttribute(
      "data-theme-palette",
      "teal",
    );
    await waitFor(() =>
      expect(prefBodies).toEqual([
        { themePalette: "liquid-glass" },
        { themePalette: "teal" },
      ]),
    );
  });

  it("restores default indigo when starting on liquid-glass and rolls back cleanly when PATCH /api/auth/me/preferences fails", async () => {
    const user = userEvent.setup();
    let shouldFailPatch = true;
    const prefBodies: Record<string, unknown>[] = [];
    let currentUser: UserDto = {
      ...BASE_USER,
      themePalette: "liquid-glass",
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
    expect(document.documentElement).toHaveAttribute(
      "data-theme-palette",
      "liquid-glass",
    );

    // 1. Attempt exit while server returns 500 -> rolls back to liquid-glass with error toast
    await user.keyboard("{Control>}k{/Control}");
    const paletteFail = await screen.findByRole("dialog", { name: "命令面板" });
    await user.click(
      within(paletteFail).getByRole("option", {
        name: "退出液态玻璃主题（恢复经典配色）",
      }),
    );

    expect(await screen.findByText("无法保存偏好设置")).toBeInTheDocument();
    expect(document.documentElement).toHaveAttribute(
      "data-theme-palette",
      "liquid-glass",
    );
    expect(window.localStorage.getItem(THEME_PALETTE_STORAGE_KEY)).toBe(
      "liquid-glass",
    );

    // 2. Retry when server succeeds -> restores default classic "indigo"
    shouldFailPatch = false;
    await user.keyboard("{Control>}k{/Control}");
    const paletteOk = await screen.findByRole("dialog", { name: "命令面板" });
    await user.click(
      within(paletteOk).getByRole("option", {
        name: "退出液态玻璃主题（恢复经典配色）",
      }),
    );

    expect(document.documentElement).toHaveAttribute(
      "data-theme-palette",
      "indigo",
    );
    expect(window.localStorage.getItem(THEME_PALETTE_STORAGE_KEY)).toBe(
      "indigo",
    );
    await waitFor(() =>
      expect(prefBodies).toEqual([
        { themePalette: "indigo" },
        { themePalette: "indigo" },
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
          themePalette="indigo"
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
      name: "Switch to Liquid Glass theme",
    });
    expect(enableOptionEn).toBeInTheDocument();
    await user.click(enableOptionEn);
    expect(onToggleLiquidGlass).toHaveBeenCalledTimes(1);

    // Active liquid-glass in English shows Exit action
    rerender(
      <I18nProvider>
        <CommandPalette
          open
          workspaceId={WORKSPACE.id}
          projects={[]}
          displayMode="list"
          themePalette="liquid-glass"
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
        name: "Exit Liquid Glass theme (Restore classic)",
      }),
    ).toBeInTheDocument();
    unmount();

    // English Settings Appearance palette label ("Liquid Glass")
    let currentUserEn: UserDto = {
      ...BASE_USER,
      locale: "en",
      themePalette: "liquid-glass",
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
    const enRadio = await screen.findByRole("radio", { name: "Liquid Glass" });
    expect(enRadio).toBeChecked();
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

  it("preserves the remembered classic palette across workspace switches (teal -> liquid-glass -> switch workspace -> exit -> teal)", async () => {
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
      within(palette1).getByRole("option", { name: "切换为液态玻璃主题" }),
    );
    expect(document.documentElement).toHaveAttribute(
      "data-theme-palette",
      "liquid-glass",
    );
    await waitFor(() =>
      expect(prefBodies).toEqual([{ themePalette: "liquid-glass" }]),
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

    // 3. Exit Liquid Glass in Workspace B -> must restore "teal", NOT default "indigo"
    await user.keyboard("{Control>}k{/Control}");
    const palette2 = await screen.findByRole("dialog", { name: "命令面板" });
    await user.click(
      within(palette2).getByRole("option", {
        name: "退出液态玻璃主题（恢复经典配色）",
      }),
    );

    expect(document.documentElement).toHaveAttribute(
      "data-theme-palette",
      "teal",
    );
    await waitFor(() =>
      expect(prefBodies).toEqual([
        { themePalette: "liquid-glass" },
        { themePalette: "teal" },
      ]),
    );
  });

  it("does not pollute the remembered classic palette when an optimistic palette change PATCH fails and rolls back", async () => {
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
      within(palette1).getByRole("option", { name: "切换为液态玻璃主题" }),
    );
    await waitFor(() =>
      expect(prefBodies).toEqual([{ themePalette: "liquid-glass" }]),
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

    // Release failing 500 response -> rolls back to confirmed "liquid-glass"
    releaseFailedRosePatch();
    expect(await screen.findByText("无法保存偏好设置")).toBeInTheDocument();
    await waitFor(() =>
      expect(document.documentElement).toHaveAttribute(
        "data-theme-palette",
        "liquid-glass",
      ),
    );

    // 3. Return from Settings and exit Liquid Glass via Ctrl+K -> must submit confirmed "teal", NOT failed "rose"
    await user.click(screen.getByRole("button", { name: "返回任务" }));
    await user.keyboard("{Control>}k{/Control}");
    const palette2 = await screen.findByRole("dialog", { name: "命令面板" });
    await user.click(
      within(palette2).getByRole("option", {
        name: "退出液态玻璃主题（恢复经典配色）",
      }),
    );

    expect(document.documentElement).toHaveAttribute(
      "data-theme-palette",
      "teal",
    );
    await waitFor(() =>
      expect(prefBodies).toEqual([
        { themePalette: "liquid-glass" },
        { themePalette: "rose" },
        { themePalette: "teal" },
      ]),
    );
  });

  it("scopes --radius: 0.875rem to liquid-glass previews consistently, enforces accessibility rules in liquid-glass.css, and tags NotificationCenter overlay", async () => {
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

    // 1. Verify scoped --radius token in liquid-glass.css & accessibility contracts
    const scopedTokenBlockMatch = liquidGlassCss.match(
      /:root\[data-theme-palette="liquid-glass"\],\s*\[data-theme-palette="liquid-glass"\]\[data-theme-palette\]\s*\{([\s\S]*?)\n\}/,
    );
    expect(scopedTokenBlockMatch).not.toBeNull();
    expect(scopedTokenBlockMatch?.[1]).toContain("--radius: 0.875rem;");
    expect(scopedTokenBlockMatch?.[1]).toContain(
      "--glass-primary-gradient: linear-gradient(180deg, #0071e3 0%, #005dc4 100%);",
    );
    expect(scopedTokenBlockMatch?.[1]).toContain(
      "--glass-brand-badge-fg: #0058b3;",
    );
    expect(scopedTokenBlockMatch?.[1]).toContain(
      "--glass-bg-active-pill-solid: #dcebff;",
    );
    expect(scopedTokenBlockMatch?.[1]).toContain(
      "--glass-bg-selected-row-solid: #e2efff;",
    );

    // Classic preview isolation still resets --radius to 0.5rem
    expect(liquidGlassCss).toContain("--radius: 0.5rem;");

    // Unlayered keyboard focus-visible rings & pill button/brand badge selectors
    expect(liquidGlassCss).toContain(
      '.rounded-xl.border:focus-visible',
    );
    expect(liquidGlassCss).toContain(
      'label.rounded-xl.border:has(:focus-visible)',
    );
    expect(liquidGlassCss).toContain(
      '[data-glass-button]:focus-visible',
    );
    expect(liquidGlassCss).toContain(
      '[data-slot="select-trigger"]:focus-visible',
    );
    expect(liquidGlassCss).toContain(
      '[data-sonner-toast][data-styled="true"]:focus-visible',
    );
    expect(liquidGlassCss).toContain(
      '[data-slot="badge"][data-variant="brand"]',
    );

    // Block-scoped assertions for @supports not, prefers-reduced-transparency, and prefers-reduced-motion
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
    expect(supportsFallbackBlock).toContain(
      "--glass-bg-active-pill: var(--glass-bg-active-pill-solid);",
    );
    expect(supportsFallbackBlock).toContain(
      "--glass-bg-selected-row: var(--glass-bg-selected-row-solid);",
    );

    const reducedTransparencyBlock = extractCssBlock(
      liquidGlassCss,
      "@media (prefers-reduced-transparency: reduce)",
    );
    expect(reducedTransparencyBlock).toContain(
      "--glass-bg-active-pill: var(--glass-bg-active-pill-solid);",
    );
    expect(reducedTransparencyBlock).toContain(
      "--glass-bg-selected-row: var(--glass-bg-selected-row-solid);",
    );
    expect(reducedTransparencyBlock).toContain(
      '[data-glass-surface="notification-overlay"]',
    );
    expect(reducedTransparencyBlock).toContain("backdrop-filter: none;");

    const reducedMotionBlock = extractCssBlock(
      liquidGlassCss,
      "@media (prefers-reduced-motion: reduce)",
    );
    expect(reducedMotionBlock).toContain('[data-slot="dialog-content"]');
    expect(reducedMotionBlock).toContain('[data-slot="sheet-content"]');
    expect(reducedMotionBlock).toContain('[data-slot="switch-thumb"]');
    expect(reducedMotionBlock).toContain(".animate-check-pop");
    expect(reducedMotionBlock).toContain("[data-glass-button]");
    expect(reducedMotionBlock).toContain("animation: none;");

    // 2. Verify miniature Liquid Glass preview renders under both classic "indigo" and active "liquid-glass" roots
    window.history.replaceState(null, "", "#/settings/appearance");
    const { container } = render(<App />);

    const liquidGlassRadio = await screen.findByRole("radio", {
      name: "液态玻璃",
    });
    expect(document.documentElement).toHaveAttribute(
      "data-theme-palette",
      "indigo",
    );
    const previewUnderClassic = container.querySelector(
      '[data-theme-palette="liquid-glass"][data-glass-preview="liquid-glass"]',
    );
    expect(previewUnderClassic).not.toBeNull();

    // Brand badge exposes data-variant="brand" for high-contrast Liquid Glass styling
    expect(
      container.querySelector('[data-slot="badge"][data-variant="brand"]'),
    ).not.toBeNull();

    await user.click(liquidGlassRadio);
    expect(document.documentElement).toHaveAttribute(
      "data-theme-palette",
      "liquid-glass",
    );
    const previewUnderGlass = container.querySelector(
      '[data-theme-palette="liquid-glass"][data-glass-preview="liquid-glass"]',
    );
    expect(previewUnderGlass).not.toBeNull();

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
});
