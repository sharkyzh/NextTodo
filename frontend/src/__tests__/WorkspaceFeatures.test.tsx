import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type {
  NotificationDto,
  ProjectDto,
  TagDto,
  TaskDto,
  TaskMutationResponse,
  UserDto,
  WorkspaceMemberDto,
  WorkspaceSummaryCountsDto,
  WorkspaceSummaryDto,
} from "@contracts/api";
import { I18nProvider } from "@/lib/i18n";
import { ThemeProvider } from "@/lib/theme";
import { ToastProvider } from "@/components/ui/ToastProvider";
import { WorkspaceShell } from "@/components/workspace/WorkspaceShell";
import { TaskInspector } from "@/components/tasks/TaskInspector";
import { TeamSettingsModal } from "@/components/modals/TeamSettingsModal";

const ADMIN_USER: UserDto = {
  id: "u-admin",
  email: "alex@nexttodo.dev",
  displayName: "Alex Rivera",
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

const MEMBER_USER: UserDto = {
  id: "u-member",
  email: "maya@nexttodo.dev",
  displayName: "Maya Lin",
  avatarColor: "#059669",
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

const ADMIN_WORKSPACE: WorkspaceSummaryDto = {
  id: "w-1",
  name: "NextTodo Team",
  inviteCode: "NEXTTODO99",
  role: "admin",
  memberCount: 2,
  createdAt: "2026-01-01T00:00:00Z",
};

const MEMBER_WORKSPACE: WorkspaceSummaryDto = {
  ...ADMIN_WORKSPACE,
  inviteCode: null,
  role: "member",
};

const MEMBERS: WorkspaceMemberDto[] = [
  {
    userId: ADMIN_USER.id,
    email: ADMIN_USER.email,
    displayName: ADMIN_USER.displayName,
    avatarColor: ADMIN_USER.avatarColor,
    role: "admin",
    joinedAt: "2026-01-01T00:00:00Z",
  },
  {
    userId: MEMBER_USER.id,
    email: MEMBER_USER.email,
    displayName: MEMBER_USER.displayName,
    avatarColor: MEMBER_USER.avatarColor,
    role: "member",
    joinedAt: "2026-01-02T00:00:00Z",
  },
];

const PROJECTS: ProjectDto[] = [
  {
    id: "p-1",
    workspaceId: "w-1",
    name: "Product Launch",
    color: "#4F46E5",
    description: "Core release checklist",
    sortOrder: 0,
    isArchived: false,
    openTaskCount: 2,
    createdAt: "2026-01-01T00:00:00Z",
  },
];

const TAGS: TagDto[] = [
  {
    id: "tag-1",
    workspaceId: "w-1",
    name: "release",
    color: "#DC2626",
    createdAt: "2026-01-01T00:00:00Z",
  },
];

const SUMMARY: WorkspaceSummaryCountsDto = {
  inboxCount: 1,
  todayCount: 2,
  upcomingCount: 1,
  allOpenCount: 3,
  completedCount: 1,
  overdueCount: 1,
  unreadNotificationCount: 0,
};

const RECURRING_TASK: TaskDto = {
  id: "t-rec",
  workspaceId: "w-1",
  projectId: "p-1",
  title: "Weekly metrics sync",
  description: "## Agenda\n\n- Check KPIs\n\n<script>window.__xss=1</script>",
  status: "todo",
  priority: "high",
  position: 0,
  dueAt: "2026-01-05T10:00:00Z",
  remindAt: "2026-01-05T09:30:00Z",
  reminderSentAt: null,
  recurrenceRule: "weekly",
  recurrenceInterval: 1,
  recurrenceEndAt: null,
  recurrenceSpawnedTaskId: null,
  assigneeId: ADMIN_USER.id,
  assignee: {
    userId: ADMIN_USER.id,
    displayName: ADMIN_USER.displayName,
    avatarColor: ADMIN_USER.avatarColor,
    email: ADMIN_USER.email,
  },
  createdByUserId: ADMIN_USER.id,
  completedAt: null,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-02T00:00:00Z",
  tags: TAGS,
  subtasks: [
    {
      id: "st-1",
      taskId: "t-rec",
      title: "Pull weekly numbers",
      isCompleted: true,
      position: 0,
      createdAt: "2026-01-01T00:00:00Z",
    },
    {
      id: "st-2",
      taskId: "t-rec",
      title: "Share summary in Slack",
      isCompleted: false,
      position: 1,
      createdAt: "2026-01-01T00:00:00Z",
    },
  ],
};

function okJson(data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

describe("Personal task views", () => {
  let shared: unknown[];
  const otherWorkspace = { ...ADMIN_WORKSPACE, id: "workspace-other" };
  const ownTask = { ...RECURRING_TASK, title: "自己的待办" };
  const otherTask = {
    ...RECURRING_TASK,
    id: "task-other",
    title: "同事的待办",
    assigneeId: MEMBER_USER.id,
  };
  let queries: URLSearchParams[];
  let created: Array<{ assigneeId: string }>;

  function workspace(account = ADMIN_USER, activeWorkspace = ADMIN_WORKSPACE) {
    return (
      <ThemeProvider>
        <ToastProvider>
          <WorkspaceShell
            user={account}
            workspaces={[ADMIN_WORKSPACE, otherWorkspace]}
            activeWorkspace={activeWorkspace}
            onSelectWorkspace={vi.fn()}
            onWorkspaceUpdated={vi.fn()}
            onWorkspaceCreatedOrJoined={vi.fn()}
            onLeftWorkspace={vi.fn()}
            onLogout={vi.fn()}
          />
        </ToastProvider>
      </ThemeProvider>
    );
  }

  beforeEach(() => {
    queries = [];
    created = [];
    shared = [];
    const originalMatchMedia = window.matchMedia;
    vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
      ...originalMatchMedia(query),
      matches: query === "(min-width: 1024px)",
    }));
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const { pathname, searchParams } = new URL(String(input), window.location.origin);
      if (pathname.endsWith("/summary")) return okJson(SUMMARY);
      if (pathname.endsWith("/library/views")) {
        if (init?.method === "POST") {
          const { name, shared: team, view } = JSON.parse(String(init.body));
          const row = { id: "remote-1", ownerId: ADMIN_USER.id, name, shared: team, data: view };
          shared.push(row);
          return okJson(row);
        }
        return okJson({ items: shared });
      }
      if (pathname.endsWith("/members")) return okJson({ items: MEMBERS });
      if (pathname.endsWith("/projects")) return okJson({ items: PROJECTS });
      if (pathname.endsWith("/tags")) return okJson({ items: TAGS });
      if (pathname.endsWith("/tasks")) {
        if (init?.method === "POST") {
          const body = JSON.parse(String(init.body));
          created.push(body);
          return okJson({ ...ownTask, ...body, id: "created-mine" });
        }
        queries.push(searchParams);
        return okJson({ items: searchParams.get("assigneeId") === "me" ? [ownTask] : [ownTask, otherTask] });
      }
      return okJson({ items: [], unreadCount: 0 });
    });
  });

  afterEach(() => vi.restoreAllMocks());

  it("applies exclusions and reads a team view as a different member without edit access", async () => {
    const user = userEvent.setup();
    const first = render(workspace());
    await screen.findByText(otherTask.title);
    await user.click(screen.getByRole("button", { name: "高级筛选" }));
    const filters = within(screen.getByRole("dialog", { name: "高级筛选" }));
    await user.click(filters.getByRole("button", { name: "排除由我负责" }));
    await user.click(filters.getByRole("button", { name: "应用筛选" }));
    await screen.findByText(otherTask.title);
    expect(screen.queryByText(ownTask.title)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "保存视图" }));
    const form = within(screen.getByRole("dialog", { name: "保存视图" }));
    await user.type(form.getByRole("textbox"), "委派跟进");
    await user.selectOptions(form.getByRole("combobox"), "team");
    await user.click(form.getByRole("button", { name: "保存" }));
    expect(await screen.findByRole("heading", { name: "委派跟进" })).toBeVisible();
    expect(shared).toMatchObject([{ shared: true, data: { filters: { advanced: { exclude: ["mine"] } } } }]);
    first.unmount();
    render(workspace(MEMBER_USER));
    await user.click(await screen.findByRole("button", { name: /委派跟进/ }));
    await screen.findByText(ownTask.title);
    expect(screen.queryByText(otherTask.title)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "编辑视图" })).not.toBeInTheDocument();
  });

  it("copies a task with reset steps and without sending its schedule or assignee", async () => {
    const user = userEvent.setup();
    render(workspace());
    await user.click(await screen.findByText(ownTask.title));
    await user.click(await screen.findByRole("button", { name: "复制任务" }));
    await waitFor(() => expect(created).toHaveLength(1));
    expect(created[0]).toMatchObject({ title: ownTask.title, priority: "high", subtaskTitles: ownTask.subtasks.map(s => s.title) });
    expect(created[0]).not.toHaveProperty("assigneeId");
    expect(created[0]).not.toHaveProperty("dueAt");
  });

  it("opens my tasks without changing workspace filters, and assigns additions to me", async () => {
    const user = userEvent.setup();
    render(workspace());
    await screen.findByText(otherTask.title);
    await user.click(screen.getByRole("button", { name: "我的待办" }));
    expect(await screen.findByRole("heading", { name: "我的待办" })).toBeVisible();
    await screen.findByText(ownTask.title);
    expect(screen.queryByText(otherTask.title)).not.toBeInTheDocument();
    expect(queries.at(-1)?.get("assigneeId")).toBe("me");
    expect(queries.at(-1)?.has("includeCompleted")).toBe(false);

    await user.type(screen.getByRole("textbox", { name: "任务标题" }), "给自己的任务{Enter}");
    await waitFor(() => expect(created).toEqual([expect.objectContaining({ assigneeId: ADMIN_USER.id })]));
    const main = within(screen.getByRole("main"));
    await user.click(main.getByRole("button", { name: "日历" }));
    await waitFor(() => expect(queries.at(-1)?.has("dueFrom")).toBe(true));
    expect(queries.at(-1)?.get("assigneeId")).toBe("me");
    expect(queries.at(-1)?.has("includeCompleted")).toBe(false);

    await user.click(screen.getByRole("button", { name: /^全部任务/ }));
    expect(await screen.findByText(otherTask.title)).toBeVisible();
    expect(queries.at(-1)?.has("assigneeId")).toBe(false);
  });

  it("pins, restores, renames, and removes a project filter view in its account and workspace", async () => {
    const user = userEvent.setup();
    const first = render(workspace());
    await user.click(await screen.findByRole("button", { name: /^Product Launch/ }));
    await user.click(screen.getByRole("combobox", { name: "按负责人筛选" }));
    await user.click(screen.getByRole("option", { name: "指派给我" }));
    await user.click(screen.getByRole("button", { name: "保存视图" }));
    const form = within(screen.getByRole("dialog", { name: "保存视图" }));
    const newName = form.getByRole("textbox", { name: "视图名称" });
    expect(form.getByRole("button", { name: "保存" })).toBeDisabled();
    await user.type(newName, "我的待办");
    await user.click(form.getByRole("button", { name: "保存" }));
    expect(form.getByRole("alert")).toHaveTextContent("已有同名视图");
    await user.clear(newName);
    await user.type(newName, "我的发布任务");
    await user.click(form.getByRole("button", { name: "保存" }));
    expect(await screen.findByRole("heading", { name: "我的发布任务" })).toBeVisible();

    const current = within(screen.getByRole("main"));
    await user.click(current.getByRole("button", { name: "日历" }));
    await waitFor(() => expect(queries.at(-1)?.has("dueFrom")).toBe(true));
    expect(queries.at(-1)?.get("projectId")).toBe(PROJECTS[0].id);
    expect(queries.at(-1)?.get("assigneeId")).toBe("me");

    await user.click(current.getByRole("button", { name: "编辑视图" }));
    const edit = within(screen.getByRole("dialog", { name: "编辑视图" }));
    const name = edit.getByRole("textbox", { name: "视图名称" });
    await user.clear(name);
    await user.type(name, "发布日历");
    await user.click(edit.getByRole("button", { name: "保存" }));
    expect(await screen.findByRole("heading", { name: "发布日历" })).toBeVisible();
    first.unmount();

    const restored = render(workspace());
    await user.click(await screen.findByRole("button", { name: "发布日历" }));
    expect(within(screen.getByRole("main")).getByRole("button", { name: "日历", pressed: true })).toBeVisible();
    await waitFor(() => expect(queries.at(-1)?.get("projectId")).toBe(PROJECTS[0].id));
    restored.rerender(workspace(ADMIN_USER, otherWorkspace));
    expect(screen.queryByRole("button", { name: "发布日历" })).not.toBeInTheDocument();
    restored.rerender(workspace(MEMBER_USER));
    expect(screen.queryByRole("button", { name: "发布日历" })).not.toBeInTheDocument();
    restored.rerender(workspace());

    await user.click(await screen.findByRole("button", { name: "发布日历" }));
    await user.click(screen.getByRole("button", { name: "编辑视图" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "删除视图" }));
    expect(screen.getByRole("dialog", { name: "删除视图" })).toBeVisible();
    await user.click(within(screen.getByRole("dialog", { name: "删除视图" })).getByRole("button", { name: "删除视图" }));
    expect(screen.queryByRole("button", { name: "发布日历" })).not.toBeInTheDocument();
    expect(await screen.findByText(ownTask.title)).toBeVisible();
  });
});

