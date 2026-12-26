import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  API_CSRF_HEADER,
  API_CSRF_HEADER_VALUE,
  type AuthResponse,
  type TaskDto,
  type UserDto,
  type WorkspaceMemberDto,
  type WorkspaceSummaryCountsDto,
  type WorkspaceSummaryDto,
} from "@contracts/api";
import { App } from "@/App";
import { api } from "@/api/endpoints";
import { I18nProvider, LOCALE_STORAGE_KEY } from "@/lib/i18n";
import {
  DEFAULT_VIEW_KEY,
  LIST_DENSITY_KEY,
  TASK_DETAILS_PLACEMENT_KEY,
  TASK_DETAILS_WIDTH_KEY,
} from "@/lib/preferences";
import {
  THEME_MODE_STORAGE_KEY,
  THEME_PALETTE_STORAGE_KEY,
  ThemeProvider,
} from "@/lib/theme";
import { ToastProvider } from "@/components/ui/ToastProvider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SettingsPage } from "@/components/settings/SettingsPage";
import { ProfileSection } from "@/components/settings/sections/ProfileSection";
import { NotificationsSection } from "@/components/settings/sections/NotificationsSection";
import { WorkspaceShell } from "@/components/workspace/WorkspaceShell";

const BASE_USER: UserDto = {
  id: "u-admin",
  email: "alex@nexttodo.dev",
  username: "lin_wan",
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
  createdAt: "2026-01-15T08:00:00Z",
};

const WORKSPACE_1: WorkspaceSummaryDto = {
  id: "w-1",
  name: "核心研发组",
  inviteCode: "CORE123456",
  role: "admin",
  memberCount: 2,
  createdAt: "2026-01-01T00:00:00Z",
};

const WORKSPACE_2: WorkspaceSummaryDto = {
  id: "w-2",
  name: "产品设计组",
  inviteCode: null,
  role: "member",
  memberCount: 5,
  createdAt: "2026-01-05T00:00:00Z",
};

const MEMBERS: WorkspaceMemberDto[] = [
  {
    userId: BASE_USER.id,
    email: BASE_USER.email,
    displayName: BASE_USER.displayName,
    avatarColor: BASE_USER.avatarColor,
    role: "admin",
    joinedAt: "2026-01-01T00:00:00Z",
  },
  {
    userId: "u-maya",
    email: "maya@nexttodo.dev",
    displayName: "林雅",
    avatarColor: "#10B981",
    role: "member",
    joinedAt: "2026-01-02T00:00:00Z",
  },
];

const SUMMARY: WorkspaceSummaryCountsDto = {
  inboxCount: 2,
  todayCount: 1,
  upcomingCount: 1,
  allOpenCount: 4,
  completedCount: 1,
  overdueCount: 0,
  unreadNotificationCount: 2,
};