describe("Workspace notifications", () => {
  beforeEach(() => {
    vi.stubGlobal("isSecureContext", true);
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
      String(input).includes("/summary")
        ? okJson(SUMMARY)
        : okJson({ items: [], unreadCount: 0 }),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function openNotifications() {
    const user = userEvent.setup();
    render(
      <ThemeProvider>
        <ToastProvider>
          <WorkspaceShell
            user={ADMIN_USER}
            workspaces={[ADMIN_WORKSPACE]}
            activeWorkspace={ADMIN_WORKSPACE}
            onSelectWorkspace={vi.fn()}
            onWorkspaceUpdated={vi.fn()}
            onWorkspaceCreatedOrJoined={vi.fn()}
            onLeftWorkspace={vi.fn()}
            onLogout={vi.fn()}
          />
        </ToastProvider>
      </ThemeProvider>,
    );
    await user.click(screen.getByRole("button", { name: "打开通知中心" }));
    const center = within(screen.getByRole("dialog", { name: "通知中心" }));
    return { user, center };
  }

  it("updates after a denial and can enable reminders after the site permission changes", async () => {
    let permission: NotificationPermission = "default";
    const requestPermission = vi.fn(async () => (permission = "denied"));
    vi.stubGlobal("Notification", {
      get permission() {
        return permission;
      },
      requestPermission,
    });

    const { user, center } = await openNotifications();
    await user.click(center.getByRole("button", { name: "开启" }));

    expect(
      await center.findByText("请在浏览器的网站设置中允许通知"),
    ).toBeVisible();
    expect(center.queryByRole("button", { name: "开启" })).toBeNull();
    expect(localStorage.getItem("nexttodo_desktop_notifications")).toBeNull();

    permission = "granted";
    fireEvent.focus(window);
    await user.click(await center.findByRole("button", { name: "开启" }));

    const enabled = await center.findByRole("button", { name: "已开启" });
    expect(localStorage.getItem("nexttodo_desktop_notifications")).toBe("true");
    expect(requestPermission).toHaveBeenCalledTimes(1);

    await user.click(enabled);
    expect(center.getByRole("button", { name: "开启" })).toBeVisible();
    expect(localStorage.getItem("nexttodo_desktop_notifications")).toBe("false");
  });

  it.each(["dismissed", "rejected"])(
    "can retry when the browser permission request is %s",
    async (outcome) => {
      let permission: NotificationPermission = "default";
      const requestPermission = vi.fn(
        async (): Promise<NotificationPermission> => {
          permission = "granted";
          return permission;
        },
      );
      if (outcome === "dismissed") {
        requestPermission.mockResolvedValueOnce("default");
      } else {
        requestPermission.mockRejectedValueOnce(
          new Error("Permission request failed"),
        );
      }
      vi.stubGlobal("Notification", {
        get permission() {
          return permission;
        },
        requestPermission,
      });

      const { user, center } = await openNotifications();
      await user.click(center.getByRole("button", { name: "开启" }));

      expect(await screen.findByText("请允许本站发送通知")).toBeVisible();
      expect(localStorage.getItem("nexttodo_desktop_notifications")).toBeNull();

      await user.click(center.getByRole("button", { name: "开启" }));
      expect(await center.findByRole("button", { name: "已开启" })).toBeVisible();
      expect(requestPermission).toHaveBeenCalledTimes(2);
    },
  );

  it("shows how to open a secure page before attempting to request permission", async () => {
    const requestPermission = vi.fn();
    vi.stubGlobal("isSecureContext", false);
    vi.stubGlobal("Notification", { permission: "default", requestPermission });

    const { center } = await openNotifications();

    expect(
      center.getByText("请通过 HTTPS 或 localhost 打开此页面"),
    ).toBeVisible();
    expect(center.queryByRole("button", { name: "开启" })).toBeNull();
    expect(requestPermission).not.toHaveBeenCalled();
  });

  it("confirms clearing read history, preserves it on failure, and keeps unread notifications on retry", async () => {
    const unread: NotificationDto = {
      id: "notice-unread",
      workspaceId: ADMIN_WORKSPACE.id,
      userId: ADMIN_USER.id,
      type: "task_assigned",
      title: "未读通知示例",
      message: "未读提醒内容",
      taskId: null,
      actorDisplayName: null,
      taskTitle: null,
      hasDueAt: null,
      isRead: false,
      createdAt: "2026-01-01T00:00:00Z",
      readAt: null,
    };
    let items = [unread, { ...unread, id: "notice-read", title: "已读通知示例", isRead: true }];
    const readRoute = `/api/workspaces/${ADMIN_WORKSPACE.id}/notifications/read`;
    const clearRead = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 500 }))
      .mockImplementation(async () => {
        items = items.filter((item) => !item.isRead);
        return new Response(null, { status: 204 });
      });
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const path = String(input);
      if (path === readRoute && init?.method === "DELETE") return clearRead();
      if (path.endsWith("/notifications")) return okJson({ items, unreadCount: 1 });
      if (path.endsWith("/summary")) return okJson({ ...SUMMARY, unreadNotificationCount: 1 });
      return okJson({ items: [] });
    });

    const { user, center } = await openNotifications();
    expect(await center.findByText("未读通知示例")).toBeVisible();
    await user.click(center.getByRole("button", { name: "已读消息" }));
    const trigger = center.getByRole("button", { name: "清除已读" });
    await user.click(trigger);
    const confirm = () => within(screen.getByRole("alertdialog", { name: "清除已读" }));
    expect(confirm().getByRole("button", { name: "取消" })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(clearRead).not.toHaveBeenCalled();
    await waitFor(() => expect(trigger).toHaveFocus());

    await user.click(trigger);
    await user.click(confirm().getByRole("button", { name: "确认清除" }));
    expect(await screen.findByText("无法清除已读通知")).toBeVisible();
    expect(center.getByText("已读通知示例")).toBeVisible();

    await user.click(trigger);
    await user.click(confirm().getByRole("button", { name: "确认清除" }));
    expect(await center.findByText("暂无已读通知")).toBeVisible();
    await user.click(center.getByRole("button", { name: "未读消息" }));
    expect(center.getByText("未读通知示例")).toBeVisible();
    expect(center.getByText("1 条未读")).toBeVisible();
    expect(clearRead).toHaveBeenCalledTimes(2);
  });
});

describe("Workspace task list, recurrence toast, and RBAC", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    const { pathname, search } = window.location;
    window.history.replaceState(null, "", `${pathname}${search}`);
  });

  it("opens the task calendar, queries visible weeks, and creates a task on a chosen day", async () => {
    vi.setSystemTime(new Date(2026, 11, 10, 12));
    const matchMedia = window.matchMedia;
    vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
      ...matchMedia(query),
      matches: query === "(min-width: 1024px)",
    }));
    const tasks: TaskDto[] = [7, 17, 8, 15, 13].map((hour) => ({
      ...RECURRING_TASK,
      id: `calendar-${hour}`,
      title: `日历任务 ${hour}`,
      status: hour === 7 ? "done" : "todo",
      completedAt: hour === 7 ? new Date(2026, 11, 10, 7).toISOString() : null,
      dueAt: new Date(2026, 11, 10, hour).toISOString(),
    }));
    const queries: URLSearchParams[] = [];
    const created: Array<{ title: string; dueAt: string }> = [];
    let resolveNextWeek: (response: Response) => void = () => {};
    const nextWeekResponse = new Promise<Response>((resolve) => { resolveNextWeek = resolve; });
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const { pathname, searchParams } = new URL(String(input), window.location.origin);
      if (pathname.endsWith("/summary")) return okJson(SUMMARY);
      if (pathname.endsWith("/tasks")) {
        if (init?.method === "POST") {
          const body = JSON.parse(String(init.body));
          created.push(body);
          const task = { ...RECURRING_TASK, ...body, id: "calendar-created" };
          tasks.push(task);
          return okJson(task);
        }
        queries.push(searchParams);
        if (searchParams.get("dueFrom") === new Date(2026, 11, 14).toISOString()) {
          return nextWeekResponse;
        }
        return okJson({ items: tasks });
      }
      return okJson({ items: [], unreadCount: 0 });
    });

    const user = userEvent.setup();
    try {
      render(
        <ThemeProvider>
          <ToastProvider>
            <WorkspaceShell
              user={ADMIN_USER}
              workspaces={[ADMIN_WORKSPACE]}
              activeWorkspace={ADMIN_WORKSPACE}
              onSelectWorkspace={vi.fn()}
              onWorkspaceUpdated={vi.fn()}
              onWorkspaceCreatedOrJoined={vi.fn()}
              onLeftWorkspace={vi.fn()}
              onLogout={vi.fn()}
            />
          </ToastProvider>
        </ThemeProvider>,
      );

      await user.click(screen.getByRole("button", { name: "日历" }));
      const calendar = within(screen.getByRole("region", { name: "日历" }));
      const addOn = (day: string) => document.querySelector<HTMLElement>(`[data-calendar-date="${day}"]`)!;
      await calendar.findByRole("button", { name: /^日历任务 8\b/ });
      expect(queries.at(-1)?.get("dueFrom")).toBe(new Date(2026, 10, 30).toISOString());
      expect(queries.at(-1)?.get("includeCompleted")).toBe("true");
      expect(calendar.queryByRole("button", { name: /^日历任务 17\b/ })).toBeNull();
      expect(calendar.queryByRole("button", { name: /^日历任务 7\b/ })).toBeNull();
      const showMore = calendar.getByRole("button", { name: "再显示 2 项" });
      expect(showMore).toHaveTextContent("+2 项");
      await user.click(showMore);
      expect(calendar.getByRole("button", { name: /^日历任务 17\b/ })).toBeVisible();
      expect(calendar.getByRole("button", { name: /^日历任务 7\b/ })).toBeVisible();

      await user.click(calendar.getByRole("button", { name: "周历" }));
      await waitFor(() => expect(queries.at(-1)?.get("dueBefore")).toBe(new Date(2026, 11, 14).toISOString()));
      expect((await calendar.findAllByRole("button", { name: /^日历任务 / }))[0]).toHaveTextContent("日历任务 7");
      expect(within(addOn("2026-12-10")).getByRole("button", { pressed: true })).toBeVisible();
      await user.click(calendar.getByRole("button", { name: "下一周" }));
      await waitFor(() => expect(queries.at(-1)?.get("dueFrom")).toBe(new Date(2026, 11, 14).toISOString()));
      await user.click(calendar.getByRole("button", { name: "今天" }));
      await calendar.findByRole("button", { name: /^日历任务 8\b/ });
      await act(async () => resolveNextWeek(okJson({ items: [] })));
      expect(calendar.getByRole("button", { name: /^日历任务 8\b/ })).toBeVisible();
      expect(within(addOn("2026-12-10")).getByRole("button", { pressed: true })).toBeVisible();

      await user.click(within(addOn("2026-12-11")).getByRole("button", { name: /新建任务/ }));
      const form = within(screen.getByRole("dialog", { name: "新建任务" }));
      const input = form.getByRole("textbox");
      expect(input).toHaveFocus();
      await user.type(input, "从日历新建{Enter}");
      expect(created).toEqual([expect.objectContaining({
        title: "从日历新建",
        dueAt: new Date(2026, 11, 11, 23, 59).toISOString(),
      })]);
      expect(await within(addOn("2026-12-11")).findByRole("button", { name: "从日历新建" })).toBeVisible();
    } finally {
      vi.useRealTimers();
    }
  });

  it("restores the last display mode for each workspace after remounting", async () => {
    const user = userEvent.setup();
    const otherWorkspace = { ...ADMIN_WORKSPACE, id: "w-2" };
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/tasks")) return okJson({ items: [RECURRING_TASK] });
      return okJson({ items: [], unreadCount: 0 });
    });

    const workspace = (activeWorkspace: WorkspaceSummaryDto) => (
      <ThemeProvider>
        <ToastProvider>
          <WorkspaceShell
            user={ADMIN_USER}
            workspaces={[ADMIN_WORKSPACE, otherWorkspace]}
            activeWorkspace={activeWorkspace}
            onSelectWorkspace={vi.fn()}
            onWorkspaceUpdated={vi.fn()}
            onWorkspaceCreatedOrJoined={vi.fn()}
            onLeftWorkspace={vi.fn()}
            onLogout={vi.fn()}
          />
        </ToastProvider>
      </ThemeProvider>
    );

    const original = render(workspace(ADMIN_WORKSPACE));
    expect(
      screen.getByRole("button", { name: "列表", pressed: true }),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "看板" }));
    original.unmount();

    const reloaded = render(workspace(ADMIN_WORKSPACE));
    expect(
      screen.getByRole("button", { name: "看板", pressed: true }),
    ).toBeVisible();

    reloaded.rerender(workspace(otherWorkspace));
    expect(
      screen.getByRole("button", { name: "列表", pressed: true }),
    ).toBeVisible();
    reloaded.rerender(workspace(ADMIN_WORKSPACE));
    expect(
      screen.getByRole("button", { name: "看板", pressed: true }),
    ).toBeVisible();

    await user.click(screen.getByRole("button", { name: "列表" }));
    reloaded.unmount();

    render(workspace(ADMIN_WORKSPACE));
    expect(
      screen.getByRole("button", { name: "列表", pressed: true }),
    ).toBeVisible();
    expect(
      await screen.findByTestId(`task-row-${RECURRING_TASK.id}`),
    ).toBeVisible();
  });

  it("switches board columns locally and supports archiving from the list, details, and board", async () => {
    const user = userEvent.setup();
    const first: TaskDto = {
      ...RECURRING_TASK,
      title: "列表归档用例",
      status: "done",
      completedAt: "2026-12-01T10:00:00Z",
      isArchived: false,
    };
    const second: TaskDto = { ...first, id: "t-detail", title: "详情归档用例" };
    const third: TaskDto = { ...first, id: "t-board", title: "看板归档用例" };
    const completedTasks = [first, second, third];
    const openTask: TaskDto = { ...RECURRING_TASK, id: "t-open", title: "未完成用例" };
    const taskById = new Map(completedTasks.map((task) => [task.id, task]));
    const taskQueries: URLSearchParams[] = [];
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const { pathname, searchParams } = new URL(String(input), window.location.origin);
      const pending = [...taskById.values()].filter((task) => !task.isArchived);
      if (pathname.endsWith("/summary")) return okJson({ ...SUMMARY, completedCount: pending.length });
      if (pathname.endsWith("/archive") && init?.method === "POST") {
        const taskId = pathname.split("/").at(-2)!;
        const updated = { ...taskById.get(taskId)!, isArchived: true };
        taskById.set(taskId, updated);
        return okJson(updated);
      }
      if (pathname.endsWith("/tasks")) {
        taskQueries.push(searchParams);
        const view = searchParams.get("view");
        const items = view === "archived"
          ? [...taskById.values()].filter((task) => task.isArchived)
          : view === "completed" || searchParams.get("status") === "done"
            ? pending
            : searchParams.get("includeCompleted") === "true" ? [openTask, ...pending] : [openTask];
        return okJson({ items });
      }
      return okJson({ items: [], unreadCount: 0 });
    });

    render(
      <ThemeProvider>
        <ToastProvider>
          <WorkspaceShell
            user={ADMIN_USER}
            workspaces={[ADMIN_WORKSPACE]}
            activeWorkspace={ADMIN_WORKSPACE}
            onSelectWorkspace={vi.fn()}
            onWorkspaceUpdated={vi.fn()}
            onWorkspaceCreatedOrJoined={vi.fn()}
            onLeftWorkspace={vi.fn()}
            onLogout={vi.fn()}
          />
        </ToastProvider>
      </ThemeProvider>,
    );

    expect(await screen.findByTestId(`task-row-${openTask.id}`)).toBeVisible();
    expect(screen.queryByTestId(`task-row-${first.id}`)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "看板" }));
    expect(await screen.findByRole("button", { name: openTask.title })).toBeVisible();
    const completedColumn = () =>
      within(screen.getByRole("group", { name: "看板分列" })).getByRole("button", { name: /^已完成/ });
    const boardQueryCount = taskQueries.length;
    await user.click(completedColumn());
    expect(completedColumn()).toHaveAttribute("aria-pressed", "true");
    expect(await screen.findByRole("button", { name: third.title })).toBeVisible();
    expect(taskQueries).toHaveLength(boardQueryCount);

    await user.click(screen.getByRole("button", { name: "列表" }));
    const statusFilter = () => screen.getByRole("combobox", { name: "按状态筛选" });
    expect(statusFilter()).toHaveTextContent("未完成");
    await user.click(statusFilter());
    await user.click(screen.getByRole("option", { name: "已完成" }));
    expect(await screen.findByRole("button", { name: "归档「列表归档用例」" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "「列表归档用例」的更多操作" }));
    const menu = within(await screen.findByRole("menu"));
    expect(menu.getByRole("menuitem", { name: "进行中" })).toBeVisible();
    await user.click(menu.getByRole("menuitem", { name: "移入归档" }));
    await waitFor(() => expect(screen.queryByTestId(`task-row-${first.id}`)).not.toBeInTheDocument());

    await user.click(await screen.findByRole("button", { name: /^详情归档用例/ }));
    const details = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    await user.click(details.getByRole("button", { name: "归档任务" }));
    await waitFor(() => expect(details.queryByRole("button", { name: "归档任务" })).not.toBeInTheDocument());
    expect(details.getByRole("textbox", { name: "任务标题" })).toHaveValue(second.title);
    await user.click(details.getByRole("button", { name: "关闭详情面板" }));
    await waitFor(() => expect(screen.queryByTestId(`task-row-${second.id}`)).not.toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "看板" }));
    await user.click(completedColumn());
    expect(await screen.findByRole("button", { name: "归档「看板归档用例」" })).toBeVisible();
    await user.click(await screen.findByRole("button", { name: "「看板归档用例」的更多操作" }));
    const boardMenu = within(await screen.findByRole("menu"));
    expect(boardMenu.getByRole("menuitem", { name: "移至进行中" })).toBeVisible();
    await user.click(boardMenu.getByRole("menuitem", { name: "移入归档" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "看板归档用例" })).not.toBeInTheDocument());
    expect(screen.queryByRole("dialog", { name: "任务详情面板" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "已归档" }));
    for (const task of completedTasks) {
      expect(await screen.findByTestId(`task-row-${task.id}`)).toBeVisible();
      expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining(`/tasks/${task.id}/archive`),
        expect.objectContaining({ method: "POST" }));
    }
  });

  it("archives only the completed cards in the current board query and allows failed cards to be retried", async () => {
    const user = userEvent.setup();
    const retryTask: TaskDto = {
      ...RECURRING_TASK,
      id: "t-retry",
      title: "需要重试的任务",
      status: "done",
      completedAt: "2026-12-01T10:00:00Z",
      isArchived: false,
    };
    const successTask = { ...retryTask, id: "t-success", title: "同一批归档的任务" };
    const lowPriorityTask: TaskDto = {
      ...retryTask, id: "t-low", title: "低优先级任务", priority: "low",
    };
    const otherProjectTask = { ...retryTask, id: "t-other", projectId: null };
    const archivedTask = { ...retryTask, id: "t-archived", title: "已归档任务", isArchived: true };
    const tasksById = new Map(
      [retryTask, successTask, lowPriorityTask, otherProjectTask, archivedTask, RECURRING_TASK]
        .map((task) => [task.id, task]),
    );
    const archiveRequests: string[] = [];
    let taskListRequests = 0;
    let summaryRequests = 0;
    let releaseHighFilter!: () => void;
    const highFilterResponse = new Promise<void>((resolve) => { releaseHighFilter = resolve; });
    let releaseFirstArchive!: (response: Response) => void;
    const firstArchiveResponse = new Promise<Response>((resolve) => { releaseFirstArchive = resolve; });
    let releaseRetryArchive!: () => void;
    const retryArchiveResponse = new Promise<void>((resolve) => { releaseRetryArchive = resolve; });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const { pathname, searchParams } = new URL(String(input), window.location.origin);
      if (pathname.endsWith("/summary")) {
        summaryRequests++;
        return okJson(SUMMARY);
      }
      if (pathname.endsWith("/projects")) return okJson({ items: PROJECTS });
      if (pathname.endsWith("/archive") && init?.method === "POST") {
        const taskId = pathname.split("/").at(-2)!;
        archiveRequests.push(taskId);
        if (taskId === retryTask.id) {
          if (archiveRequests.length === 1) return firstArchiveResponse;
          await retryArchiveResponse;
        }
        const updated = { ...tasksById.get(taskId)!, isArchived: true };
        tasksById.set(taskId, updated);
        return okJson(updated);
      }
      if (pathname.endsWith("/tasks")) {
        taskListRequests++;
        const priority = searchParams.get("priority");
        const projectId = searchParams.get("projectId");
        const archived = searchParams.get("view") === "archived";
        if (priority === "high") await highFilterResponse;
        return okJson({
          items: [...tasksById.values()].filter((task) =>
            task.isArchived === archived &&
            (!priority || task.priority === priority) &&
            (!projectId || task.projectId === projectId),
          ),
        });
      }
      return okJson({ items: [], unreadCount: 0 });
    });

    window.localStorage.setItem(`nexttodo_display_mode_${ADMIN_WORKSPACE.id}`, "board");
    render(
      <ThemeProvider>
        <ToastProvider>
          <WorkspaceShell
            user={ADMIN_USER}
            workspaces={[ADMIN_WORKSPACE]}
            activeWorkspace={ADMIN_WORKSPACE}
            onSelectWorkspace={vi.fn()}
            onWorkspaceUpdated={vi.fn()}
            onWorkspaceCreatedOrJoined={vi.fn()}
            onLeftWorkspace={vi.fn()}
            onLogout={vi.fn()}
          />
        </ToastProvider>
      </ThemeProvider>,
    );

    await user.click(await screen.findByRole("button", { name: /^Product Launch/ }));
    await user.click(within(await screen.findByRole("group", { name: "看板分列" }))
      .getByRole("button", { name: /^已完成/ }));
    expect(await screen.findByRole("button", { name: lowPriorityTask.title })).toBeVisible();

    const choosePriority = async (name: string) => {
      await user.click(screen.getByRole("combobox", { name: "按优先级筛选" }));
      await user.click(screen.getByRole("option", { name }));
    };
    await choosePriority("高");
    const staleArchiveButton = screen.queryByRole("button", { name: "全部归档" });
    if (staleArchiveButton) expect(staleArchiveButton).toBeDisabled();
    expect(archiveRequests).toEqual([]);
    await act(async () => { releaseHighFilter(); });

    const archiveAll = () => screen.findByRole("button", { name: "全部归档" });
    await user.click(await archiveAll());
    const pending = screen.getByRole("button", { name: "归档中…" });
    expect(pending).toBeDisabled();
    await user.click(pending);
    expect(archiveRequests).toEqual([retryTask.id]);

    await choosePriority("低");
    expect(await screen.findByRole("button", { name: lowPriorityTask.title })).toBeVisible();
    const listsBeforeResult = taskListRequests;
    const summariesBeforeResult = summaryRequests;
    await act(async () => { releaseFirstArchive(new Response(null, { status: 409 })); });
    expect(await screen.findByText("已归档 1 项，1 项失败")).toBeVisible();
    expect(archiveRequests).toEqual([retryTask.id, successTask.id]);
    expect(taskListRequests).toBe(listsBeforeResult + 1);
    expect(summaryRequests).toBe(summariesBeforeResult + 1);

    await choosePriority("高");
    expect(await screen.findByRole("button", { name: retryTask.title })).toBeVisible();
    expect(screen.queryByRole("button", { name: successTask.title })).not.toBeInTheDocument();
    await user.click(await archiveAll());
    await user.click(screen.getByRole("button", { name: retryTask.title }));
    const details = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(details.getByRole("button", { name: "归档任务" })).toBeVisible();
    await act(async () => { releaseRetryArchive(); });
    expect(await screen.findByText("已归档 1 项任务")).toBeVisible();
    expect(details.getByRole("textbox", { name: "任务标题" })).toHaveValue(retryTask.title);
    expect(details.queryByRole("button", { name: "归档任务" })).not.toBeInTheDocument();
    await user.click(details.getByRole("button", { name: "关闭详情面板" }));
    expect(screen.queryByRole("button", { name: "全部归档" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "已归档" }));
    expect(await screen.findByTestId(`task-row-${successTask.id}`)).toBeVisible();
    expect(screen.getByTestId(`task-row-${retryTask.id}`)).toBeVisible();
    expect(archiveRequests).toEqual([retryTask.id, successTask.id, retryTask.id]);
  });

  it("searches archived work, opens it from global search, and returns reopened work to the board", async () => {
    const user = userEvent.setup();
    const archived: TaskDto = {
      ...RECURRING_TASK,
      title: "季度发布记录",
      status: "done",
      completedAt: "2025-12-01T10:00:00Z",
      isArchived: true,
    };
    const reopened: TaskDto = { ...archived, status: "todo", completedAt: null, isArchived: false };
    let task = archived;
    const taskQueries: URLSearchParams[] = [];
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const { pathname, searchParams } = new URL(String(input), window.location.origin);
      if (pathname.endsWith("/summary")) return okJson(SUMMARY);
      if (pathname.endsWith(`/tasks/${archived.id}`) && init?.method === "PATCH") {
        task = reopened;
        return okJson({ task, spawnedRecurringTask: null });
      }
      if (pathname.endsWith("/tasks")) {
        taskQueries.push(searchParams);
        const search = searchParams.get("q");
        const matches = !search || task.title.includes(search);
        const view = searchParams.get("view");
        const visible = view === "archived"
          ? task.status === "done"
          : task.status === "todo" || searchParams.get("includeArchived") === "true";
        return okJson({ items: matches && visible ? [task] : [] });
      }
      return okJson({ items: [], unreadCount: 0 });
    });

    window.localStorage.setItem(`nexttodo_display_mode_${ADMIN_WORKSPACE.id}`, "board");
    render(
      <ThemeProvider>
        <ToastProvider>
          <WorkspaceShell
            user={ADMIN_USER}
            workspaces={[ADMIN_WORKSPACE]}
            activeWorkspace={ADMIN_WORKSPACE}
            onSelectWorkspace={vi.fn()}
            onWorkspaceUpdated={vi.fn()}
            onWorkspaceCreatedOrJoined={vi.fn()}
            onLeftWorkspace={vi.fn()}
            onLogout={vi.fn()}
          />
        </ToastProvider>
      </ThemeProvider>,
    );

    await user.click(screen.getByRole("button", { name: "已归档" }));
    expect(screen.getByRole("heading", { name: "已归档" })).toBeVisible();
    const row = await screen.findByTestId(`task-row-${archived.id}`);
    expect(within(row).getByText(/完成于/)).toHaveAttribute("datetime", archived.completedAt);
    expect(screen.queryByRole("button", { name: "看板" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "新建任务" })).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "按状态筛选" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("combobox", { name: "按优先级筛选" }));
    await user.click(screen.getByRole("option", { name: "高" }));
    await user.type(screen.getByRole("searchbox", { name: "搜索归档任务" }), "发布");
    await waitFor(() => expect(taskQueries.at(-1)?.get("q")).toBe("发布"));
    expect(taskQueries.at(-1)?.get("view")).toBe("archived");
    expect(taskQueries.at(-1)?.get("priority")).toBe("high");

    await user.click(screen.getByRole("button", { name: /搜索任务/ }));
    await user.type(screen.getByPlaceholderText(/搜索任务、/), "季度");
    await user.click(await screen.findByRole("option", { name: /季度发布记录/ }));
    expect(taskQueries.at(-1)?.get("includeArchived")).toBe("true");
    expect(taskQueries.at(-1)?.get("includeCompleted")).toBe("true");

    const details = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(details.getByRole("textbox", { name: "任务标题" })).toHaveValue(archived.title);
    await user.click(details.getByRole("button", { name: "已完成" }));
    await waitFor(() => expect(screen.queryByTestId(`task-row-${archived.id}`)).not.toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining(`/tasks/${archived.id}`), expect.objectContaining({
      method: "PATCH",
      body: JSON.stringify({ status: "todo" }),
    }));

    await user.click(details.getByRole("button", { name: "关闭详情面板" }));
    await user.click(screen.getByRole("button", { name: /^今天/ }));
    expect(screen.getByRole("button", { name: "看板", pressed: true })).toBeVisible();
    expect(await screen.findByRole("button", { name: /^季度发布记录/ })).toBeVisible();
  });

  it.each(["列表", "看板"])(
    "opens task details in a modal from %s and restores focus on close",
    async (view) => {
      const user = userEvent.setup();
      vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes("/summary")) return okJson(SUMMARY);
        if (url.includes("/tasks")) return okJson({ items: [RECURRING_TASK] });
        return okJson({ items: [], unreadCount: 0 });
      });

      render(
        <ThemeProvider>
          <ToastProvider>
            <WorkspaceShell
              user={ADMIN_USER}
              workspaces={[ADMIN_WORKSPACE]}
              activeWorkspace={ADMIN_WORKSPACE}
              onSelectWorkspace={vi.fn()}
              onWorkspaceUpdated={vi.fn()}
              onWorkspaceCreatedOrJoined={vi.fn()}
              onLeftWorkspace={vi.fn()}
              onLogout={vi.fn()}
            />
          </ToastProvider>
        </ThemeProvider>,
      );

      await user.click(screen.getByRole("button", { name: view }));
      const task = await screen.findByRole("button", { name: /^Weekly metrics sync/ });
      await user.click(task);

      const dialog = screen.getByRole("dialog", { name: "任务详情面板" });
      expect(dialog).toHaveAttribute("aria-modal", "true");
      const details = within(dialog);
      const close = details.getByRole("button", { name: "关闭详情面板" });
      expect(close).toHaveFocus();
      expect(details.getByRole("textbox", { name: "任务标题" })).toHaveValue(
        RECURRING_TASK.title,
      );

      const complete = details.getByRole("button", { name: "标记完成" });
      complete.focus();
      await user.tab({ shift: true });
      expect(details.getByRole("button", { name: /的更多操作$/ })).toHaveFocus();
      await user.tab();
      expect(complete).toHaveFocus();

      await user.keyboard("v{Control>}k{/Control}");
      expect(screen.getAllByRole("dialog")).toHaveLength(1);
      await user.keyboard("{Escape}");
      expect(dialog).not.toBeInTheDocument();
      expect(task).toHaveFocus();
      expect(screen.getByRole("button", { name: view, pressed: true })).toBeVisible();

      await user.click(task);
      await user.click(screen.getByRole("button", { name: "关闭详情面板" }));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(task).toHaveFocus();
    },
  );

  it("keeps title editing single-line and requires opening the subtask menu before deleting", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(okJson({ items: [] }));
    const user = userEvent.setup();
    const save = vi.fn().mockResolvedValue(undefined);
    const remove = vi.fn().mockResolvedValue(undefined);
    const noop = vi.fn().mockResolvedValue(undefined);
    const task = RECURRING_TASK;
    const first = task.subtasks[0];
    render(
      <TaskInspector
        task={task} user={ADMIN_USER} workspaceRole="admin" projects={PROJECTS} tags={TAGS} members={MEMBERS}
        onClose={vi.fn()} onPatchTask={save} onSnoozeTask={noop} onDeleteTask={noop}
        onCreateSubtask={noop} onUpdateSubtask={noop} onReorderSubtasks={noop} onDeleteSubtask={remove}
      />,
    );

    const title = screen.getByRole("textbox", { name: "任务标题" });
    await user.clear(title);
    await user.tab();
    expect(title).toHaveValue(task.title);
    expect(save).not.toHaveBeenCalled();
    await user.clear(title);
    await user.paste("评审方案\n确认上线日期");
    fireEvent.keyDown(title, { key: "Enter", isComposing: true });
    expect(save).not.toHaveBeenCalled();
    await user.keyboard("{Enter}");
    expect(save).toHaveBeenCalledExactlyOnceWith(task.id, { title: "评审方案 确认上线日期" });

    expect(screen.queryByLabelText(/删除子任务/)).toBeNull();
    const menu = screen.getByRole("button", { name: `子任务「${first.title}」操作` });
    await user.click(menu);
    expect(screen.getByRole("menuitem", { name: "上移子任务" })).toHaveAttribute("aria-disabled", "true");
    await user.keyboard("{Escape}");
    expect(remove).not.toHaveBeenCalled();
    expect(menu).toHaveFocus();
    await user.click(menu);
    await user.click(screen.getByRole("menuitem", { name: `删除子任务「${first.title}」` }));
    expect(remove).toHaveBeenCalledExactlyOnceWith(task.id, first.id);
  });

  it("saves the displayed subtask order after a keyboard drop", async () => {
    const user = userEvent.setup();
    const onReorderSubtasks = vi.fn().mockResolvedValue(undefined);
    const [first, second] = RECURRING_TASK.subtasks;
    const task = {
      ...RECURRING_TASK,
      subtasks: [{ ...second, position: 20 }, { ...first, position: 10 }],
    };
    const asyncNoop = vi.fn().mockResolvedValue(undefined);
    render(
      <TaskInspector
        task={task}
        user={ADMIN_USER}
        workspaceRole="admin"
        projects={PROJECTS}
        tags={TAGS}
        members={MEMBERS}
        onClose={vi.fn()}
        onPatchTask={asyncNoop}
        onSnoozeTask={asyncNoop}
        onDeleteTask={asyncNoop}
        onCreateSubtask={asyncNoop}
        onUpdateSubtask={asyncNoop}
        onReorderSubtasks={onReorderSubtasks}
        onDeleteSubtask={asyncNoop}
      />,
    );

    const firstHandle = screen.getByRole("button", {
      name: `拖拽排序子任务「${first.title}」`,
    });
    const secondHandle = screen.getByRole("button", {
      name: `拖拽排序子任务「${second.title}」`,
    });
    // jsdom lacks layout, so give the sortable rows distinct vertical positions.
    vi.spyOn(firstHandle.parentElement!, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(0, 0, 240, 36));
    vi.spyOn(secondHandle.parentElement!, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(0, 40, 240, 36));

    firstHandle.focus();
    await user.keyboard("[Space]{ArrowDown}");
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(`已移至「${second.title}」上方`),
    );
    expect(onReorderSubtasks).not.toHaveBeenCalled();
    await user.keyboard("[Space]");
    expect(onReorderSubtasks).toHaveBeenCalledExactlyOnceWith(task.id, [second.id, first.id]);
  });

  it("applies settings across workspaces and returns to the current task view", async () => {
    const user = userEvent.setup();
    const otherWorkspace = { ...ADMIN_WORKSPACE, id: "w-2" };
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/tasks")) return okJson({ items: [RECURRING_TASK] });
      return okJson({ items: [], unreadCount: 0 });
    });

    const workspace = (activeWorkspace: WorkspaceSummaryDto) => (
      <I18nProvider>
        <ThemeProvider>
          <ToastProvider>
            <WorkspaceShell
              user={ADMIN_USER}
              workspaces={[ADMIN_WORKSPACE, otherWorkspace]}
              activeWorkspace={activeWorkspace}
              onSelectWorkspace={vi.fn()}
              onWorkspaceUpdated={vi.fn()}
              onWorkspaceCreatedOrJoined={vi.fn()}
              onLeftWorkspace={vi.fn()}
              onLogout={vi.fn()}
            />
          </ToastProvider>
        </ThemeProvider>
      </I18nProvider>
    );

    const getAccountTrigger = () =>
      screen.getByRole("button", { name: /^打开账户菜单（/ });

    async function openSettings() {
      await user.click(getAccountTrigger());
      await user.click(screen.getByRole("menuitem", { name: "设置" }));
      return within(await screen.findByRole("main", { name: "设置" }));
    }

    async function openTaskDetails() {
      await user.click(
        await screen.findByRole("button", { name: /^Weekly metrics sync/ }),
      );
      return screen.getByRole("dialog", { name: "任务详情面板" });
    }

    const first = render(workspace(ADMIN_WORKSPACE));
    await user.click(screen.getByRole("button", { name: "看板" }));
    await user.click(screen.getByRole("combobox", { name: "按优先级筛选" }));
    await user.click(screen.getByRole("option", { name: "高" }));

    const settings = await openSettings();
    expect(window.location.hash).toBe("#/settings");
    expect(settings.getByRole("heading", { name: "设置" })).toHaveFocus();
    expect(screen.queryByRole("button", { name: "看板" })).not.toBeInTheDocument();

    // Navigate to Preferences section to configure task details placement & width
    await user.click(settings.getByRole("button", { name: "工作区偏好" }));
    expect(window.location.hash).toBe("#/settings/preferences");
    expect(settings.getByRole("radio", { name: "居中弹窗" })).toBeChecked();
    const widthSettings = within(settings.getByRole("group", { name: "任务详情宽度" }));
    expect(widthSettings.getByRole("radio", { name: "加宽" })).toBeChecked();
    await user.click(widthSettings.getByRole("radio", { name: "标准" }));
    await user.click(settings.getByRole("radio", { name: "右侧滑入" }));

    // Navigate to Appearance section to configure theme mode, palette & language
    await user.click(settings.getByRole("button", { name: "外观与语言" }));
    expect(window.location.hash).toBe("#/settings/appearance");
    const palettes = within(settings.getByRole("group", { name: "主题配色" }));
    expect(palettes.getByRole("radio", { name: "靛蓝" })).toBeChecked();
    await user.click(palettes.getByRole("radio", { name: "松石" }));
    expect(document.documentElement).toHaveAttribute("data-theme-palette", "teal");
    expect(settings.getByRole("radio", { name: "跟随系统" })).toBeChecked();
    await user.click(settings.getByRole("radio", { name: "深色" }));
    expect(document.documentElement).toHaveClass("dark");
    expect(palettes.getByRole("radio", { name: "松石" })).toBeChecked();
    await user.click(settings.getByRole("radio", { name: "English" }));
    const englishSettings = within(screen.getByRole("main", { name: "Settings" }));
    expect(englishSettings.getByRole("radio", { name: "Dark" })).toBeChecked();
    expect(englishSettings.getByRole("radio", { name: "Teal" })).toBeChecked();
    await user.click(englishSettings.getByRole("button", { name: "Preferences" }));
    expect(englishSettings.getByRole("radio", { name: "Standard" })).toBeChecked();
    await user.click(englishSettings.getByRole("button", { name: "Appearance" }));
    await user.click(englishSettings.getByRole("radio", { name: "简体中文" }));

    await user.click(settings.getByRole("button", { name: "返回任务" }));
    expect(
      await screen.findByRole("button", { name: "看板", pressed: true }),
    ).toBeVisible();
    expect(window.location.hash).toBe("");
    expect(screen.getByRole("combobox", { name: "按优先级筛选" })).toHaveTextContent(
      "高",
    );
    expect(getAccountTrigger()).toHaveFocus();
    const standardDialog = await openTaskDetails();
    expect(standardDialog).toHaveAttribute("data-placement", "right");
    expect(standardDialog).toHaveClass("max-w-lg");
    first.unmount();

    window.history.replaceState(null, "", "#/settings");
    const second = render(workspace(otherWorkspace));
    const directSettings = within(screen.getByRole("main", { name: "设置" }));
    await user.click(directSettings.getByRole("button", { name: "工作区偏好" }));
    expect(directSettings.getByRole("radio", { name: "右侧滑入" })).toBeChecked();
    expect(directSettings.getByRole("radio", { name: "标准" })).toBeChecked();
    await user.click(directSettings.getByRole("button", { name: "外观与语言" }));
    expect(directSettings.getByRole("radio", { name: "深色" })).toBeChecked();
    expect(directSettings.getByRole("radio", { name: "松石" })).toBeChecked();
    expect(document.documentElement).toHaveAttribute("data-theme-palette", "teal");
    await user.click(directSettings.getByRole("button", { name: "返回任务" }));
    expect(window.location.hash).toBe("");
    expect(await openTaskDetails()).toHaveAttribute("data-placement", "right");
    await user.keyboard("{Escape}");
    const reopenedSettings = await openSettings();
    await user.click(reopenedSettings.getByRole("button", { name: "工作区偏好" }));
    await user.click(reopenedSettings.getByRole("radio", { name: "居中弹窗" }));
    await user.click(reopenedSettings.getByRole("radio", { name: "加宽" }));
    await user.click(reopenedSettings.getByRole("button", { name: "返回任务" }));
    expect(await screen.findByRole("button", { name: "列表" })).toBeVisible();
    second.unmount();

    render(workspace(ADMIN_WORKSPACE));
    const wideDialog = await openTaskDetails();
    expect(wideDialog).toHaveAttribute("data-placement", "center");
    expect(wideDialog).toHaveClass("max-w-3xl");
  }, 15_000);

  it("plays the completion sound after a successful save when enabled in settings", async () => {
    const user = userEvent.setup();
    const startNote = vi.fn();
    const resumeAudio = vi.fn();
    vi.stubGlobal("AudioContext", class {
      state = "suspended";
      currentTime = 0;
      destination = {};

      async resume() {
        resumeAudio();
        this.state = "running";
      }

      createOscillator() {
        return {
          frequency: { value: 0 },
          connect: (volume: unknown) => volume,
          start: startNote,
          stop: vi.fn(),
        };
      }

      createGain() {
        return {
          gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() },
          connect: vi.fn(),
        };
      }
    });

    const spawnedTask: TaskDto = {
      ...RECURRING_TASK,
      id: "t-rec-next",
      dueAt: "2026-01-12T10:00:00Z",
      subtasks: RECURRING_TASK.subtasks.map((s) => ({
        ...s,
        isCompleted: false,
      })),
    };

    const completedTask: TaskDto = {
      ...RECURRING_TASK,
      status: "done",
      completedAt: "2026-01-05T11:00:00Z",
      recurrenceSpawnedTaskId: spawnedTask.id,
    };
    const boardTask: TaskDto = {
      ...RECURRING_TASK,
      id: "t-board",
      title: "Review launch notes",
      recurrenceRule: "none",
      subtasks: [],
    };
    let boardTaskStatus = boardTask.status;
    let recurringTask = RECURRING_TASK;

    const taskListUrls: string[] = [];
    let failCompletion = true;
    let finishCompletion!: (response: Response) => void;
    const completionResponse = new Promise<Response>((resolve) => {
      finishCompletion = resolve;
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/projects")) return okJson({ items: PROJECTS });
      if (url.includes("/tags")) return okJson({ items: TAGS });
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      if (url.includes("/notifications"))
        return okJson({ items: [], unreadCount: 0 });

      if (url.includes(`/tasks/${RECURRING_TASK.id}`) && method === "PATCH") {
        const body = JSON.parse(String(init?.body ?? "{}"));
        expect(body).toEqual({ status: "done" });
        if (failCompletion) {
          failCompletion = false;
          return new Response(null, { status: 500 });
        }
        const response = await completionResponse;
        recurringTask = completedTask;
        return response;
      }

      if (url.endsWith("/tasks/reorder") && method === "POST") {
        const body = JSON.parse(String(init?.body));
        expect(body.movedTaskId).toBe(boardTask.id);
        boardTaskStatus = body.status;
        return okJson({
          items: [{ ...boardTask, status: boardTaskStatus }],
          spawnedRecurringTask: null,
        });
      }

      if (url.includes("/tasks") && method === "GET") {
        taskListUrls.push(url);
        const params = new URL(url, window.location.origin).searchParams;
        const filter = params.get("status");
        const includeCompleted = params.get("includeCompleted") === "true";
        return okJson({
          items: [recurringTask, { ...boardTask, status: boardTaskStatus }].filter((task) =>
            filter ? task.status === filter : includeCompleted || task.status !== "done",
          ),
        });
      }

      return okJson({});
    });

    const workspace = (
      <ThemeProvider>
        <ToastProvider>
          <WorkspaceShell
            user={ADMIN_USER}
            workspaces={[ADMIN_WORKSPACE]}
            activeWorkspace={ADMIN_WORKSPACE}
            onSelectWorkspace={vi.fn()}
            onWorkspaceUpdated={vi.fn()}
            onWorkspaceCreatedOrJoined={vi.fn()}
            onLeftWorkspace={vi.fn()}
            onLogout={vi.fn()}
          />
        </ToastProvider>
      </ThemeProvider>
    );
    const initialRender = render(workspace);

    // Wait for task row + metadata
    expect(await screen.findByText("Weekly metrics sync")).toBeInTheDocument();
    const taskRow = screen.getByTestId(`task-row-${RECURRING_TASK.id}`);
    expect(within(taskRow).getByText("1/2")).toBeInTheDocument();
    expect(within(taskRow).getByText("每周")).toBeInTheDocument();
    expect(within(taskRow).getByText("Product Launch")).toBeInTheDocument();

    const completionCheckbox = () =>
      screen.getByRole("checkbox", { name: "完成「Weekly metrics sync」" });
    await user.click(completionCheckbox());
    expect(await screen.findByText("无法更新任务")).toBeInTheDocument();
    expect(resumeAudio).toHaveBeenCalledOnce();
    expect(startNote).not.toHaveBeenCalled();

    await user.click(completionCheckbox());
    expect(startNote).not.toHaveBeenCalled();
    const response: TaskMutationResponse = {
      task: completedTask,
      spawnedRecurringTask: spawnedTask,
    };
    finishCompletion(okJson(response));

    expect(
      await screen.findByText("已创建下一个重复任务"),
    ).toBeInTheDocument();
    expect(startNote).toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: /^看板$/i }));
    expect(await screen.findByRole("button", { name: boardTask.title })).toBeVisible();

    async function openSoundSettings() {
      await user.click(screen.getByRole("button", { name: /^打开账户菜单（/ }));
      await user.click(screen.getByRole("menuitem", { name: "设置" }));
      await user.click(screen.getByRole("button", { name: "通知提醒" }));
      return screen.findByRole("switch", { name: "任务完成提示音" });
    }

    async function moveBoardTask(status: "已完成" | "待办") {
      const columns = within(await screen.findByRole("group", { name: "看板分列" }));
      await user.click(columns.getByRole("button", { name: status === "待办" ? /^已完成/ : /^待办/ }));
      const columnMenu = await screen.findByRole("button", {
        name: "更改「Review launch notes」所在列",
      });
      const taskRequestCount = taskListUrls.length;
      await user.click(columnMenu);
      await user.click(screen.getByRole("menuitem", { name: `移至${status}` }));
      await waitFor(() => expect(taskListUrls.length).toBeGreaterThan(taskRequestCount));
      expect(boardTaskStatus).toBe(status === "已完成" ? "done" : "todo");
      expect(
        await within(screen.getByRole("region", { name: `${status}列` })).findByRole(
          "button",
          { name: boardTask.title },
        ),
      ).toBeInTheDocument();
    }

    const soundSetting = await openSoundSettings();
    expect(soundSetting).toBeChecked();
    await user.click(soundSetting);
    expect(soundSetting).not.toBeChecked();

    initialRender.unmount();
    render(workspace);
    expect(
      await screen.findByRole("switch", { name: "任务完成提示音" }),
    ).not.toBeChecked();
    await user.click(screen.getByRole("button", { name: "返回任务" }));

    startNote.mockClear();
    await moveBoardTask("已完成");
    expect(startNote).not.toHaveBeenCalled();
    await moveBoardTask("待办");

    await user.click(await openSoundSettings());
    await user.click(screen.getByRole("button", { name: "返回任务" }));
    await moveBoardTask("已完成");
    expect(startNote).toHaveBeenCalled();
  });

  it("enforces role-based controls in workspace settings and the member list", async () => {
    const user = userEvent.setup();
    const noop = vi.fn();
    const asyncNoop = vi.fn().mockResolvedValue(undefined);

    // Admin sees invite code in TeamSettingsModal
    const { rerender } = render(
      <ToastProvider>
        <TeamSettingsModal
          open
          initialTab="general"
          user={ADMIN_USER}
          workspace={ADMIN_WORKSPACE}
          members={MEMBERS}
          onClose={noop}
          onWorkspaceUpdated={noop}
          onWorkspaceCreatedOrJoined={noop}
          onLeftWorkspace={noop}
          onMembersChanged={asyncNoop}
        />
      </ToastProvider>,
    );
    expect(screen.getByTestId("workspace-invite-code")).toHaveTextContent(
      "NEXTTODO99",
    );
    expect(screen.getByRole("button", { name: "退出" })).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "成员 (2)" }));
    expect(
      screen.getByRole("button", { name: "移除 Alex Rivera" }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: "移除 Maya Lin" })).toBeEnabled();

    // Member does NOT see invite code
    rerender(
      <ToastProvider>
        <TeamSettingsModal
          open
          initialTab="general"
          user={MEMBER_USER}
          workspace={MEMBER_WORKSPACE}
          members={MEMBERS}
          onClose={noop}
          onWorkspaceUpdated={noop}
          onWorkspaceCreatedOrJoined={noop}
          onLeftWorkspace={noop}
          onMembersChanged={asyncNoop}
        />
      </ToastProvider>,
    );
    expect(
      screen.queryByRole("button", { name: /^移除 / }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "工作区" }));
    expect(
      screen.queryByTestId("workspace-invite-code"),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/邀请码仅对工作区管理员可见/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "退出" })).not.toBeInTheDocument();
  });

  it("waits for confirmation before removing a workspace member", async () => {
    const user = userEvent.setup();
    const request = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(null, { status: 204 }),
    );
    const onMembersChanged = vi.fn().mockResolvedValue(undefined);
    render(
      <ToastProvider>
        <TeamSettingsModal
          open
          initialTab="members"
          user={ADMIN_USER}
          workspace={ADMIN_WORKSPACE}
          members={MEMBERS}
          onClose={vi.fn()}
          onWorkspaceUpdated={vi.fn()}
          onWorkspaceCreatedOrJoined={vi.fn()}
          onLeftWorkspace={vi.fn()}
          onMembersChanged={onMembersChanged}
        />
      </ToastProvider>,
    );

    const removeButton = screen.getByRole("button", { name: "移除 Maya Lin" });
    await user.click(removeButton);
    const confirmation = screen.getByRole("alertdialog");
    expect(confirmation).toBeVisible();
    expect(confirmation).toHaveTextContent(/将「Maya Lin」从当前团队移除/);
    expect(request).not.toHaveBeenCalled();

    const cancel = within(confirmation).getByRole("button", { name: "取消" });
    expect(cancel).toHaveFocus();
    await user.click(cancel);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(removeButton).toHaveFocus();
    expect(request).not.toHaveBeenCalled();

    await user.click(removeButton);
    await user.click(screen.getByRole("button", { name: "确认移除" }));
    expect(request).toHaveBeenCalledExactlyOnceWith(
      `/api/workspaces/${ADMIN_WORKSPACE.id}/members/${MEMBER_USER.id}`,
      expect.objectContaining({ method: "DELETE" }),
    );
    expect(onMembersChanged).toHaveBeenCalledExactlyOnceWith(MEMBER_USER.id);
  });

  it("restricts task deletion for non-creator Members, permits Admin & Creator, and renders safe Markdown", async () => {
    const asyncNoop = vi.fn().mockResolvedValue(undefined);
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => okJson({ items: [] }));

    // Member viewing a task created by Admin -> cannot delete
    const { rerender, container } = render(
      <TaskInspector
        task={RECURRING_TASK}
        user={MEMBER_USER}
        workspaceRole="member"
        projects={PROJECTS}
        tags={TAGS}
        members={MEMBERS}
        onClose={vi.fn()}
        onPatchTask={asyncNoop}
        onSnoozeTask={asyncNoop}
        onDeleteTask={asyncNoop}
        onCreateSubtask={asyncNoop}
        onUpdateSubtask={asyncNoop}
        onReorderSubtasks={asyncNoop}
        onDeleteSubtask={asyncNoop}
      />,
    );

    await screen.findByText("暂无附件");
    expect(screen.queryByRole("button", { name: /的更多操作$/ })).not.toBeInTheDocument();
    expect(screen.getByTestId("delete-restricted-note")).toHaveTextContent(
      /仅管理员或创建者可删除/i,
    );

    // Safe Markdown preview: heading renders, raw <script> tag is NOT injected
    expect(screen.getByRole("heading", { name: "Agenda" })).toBeInTheDocument();
    expect(container.querySelector("script")).toBeNull();

    // Admin viewing a task created by Member -> CAN delete
    rerender(
      <TaskInspector
        task={{ ...RECURRING_TASK, createdByUserId: MEMBER_USER.id }}
        user={ADMIN_USER}
        workspaceRole="admin"
        projects={PROJECTS}
        tags={TAGS}
        members={MEMBERS}
        onClose={vi.fn()}
        onPatchTask={asyncNoop}
        onSnoozeTask={asyncNoop}
        onDeleteTask={asyncNoop}
        onCreateSubtask={asyncNoop}
        onUpdateSubtask={asyncNoop}
        onReorderSubtasks={asyncNoop}
        onDeleteSubtask={asyncNoop}
      />,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /的更多操作$/ }));
    expect(await screen.findByRole("menuitem", { name: "删除任务" })).toBeVisible();
    await user.keyboard("{Escape}");

    // Member viewing a task they created -> CAN delete
    rerender(
      <TaskInspector
        task={{ ...RECURRING_TASK, createdByUserId: MEMBER_USER.id }}
        user={MEMBER_USER}
        workspaceRole="member"
        projects={PROJECTS}
        tags={TAGS}
        members={MEMBERS}
        onClose={vi.fn()}
        onPatchTask={asyncNoop}
        onSnoozeTask={asyncNoop}
        onDeleteTask={asyncNoop}
        onCreateSubtask={asyncNoop}
        onUpdateSubtask={asyncNoop}
        onReorderSubtasks={asyncNoop}
        onDeleteSubtask={asyncNoop}
      />,
    );
    await user.click(screen.getByRole("button", { name: /的更多操作$/ }));
    expect(await screen.findByRole("menuitem", { name: "删除任务" })).toBeVisible();
  });
});