const ASSIGNED_TASK: TaskDto = {
  id: "t-assigned",
  workspaceId: "w-1",
  projectId: null,
  title: "完成设置中心联调",
  description: "",
  status: "todo",
  priority: "high",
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
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-02T00:00:00Z",
  tags: [],
  subtasks: [],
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

function clearHash() {
  const { pathname, search } = window.location;
  window.history.replaceState(null, "", `${pathname}${search}`);
}

async function openAccountMenu(user: ReturnType<typeof userEvent.setup>) {
  await user.click(
    await screen.findByRole("button", { name: /^打开账户菜单（/ }),
  );
}

async function openSettingsFromSidebar(user: ReturnType<typeof userEvent.setup>) {
  await openAccountMenu(user);
  await user.click(screen.getByRole("menuitem", { name: "设置" }));
  await screen.findByRole("heading", { name: "设置" });
}

async function runPaletteAction(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
) {
  await user.keyboard("{Control>}k{/Control}");
  const palette = await screen.findByRole("dialog", { name: "命令面板" });
  await user.click(within(palette).getByRole("option", { name }));
}

describe("Linear-Style Settings Center & Full-Stack User Preferences Sync", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    clearHash();
  });

  it("remembers the workspace sidebar per user and restores navigation from either collapsed mode", async () => {
    const user = userEvent.setup();
    let account = BASE_USER;
    vi.spyOn(globalThis, "fetch").mockImplementation(async input => {
      const url = String(input);
      if (url === "/api/auth/me") return okJson({ user: account, workspaces: [WORKSPACE_1] });
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      if (url.includes("/projects")) return okJson({ items: [{ id: "p1", name: "产品设计", color: "#5050ff" }] });
      if (url.includes("/tags")) return okJson({ items: [{ id: "t1", name: "重要", color: "#aa0000" }] });
      return okJson({ items: [], unreadCount: 0 });
    });
    const first = render(<App />);
    await user.click(await screen.findByRole("button", { name: "收起侧边栏" }));
    const rail = within(screen.getByRole("complementary"));
    const projects = rail.getByRole("button", { name: "项目" });
    await user.click(projects);
    expect(await screen.findByRole("menuitem", { name: "产品设计" })).toBeVisible();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(projects).toHaveFocus());
    const tags = rail.getByRole("button", { name: "标签" });
    await user.click(tags);
    await user.click(await screen.findByRole("menuitem", { name: "重要" }));
    expect(tags).toHaveAttribute("aria-pressed", "true");
    await user.click(rail.getByRole("button", { name: "设置" }));
    await user.click(screen.getByRole("button", { name: "外观与语言" }));
    expect(screen.getAllByRole("radio", { name: "仅显示图标" })).toHaveLength(1);
    await user.click(screen.getByRole("radio", { name: "完全隐藏" }));
    expect(screen.queryByRole("complementary")).toBeNull();
    first.unmount();
    clearHash();

    const second = render(<App />);
    const expand = await screen.findByRole("button", { name: "展开侧边栏" });
    expect(screen.queryByRole("complementary")).toBeNull();
    await user.click(expand);
    expect(screen.getByRole("button", { name: "收起侧边栏" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "收起侧边栏" }));
    second.unmount();

    account = { ...BASE_USER, id: "other-user" };
    render(<App />);
    expect(await screen.findByRole("button", { name: "收起侧边栏" })).toBeVisible();
  });

  it("supports hash sub-routes, direct URL loading, unknown sub-route fallback, replaceState single-step back, and Sidebar/CommandPalette entry points", async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      if (url.includes("/tasks")) return okJson({ items: [ASSIGNED_TASK] });
      return okJson({ items: [], unreadCount: 2 });
    });

    // 1. Direct URL load to #/settings/shortcuts
    window.history.replaceState(null, "", "#/settings/shortcuts");
    const first = render(
      <I18nProvider>
        <ThemeProvider>
          <ToastProvider>
            <WorkspaceShell
              user={BASE_USER}
              workspaces={[WORKSPACE_1, WORKSPACE_2]}
              activeWorkspace={WORKSPACE_1}
              onSelectWorkspace={vi.fn()}
              onWorkspaceUpdated={vi.fn()}
              onWorkspaceCreatedOrJoined={vi.fn()}
              onLeftWorkspace={vi.fn()}
              onLogout={vi.fn()}
            />
          </ToastProvider>
        </ThemeProvider>
      </I18nProvider>,
    );

    const shortcutsMain = within(screen.getByRole("main", { name: "设置" }));
    const heading = shortcutsMain.getByRole("heading", { level: 1, name: "设置" });
    expect(heading).toHaveFocus();
    const header = heading.closest("header");
    expect(header).toContainElement(shortcutsMain.getByText("管理个人资料、外观、通知和工作区偏好。"));
    expect(header).toContainElement(shortcutsMain.getByRole("button", { name: "返回任务" }));
    expect(
      shortcutsMain.getByRole("heading", { name: "键盘快捷键" }),
    ).toBeInTheDocument();
    expect(shortcutsMain.getByText("Ctrl / ⌘")).toBeInTheDocument();
    expect(shortcutsMain.getByText("打开命令面板")).toBeInTheDocument();
    expect(shortcutsMain.getByText("在列表与看板视图间切换")).toBeInTheDocument();
    await user.click(shortcutsMain.getByRole("button", { name: "关于 NextTodo" }));
    expect(window.location.hash).toBe("#/settings/about");
    expect(shortcutsMain.getByText(/^v\d+\.\d+\.\d+(-beta\.[1-9]\d*)?$/)).toBeInTheDocument();
    first.unmount();

    // 2. Unknown sub-route #/settings/nonexistent falls back cleanly to profile
    window.history.replaceState(null, "", "#/settings/nonexistent");
    const second = render(
      <I18nProvider>
        <ThemeProvider>
          <ToastProvider>
            <WorkspaceShell
              user={BASE_USER}
              workspaces={[WORKSPACE_1, WORKSPACE_2]}
              activeWorkspace={WORKSPACE_1}
              onSelectWorkspace={vi.fn()}
              onWorkspaceUpdated={vi.fn()}
              onWorkspaceCreatedOrJoined={vi.fn()}
              onLeftWorkspace={vi.fn()}
              onLogout={vi.fn()}
            />
          </ToastProvider>
        </ThemeProvider>
      </I18nProvider>,
    );

    expect(
      screen.getByRole("heading", { name: "个人资料" }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "返回任务" }));
    expect(window.location.hash).toBe("");
    expect(await screen.findByRole("heading", { name: "今天" })).toBeInTheDocument();

    // 3. The account menu supports keyboard dismissal and opens Settings at Profile.
    const accountTrigger = screen.getByRole("button", {
      name: "打开账户菜单（林晚）",
    });
    accountTrigger.focus();
    await user.keyboard("{Enter}");
    expect(screen.getAllByRole("menuitem")).toHaveLength(3);
    const help = screen.getByRole("menuitem", { name: "文档中心" });
    expect(help).toHaveAttribute("href", "/help/");
    expect(help).toHaveAttribute("target", "_blank");
    expect(screen.getByRole("menuitem", { name: "退出登录" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(accountTrigger).toHaveFocus());

    await openSettingsFromSidebar(user);
    expect(window.location.hash).toBe("#/settings");
    expect(screen.getByRole("heading", { name: "个人资料" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "设置" })).toHaveFocus();

    // Switch through multiple sections (uses replaceState) then click Back -> returns in one step and restores focus
    await user.click(screen.getByRole("button", { name: "外观与语言" }));
    expect(window.location.hash).toBe("#/settings/appearance");
    await user.click(screen.getByRole("button", { name: "任务导入导出" }));
    expect(window.location.hash).toBe("#/settings/transfer");
    expect(screen.getByRole("link", { name: "格式与示例" })).toHaveAttribute("href", "/help/?page=guide/transfer.md");
    await user.click(screen.getByRole("button", { name: "工作区与团队" }));
    expect(window.location.hash).toBe("#/settings/workspaces");

    await user.click(screen.getByRole("button", { name: "返回任务" }));
    await waitFor(() => expect(window.location.hash).toBe(""));
    expect(accountTrigger).toHaveFocus();

    // 4. Open Settings via CommandPalette (Ctrl+K -> "打开设置")
    await user.keyboard("{Control>}k{/Control}");
    const palette = await screen.findByRole("dialog", { name: "命令面板" });
    await user.click(
      within(palette).getByRole("option", { name: "打开设置" }),
    );
    expect(window.location.hash).toBe("#/settings");
    expect(screen.getByRole("heading", { name: "设置" })).toHaveFocus();
    second.unmount();
  });

  it("opens Settings from the mobile account menu and restores focus to the navigation button", async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      if (String(input).includes("/summary")) return okJson(SUMMARY);
      return okJson({ items: [], unreadCount: 0 });
    });

    render(
      <I18nProvider>
        <ThemeProvider>
          <ToastProvider>
            <WorkspaceShell
              user={BASE_USER}
              workspaces={[WORKSPACE_1]}
              activeWorkspace={WORKSPACE_1}
              onSelectWorkspace={vi.fn()}
              onWorkspaceUpdated={vi.fn()}
              onWorkspaceCreatedOrJoined={vi.fn()}
              onLeftWorkspace={vi.fn()}
              onLogout={vi.fn()}
            />
          </ToastProvider>
        </ThemeProvider>
      </I18nProvider>,
    );

    await user.click(screen.getByRole("button", { name: "打开导航栏" }));
    const drawer = screen.getByRole("dialog", { name: "工作区" });
    await user.click(
      within(drawer).getByRole("button", { name: "打开账户菜单（林晚）" }),
    );
    await user.click(screen.getByRole("menuitem", { name: "设置" }));

    expect(drawer).not.toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "设置" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "返回任务" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "打开导航栏" })).toHaveFocus();
    });
  });

  it("lets a legacy user set a login username, retry a conflict and cancel a later rename", async () => {
    const user = userEvent.setup();
    const payloads: unknown[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/auth/me") {
        return okJson({ user: { ...BASE_USER, username: null }, workspaces: [WORKSPACE_1] });
      }
      if (url === "/api/auth/me/profile" && init?.method === "PATCH") {
        payloads.push(JSON.parse(String(init.body)));
        if (payloads.length === 1) {
          return new Response(JSON.stringify({
            error: { code: "USERNAME_ALREADY_EXISTS", message: "此用户名已被使用。" },
          }), { status: 409, headers: { "Content-Type": "application/json" } });
        }
        return okJson({ ...BASE_USER, username: "林_Alex-1" });
      }
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      return okJson({ items: [], unreadCount: 0 });
    });
    window.history.replaceState(null, "", "#/settings/profile");
    render(<App />);
    const username = await screen.findByLabelText("用户名");
    expect(username).toHaveValue("");
    const save = () => user.click(screen.getByRole("button", { name: "保存修改" }));
    await user.type(username, "not.allowed");
    await save();
    expect(await screen.findByText(/用户名需为/)).toBeVisible();
    expect(payloads).toEqual([]);
    await user.clear(username);
    await user.type(username, "taken");
    await save();
    expect(await screen.findByText("此用户名已被使用。")).toBeVisible();
    expect(username).toHaveValue("taken");
    await user.clear(username);
    await user.type(username, "  林_Alex-1  ");
    await save();
    expect(await screen.findByText("用户名 · 林_Alex-1")).toBeVisible();
    expect(payloads).toEqual([{ username: "taken" }, { username: "林_Alex-1" }]);
    await user.click(screen.getByRole("button", { name: "外观与语言" }));
    await user.click(screen.getByRole("button", { name: "个人资料" }));
    const saved = screen.getByLabelText("用户名");
    expect(saved).toHaveValue("林_Alex-1");
    expect(screen.getByLabelText("显示名称")).toHaveValue(BASE_USER.displayName);
    await user.clear(saved);
    await user.click(screen.getByRole("button", { name: "取消" }));
    expect(saved).toHaveValue("林_Alex-1");
  });

  it("updates profile displayName & avatarColor via PATCH /api/auth/me/profile, suppresses single-key shortcuts while typing, and propagates immediately to Sidebar, tasks, and members", async () => {
    const user = userEvent.setup();
    const profilePayloads: unknown[] = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url === "/api/auth/me") {
        return okJson({
          user: BASE_USER,
          workspaces: [WORKSPACE_1],
        } satisfies AuthResponse);
      }
      if (url === "/api/auth/me/profile" && method === "PATCH") {
        const body = JSON.parse(String(init?.body ?? "{}"));
        profilePayloads.push(body);
        expect((init?.headers as Record<string, string>)[API_CSRF_HEADER]).toBe(
          API_CSRF_HEADER_VALUE,
        );
        return okJson({
          ...BASE_USER,
          ...body,
        });
      }
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      if (url.includes("/tasks")) return okJson({ items: [ASSIGNED_TASK] });
      return okJson({ items: [], unreadCount: 0 });
    });

    render(<App />);
    expect(await screen.findByText("完成设置中心联调")).toBeInTheDocument();

    await openSettingsFromSidebar(user);

    const nameInput = screen.getByLabelText("显示名称");
    expect(screen.queryByRole("button", { name: "保存修改" })).toBeNull();

    // Typing characters including shortcut keys ("n", "v", "1") inside Settings input must NOT navigate away
    await user.clear(nameInput);
    await user.type(nameInput, "Nova Lin v1");
    expect(window.location.hash).toBe("#/settings");

    // Pick a new avatar color swatch -> live avatar preview updates immediately
    const tealSwatch = screen.getByRole("radio", { name: "头像颜色 #14B8A6" });
    await user.click(tealSwatch);
    expect(tealSwatch).toHaveAttribute("aria-checked", "true");
    const liveAvatar = screen.getByTestId("profile-live-avatar");
    expect(liveAvatar).toHaveTextContent("NV");
    expect(liveAvatar).toHaveStyle({ backgroundColor: "rgb(20, 184, 166)" });
    expect(screen.getByText("有 2 项未保存更改")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "取消" }));
    expect(nameInput).toHaveValue("林晚");
    expect(tealSwatch).toHaveAttribute("aria-checked", "false");
    expect(screen.queryByRole("button", { name: "保存修改" })).toBeNull();

    // Re-apply changes and submit
    await user.clear(nameInput);
    await user.type(nameInput, "Nova Lin v1");
    await user.click(tealSwatch);
    await user.click(screen.getByRole("button", { name: "保存修改" }));
    expect(await screen.findByText("个人资料已更新")).toBeInTheDocument();
    expect(screen.getByText("用户名 · lin_wan")).toBeVisible();
    expect(profilePayloads).toEqual([
      { displayName: "Nova Lin v1", avatarColor: "#14B8A6" },
    ]);

    // Propagated immediately to the Sidebar account menu trigger.
    expect(
      screen.getByRole("button", { name: "打开账户菜单（Nova Lin v1）" }),
    ).toBeInTheDocument();

    // Return to tasks -> assigned task avatar title updated immediately without refetching
    await user.click(screen.getByRole("button", { name: "返回任务" }));
    const taskRow = await screen.findByTestId(`task-row-${ASSIGNED_TASK.id}`);
    expect(
      within(taskRow).getByTitle("负责人：Nova Lin v1"),
    ).toBeInTheDocument();

    // Open Team Settings -> Members tab reflects updated displayName immediately
    await user.click(screen.getByRole("button", { name: "团队设置" }));
    const teamPage = await screen.findByRole("main", { name: "团队与工作区" });
    await user.click(within(teamPage).getByRole("button", { name: "成员 (2)" }));
    expect(window.location.hash).toBe("#/team/members");
    expect(within(teamPage).getByText("Nova Lin v1")).toBeInTheDocument();
  });

  it("discards password fields on Escape or cancel without resetting a profile edit", async () => {
    const user = userEvent.setup();
    const changePassword = vi.fn();
    render(
      <I18nProvider>
        <ToastProvider>
          <ProfileSection user={BASE_USER} onChangePassword={changePassword} />
        </ToastProvider>
      </I18nProvider>,
    );
    const name = screen.getByLabelText("显示名称");
    await user.type(name, " A");
    await user.click(screen.getByRole("button", { name: "修改密码" }));
    await user.type(screen.getByLabelText("当前密码"), "temporary");
    await user.click(screen.getByTestId("toggle-current-password"));
    await user.keyboard("{Escape}");
    expect(screen.queryByLabelText("当前密码")).toBeNull();
    expect(screen.getByRole("button", { name: "修改密码" })).toHaveFocus();
    await user.keyboard("{Enter}");
    const current = screen.getByLabelText("当前密码");
    expect(current).toHaveValue("");
    expect(current).toHaveAttribute("type", "password");
    await user.type(current, "temporary");
    await user.type(screen.getByLabelText("新密码"), "short");
    await user.type(screen.getByLabelText("确认新密码"), "short");
    await user.click(screen.getByRole("button", { name: "更新密码" }));
    expect(screen.getByRole("alert")).toBeVisible();
    const form = screen.getByRole("form", { name: "账号安全" });
    await user.click(within(form).getByRole("button", { name: "取消" }));
    expect(screen.getByRole("button", { name: "修改密码" })).toHaveFocus();
    expect(name).toHaveValue("林晚 A");
    await user.keyboard("{Enter}");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByLabelText("新密码")).toHaveValue("");
    expect(screen.getByLabelText("确认新密码")).toHaveValue("");
    expect(changePassword).not.toHaveBeenCalled();
  });

  it("validates change password client rules, handles 400 INVALID_CURRENT_PASSWORD inline without logging out, and clears fields on 204 success", async () => {
    const user = userEvent.setup();
    let passwordCalls = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url === "/api/auth/me") {
        return okJson({
          user: BASE_USER,
          workspaces: [WORKSPACE_1],
        } satisfies AuthResponse);
      }
      if (url === "/api/auth/me/password" && method === "POST") {
        passwordCalls += 1;
        const body = JSON.parse(String(init?.body ?? "{}"));
        if (body.currentPassword === "WrongPass1!") {
          return okJson(
            {
              error: {
                code: "INVALID_CURRENT_PASSWORD",
                message: "当前密码不正确。",
                details: { currentPassword: ["当前密码不正确。"] },
              },
            },
            400,
          );
        }
        return new Response(null, { status: 204 });
      }
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      if (url.includes("/tasks")) return okJson({ items: [] });
      return okJson({ items: [], unreadCount: 0 });
    });

    render(<App />);
    expect(await screen.findByRole("heading", { name: "今天" })).toBeInTheDocument();
    await openSettingsFromSidebar(user);

    expect(screen.queryByLabelText("当前密码")).toBeNull();
    await user.click(screen.getByRole("button", { name: "修改密码" }));
    const currentInput = screen.getByLabelText("当前密码");
    expect(currentInput).toHaveFocus();
    const newInput = screen.getByLabelText("新密码");
    const confirmInput = screen.getByLabelText("确认新密码");
    const updateBtn = screen.getByRole("button", { name: "更新密码" });

    // Show/hide password toggle works cleanly
    expect(currentInput).toHaveAttribute("type", "password");
    await user.click(screen.getByTestId("toggle-current-password"));
    expect(currentInput).toHaveAttribute("type", "text");

    // 1. Client validation: short new password & mismatch
    await user.type(currentInput, "OldPass123!");
    await user.type(newInput, "short");
    await user.type(confirmInput, "different");
    await user.click(updateBtn);
    expect(screen.getByText("新密码长度需为 8 到 128 个字符。")).toBeInTheDocument();
    expect(screen.getByText("两次输入的新密码不一致。")).toBeInTheDocument();
    expect(passwordCalls).toBe(0);

    // 2. Client validation: identical to current password
    await user.clear(newInput);
    await user.clear(confirmInput);
    await user.type(newInput, "OldPass123!");
    await user.type(confirmInput, "OldPass123!");
    await user.click(updateBtn);
    expect(screen.getByText("新密码不能与当前密码相同。")).toBeInTheDocument();
    expect(passwordCalls).toBe(0);

    // 3. Server 400 INVALID_CURRENT_PASSWORD -> inline error & stays signed in
    await user.clear(currentInput);
    await user.clear(newInput);
    await user.clear(confirmInput);
    await user.type(currentInput, "WrongPass1!");
    await user.type(newInput, "NewSecurePass9!");
    await user.type(confirmInput, "NewSecurePass9!");
    await user.click(updateBtn);

    expect(await screen.findByText("当前密码不正确。")).toBeInTheDocument();
    expect(passwordCalls).toBe(1);
    // Session MUST stay authenticated (still on Settings page, not kicked to AuthView)
    expect(screen.getByRole("heading", { name: "设置" })).toBeInTheDocument();

    // 4. Correct current password -> 204 clears all inputs & shows success toast
    await user.clear(currentInput);
    await user.type(currentInput, "CorrectPass1!");
    await user.click(updateBtn);

    expect(await screen.findByText("密码已更新")).toBeInTheDocument();
    expect(passwordCalls).toBe(2);
    expect(screen.getByRole("button", { name: "修改密码" })).toHaveFocus();
    expect(screen.queryByLabelText("当前密码")).toBeNull();
    await user.click(screen.getByRole("button", { name: "修改密码" }));
    expect(screen.getByLabelText("当前密码")).toHaveValue("");
    expect(screen.getByLabelText("新密码")).toHaveValue("");
    expect(screen.getByLabelText("确认新密码")).toHaveValue("");
    expect(screen.getByLabelText("当前密码")).toHaveAttribute("type", "password");
  });

  it("hydrates preferences from /auth/me, coalesces rapid multi-field edits into minimal deltas, rolls back failed fields cleanly, and applies density & defaultView", async () => {
    const user = userEvent.setup();
    const patchPayloads: unknown[] = [];
    const patch1 = createDeferred<Response>();
    const patch2 = createDeferred<Response>();
    const patch3 = createDeferred<Response>();
    let patchCount = 0;

    let serverUser: UserDto = {
      ...BASE_USER,
      themeMode: "dark",
      themePalette: "rose",
      taskDetailsPlacement: "right",
      taskDetailsWidth: "standard",
      listDensity: "compact",
      defaultView: "inbox",
    };

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url === "/api/auth/me") {
        return okJson({
          user: serverUser,
          workspaces: [WORKSPACE_1, WORKSPACE_2],
        } satisfies AuthResponse);
      }
      if (url === "/api/auth/me/preferences" && method === "PATCH") {
        const body = JSON.parse(String(init?.body ?? "{}"));
        patchPayloads.push(body);
        patchCount += 1;
        if (patchCount === 1) return patch1.promise;
        if (patchCount === 2) return patch2.promise;
        return patch3.promise;
      }
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      if (url.includes("/tasks")) return okJson({ items: [ASSIGNED_TASK] });
      return okJson({ items: [], unreadCount: 0 });
    });

    render(<App />);

    // Hydrated from /auth/me: defaultView = "inbox", dark mode, rose palette, compact TaskListView
    expect(
      await screen.findByRole("heading", { name: "收件箱" }),
    ).toBeInTheDocument();
    expect(document.documentElement).toHaveClass("dark");
    expect(document.documentElement).toHaveAttribute("data-theme-palette", "rose");
    const taskRow = await screen.findByTestId(`task-row-${ASSIGNED_TASK.id}`);
    expect(taskRow.closest("[data-density]")).toHaveAttribute(
      "data-density",
      "compact",
    );

    // Open Settings -> Preferences
    await openSettingsFromSidebar(user);
    await user.click(screen.getByRole("button", { name: "工作区偏好" }));

    // Verify dynamic TaskDetailsPreview reflects hydrated placement="right" & width="standard"
    const preview = screen.getByTestId("task-details-preview");
    expect(preview).toHaveAttribute("data-placement", "right");
    expect(preview).toHaveAttribute("data-width", "standard");

    // 1. Change width -> "wide" (starts PATCH #1 with minimal payload { taskDetailsWidth: "wide" })
    await user.click(screen.getByRole("radio", { name: "加宽" }));
    expect(preview).toHaveAttribute("data-width", "wide");
    expect(patchPayloads).toEqual([{ taskDetailsWidth: "wide" }]);

    // While PATCH #1 is still in flight, change BOTH density -> "comfortable" AND defaultView -> "upcoming"
    await user.click(screen.getByRole("radio", { name: "舒适" }));
    await user.click(screen.getByRole("radio", { name: "即将到来" }));
    // Single-flight queue holds both until PATCH #1 finishes
    expect(patchPayloads).toHaveLength(1);

    // Resolve PATCH #1 -> queue coalesces the 2 pending edits into ONE PATCH #2
    serverUser = { ...serverUser, taskDetailsWidth: "wide" };
    patch1.resolve(okJson(serverUser));

    await waitFor(() => expect(patchPayloads).toHaveLength(2));
    expect(patchPayloads[1]).toEqual({
      listDensity: "comfortable",
      defaultView: "upcoming",
    });

    // Resolve PATCH #2
    serverUser = {
      ...serverUser,
      listDensity: "comfortable",
      defaultView: "upcoming",
    };
    patch2.resolve(okJson(serverUser));

    // Switch to Workspaces section and switch to WORKSPACE_2 -> defaultView ("upcoming") takes effect!
    await user.click(screen.getByRole("button", { name: "工作区与团队" }));
    const ws2Card = screen.getByTestId(`settings-workspace-${WORKSPACE_2.id}`);
    await user.click(
      within(ws2Card).getByRole("button", { name: "切换工作区" }),
    );
    expect(
      await screen.findByRole("heading", { name: "即将到来" }),
    ).toBeInTheDocument();
    const updatedTaskRow = await screen.findByTestId(
      `task-row-${ASSIGNED_TASK.id}`,
    );
    expect(updatedTaskRow.closest("[data-density]")).toHaveAttribute(
      "data-density",
      "comfortable",
    );

    // 3. The CommandPalette theme cycle rolls back themeMode when PATCH #3 fails.
    await runPaletteAction(user, "切换显示模式（浅色 / 深色 / 跟随系统）");
    await waitFor(() => expect(patchPayloads).toHaveLength(3));
    expect(patchPayloads[2]).toEqual({ themeMode: "system" });

    patch3.resolve(
      okJson(
        { error: { code: "INTERNAL_ERROR", message: "DB failed" } },
        500,
      ),
    );
    expect(await screen.findByText("无法保存偏好设置")).toBeInTheDocument();
    expect(document.documentElement).toHaveClass("dark");
  });

  it("renders Notifications section Switch, permission diagnostics, Send Test Notification, and Notification Center quick link", async () => {
    const user = userEvent.setup();
    const notificationSpy = vi.fn();
    class MockNotification {
      static permission: NotificationPermission = "granted";
      static requestPermission = vi.fn(async () => "granted" as const);
      constructor(title: string, options?: NotificationOptions) {
        notificationSpy(title, options);
      }
    }
    vi.stubGlobal("isSecureContext", true);
    vi.stubGlobal("Notification", MockNotification);

    const onToggleDesktop = vi.fn().mockResolvedValue(undefined);
    const onOpenNotifications = vi.fn();

    const { rerender } = render(
      <I18nProvider>
        <ThemeProvider>
          <ToastProvider>
            <SettingsPage
              activeSection="notifications"
              user={BASE_USER}
              taskDetailsPlacement="center"
              taskDetailsWidth="wide"
              sidebarCollapsedDesktop={false}
              desktopNotifEnabled={false}
              desktopNotifSupported={true}
              desktopNotifPermission="default"
              unreadNotifications={3}
              onChangeTaskDetailsPlacement={vi.fn()}
              onChangeTaskDetailsWidth={vi.fn()}
              onChangeLocale={vi.fn()}
              onToggleDesktopNotifications={onToggleDesktop}
              onOpenNotifications={onOpenNotifications}
              onBack={vi.fn()}
              onOpenMobileSidebar={vi.fn()}
              onExpandDesktopSidebar={vi.fn()}
            />
          </ToastProvider>
        </ThemeProvider>
      </I18nProvider>,
    );

    const toggleSwitch = screen.getByRole("switch", { name: "桌面推送提醒" });
    expect(toggleSwitch).not.toBeChecked();
    expect(toggleSwitch).toBeEnabled();
    expect(screen.getByTestId("notification-permission-card")).toHaveAttribute(
      "data-permission",
      "default",
    );
    expect(
      screen.getByRole("button", { name: "发送测试通知" }),
    ).toBeDisabled();

    await user.click(toggleSwitch);
    expect(onToggleDesktop).toHaveBeenCalledTimes(1);

    // Granted & enabled -> Send test notification enabled and fires Notification + confirmation toast
    rerender(
      <I18nProvider>
        <ThemeProvider>
          <ToastProvider>
            <SettingsPage
              activeSection="notifications"
              user={BASE_USER}
              taskDetailsPlacement="center"
              taskDetailsWidth="wide"
              sidebarCollapsedDesktop={false}
              desktopNotifEnabled={true}
              desktopNotifSupported={true}
              desktopNotifPermission="granted"
              unreadNotifications={3}
              onChangeTaskDetailsPlacement={vi.fn()}
              onChangeTaskDetailsWidth={vi.fn()}
              onChangeLocale={vi.fn()}
              onToggleDesktopNotifications={onToggleDesktop}
              onOpenNotifications={onOpenNotifications}
              onBack={vi.fn()}
              onOpenMobileSidebar={vi.fn()}
              onExpandDesktopSidebar={vi.fn()}
            />
          </ToastProvider>
        </ThemeProvider>
      </I18nProvider>,
    );

    expect(screen.getByRole("switch", { name: "桌面推送提醒" })).toBeChecked();
    const sendTestBtn = screen.getByRole("button", { name: "发送测试通知" });
    expect(sendTestBtn).toBeEnabled();
    await user.click(sendTestBtn);
    expect(notificationSpy).toHaveBeenCalledWith("NextTodo 测试提醒", {
      body: "桌面通知工作正常，任务到期时你将收到类似提醒。",
    });
    expect(await screen.findByText("已发送测试通知")).toBeInTheDocument();

    // Unread count badge + quick open Notification Center button
    expect(screen.getByText("3 条未读")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "打开通知中心" }));
    expect(onOpenNotifications).toHaveBeenCalledTimes(1);

    // Denied & insecure states disable switch and show accurate diagnostic labels
    rerender(
      <I18nProvider>
        <ThemeProvider>
          <ToastProvider>
            <SettingsPage
              activeSection="notifications"
              user={BASE_USER}
              taskDetailsPlacement="center"
              taskDetailsWidth="wide"
              sidebarCollapsedDesktop={false}
              desktopNotifEnabled={false}
              desktopNotifSupported={false}
              desktopNotifPermission="insecure"
              unreadNotifications={0}
              onChangeTaskDetailsPlacement={vi.fn()}
              onChangeTaskDetailsWidth={vi.fn()}
              onChangeLocale={vi.fn()}
              onToggleDesktopNotifications={onToggleDesktop}
              onOpenNotifications={onOpenNotifications}
              onBack={vi.fn()}
              onOpenMobileSidebar={vi.fn()}
              onExpandDesktopSidebar={vi.fn()}
            />
          </ToastProvider>
        </ThemeProvider>
      </I18nProvider>,
    );

    expect(
      screen.getByRole("switch", { name: "桌面推送提醒" }),
    ).toBeDisabled();
    expect(screen.getByText("需要安全连接")).toBeInTheDocument();

    // Denied state disables switch and shows blocked guidance
    rerender(
      <I18nProvider>
        <ThemeProvider>
          <ToastProvider>
            <SettingsPage
              activeSection="notifications"
              user={BASE_USER}
              taskDetailsPlacement="center"
              taskDetailsWidth="wide"
              sidebarCollapsedDesktop={false}
              desktopNotifEnabled={false}
              desktopNotifSupported={true}
              desktopNotifPermission="denied"
              unreadNotifications={0}
              onChangeTaskDetailsPlacement={vi.fn()}
              onChangeTaskDetailsWidth={vi.fn()}
              onChangeLocale={vi.fn()}
              onToggleDesktopNotifications={onToggleDesktop}
              onOpenNotifications={onOpenNotifications}
              onBack={vi.fn()}
              onOpenMobileSidebar={vi.fn()}
              onExpandDesktopSidebar={vi.fn()}
            />
          </ToastProvider>
        </ThemeProvider>
      </I18nProvider>,
    );

    expect(
      screen.getByRole("switch", { name: "桌面推送提醒" }),
    ).toBeDisabled();
    expect(screen.getByText("已阻止")).toBeInTheDocument();
  });

  it("keeps the team page open when switching workspaces and isolates the name draft and permissions", async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, "", "#/team");
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === "/api/auth/me") return okJson({ user: BASE_USER, workspaces: [WORKSPACE_1, WORKSPACE_2] });
      if (url.includes("/summary")) return okJson(SUMMARY);
      return okJson({ items: [], unreadCount: 0 });
    });
    render(<App />);
    const input = await screen.findByLabelText("工作区名称");
    await user.type(input, " A");
    const select = screen.getByRole("combobox", { name: "当前工作区" });
    await user.click(select);
    await user.click(screen.getByRole("option", { name: WORKSPACE_2.name }));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("工作区名称尚未保存");
    await user.keyboard("{Escape}");
    expect(input).toHaveValue(WORKSPACE_1.name + " A");
    await user.click(select);
    await user.click(screen.getByRole("option", { name: WORKSPACE_2.name }));
    await user.click(screen.getByRole("button", { name: "放弃修改" }));
    expect(window.location.hash).toBe("#/team");
    expect(await screen.findByLabelText("工作区名称")).toHaveValue(WORKSPACE_2.name);
    expect(screen.getByLabelText("工作区名称")).toBeDisabled();
    expect(screen.queryByRole("button", { name: "团队推送" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("workspace-invite-code")).not.toBeInTheDocument();

    act(() => {
      window.history.replaceState(null, "", "#/team/push");
      window.dispatchEvent(new Event("hashchange"));
    });
    expect(window.location.hash).toBe("#/team");
    expect(screen.getByRole("button", { name: "工作区设置", current: "page" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "团队推送" })).not.toBeInTheDocument();
  });

  it("opens team sections and actions from the Workspaces section", async () => {
    const user = userEvent.setup();
    const onOpenTeam = vi.fn();
    const onSelectWorkspace = vi.fn();

    render(
      <I18nProvider>
        <ThemeProvider>
          <ToastProvider>
            <SettingsPage
              activeSection="workspaces"
              user={BASE_USER}
              workspaces={[WORKSPACE_1, WORKSPACE_2]}
              activeWorkspace={WORKSPACE_1}
              taskDetailsPlacement="center"
              taskDetailsWidth="wide"
              sidebarCollapsedDesktop={false}
              onChangeTaskDetailsPlacement={vi.fn()}
              onChangeTaskDetailsWidth={vi.fn()}
              onChangeLocale={vi.fn()}
              onSelectWorkspace={onSelectWorkspace}
              onOpenTeam={onOpenTeam}
              onBack={vi.fn()}
              onOpenMobileSidebar={vi.fn()}
              onExpandDesktopSidebar={vi.fn()}
            />
          </ToastProvider>
        </ThemeProvider>
      </I18nProvider>,
    );

    const activeCard = screen.getByTestId(`settings-workspace-${WORKSPACE_1.id}`);
    await user.click(within(activeCard).getByRole("button", { name: "团队设置" }));
    expect(onOpenTeam).toHaveBeenLastCalledWith("general");

    await user.click(within(activeCard).getByRole("button", { name: "成员" }));
    expect(onOpenTeam).toHaveBeenLastCalledWith("members");

    const otherCard = screen.getByTestId(`settings-workspace-${WORKSPACE_2.id}`);
    await user.click(
      within(otherCard).getByRole("button", { name: "切换工作区" }),
    );
    expect(onSelectWorkspace).toHaveBeenCalledWith(WORKSPACE_2.id);

    await user.click(screen.getByRole("button", { name: /创建新团队/ }));
    expect(onOpenTeam).toHaveBeenLastCalledWith("create");

    await user.click(screen.getByRole("button", { name: /通过邀请码加入/ }));
    expect(onOpenTeam).toHaveBeenLastCalledWith("join");
  });

  // ---------------------------------------------------------------------------
  // Stage 4B Review Fix Regression Tests (All 10 Findings)
  // ---------------------------------------------------------------------------

  it("Blocking #1: adopts cross-device preference updates from server without sending a clobbering second PATCH", async () => {
    const user = userEvent.setup();
    const patchPayloads: unknown[] = [];
    const patch1 = createDeferred<Response>();
    const patch2 = createDeferred<Response>();

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url === "/api/auth/me") {
        return okJson({
          user: {
            ...BASE_USER,
            themePalette: "indigo",
            listDensity: "comfortable",
          },
          workspaces: [WORKSPACE_1],
        } satisfies AuthResponse);
      }
      if (url === "/api/auth/me/preferences" && method === "PATCH") {
        const body = JSON.parse(String(init?.body ?? "{}"));
        patchPayloads.push(body);
        if (patchPayloads.length === 1) return patch1.promise;
        return patch2.promise;
      }
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      if (url.includes("/tasks")) return okJson({ items: [ASSIGNED_TASK] });
      return okJson({ items: [], unreadCount: 0 });
    });

    render(<App />);
    expect(await screen.findByRole("heading", { name: "今天" })).toBeInTheDocument();
    expect(document.documentElement).toHaveAttribute(
      "data-theme-palette",
      "indigo",
    );

    await openSettingsFromSidebar(user);
    await user.click(screen.getByRole("button", { name: "工作区偏好" }));

    // Device A edits ONLY listDensity -> "compact"
    await user.click(screen.getByRole("radio", { name: "紧凑" }));
    expect(patchPayloads).toEqual([{ listDensity: "compact" }]);

    // Server responds with Device B's saved themePalette: "teal" alongside Device A's listDensity: "compact"
    patch1.resolve(
      okJson({
        ...BASE_USER,
        themePalette: "teal",
        listDensity: "compact",
      }),
    );

    await waitFor(() =>
      expect(document.documentElement).toHaveAttribute(
        "data-theme-palette",
        "teal",
      ),
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    // MUST send ONLY 1 PATCH (no second PATCH clobbering themePalette back to "indigo")
    expect(patchPayloads).toHaveLength(1);
    expect(patchPayloads[0]).toEqual({ listDensity: "compact" });

    // Appearance section also reflects adopted "teal" palette
    await user.click(screen.getByRole("button", { name: "外观与语言" }));
    expect(screen.getByRole("radio", { name: "松石" })).toBeChecked();
  });

  it("Blocking #2: waits for in-flight profile/password writes before POST /api/auth/logout and blocks cross-session stale responses and stale 401s", async () => {
    const user = userEvent.setup();
    const events: string[] = [];
    const profileWrite1 = createDeferred<Response>();
    const passwordWrite1 = createDeferred<Response>();
    let logoutCalls = 0;

    // Part A: In-flight profile write delays POST /api/auth/logout until settled
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url === "/api/auth/me") {
        return okJson({
          user: BASE_USER,
          workspaces: [WORKSPACE_1],
        } satisfies AuthResponse);
      }
      if (url === "/api/auth/me/profile" && method === "PATCH") {
        events.push("profile-start");
        return profileWrite1.promise;
      }
      if (url === "/api/auth/me/password" && method === "POST") {
        events.push("password-start");
        return passwordWrite1.promise;
      }
      if (url === "/api/auth/logout" && method === "POST") {
        logoutCalls += 1;
        events.push("logout-called");
        return new Response(null, { status: 204 });
      }
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      if (url.includes("/tasks")) return okJson({ items: [] });
      return okJson({ items: [], unreadCount: 0 });
    });

    const first = render(<App />);
    expect(await screen.findByRole("heading", { name: "今天" })).toBeInTheDocument();
    await openSettingsFromSidebar(user);

    const nameInput = screen.getByLabelText("显示名称");
    await user.clear(nameInput);
    await user.type(nameInput, "Pending Name");
    await user.click(screen.getByRole("button", { name: "保存修改" }));

    // Also start an in-flight password write at the same time
    await user.click(screen.getByRole("button", { name: "修改密码" }));
    await user.type(screen.getByLabelText("当前密码"), "OldPass123!");
    await user.type(screen.getByLabelText("新密码"), "NewPass123!");
    await user.type(screen.getByLabelText("确认新密码"), "NewPass123!");
    await user.click(screen.getByRole("button", { name: "更新密码" }));
    expect(events).toEqual(["profile-start", "password-start"]);

    // Click Sign Out while BOTH profile and password writes are still in flight
    await user.click(
      within(screen.getByRole("main", { name: "设置" })).getByRole("button", {
        name: "退出登录",
      }),
    );

    // Logout MUST NOT fire until ALL in-flight cookie writes settle
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(logoutCalls).toBe(0);

    // Resolve profile write -> logout STILL waits because password write is pending
    events.push("profile-resolved");
    profileWrite1.resolve(okJson({ ...BASE_USER, displayName: "Pending Name" }));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(logoutCalls).toBe(0);

    // Resolve password write -> NOW logout fires strictly afterward
    events.push("password-resolved");
    passwordWrite1.resolve(new Response(null, { status: 204 }));

    expect(
      await screen.findByRole("heading", { name: "欢迎回来" }),
    ).toBeInTheDocument();
    expect(logoutCalls).toBe(1);
    expect(events).toEqual([
      "profile-start",
      "password-start",
      "profile-resolved",
      "password-resolved",
      "logout-called",
    ]);
    first.unmount();

    // Part B: Stale Account A profile 200 and stale Account A password 401 resolving after Account B logs in
    vi.restoreAllMocks();
    window.localStorage.clear();
    clearHash();

    const accountA: UserDto = {
      ...BASE_USER,
      id: "u-acct-a",
      email: "a@nexttodo.dev",
      displayName: "Account A",
    };
    const accountB: UserDto = {
      ...BASE_USER,
      id: "u-acct-b",
      email: "b@nexttodo.dev",
      displayName: "Account B",
    };
    const staleProfileA = createDeferred<Response>();
    const stalePasswordA = createDeferred<Response>();
    let expireNextTasks = false;
    let loginCalls = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url === "/api/auth/me") {
        return okJson({
          user: accountA,
          workspaces: [WORKSPACE_1],
        } satisfies AuthResponse);
      }
      if (url === "/api/auth/login" && method === "POST") {
        loginCalls += 1;
        return okJson({
          user: accountB,
          workspaces: [WORKSPACE_1],
        } satisfies AuthResponse);
      }
      if (url === "/api/auth/me/profile" && method === "PATCH") {
        return staleProfileA.promise;
      }
      if (url === "/api/auth/me/password" && method === "POST") {
        return stalePasswordA.promise;
      }
      if (url.includes("/tasks")) {
        if (expireNextTasks) {
          expireNextTasks = false;
          return okJson(
            { error: { code: "UNAUTHORIZED", message: "Expired" } },
            401,
          );
        }
        return okJson({ items: [] });
      }
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      return okJson({ items: [], unreadCount: 0 });
    });

    render(<App />);
    expect(await screen.findByRole("heading", { name: "今天" })).toBeInTheDocument();
    await openSettingsFromSidebar(user);

    // Start BOTH a profile write and a password write as Account A
    const acctAName = screen.getByLabelText("显示名称");
    await user.clear(acctAName);
    await user.type(acctAName, "Account A Mutated");
    await user.click(screen.getByRole("button", { name: "保存修改" }));

    await user.click(screen.getByRole("button", { name: "修改密码" }));
    await user.type(screen.getByLabelText("当前密码"), "OldPass123!");
    await user.type(screen.getByLabelText("新密码"), "NewPass123!");
    await user.type(screen.getByLabelText("确认新密码"), "NewPass123!");
    await user.click(screen.getByRole("button", { name: "更新密码" }));

    // Trigger session expiry (401 on a non-skipped request) -> kicked to AuthView while Account A writes remain pending
    expireNextTasks = true;
    await user.click(screen.getByRole("button", { name: /收件箱/ }));
    expect(
      await screen.findByText("登录会话已过期，请重新登录。"),
    ).toBeInTheDocument();

    // Sign in as Account B: login MUST wait until Account A's pending cookie writes settle
    await user.type(screen.getByLabelText("邮箱或用户名"), "b@nexttodo.dev");
    await user.type(screen.getByLabelText("密码"), "Password123!");
    await user.click(screen.getByRole("button", { name: "登录" }));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(loginCalls).toBe(0);

    // Settle Account A's stale profile write (200) and stale password write (401)
    staleProfileA.resolve(
      okJson({ ...accountA, displayName: "Account A Mutated" }),
    );
    stalePasswordA.resolve(
      okJson({ error: { code: "UNAUTHORIZED", message: "Expired" } }, 401),
    );

    expect(
      await screen.findByRole("button", {
        name: "打开账户菜单（Account B）",
      }),
    ).toBeInTheDocument();
    expect(loginCalls).toBe(1);

    // Account B's session and displayName MUST remain untouched
    expect(
      screen.getByRole("button", { name: "打开账户菜单（Account B）" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Account A Mutated"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("登录会话已过期，请重新登录。"),
    ).not.toBeInTheDocument();
  });

  it("Important #1: concurrent profile and preference responses never overwrite each other in either arrival order", async () => {
    const user = userEvent.setup();
    const pref1 = createDeferred<Response>();
    const profile1 = createDeferred<Response>();
    const profile2 = createDeferred<Response>();
    const pref2 = createDeferred<Response>();
    const pref3Fail = createDeferred<Response>();
    let prefCalls = 0;
    let profileCalls = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url === "/api/auth/me") {
        return okJson({
          user: BASE_USER,
          workspaces: [WORKSPACE_1],
        } satisfies AuthResponse);
      }
      if (url === "/api/auth/me/preferences" && method === "PATCH") {
        prefCalls += 1;
        if (prefCalls === 1) return pref1.promise;
        if (prefCalls === 2) return pref2.promise;
        return pref3Fail.promise;
      }
      if (url === "/api/auth/me/profile" && method === "PATCH") {
        profileCalls += 1;
        if (profileCalls === 1) return profile1.promise;
        return profile2.promise;
      }
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      if (url.includes("/tasks")) return okJson({ items: [] });
      return okJson({ items: [], unreadCount: 0 });
    });

    render(<App />);
    expect(await screen.findByRole("heading", { name: "今天" })).toBeInTheDocument();
    await openSettingsFromSidebar(user);

    // Order 1: Preference PATCH #1 starts -> Profile PATCH #1 starts -> Profile finishes FIRST -> older Preference finishes SECOND
    await runPaletteAction(user, "切换显示模式（浅色 / 深色 / 跟随系统）");
    expect(prefCalls).toBe(1);

    const nameInput = screen.getByLabelText("显示名称");
    await user.clear(nameInput);
    await user.type(nameInput, "Nova Order 1");
    await user.click(screen.getByRole("button", { name: "保存修改" }));
    expect(profileCalls).toBe(1);

    // Profile #1 resolves first with new displayName (and stale themeMode: "system")
    profile1.resolve(
      okJson({
        ...BASE_USER,
        displayName: "Nova Order 1",
        themeMode: "system",
      }),
    );
    expect(
      await screen.findByRole("button", {
        name: "打开账户菜单（Nova Order 1）",
      }),
    ).toBeInTheDocument();

    // Older Preference #1 resolves second with old displayName ("林晚") and themeMode: "light"
    pref1.resolve(
      okJson({
        ...BASE_USER,
        displayName: "林晚",
        themeMode: "light",
      }),
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    // Must KEEP new profile name "Nova Order 1" AND new themeMode "light"
    expect(
      screen.getByRole("button", {
        name: "打开账户菜单（Nova Order 1）",
      }),
    ).toBeInTheDocument();

    // Order 2: Profile PATCH #2 starts -> Preference PATCH #2 starts -> Preference finishes FIRST -> older Profile finishes SECOND
    await user.clear(nameInput);
    await user.type(nameInput, "Nova Order 2");
    await user.click(screen.getByRole("button", { name: "保存修改" }));
    expect(profileCalls).toBe(2);

    await user.click(screen.getByRole("button", { name: "外观与语言" }));
    await user.click(screen.getByRole("radio", { name: "松石" }));
    expect(prefCalls).toBe(2);

    // Preference #2 resolves first confirming themePalette: "teal"
    pref2.resolve(
      okJson({
        ...BASE_USER,
        displayName: "Nova Order 1",
        themeMode: "light",
        themePalette: "teal",
      }),
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(document.documentElement).toHaveAttribute(
      "data-theme-palette",
      "teal",
    );

    // Older Profile #2 resolves second with new name "Nova Order 2" and STALE themePalette: "indigo"
    profile2.resolve(
      okJson({
        ...BASE_USER,
        displayName: "Nova Order 2",
        themeMode: "light",
        themePalette: "indigo",
      }),
    );
    expect(
      await screen.findByRole("button", {
        name: "打开账户菜单（Nova Order 2）",
      }),
    ).toBeInTheDocument();
    expect(document.documentElement).toHaveAttribute(
      "data-theme-palette",
      "teal",
    );

    // Verify rollback baseline was NOT corrupted by Profile #2's stale themePalette: "indigo"
    await user.click(screen.getByRole("radio", { name: "暮莓" }));
    expect(prefCalls).toBe(3);
    pref3Fail.resolve(
      okJson({ error: { code: "INTERNAL_ERROR", message: "Fail" } }, 500),
    );
    expect(await screen.findByText("无法保存偏好设置")).toBeInTheDocument();
    // Rollback MUST restore "teal", NOT stale "indigo"
    expect(document.documentElement).toHaveAttribute(
      "data-theme-palette",
      "teal",
    );
  });

  it("Important #2: in-flight GET tasks/members responses with stale profile info do not revert updated displayName", async () => {
    const user = userEvent.setup();
    const delayedTasks = createDeferred<Response>();
    const delayedMembers = createDeferred<Response>();

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url === "/api/auth/me") {
        return okJson({
          user: BASE_USER,
          workspaces: [WORKSPACE_1],
        } satisfies AuthResponse);
      }
      if (url === "/api/auth/me/profile" && method === "PATCH") {
        const body = JSON.parse(String(init?.body ?? "{}"));
        return okJson({ ...BASE_USER, ...body });
      }
      if (url.includes("/members")) return delayedMembers.promise;
      if (url.includes("/tasks")) return delayedTasks.promise;
      if (url.includes("/summary")) return okJson(SUMMARY);
      return okJson({ items: [], unreadCount: 0 });
    });

    render(<App />);
    // Save updated profile while initial GET /tasks & GET /members are still in flight
    await openSettingsFromSidebar(user);
    const nameInput = screen.getByLabelText("显示名称");
    await user.clear(nameInput);
    await user.type(nameInput, "林晚 Pro");
    await user.click(screen.getByRole("button", { name: "保存修改" }));
    expect(await screen.findByText("个人资料已更新")).toBeInTheDocument();

    // Now resolve the stale GET /members and GET /tasks containing OLD displayName ("林晚")
    delayedMembers.resolve(okJson({ items: MEMBERS }));
    delayedTasks.resolve(okJson({ items: [ASSIGNED_TASK] }));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    // Return to tasks -> task row assignee MUST render reconciled "林晚 Pro"
    await user.click(screen.getByRole("button", { name: "返回任务" }));
    const taskRow = await screen.findByTestId(`task-row-${ASSIGNED_TASK.id}`);
    expect(
      within(taskRow).getByTitle("负责人：林晚 Pro"),
    ).toBeInTheDocument();

    // Team Settings -> Members tab MUST render reconciled "林晚 Pro"
    await user.click(screen.getByRole("button", { name: "团队设置" }));
    const page = await screen.findByRole("main", { name: "团队与工作区" });
    await user.click(within(page).getByRole("button", { name: "成员 (2)" }));
    expect(within(page).getByText("林晚 Pro")).toBeInTheDocument();
  });

  it("Important #4: standalone SettingsPage persists listDensity & defaultView via localStorage across remount, and standalone ProfileSection updates dirty & Reset baseline", async () => {
    const user = userEvent.setup();

    // Part A: Standalone SettingsPage without onChangeListDensity / onChangeDefaultView
    const first = render(
      <I18nProvider>
        <ThemeProvider>
          <ToastProvider>
            <SettingsPage
              activeSection="preferences"
              user={BASE_USER}
              sidebarCollapsedDesktop={false}
              onChangeLocale={vi.fn()}
              onBack={vi.fn()}
              onOpenMobileSidebar={vi.fn()}
              onExpandDesktopSidebar={vi.fn()}
            />
          </ToastProvider>
        </ThemeProvider>
      </I18nProvider>,
    );

    await user.click(screen.getByRole("radio", { name: "紧凑" }));
    await user.click(screen.getByRole("radio", { name: "即将到来" }));
    expect(screen.getByRole("radio", { name: "紧凑" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "即将到来" })).toBeChecked();
    first.unmount();

    // Remount standalone SettingsPage -> selections persisted via localStorage
    const second = render(
      <I18nProvider>
        <ThemeProvider>
          <ToastProvider>
            <SettingsPage
              activeSection="preferences"
              user={BASE_USER}
              sidebarCollapsedDesktop={false}
              onChangeLocale={vi.fn()}
              onBack={vi.fn()}
              onOpenMobileSidebar={vi.fn()}
              onExpandDesktopSidebar={vi.fn()}
            />
          </ToastProvider>
        </ThemeProvider>
      </I18nProvider>,
    );

    expect(screen.getByRole("radio", { name: "紧凑" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "即将到来" })).toBeChecked();
    second.unmount();

    // Part B: Standalone ProfileSection without onUserUpdated / onUpdateProfile
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      okJson({ ...BASE_USER, displayName: "Standalone Nova" }),
    );

    render(
      <I18nProvider>
        <ToastProvider>
          <ProfileSection user={BASE_USER} />
        </ToastProvider>
      </I18nProvider>,
    );

    const nameInput = screen.getByLabelText("显示名称");
    await user.clear(nameInput);
    await user.type(nameInput, "Standalone Nova");
    const saveBtn = screen.getByRole("button", { name: "保存修改" });
    expect(saveBtn).toBeEnabled();
    await user.click(saveBtn);
    expect(await screen.findByText("个人资料已更新")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "保存修改" })).toBeNull();
    expect(screen.queryByRole("button", { name: "取消" })).toBeNull();

    // Cancel must restore the server-confirmed profile even without onUserUpdated.
    await user.clear(nameInput);
    await user.type(nameInput, "Unsaved Temp");
    expect(screen.getByRole("button", { name: "保存修改" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "取消" }));
    expect(nameInput).toHaveValue("Standalone Nova");
    expect(screen.queryByRole("button", { name: "保存修改" })).toBeNull();
  });

  it("Important #5: suppresses Ctrl/Cmd+K while focused in Settings form inputs without breaking CommandPalette toggle elsewhere", async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      return okJson({ items: [], unreadCount: 0 });
    });

    window.history.replaceState(null, "", "#/settings/profile");
    render(
      <I18nProvider>
        <ThemeProvider>
          <ToastProvider>
            <WorkspaceShell
              user={BASE_USER}
              workspaces={[WORKSPACE_1]}
              activeWorkspace={WORKSPACE_1}
              onSelectWorkspace={vi.fn()}
              onWorkspaceUpdated={vi.fn()}
              onWorkspaceCreatedOrJoined={vi.fn()}
              onLeftWorkspace={vi.fn()}
              onLogout={vi.fn()}
            />
          </ToastProvider>
        </ThemeProvider>
      </I18nProvider>,
    );

    // Focus Display Name input and press Ctrl+K / Meta+K -> CommandPalette must NOT open
    const nameInput = screen.getByLabelText("显示名称");
    nameInput.focus();
    await user.keyboard("{Control>}k{/Control}");
    expect(
      screen.queryByRole("dialog", { name: "命令面板" }),
    ).not.toBeInTheDocument();
    expect(nameInput).toHaveFocus();

    await user.keyboard("{Meta>}k{/Meta}");
    expect(
      screen.queryByRole("dialog", { name: "命令面板" }),
    ).not.toBeInTheDocument();
    expect(nameInput).toHaveFocus();

    // Focus Current Password input and press Ctrl+K -> CommandPalette must NOT open
    await user.click(screen.getByRole("button", { name: "修改密码" }));
    const passwordInput = screen.getByLabelText("当前密码");
    passwordInput.focus();
    await user.keyboard("{Control>}k{/Control}");
    expect(
      screen.queryByRole("dialog", { name: "命令面板" }),
    ).not.toBeInTheDocument();
    expect(passwordInput).toHaveFocus();

    // Focusing Settings heading (non-typing target) still allows opening & closing CommandPalette via Ctrl+K
    const heading = screen.getByRole("heading", { name: "设置" });
    heading.focus();
    await user.keyboard("{Control>}k{/Control}");
    expect(
      await screen.findByRole("dialog", { name: "命令面板" }),
    ).toBeInTheDocument();
    await user.keyboard("{Control>}k{/Control}");
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "命令面板" }),
      ).not.toBeInTheDocument(),
    );
  });

  it("preserves focus from the command palette through settings and the team page back to tasks", async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      return okJson({ items: [], unreadCount: 0 });
    });

    render(
      <I18nProvider>
        <ThemeProvider>
          <ToastProvider>
            <WorkspaceShell
              user={BASE_USER}
              workspaces={[WORKSPACE_1, WORKSPACE_2]}
              activeWorkspace={WORKSPACE_1}
              onSelectWorkspace={vi.fn()}
              onWorkspaceUpdated={vi.fn()}
              onWorkspaceCreatedOrJoined={vi.fn()}
              onLeftWorkspace={vi.fn()}
              onLogout={vi.fn()}
            />
          </ToastProvider>
        </ThemeProvider>
      </I18nProvider>,
    );

    expect(
      await screen.findByRole("heading", { name: "今天" }),
    ).toBeInTheDocument();

    // Path 1: Open Settings via CommandPalette -> Back to Tasks restores focus to a live task-view control (not body)
    document.body.focus();
    await user.keyboard("{Control>}k{/Control}");
    const palette = await screen.findByRole("dialog", { name: "命令面板" });
    await user.click(
      within(palette).getByRole("option", { name: "打开设置" }),
    );
    expect(window.location.hash).toBe("#/settings");
    expect(screen.getByRole("heading", { name: "设置" })).toHaveFocus();

    // Settings -> Workspaces -> Team page focuses its heading.
    await user.click(screen.getByRole("button", { name: "工作区与团队" }));
    const activeWsCard = screen.getByTestId(
      `settings-workspace-${WORKSPACE_1.id}`,
    );
    await user.click(
      within(activeWsCard).getByRole("button", { name: "团队设置" }),
    );
    const teamPage = await screen.findByRole("main", { name: "团队与工作区" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(window.location.hash).toBe("#/team");
    expect(within(teamPage).getByRole("heading", { name: "团队与工作区" })).toHaveFocus();
    const create = within(teamPage).getByRole("button", { name: "创建团队" });
    await user.click(create);
    expect(screen.getByRole("dialog", { name: "创建团队" })).toBeVisible();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(create).toHaveFocus());

    // Click "返回任务" -> restores focus to a live task-view control (NOT document.body)
    await user.click(screen.getByRole("button", { name: "返回任务" }));
    await waitFor(() => expect(window.location.hash).toBe(""));
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).toBeInstanceOf(HTMLElement);
    expect((document.activeElement as HTMLElement).isConnected).toBe(true);
  });

  it("Important #7: creating or joining a workspace from Settings -> Workspaces clears #/settings/workspaces, switches active workspace, and opens user.defaultView", async () => {
    const user = userEvent.setup();
    const taskRequestUrls: string[] = [];
    const createdWs: WorkspaceSummaryDto = {
      id: "w-created",
      name: "Design Ops",
      inviteCode: "LAB1234567",
      role: "admin",
      memberCount: 1,
      createdAt: "2026-02-01T00:00:00Z",
    };
    const joinedWs: WorkspaceSummaryDto = {
      id: "w-joined",
      name: "Platform Team",
      inviteCode: null,
      role: "member",
      memberCount: 8,
      createdAt: "2026-02-02T00:00:00Z",
    };

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url === "/api/auth/me") {
        return okJson({
          user: { ...BASE_USER, defaultView: "upcoming" },
          workspaces: [WORKSPACE_1],
        } satisfies AuthResponse);
      }
      if (url === "/api/workspaces" && method === "POST") {
        return okJson(createdWs, 201);
      }
      if (url === "/api/workspaces/join" && method === "POST") {
        return okJson(joinedWs, 200);
      }
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      if (url.includes("/tasks") && method === "GET") {
        taskRequestUrls.push(url);
        return okJson({ items: [] });
      }
      return okJson({ items: [], unreadCount: 0 });
    });

    render(<App />);
    expect(
      await screen.findByRole("heading", { name: "即将到来" }),
    ).toBeInTheDocument();
    expect(
      document.querySelector('[data-sidebar-trigger="workspace-switcher"]'),
    ).toHaveTextContent("核心研发组");

    // 1. Create Team ("Design Ops") from Settings -> Workspaces
    await openSettingsFromSidebar(user);
    await user.click(screen.getByRole("button", { name: "工作区与团队" }));
    expect(window.location.hash).toBe("#/settings/workspaces");

    await user.click(screen.getByRole("button", { name: /创建新团队/ }));
    const createDialog = await screen.findByRole("dialog", {
      name: "创建团队",
    });
    await user.type(
      within(createDialog).getByLabelText("新团队工作区名称"),
      "Design Ops",
    );
    await user.click(
      within(createDialog).getByRole("button", { name: "创建团队" }),
    );

    await waitFor(() => expect(window.location.hash).toBe(""));
    expect(
      await screen.findByRole("heading", { name: "即将到来" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("main", { name: "设置" }),
    ).not.toBeInTheDocument();
    expect(
      document.querySelector('[data-sidebar-trigger="workspace-switcher"]'),
    ).toHaveTextContent("Design Ops");
    await waitFor(() =>
      expect(
        taskRequestUrls.some(
          (url) =>
            url.includes("/api/workspaces/w-created/tasks") &&
            url.includes("view=upcoming"),
        ),
      ).toBe(true),
    );

    // 2. Join Team ("Platform Team") from Settings -> Workspaces
    await openSettingsFromSidebar(user);
    await user.click(screen.getByRole("button", { name: "工作区与团队" }));
    expect(window.location.hash).toBe("#/settings/workspaces");

    await user.click(screen.getByRole("button", { name: /通过邀请码加入/ }));
    const joinDialog = await screen.findByRole("dialog", {
      name: "加入团队",
    });
    await user.type(
      within(joinDialog).getByLabelText("团队邀请码"),
      "JOIN999999",
    );
    await user.click(
      within(joinDialog).getByRole("button", { name: "加入团队" }),
    );

    await waitFor(() => expect(window.location.hash).toBe(""));
    expect(
      await screen.findByRole("heading", { name: "即将到来" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("main", { name: "设置" }),
    ).not.toBeInTheDocument();
    expect(
      document.querySelector('[data-sidebar-trigger="workspace-switcher"]'),
    ).toHaveTextContent("Platform Team");
    await waitFor(() =>
      expect(
        taskRequestUrls.some(
          (url) =>
            url.includes("/api/workspaces/w-joined/tasks") &&
            url.includes("view=upcoming"),
        ),
      ).toBe(true),
    );
  });

  it("Important #8: keeps avatar color radiogroup keyboard-reachable when user has a custom #RRGGBB color", async () => {
    const user = userEvent.setup();
    render(
      <I18nProvider>
        <ToastProvider>
          <ProfileSection
            user={{
              ...BASE_USER,
              avatarColor: "#AB12EF",
            }}
          />
        </ToastProvider>
      </I18nProvider>,
    );

    const radioGroup = screen.getByRole("radiogroup", { name: "头像颜色" });
    const swatches = within(radioGroup).getAllByRole("radio");
    expect(swatches).toHaveLength(8);

    // All 8 preset swatches must have aria-checked="false" for custom color
    for (const swatch of swatches) {
      expect(swatch).toHaveAttribute("aria-checked", "false");
    }

    // Exactly 1 swatch (swatch 0) must be tab-focusable (tabIndex === 0)
    const tabbableSwatches = swatches.filter(
      (swatch) => swatch.getAttribute("tabindex") === "0",
    );
    expect(tabbableSwatches).toHaveLength(1);
    expect(tabbableSwatches[0]).toBe(swatches[0]);

    // ArrowRight selects swatch 1 and moves focus cleanly
    swatches[0].focus();
    await user.keyboard("{ArrowRight}");
    expect(swatches[1]).toHaveFocus();
    expect(swatches[1]).toHaveAttribute("aria-checked", "true");
    expect(swatches[1]).toHaveAttribute("tabindex", "0");
    expect(screen.getByRole("button", { name: "保存修改" })).toBeEnabled();
  });

  it("Nit #1: reacts to navigator.permissions onchange, re-checks live Notification permission before sending test notification, and uses Not decided / 尚未决定 copy", async () => {
    const user = userEvent.setup();
    const notificationSpy = vi.fn();
    class MockNotification {
      static permission: NotificationPermission = "granted";
      static requestPermission = vi.fn(async () => "granted" as const);
      constructor(title: string, options?: NotificationOptions) {
        notificationSpy(title, options);
      }
    }
    vi.stubGlobal("isSecureContext", true);
    vi.stubGlobal("Notification", MockNotification);

    // 1. Copy check in zh-CN ("尚未决定") and en ("Not decided")
    const zhCopy = render(
      <I18nProvider>
        <ToastProvider>
          <NotificationsSection
            desktopEnabled={false}
            desktopSupported={true}
            desktopPermission="default"
            unreadNotifications={0}
          />
        </ToastProvider>
      </I18nProvider>,
    );
    expect(screen.getByText("尚未决定")).toBeInTheDocument();
    zhCopy.unmount();

    window.localStorage.setItem(LOCALE_STORAGE_KEY, "en");
    const enCopy = render(
      <I18nProvider>
        <ToastProvider>
          <NotificationsSection
            desktopEnabled={false}
            desktopSupported={true}
            desktopPermission="default"
            unreadNotifications={0}
          />
        </ToastProvider>
      </I18nProvider>,
    );
    expect(screen.getByText("Not decided")).toBeInTheDocument();
    enCopy.unmount();
    window.localStorage.removeItem(LOCALE_STORAGE_KEY);

    // 2. Stale permission re-read before creating test Notification
    const onDesktopPermissionChange = vi.fn();
    MockNotification.permission = "denied";
    const staleTest = render(
      <I18nProvider>
        <ToastProvider>
          <NotificationsSection
            desktopEnabled={true}
            desktopSupported={true}
            desktopPermission="granted"
            unreadNotifications={0}
            onDesktopPermissionChange={onDesktopPermissionChange}
          />
        </ToastProvider>
      </I18nProvider>,
    );
    await user.click(screen.getByRole("button", { name: "发送测试通知" }));
    expect(notificationSpy).not.toHaveBeenCalled();
    expect(onDesktopPermissionChange).toHaveBeenCalledWith("denied");
    expect(await screen.findByText("无法发送测试通知")).toBeInTheDocument();
    staleTest.unmount();

    // 3. WorkspaceShell subscribes to navigator.permissions.query({ name: "notifications" }) onchange
    MockNotification.permission = "granted";
    const mockPermissionStatus: {
      state: PermissionState;
      onchange: ((ev: Event) => void) | null;
      addEventListener: ReturnType<typeof vi.fn>;
      removeEventListener: ReturnType<typeof vi.fn>;
    } = {
      state: "granted",
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    const originalPermissions = Object.getOwnPropertyDescriptor(
      navigator,
      "permissions",
    );
    Object.defineProperty(navigator, "permissions", {
      configurable: true,
      value: {
        query: vi.fn().mockResolvedValue(mockPermissionStatus),
      },
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      return okJson({ items: [], unreadCount: 0 });
    });

    try {
      window.history.replaceState(null, "", "#/settings/notifications");
      render(
        <I18nProvider>
          <ThemeProvider>
            <ToastProvider>
              <WorkspaceShell
                user={BASE_USER}
                workspaces={[WORKSPACE_1]}
                activeWorkspace={WORKSPACE_1}
                onSelectWorkspace={vi.fn()}
                onWorkspaceUpdated={vi.fn()}
                onWorkspaceCreatedOrJoined={vi.fn()}
                onLeftWorkspace={vi.fn()}
                onLogout={vi.fn()}
              />
            </ToastProvider>
          </ThemeProvider>
        </I18nProvider>,
      );

      expect(
        await screen.findByTestId("notification-permission-card"),
      ).toHaveAttribute("data-permission", "granted");
      await waitFor(() =>
        expect(mockPermissionStatus.onchange).toEqual(expect.any(Function)),
      );

      // Simulate browser permission revoked outside the tab
      MockNotification.permission = "denied";
      act(() => {
        mockPermissionStatus.onchange?.(new Event("change"));
      });

      await waitFor(() =>
        expect(
          screen.getByTestId("notification-permission-card"),
        ).toHaveAttribute("data-permission", "denied"),
      );
      expect(screen.getByText("已阻止")).toBeInTheDocument();
    } finally {
      if (originalPermissions) {
        Object.defineProperty(navigator, "permissions", originalPermissions);
      } else {
        delete (navigator as unknown as { permissions?: unknown }).permissions;
      }
    }
  });

  // ---------------------------------------------------------------------------
  // Stage 4B Round 2 Review Fix Regression Tests (Findings #1 - #7)
  // ---------------------------------------------------------------------------

  it("Round 2 Blocking #1: login and register wait for prior session in-flight account cookie writes after session expiration", async () => {
    const user = userEvent.setup();
    const accountA: UserDto = {
      ...BASE_USER,
      id: "u-acct-a",
      email: "a@nexttodo.dev",
      displayName: "Account A",
    };
    const accountB: UserDto = {
      ...BASE_USER,
      id: "u-acct-b",
      email: "b@nexttodo.dev",
      displayName: "Account B",
    };
    const accountC: UserDto = {
      ...BASE_USER,
      id: "u-acct-c",
      email: "c@nexttodo.dev",
      displayName: "Account C",
    };

    // Subcase A: Login path waits for Account A's in-flight profile PATCH
    const eventsA: string[] = [];
    const profileWriteA = createDeferred<Response>();
    let expireNextTasks = false;
    let loginCalls = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url === "/api/auth/me") {
        return okJson({
          user: accountA,
          workspaces: [WORKSPACE_1],
        } satisfies AuthResponse);
      }
      if (url === "/api/auth/me/profile" && method === "PATCH") {
        eventsA.push("profile-start");
        return profileWriteA.promise;
      }
      if (url === "/api/auth/login" && method === "POST") {
        loginCalls += 1;
        eventsA.push("login-called");
        return okJson({
          user: accountB,
          workspaces: [WORKSPACE_1],
        } satisfies AuthResponse);
      }
      if (url.includes("/tasks")) {
        if (expireNextTasks) {
          expireNextTasks = false;
          return okJson(
            { error: { code: "UNAUTHORIZED", message: "Expired" } },
            401,
          );
        }
        return okJson({ items: [] });
      }
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      return okJson({ items: [], unreadCount: 0 });
    });

    const first = render(<App />);
    expect(await screen.findByRole("heading", { name: "今天" })).toBeInTheDocument();
    await openSettingsFromSidebar(user);

    const nameInput = screen.getByLabelText("显示名称");
    await user.clear(nameInput);
    await user.type(nameInput, "Account A Pending");
    await user.click(screen.getByRole("button", { name: "保存修改" }));
    expect(eventsA).toEqual(["profile-start"]);

    // Expire Account A's session while profile write is still in flight
    expireNextTasks = true;
    await user.click(screen.getByRole("button", { name: /收件箱/ }));
    expect(
      await screen.findByText("登录会话已过期，请重新登录。"),
    ).toBeInTheDocument();

    // Submit Account B login -> button disables (submitting) and POST /api/auth/login MUST NOT fire yet
    await user.type(screen.getByLabelText("邮箱或用户名"), "b@nexttodo.dev");
    await user.type(screen.getByLabelText("密码"), "Password123!");
    const loginSubmitBtn = screen.getByRole("button", { name: "登录" });
    await user.click(loginSubmitBtn);
    expect(loginSubmitBtn).toBeDisabled();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(loginCalls).toBe(0);

    // Resolve Account A's profile write -> NOW login fires strictly afterward
    eventsA.push("profile-resolved");
    profileWriteA.resolve(
      okJson({ ...accountA, displayName: "Account A Pending" }),
    );
    expect(
      await screen.findByRole("button", {
        name: "打开账户菜单（Account B）",
      }),
    ).toBeInTheDocument();
    expect(loginCalls).toBe(1);
    expect(eventsA).toEqual([
      "profile-start",
      "profile-resolved",
      "login-called",
    ]);
    first.unmount();

    // Subcase B: Register path waits for Account A's in-flight password POST
    vi.restoreAllMocks();
    window.localStorage.clear();
    clearHash();

    const eventsB: string[] = [];
    const passwordWriteA = createDeferred<Response>();
    expireNextTasks = false;
    let registerCalls = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url === "/api/auth/me") {
        return okJson({
          user: accountA,
          workspaces: [WORKSPACE_1],
        } satisfies AuthResponse);
      }
      if (url === "/api/auth/me/password" && method === "POST") {
        eventsB.push("password-start");
        return passwordWriteA.promise;
      }
      if (url === "/api/auth/config") return okJson({ registrationMode: "open" });
      if (url === "/api/auth/register" && method === "POST") {
        registerCalls += 1;
        eventsB.push("register-called");
        return okJson(
          {
            user: accountC,
            workspaces: [WORKSPACE_1],
          } satisfies AuthResponse,
          201,
        );
      }
      if (url.includes("/tasks")) {
        if (expireNextTasks) {
          expireNextTasks = false;
          return okJson(
            { error: { code: "UNAUTHORIZED", message: "Expired" } },
            401,
          );
        }
        return okJson({ items: [] });
      }
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      return okJson({ items: [], unreadCount: 0 });
    });

    render(<App />);
    expect(await screen.findByRole("heading", { name: "今天" })).toBeInTheDocument();
    await openSettingsFromSidebar(user);

    await user.click(screen.getByRole("button", { name: "修改密码" }));
    await user.type(screen.getByLabelText("当前密码"), "OldPass123!");
    await user.type(screen.getByLabelText("新密码"), "NewPass123!");
    await user.type(screen.getByLabelText("确认新密码"), "NewPass123!");
    await user.click(screen.getByRole("button", { name: "更新密码" }));
    expect(eventsB).toEqual(["password-start"]);

    expireNextTasks = true;
    await user.click(screen.getByRole("button", { name: /收件箱/ }));
    expect(
      await screen.findByText("登录会话已过期，请重新登录。"),
    ).toBeInTheDocument();

    // Switch to registration and submit Account C registration
    await user.click(await screen.findByRole("button", { name: "注册账号" }));
    await user.type(screen.getByLabelText("显示名称"), "Account C");
    await user.type(screen.getByLabelText("用户名"), "account-c");
    await user.type(screen.getByLabelText("邮箱"), "c@nexttodo.dev");
    await user.type(screen.getByLabelText("密码"), "Password123!");
    const registerSubmitBtn = screen.getByRole("button", {
      name: "创建工作区并继续",
    });
    await user.click(registerSubmitBtn);
    expect(registerSubmitBtn).toBeDisabled();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(registerCalls).toBe(0);

    // Resolve Account A's password write -> NOW register fires strictly afterward
    eventsB.push("password-resolved");
    passwordWriteA.resolve(new Response(null, { status: 204 }));
    expect(
      await screen.findByRole("button", {
        name: "打开账户菜单（Account C）",
      }),
    ).toBeInTheDocument();
    expect(registerCalls).toBe(1);
    expect(eventsB).toEqual([
      "password-start",
      "password-resolved",
      "register-called",
    ]);
  });

  it("Round 2 Important #2: ignores stale 401 from prior session workspace requests after another account logs in", async () => {
    const user = userEvent.setup();
    const accountA: UserDto = {
      ...BASE_USER,
      id: "u-acct-a",
      email: "a@nexttodo.dev",
      displayName: "Account A",
    };
    const accountB: UserDto = {
      ...BASE_USER,
      id: "u-acct-b",
      email: "b@nexttodo.dev",
      displayName: "Account B",
    };
    const staleJoinA = createDeferred<Response>();
    const staleTasksA = createDeferred<Response>();
    let interceptNextTasksAsStale = false;
    let expireAccountBTasks = false;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url === "/api/auth/me") {
        return okJson({
          user: accountA,
          workspaces: [WORKSPACE_1],
        } satisfies AuthResponse);
      }
      if (url === "/api/auth/logout" && method === "POST") {
        return new Response(null, { status: 204 });
      }
      if (url === "/api/auth/login" && method === "POST") {
        return okJson({
          user: accountB,
          workspaces: [WORKSPACE_1],
        } satisfies AuthResponse);
      }
      if (url === "/api/workspaces/join" && method === "POST") {
        return staleJoinA.promise;
      }
      if (url.includes("/tasks")) {
        if (interceptNextTasksAsStale) {
          interceptNextTasksAsStale = false;
          return staleTasksA.promise;
        }
        if (expireAccountBTasks) {
          expireAccountBTasks = false;
          return okJson(
            { error: { code: "UNAUTHORIZED", message: "Expired" } },
            401,
          );
        }
        return okJson({ items: [] });
      }
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      return okJson({ items: [], unreadCount: 0 });
    });

    render(<App />);
    expect(await screen.findByRole("heading", { name: "今天" })).toBeInTheDocument();

    // Account A starts a workspace join via TeamSettingsModal (no AbortSignal) AND an un-aborted tasks.list call
    await user.click(screen.getByRole("button", { name: "团队设置" }));
    await user.click(screen.getByRole("button", { name: "加入团队" }));
    const teamDialog = await screen.findByRole("dialog", { name: "加入团队" });
    await user.type(
      within(teamDialog).getByLabelText("团队邀请码"),
      "STALE1234",
    );
    await user.click(within(teamDialog).getByRole("button", { name: "加入团队" }));

    interceptNextTasksAsStale = true;
    const staleTasksPromise = api.tasks.list(WORKSPACE_1.id).catch(() => null);

    // Dismiss modal, log out Account A, and sign in Account B
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "加入团队" }),
      ).not.toBeInTheDocument(),
    );
    await openAccountMenu(user);
    await user.click(screen.getByRole("menuitem", { name: "退出登录" }));
    expect(
      await screen.findByRole("heading", { name: "欢迎回来" }),
    ).toBeInTheDocument();

    await user.type(screen.getByLabelText("邮箱或用户名"), "b@nexttodo.dev");
    await user.type(screen.getByLabelText("密码"), "Password123!");
    await user.click(screen.getByRole("button", { name: "登录" }));
    expect(
      await screen.findByRole("button", {
        name: "打开账户菜单（Account B）",
      }),
    ).toBeInTheDocument();

    // Account A's delayed workspace join & tasks requests BOTH resolve with 401
    staleJoinA.resolve(
      okJson({ error: { code: "UNAUTHORIZED", message: "Stale A" } }, 401),
    );
    staleTasksA.resolve(
      okJson({ error: { code: "UNAUTHORIZED", message: "Stale A" } }, 401),
    );
    await staleTasksPromise;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    // Account B MUST remain signed in (no spurious logout or expired banner)
    expect(
      screen.getByRole("button", { name: "打开账户菜单（Account B）" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("登录会话已过期，请重新登录。"),
    ).not.toBeInTheDocument();

    // Legitimate 401 from Account B's own current session still triggers session expiration
    expireAccountBTasks = true;
    await user.click(screen.getByRole("button", { name: /收件箱/ }));
    expect(
      await screen.findByText("登录会话已过期，请重新登录。"),
    ).toBeInTheDocument();
  });

  it("Round 2 Important #3: keeps server-confirmed profile rename and clears password inputs when writes succeed before a failed (502) logout", async () => {
    const user = userEvent.setup();
    const profileWrite = createDeferred<Response>();
    const passwordWrite = createDeferred<Response>();
    const logoutReq = createDeferred<Response>();
    let profileCalls = 0;
    let logoutCalls = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url === "/api/auth/me") {
        return okJson({
          user: BASE_USER,
          workspaces: [WORKSPACE_1],
        } satisfies AuthResponse);
      }
      if (url === "/api/auth/me/profile" && method === "PATCH") {
        profileCalls += 1;
        return profileWrite.promise;
      }
      if (url === "/api/auth/me/password" && method === "POST") {
        return passwordWrite.promise;
      }
      if (url === "/api/auth/logout" && method === "POST") {
        logoutCalls += 1;
        return logoutReq.promise;
      }
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      if (url.includes("/tasks")) return okJson({ items: [] });
      return okJson({ items: [], unreadCount: 0 });
    });

    render(<App />);
    expect(await screen.findByRole("heading", { name: "今天" })).toBeInTheDocument();
    await openSettingsFromSidebar(user);

    // Start both profile rename and password change
    const nameInput = screen.getByLabelText("显示名称");
    await user.clear(nameInput);
    await user.type(nameInput, "Confirmed Name");
    await user.click(screen.getByRole("button", { name: "保存修改" }));

    await user.click(screen.getByRole("button", { name: "修改密码" }));
    const currentPwd = screen.getByLabelText("当前密码");
    const newPwd = screen.getByLabelText("新密码");
    const confirmPwd = screen.getByLabelText("确认新密码");
    await user.type(currentPwd, "OldPass123!");
    await user.type(newPwd, "NewPass123!");
    await user.type(confirmPwd, "NewPass123!");
    await user.click(screen.getByRole("button", { name: "更新密码" }));

    // Click Logout while both writes are in flight
    await user.click(
      within(screen.getByRole("main", { name: "设置" })).getByRole("button", {
        name: "退出登录",
      }),
    );
    expect(logoutCalls).toBe(0);

    // Both writes succeed BEFORE /api/auth/logout runs
    profileWrite.resolve(okJson({ ...BASE_USER, displayName: "Confirmed Name" }));
    passwordWrite.resolve(new Response(null, { status: 204 }));
    await waitFor(() => expect(logoutCalls).toBe(1));

    // Starting a NEW profile write while logout is in flight must still be rejected
    await user.clear(nameInput);
    await user.type(nameInput, "Blocked During Logout");
    await user.click(screen.getByRole("button", { name: "保存修改" }));
    expect(profileCalls).toBe(1);

    // Resolve logout with 502 Bad Gateway
    logoutReq.resolve(
      okJson({ error: { code: "BAD_GATEWAY", message: "Upstream 502" } }, 502),
    );
    expect(await screen.findByText("退出登录失败")).toBeInTheDocument();

    // User stays signed in, Sidebar shows confirmed displayName, and password inputs were cleared
    expect(
      screen.getByRole("button", {
        name: "打开账户菜单（Confirmed Name）",
      }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("当前密码")).toBeNull();
    await user.click(screen.getByRole("button", { name: "修改密码" }));
    expect(screen.getByLabelText("当前密码")).toHaveValue("");
    expect(screen.getByLabelText("新密码")).toHaveValue("");
    expect(screen.getByLabelText("确认新密码")).toHaveValue("");
  });

  it("Round 2 Important #4: does not mutate UI state or localStorage for preferences, theme, or locale during an in-flight logout that fails with 502", async () => {
    const user = userEvent.setup();
    const logoutReq = createDeferred<Response>();
    let prefPatchCalls = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url === "/api/auth/me") {
        return okJson({
          user: BASE_USER,
          workspaces: [WORKSPACE_1],
        } satisfies AuthResponse);
      }
      if (url === "/api/auth/me/preferences" && method === "PATCH") {
        prefPatchCalls += 1;
        return okJson(BASE_USER);
      }
      if (url === "/api/auth/logout" && method === "POST") {
        return logoutReq.promise;
      }
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      if (url.includes("/tasks")) return okJson({ items: [] });
      return okJson({ items: [], unreadCount: 0 });
    });

    const first = render(<App />);
    expect(await screen.findByRole("heading", { name: "今天" })).toBeInTheDocument();
    await openSettingsFromSidebar(user);

    // Trigger logout (stays pending)
    await user.click(
      within(screen.getByRole("main", { name: "设置" })).getByRole("button", {
        name: "退出登录",
      }),
    );

    // Attempt preference, theme, palette, and locale edits while logout is in flight
    await runPaletteAction(user, "切换显示模式（浅色 / 深色 / 跟随系统）");
    await runPaletteAction(user, "切换语言 (English)");

    await user.click(screen.getByRole("button", { name: "工作区偏好" }));
    await user.click(screen.getByRole("radio", { name: "右侧滑入" }));
    await user.click(screen.getByRole("radio", { name: "标准" }));
    await user.click(screen.getByRole("radio", { name: "紧凑" }));
    await user.click(screen.getByRole("radio", { name: "即将到来" }));

    await user.click(screen.getByRole("button", { name: "外观与语言" }));
    await user.click(screen.getByRole("radio", { name: "深色" }));
    await user.click(screen.getByRole("radio", { name: "松石" }));

    // Resolve logout with 502
    logoutReq.resolve(
      okJson({ error: { code: "BAD_GATEWAY", message: "Upstream 502" } }, 502),
    );
    expect(await screen.findByText("退出登录失败")).toBeInTheDocument();

    // Zero PATCH requests sent; UI and localStorage stay 100% consistent with confirmed server state
    expect(prefPatchCalls).toBe(0);
    expect(document.documentElement).not.toHaveClass("dark");
    expect(document.documentElement).toHaveAttribute(
      "data-theme-palette",
      "indigo",
    );
    expect(screen.getByRole("radio", { name: "跟随系统" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "靛蓝" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "简体中文" })).toBeChecked();

    await user.click(screen.getByRole("button", { name: "工作区偏好" }));
    expect(screen.getByRole("radio", { name: "居中弹窗" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "加宽" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "舒适" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "今天" })).toBeChecked();

    expect(window.localStorage.getItem(TASK_DETAILS_PLACEMENT_KEY)).toBe("center");
    expect(window.localStorage.getItem(TASK_DETAILS_WIDTH_KEY)).toBe("wide");
    expect(window.localStorage.getItem(LIST_DENSITY_KEY)).toBe("comfortable");
    expect(window.localStorage.getItem(DEFAULT_VIEW_KEY)).toBe("today");
    expect(window.localStorage.getItem(THEME_MODE_STORAGE_KEY)).toBe("system");
    expect(window.localStorage.getItem(THEME_PALETTE_STORAGE_KEY)).toBe("indigo");
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe("zh-CN");
    first.unmount();

    // Also verify no-workspace screen cycleTheme/toggleLocale buttons are disabled & guarded during logout
    vi.restoreAllMocks();
    window.localStorage.clear();
    clearHash();
    const noWsLogoutReq = createDeferred<Response>();
    let noWsPrefCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url === "/api/auth/me") {
        return okJson({
          user: BASE_USER,
          workspaces: [],
        } satisfies AuthResponse);
      }
      if (url === "/api/auth/me/preferences" && method === "PATCH") {
        noWsPrefCalls += 1;
        return okJson(BASE_USER);
      }
      if (url === "/api/auth/logout" && method === "POST") {
        return noWsLogoutReq.promise;
      }
      return okJson({ items: [] });
    });

    render(<App />);
    expect(await screen.findByText("暂无工作区")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "退出登录" }));

    const noWsThemeBtn = screen.getByRole("button", {
      name: "切换显示模式（当前：跟随系统）",
    });
    expect(noWsThemeBtn).toBeDisabled();
    noWsLogoutReq.resolve(
      okJson({ error: { code: "BAD_GATEWAY", message: "Upstream 502" } }, 502),
    );
    expect(await screen.findByText("退出登录失败")).toBeInTheDocument();
    expect(noWsPrefCalls).toBe(0);
    expect(window.localStorage.getItem(THEME_MODE_STORAGE_KEY)).toBe("system");
  });

  it("Round 2 Important #5: standalone SettingsPage with initial value props restores saved localStorage selections on remount", async () => {
    const user = userEvent.setup();
    window.localStorage.clear();

    const first = render(
      <I18nProvider>
        <ThemeProvider>
          <ToastProvider>
            <SettingsPage
              activeSection="preferences"
              user={BASE_USER}
              taskDetailsPlacement="center"
              taskDetailsWidth="wide"
              listDensity="comfortable"
              defaultView="today"
              sidebarCollapsedDesktop={false}
              onChangeLocale={vi.fn()}
              onBack={vi.fn()}
              onOpenMobileSidebar={vi.fn()}
              onExpandDesktopSidebar={vi.fn()}
            />
          </ToastProvider>
        </ThemeProvider>
      </I18nProvider>,
    );

    // Initial render uses initial value props when localStorage has no saved values yet
    expect(screen.getByRole("radio", { name: "居中弹窗" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "加宽" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "舒适" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "今天" })).toBeChecked();

    // Update all 4 workspace preferences in standalone mode
    await user.click(screen.getByRole("radio", { name: "右侧滑入" }));
    await user.click(screen.getByRole("radio", { name: "标准" }));
    await user.click(screen.getByRole("radio", { name: "紧凑" }));
    await user.click(screen.getByRole("radio", { name: "即将到来" }));

    expect(screen.getByRole("radio", { name: "右侧滑入" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "标准" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "紧凑" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "即将到来" })).toBeChecked();
    first.unmount();

    // Remount standalone SettingsPage with the SAME initial value props -> MUST restore from localStorage
    render(
      <I18nProvider>
        <ThemeProvider>
          <ToastProvider>
            <SettingsPage
              activeSection="preferences"
              user={BASE_USER}
              taskDetailsPlacement="center"
              taskDetailsWidth="wide"
              listDensity="comfortable"
              defaultView="today"
              sidebarCollapsedDesktop={false}
              onChangeLocale={vi.fn()}
              onBack={vi.fn()}
              onOpenMobileSidebar={vi.fn()}
              onExpandDesktopSidebar={vi.fn()}
            />
          </ToastProvider>
        </ThemeProvider>
      </I18nProvider>,
    );

    expect(screen.getByRole("radio", { name: "右侧滑入" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "标准" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "紧凑" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "即将到来" })).toBeChecked();
  });

  it("Round 2 Important #6: out-of-order profile saves within the same session preserve both displayName and avatarColor", async () => {
    const user = userEvent.setup();
    const renameReq = createDeferred<Response>();
    const colorReq = createDeferred<Response>();
    const profilePayloads: unknown[] = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url === "/api/auth/me") {
        return okJson({
          user: BASE_USER,
          workspaces: [WORKSPACE_1],
        } satisfies AuthResponse);
      }
      if (url === "/api/auth/me/profile" && method === "PATCH") {
        const body = JSON.parse(String(init?.body ?? "{}"));
        profilePayloads.push(body);
        if (profilePayloads.length === 1) return renameReq.promise;
        return colorReq.promise;
      }
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      if (url.includes("/tasks")) return okJson({ items: [] });
      return okJson({ items: [], unreadCount: 0 });
    });

    render(<App />);
    expect(await screen.findByRole("heading", { name: "今天" })).toBeInTheDocument();
    await openSettingsFromSidebar(user);

    // 1. Start profile rename request (#1)
    const nameInput = screen.getByLabelText("显示名称");
    await user.clear(nameInput);
    await user.type(nameInput, "Renamed");
    await user.click(screen.getByRole("button", { name: "保存修改" }));
    expect(profilePayloads).toEqual([{ displayName: "Renamed" }]);

    // 2. Navigate away and back (remounts ProfileSection, clearing local saving state)
    await user.click(screen.getByRole("button", { name: "外观与语言" }));
    await user.click(screen.getByRole("button", { name: "个人资料" }));

    // 3. Start avatar color update request (#2) while #1 is still in flight
    await user.click(screen.getByRole("radio", { name: "头像颜色 #10B981" }));
    await user.click(screen.getByRole("button", { name: "保存修改" }));
    expect(profilePayloads).toEqual([
      { displayName: "Renamed" },
      { avatarColor: "#10B981" },
    ]);

    // 4. Resolve color request (#2) FIRST
    colorReq.resolve(
      okJson({
        ...BASE_USER,
        displayName: BASE_USER.displayName,
        avatarColor: "#10B981",
      }),
    );
    expect(await screen.findByText("个人资料已更新")).toBeInTheDocument();
    expect(screen.getByTestId("profile-live-avatar")).toHaveStyle({
      backgroundColor: "rgb(16, 185, 129)",
    });

    // 5. Resolve older rename request (#1) SECOND (with stale avatarColor #4F46E5)
    renameReq.resolve(
      okJson({
        ...BASE_USER,
        displayName: "Renamed",
        avatarColor: BASE_USER.avatarColor,
      }),
    );

    // BOTH "Renamed" AND "#10B981" MUST be preserved in user and rendered UI!
    expect(
      await screen.findByRole("button", { name: "打开账户菜单（Renamed）" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("显示名称")).toHaveValue("Renamed");
    expect(
      screen.getByRole("radio", { name: "头像颜色 #10B981" }),
    ).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("profile-live-avatar")).toHaveStyle({
      backgroundColor: "rgb(16, 185, 129)",
    });
  });

  it("Final sign-off: keeps an earlier successful rename when a later rename fails, and isolates out-of-order profile fields in standalone WorkspaceShell", async () => {
    const user = userEvent.setup();

    // Part A: App mode — Rename A in flight, Rename B fails (500), Rename A succeeds -> A MUST be applied
    const renameAReq = createDeferred<Response>();
    const renameBReq = createDeferred<Response>();
    let profileCall = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url === "/api/auth/me") {
        return okJson({
          user: BASE_USER,
          workspaces: [WORKSPACE_1],
        } satisfies AuthResponse);
      }
      if (url === "/api/auth/me/profile" && method === "PATCH") {
        profileCall += 1;
        return profileCall === 1 ? renameAReq.promise : renameBReq.promise;
      }
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      return okJson({ items: [], unreadCount: 0 });
    });

    const appRender = render(<App />);
    expect(await screen.findByRole("heading", { name: "今天" })).toBeInTheDocument();
    await openSettingsFromSidebar(user);

    // Submit Rename A ("Name A")
    const nameInputA = screen.getByLabelText("显示名称");
    await user.clear(nameInputA);
    await user.type(nameInputA, "Name A");
    await user.click(screen.getByRole("button", { name: "保存修改" }));

    // Navigate away & back, submit Rename B ("Name B")
    await user.click(screen.getByRole("button", { name: "外观与语言" }));
    await user.click(screen.getByRole("button", { name: "个人资料" }));
    const nameInputB = screen.getByLabelText("显示名称");
    await user.clear(nameInputB);
    await user.type(nameInputB, "Name B");
    await user.click(screen.getByRole("button", { name: "保存修改" }));

    // Rename B fails first (500)
    renameBReq.resolve(
      okJson({ error: { code: "INTERNAL_ERROR", message: "临时错误，请重试" } }, 500),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("临时错误，请重试");

    // Rename A succeeds afterward -> MUST update Sidebar & Profile instead of being dropped!
    renameAReq.resolve(
      okJson({
        ...BASE_USER,
        displayName: "Name A",
      }),
    );
    expect(
      await screen.findByRole("button", { name: "打开账户菜单（Name A）" }),
    ).toBeInTheDocument();
    appRender.unmount();

    // Part B: Standalone WorkspaceShell (without onUpdateProfile) — out-of-order rename & avatar color
    vi.restoreAllMocks();
    window.history.replaceState(null, "", "/");
    const standaloneRenameReq = createDeferred<Response>();
    const standaloneColorReq = createDeferred<Response>();
    let standaloneProfileCall = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url === "/api/auth/me/profile" && method === "PATCH") {
        standaloneProfileCall += 1;
        return standaloneProfileCall === 1
          ? standaloneRenameReq.promise
          : standaloneColorReq.promise;
      }
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      return okJson({ items: [], unreadCount: 0 });
    });

    render(
      <I18nProvider>
        <ThemeProvider>
          <TooltipProvider>
            <ToastProvider>
              <WorkspaceShell
                user={BASE_USER}
                workspaces={[WORKSPACE_1]}
                activeWorkspace={WORKSPACE_1}
                onSelectWorkspace={vi.fn()}
                onWorkspaceUpdated={vi.fn()}
                onWorkspaceCreatedOrJoined={vi.fn()}
                onLeftWorkspace={vi.fn()}
                onLogout={vi.fn()}
              />
            </ToastProvider>
          </TooltipProvider>
        </ThemeProvider>
      </I18nProvider>,
    );

    expect(await screen.findByRole("heading", { name: "今天" })).toBeInTheDocument();
    await openSettingsFromSidebar(user);

    // 1. Start rename ("Standalone Renamed")
    const sNameInput = screen.getByLabelText("显示名称");
    await user.clear(sNameInput);
    await user.type(sNameInput, "Standalone Renamed");
    await user.click(screen.getByRole("button", { name: "保存修改" }));

    // 2. Remount ProfileSection and start avatar color ("#10B981")
    await user.click(screen.getByRole("button", { name: "外观与语言" }));
    await user.click(screen.getByRole("button", { name: "个人资料" }));
    await user.type(screen.getByLabelText("用户名"), "_new");
    await user.click(screen.getByRole("radio", { name: "头像颜色 #10B981" }));
    await user.click(screen.getByRole("button", { name: "保存修改" }));

    // 3. Color succeeds FIRST, rename succeeds SECOND with stale avatarColor
    standaloneColorReq.resolve(
      okJson({
        ...BASE_USER,
        username: "lin_wan_new",
        displayName: BASE_USER.displayName,
        avatarColor: "#10B981",
      }),
    );
    expect(await screen.findByText("个人资料已更新")).toBeInTheDocument();

    standaloneRenameReq.resolve(
      okJson({
        ...BASE_USER,
        displayName: "Standalone Renamed",
        avatarColor: BASE_USER.avatarColor,
      }),
    );

    expect(
      await screen.findByRole("button", {
        name: "打开账户菜单（Standalone Renamed）",
      }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("用户名")).toHaveValue("lin_wan_new");
    expect(screen.getByTestId("profile-live-avatar")).toHaveStyle({
      backgroundColor: "rgb(16, 185, 129)",
    });
  });
});
