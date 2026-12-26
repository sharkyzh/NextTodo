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
import { sortTasks, validSort } from "@/lib/taskSort";
import { ToastProvider } from "@/components/ui/ToastProvider";
import { WorkspaceShell } from "@/components/workspace/WorkspaceShell";
import { TaskInspector } from "@/components/tasks/TaskInspector";
import { TeamPageFixture } from "@/test/TeamPageFixture";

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
      if (pathname.endsWith("/tasks/trash")) return okJson([]);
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

  function controlTaskRequests() {
    const requests: Array<(response: Response) => void> = [];
    const fallback = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation((input, init) => {
      if (new URL(String(input), window.location.origin).pathname.endsWith("/tasks")) {
        return new Promise<Response>(resolve => requests.push(resolve));
      }
      return fallback(input, init);
    });
    return async (index: number, title: string) => {
      await act(async () => requests[index](okJson({ items: [{ ...ownTask, title }] })));
    };
  }

  it("uses absolute due times, keeps missing dates last and preserves manual order", () => {
    const rows = [
      { ...ownTask, id: "a", dueAt: null },
      { ...ownTask, id: "b", dueAt: "2027-01-01T00:30:00+08:00" },
      { ...ownTask, id: "c", dueAt: "2026-12-31T12:00:00-05:00" },
      { ...ownTask, id: "d", dueAt: "2026-12-31T18:00:00Z", priority: "urgent" as const },
    ];
    expect(sortTasks(rows, [{ field: "priority", direction: "desc" }, { field: "dueAt", direction: "asc" }], "zh-CN")
      .map(t => t.id)).toEqual(["d", "b", "c", "a"]);
    expect(sortTasks(rows, [{ field: "dueAt", direction: "desc" }], "en").map(t => t.id)).toEqual(["d", "c", "b", "a"]);
    expect(sortTasks(rows, [], "en").map(t => t.id)).toEqual(["a", "b", "c", "d"]);
    const numeric = [{ ...ownTask, title: "Task 10" }, { ...otherTask, title: "Task 2" }];
    expect(sortTasks(numeric, [{ field: "title", direction: "asc" }], "en")[0].title).toBe("Task 2");
    expect(validSort([{ field: "unknown", direction: "asc" }])).toBe(false);
    expect(validSort(Array(2).fill({ field: "title", direction: "asc" }))).toBe(false);
  });

  it("loads personal ordering and restores manual order without reordering tasks", async () => {
    const user = userEvent.setup();
    const fallback = vi.mocked(fetch).getMockImplementation()!;
    const initial = [{ field: "title", direction: "asc" }];
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      if (String(input).endsWith("/library/views") && init?.method !== "POST") {
        return okJson({ items: shared, taskSorts: { today: initial } });
      }
      return fallback(input, init);
    });
    render(workspace());
    await screen.findByText(ownTask.title);
    const ids = () => [...document.querySelectorAll("[data-task-id]")].map(row => row.getAttribute("data-task-id"));
    await waitFor(() => expect(ids()).toEqual([otherTask.id, ownTask.id]));
    await user.click(screen.getByRole("button", { name: "排序" }));
    const dialog = within(screen.getByRole("dialog", { name: "排序" }));
    await user.click(dialog.getByRole("button", { name: "手动排序" }));
    await user.click(dialog.getByRole("button", { name: "确定" }));
    await waitFor(() => expect(ids()).toEqual([ownTask.id, otherTask.id]));
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/library/views/sort/today"),
      expect.objectContaining({ method: "POST", body: "[]" }));
    expect(fetch).not.toHaveBeenCalledWith(expect.stringContaining("/tasks/reorder"), expect.anything());
  });

  it("keeps a new sort over a late preference read and isolates failed writes after switching workspace", async () => {
    const user = userEvent.setup();
    const fallback = vi.mocked(fetch).getMockImplementation()!;
    let finishRead!: (res: Response) => void;
    let finishWrite!: (res: Response) => void;
    const read = new Promise<Response>(resolve => { finishRead = resolve; });
    const write = new Promise<Response>(resolve => { finishWrite = resolve; });
    vi.mocked(fetch).mockImplementation((input, init) => {
      if (String(input).endsWith("/w-1/library/views")) return read;
      if (String(input).endsWith("/w-1/library/views/sort/today")) return write;
      return fallback(input, init);
    });
    const app = render(workspace());
    await screen.findByText(ownTask.title);
    await user.click(screen.getByRole("button", { name: "排序" }));
    const dialog = within(screen.getByRole("dialog", { name: "排序" }));
    await user.click(dialog.getByRole("button", { name: "任务名称" }));
    await user.click(dialog.getByRole("button", { name: "确定" }));
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/w-1/library/views/sort/today"), expect.anything());
    await act(async () => finishRead(okJson({ items: [], taskSorts: {} })));
    expect(screen.getByRole("button", { name: "排序" })).toHaveTextContent("1");
    app.rerender(workspace(ADMIN_USER, otherWorkspace));
    await act(async () => finishWrite(new Response(null, { status: 409 })));
    expect(screen.getByRole("button", { name: "排序" })).not.toHaveTextContent("1");
    expect(screen.queryByText("排序已应用，但未能同步到账号")).toBeNull();
  });

  it("saves the project sort in the team view and restores it for another member", async () => {
    const user = userEvent.setup();
    const app = render(workspace());
    await screen.findByText(ownTask.title);
    await user.click(screen.getByRole("button", { name: /^Product Launch 2$/ }));
    await screen.findByText(ownTask.title);
    await user.click(screen.getByRole("button", { name: "排序" }));
    const dialog = within(screen.getByRole("dialog", { name: "排序" }));
    await user.click(dialog.getByRole("button", { name: "优先级" }));
    await user.click(dialog.getByRole("button", { name: "任务名称" }));
    await user.click(dialog.getByRole("button", { name: "确定" }));
    const sort = [{ field: "priority", direction: "desc" }, { field: "title", direction: "asc" }];
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/library/views/sort/p-1"),
      expect.objectContaining({ body: JSON.stringify(sort) }));
    await user.click(screen.getByRole("button", { name: "保存视图" }));
    const form = within(screen.getByRole("dialog", { name: "保存视图" }));
    await user.type(form.getByRole("textbox"), "按优先级查看");
    await user.selectOptions(form.getByRole("combobox"), "team");
    await user.click(form.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(shared).toMatchObject([{ shared: true, data: { sort } }]));
    app.unmount();
    render(workspace(MEMBER_USER, MEMBER_WORKSPACE));
    await user.click(await screen.findByRole("button", { name: /按优先级查看/ }));
    expect(screen.getByRole("button", { name: "排序" })).toHaveTextContent("2");
    expect(fetch).not.toHaveBeenCalledWith(expect.stringContaining("/tasks/reorder"), expect.anything());
  });

  it("moves active projects only, and rolls back when saving fails", async () => {
    const user = userEvent.setup();
    const fallback = vi.mocked(fetch).getMockImplementation()!;
    const second = { ...PROJECTS[0], id: "p-2", name: "Design", sortOrder: 1 };
    let active = [PROJECTS[0], second];
    const archived = { ...second, id: "p-3", isArchived: true };
    const orders: unknown[] = [];
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      if (String(input).endsWith("/projects/reorder")) {
        orders.push(JSON.parse(String(init?.body)));
        if (orders.length > 1) return new Response(null, { status: 409 });
        active = [second, PROJECTS[0]].map((p, sortOrder) => ({ ...p, sortOrder }));
        return okJson({ items: [...active, archived] });
      }
      if (String(input).endsWith("/projects")) return okJson({ items: [...active, archived] });
      return fallback(input, init);
    });
    const app = render(workspace());
    const order = () => [...document.querySelectorAll("[data-project-options-trigger]")].map(b => b.getAttribute("data-project-options-trigger"));
    const options = () => screen.findByRole("button", { name: "项目「Design」的操作" });
    await user.click(await options());
    await user.click(screen.getByRole("menuitem", { name: "移到顶部" }));
    await waitFor(() => expect(order()).toEqual(["p-2", "p-1"]));
    expect(orders).toEqual([{ orderedProjectIds: ["p-2", "p-1"] }]);
    await user.click(await options());
    await user.click(screen.getByRole("menuitem", { name: "下移" }));
    await screen.findByText("未能保存项目顺序");
    expect(order()).toEqual(["p-2", "p-1"]);
    app.unmount();
    render(workspace(MEMBER_USER, MEMBER_WORKSPACE));
    await screen.findByText("Design");
    expect(order()).toEqual([]);
    expect(screen.queryByRole("button", { name: /拖拽排序项目/ })).toBeNull();
  });

  it("reopens a saved priority board in the same grouping for a team member", async () => {
    const user = userEvent.setup();
    localStorage.setItem(`nexttodo_display_mode_${ADMIN_WORKSPACE.id}`, "board");
    const app = render(workspace());
    await screen.findByText(ownTask.title);
    await user.click(screen.getByRole("combobox", { name: "看板分组" }));
    await user.click(screen.getByRole("option", { name: "优先级" }));
    await user.click(screen.getByRole("button", { name: "保存视图" }));
    const form = within(screen.getByRole("dialog", { name: "保存视图" }));
    await user.type(form.getByRole("textbox"), "每日优先级");
    await user.selectOptions(form.getByRole("combobox"), "team");
    await user.click(form.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(shared).toMatchObject([{ shared: true, data: { presentation: "board", groupBy: "priority" } }]));
    app.unmount();
    localStorage.removeItem(`nexttodo_display_mode_${ADMIN_WORKSPACE.id}`);
    render(workspace(MEMBER_USER, MEMBER_WORKSPACE));
    await user.click(await screen.findByRole("button", { name: /每日优先级/ }));
    expect(await screen.findByRole("combobox", { name: "看板分组" })).toHaveTextContent("优先级");
  });

  it("creates a custom board, edits columns and moves cards without changing the task", async () => {
    const user = userEvent.setup();
    const fallback = vi.mocked(fetch).getMockImplementation()!;
    const column = { id: "review", name: "待验收", color: "primary" };
    const cards = [{ taskId: ownTask.id, columnId: column.id }];
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const path = String(input);
      if (path.endsWith("/board")) return okJson({ columns: [], cards: [] });
      if (path.endsWith("/columns")) {
        const body = JSON.parse(String(init?.body));
        return okJson({ columns: body.remove ? [] : [column], cards: [] });
      }
      if (path.endsWith("/cards")) return okJson({ columns: [column], cards });
      return fallback(input, init);
    });
    render(workspace());
    await screen.findByText(ownTask.title);
    const trigger = screen.getByRole("button", { name: "新建看板" });
    await user.click(trigger);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(trigger).toHaveFocus());
    await user.click(trigger);
    await user.type(screen.getByLabelText("看板名称"), "产品研发");
    await user.click(screen.getByRole("button", { name: "保存" }));
    expect(await screen.findByRole("button", { name: "产品研发" })).toHaveAttribute("aria-current", "page");
    expect(shared).toMatchObject([{ shared: false, data: { presentation: "board", groupBy: "custom", scope: { view: "all" } } }]);
    await user.click(await screen.findByRole("button", { name: "添加列" }));
    await user.type(screen.getByLabelText("列名称"), column.name);
    await user.click(screen.getByRole("button", { name: "保存" }));
    await user.click(await screen.findByRole("button", { name: "更改「自己的待办」所在列" }));
    await user.click(screen.getByRole("menuitem", { name: "移至待验收" }));
    expect(await within(screen.getByRole("region", { name: "待验收列" })).findByText(ownTask.title)).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/remote-1/cards"),
      expect.objectContaining({ body: JSON.stringify({ taskId: ownTask.id, columnId: column.id, orderedTaskIds: [ownTask.id] }) }));
    expect(fetch).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ method: "PATCH" }));
    expect(fetch).not.toHaveBeenCalledWith(expect.stringContaining("/tasks/reorder"), expect.anything());
    await user.click(screen.getByRole("button", { name: "编辑列「待验收」" }));
    await user.click(screen.getByRole("button", { name: "删除" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "删除" }));
    expect(await within(screen.getByRole("region", { name: "未分组列" })).findByText(ownTask.title)).toBeInTheDocument();
  });

  it("keeps a delayed shared board response out of a manually populated board", async () => {
    const user = userEvent.setup();
    const data = { presentation: "board", groupBy: "custom", scope: { kind: "view", view: "all" },
      includeCompleted: true, filters: { status: "", assigneeId: "", tagId: "", priority: "" } };
    shared = [
      { id: "a", name: "团队研发", ownerId: MEMBER_USER.id, shared: true, data },
      { id: "b", name: "手选任务", ownerId: ADMIN_USER.id, shared: false, data: { ...data, manual: true } },
    ];
    const fallback = vi.mocked(fetch).getMockImplementation()!;
    let resolve!: (response: Response) => void;
    const delayed = new Promise<Response>(ok => { resolve = ok; });
    let fail = true;
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      if (String(input).endsWith("/a/board")) return delayed;
      if (String(input).endsWith("/b/board")) return okJson({ columns: [], cards: [{ taskId: ownTask.id, columnId: null }] });
      if (String(input).endsWith("/b/cards")) {
        if (fail) return new Response(null, { status: 500 });
        return okJson({ columns: [], cards: [ownTask, otherTask].map(task => ({ taskId: task.id, columnId: null })) });
      }
      return fallback(input, init);
    });
    render(workspace());
    await user.click(await screen.findByRole("button", { name: /团队研发/ }));
    await user.click(screen.getByRole("button", { name: "手选任务" }));
    await screen.findByRole("button", { name: "管理卡片" });
    await act(async () => resolve(okJson({ columns: [{ id: "c", name: "过期列", color: "primary" }], cards: [] })));
    expect(screen.queryByText("过期列")).toBeNull();
    expect(screen.getByText(ownTask.title)).toBeInTheDocument();
    expect(screen.queryByText(otherTask.title)).toBeNull();
    await user.click(screen.getByRole("button", { name: "管理卡片" }));
    const dialog = within(screen.getByRole("dialog", { name: "管理卡片" }));
    await user.click(dialog.getByRole("button", { name: "加入看板" }));
    expect(await dialog.findByRole("alert")).toHaveTextContent("未能同步看板");
    fail = false;
    await user.click(dialog.getByRole("button", { name: "加入看板" }));
    await waitFor(() => expect(dialog.getAllByRole("button", { name: "移出看板" })).toHaveLength(2));
    await user.keyboard("{Escape}");
    expect(within(screen.getByRole("region", { name: "未分组列" })).getByText(otherTask.title)).toBeInTheDocument();
  });

  it("patches only the status when moving a sorted board card", async () => {
    const user = userEvent.setup();
    const fallback = vi.mocked(fetch).getMockImplementation()!;
    localStorage.setItem(`nexttodo_display_mode_${ADMIN_WORKSPACE.id}`, "board");
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      if (String(input).endsWith("/library/views")) {
        return okJson({ items: [], taskSorts: { today: [{ field: "title", direction: "asc" }] } });
      }
      if (init?.method === "PATCH") return okJson({ task: { ...ownTask, status: "in_progress" } });
      return fallback(input, init);
    });
    render(workspace());
    await user.click(await screen.findByRole("button", { name: "更改「自己的待办」所在列" }));
    await user.click(screen.getByRole("menuitem", { name: "移至进行中" }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/tasks/t-rec"),
      expect.objectContaining({ method: "PATCH", body: JSON.stringify({ status: "in_progress" }) })));
    expect(fetch).not.toHaveBeenCalledWith(expect.stringContaining("/tasks/reorder"), expect.anything());
  });

  it("changes board grouping and clears one desktop filter without losing the other", async () => {
    const user = userEvent.setup();
    localStorage.setItem(`nexttodo_display_mode_${ADMIN_WORKSPACE.id}`, "board");
    render(workspace());
    await screen.findByText(ownTask.title);
    const header = within(screen.getByRole("banner"));
    const grouping = header.getByRole("combobox", { name: "看板分组" });
    await user.click(grouping);
    await user.click(screen.getByRole("option", { name: "优先级" }));
    expect(grouping).toHaveTextContent("优先级");
    expect(screen.queryByRole("group", { name: "看板分组" })).toBeNull();

    await user.click(header.getByRole("combobox", { name: "按负责人筛选" }));
    await user.click(screen.getByRole("option", { name: "指派给我" }));
    const priority = header.getByRole("combobox", { name: "按优先级筛选" });
    await user.click(priority);
    await user.click(screen.getByRole("option", { name: "高" }));
    await waitFor(() => expect(queries.at(-1)?.get("priority")).toBe("high"));
    await user.click(header.getByRole("button", { name: "移除筛选「高优先级」" }));
    expect(priority).toHaveFocus();
    await waitFor(() => expect(queries.at(-1)?.has("priority")).toBe(false));
    expect(queries.at(-1)?.get("assigneeId")).toBe("me");
    expect(header.getByRole("combobox", { name: "看板分组" })).toHaveTextContent("优先级");
  });

  it.each(["list", "board"])("keeps %s results inert during fast navigation and delays the skeleton", async (mode) => {
    localStorage.setItem(`nexttodo_display_mode_${ADMIN_WORKSPACE.id}`, mode);
    const respond = controlTaskRequests();
    const skeleton = () => screen.queryByLabelText("正在加载任务");
    render(workspace());
    expect(skeleton()).toBeVisible();
    await respond(0, "初始任务");
    const initial = screen.getByText("初始任务");

    vi.useFakeTimers();
    try {
      fireEvent.click(screen.getByRole("button", { name: /^全部任务/ }));
      act(() => vi.advanceTimersByTime(149));
      expect(initial).toBeVisible();
      expect(initial.closest("[inert]")).toBeInTheDocument();
      expect(skeleton()).toBeNull();
      await respond(1, "新视图任务");
      act(() => vi.advanceTimersByTime(200));
      expect(skeleton()).toBeNull();
      expect(screen.getByText("新视图任务").closest("[inert]")).toBeNull();

      fireEvent.click(screen.getByRole("button", { name: /^今天/ }));
      fireEvent.click(screen.getByRole("button", { name: /^全部任务/ }));
      await respond(2, "过期任务");
      expect(screen.queryByText("过期任务")).toBeNull();
      act(() => vi.advanceTimersByTime(150));
      expect(skeleton()).toBeVisible();
      expect(screen.queryByText("新视图任务")).toBeNull();
      await respond(3, "最终任务");
      expect(screen.getByText("最终任务")).toBeVisible();
      expect(skeleton()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("switches the header and body together across dashboard, calendar and my tasks", async () => {
    const respond = controlTaskRequests();
    render(workspace());
    await respond(0, "当前任务");
    const main = within(screen.getByRole("main"));
    const sidebar = within(screen.getByRole("complementary"));
    const navigate = (name: string) => fireEvent.click(sidebar.getByRole("button", { name }));
    vi.useFakeTimers();
    try {
      navigate("工作台");
      expect(main.getByText("当前任务").closest("[inert]")).toBeInTheDocument();
      expect(main.getByRole("heading", { name: "今天" })).toBeVisible();
      expect(main.getByText("正在读取工作区任务…")).not.toBeVisible();
      await respond(1, "工作台任务");
      expect(main.getByText("本周完成")).toBeVisible();

      navigate("日历");
      expect(main.getByText("本周完成").closest("[inert]")).toBeInTheDocument();
      expect(main.queryByRole("region", { name: "日历" })).toBeNull();
      await respond(2, "日历任务");
      const calendar = main.getByRole("region", { name: "日历" });
      expect(calendar).toHaveAttribute("aria-busy", "false");

      navigate("我的待办");
      act(() => vi.advanceTimersByTime(149));
      expect(calendar.closest("[inert]")).toBeInTheDocument();
      expect(main.queryByLabelText("正在加载任务")).toBeNull();
      await respond(3, "我的新任务");
      expect(main.getByRole("heading", { name: "我的待办" })).toBeVisible();
      expect(main.getByText("我的新任务").closest("[inert]")).toBeNull();

      navigate("工作台");
      act(() => vi.advanceTimersByTime(150));
      expect(main.getByText("正在读取工作区任务…")).toBeVisible();
      navigate("我的待办");
      await respond(5, "切回后的任务");
      await respond(4, "迟到的工作台任务");
      expect(main.getByText("切回后的任务")).toBeVisible();
      expect(main.queryByText("本周完成")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps tools reachable from the toolbar, quick add form and sidebar without submitting the draft", async () => {
    const user = userEvent.setup();
    localStorage.setItem(`nexttodo_display_mode_${ADMIN_WORKSPACE.id}`, "list");
    render(workspace());
    await screen.findByText(ownTask.title);
    const header = within(screen.getByRole("banner"));
    expect(header.getByRole("button", { name: "高级筛选" })).toBeEnabled();
    expect(header.getByRole("button", { name: "批量操作" })).toBeEnabled();
    const templates = screen.getByRole("button", { name: "任务模板" });
    const draft = screen.getByPlaceholderText(/添加今天要完成的任务/);
    expect(draft.closest("form")).toContainElement(templates);
    await user.type(draft, "未提交");
    await user.click(templates);
    expect(await screen.findByText("暂无模板")).toBeVisible();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(templates).toHaveFocus());
    expect(draft).toHaveValue("未提交");
    expect(created).toHaveLength(0);

    const trash = screen.getByRole("button", { name: "回收站" });
    expect(screen.getByRole("button", { name: "已归档" }).parentElement).toContainElement(trash);
    const queryCount = queries.length;
    await user.click(trash);
    const main = within(screen.getByRole("main"));
    expect(await main.findByText("回收站是空的")).toBeVisible();
    expect(main.getByRole("heading", { name: "回收站" })).toBeVisible();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trash).toHaveAttribute("aria-current", "page");
    expect(main.queryByRole("button", { name: /看板|新建任务|高级筛选|批量操作/ })).not.toBeInTheDocument();
    expect(main.queryByRole("checkbox")).not.toBeInTheDocument();
    await user.keyboard("{Escape}nv");
    expect(trash).toHaveFocus();
    expect(trash).toHaveAttribute("aria-current", "page");
    expect(queries).toHaveLength(queryCount);
    expect(created).toHaveLength(0);
    await user.keyboard("2");
    await user.click(await main.findByRole("button", { name: "看板" }));
    expect(await main.findByRole("button", { name: "任务模板" })).toBeVisible();
  });

  it("updates a reopened trash page when a pending restore succeeds", async () => {
    const user = userEvent.setup();
    const fallback = vi.mocked(fetch).getMockImplementation()!;
    let finishRestore!: () => void;
    let restored = false;
    const deleted = { id: "deleted", title: "待恢复", deletedAt: new Date(), expiresAt: new Date(Date.now() + 86_400_000) };
    vi.mocked(fetch).mockImplementation((input, init) => {
      const path = new URL(String(input), window.location.origin).pathname;
      if (path.endsWith("/tasks/trash")) return Promise.resolve(okJson(restored ? [] : [deleted]));
      if (path.endsWith("/tasks/deleted/restore")) {
        return new Promise<Response>(resolve => {
          finishRestore = () => {
            restored = true;
            resolve(new Response(null, { status: 204 }));
          };
        });
      }
      return fallback(input, init);
    });
    render(workspace());
    const trash = await screen.findByRole("button", { name: "回收站" });
    await user.click(trash);
    await user.click(await screen.findByRole("button", { name: "恢复「待恢复」" }));
    await user.click(screen.getByRole("button", { name: "已归档" }));
    await screen.findByRole("heading", { name: "已归档" });
    await user.click(trash);
    expect(await screen.findByText(deleted.title)).toBeVisible();
    await act(async () => finishRestore());
    expect(await screen.findByText("回收站是空的")).toBeVisible();
    expect(screen.queryByText(deleted.title)).not.toBeInTheDocument();
  });

  it("opens advanced filters without focusing the match selector and restores keyboard focus on Escape", async () => {
    const user = userEvent.setup();
    render(workspace());
    const opener = await screen.findByRole("button", { name: "高级筛选" });
    await user.click(opener);
    const dialog = screen.getByRole("dialog", { name: "高级筛选" });
    const match = within(dialog).getByRole("combobox", { name: "组合方式" });
    expect(match).not.toHaveFocus();
    expect(match).toHaveTextContent("全部条件");
    expect(match).toHaveAttribute("aria-expanded", "false");

    await user.tab();
    expect(match).toHaveFocus();
    await user.keyboard("{Enter}");
    await user.click(await screen.findByRole("option", { name: "任意条件" }));
    expect(match).toHaveTextContent("任意条件");
    await waitFor(() => expect(match).toHaveFocus());
    await user.keyboard("{Enter}{Escape}");
    await waitFor(() => expect(match).toHaveFocus());
    expect(dialog).toBeVisible();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it("applies exclusions and reads a team view as a different member without edit access", async () => {
    const user = userEvent.setup();
    const first = render(workspace());
    await screen.findByText(otherTask.title);
    await user.click(screen.getByRole("button", { name: "高级筛选" }));
    const filters = within(screen.getByRole("dialog", { name: "高级筛选" }));
    await user.click(filters.getByRole("button", { name: "排除由我负责" }));
    await user.click(filters.getByRole("button", { name: "应用筛选" }));
    await screen.findByText(otherTask.title);
    expect(screen.getByRole("button", { name: "高级筛选" })).toHaveTextContent("1");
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
    const inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    await user.click(inspector.getByRole("button", { name: /的更多操作$/ }));
    await user.click(await screen.findByRole("menuitem", { name: "复制任务" }));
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

      const project = details.getByRole("combobox", { name: "项目" });
      project.focus();
      await user.tab({ shift: true });
      const lastControl = document.activeElement;
      expect(dialog.contains(lastControl)).toBe(true);
      expect(lastControl).not.toBe(project);
      await user.tab();
      expect(project).toHaveFocus();
      await user.tab();
      expect(details.getByRole("button", { name: "标记完成" })).toHaveFocus();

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

    // Admin sees the invite code on the team page.
    const { rerender } = render(
      <ToastProvider>
        <TeamPageFixture
          initialSection="general"
          user={ADMIN_USER}
          workspace={ADMIN_WORKSPACE}
          members={MEMBERS}
          onWorkspaceUpdated={noop}
          onLeftWorkspace={noop}
          onMembersChanged={asyncNoop}
        />
      </ToastProvider>,
    );
    expect(screen.getByTestId("workspace-invite-code")).toHaveTextContent(
      "NEXTTODO99",
    );
    await user.click(screen.getByRole("button", { name: "复制邀请链接" }));
    expect(await navigator.clipboard.readText()).toBe(`${window.location.origin}/#/invite/NEXTTODO99`);
    for (const name of ["重新生成邀请码", "退出"]) {
      const trigger = screen.getByRole("button", { name });
      await user.click(trigger);
      const dialog = screen.getByRole("alertdialog");
      expect(dialog).toHaveTextContent(name === "退出" ? "取消指派" : "立即失效");
      expect(within(dialog).getByRole("button", { name: "取消" })).toHaveFocus();
      await user.keyboard("{Escape}");
      expect(trigger).toHaveFocus();
      expect(noop).not.toHaveBeenCalled();
    }
    await user.click(screen.getByRole("button", { name: "成员 (2)" }));
    expect(
      screen.getByRole("button", { name: "移除 Alex Rivera" }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: "移除 Maya Lin" })).toBeEnabled();

    // Member does NOT see invite code
    rerender(
      <ToastProvider>
        <TeamPageFixture
          initialSection="general"
          user={MEMBER_USER}
          workspace={MEMBER_WORKSPACE}
          members={MEMBERS}
          onWorkspaceUpdated={noop}
          onLeftWorkspace={noop}
          onMembersChanged={asyncNoop}
        />
      </ToastProvider>,
    );
    expect(
      screen.queryByRole("button", { name: /^移除 / }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "工作区设置" }));
    expect(
      screen.queryByTestId("workspace-invite-code"),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "复制邀请链接" })).not.toBeInTheDocument();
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
        <TeamPageFixture
          initialSection="members"
          user={ADMIN_USER}
          workspace={ADMIN_WORKSPACE}
          members={MEMBERS}
          onWorkspaceUpdated={vi.fn()}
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

  it("opens the first-class Dashboard, syncs TaskInspector mutations and freshness, preserves focus on refresh, and cycles theme mode from Sidebar", async () => {
    const user = userEvent.setup();
    const freshDue = "2026-01-05T10:00:00Z";
    const staleListTask: TaskDto = {
      ...RECURRING_TASK,
      id: "t-sync-1",
      title: "Old task title",
      dueAt: freshDue,
    };
    let serverTasks: TaskDto[] = [
      {
        ...RECURRING_TASK,
        id: "t-sync-1",
        title: "Fresh dashboard title",
        dueAt: freshDue,
      },
      {
        ...RECURRING_TASK,
        id: "t-sync-2",
        title: "Team dashboard risk",
        assigneeId: MEMBER_USER.id,
        assignee: {
          userId: MEMBER_USER.id,
          displayName: MEMBER_USER.displayName,
          avatarColor: MEMBER_USER.avatarColor,
          email: MEMBER_USER.email,
        },
        dueAt: freshDue,
      },
    ];
    let dashboardListRequests = 0;
    let deferNextDashboardRefresh = false;
    let resolveDeferredRefresh: ((res: Response) => void) | null = null;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const { pathname, searchParams } = new URL(String(input), window.location.origin);
      const method = init?.method ?? "GET";
      if (pathname.endsWith("/summary")) return okJson(SUMMARY);
      if (pathname.endsWith("/projects")) return okJson({ items: PROJECTS });
      if (pathname.endsWith("/tags")) return okJson({ items: TAGS });
      if (pathname.endsWith("/members")) return okJson({ items: MEMBERS });
      if (pathname.endsWith("/tasks") && method === "GET") {
        if (searchParams.get("includeArchived") === "true") {
          dashboardListRequests += 1;
          if (deferNextDashboardRefresh) {
            deferNextDashboardRefresh = false;
            return new Promise<Response>((resolve) => {
              resolveDeferredRefresh = resolve;
            });
          }
          return okJson({ items: serverTasks });
        }
        return okJson({ items: [staleListTask] });
      }
      if (pathname.includes("/tasks/") && method === "PATCH") {
        const taskId = pathname.split("/").at(-1)!;
        const patch = JSON.parse(String(init?.body ?? "{}")) as Partial<TaskDto>;
        serverTasks = serverTasks.map((item) =>
          item.id === taskId ? { ...item, ...patch } : item,
        );
        const updated = serverTasks.find((item) => item.id === taskId)!;
        return okJson({ task: updated, spawnedRecurringTask: null });
      }
      if (pathname.includes("/tasks/") && method === "DELETE") {
        const taskId = pathname.split("/").at(-1)!;
        serverTasks = serverTasks.filter((item) => item.id !== taskId);
        return new Response(null, { status: 204 });
      }
      return okJson({ items: [], unreadCount: 0 });
    });

    const onUpdatePreferences = vi.fn();
    render(
      <ThemeProvider>
        <ToastProvider>
          <WorkspaceShell
            user={{ ...ADMIN_USER, themeMode: "light" }}
            workspaces={[ADMIN_WORKSPACE]}
            activeWorkspace={ADMIN_WORKSPACE}
            onSelectWorkspace={vi.fn()}
            onWorkspaceUpdated={vi.fn()}
            onWorkspaceCreatedOrJoined={vi.fn()}
            onLeftWorkspace={vi.fn()}
            onLogout={vi.fn()}
            onUpdatePreferences={onUpdatePreferences}
          />
        </ToastProvider>
      </ThemeProvider>,
    );

    // Regular list view initially loads stale title for t-sync-1
    expect(await screen.findByText("Old task title")).toBeVisible();

    // 1. Sidebar bottom theme cycle button cycles theme mode and notifies preference updater
    const themeToggle = screen.getByRole("button", { name: /切换显示模式/ });
    await user.click(themeToggle);
    expect(onUpdatePreferences).toHaveBeenCalledWith(
      expect.objectContaining({ themeMode: expect.any(String) }),
    );

    // 2. Sidebar first-class Dashboard entry opens inline WorkDashboard and hides list filters / tools
    const dashboardNavBtn = screen.getByRole("button", { name: "工作台" });
    await user.click(dashboardNavBtn);
    expect(await screen.findByRole("heading", { name: "工作台" })).toBeVisible();
    expect(await screen.findByText("本周完成")).toBeVisible();
    expect(screen.queryByRole("combobox", { name: "按状态筛选" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "新建任务" })).toBeVisible();

    // Switch scope to Team and period to 30 days to verify mutations preserve Dashboard UI state
    await user.click(screen.getByRole("button", { name: "团队" }));
    await user.click(screen.getByRole("button", { name: "近 30 天" }));
    expect(screen.getByRole("button", { name: "团队" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "近 30 天" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /Team dashboard risk/ })).toBeVisible();

    // 3. Same-ID freshness: clicking fresh Dashboard task opens TaskInspector with fresh title (NOT stale list title)
    await user.click(await screen.findByRole("button", { name: /Fresh dashboard title/ }));
    const inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    const titleBox = inspector.getByRole("textbox", { name: "任务标题" });
    expect(titleBox).toHaveValue("Fresh dashboard title");

    // 4. Editing title in TaskInspector triggers automatic Dashboard reload while preserving scope & period
    const requestsBeforeEdit = dashboardListRequests;
    await user.clear(titleBox);
    await user.type(titleBox, "Edited from inspector{Enter}");
    await waitFor(() => expect(dashboardListRequests).toBeGreaterThan(requestsBeforeEdit));
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));

    expect(await screen.findByRole("button", { name: /Edited from inspector/ })).toBeVisible();
    expect(screen.getByRole("button", { name: "团队" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "近 30 天" })).toHaveAttribute("aria-pressed", "true");

    // 5. Deleting a task from TaskInspector while on Dashboard reloads Dashboard and removes it from lists
    const requestsBeforeDelete = dashboardListRequests;
    await user.click(screen.getByRole("button", { name: /Edited from inspector/ }));
    const deleteInspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    await user.click(deleteInspector.getByRole("button", { name: /的更多操作$/ }));
    await user.click(await screen.findByRole("menuitem", { name: "删除任务" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "确认删除" }));

    await waitFor(() => expect(dashboardListRequests).toBeGreaterThan(requestsBeforeDelete));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /Edited from inspector/ })).not.toBeInTheDocument(),
    );
    expect(screen.getByRole("button", { name: /Team dashboard risk/ })).toBeVisible();

    // 6. Manual Refresh keeps the Refresh button mounted in-place and retains keyboard focus
    deferNextDashboardRefresh = true;
    resolveDeferredRefresh = null;
    const refreshBtn = screen.getByRole("button", { name: "刷新统计" });
    refreshBtn.focus();
    expect(refreshBtn).toHaveFocus();
    await user.click(refreshBtn);
    await waitFor(() => expect(resolveDeferredRefresh).not.toBeNull());
    const finishRefresh = resolveDeferredRefresh!;
    resolveDeferredRefresh = null;

    // Still mounted & focused while refreshing with aria-busy="true"
    expect(screen.getByRole("button", { name: "刷新统计" })).toBe(refreshBtn);
    expect(refreshBtn).toHaveFocus();
    expect(refreshBtn.closest('[aria-busy="true"]')).not.toBeNull();

    await act(async () => {
      finishRefresh(okJson({ items: serverTasks }));
    });
    await waitFor(() => expect(refreshBtn.closest('[aria-busy="true"]')).toBeNull());
    expect(screen.getByRole("button", { name: "刷新统计" })).toBe(refreshBtn);
    expect(refreshBtn).toHaveFocus();

    // 7. CommandPalette hides view-mode toggle while on Dashboard and supports navigating back to Dashboard
    await user.keyboard("{Control>}k{/Control}");
    const paletteOnDashboard = await screen.findByRole("dialog", { name: "命令面板" });
    expect(
      within(paletteOnDashboard).queryByRole("option", { name: /切换为(看板|列表)视图/ }),
    ).not.toBeInTheDocument();
    await user.click(within(paletteOnDashboard).getByRole("option", { name: "前往收件箱" }));
    expect(await screen.findByRole("heading", { name: "收件箱" })).toBeVisible();

    await user.keyboard("{Control>}k{/Control}");
    const paletteFromInbox = await screen.findByRole("dialog", { name: "命令面板" });
    await user.click(within(paletteFromInbox).getByRole("option", { name: "前往工作台" }));
    expect(await screen.findByRole("heading", { name: "工作台" })).toBeVisible();
  });

  it("keeps WorkDashboard and TaskInspector consistent across in-flight refresh, out-of-order patches, and failed rollback without clobbering newer selections", async () => {
    const user = userEvent.setup();
    const dueIso = "2026-01-05T10:00:00Z";
    const taskA: TaskDto = {
      ...RECURRING_TASK,
      id: "t-race-a",
      title: "Alpha Original",
      dueAt: dueIso,
    };
    const taskB: TaskDto = {
      ...RECURRING_TASK,
      id: "t-race-b",
      title: "Beta Stable",
      dueAt: dueIso,
    };

    let serverTasks: TaskDto[] = [taskA, taskB];
    let holdNextDashboardFetch = false;
    const pendingDashboardResolvers: Array<(res: Response) => void> = [];
    let holdNextPatches = 0;
    const pendingPatchResolvers: Array<{
      patch: Partial<TaskDto>;
      resolve: (res: Response) => void;
    }> = [];
    let holdNextDelete = false;
    let resolvePendingDelete: ((res: Response) => void) | null = null;
    let holdNextFailPatch = false;
    let resolveFailPatch: ((res: Response) => void) | null = null;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const { pathname, searchParams } = new URL(String(input), window.location.origin);
      const method = init?.method ?? "GET";
      if (pathname.endsWith("/summary")) return okJson(SUMMARY);
      if (pathname.endsWith("/projects")) return okJson({ items: PROJECTS });
      if (pathname.endsWith("/tags")) return okJson({ items: TAGS });
      if (pathname.endsWith("/members")) return okJson({ items: MEMBERS });
      if (pathname.endsWith("/tasks") && method === "GET") {
        if (searchParams.get("includeArchived") === "true" && holdNextDashboardFetch) {
          holdNextDashboardFetch = false;
          return new Promise<Response>((resolve) => {
            pendingDashboardResolvers.push(resolve);
          });
        }
        return okJson({ items: serverTasks });
      }
      if (pathname.includes("/tasks/") && method === "PATCH") {
        const taskId = pathname.split("/").at(-1)!;
        const patch = JSON.parse(String(init?.body ?? "{}")) as Partial<TaskDto>;
        if (holdNextFailPatch) {
          holdNextFailPatch = false;
          return new Promise<Response>((resolve) => {
            resolveFailPatch = resolve;
          });
        }
        if (holdNextPatches > 0) {
          holdNextPatches -= 1;
          return new Promise<Response>((resolve) => {
            pendingPatchResolvers.push({ patch, resolve });
          });
        }
        serverTasks = serverTasks.map((item) =>
          item.id === taskId ? { ...item, ...patch } : item,
        );
        const updated = serverTasks.find((item) => item.id === taskId)!;
        return okJson({ task: updated, spawnedRecurringTask: null });
      }
      if (pathname.includes("/tasks/") && method === "DELETE") {
        const taskId = pathname.split("/").at(-1)!;
        if (holdNextDelete) {
          holdNextDelete = false;
          return new Promise<Response>((resolve) => {
            resolvePendingDelete = resolve;
          });
        }
        serverTasks = serverTasks.filter((item) => item.id !== taskId);
        return new Response(null, { status: 204 });
      }
      return okJson({ items: [], unreadCount: 0 });
    });

    render(
      <ThemeProvider>
        <ToastProvider>
          <WorkspaceShell
            user={{ ...ADMIN_USER, themeMode: "light" }}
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

    await user.click(await screen.findByRole("button", { name: "工作台" }));
    expect(await screen.findByRole("button", { name: /Alpha Original/ })).toBeVisible();
    expect(screen.getByRole("button", { name: /Beta Stable/ })).toBeVisible();

    // 1. Save new title, close inspector, and reopen BEFORE background dashboard refresh resolves
    holdNextDashboardFetch = true;
    await user.click(screen.getByRole("button", { name: /Alpha Original/ }));
    let inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    let titleBox = inspector.getByRole("textbox", { name: "任务标题" });
    await user.clear(titleBox);
    await user.type(titleBox, "Alpha Renamed{Enter}");
    await waitFor(() => expect(pendingDashboardResolvers.length).toBe(1));
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));

    // Dashboard already renders renamed title while background refresh is still pending
    const renamedDashboardBtn = await screen.findByRole("button", { name: /Alpha Renamed/ });
    await user.click(renamedDashboardBtn);
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(inspector.getByRole("textbox", { name: "任务标题" })).toHaveValue("Alpha Renamed");

    // Flush deferred dashboard refresh
    await act(async () => {
      pendingDashboardResolvers.shift()!(okJson({ items: serverTasks }));
    });
    expect(inspector.getByRole("textbox", { name: "任务标题" })).toHaveValue("Alpha Renamed");

    // 2. Concurrent patches A1 then A2 where A1 resolves LAST -> both Dashboard & Inspector stay on A2
    holdNextPatches = 2;
    titleBox = inspector.getByRole("textbox", { name: "任务标题" });
    await user.clear(titleBox);
    await user.type(titleBox, "Alpha A1{Enter}");
    await user.clear(titleBox);
    await user.type(titleBox, "Alpha A2{Enter}");
    await waitFor(() => expect(pendingPatchResolvers.length).toBe(2));

    const [firstReq, secondReq] = pendingPatchResolvers.splice(0, 2);
    const updatedA2: TaskDto = { ...taskA, title: "Alpha A2" };
    const staleA1: TaskDto = { ...taskA, title: "Alpha A1" };
    serverTasks = serverTasks.map((item) => (item.id === taskA.id ? updatedA2 : item));

    // Resolve A2 first, then delayed A1 last
    await act(async () => {
      secondReq.resolve(okJson({ task: updatedA2, spawnedRecurringTask: null }));
    });
    await act(async () => {
      firstReq.resolve(okJson({ task: staleA1, spawnedRecurringTask: null }));
    });

    await waitFor(() =>
      expect(inspector.getByRole("textbox", { name: "任务标题" })).toHaveValue("Alpha A2"),
    );
    expect(screen.getByRole("button", { name: /Alpha A2/ })).toBeVisible();
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));

    // 3. Failed delete of A after user opens B keeps B open in Inspector (never snaps back to A)
    holdNextDelete = true;
    resolvePendingDelete = null;
    await user.click(screen.getByRole("button", { name: /Alpha A2/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    await user.click(inspector.getByRole("button", { name: /的更多操作$/ }));
    await user.click(await screen.findByRole("menuitem", { name: "删除任务" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "确认删除" }));
    await waitFor(() => expect(resolvePendingDelete).not.toBeNull());

    // While delete A is in flight, A is already removed from Dashboard; user opens Task B
    expect(screen.queryByRole("button", { name: /Alpha A2/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Beta Stable/ }));
    const inspectorB = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(inspectorB.getByRole("textbox", { name: "任务标题" })).toHaveValue("Beta Stable");

    // Reject delete A -> Inspector stays on Task B, and once closed A is visible again in Dashboard
    const failDelete = resolvePendingDelete!;
    resolvePendingDelete = null;
    await act(async () => {
      failDelete(new Response(JSON.stringify({ error: { code: "SERVER_ERROR", message: "Delete failed" } }), { status: 500, headers: { "Content-Type": "application/json" } }));
    });
    expect(await screen.findByText("无法删除任务")).toBeVisible();
    expect(
      within(screen.getByRole("dialog", { name: "任务详情面板" })).getByRole("textbox", { name: "任务标题" }),
    ).toHaveValue("Beta Stable");
    await user.click(
      within(screen.getByRole("dialog", { name: "任务详情面板" })).getByRole("button", { name: "关闭详情面板" }),
    );
    expect(await screen.findByRole("button", { name: /Alpha A2/ })).toBeVisible();

    // 4. Failed patch of A after user opens B keeps B open and intact in Inspector
    holdNextFailPatch = true;
    resolveFailPatch = null;
    await user.click(screen.getByRole("button", { name: /Alpha A2/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    titleBox = inspector.getByRole("textbox", { name: "任务标题" });
    await user.clear(titleBox);
    await user.type(titleBox, "Alpha Broken Edit{Enter}");
    await waitFor(() => expect(resolveFailPatch).not.toBeNull());

    // Close A and open B before A's edit fails
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    await user.click(screen.getByRole("button", { name: /Beta Stable/ }));
    expect(
      within(await screen.findByRole("dialog", { name: "任务详情面板" })).getByRole("textbox", { name: "任务标题" }),
    ).toHaveValue("Beta Stable");

    const rejectEdit = resolveFailPatch!;
    resolveFailPatch = null;
    await act(async () => {
      rejectEdit(new Response(JSON.stringify({ error: { code: "SERVER_ERROR", message: "Patch failed" } }), { status: 500, headers: { "Content-Type": "application/json" } }));
    });
    expect(await screen.findByText("无法更新任务")).toBeVisible();
    expect(
      within(screen.getByRole("dialog", { name: "任务详情面板" })).getByRole("textbox", { name: "任务标题" }),
    ).toHaveValue("Beta Stable");
    await user.click(
      within(screen.getByRole("dialog", { name: "任务详情面板" })).getByRole("button", { name: "关闭详情面板" }),
    );
    expect(await screen.findByRole("button", { name: /Alpha A2/ })).toBeVisible();

    // 5. Deleting A while background dashboard refresh is pending immediately removes A so it cannot be reopened
    holdNextDashboardFetch = true;
    await user.click(screen.getByRole("button", { name: /Alpha A2/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    await user.click(inspector.getByRole("button", { name: /的更多操作$/ }));
    await user.click(await screen.findByRole("menuitem", { name: "删除任务" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "确认删除" }));
    await waitFor(() => expect(pendingDashboardResolvers.length).toBe(1));
    expect(screen.queryByRole("button", { name: /Alpha A2/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "任务详情面板" })).not.toBeInTheDocument();

    await act(async () => {
      pendingDashboardResolvers.shift()!(okJson({ items: serverTasks }));
    });
    expect(screen.queryByRole("button", { name: /Alpha A2/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Beta Stable/ })).toBeVisible();
  }, 15_000);

  it("reverts overlapping double-failing patches in either failure order without leaving stale overlays", async () => {
    const user = userEvent.setup();
    const dueIso = "2026-01-05T10:00:00Z";
    const taskA: TaskDto = {
      ...RECURRING_TASK,
      id: "t-double-fail",
      title: "Alpha Original",
      dueAt: dueIso,
    };
    const pendingPatches: Array<(res: Response) => void> = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const { pathname } = new URL(String(input), window.location.origin);
      const method = init?.method ?? "GET";
      if (pathname.endsWith("/summary")) return okJson(SUMMARY);
      if (pathname.endsWith("/projects")) return okJson({ items: PROJECTS });
      if (pathname.endsWith("/tags")) return okJson({ items: TAGS });
      if (pathname.endsWith("/members")) return okJson({ items: MEMBERS });
      if (pathname.endsWith("/tasks") && method === "GET") {
        return okJson({ items: [taskA] });
      }
      if (pathname.includes("/tasks/") && method === "PATCH") {
        return new Promise<Response>((resolve) => {
          pendingPatches.push(resolve);
        });
      }
      return okJson({ items: [], unreadCount: 0 });
    });

    render(
      <ThemeProvider>
        <ToastProvider>
          <WorkspaceShell
            user={{ ...ADMIN_USER, themeMode: "light" }}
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

    await user.click(await screen.findByRole("button", { name: "工作台" }));
    expect(await screen.findByRole("button", { name: /Alpha Original/ })).toBeVisible();

    // Order 1: A1 fails first, A2 fails second -> both Dashboard & Inspector revert to Alpha Original (no zombie A1)
    await user.click(screen.getByRole("button", { name: /Alpha Original/ }));
    let inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    let titleBox = inspector.getByRole("textbox", { name: "任务标题" });
    await user.clear(titleBox);
    await user.type(titleBox, "Alpha A1{Enter}");
    await user.clear(titleBox);
    await user.type(titleBox, "Alpha A2{Enter}");
    await waitFor(() => expect(pendingPatches.length).toBe(2));

    const [a1FailFirst, a2FailSecond] = pendingPatches.splice(0, 2);
    await act(async () => {
      a1FailFirst(new Response(JSON.stringify({ error: { code: "SERVER_ERROR", message: "A1 failed" } }), { status: 500, headers: { "Content-Type": "application/json" } }));
    });
    await act(async () => {
      a2FailSecond(new Response(JSON.stringify({ error: { code: "SERVER_ERROR", message: "A2 failed" } }), { status: 500, headers: { "Content-Type": "application/json" } }));
    });
    await waitFor(() =>
      expect(inspector.getByRole("textbox", { name: "任务标题" })).toHaveValue("Alpha Original"),
    );
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    expect(await screen.findByRole("button", { name: /Alpha Original/ })).toBeVisible();
    expect(screen.queryByRole("button", { name: /Alpha A1/ })).not.toBeInTheDocument();

    // Order 2: A2 fails first, A1 fails second -> both Dashboard & Inspector revert to Alpha Original
    await user.click(screen.getByRole("button", { name: /Alpha Original/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    titleBox = inspector.getByRole("textbox", { name: "任务标题" });
    await user.clear(titleBox);
    await user.type(titleBox, "Alpha B1{Enter}");
    await user.clear(titleBox);
    await user.type(titleBox, "Alpha B2{Enter}");
    await waitFor(() => expect(pendingPatches.length).toBe(2));

    const [b1FailSecond, b2FailFirst] = pendingPatches.splice(0, 2);
    await act(async () => {
      b2FailFirst(new Response(JSON.stringify({ error: { code: "SERVER_ERROR", message: "B2 failed" } }), { status: 500, headers: { "Content-Type": "application/json" } }));
    });
    await act(async () => {
      b1FailSecond(new Response(JSON.stringify({ error: { code: "SERVER_ERROR", message: "B1 failed" } }), { status: 500, headers: { "Content-Type": "application/json" } }));
    });
    await waitFor(() =>
      expect(inspector.getByRole("textbox", { name: "任务标题" })).toHaveValue("Alpha Original"),
    );
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    expect(await screen.findByRole("button", { name: /Alpha Original/ })).toBeVisible();
    expect(screen.queryByRole("button", { name: /Alpha B1/ })).not.toBeInTheDocument();

    // Switching away to Inbox and back to Dashboard + reopening Inspector still reflects Alpha Original
    await user.click(screen.getByRole("button", { name: /^收件箱/ }));
    expect(await screen.findByRole("heading", { name: "收件箱" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "工作台" }));
    await user.click(await screen.findByRole("button", { name: /Alpha Original/ }));
    expect(
      within(await screen.findByRole("dialog", { name: "任务详情面板" })).getByRole("textbox", { name: "任务标题" }),
    ).toHaveValue("Alpha Original");
  }, 15_000);

  it("handles mixed overlapping mutations, baseline refresh pruning, stale detail GET rejection, and list edit+delete double failure cleanly", async () => {
    const user = userEvent.setup();
    const dueIso = "2026-01-05T10:00:00Z";
    const initialTask: TaskDto = {
      ...RECURRING_TASK,
      id: "t-mixed-sync",
      title: "Original X",
      dueAt: dueIso,
      subtasks: [],
    };
    let serverTask: TaskDto = { ...initialTask };
    let holdPatches = 0;
    const pendingPatches: Array<{ patch: Partial<TaskDto>; resolve: (res: Response) => void }> = [];
    let holdSubtaskCreates = 0;
    const pendingSubtaskCreates: Array<{ title: string; resolve: (res: Response) => void }> = [];
    let holdDetailGets = 0;
    const pendingDetailGets: Array<(res: Response) => void> = [];
    let holdDelete = false;
    let resolveDelete: ((res: Response) => void) | null = null;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const { pathname } = new URL(String(input), window.location.origin);
      const method = init?.method ?? "GET";
      if (pathname.endsWith("/summary")) return okJson(SUMMARY);
      if (pathname.endsWith("/projects")) return okJson({ items: PROJECTS });
      if (pathname.endsWith("/tags")) return okJson({ items: TAGS });
      if (pathname.endsWith("/members")) return okJson({ items: MEMBERS });
      if (pathname.endsWith("/tasks") && method === "GET") {
        return okJson({ items: [serverTask] });
      }
      if (pathname.endsWith(`/tasks/${initialTask.id}`) && method === "GET") {
        if (holdDetailGets > 0) {
          holdDetailGets -= 1;
          return new Promise<Response>((resolve) => {
            pendingDetailGets.push(resolve);
          });
        }
        return okJson(serverTask);
      }
      if (pathname.endsWith(`/tasks/${initialTask.id}/subtasks`) && method === "POST") {
        const body = JSON.parse(String(init?.body ?? "{}")) as { title: string };
        if (holdSubtaskCreates > 0) {
          holdSubtaskCreates -= 1;
          return new Promise<Response>((resolve) => {
            pendingSubtaskCreates.push({ title: body.title, resolve });
          });
        }
        const created = {
          id: `st-${Date.now()}`,
          taskId: initialTask.id,
          title: body.title,
          isCompleted: false,
          position: serverTask.subtasks.length,
          createdAt: "2026-01-05T10:00:00Z",
        };
        serverTask = { ...serverTask, subtasks: [...serverTask.subtasks, created] };
        return okJson(created);
      }
      if (pathname.endsWith(`/tasks/${initialTask.id}`) && method === "PATCH") {
        const patch = JSON.parse(String(init?.body ?? "{}")) as Partial<TaskDto>;
        if (holdPatches > 0) {
          holdPatches -= 1;
          return new Promise<Response>((resolve) => {
            pendingPatches.push({ patch, resolve });
          });
        }
        serverTask = { ...serverTask, ...patch };
        return okJson({ task: serverTask, spawnedRecurringTask: null });
      }
      if (pathname.endsWith(`/tasks/${initialTask.id}`) && method === "DELETE") {
        if (holdDelete) {
          holdDelete = false;
          return new Promise<Response>((resolve) => {
            resolveDelete = resolve;
          });
        }
        return new Response(null, { status: 204 });
      }
      return okJson({ items: [], unreadCount: 0 });
    });

    render(
      <ThemeProvider>
        <ToastProvider>
          <WorkspaceShell
            user={{ ...ADMIN_USER, themeMode: "light" }}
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

    await user.click(await screen.findByRole("button", { name: "工作台" }));
    await user.click(await screen.findByRole("button", { name: /Original X/ }));
    let inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));

    // 1. B1: Mixed double failure (PATCH title fails first, POST subtask fails second) reverts cleanly to Original X
    holdPatches = 1;
    holdSubtaskCreates = 1;
    const titleBox = inspector.getByRole("textbox", { name: "任务标题" });
    await user.clear(titleBox);
    await user.type(titleBox, "Draft X{Enter}");
    const subtaskInput = inspector.getByPlaceholderText("添加子任务...");
    await user.type(subtaskInput, "Fail Sub{Enter}");
    await waitFor(() => expect(pendingPatches.length).toBe(1));
    await waitFor(() => expect(pendingSubtaskCreates.length).toBe(1));

    await act(async () => {
      pendingPatches.shift()!.resolve(
        new Response(JSON.stringify({ error: { code: "SERVER_ERROR", message: "Patch fail" } }), { status: 500, headers: { "Content-Type": "application/json" } }),
      );
    });
    await act(async () => {
      pendingSubtaskCreates.shift()!.resolve(
        new Response(JSON.stringify({ error: { code: "SERVER_ERROR", message: "Subtask fail" } }), { status: 500, headers: { "Content-Type": "application/json" } }),
      );
    });
    await waitFor(() => expect(titleBox).toHaveValue("Original X"));

    // 2. I1: PATCH title fails while concurrent POST subtask succeeds -> keeps confirmed subtask, reverts failed title to Original X
    holdPatches = 1;
    holdSubtaskCreates = 1;
    await user.clear(titleBox);
    await user.type(titleBox, "Draft Y{Enter}");
    await user.type(subtaskInput, "Confirmed Sub{Enter}");
    await waitFor(() => expect(pendingPatches.length).toBe(1));
    await waitFor(() => expect(pendingSubtaskCreates.length).toBe(1));

    const createdSub = {
      id: "st-confirmed-1",
      taskId: initialTask.id,
      title: "Confirmed Sub",
      isCompleted: false,
      position: 0,
      createdAt: "2026-01-05T10:00:00Z",
    };
    serverTask = { ...serverTask, subtasks: [createdSub] };
    await act(async () => {
      pendingSubtaskCreates.shift()!.resolve(okJson(createdSub));
    });
    await act(async () => {
      pendingPatches.shift()!.resolve(
        new Response(JSON.stringify({ error: { code: "SERVER_ERROR", message: "Title Y failed" } }), { status: 500, headers: { "Content-Type": "application/json" } }),
      );
    });
    await waitFor(() => expect(titleBox).toHaveValue("Original X"));
    expect(inspector.getByText("Confirmed Sub")).toBeVisible();

    // 3a. B2 (isolated, N1): Immediately after A1 ("Edit A") ok + A2 ("Edit B") fail rollback,
    //     a direct Dashboard manual refresh (without any intermediate edit!) must adopt "Third party X"
    holdPatches = 2;
    await user.clear(titleBox);
    await user.type(titleBox, "Edit A{Enter}");
    await user.clear(titleBox);
    await user.type(titleBox, "Edit B{Enter}");
    await waitFor(() => expect(pendingPatches.length).toBe(2));

    const [editA, editB] = pendingPatches.splice(0, 2);
    serverTask = { ...serverTask, title: "Edit A" };
    await act(async () => {
      editA.resolve(okJson({ task: serverTask, spawnedRecurringTask: null }));
    });
    await act(async () => {
      editB.resolve(
        new Response(JSON.stringify({ error: { code: "SERVER_ERROR", message: "Edit B failed" } }), { status: 500, headers: { "Content-Type": "application/json" } }),
      );
    });
    await waitFor(() => expect(titleBox).toHaveValue("Edit A"));
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    serverTask = { ...serverTask, title: "Third party X" };
    await user.click(screen.getByRole("button", { name: "刷新统计" }));
    expect(await screen.findByRole("button", { name: /Third party X/ })).toBeVisible();

    // 3b. I2: A1 ok + A2 fail triggers delayed detail GET; A3 ("Edit C") commits before delayed GET returns -> stays on "Edit C"
    await user.click(screen.getByRole("button", { name: /Third party X/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    const titleBox2 = inspector.getByRole("textbox", { name: "任务标题" });
    holdPatches = 2;
    holdDetailGets = 1;
    await user.clear(titleBox2);
    await user.type(titleBox2, "Edit A2{Enter}");
    await user.clear(titleBox2);
    await user.type(titleBox2, "Edit B2{Enter}");
    await waitFor(() => expect(pendingPatches.length).toBe(2));

    const [editA2, editB2] = pendingPatches.splice(0, 2);
    serverTask = { ...serverTask, title: "Edit A2" };
    await act(async () => {
      editA2.resolve(okJson({ task: serverTask, spawnedRecurringTask: null }));
    });
    await act(async () => {
      editB2.resolve(
        new Response(JSON.stringify({ error: { code: "SERVER_ERROR", message: "Edit B2 failed" } }), { status: 500, headers: { "Content-Type": "application/json" } }),
      );
    });
    await waitFor(() => expect(titleBox2).toHaveValue("Edit A2"));
    await waitFor(() => expect(pendingDetailGets.length).toBe(1));

    await user.clear(titleBox2);
    await user.type(titleBox2, "Edit C{Enter}");
    await waitFor(() => expect(titleBox2).toHaveValue("Edit C"));

    const staleDetailTask = { ...serverTask, title: "Edit A2" };
    await act(async () => {
      pendingDetailGets.shift()!(okJson(staleDetailTask));
    });
    expect(titleBox2).toHaveValue("Edit C");
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    serverTask = { ...serverTask, title: "Third party X" };
    await user.click(screen.getByRole("button", { name: "刷新统计" }));
    expect(await screen.findByRole("button", { name: /Third party X/ })).toBeVisible();

    // 4. I3: In List view, edit title then immediately delete, both fail -> reverts to "Third party X" (NOT failed draft)
    await user.click(screen.getByRole("button", { name: /^收件箱/ }));
    expect(await screen.findByText("Third party X")).toBeVisible();
    await user.click(screen.getByText("Third party X"));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    const listTitleBox = inspector.getByRole("textbox", { name: "任务标题" });

    holdPatches = 1;
    holdDelete = true;
    resolveDelete = null;
    await user.clear(listTitleBox);
    await user.type(listTitleBox, "Failed List Draft{Enter}");
    await waitFor(() => expect(pendingPatches.length).toBe(1));

    await user.click(inspector.getByRole("button", { name: /的更多操作$/ }));
    await user.click(await screen.findByRole("menuitem", { name: "删除任务" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "确认删除" }));
    await waitFor(() => expect(resolveDelete).not.toBeNull());

    await act(async () => {
      pendingPatches.shift()!.resolve(
        new Response(JSON.stringify({ error: { code: "SERVER_ERROR", message: "List patch fail" } }), { status: 500, headers: { "Content-Type": "application/json" } }),
      );
    });
    const failListDelete = resolveDelete!;
    resolveDelete = null;
    await act(async () => {
      failListDelete(
        new Response(JSON.stringify({ error: { code: "SERVER_ERROR", message: "List delete fail" } }), { status: 500, headers: { "Content-Type": "application/json" } }),
      );
    });

    const restoredInspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(restoredInspector.getByRole("textbox", { name: "任务标题" })).toHaveValue("Third party X");
  }, 20_000);

  it("guards deleted tasks against late subtask POST, merges concurrent parent+subtask successes cleanly, rejects stale detail GET after subtask confirmation, preserves completion effects with overlapping subtask, and skips delete-fail reopen after view switch", async () => {
    const user = userEvent.setup();
    const dueIso = "2026-01-05T10:00:00Z";
    const baseTask: TaskDto = {
      ...RECURRING_TASK,
      id: "t-r5-sync",
      title: "Base R5",
      dueAt: dueIso,
      subtasks: [],
    };
    let serverTasks: TaskDto[] = [{ ...baseTask }];
    let holdPatches = 0;
    const pendingPatches: Array<{ patch: Partial<TaskDto>; resolve: (res: Response) => void }> = [];
    let holdSubtasks = 0;
    const pendingSubtasks: Array<{ title: string; resolve: (res: Response) => void }> = [];
    let holdDetailGets = 0;
    const pendingDetailGets: Array<(res: Response) => void> = [];
    let holdDeletes = 0;
    const pendingDeletes: Array<(res: Response) => void> = [];
    let failNextDashboardGet = false;
    let inboxListGets = 0;
    let summaryGets = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const { pathname, searchParams } = new URL(String(input), window.location.origin);
      const method = init?.method ?? "GET";
      if (pathname.endsWith("/summary")) {
        summaryGets += 1;
        return okJson(SUMMARY);
      }
      if (pathname.endsWith("/projects")) return okJson({ items: PROJECTS });
      if (pathname.endsWith("/tags")) return okJson({ items: TAGS });
      if (pathname.endsWith("/members")) return okJson({ items: MEMBERS });
      if (pathname.endsWith("/tasks") && method === "GET") {
        const isDashboard = searchParams.get("includeArchived") === "true";
        if (isDashboard) {
          if (failNextDashboardGet) {
            failNextDashboardGet = false;
            return new Response(JSON.stringify({ error: { code: "SERVER_ERROR", message: "Refresh fail" } }), { status: 500, headers: { "Content-Type": "application/json" } });
          }
          return okJson({ items: serverTasks });
        }
        inboxListGets += 1;
        return okJson({ items: serverTasks.filter((t) => t.status !== "done") });
      }
      if (pathname.endsWith(`/tasks/${baseTask.id}`) && method === "GET") {
        if (holdDetailGets > 0) {
          holdDetailGets -= 1;
          return new Promise<Response>((resolve) => {
            pendingDetailGets.push(resolve);
          });
        }
        return okJson(serverTasks[0]);
      }
      if (pathname.endsWith("/subtasks") && method === "POST") {
        const body = JSON.parse(String(init?.body ?? "{}")) as { title: string };
        const taskId = pathname.split("/").at(-2)!;
        if (holdSubtasks > 0) {
          holdSubtasks -= 1;
          return new Promise<Response>((resolve) => {
            pendingSubtasks.push({ title: body.title, resolve });
          });
        }
        const target = serverTasks.find((t) => t.id === taskId)!;
        const created = {
          id: `st-auto-${Date.now()}`,
          taskId,
          title: body.title,
          isCompleted: false,
          position: target.subtasks.length,
          createdAt: "2026-01-05T10:00:00Z",
        };
        serverTasks = serverTasks.map((t) =>
          t.id === taskId ? { ...t, subtasks: [...t.subtasks, created] } : t,
        );
        return okJson(created);
      }
      if (pathname.includes("/tasks/") && method === "PATCH") {
        const taskId = pathname.split("/").at(-1)!;
        const patch = JSON.parse(String(init?.body ?? "{}")) as Partial<TaskDto>;
        if (holdPatches > 0) {
          holdPatches -= 1;
          return new Promise<Response>((resolve) => {
            pendingPatches.push({ patch, resolve });
          });
        }
        serverTasks = serverTasks.map((t) =>
          t.id === taskId ? { ...t, ...patch } : t,
        );
        return okJson({
          task: serverTasks.find((t) => t.id === taskId)!,
          spawnedRecurringTask: null,
        });
      }
      if (pathname.endsWith(`/tasks/${baseTask.id}`) && method === "DELETE") {
        if (holdDeletes > 0) {
          holdDeletes -= 1;
          return new Promise<Response>((resolve) => {
            pendingDeletes.push(resolve);
          });
        }
        serverTasks = serverTasks.filter((t) => t.id !== baseTask.id);
        return new Response(null, { status: 204 });
      }
      return okJson({ items: [], unreadCount: 0 });
    });

    render(
      <ThemeProvider>
        <ToastProvider>
          <WorkspaceShell
            user={{ ...ADMIN_USER, themeMode: "light" }}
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

    // 1. I3: Start DELETE in Inbox, switch to Dashboard, then DELETE fails -> must NOT reopen old Inbox task on Dashboard
    expect(await screen.findByText("Base R5")).toBeVisible();
    await user.click(screen.getByText("Base R5"));
    let inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    holdDeletes = 1;
    await user.click(inspector.getByRole("button", { name: /的更多操作$/ }));
    await user.click(await screen.findByRole("menuitem", { name: "删除任务" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "确认删除" }));
    await waitFor(() => expect(pendingDeletes.length).toBe(1));

    await user.click(screen.getByRole("button", { name: "工作台" }));
    expect(await screen.findByRole("heading", { name: "工作台" })).toBeVisible();
    await act(async () => {
      pendingDeletes.shift()!(
        new Response(JSON.stringify({ error: { code: "SERVER_ERROR", message: "Delete failed" } }), { status: 500, headers: { "Content-Type": "application/json" } }),
      );
    });
    expect(await screen.findByRole("button", { name: /Base R5/ })).toBeVisible();
    expect(screen.queryByRole("dialog", { name: "任务详情面板" })).not.toBeInTheDocument();

    // 2. B2 Order 1: Subtask POST succeeds first, earlier parent PATCH snapshot (0 subtasks) returns second -> keeps 1 subtask
    await user.click(screen.getByRole("button", { name: /Base R5/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    const titleBox = inspector.getByRole("textbox", { name: "任务标题" });
    const subtaskInput = inspector.getByPlaceholderText("添加子任务...");
    holdPatches = 1;
    holdSubtasks = 1;
    await user.clear(titleBox);
    await user.type(titleBox, "Parent R5-1{Enter}");
    await user.type(subtaskInput, "Sub One{Enter}");
    await waitFor(() => expect(pendingPatches.length).toBe(1));
    await waitFor(() => expect(pendingSubtasks.length).toBe(1));

    const subOne = {
      id: "st-r5-1",
      taskId: baseTask.id,
      title: "Sub One",
      isCompleted: false,
      position: 0,
      createdAt: "2026-01-05T10:00:00Z",
    };
    const staleParentWithoutSub: TaskDto = { ...serverTasks[0], title: "Parent R5-1", subtasks: [] };
    serverTasks = [{ ...staleParentWithoutSub, subtasks: [subOne] }];

    await act(async () => {
      pendingSubtasks.shift()!.resolve(okJson(subOne));
    });
    await act(async () => {
      pendingPatches.shift()!.resolve(okJson({ task: staleParentWithoutSub, spawnedRecurringTask: null }));
    });
    await waitFor(() => expect(titleBox).toHaveValue("Parent R5-1"));
    expect(inspector.getAllByText("Sub One")).toHaveLength(1);

    // 3. B2 Order 2: Parent PATCH snapshot ALREADY includes Sub Two, then Sub Two POST resolves second -> deduplicates to 1 (not 2)
    holdPatches = 1;
    holdSubtasks = 1;
    await user.clear(titleBox);
    await user.type(titleBox, "Parent R5-2{Enter}");
    await user.type(subtaskInput, "Sub Two{Enter}");
    await waitFor(() => expect(pendingPatches.length).toBe(1));
    await waitFor(() => expect(pendingSubtasks.length).toBe(1));

    const subTwo = {
      id: "st-r5-2",
      taskId: baseTask.id,
      title: "Sub Two",
      isCompleted: false,
      position: 1,
      createdAt: "2026-01-05T10:00:00Z",
    };
    serverTasks = [{ ...serverTasks[0], title: "Parent R5-2", subtasks: [subOne, subTwo] }];
    await act(async () => {
      pendingPatches.shift()!.resolve(okJson({ task: serverTasks[0], spawnedRecurringTask: null }));
    });
    await act(async () => {
      pendingSubtasks.shift()!.resolve(okJson(subTwo));
    });
    await waitFor(() => expect(titleBox).toHaveValue("Parent R5-2"));
    expect(inspector.getAllByText("Sub Two")).toHaveLength(1);

    // 4. I1: Delayed detail GET triggered by A1 ok / A2 fail must NOT wipe a subsequently confirmed subtask even after Dashboard prunes taskSync
    holdPatches = 2;
    holdDetailGets = 1;
    await user.clear(titleBox);
    await user.type(titleBox, "PreSub A{Enter}");
    await user.clear(titleBox);
    await user.type(titleBox, "PreSub B{Enter}");
    await waitFor(() => expect(pendingPatches.length).toBe(2));

    const [pA, pB] = pendingPatches.splice(0, 2);
    const snapshotBeforeSubThree: TaskDto = { ...serverTasks[0], title: "PreSub A" };
    serverTasks = [snapshotBeforeSubThree];
    await act(async () => {
      pA.resolve(okJson({ task: snapshotBeforeSubThree, spawnedRecurringTask: null }));
    });
    await act(async () => {
      pB.resolve(
        new Response(JSON.stringify({ error: { code: "SERVER_ERROR", message: "pB fail" } }), { status: 500, headers: { "Content-Type": "application/json" } }),
      );
    });
    await waitFor(() => expect(pendingDetailGets.length).toBe(1));

    // Confirm Sub Three (Dashboard auto-refreshes and prunes taskSync!) BEFORE stale detail GET returns
    await user.type(subtaskInput, "Sub Three{Enter}");
    expect(await inspector.findByText("Sub Three")).toBeVisible();

    await act(async () => {
      pendingDetailGets.shift()!(okJson(snapshotBeforeSubThree));
    });
    expect(inspector.getByText("Sub Three")).toBeVisible();

    // 5. B1: Earlier subtask POST resolving AFTER confirmed DELETE (with failed Dashboard refresh) must NOT resurrect deleted task
    holdSubtasks = 1;
    await user.type(subtaskInput, "Ghost Sub{Enter}");
    await waitFor(() => expect(pendingSubtasks.length).toBe(1));

    failNextDashboardGet = true;
    await user.click(inspector.getByRole("button", { name: /的更多操作$/ }));
    await user.click(await screen.findByRole("menuitem", { name: "删除任务" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "确认删除" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: /PreSub A/ })).not.toBeInTheDocument());

    await act(async () => {
      pendingSubtasks.shift()!.resolve(
        okJson({
          id: "st-ghost",
          taskId: baseTask.id,
          title: "Ghost Sub",
          isCompleted: false,
          position: 9,
          createdAt: "2026-01-05T10:00:00Z",
        }),
      );
    });
    expect(screen.queryByRole("button", { name: /PreSub A/ })).not.toBeInTheDocument();

    // 6. I2: In Inbox, mark task done + submit overlapping subtask, resolve done first then subtask second -> Inbox refreshes, summary refreshes, Undo toast appears
    const overlapTask: TaskDto = {
      ...baseTask,
      id: "t-r5-complete",
      title: "Complete Overlap",
      status: "todo",
      subtasks: [],
    };
    serverTasks = [overlapTask];
    await user.click(screen.getByRole("button", { name: /^收件箱/ }));
    expect(await screen.findByText("Complete Overlap")).toBeVisible();
    await user.click(screen.getByText("Complete Overlap"));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    const inboxGetsBefore = inboxListGets;
    const summaryGetsBefore = summaryGets;

    holdPatches = 1;
    holdSubtasks = 1;
    await user.click(inspector.getByRole("button", { name: "标记完成" }));
    await user.type(inspector.getByPlaceholderText("添加子任务..."), "Overlap Sub{Enter}");
    await waitFor(() => expect(pendingPatches.length).toBe(1));
    await waitFor(() => expect(pendingSubtasks.length).toBe(1));

    const doneTask: TaskDto = { ...overlapTask, status: "done", completedAt: "2026-01-05T11:00:00Z" };
    serverTasks = [doneTask];
    await act(async () => {
      pendingPatches.shift()!.resolve(okJson({ task: doneTask, spawnedRecurringTask: null }));
    });
    await act(async () => {
      pendingSubtasks.shift()!.resolve(
        okJson({
          id: "st-overlap",
          taskId: overlapTask.id,
          title: "Overlap Sub",
          isCompleted: false,
          position: 0,
          createdAt: "2026-01-05T11:00:00Z",
        }),
      );
    });

    await waitFor(() => expect(inboxListGets).toBeGreaterThan(inboxGetsBefore));
    await waitFor(() => expect(summaryGets).toBeGreaterThan(summaryGetsBefore));
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    const completedToast = (await screen.findByText("任务已完成")).closest("li") as HTMLElement;
    expect(within(completedToast).getByRole("button", { name: "撤销" })).toBeVisible();
    const main = screen.getByRole("main");
    await waitFor(() => expect(within(main).queryByText("Complete Overlap")).not.toBeInTheDocument());
  }, 20_000);

  it("preserves confirmed subtask when optimistic delete fails, blocks stale notification GET after deletion, and guards out-of-order subtask updates and reorders", async () => {
    const user = userEvent.setup();
    const dueIso = "2026-01-05T10:00:00Z";
    const subA = {
      id: "st-r6-a",
      taskId: "t-r6-main",
      title: "Sub Alpha",
      isCompleted: false,
      position: 0,
      createdAt: "2026-01-05T10:00:00Z",
    };
    const subB = {
      id: "st-r6-b",
      taskId: "t-r6-main",
      title: "Sub Beta",
      isCompleted: false,
      position: 1,
      createdAt: "2026-01-05T10:00:00Z",
    };
    const mainTask: TaskDto = {
      ...RECURRING_TASK,
      id: "t-r6-main",
      title: "Task R6 Main",
      dueAt: dueIso,
      subtasks: [subA, subB],
    };
    const notifTargetTask: TaskDto = {
      ...RECURRING_TASK,
      id: "t-r6-notif",
      title: "Notif Target Task",
      dueAt: dueIso,
      subtasks: [],
    };
    let serverTasks: TaskDto[] = [{ ...mainTask }, { ...notifTargetTask }];
    const pendingSubCreates: Array<(res: Response) => void> = [];
    const pendingDeletes: Array<(res: Response) => void> = [];
    const pendingSubPatches: Array<{ patch: { isCompleted?: boolean }; resolve: (res: Response) => void }> = [];
    const pendingSubReorders: Array<(res: Response) => void> = [];
    const pendingNotifGets: Array<(res: Response) => void> = [];
    let holdSubCreate = false;
    let holdDelete = false;
    let holdSubPatches = 0;
    let holdSubReorder = false;
    let holdNotifGet = false;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const { pathname } = new URL(String(input), window.location.origin);
      const method = init?.method ?? "GET";
      if (pathname.endsWith("/summary")) {
        return okJson({ ...SUMMARY, unreadNotificationCount: 1 });
      }
      if (pathname.endsWith("/projects")) return okJson({ items: PROJECTS });
      if (pathname.endsWith("/tags")) return okJson({ items: TAGS });
      if (pathname.endsWith("/members")) return okJson({ items: MEMBERS });
      const r6Notification = {
        id: "n-r6-1",
        workspaceId: ADMIN_WORKSPACE.id,
        userId: ADMIN_USER.id,
        taskId: notifTargetTask.id,
        type: "reminder_due" as const,
        title: "Reminder for Notif Target",
        message: "Notif Target Task",
        taskTitle: "Reminder for Notif Target",
        hasDueAt: true,
        actorDisplayName: null,
        isRead: false,
        createdAt: "2026-01-05T10:00:00Z",
        readAt: null,
      } satisfies NotificationDto;
      if (pathname.endsWith("/notifications") && method === "GET") {
        return okJson({
          items: [r6Notification],
          unreadCount: 1,
        });
      }
      if (pathname.includes("/notifications/") && method === "POST") {
        return okJson({
          ...r6Notification,
          isRead: true,
          readAt: "2026-01-05T10:05:00Z",
        } satisfies NotificationDto);
      }
      if (pathname.endsWith("/tasks") && method === "GET") {
        return okJson({ items: serverTasks });
      }
      if (pathname.endsWith(`/tasks/${notifTargetTask.id}`) && method === "GET") {
        if (holdNotifGet) {
          holdNotifGet = false;
          return new Promise<Response>((resolve) => {
            pendingNotifGets.push(resolve);
          });
        }
        return okJson(notifTargetTask);
      }
      if (pathname.endsWith("/subtasks") && method === "POST") {
        if (holdSubCreate) {
          holdSubCreate = false;
          return new Promise<Response>((resolve) => {
            pendingSubCreates.push(resolve);
          });
        }
        return okJson(subA);
      }
      if (pathname.endsWith("/subtasks/reorder") && method === "POST") {
        if (holdSubReorder) {
          holdSubReorder = false;
          return new Promise<Response>((resolve) => {
            pendingSubReorders.push(resolve);
          });
        }
        return okJson({ items: [subB, subA] });
      }
      if (pathname.includes("/subtasks/") && method === "PATCH") {
        const patch = JSON.parse(String(init?.body ?? "{}")) as { isCompleted?: boolean };
        if (holdSubPatches > 0) {
          holdSubPatches -= 1;
          return new Promise<Response>((resolve) => {
            pendingSubPatches.push({ patch, resolve });
          });
        }
        return okJson({ ...subA, ...patch });
      }
      if (pathname.includes("/subtasks/") && method === "DELETE") {
        const subId = pathname.split("/").at(-1)!;
        serverTasks = serverTasks.map((t) =>
          t.id === mainTask.id
            ? { ...t, subtasks: t.subtasks.filter((s) => s.id !== subId) }
            : t,
        );
        return new Response(null, { status: 204 });
      }
      if (pathname.includes("/tasks/") && method === "DELETE") {
        const taskId = pathname.split("/").at(-1)!;
        if (holdDelete) {
          holdDelete = false;
          return new Promise<Response>((resolve) => {
            pendingDeletes.push(resolve);
          });
        }
        serverTasks = serverTasks.filter((t) => t.id !== taskId);
        return new Response(null, { status: 204 });
      }
      return okJson({ items: [], unreadCount: 0 });
    });

    render(
      <ThemeProvider>
        <ToastProvider>
          <WorkspaceShell
            user={{ ...ADMIN_USER, themeMode: "light" }}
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

    await user.click(await screen.findByRole("button", { name: "工作台" }));
    expect(await screen.findByRole("button", { name: /Task R6 Main/ })).toBeVisible();

    // 1. I1-a: Out-of-order subtask toggle (check -> uncheck; 2nd succeeds first, 1st arrives late -> stays unchecked)
    await user.click(screen.getByRole("button", { name: /Task R6 Main/ }));
    let inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    const subACheckbox = inspector.getByRole("checkbox", { name: /Sub Alpha/ });
    expect(subACheckbox).not.toBeChecked();

    holdSubPatches = 2;
    await user.click(subACheckbox);
    await user.click(subACheckbox);
    await waitFor(() => expect(pendingSubPatches.length).toBe(2));

    const [firstToggle, secondToggle] = pendingSubPatches.splice(0, 2);
    await act(async () => {
      secondToggle.resolve(okJson({ ...subA, isCompleted: false }));
    });
    await act(async () => {
      firstToggle.resolve(okJson({ ...subA, isCompleted: true }));
    });
    await waitFor(() => expect(inspector.getByRole("checkbox", { name: /Sub Alpha/ })).not.toBeChecked());

    // 2. I1-b: Delayed reorder resolving AFTER Sub Beta is deleted must NOT resurrect Sub Beta
    holdSubReorder = true;
    await user.click(inspector.getByRole("button", { name: "子任务「Sub Alpha」操作" }));
    await user.click(await screen.findByRole("menuitem", { name: "下移子任务" }));
    await waitFor(() => expect(pendingSubReorders.length).toBe(1));

    await user.click(inspector.getByRole("button", { name: "子任务「Sub Beta」操作" }));
    await user.click(await screen.findByRole("menuitem", { name: "删除子任务「Sub Beta」" }));
    await waitFor(() => expect(inspector.queryByText("Sub Beta")).not.toBeInTheDocument());

    await act(async () => {
      pendingSubReorders.shift()!(okJson({ items: [subB, subA] }));
    });
    expect(inspector.queryByText("Sub Beta")).not.toBeInTheDocument();
    expect(inspector.getByText("Sub Alpha")).toBeVisible();

    // 3. B1: Subtask POST succeeds while parent optimistic DELETE is in flight, then DELETE fails -> restored Inspector keeps the confirmed subtask!
    holdSubCreate = true;
    holdDelete = true;
    await user.type(inspector.getByPlaceholderText("添加子任务..."), "Sub Kept On Delete Fail{Enter}");
    await waitFor(() => expect(pendingSubCreates.length).toBe(1));

    await user.click(inspector.getByRole("button", { name: /的更多操作$/ }));
    await user.click(await screen.findByRole("menuitem", { name: "删除任务" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "确认删除" }));
    await waitFor(() => expect(pendingDeletes.length).toBe(1));

    // Resolve subtask POST while parent is optimistically deleted -> parent MUST remain hidden
    const keptSub = {
      id: "st-r6-kept",
      taskId: mainTask.id,
      title: "Sub Kept On Delete Fail",
      isCompleted: false,
      position: 1,
      createdAt: "2026-01-05T10:00:00Z",
    };
    serverTasks = serverTasks.map((t) =>
      t.id === mainTask.id ? { ...t, subtasks: [...t.subtasks, keptSub] } : t,
    );
    await act(async () => {
      pendingSubCreates.shift()!(okJson(keptSub));
    });
    expect(screen.queryByRole("button", { name: /Task R6 Main/ })).not.toBeInTheDocument();

    // Now reject parent DELETE -> parent reopens WITH "Sub Kept On Delete Fail" intact!
    await act(async () => {
      pendingDeletes.shift()!(
        new Response(JSON.stringify({ error: { code: "SERVER_ERROR", message: "Delete fail" } }), { status: 500, headers: { "Content-Type": "application/json" } }),
      );
    });
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(await inspector.findByText("Sub Kept On Delete Fail")).toBeVisible();
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));

    // 4. B2: Delayed notification GET must NOT reopen a task deleted in the meantime
    holdNotifGet = true;
    await user.click(screen.getByRole("button", { name: /通知/ }));
    const notifBtn = await screen.findByRole("button", { name: /Reminder for Notif Target/ });
    await user.click(notifBtn);
    await waitFor(() => expect(pendingNotifGets.length).toBe(1));

    // Delete Notif Target Task from Dashboard before the notification GET resolves
    await user.click(await screen.findByRole("button", { name: /Notif Target Task/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    await user.click(inspector.getByRole("button", { name: /的更多操作$/ }));
    await user.click(await screen.findByRole("menuitem", { name: "删除任务" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "确认删除" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: /Notif Target Task/ })).not.toBeInTheDocument());

    // Now resolve the delayed notification GET -> must NOT reopen the deleted task!
    await act(async () => {
      pendingNotifGets.shift()!(okJson(notifTargetTask));
    });
    expect(screen.queryByRole("dialog", { name: "任务详情面板" })).not.toBeInTheDocument();
  }, 20_000);

  it("settles out-of-order subtask PATCH overlays, guards pending subtask delete/patch across delayed reorder, refetches stale jump GETs after mutation+prune, and honors latest notification click", async () => {
    const user = userEvent.setup();
    const wid = "11111111-1111-4111-8111-111111111111";
    const taskMainId = "22222222-2222-4222-8222-222222222222";
    const taskJumpId = "33333333-3333-4333-8333-333333333333";
    const taskOtherId = "44444444-4444-4444-8444-444444444444";
    const uuidWorkspace = { ...ADMIN_WORKSPACE, id: wid };
    const dueIso = "2026-01-05T10:00:00Z";
    const initialRemind = "2026-01-05T09:30:00.000Z"; // 17:30 Asia/Shanghai
    const snoozedRemind = "2026-01-05T09:45:00.000Z"; // 17:45 Asia/Shanghai
    const snoozedRemind2 = "2026-01-05T10:00:00.000Z"; // 18:00 Asia/Shanghai

    const subA = {
      id: "st-r7-a",
      taskId: taskMainId,
      title: "R7 Sub Alpha",
      isCompleted: false,
      position: 0,
      createdAt: "2026-01-05T10:00:00Z",
    };
    const subB = {
      id: "st-r7-b",
      taskId: taskMainId,
      title: "R7 Sub Beta",
      isCompleted: false,
      position: 1,
      createdAt: "2026-01-05T10:00:00Z",
    };
    let mainTask: TaskDto = {
      ...RECURRING_TASK,
      id: taskMainId,
      workspaceId: wid,
      title: "R7 Main Original",
      dueAt: dueIso,
      subtasks: [subA, subB],
    };
    let jumpTask: TaskDto = {
      ...RECURRING_TASK,
      id: taskJumpId,
      workspaceId: wid,
      title: "R7 Jump Target",
      dueAt: dueIso,
      remindAt: initialRemind,
      subtasks: [],
    };
    const otherNotifTask: TaskDto = {
      ...RECURRING_TASK,
      id: taskOtherId,
      workspaceId: wid,
      title: "R7 Second Notification Task",
      dueAt: dueIso,
      subtasks: [],
    };

    const notifJump = {
      id: "n-r7-jump",
      workspaceId: wid,
      userId: ADMIN_USER.id,
      taskId: taskJumpId,
      type: "reminder_due" as const,
      title: "R7 Jump Notification",
      message: "R7 Jump Target",
      taskTitle: "R7 Jump Notification",
      hasDueAt: true,
      actorDisplayName: null,
      isRead: false,
      createdAt: "2026-01-05T10:00:00Z",
      readAt: null,
    } satisfies NotificationDto;
    const notifSecond = {
      id: "n-r7-second",
      workspaceId: wid,
      userId: ADMIN_USER.id,
      taskId: taskOtherId,
      type: "reminder_due" as const,
      title: "R7 Second Notification",
      message: "R7 Second Notification Task",
      taskTitle: "R7 Second Notification",
      hasDueAt: true,
      actorDisplayName: null,
      isRead: false,
      createdAt: "2026-01-05T10:01:00Z",
      readAt: null,
    } satisfies NotificationDto;

    let notifList: NotificationDto[] = [notifJump, notifSecond];
    let dashboardFetches = 0;
    let snoozeCount = 0;
    let holdSubPatches = 0;
    let holdSubReorders = 0;
    let holdSubDeletes = 0;
    let holdJumpGets = 0;
    let holdSecondGets = 0;
    const pendingSubPatches: Array<(res: Response) => void> = [];
    const pendingSubReorders: Array<(res: Response) => void> = [];
    const pendingSubDeletes: Array<(res: Response) => void> = [];
    const pendingJumpGets: Array<(res: Response) => void> = [];
    const pendingSecondGets: Array<(res: Response) => void> = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const { pathname, searchParams } = new URL(String(input), window.location.origin);
      const method = init?.method ?? "GET";
      if (pathname.endsWith("/summary")) {
        return okJson({ ...SUMMARY, unreadNotificationCount: notifList.filter((n) => !n.isRead).length });
      }
      if (pathname.endsWith("/projects")) return okJson({ items: PROJECTS.map((p) => ({ ...p, workspaceId: wid })) });
      if (pathname.endsWith("/tags")) return okJson({ items: TAGS.map((tg) => ({ ...tg, workspaceId: wid })) });
      if (pathname.endsWith("/members")) return okJson({ items: MEMBERS });
      if (pathname.endsWith("/notifications") && method === "GET") {
        return okJson({
          items: notifList,
          unreadCount: notifList.filter((n) => !n.isRead).length,
        });
      }
      if (pathname.includes("/notifications/") && method === "POST") {
        const nid = pathname.split("/").at(-2);
        const readAt = "2026-01-05T10:05:00Z";
        notifList = notifList.map((n) =>
          n.id === nid ? { ...n, isRead: true, readAt } : n,
        );
        const updated =
          notifList.find((n) => n.id === nid) ??
          ({ ...notifJump, isRead: true, readAt } satisfies NotificationDto);
        return okJson(updated);
      }
      // WorkDashboard queries view=all&includeCompleted=true&includeArchived=true;
      // keep normal list view empty so jumpTask is NEVER in tasksRef (reproduces B2!)
      if (pathname.endsWith("/tasks") && method === "GET") {
        if (searchParams.get("includeArchived") === "true") {
          dashboardFetches += 1;
          return okJson({ items: [mainTask, jumpTask] });
        }
        return okJson({ items: [] });
      }
      if (pathname.endsWith(`/tasks/${taskMainId}`) && method === "GET") {
        return okJson(mainTask);
      }
      if (pathname.endsWith(`/tasks/${taskJumpId}/snooze`) && method === "POST") {
        snoozeCount += 1;
        const nextRemind = snoozeCount === 1 ? snoozedRemind : snoozedRemind2;
        jumpTask = { ...jumpTask, remindAt: nextRemind };
        return okJson(jumpTask);
      }
      if (pathname.endsWith(`/tasks/${taskJumpId}`) && method === "GET") {
        if (holdJumpGets > 0) {
          holdJumpGets -= 1;
          return new Promise<Response>((resolve) => {
            pendingJumpGets.push(resolve);
          });
        }
        return okJson(jumpTask);
      }
      if (pathname.endsWith(`/tasks/${taskOtherId}`) && method === "GET") {
        if (holdSecondGets > 0) {
          holdSecondGets -= 1;
          return new Promise<Response>((resolve) => {
            pendingSecondGets.push(resolve);
          });
        }
        return okJson(otherNotifTask);
      }
      if (pathname.endsWith("/subtasks/reorder") && method === "POST") {
        if (holdSubReorders > 0) {
          holdSubReorders -= 1;
          return new Promise<Response>((resolve) => {
            pendingSubReorders.push(resolve);
          });
        }
        return okJson({ items: [subB, subA] });
      }
      if (pathname.includes("/subtasks/") && method === "PATCH") {
        if (holdSubPatches > 0) {
          holdSubPatches -= 1;
          return new Promise<Response>((resolve) => {
            pendingSubPatches.push(resolve);
          });
        }
        return okJson(subA);
      }
      if (pathname.includes("/subtasks/") && method === "DELETE") {
        if (holdSubDeletes > 0) {
          holdSubDeletes -= 1;
          return new Promise<Response>((resolve) => {
            pendingSubDeletes.push(resolve);
          });
        }
        return new Response(null, { status: 204 });
      }
      return okJson({ items: [], unreadCount: 0 });
    });

    render(
      <ThemeProvider>
        <ToastProvider>
          <WorkspaceShell
            user={{ ...ADMIN_USER, themeMode: "light" }}
            workspaces={[uuidWorkspace]}
            activeWorkspace={uuidWorkspace}
            onSelectWorkspace={vi.fn()}
            onWorkspaceUpdated={vi.fn()}
            onWorkspaceCreatedOrJoined={vi.fn()}
            onLeftWorkspace={vi.fn()}
            onLogout={vi.fn()}
          />
        </ToastProvider>
      </ThemeProvider>,
    );

    await user.click(await screen.findByRole("button", { name: "工作台" }));
    expect(await screen.findByRole("button", { name: /R7 Main Original/ })).toBeVisible();

    // 1. I1-1: Out-of-order subtask PATCH settles overlay so subsequent Dashboard refresh shows server's authoritative title
    await user.click(screen.getByRole("button", { name: /R7 Main Original/ }));
    let inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    holdSubPatches = 2;
    const subACheckbox = inspector.getByRole("checkbox", { name: /R7 Sub Alpha/ });
    await user.click(subACheckbox);
    await user.click(subACheckbox);
    await waitFor(() => expect(pendingSubPatches.length).toBe(2));

    const [firstPatch, secondPatch] = pendingSubPatches.splice(0, 2);
    await act(async () => {
      secondPatch(okJson({ ...subA, isCompleted: false }));
    });
    await act(async () => {
      firstPatch(okJson({ ...subA, isCompleted: true }));
    });
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));

    // Server updates title; manual Dashboard refresh MUST prune settled overlay and show new title
    mainTask = { ...mainTask, title: "R7 Main Server Updated" };
    await user.click(screen.getByRole("button", { name: "刷新统计" }));
    expect(await screen.findByRole("button", { name: /R7 Main Server Updated/ })).toBeVisible();

    // 2. I1-2a & I1-2b: Delayed reorder resolving while subtask DELETE or PATCH is STILL IN FLIGHT must preserve pending UI
    await user.click(screen.getByRole("button", { name: /R7 Main Server Updated/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    holdSubReorders = 1;
    holdSubDeletes = 1;
    await user.click(inspector.getByRole("button", { name: "子任务「R7 Sub Alpha」操作" }));
    await user.click(await screen.findByRole("menuitem", { name: "下移子任务" }));
    await waitFor(() => expect(pendingSubReorders.length).toBe(1));

    await user.click(inspector.getByRole("button", { name: "子任务「R7 Sub Beta」操作" }));
    await user.click(await screen.findByRole("menuitem", { name: "删除子任务「R7 Sub Beta」" }));
    await waitFor(() => expect(pendingSubDeletes.length).toBe(1));
    expect(inspector.queryByText("R7 Sub Beta")).not.toBeInTheDocument();

    // Delayed reorder resolves while DELETE is still pending -> Sub Beta must NOT flicker back!
    const reorderedMainSubtasks = [{ ...subB, position: 0 }, { ...subA, position: 1 }];
    mainTask = { ...mainTask, subtasks: reorderedMainSubtasks };
    await act(async () => {
      pendingSubReorders.shift()!(okJson({ items: reorderedMainSubtasks }));
    });
    expect(inspector.queryByText("R7 Sub Beta")).not.toBeInTheDocument();

    // DELETE fails -> Sub Beta restores cleanly in confirmed reordered baseline
    await act(async () => {
      pendingSubDeletes.shift()!(
        new Response(JSON.stringify({ error: { code: "SERVER_ERROR", message: "Delete sub failed" } }), { status: 500, headers: { "Content-Type": "application/json" } }),
      );
    });
    expect(await inspector.findByText("R7 Sub Beta")).toBeVisible();

    // Now test I1-2b: Reorder pending + PATCH Sub Alpha pending -> reorder resolves -> Sub Alpha stays checked!
    holdSubReorders = 1;
    holdSubPatches = 1;
    await user.click(inspector.getByRole("button", { name: "子任务「R7 Sub Beta」操作" }));
    await user.click(await screen.findByRole("menuitem", { name: "下移子任务" }));
    await waitFor(() => expect(pendingSubReorders.length).toBe(1));

    await user.click(inspector.getByRole("checkbox", { name: /R7 Sub Alpha/ }));
    await waitFor(() => expect(pendingSubPatches.length).toBe(1));
    expect(inspector.getByRole("checkbox", { name: /R7 Sub Alpha/ })).toBeChecked();

    await act(async () => {
      pendingSubReorders.shift()!(okJson({ items: [{ ...subA, isCompleted: false, position: 0 }, { ...subB, position: 1 }] }));
    });
    expect(inspector.getByRole("checkbox", { name: /R7 Sub Alpha/ })).toBeChecked();

    await act(async () => {
      pendingSubPatches.shift()!(okJson({ ...subA, isCompleted: true, position: 0 }));
    });
    expect(inspector.getByRole("checkbox", { name: /R7 Sub Alpha/ })).toBeChecked();
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));

    // 3. B2 (Notification Jump): delayed GET #1 after snooze + Dashboard prune MUST re-fetch and display 17:45 (not stale 17:30)
    const staleJumpSnapshot = { ...jumpTask };
    holdJumpGets = 1;
    await user.click(screen.getByRole("button", { name: /通知/ }));
    await user.click(await screen.findByRole("button", { name: /R7 Jump Notification/ }));
    await waitFor(() => expect(pendingJumpGets.length).toBe(1));

    // Snooze via NotificationCenter (now under Read tab) and wait for Dashboard refresh to prune settled sync entry
    const fetchesBeforeSnooze = dashboardFetches;
    await user.click(screen.getByRole("button", { name: /通知/ }));
    await user.click(await screen.findByRole("button", { name: /已读消息/ }));
    await user.click(await screen.findByRole("button", { name: "推迟 15 分钟" }));
    await waitFor(() => expect(dashboardFetches).toBeGreaterThan(fetchesBeforeSnooze));
    await user.click(screen.getByRole("button", { name: "关闭通知中心" }));

    // Resolve delayed GET #1 with stale 17:30 -> WorkspaceShell must re-fetch GET #2 and open Inspector showing 17:45!
    await act(async () => {
      pendingJumpGets.shift()!(okJson(staleJumpSnapshot));
    });
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    await waitFor(() =>
      expect(inspector.getByRole("button", { name: "提醒" })).toHaveTextContent(/17:45/),
    );
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));

    // 4. B2 (Hash Deep-Link Jump): same stale GET protection for #task/<wid>/<id>
    const staleHashSnapshot = { ...jumpTask }; // 17:45
    holdJumpGets = 1;
    act(() => {
      window.location.hash = `#task/${wid}/${taskJumpId}`;
    });
    await waitFor(() => expect(pendingJumpGets.length).toBe(1));

    const fetchesBeforeHashSnooze = dashboardFetches;
    await user.click(screen.getByRole("button", { name: /通知/ }));
    await user.click(await screen.findByRole("button", { name: /已读消息/ }));
    await user.click(await screen.findByRole("button", { name: "推迟 15 分钟" }));
    await waitFor(() => expect(dashboardFetches).toBeGreaterThan(fetchesBeforeHashSnooze));
    await user.click(screen.getByRole("button", { name: "关闭通知中心" }));

    await act(async () => {
      pendingJumpGets.shift()!(okJson(staleHashSnapshot));
    });
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    await waitFor(() =>
      expect(inspector.getByRole("button", { name: "提醒" })).toHaveTextContent(/18:00/),
    );
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));

    // 5. I3: Rapidly clicking Notification A then Notification B -> even if A resolves first, Inspector opens B!
    holdJumpGets = 1;
    holdSecondGets = 1;
    await user.click(screen.getByRole("button", { name: /通知/ }));
    await user.click(await screen.findByRole("button", { name: /已读消息/ }));
    await user.click(await screen.findByRole("button", { name: /R7 Jump Notification/ }));
    await waitFor(() => expect(pendingJumpGets.length).toBe(1));

    await user.click(screen.getByRole("button", { name: /通知/ }));
    await user.click(await screen.findByRole("button", { name: /未读消息/ }));
    await user.click(await screen.findByRole("button", { name: /R7 Second Notification/ }));
    await waitFor(() => expect(pendingSecondGets.length).toBe(1));

    // Resolve A first, then B -> B must win!
    await act(async () => {
      pendingJumpGets.shift()!(okJson(jumpTask));
    });
    expect(screen.queryByRole("dialog", { name: "任务详情面板" })).not.toBeInTheDocument();

    await act(async () => {
      pendingSecondGets.shift()!(okJson(otherNotifTask));
    });
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(inspector.getByDisplayValue("R7 Second Notification Task")).toBeVisible();
  }, 25_000);

  it("settles out-of-order parent PATCH overlays for subsequent Dashboard refreshes and preserves in-flight subtask optimism across multi-request overlaps", async () => {
    const user = userEvent.setup();
    const dueIso = "2026-01-05T10:00:00Z";
    const subAlpha = {
      id: "st-r8-alpha",
      taskId: "t-r8-main",
      title: "R8 Alpha Sub",
      isCompleted: false,
      position: 0,
      createdAt: "2026-01-05T10:00:00Z",
    };
    const subBeta = {
      id: "st-r8-beta",
      taskId: "t-r8-main",
      title: "R8 Beta Sub",
      isCompleted: false,
      position: 1,
      createdAt: "2026-01-05T10:00:00Z",
    };
    let serverMain: TaskDto = {
      ...RECURRING_TASK,
      id: "t-r8-main",
      title: "R8 Initial",
      dueAt: dueIso,
      subtasks: [subAlpha, subBeta],
    };

    const pendingParentPatches: Array<{ title: string; resolve: (res: Response) => void }> = [];
    const pendingSubReorders: Array<(res: Response) => void> = [];
    const pendingSubPatches: Array<(res: Response) => void> = [];
    const pendingSubDeletes: Array<(res: Response) => void> = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const { pathname } = new URL(String(input), window.location.origin);
      const method = init?.method ?? "GET";
      if (pathname.endsWith("/summary")) return okJson(SUMMARY);
      if (pathname.endsWith("/projects")) return okJson({ items: PROJECTS });
      if (pathname.endsWith("/tags")) return okJson({ items: TAGS });
      if (pathname.endsWith("/members")) return okJson({ items: MEMBERS });
      if (pathname.endsWith("/tasks") && method === "GET") {
        return okJson({ items: [serverMain] });
      }
      if (pathname.endsWith(`/tasks/${serverMain.id}`) && method === "GET") {
        return okJson(serverMain);
      }
      if (pathname.endsWith(`/tasks/${serverMain.id}`) && method === "PATCH") {
        const body = JSON.parse(String(init?.body ?? "{}")) as { title?: string };
        return new Promise<Response>((resolve) => {
          pendingParentPatches.push({ title: body.title ?? serverMain.title, resolve });
        });
      }
      if (pathname.endsWith("/subtasks/reorder") && method === "POST") {
        return new Promise<Response>((resolve) => {
          pendingSubReorders.push(resolve);
        });
      }
      if (pathname.includes("/subtasks/") && method === "PATCH") {
        return new Promise<Response>((resolve) => {
          pendingSubPatches.push(resolve);
        });
      }
      if (pathname.includes("/subtasks/") && method === "DELETE") {
        return new Promise<Response>((resolve) => {
          pendingSubDeletes.push(resolve);
        });
      }
      return okJson({ items: [], unreadCount: 0 });
    });

    render(
      <ThemeProvider>
        <ToastProvider>
          <WorkspaceShell
            user={{ ...ADMIN_USER, themeMode: "light" }}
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

    await user.click(await screen.findByRole("button", { name: "工作台" }));
    expect(await screen.findByRole("button", { name: /R8 Initial/ })).toBeVisible();

    // 1. I1: Out-of-order parent PATCH (A2 succeeds first, A1 arrives last) settles overlay so subsequent Dashboard refreshes show server titles
    await user.click(screen.getByRole("button", { name: /R8 Initial/ }));
    let inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    const titleBox = inspector.getByRole("textbox", { name: "任务标题" });

    await user.clear(titleBox);
    await user.type(titleBox, "R8 Alpha A1");
    fireEvent.blur(titleBox);
    await waitFor(() => expect(pendingParentPatches.length).toBe(1));

    await user.clear(titleBox);
    await user.type(titleBox, "R8 Alpha A2");
    fireEvent.blur(titleBox);
    await waitFor(() => expect(pendingParentPatches.length).toBe(2));

    const [p1, p2] = pendingParentPatches.splice(0, 2);
    serverMain = { ...serverMain, title: p2.title };
    await act(async () => {
      p2.resolve(okJson({ task: { ...serverMain }, spawnedRecurringTask: null }));
    });
    await act(async () => {
      p1.resolve(okJson({ task: { ...serverMain, title: p1.title }, spawnedRecurringTask: null }));
    });
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    expect(await screen.findByRole("button", { name: /R8 Alpha A2/ })).toBeVisible();

    serverMain = { ...serverMain, title: "R8 Server One" };
    await user.click(screen.getByRole("button", { name: "刷新统计" }));
    expect(await screen.findByRole("button", { name: /R8 Server One/ })).toBeVisible();

    serverMain = { ...serverMain, title: "R8 Server Two" };
    await user.click(screen.getByRole("button", { name: "刷新统计" }));
    expect(await screen.findByRole("button", { name: /R8 Server Two/ })).toBeVisible();

    // 2. I2-a: Reorder -> Toggle Alpha -> Delete Beta -> Reorder succeeds -> Delete Beta fails (while Toggle Alpha is STILL in flight)
    //          => Beta reappears AND Alpha MUST stay checked!
    await user.click(screen.getByRole("button", { name: /R8 Server Two/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    await user.click(inspector.getByRole("button", { name: "子任务「R8 Alpha Sub」操作" }));
    await user.click(await screen.findByRole("menuitem", { name: "下移子任务" }));
    await waitFor(() => expect(pendingSubReorders.length).toBe(1));

    await user.click(inspector.getByRole("checkbox", { name: /R8 Alpha Sub/ }));
    await waitFor(() => expect(pendingSubPatches.length).toBe(1));
    expect(inspector.getByRole("checkbox", { name: /R8 Alpha Sub/ })).toBeChecked();

    await user.click(inspector.getByRole("button", { name: "子任务「R8 Beta Sub」操作" }));
    await user.click(await screen.findByRole("menuitem", { name: "删除子任务「R8 Beta Sub」" }));
    await waitFor(() => expect(pendingSubDeletes.length).toBe(1));

    const reorderedSubs = [{ ...subBeta, position: 0 }, { ...subAlpha, position: 1 }];
    serverMain = { ...serverMain, subtasks: reorderedSubs };
    await act(async () => {
      pendingSubReorders.shift()!(okJson({ items: reorderedSubs }));
    });
    expect(inspector.queryByText("R8 Beta Sub")).not.toBeInTheDocument();
    expect(inspector.getByRole("checkbox", { name: /R8 Alpha Sub/ })).toBeChecked();

    // Delete Beta fails while Toggle Alpha is still in flight -> Beta returns AND Alpha stays checked!
    await act(async () => {
      pendingSubDeletes.shift()!(
        new Response(JSON.stringify({ error: { code: "SERVER_ERROR", message: "Delete beta fail" } }), { status: 500, headers: { "Content-Type": "application/json" } }),
      );
    });
    expect(await inspector.findByText("R8 Beta Sub")).toBeVisible();
    expect(inspector.getByRole("checkbox", { name: /R8 Alpha Sub/ })).toBeChecked();

    // Finish Toggle Alpha -> stays checked cleanly
    const checkedAlpha = { ...subAlpha, isCompleted: true, position: 1 };
    serverMain = { ...serverMain, subtasks: [{ ...subBeta, position: 0 }, checkedAlpha] };
    await act(async () => {
      pendingSubPatches.shift()!(okJson(checkedAlpha));
    });
    expect(inspector.getByRole("checkbox", { name: /R8 Alpha Sub/ })).toBeChecked();

    // 3. I2-b: Toggle Alpha (uncheck, still in flight) -> Parent PATCH Title -> Parent PATCH succeeds first
    //          => Title updates AND Alpha MUST stay unchecked while its PATCH is still in flight!
    await user.click(inspector.getByRole("checkbox", { name: /R8 Alpha Sub/ }));
    await waitFor(() => expect(pendingSubPatches.length).toBe(1));
    expect(inspector.getByRole("checkbox", { name: /R8 Alpha Sub/ })).not.toBeChecked();

    const titleBox2 = inspector.getByRole("textbox", { name: "任务标题" });
    await user.clear(titleBox2);
    await user.type(titleBox2, "R8 Parent Wins Title");
    fireEvent.blur(titleBox2);
    await waitFor(() => expect(pendingParentPatches.length).toBe(1));

    // Parent PATCH resolves FIRST with pre-uncheck subtasks ([Beta, checkedAlpha]) -> Alpha must remain unchecked!
    const parentPatchReq = pendingParentPatches.shift()!;
    serverMain = { ...serverMain, title: parentPatchReq.title };
    await act(async () => {
      parentPatchReq.resolve(okJson({ task: { ...serverMain }, spawnedRecurringTask: null }));
    });
    expect(inspector.getByRole("textbox", { name: "任务标题" })).toHaveValue("R8 Parent Wins Title");
    expect(inspector.getByRole("checkbox", { name: /R8 Alpha Sub/ })).not.toBeChecked();

    // Resolve Toggle Alpha (uncheck) -> settles cleanly
    const uncheckedAlpha = { ...checkedAlpha, isCompleted: false };
    serverMain = { ...serverMain, subtasks: [{ ...subBeta, position: 0 }, uncheckedAlpha] };
    await act(async () => {
      pendingSubPatches.shift()!(okJson(uncheckedAlpha));
    });
    expect(inspector.getByRole("checkbox", { name: /R8 Alpha Sub/ })).not.toBeChecked();
  }, 25_000);

  it("preserves confirmed subtask fields across late reorder, preserves pending subtask toggle on failed parent DELETE, and preserves pending subtask reorder on earlier parent PATCH", async () => {
    const user = userEvent.setup();
    const dueIso = "2026-01-05T10:00:00Z";
    const subAlpha = {
      id: "st-r9-alpha",
      taskId: "t-r9-main",
      title: "R9 Alpha Sub",
      isCompleted: false,
      position: 0,
      createdAt: "2026-01-05T10:00:00Z",
    };
    const subBeta = {
      id: "st-r9-beta",
      taskId: "t-r9-main",
      title: "R9 Beta Sub",
      isCompleted: false,
      position: 1,
      createdAt: "2026-01-05T10:00:00Z",
    };
    let serverMain: TaskDto = {
      ...RECURRING_TASK,
      id: "t-r9-main",
      title: "R9 Initial",
      dueAt: dueIso,
      subtasks: [subAlpha, subBeta],
    };

    const pendingParentPatches: Array<{ title: string; resolve: (res: Response) => void }> = [];
    const pendingParentDeletes: Array<(res: Response) => void> = [];
    const pendingSubPatches: Array<(res: Response) => void> = [];
    const pendingSubReorders: Array<(res: Response) => void> = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const { pathname } = new URL(String(input), window.location.origin);
      const method = init?.method ?? "GET";
      if (pathname.endsWith("/summary")) return okJson(SUMMARY);
      if (pathname.endsWith("/projects")) return okJson({ items: PROJECTS });
      if (pathname.endsWith("/tags")) return okJson({ items: TAGS });
      if (pathname.endsWith("/members")) return okJson({ items: MEMBERS });
      if (pathname.endsWith("/tasks") && method === "GET") return okJson({ items: [serverMain] });
      if (pathname.endsWith(`/tasks/${serverMain.id}`) && method === "GET") return okJson(serverMain);
      if (pathname.endsWith(`/tasks/${serverMain.id}`) && method === "PATCH") {
        const body = JSON.parse(String(init?.body ?? "{}")) as { title?: string };
        return new Promise<Response>((resolve) => {
          pendingParentPatches.push({ title: body.title ?? serverMain.title, resolve });
        });
      }
      if (pathname.endsWith(`/tasks/${serverMain.id}`) && method === "DELETE") {
        return new Promise<Response>((resolve) => {
          pendingParentDeletes.push(resolve);
        });
      }
      if (pathname.endsWith("/subtasks/reorder") && method === "POST") {
        return new Promise<Response>((resolve) => {
          pendingSubReorders.push(resolve);
        });
      }
      if (pathname.includes("/subtasks/") && method === "PATCH") {
        return new Promise<Response>((resolve) => {
          pendingSubPatches.push(resolve);
        });
      }
      return okJson({ items: [], unreadCount: 0 });
    });

    render(
      <ThemeProvider>
        <ToastProvider>
          <WorkspaceShell
            user={{ ...ADMIN_USER, themeMode: "light" }}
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

    await user.click(await screen.findByRole("button", { name: "工作台" }));
    await user.click(await screen.findByRole("button", { name: /R9 Initial/ }));
    let inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));

    // 1. I1: Toggle Alpha (PATCH #1) -> Reorder Alpha down (#2) -> PATCH #1 confirms FIRST -> Reorder #2 returns stale snapshot (isCompleted: false)
    //        => Alpha MUST stay checked AND order updates to [Beta, Alpha]!
    await user.click(inspector.getByRole("checkbox", { name: /R9 Alpha Sub/ }));
    await waitFor(() => expect(pendingSubPatches.length).toBe(1));

    await user.click(inspector.getByRole("button", { name: "子任务「R9 Alpha Sub」操作" }));
    await user.click(await screen.findByRole("menuitem", { name: "下移子任务" }));
    await waitFor(() => expect(pendingSubReorders.length).toBe(1));

    const confirmedAlpha = { ...subAlpha, isCompleted: true };
    serverMain = { ...serverMain, subtasks: [confirmedAlpha, subBeta] };
    await act(async () => {
      pendingSubPatches.shift()!(okJson(confirmedAlpha));
    });
    expect(inspector.getByRole("checkbox", { name: /R9 Alpha Sub/ })).toBeChecked();

    // Delayed reorder resolves with stale isCompleted: false snapshot -> must preserve confirmed isCompleted: true!
    serverMain = {
      ...serverMain,
      subtasks: [{ ...subBeta, position: 0 }, { ...confirmedAlpha, position: 1 }],
    };
    await act(async () => {
      pendingSubReorders.shift()!(
        okJson({ items: [{ ...subBeta, position: 0 }, { ...subAlpha, isCompleted: false, position: 1 }] }),
      );
    });
    expect(inspector.getByRole("checkbox", { name: /R9 Alpha Sub/ })).toBeChecked();
    const orderCheckboxes1 = inspector.getAllByRole("checkbox", { name: /^切换子任务/ });
    expect(orderCheckboxes1.map((el) => el.getAttribute("aria-label"))).toEqual([
      "切换子任务「R9 Beta Sub」状态",
      "切换子任务「R9 Alpha Sub」状态",
    ]);

    // 2. I2: Toggle Alpha (uncheck, pending) -> Delete parent -> Parent DELETE returns 500
    //        => Inspector reopens with Alpha STILL unchecked while its PATCH is pending!
    await user.click(inspector.getByRole("checkbox", { name: /R9 Alpha Sub/ }));
    await waitFor(() => expect(pendingSubPatches.length).toBe(1));
    expect(inspector.getByRole("checkbox", { name: /R9 Alpha Sub/ })).not.toBeChecked();

    await user.click(inspector.getByRole("button", { name: /的更多操作$/ }));
    await user.click(await screen.findByRole("menuitem", { name: "删除任务" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "确认删除" }));
    await waitFor(() => expect(pendingParentDeletes.length).toBe(1));

    await act(async () => {
      pendingParentDeletes.shift()!(
        new Response(JSON.stringify({ error: { code: "SERVER_ERROR", message: "Delete fail" } }), { status: 500, headers: { "Content-Type": "application/json" } }),
      );
    });
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(inspector.getByRole("checkbox", { name: /R9 Alpha Sub/ })).not.toBeChecked();

    // Finish pending uncheck PATCH cleanly
    const uncheckedAlpha = { ...subAlpha, isCompleted: false, position: 1 };
    serverMain = { ...serverMain, subtasks: [{ ...subBeta, position: 0 }, uncheckedAlpha] };
    await act(async () => {
      pendingSubPatches.shift()!(okJson(uncheckedAlpha));
    });
    expect(inspector.getByRole("checkbox", { name: /R9 Alpha Sub/ })).not.toBeChecked();

    // 3. I3: Reorder Beta down ([Alpha, Beta], pending) -> Parent PATCH Title -> Parent PATCH resolves FIRST with old order ([Beta, Alpha])
    //        => Title updates AND visual subtask order MUST stay [Alpha, Beta] while reorder is still in flight!
    await user.click(inspector.getByRole("button", { name: "子任务「R9 Beta Sub」操作" }));
    await user.click(await screen.findByRole("menuitem", { name: "下移子任务" }));
    await waitFor(() => expect(pendingSubReorders.length).toBe(1));
    expect(
      inspector.getAllByRole("checkbox", { name: /^切换子任务/ }).map((el) => el.getAttribute("aria-label")),
    ).toEqual([
      "切换子任务「R9 Alpha Sub」状态",
      "切换子任务「R9 Beta Sub」状态",
    ]);

    const titleBox = inspector.getByRole("textbox", { name: "任务标题" });
    await user.clear(titleBox);
    await user.type(titleBox, "R9 Title Updated");
    fireEvent.blur(titleBox);
    await waitFor(() => expect(pendingParentPatches.length).toBe(1));

    const parentPatch = pendingParentPatches.shift()!;
    serverMain = { ...serverMain, title: parentPatch.title };
    await act(async () => {
      parentPatch.resolve(okJson({ task: { ...serverMain }, spawnedRecurringTask: null }));
    });
    expect(inspector.getByRole("textbox", { name: "任务标题" })).toHaveValue("R9 Title Updated");
    expect(
      inspector.getAllByRole("checkbox", { name: /^切换子任务/ }).map((el) => el.getAttribute("aria-label")),
    ).toEqual([
      "切换子任务「R9 Alpha Sub」状态",
      "切换子任务「R9 Beta Sub」状态",
    ]);

    // Finish pending reorder cleanly
    const finalOrder = [{ ...uncheckedAlpha, position: 0 }, { ...subBeta, position: 1 }];
    serverMain = { ...serverMain, subtasks: finalOrder };
    await act(async () => {
      pendingSubReorders.shift()!(okJson({ items: finalOrder }));
    });
    expect(
      inspector.getAllByRole("checkbox", { name: /^切换子任务/ }).map((el) => el.getAttribute("aria-label")),
    ).toEqual([
      "切换子任务「R9 Alpha Sub」状态",
      "切换子任务「R9 Beta Sub」状态",
    ]);
  }, 25_000);

  it("refreshes a newly navigated list after cross-view parent DELETE fails with an in-flight subtask PATCH, and preserves confirmed subtask position across late PATCH", async () => {
    const user = userEvent.setup();
    const dueIso = "2026-01-05T10:00:00Z";
    const subAlpha = {
      id: "st-r10-alpha",
      taskId: "t-r10-target",
      title: "R10 Alpha",
      isCompleted: false,
      position: 0,
      createdAt: "2026-01-05T10:00:00Z",
    };
    const subBeta = {
      id: "st-r10-beta",
      taskId: "t-r10-target",
      title: "R10 Beta",
      isCompleted: false,
      position: 1,
      createdAt: "2026-01-05T10:00:00Z",
    };
    const subGamma = {
      id: "st-r10-gamma",
      taskId: "t-r10-target",
      title: "R10 Gamma",
      isCompleted: false,
      position: 2,
      createdAt: "2026-01-05T10:00:00Z",
    };
    let targetTask: TaskDto = {
      ...RECURRING_TASK,
      id: "t-r10-target",
      projectId: null,
      title: "R10 Target Task",
      dueAt: dueIso,
      subtasks: [subAlpha, subBeta, subGamma],
    };
    const controlTask: TaskDto = {
      ...RECURRING_TASK,
      id: "t-r10-control",
      projectId: null,
      title: "R10 Control Task",
      dueAt: dueIso,
      subtasks: [],
    };

    const pendingSubPatches: Array<(res: Response) => void> = [];
    const pendingDeletes: Array<(res: Response) => void> = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const { pathname } = new URL(String(input), window.location.origin);
      const method = init?.method ?? "GET";
      if (pathname.endsWith("/summary")) return okJson(SUMMARY);
      if (pathname.endsWith("/projects")) return okJson({ items: PROJECTS });
      if (pathname.endsWith("/tags")) return okJson({ items: TAGS });
      if (pathname.endsWith("/members")) return okJson({ items: MEMBERS });
      if (pathname.endsWith("/tasks") && method === "GET") {
        return okJson({ items: [targetTask, controlTask] });
      }
      if (pathname.endsWith(`/tasks/${targetTask.id}`) && method === "GET") {
        return okJson(targetTask);
      }
      if (pathname.endsWith(`/tasks/${targetTask.id}`) && method === "DELETE") {
        return new Promise<Response>((resolve) => {
          pendingDeletes.push(resolve);
        });
      }
      if (pathname.includes("/subtasks/") && method === "PATCH") {
        return new Promise<Response>((resolve) => {
          pendingSubPatches.push(resolve);
        });
      }
      if (pathname.endsWith("/subtasks/reorder") && method === "POST") {
        const { orderedSubtaskIds } = JSON.parse(String(init?.body ?? "{}")) as {
          orderedSubtaskIds: string[];
        };
        const byId = new Map(targetTask.subtasks.map((s) => [s.id, s]));
        const nextSubtasks = orderedSubtaskIds
          .map((id, idx) => {
            const item = byId.get(id);
            return item ? { ...item, position: idx } : null;
          })
          .filter((s): s is NonNullable<typeof s> => s !== null);
        targetTask = { ...targetTask, subtasks: nextSubtasks };
        return okJson({ items: nextSubtasks });
      }
      return okJson({ items: [], unreadCount: 0 });
    });

    render(
      <ThemeProvider>
        <ToastProvider>
          <WorkspaceShell
            user={{ ...ADMIN_USER, themeMode: "light" }}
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

    // 1. I2: 3 subtasks [Alpha, Beta, Gamma] -> toggle Alpha (PATCH held with old position 0) -> move Alpha down twice -> resolve old PATCH
    //        => Order MUST stay [Beta, Gamma, Alpha] AND Alpha is checked!
    await user.click(await screen.findByRole("button", { name: "工作台" }));
    await user.click(await screen.findByRole("button", { name: /R10 Target Task/ }));
    let inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));

    await user.click(inspector.getByRole("checkbox", { name: /R10 Alpha/ }));
    await waitFor(() => expect(pendingSubPatches.length).toBe(1));

    await user.click(inspector.getByRole("button", { name: "子任务「R10 Alpha」操作" }));
    await user.click(await screen.findByRole("menuitem", { name: "下移子任务" }));
    await waitFor(() =>
      expect(
        inspector.getAllByRole("checkbox", { name: /^切换子任务/ }).map((el) => el.getAttribute("aria-label")),
      ).toEqual([
        "切换子任务「R10 Beta」状态",
        "切换子任务「R10 Alpha」状态",
        "切换子任务「R10 Gamma」状态",
      ]),
    );

    await user.click(inspector.getByRole("button", { name: "子任务「R10 Alpha」操作" }));
    await user.click(await screen.findByRole("menuitem", { name: "下移子任务" }));
    await waitFor(() =>
      expect(
        inspector.getAllByRole("checkbox", { name: /^切换子任务/ }).map((el) => el.getAttribute("aria-label")),
      ).toEqual([
        "切换子任务「R10 Beta」状态",
        "切换子任务「R10 Gamma」状态",
        "切换子任务「R10 Alpha」状态",
      ]),
    );

    // Resolve old PATCH with stale position: 0 -> order must stay [Beta, Gamma, Alpha]!
    targetTask = {
      ...targetTask,
      subtasks: targetTask.subtasks.map((s) =>
        s.id === subAlpha.id ? { ...s, isCompleted: true } : s,
      ),
    };
    await act(async () => {
      pendingSubPatches.shift()!(okJson({ ...subAlpha, isCompleted: true, position: 0 }));
    });
    expect(inspector.getByRole("checkbox", { name: /R10 Alpha/ })).toBeChecked();
    expect(
      inspector.getAllByRole("checkbox", { name: /^切换子任务/ }).map((el) => el.getAttribute("aria-label")),
    ).toEqual([
      "切换子任务「R10 Beta」状态",
      "切换子任务「R10 Gamma」状态",
      "切换子任务「R10 Alpha」状态",
    ]);

    // 2. I1: Toggle Alpha (held) -> Delete parent (held) -> switch to Inbox (target filtered out) -> DELETE returns 500 -> PATCH succeeds
    //        => Target task MUST appear in Inbox without navigating away!
    await user.click(inspector.getByRole("checkbox", { name: /R10 Alpha/ }));
    await waitFor(() => expect(pendingSubPatches.length).toBe(1));

    await user.click(inspector.getByRole("button", { name: /的更多操作$/ }));
    await user.click(await screen.findByRole("menuitem", { name: "删除任务" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "确认删除" }));
    await waitFor(() => expect(pendingDeletes.length).toBe(1));

    await user.click(screen.getByRole("button", { name: /^收件箱/ }));
    const main = screen.getByRole("main");
    expect(await within(main).findByText("R10 Control Task")).toBeVisible();
    expect(within(main).queryByText("R10 Target Task")).not.toBeInTheDocument();

    // Parent DELETE fails with 500, then subtask PATCH succeeds -> R10 Target Task MUST appear in Inbox!
    await act(async () => {
      pendingDeletes.shift()!(
        new Response(JSON.stringify({ error: { code: "SERVER_ERROR", message: "Delete fail" } }), { status: 500, headers: { "Content-Type": "application/json" } }),
      );
    });
    targetTask = {
      ...targetTask,
      subtasks: targetTask.subtasks.map((s) =>
        s.id === subAlpha.id ? { ...s, isCompleted: false } : s,
      ),
    };
    await act(async () => {
      pendingSubPatches.shift()!(okJson({ ...subAlpha, isCompleted: false, position: 2 }));
    });
    expect(await within(main).findByText("R10 Target Task")).toBeVisible();
  }, 25_000);

  it("preserves append order after deleting earlier subtasks, guards late subtask POST against subsequent patch/delete, and consumes deferred refresh mark when parent PATCH settles", async () => {
    const user = userEvent.setup();
    const dueIso = "2026-01-05T10:00:00Z";
    const subAlpha = {
      id: "st-r11-alpha",
      taskId: "t-r11-main",
      title: "R11 Alpha",
      isCompleted: false,
      position: 0,
      createdAt: "2026-01-05T10:00:00Z",
    };
    const subBeta = {
      id: "st-r11-beta",
      taskId: "t-r11-main",
      title: "R11 Beta",
      isCompleted: false,
      position: 1,
      createdAt: "2026-01-05T10:00:00Z",
    };
    const subGamma = {
      id: "st-r11-gamma",
      taskId: "t-r11-main",
      title: "R11 Gamma",
      isCompleted: false,
      position: 2,
      createdAt: "2026-01-05T10:00:00Z",
    };
    let serverMain: TaskDto = {
      ...RECURRING_TASK,
      id: "t-r11-main",
      projectId: null,
      title: "R11 Main Task",
      dueAt: dueIso,
      subtasks: [subAlpha, subBeta, subGamma],
    };

    let holdCreateCount = 0;
    let createSeq = 0;
    let holdParentPatch = false;
    let holdParentDelete = false;
    let taskListGets = 0;
    let summaryGets = 0;
    let projectGets = 0;
    const pendingCreates: Array<{ created: TaskDto["subtasks"][number]; resolve: (res: Response) => void }> = [];
    const pendingParentPatches: Array<{ title: string; resolve: (res: Response) => void }> = [];
    const pendingParentDeletes: Array<(res: Response) => void> = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const { pathname } = new URL(String(input), window.location.origin);
      const method = init?.method ?? "GET";
      if (pathname.endsWith("/summary")) {
        summaryGets += 1;
        return okJson(SUMMARY);
      }
      if (pathname.endsWith("/projects")) {
        projectGets += 1;
        return okJson({ items: PROJECTS });
      }
      if (pathname.endsWith("/tags")) return okJson({ items: TAGS });
      if (pathname.endsWith("/members")) return okJson({ items: MEMBERS });
      if (pathname.endsWith("/tasks") && method === "GET") {
        taskListGets += 1;
        return okJson({ items: [serverMain] });
      }
      if (pathname.endsWith(`/tasks/${serverMain.id}`) && method === "GET") {
        return okJson(serverMain);
      }
      if (pathname.endsWith(`/tasks/${serverMain.id}`) && method === "PATCH") {
        const body = JSON.parse(String(init?.body ?? "{}")) as { title?: string };
        if (holdParentPatch) {
          holdParentPatch = false;
          return new Promise<Response>((resolve) => {
            pendingParentPatches.push({ title: body.title ?? serverMain.title, resolve });
          });
        }
        serverMain = { ...serverMain, title: body.title ?? serverMain.title };
        return okJson({ task: serverMain, spawnedRecurringTask: null });
      }
      if (pathname.endsWith(`/tasks/${serverMain.id}`) && method === "DELETE") {
        if (holdParentDelete) {
          holdParentDelete = false;
          return new Promise<Response>((resolve) => {
            pendingParentDeletes.push(resolve);
          });
        }
        return new Response(null, { status: 204 });
      }
      if (pathname.endsWith("/subtasks") && method === "POST") {
        const { title } = JSON.parse(String(init?.body ?? "{}")) as { title: string };
        createSeq += 1;
        const maxPos = serverMain.subtasks.reduce((m, s) => Math.max(m, s.position), -1);
        const created = {
          id: `st-r11-new-${createSeq}`,
          taskId: serverMain.id,
          title,
          isCompleted: false,
          position: maxPos + 1,
          createdAt: "2026-01-05T10:10:00Z",
        };
        serverMain = { ...serverMain, subtasks: [...serverMain.subtasks, created] };
        if (holdCreateCount > 0) {
          holdCreateCount -= 1;
          return new Promise<Response>((resolve) => {
            pendingCreates.push({ created, resolve });
          });
        }
        return okJson(created);
      }
      if (pathname.endsWith("/subtasks/reorder") && method === "POST") {
        const { orderedSubtaskIds } = JSON.parse(String(init?.body ?? "{}")) as {
          orderedSubtaskIds: string[];
        };
        const byId = new Map(serverMain.subtasks.map((s) => [s.id, s]));
        const next: TaskDto["subtasks"] = [];
        const seen = new Set<string>();
        for (const id of orderedSubtaskIds) {
          const found = byId.get(id);
          if (found) {
            seen.add(id);
            next.push({ ...found, position: next.length });
          }
        }
        for (const item of serverMain.subtasks) {
          if (!seen.has(item.id)) {
            next.push({ ...item, position: next.length });
          }
        }
        serverMain = { ...serverMain, subtasks: next };
        return okJson({ items: next });
      }
      if (pathname.includes("/subtasks/") && method === "PATCH") {
        const subId = pathname.split("/").at(-1)!;
        const patch = JSON.parse(String(init?.body ?? "{}")) as { title?: string; isCompleted?: boolean };
        let updated = serverMain.subtasks.find((s) => s.id === subId)!;
        updated = { ...updated, ...patch };
        serverMain = {
          ...serverMain,
          subtasks: serverMain.subtasks.map((s) => (s.id === subId ? updated : s)),
        };
        return okJson(updated);
      }
      if (pathname.includes("/subtasks/") && method === "DELETE") {
        const subId = pathname.split("/").at(-1)!;
        serverMain = {
          ...serverMain,
          subtasks: serverMain.subtasks.filter((s) => s.id !== subId),
        };
        return new Response(null, { status: 204 });
      }
      return okJson({ items: [], unreadCount: 0 });
    });

    render(
      <ThemeProvider>
        <ToastProvider>
          <WorkspaceShell
            user={{ ...ADMIN_USER, themeMode: "light" }}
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

    await user.click(await screen.findByRole("button", { name: "工作台" }));
    await user.click(await screen.findByRole("button", { name: /R11 Main Task/ }));
    let inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));

    // 1. I1: Delete Alpha(0) and Beta(1), leaving Gamma(2), then add Delta (server pos 3) -> MUST show [Gamma, Delta], NOT [Delta, Gamma]!
    await user.click(inspector.getByRole("button", { name: "子任务「R11 Alpha」操作" }));
    await user.click(await screen.findByRole("menuitem", { name: "删除子任务「R11 Alpha」" }));
    await waitFor(() => expect(inspector.queryByText("R11 Alpha")).not.toBeInTheDocument());

    await user.click(inspector.getByRole("button", { name: "子任务「R11 Beta」操作" }));
    await user.click(await screen.findByRole("menuitem", { name: "删除子任务「R11 Beta」" }));
    await waitFor(() => expect(inspector.queryByText("R11 Beta")).not.toBeInTheDocument());

    await user.type(inspector.getByPlaceholderText("添加子任务..."), "R11 Delta{Enter}");
    await waitFor(() => expect(inspector.getByText("R11 Delta")).toBeVisible());
    expect(
      inspector.getAllByRole("checkbox", { name: /^切换子任务/ }).map((el) => el.getAttribute("aria-label")),
    ).toEqual([
      "切换子任务「R11 Gamma」状态",
      "切换子任务「R11 Delta」状态",
    ]);

    // 2. I2a: Create Echo (POST delayed while server already created it) -> Reorder Gamma down (server returns [Delta, Gamma, Echo]) -> Check Echo -> late POST returns -> Echo stays checked!
    holdCreateCount = 1;
    await user.type(inspector.getByPlaceholderText("添加子任务..."), "R11 Echo{Enter}");
    await waitFor(() => expect(pendingCreates.length).toBe(1));

    await user.click(inspector.getByRole("button", { name: "子任务「R11 Gamma」操作" }));
    await user.click(await screen.findByRole("menuitem", { name: "下移子任务" }));
    expect(await inspector.findByText("R11 Echo")).toBeVisible();

    await user.click(inspector.getByRole("checkbox", { name: /R11 Echo/ }));
    await waitFor(() => expect(inspector.getByRole("checkbox", { name: /R11 Echo/ })).toBeChecked());

    await act(async () => {
      const req = pendingCreates.shift()!;
      req.resolve(okJson(req.created));
    });
    expect(inspector.getByRole("checkbox", { name: /R11 Echo/ })).toBeChecked();

    // 3. I2b: Create Foxtrot (POST delayed while server already created it) -> Reorder Delta down (brings Foxtrot in) -> Delete Foxtrot -> late POST returns -> Foxtrot MUST NOT resurrect!
    holdCreateCount = 1;
    await user.type(inspector.getByPlaceholderText("添加子任务..."), "R11 Foxtrot{Enter}");
    await waitFor(() => expect(pendingCreates.length).toBe(1));

    await user.click(inspector.getByRole("button", { name: "子任务「R11 Delta」操作" }));
    await user.click(await screen.findByRole("menuitem", { name: "下移子任务" }));
    expect(await inspector.findByText("R11 Foxtrot")).toBeVisible();

    await user.click(inspector.getByRole("button", { name: "子任务「R11 Foxtrot」操作" }));
    await user.click(await screen.findByRole("menuitem", { name: "删除子任务「R11 Foxtrot」" }));
    await waitFor(() => expect(inspector.queryByText("R11 Foxtrot")).not.toBeInTheDocument());

    await act(async () => {
      const req = pendingCreates.shift()!;
      req.resolve(okJson(req.created));
    });
    expect(inspector.queryByText("R11 Foxtrot")).not.toBeInTheDocument();

    // 4. N1: Parent PATCH pending -> cross-view DELETE fails (500) -> parent PATCH succeeds (consumes deferred refresh mark) -> subsequent normal subtask toggle does NOT trigger extra list/summary/project refetches!
    holdParentPatch = true;
    holdParentDelete = true;
    const titleBox = inspector.getByRole("textbox", { name: "任务标题" });
    await user.clear(titleBox);
    await user.type(titleBox, "R11 Main Renamed");
    fireEvent.blur(titleBox);
    await waitFor(() => expect(pendingParentPatches.length).toBe(1));

    await user.click(inspector.getByRole("button", { name: /的更多操作$/ }));
    await user.click(await screen.findByRole("menuitem", { name: "删除任务" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "确认删除" }));
    await waitFor(() => expect(pendingParentDeletes.length).toBe(1));

    await user.click(screen.getByRole("button", { name: /^收件箱/ }));
    await act(async () => {
      pendingParentDeletes.shift()!(
        new Response(JSON.stringify({ error: { code: "SERVER_ERROR", message: "Delete fail" } }), { status: 500, headers: { "Content-Type": "application/json" } }),
      );
    });
    const patchReq = pendingParentPatches.shift()!;
    serverMain = { ...serverMain, title: patchReq.title };
    await act(async () => {
      patchReq.resolve(okJson({ task: serverMain, spawnedRecurringTask: null }));
    });
    expect(await within(screen.getByRole("main")).findByText("R11 Main Renamed")).toBeVisible();

    const listBefore = taskListGets;
    const summaryBefore = summaryGets;
    const projectsBefore = projectGets;
    await user.click(within(screen.getByRole("main")).getByText("R11 Main Renamed"));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    await user.click(inspector.getByRole("checkbox", { name: /R11 Gamma/ }));
    await waitFor(() => expect(inspector.getByRole("checkbox", { name: /R11 Gamma/ })).toBeChecked());
    expect(taskListGets).toBe(listBefore);
    expect(summaryGets).toBe(summaryBefore);
    expect(projectGets).toBe(projectsBefore);
  }, 25_000);

  it("preserves confirmed subtask checks discovered via Dashboard refresh or Inbox navigation when original subtask POST resolves late", async () => {
    const user = userEvent.setup();
    const dueIso = "2026-01-05T10:00:00Z";
    let serverTask: TaskDto = {
      ...RECURRING_TASK,
      id: "t-r12-main",
      projectId: null,
      title: "R12 Refresh Discovery Task",
      dueAt: dueIso,
      subtasks: [
        {
          id: "st-r12-base",
          taskId: "t-r12-main",
          title: "R12 Base Sub",
          isCompleted: false,
          position: 0,
          createdAt: "2026-01-05T10:00:00Z",
        },
      ],
    };

    let createSeq = 0;
    const pendingCreates: Array<{ created: TaskDto["subtasks"][number]; resolve: (res: Response) => void }> = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const { pathname } = new URL(String(input), window.location.origin);
      const method = init?.method ?? "GET";
      if (pathname.endsWith("/summary")) return okJson(SUMMARY);
      if (pathname.endsWith("/projects")) return okJson({ items: PROJECTS });
      if (pathname.endsWith("/tags")) return okJson({ items: TAGS });
      if (pathname.endsWith("/members")) return okJson({ items: MEMBERS });
      if (pathname.endsWith("/tasks") && method === "GET") {
        return okJson({ items: [serverTask] });
      }
      if (pathname.endsWith(`/tasks/${serverTask.id}`) && method === "GET") {
        return okJson(serverTask);
      }
      if (pathname.endsWith("/subtasks") && method === "POST") {
        const { title } = JSON.parse(String(init?.body ?? "{}")) as { title: string };
        createSeq += 1;
        const maxPos = serverTask.subtasks.reduce((m, s) => Math.max(m, s.position), -1);
        const created = {
          id: `st-r12-new-${createSeq}`,
          taskId: serverTask.id,
          title,
          isCompleted: false,
          position: maxPos + 1,
          createdAt: "2026-01-05T10:15:00Z",
        };
        serverTask = { ...serverTask, subtasks: [...serverTask.subtasks, created] };
        return new Promise<Response>((resolve) => {
          pendingCreates.push({ created, resolve });
        });
      }
      if (pathname.includes("/subtasks/") && method === "PATCH") {
        const subId = pathname.split("/").at(-1)!;
        const patch = JSON.parse(String(init?.body ?? "{}")) as { title?: string; isCompleted?: boolean };
        let updated = serverTask.subtasks.find((s) => s.id === subId)!;
        updated = { ...updated, ...patch };
        serverTask = {
          ...serverTask,
          subtasks: serverTask.subtasks.map((s) => (s.id === subId ? updated : s)),
        };
        return okJson(updated);
      }
      return okJson({ items: [], unreadCount: 0 });
    });

    render(
      <ThemeProvider>
        <ToastProvider>
          <WorkspaceShell
            user={{ ...ADMIN_USER, themeMode: "light" }}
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

    // Path 1: Dashboard -> create Echo (POST delayed) -> close -> Refresh Dashboard (GET brings Echo) -> reopen -> check Echo -> release original POST
    await user.click(await screen.findByRole("button", { name: "工作台" }));
    await user.click(await screen.findByRole("button", { name: /R12 Refresh Discovery Task/ }));
    let inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    await user.type(inspector.getByPlaceholderText("添加子任务..."), "R12 Echo Dash{Enter}");
    await waitFor(() => expect(pendingCreates.length).toBe(1));

    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    await user.click(screen.getByRole("button", { name: "刷新统计" }));
    await user.click(await screen.findByRole("button", { name: /R12 Refresh Discovery Task/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(await inspector.findByText("R12 Echo Dash")).toBeVisible();

    await user.click(inspector.getByRole("checkbox", { name: /R12 Echo Dash/ }));
    await waitFor(() => expect(inspector.getByRole("checkbox", { name: /R12 Echo Dash/ })).toBeChecked());

    await act(async () => {
      const req = pendingCreates.shift()!;
      req.resolve(okJson(req.created));
    });
    expect(inspector.getByRole("checkbox", { name: /R12 Echo Dash/ })).toBeChecked();

    // Path 2: Dashboard -> create Echo Inbox (POST delayed) -> close -> switch to Inbox (GET brings Echo Inbox) -> open -> check -> release original POST
    await user.type(inspector.getByPlaceholderText("添加子任务..."), "R12 Echo Inbox{Enter}");
    await waitFor(() => expect(pendingCreates.length).toBe(1));

    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    await user.click(screen.getByRole("button", { name: /^收件箱/ }));
    await user.click(await within(screen.getByRole("main")).findByText("R12 Refresh Discovery Task"));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(await inspector.findByText("R12 Echo Inbox")).toBeVisible();

    await user.click(inspector.getByRole("checkbox", { name: /R12 Echo Inbox/ }));
    await waitFor(() => expect(inspector.getByRole("checkbox", { name: /R12 Echo Inbox/ })).toBeChecked());

    await act(async () => {
      const req = pendingCreates.shift()!;
      req.resolve(okJson(req.created));
    });
    expect(inspector.getByRole("checkbox", { name: /R12 Echo Inbox/ })).toBeChecked();
  }, 25_000);

  it("keeps GET-discovered subtasks across unedited POST failure or stale POST response, and preserves server order across out-of-order dual subtask creates", async () => {
    const user = userEvent.setup();
    const dueIso = "2026-01-05T10:00:00Z";
    let serverTask: TaskDto = {
      ...RECURRING_TASK,
      id: "t-r13-main",
      projectId: null,
      title: "R13 Consistency Task",
      dueAt: dueIso,
      subtasks: [
        {
          id: "st-r13-base",
          taskId: "t-r13-main",
          title: "R13 Base",
          isCompleted: false,
          position: 0,
          createdAt: "2026-01-05T10:00:00Z",
        },
      ],
    };

    let createSeq = 0;
    const pendingCreates: Array<{ created: TaskDto["subtasks"][number]; resolve: (res: Response) => void }> = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const { pathname } = new URL(String(input), window.location.origin);
      const method = init?.method ?? "GET";
      if (pathname.endsWith("/summary")) return okJson(SUMMARY);
      if (pathname.endsWith("/projects")) return okJson({ items: PROJECTS });
      if (pathname.endsWith("/tags")) return okJson({ items: TAGS });
      if (pathname.endsWith("/members")) return okJson({ items: MEMBERS });
      if (pathname.endsWith("/tasks") && method === "GET") return okJson({ items: [serverTask] });
      if (pathname.endsWith(`/tasks/${serverTask.id}`) && method === "GET") return okJson(serverTask);
      if (pathname.endsWith("/subtasks") && method === "POST") {
        const { title } = JSON.parse(String(init?.body ?? "{}")) as { title: string };
        createSeq += 1;
        const maxPos = serverTask.subtasks.reduce((m, s) => Math.max(m, s.position), -1);
        const created = {
          id: `st-r13-new-${createSeq}`,
          taskId: serverTask.id,
          title,
          isCompleted: false,
          position: maxPos + 1,
          createdAt: "2026-01-05T10:20:00Z",
        };
        serverTask = { ...serverTask, subtasks: [...serverTask.subtasks, created] };
        return new Promise<Response>((resolve) => {
          pendingCreates.push({ created, resolve });
        });
      }
      return okJson({ items: [], unreadCount: 0 });
    });

    render(
      <ThemeProvider>
        <ToastProvider>
          <WorkspaceShell
            user={{ ...ADMIN_USER, themeMode: "light" }}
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

    // 1. I1-a: Create Echo (server saves, POST held) -> switch to Inbox (GET discovers Echo) -> open Inspector (no further local edits) -> original POST fails (500)
    //          => GET-confirmed Echo MUST stay visible!
    await user.click(await screen.findByRole("button", { name: "工作台" }));
    await user.click(await screen.findByRole("button", { name: /R13 Consistency Task/ }));
    let inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    await user.type(inspector.getByPlaceholderText("添加子任务..."), "R13 Echo Fail{Enter}");
    await waitFor(() => expect(pendingCreates.length).toBe(1));

    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    await user.click(screen.getByRole("button", { name: /^收件箱/ }));
    await user.click(await within(screen.getByRole("main")).findByText("R13 Consistency Task"));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(await inspector.findByText("R13 Echo Fail")).toBeVisible();

    await act(async () => {
      pendingCreates.shift()!.resolve(
        new Response(JSON.stringify({ error: { code: "SERVER_ERROR", message: "Network dropped after save" } }), { status: 500, headers: { "Content-Type": "application/json" } }),
      );
    });
    expect(inspector.getByText("R13 Echo Fail")).toBeVisible();

    // 2. I1-b: Create RemoteChecked (server saves, POST held) -> another client checks it on server -> Inbox/Dashboard GET returns isCompleted: true -> release original POST (isCompleted: false)
    //          => RemoteChecked MUST remain checked (true)!
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    await user.click(screen.getByRole("button", { name: "工作台" }));
    await user.click(await screen.findByRole("button", { name: /R13 Consistency Task/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    await user.type(inspector.getByPlaceholderText("添加子任务..."), "R13 Remote Checked{Enter}");
    await waitFor(() => expect(pendingCreates.length).toBe(1));

    const remoteCheckedId = pendingCreates[0].created.id;
    serverTask = {
      ...serverTask,
      subtasks: serverTask.subtasks.map((s) =>
        s.id === remoteCheckedId ? { ...s, isCompleted: true } : s,
      ),
    };
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    await user.click(screen.getByRole("button", { name: /^收件箱/ }));
    await user.click(await within(screen.getByRole("main")).findByText("R13 Consistency Task"));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(await inspector.findByRole("checkbox", { name: /R13 Remote Checked/ })).toBeChecked();

    await act(async () => {
      const req = pendingCreates.shift()!;
      req.resolve(okJson(req.created)); // stale isCompleted: false
    });
    expect(inspector.getByRole("checkbox", { name: /R13 Remote Checked/ })).toBeChecked();

    // 3. I2: Dual subtask POSTs (First pos 3, Second pos 4) resolving out-of-order (Second first, First second)
    //        => Visual order MUST match server order [Base, Echo Fail, Remote Checked, First, Second]!
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    await user.click(screen.getByRole("button", { name: "工作台" }));
    await user.click(await screen.findByRole("button", { name: /R13 Consistency Task/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    await user.type(inspector.getByPlaceholderText("添加子任务..."), "R13 First{Enter}");
    await waitFor(() => expect(pendingCreates.length).toBe(1));

    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    await user.click(screen.getByRole("button", { name: /R13 Consistency Task/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    await user.type(inspector.getByPlaceholderText("添加子任务..."), "R13 Second{Enter}");
    await waitFor(() => expect(pendingCreates.length).toBe(2));

    const [firstCreate, secondCreate] = pendingCreates.splice(0, 2);
    await act(async () => {
      secondCreate.resolve(okJson(secondCreate.created));
    });
    await act(async () => {
      firstCreate.resolve(okJson(firstCreate.created));
    });
    expect(
      inspector.getAllByRole("checkbox", { name: /^切换子任务/ }).map((el) => el.getAttribute("aria-label")),
    ).toEqual([
      "切换子任务「R13 Base」状态",
      "切换子任务「R13 Echo Fail」状态",
      "切换子任务「R13 Remote Checked」状态",
      "切换子任务「R13 First」状态",
      "切换子任务「R13 Second」状态",
    ]);
  }, 25_000);

  it("updates absorbed subtasks across consecutive GET refreshes before delayed POST settles, and preserves server order when reorder interleaves with out-of-order dual creates", async () => {
    const user = userEvent.setup();
    const dueIso = "2026-01-05T10:00:00Z";
    const subBase = {
      id: "st-r14-base",
      taskId: "t-r14-main",
      title: "R14 Base",
      isCompleted: false,
      position: 0,
      createdAt: "2026-01-05T10:00:00Z",
    };
    const subB = {
      id: "st-r14-b",
      taskId: "t-r14-main",
      title: "R14 B",
      isCompleted: false,
      position: 1,
      createdAt: "2026-01-05T10:00:00Z",
    };
    let serverTask: TaskDto = {
      ...RECURRING_TASK,
      id: "t-r14-main",
      projectId: null,
      title: "R14 Consecutive GET Task",
      dueAt: dueIso,
      subtasks: [subBase, subB],
    };

    let createSeq = 0;
    let deferCreateServerSave = false;
    const pendingCreates: Array<{
      title: string;
      created?: TaskDto["subtasks"][number];
      resolve: (res: Response) => void;
    }> = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const { pathname } = new URL(String(input), window.location.origin);
      const method = init?.method ?? "GET";
      if (pathname.endsWith("/summary")) return okJson(SUMMARY);
      if (pathname.endsWith("/projects")) return okJson({ items: PROJECTS });
      if (pathname.endsWith("/tags")) return okJson({ items: TAGS });
      if (pathname.endsWith("/members")) return okJson({ items: MEMBERS });
      if (pathname.endsWith("/tasks") && method === "GET") return okJson({ items: [serverTask] });
      if (pathname.endsWith(`/tasks/${serverTask.id}`) && method === "GET") return okJson(serverTask);
      if (pathname.endsWith("/subtasks") && method === "POST") {
        const { title } = JSON.parse(String(init?.body ?? "{}")) as { title: string };
        if (deferCreateServerSave) {
          return new Promise<Response>((resolve) => {
            pendingCreates.push({ title, resolve });
          });
        }
        createSeq += 1;
        const maxPos = serverTask.subtasks.reduce((m, s) => Math.max(m, s.position), -1);
        const created = {
          id: `st-r14-new-${createSeq}`,
          taskId: serverTask.id,
          title,
          isCompleted: false,
          position: maxPos + 1,
          createdAt: "2026-01-05T10:25:00Z",
        };
        serverTask = { ...serverTask, subtasks: [...serverTask.subtasks, created] };
        return new Promise<Response>((resolve) => {
          pendingCreates.push({ title, created, resolve });
        });
      }
      if (pathname.endsWith("/subtasks/reorder") && method === "POST") {
        const { orderedSubtaskIds } = JSON.parse(String(init?.body ?? "{}")) as {
          orderedSubtaskIds: string[];
        };
        const byId = new Map(serverTask.subtasks.map((s) => [s.id, s]));
        const next: TaskDto["subtasks"] = [];
        const seen = new Set<string>();
        for (const id of orderedSubtaskIds) {
          const found = byId.get(id);
          if (found) {
            seen.add(id);
            next.push({ ...found, position: next.length });
          }
        }
        for (const item of serverTask.subtasks) {
          if (!seen.has(item.id)) {
            next.push({ ...item, position: next.length });
          }
        }
        serverTask = { ...serverTask, subtasks: next };
        return okJson({ items: next });
      }
      return okJson({ items: [], unreadCount: 0 });
    });

    render(
      <ThemeProvider>
        <ToastProvider>
          <WorkspaceShell
            user={{ ...ADMIN_USER, themeMode: "light" }}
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

    // 1. I2: Interleaved reorder + dual creates (First initiated -> reorder [B, Base] confirmed -> Second initiated -> server saves First(2), Second(3) -> Second resolves first, First resolves second)
    //        => Order MUST be [R14 B, R14 Base, R14 First, R14 Second]!
    await user.click(await screen.findByRole("button", { name: "工作台" }));
    await user.click(await screen.findByRole("button", { name: /R14 Consecutive GET Task/ }));
    let inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));

    deferCreateServerSave = true;
    await user.type(inspector.getByPlaceholderText("添加子任务..."), "R14 First{Enter}");
    await waitFor(() => expect(pendingCreates.length).toBe(1));

    await user.click(inspector.getByRole("button", { name: "子任务「R14 Base」操作" }));
    await user.click(await screen.findByRole("menuitem", { name: "下移子任务" }));
    await waitFor(() =>
      expect(
        inspector.getAllByRole("checkbox", { name: /^切换子任务/ }).map((el) => el.getAttribute("aria-label")),
      ).toEqual([
        "切换子任务「R14 B」状态",
        "切换子任务「R14 Base」状态",
      ]),
    );

    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    await user.click(await screen.findByRole("button", { name: /R14 Consecutive GET Task/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    await user.type(inspector.getByPlaceholderText("添加子任务..."), "R14 Second{Enter}");
    await waitFor(() => expect(pendingCreates.length).toBe(2));

    // Server now persists First (pos 2) and Second (pos 3), then returns Second first and First second
    const [firstReq, secondReq] = pendingCreates.splice(0, 2);
    const firstCreated = {
      id: "st-r14-first",
      taskId: serverTask.id,
      title: firstReq.title,
      isCompleted: false,
      position: 2,
      createdAt: "2026-01-05T10:26:00Z",
    };
    const secondCreated = {
      id: "st-r14-second",
      taskId: serverTask.id,
      title: secondReq.title,
      isCompleted: false,
      position: 3,
      createdAt: "2026-01-05T10:26:01Z",
    };
    serverTask = {
      ...serverTask,
      subtasks: [...serverTask.subtasks, firstCreated, secondCreated],
    };
    await act(async () => {
      secondReq.resolve(okJson(secondCreated));
    });
    await act(async () => {
      firstReq.resolve(okJson(firstCreated));
    });
    expect(
      inspector.getAllByRole("checkbox", { name: /^切换子任务/ }).map((el) => el.getAttribute("aria-label")),
    ).toEqual([
      "切换子任务「R14 B」状态",
      "切换子任务「R14 Base」状态",
      "切换子任务「R14 First」状态",
      "切换子任务「R14 Second」状态",
    ]);

    // 2. I1: Consecutive GETs (GET #1 discovers Echo false -> remote client checks Echo -> GET #2 discovers Echo true -> delayed POST resolves with false OR fails 500)
    //        => Echo MUST remain checked in both Dashboard consecutive refresh and Inbox refresh!
    deferCreateServerSave = false;
    await user.type(inspector.getByPlaceholderText("添加子任务..."), "R14 Echo MultiGET{Enter}");
    await waitFor(() => expect(pendingCreates.length).toBe(1));
    const echoCreated = pendingCreates[0].created!;

    // GET #1 on Dashboard returns Echo isCompleted: false
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    await user.click(screen.getByRole("button", { name: "刷新统计" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "刷新统计" })).toBeEnabled());

    // Another client checks Echo on server; GET #2 on Dashboard returns Echo isCompleted: true
    serverTask = {
      ...serverTask,
      subtasks: serverTask.subtasks.map((s) =>
        s.id === echoCreated.id ? { ...s, isCompleted: true } : s,
      ),
    };
    await user.click(screen.getByRole("button", { name: "刷新统计" }));
    await user.click(await screen.findByRole("button", { name: /R14 Consecutive GET Task/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(await inspector.findByRole("checkbox", { name: /R14 Echo MultiGET/ })).toBeChecked();

    // Release delayed POST with stale isCompleted: false -> must remain checked!
    await act(async () => {
      const req = pendingCreates.shift()!;
      req.resolve(okJson(req.created!));
    });
    expect(inspector.getByRole("checkbox", { name: /R14 Echo MultiGET/ })).toBeChecked();

    // Repeat with Dashboard GET #1 (false) -> Inbox GET #2 (true) -> POST 500 failure -> must remain checked!
    await user.type(inspector.getByPlaceholderText("添加子任务..."), "R14 Echo Fail500{Enter}");
    await waitFor(() => expect(pendingCreates.length).toBe(1));
    const echoFailCreated = pendingCreates[0].created!;

    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    await user.click(screen.getByRole("button", { name: "刷新统计" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "刷新统计" })).toBeEnabled());

    serverTask = {
      ...serverTask,
      subtasks: serverTask.subtasks.map((s) =>
        s.id === echoFailCreated.id ? { ...s, isCompleted: true } : s,
      ),
    };
    await user.click(screen.getByRole("button", { name: /^收件箱/ }));
    await user.click(await within(screen.getByRole("main")).findByText("R14 Consecutive GET Task"));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(await inspector.findByRole("checkbox", { name: /R14 Echo Fail500/ })).toBeChecked();

    await act(async () => {
      pendingCreates.shift()!.resolve(
        new Response(JSON.stringify({ error: { code: "SERVER_ERROR", message: "POST dropped" } }), { status: 500, headers: { "Content-Type": "application/json" } }),
      );
    });
    expect(inspector.getByRole("checkbox", { name: /R14 Echo Fail500/ })).toBeChecked();
  }, 25_000);

  it("preserves server order when reorder resolves between dual creates, syncs Dashboard settledSeq for remote uncheck, and reconciles remote subtask deletion & parent rename across delayed POST", async () => {
    const user = userEvent.setup();
    const dueIso = "2026-01-05T10:00:00Z";
    const subBase = {
      id: "st-r15-base",
      taskId: "t-r15-main",
      title: "R15 Base",
      isCompleted: false,
      position: 0,
      createdAt: "2026-01-05T10:00:00Z",
    };
    const subB = {
      id: "st-r15-b",
      taskId: "t-r15-main",
      title: "R15 B",
      isCompleted: false,
      position: 1,
      createdAt: "2026-01-05T10:00:00Z",
    };
    let serverTask: TaskDto = {
      ...RECURRING_TASK,
      id: "t-r15-main",
      projectId: null,
      title: "R15 Initial Title",
      dueAt: dueIso,
      subtasks: [subBase, subB],
    };

    let holdCreate = false;
    let holdReorder = false;
    let holdTaskGets = false;
    let createSeq = 0;
    const pendingCreates: Array<{
      title: string;
      created?: TaskDto["subtasks"][number];
      resolve: (res: Response) => void;
    }> = [];
    const pendingReorders: Array<(res: Response) => void> = [];
    const pendingTaskGets: Array<{
      isDashboard: boolean;
      resolve: (res: Response) => void;
    }> = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const { pathname, searchParams } = new URL(String(input), window.location.origin);
      const method = init?.method ?? "GET";
      if (pathname.endsWith("/summary")) return okJson(SUMMARY);
      if (pathname.endsWith("/projects")) return okJson({ items: PROJECTS });
      if (pathname.endsWith("/tags")) return okJson({ items: TAGS });
      if (pathname.endsWith("/members")) return okJson({ items: MEMBERS });
      if (pathname.endsWith("/tasks") && method === "GET") {
        if (holdTaskGets) {
          const isDashboard = searchParams.get("includeArchived") === "true";
          return new Promise<Response>((resolve) => {
            pendingTaskGets.push({ isDashboard, resolve });
          });
        }
        return okJson({ items: [serverTask] });
      }
      if (pathname.endsWith(`/tasks/${serverTask.id}`) && method === "GET") {
        if (holdTaskGets) {
          return new Promise<Response>((resolve) => {
            pendingTaskGets.push({ isDashboard: false, resolve });
          });
        }
        return okJson(serverTask);
      }
      if (pathname.endsWith("/subtasks") && method === "POST") {
        const { title } = JSON.parse(String(init?.body ?? "{}")) as { title: string };
        if (holdCreate) {
          return new Promise<Response>((resolve) => {
            pendingCreates.push({ title, resolve });
          });
        }
        createSeq += 1;
        const maxPos = serverTask.subtasks.reduce((m, s) => Math.max(m, s.position), -1);
        const created = {
          id: `st-r15-new-${createSeq}`,
          taskId: serverTask.id,
          title,
          isCompleted: false,
          position: maxPos + 1,
          createdAt: "2026-01-05T10:30:00Z",
        };
        serverTask = { ...serverTask, subtasks: [...serverTask.subtasks, created] };
        return new Promise<Response>((resolve) => {
          pendingCreates.push({ title, created, resolve });
        });
      }
      if (pathname.endsWith("/subtasks/reorder") && method === "POST") {
        if (holdReorder) {
          holdReorder = false;
          return new Promise<Response>((resolve) => {
            pendingReorders.push(resolve);
          });
        }
        return okJson({ items: serverTask.subtasks });
      }
      if (pathname.includes("/subtasks/") && method === "PATCH") {
        const subId = pathname.split("/").at(-1)!;
        const patch = JSON.parse(String(init?.body ?? "{}")) as { isCompleted?: boolean };
        let updated = serverTask.subtasks.find((s) => s.id === subId)!;
        updated = { ...updated, ...patch };
        serverTask = {
          ...serverTask,
          subtasks: serverTask.subtasks.map((s) => (s.id === subId ? updated : s)),
        };
        return okJson(updated);
      }
      return okJson({ items: [], unreadCount: 0 });
    });

    render(
      <ThemeProvider>
        <ToastProvider>
          <WorkspaceShell
            user={{ ...ADMIN_USER, themeMode: "light" }}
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

    await user.click(await screen.findByRole("button", { name: "工作台" }));
    await user.click(await screen.findByRole("button", { name: /R15 Initial Title/ }));
    let inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));

    // 1. I1: First -> Reorder (delayed) -> Second; responses arrive Second(pos 3) -> Reorder([B(0), Base(1)]) -> First(pos 2)
    //        => Order MUST be [R15 B, R15 Base, R15 First, R15 Second] (Reorder must NOT clobber Second's pos 3 to 2!)
    holdCreate = true;
    holdReorder = true;
    await user.type(inspector.getByPlaceholderText("添加子任务..."), "R15 First{Enter}");
    await waitFor(() => expect(pendingCreates.length).toBe(1));

    await user.click(inspector.getByRole("button", { name: "子任务「R15 Base」操作" }));
    await user.click(await screen.findByRole("menuitem", { name: "下移子任务" }));
    await waitFor(() => expect(pendingReorders.length).toBe(1));

    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    await user.click(await screen.findByRole("button", { name: /R15 Initial Title/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    await user.type(inspector.getByPlaceholderText("添加子任务..."), "R15 Second{Enter}");
    await waitFor(() => expect(pendingCreates.length).toBe(2));

    const [firstReq, secondReq] = pendingCreates.splice(0, 2);
    const reorderedBase = [{ ...subB, position: 0 }, { ...subBase, position: 1 }];
    const firstCreated = {
      id: "st-r15-first",
      taskId: serverTask.id,
      title: firstReq.title,
      isCompleted: false,
      position: 2,
      createdAt: "2026-01-05T10:31:00Z",
    };
    const secondCreated = {
      id: "st-r15-second",
      taskId: serverTask.id,
      title: secondReq.title,
      isCompleted: false,
      position: 3,
      createdAt: "2026-01-05T10:31:01Z",
    };
    serverTask = { ...serverTask, subtasks: [...reorderedBase, firstCreated, secondCreated] };

    await act(async () => {
      secondReq.resolve(okJson(secondCreated));
    });
    await act(async () => {
      pendingReorders.shift()!(okJson({ items: reorderedBase }));
    });
    await act(async () => {
      firstReq.resolve(okJson(firstCreated));
    });
    expect(
      inspector.getAllByRole("checkbox", { name: /^切换子任务/ }).map((el) => el.getAttribute("aria-label")),
    ).toEqual([
      "切换子任务「R15 B」状态",
      "切换子任务「R15 Base」状态",
      "切换子任务「R15 First」状态",
      "切换子任务「R15 Second」状态",
    ]);

    // 2. I2: Delay Echo POST -> locally check Base (PATCH confirms) -> remote unchecks Base -> Refresh Dashboard (controlled GET)
    //        -> verify Base is ALREADY unchecked BEFORE releasing Echo POST, and stays unchecked after POST while auto-refresh is held!
    holdCreate = false;
    await user.type(inspector.getByPlaceholderText("添加子任务..."), "R15 Echo Sync{Enter}");
    await waitFor(() => expect(pendingCreates.length).toBe(1));

    await user.click(inspector.getByRole("checkbox", { name: /R15 Base/ }));
    await waitFor(() => expect(inspector.getByRole("checkbox", { name: /R15 Base/ })).toBeChecked());

    // Remote client unchecks Base
    serverTask = {
      ...serverTask,
      subtasks: serverTask.subtasks.map((s) =>
        s.id === subBase.id ? { ...s, isCompleted: false } : s,
      ),
    };
    holdTaskGets = true;
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    await user.click(screen.getByRole("button", { name: "刷新统计" }));
    await waitFor(() => expect(pendingTaskGets.length).toBe(1));
    await act(async () => {
      pendingTaskGets.shift()!.resolve(okJson({ items: [serverTask] }));
    });

    // BEFORE releasing Echo POST: Dashboard/Inspector MUST already reflect remote uncheck (catches lagged settledSeq!)
    await user.click(await screen.findByRole("button", { name: /R15 Initial Title/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(inspector.getByRole("checkbox", { name: /R15 Base/ })).not.toBeChecked();

    // Release Echo POST while holding post-POST auto-refresh -> baseline MUST stay unchecked!
    await act(async () => {
      const req = pendingCreates.shift()!;
      req.resolve(okJson(req.created!));
    });
    expect(inspector.getByRole("checkbox", { name: /R15 Base/ })).not.toBeChecked();
    await act(async () => {
      while (pendingTaskGets.length > 0) {
        pendingTaskGets.shift()!.resolve(okJson({ items: [serverTask] }));
      }
    });
    holdTaskGets = false;

    // 3. I3 & I4 (POST 200): Delay Echo2 POST -> Dashboard GET discovers Echo2 -> remote deletes R15 B AND renames parent
    //             -> switch to Inbox -> hold follow-up GETs -> release Echo2 POST (200) -> B stays gone AND title stays updated!
    await user.type(inspector.getByPlaceholderText("添加子任务..."), "R15 Echo Remote{Enter}");
    await waitFor(() => expect(pendingCreates.length).toBe(1));

    holdTaskGets = true;
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    await user.click(screen.getByRole("button", { name: "刷新统计" }));
    await waitFor(() => expect(pendingTaskGets.length).toBe(1));
    await act(async () => {
      pendingTaskGets.shift()!.resolve(okJson({ items: [serverTask] }));
    });
    holdTaskGets = false;

    serverTask = {
      ...serverTask,
      title: "R15 Remote Title",
      subtasks: serverTask.subtasks.filter((s) => s.id !== subB.id),
    };
    await user.click(screen.getByRole("button", { name: /^收件箱/ }));
    await user.click(await within(screen.getByRole("main")).findByText("R15 Remote Title"));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(inspector.queryByText("R15 B")).not.toBeInTheDocument();
    expect(inspector.getByRole("textbox", { name: "任务标题" })).toHaveValue("R15 Remote Title");

    holdTaskGets = true;
    await act(async () => {
      const req = pendingCreates.shift()!;
      req.resolve(okJson(req.created!));
    });
    expect(inspector.queryByText("R15 B")).not.toBeInTheDocument();
    expect(inspector.getByRole("textbox", { name: "任务标题" })).toHaveValue("R15 Remote Title");
    await act(async () => {
      while (pendingTaskGets.length > 0) {
        pendingTaskGets.shift()!.resolve(okJson({ items: [serverTask] }));
      }
    });
    holdTaskGets = false;

    // 4. I3 & I4 (POST 500): delay Echo3 POST -> remote deletes R15 First AND renames parent -> switch to Dashboard (controlled GET)
    //    -> hold post-rollback auto-refresh -> release Echo3 POST 500 -> assert rollback baseline BEFORE auto-refresh resolves!
    await user.type(inspector.getByPlaceholderText("添加子任务..."), "R15 Echo Fail500{Enter}");
    await waitFor(() => expect(pendingCreates.length).toBe(1));

    serverTask = {
      ...serverTask,
      title: "R15 Remote Rollback Title",
      subtasks: serverTask.subtasks.filter((s) => s.id !== firstCreated.id),
    };
    holdTaskGets = true;
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    await user.click(screen.getByRole("button", { name: "工作台" }));
    await waitFor(() => expect(pendingTaskGets.some((g) => g.isDashboard)).toBe(true));
    await act(async () => {
      while (pendingTaskGets.length > 0) {
        pendingTaskGets.shift()!.resolve(okJson({ items: [serverTask] }));
      }
    });
    expect(await screen.findByRole("button", { name: /R15 Remote Rollback Title/ })).toBeVisible();

    // Keep holdTaskGets = true so auto-refresh on rollback is HELD while asserting the rolled-back state directly!
    await act(async () => {
      pendingCreates.shift()!.resolve(
        new Response(JSON.stringify({ error: { code: "SERVER_ERROR", message: "Create failed" } }), { status: 500, headers: { "Content-Type": "application/json" } }),
      );
    });
    expect(screen.getByRole("button", { name: /R15 Remote Rollback Title/ })).toBeVisible();
    await user.click(screen.getByRole("button", { name: /R15 Remote Rollback Title/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(inspector.queryByText("R15 First")).not.toBeInTheDocument();
    expect(inspector.getByRole("textbox", { name: "任务标题" })).toHaveValue("R15 Remote Rollback Title");
    await act(async () => {
      while (pendingTaskGets.length > 0) {
        const g = pendingTaskGets.shift()!;
        g.resolve(g.isDashboard ? okJson({ items: [serverTask] }) : okJson(serverTask));
      }
    });
  }, 25_000);

  it("blocks stale list, delayed POST, delayed reorder, and 404 PATCH from resurrecting remotely deleted subtasks, and preserves confirmed creates across Dashboard reopen", async () => {
    const user = userEvent.setup();
    const dueIso = "2026-01-05T10:00:00Z";
    const subBase = {
      id: "st-r16-base",
      taskId: "t-r16-main",
      title: "R16 Base",
      isCompleted: false,
      position: 0,
      createdAt: "2026-01-05T10:00:00Z",
    };
    const subB = {
      id: "st-r16-b",
      taskId: "t-r16-main",
      title: "R16 B",
      isCompleted: false,
      position: 1,
      createdAt: "2026-01-05T10:00:00Z",
    };
    const subC = {
      id: "st-r16-c",
      taskId: "t-r16-main",
      title: "R16 C",
      isCompleted: false,
      position: 2,
      createdAt: "2026-01-05T10:00:00Z",
    };
    const subD = {
      id: "st-r16-d",
      taskId: "t-r16-main",
      title: "R16 D",
      isCompleted: false,
      position: 3,
      createdAt: "2026-01-05T10:00:00Z",
    };
    let serverTask: TaskDto = {
      ...RECURRING_TASK,
      id: "t-r16-main",
      projectId: null,
      title: "R16 Main Task",
      dueAt: dueIso,
      subtasks: [subBase, subB, subC, subD],
    };

    let holdTaskGets = false;
    let holdSubPatches = false;
    let holdSubCreates = false;
    let holdSubReorders = false;
    let createSeq = 0;
    const pendingTaskGets: Array<{ isDetail: boolean; resolve: (res: Response) => void }> = [];
    const pendingSubPatches: Array<{ subId: string; patch: { isCompleted?: boolean }; resolve: (res: Response) => void }> = [];
    const pendingSubCreates: Array<{ title: string; created: TaskDto["subtasks"][number]; resolve: (res: Response) => void }> = [];
    const pendingSubReorders: Array<(res: Response) => void> = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const { pathname } = new URL(String(input), window.location.origin);
      const method = init?.method ?? "GET";
      if (pathname.endsWith("/summary")) return okJson(SUMMARY);
      if (pathname.endsWith("/projects")) return okJson({ items: PROJECTS });
      if (pathname.endsWith("/tags")) return okJson({ items: TAGS });
      if (pathname.endsWith("/members")) return okJson({ items: MEMBERS });
      if (pathname.endsWith("/tasks") && method === "GET") {
        if (holdTaskGets) {
          return new Promise<Response>((resolve) => {
            pendingTaskGets.push({ isDetail: false, resolve });
          });
        }
        return okJson({ items: [serverTask] });
      }
      if (pathname.endsWith(`/tasks/${serverTask.id}`) && method === "GET") {
        if (holdTaskGets) {
          return new Promise<Response>((resolve) => {
            pendingTaskGets.push({ isDetail: true, resolve });
          });
        }
        return okJson(serverTask);
      }
      if (pathname.endsWith("/subtasks") && method === "POST") {
        const { title } = JSON.parse(String(init?.body ?? "{}")) as { title: string };
        createSeq += 1;
        const maxPos = serverTask.subtasks.reduce((m, s) => Math.max(m, s.position), -1);
        const created = {
          id: `st-r16-new-${createSeq}`,
          taskId: serverTask.id,
          title,
          isCompleted: false,
          position: maxPos + 1,
          createdAt: "2026-01-05T10:30:00Z",
        };
        if (holdSubCreates) {
          return new Promise<Response>((resolve) => {
            pendingSubCreates.push({ title, created, resolve });
          });
        }
        serverTask = { ...serverTask, subtasks: [...serverTask.subtasks, created] };
        return okJson(created);
      }
      if (pathname.endsWith("/subtasks/reorder") && method === "POST") {
        if (holdSubReorders) {
          return new Promise<Response>((resolve) => {
            pendingSubReorders.push(resolve);
          });
        }
        return okJson({ items: serverTask.subtasks });
      }
      if (pathname.includes("/subtasks/") && method === "PATCH") {
        const subId = pathname.split("/").at(-1)!;
        const patch = JSON.parse(String(init?.body ?? "{}")) as { isCompleted?: boolean };
        if (holdSubPatches) {
          return new Promise<Response>((resolve) => {
            pendingSubPatches.push({ subId, patch, resolve });
          });
        }
        const existing = serverTask.subtasks.find((s) => s.id === subId);
        if (!existing) {
          return new Response(
            JSON.stringify({ error: { code: "SUBTASK_NOT_FOUND", message: "Subtask not found" } }),
            { status: 404, headers: { "Content-Type": "application/json" } },
          );
        }
        const updated = { ...existing, ...patch };
        serverTask = {
          ...serverTask,
          subtasks: serverTask.subtasks.map((s) => (s.id === subId ? updated : s)),
        };
        return okJson(updated);
      }
      return okJson({ items: [], unreadCount: 0 });
    });

    const flushGets = async () => {
      await act(async () => {
        while (pendingTaskGets.length > 0) {
          const g = pendingTaskGets.shift()!;
          g.resolve(g.isDetail ? okJson(serverTask) : okJson({ items: [serverTask] }));
        }
      });
    };

    render(
      <ThemeProvider>
        <ToastProvider>
          <WorkspaceShell
            user={{ ...ADMIN_USER, themeMode: "light" }}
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

    // Load Inbox first so tasksRef caches [Base, B, C, D], then switch to Dashboard
    expect(await within(screen.getByRole("main")).findByText("R16 Main Task")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "工作台" }));
    await user.click(await screen.findByRole("button", { name: /R16 Main Task/ }));
    let inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));

    // 1. R16-I1: On Dashboard, start delayed POST + delayed Base PATCH -> close Inspector -> remote deletes B
    //    -> refresh Dashboard (controlled GET) -> release Base PATCH while POST stays in flight -> reopen Inspector -> B MUST stay gone!
    holdSubCreates = true;
    holdSubPatches = true;
    await user.type(inspector.getByPlaceholderText("添加子任务..."), "R16 Keep Alive{Enter}");
    await waitFor(() => expect(pendingSubCreates.length).toBe(1));
    await user.click(inspector.getByRole("checkbox", { name: /R16 Base/ }));
    await waitFor(() => expect(pendingSubPatches.length).toBe(1));

    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    serverTask = {
      ...serverTask,
      subtasks: serverTask.subtasks.filter((s) => s.id !== subB.id),
    };
    holdTaskGets = true;
    await user.click(screen.getByRole("button", { name: "刷新统计" }));
    await waitFor(() => expect(pendingTaskGets.length).toBe(1));
    await flushGets();

    // Release Base PATCH while POST stays pending
    const basePatch = pendingSubPatches.shift()!;
    const updatedBase = { ...subBase, isCompleted: true };
    serverTask = {
      ...serverTask,
      subtasks: serverTask.subtasks.map((s) => (s.id === subBase.id ? updatedBase : s)),
    };
    await act(async () => {
      basePatch.resolve(okJson(updatedBase));
    });

    await user.click(screen.getByRole("button", { name: /R16 Main Task/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(inspector.queryByText("R16 B")).not.toBeInTheDocument();
    expect(inspector.getByRole("checkbox", { name: /R16 Base/ })).toBeChecked();

    // Finish the pending POST cleanly (server creates it)
    const keepAliveReq = pendingSubCreates.shift()!;
    serverTask = { ...serverTask, subtasks: [...serverTask.subtasks, keepAliveReq.created] };
    await act(async () => {
      keepAliveReq.resolve(okJson(keepAliveReq.created));
    });
    expect(inspector.queryByText("R16 B")).not.toBeInTheDocument();
    expect(inspector.getByText("R16 Keep Alive")).toBeVisible();
    await flushGets();
    holdTaskGets = false;

    // 2. R16-I2a: Delayed POST X (discovered by Dashboard GET #1, then remotely deleted, confirmed gone by Inbox GET #2)
    //    + concurrent unseen POST Y (never seen by GET #2) -> release X 200 & Y 200 while holding follow-up GETs:
    //    X MUST NOT resurrect, while unseen Y MUST appear!
    await user.type(inspector.getByPlaceholderText("添加子任务..."), "R16 Ephemeral X{Enter}");
    await waitFor(() => expect(pendingSubCreates.length).toBe(1));
    const postX = pendingSubCreates.shift()!;
    serverTask = { ...serverTask, subtasks: [...serverTask.subtasks, postX.created] };

    // Dashboard GET #1 discovers X
    holdTaskGets = true;
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    await user.click(screen.getByRole("button", { name: "刷新统计" }));
    await waitFor(() => expect(pendingTaskGets.length).toBe(1));
    await flushGets();

    // Remote deletes X; user opens task and starts concurrent unseen POST Y before Inbox GET #2
    await user.click(screen.getByRole("button", { name: /R16 Main Task/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(inspector.getByText("R16 Ephemeral X")).toBeVisible();
    await user.type(inspector.getByPlaceholderText("添加子任务..."), "R16 Unseen Y{Enter}");
    await waitFor(() => expect(pendingSubCreates.length).toBe(1));
    const postY = pendingSubCreates.shift()!;

    serverTask = {
      ...serverTask,
      subtasks: serverTask.subtasks.filter((s) => s.id !== postX.created.id),
    };
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    await user.click(screen.getByRole("button", { name: /^收件箱/ }));
    await waitFor(() => expect(pendingTaskGets.length).toBe(1));
    await flushGets();

    await user.click(await within(screen.getByRole("main")).findByText("R16 Main Task"));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(inspector.queryByText("R16 Ephemeral X")).not.toBeInTheDocument();

    // Release delayed POST X 200 -> MUST NOT resurrect X!
    await act(async () => {
      postX.resolve(okJson(postX.created));
    });
    expect(inspector.queryByText("R16 Ephemeral X")).not.toBeInTheDocument();

    // Release unseen POST Y 200 -> MUST insert Y!
    serverTask = { ...serverTask, subtasks: [...serverTask.subtasks, postY.created] };
    await act(async () => {
      postY.resolve(okJson(postY.created));
    });
    expect(inspector.queryByText("R16 Ephemeral X")).not.toBeInTheDocument();
    expect(inspector.getByText("R16 Unseen Y")).toBeVisible();
    await flushGets();
    holdTaskGets = false;

    // 3. R16-I2b: Delayed Reorder returning deleted R16 C after Inbox GET confirmed C gone -> MUST NOT resurrect C!
    holdSubReorders = true;
    await user.click(inspector.getByRole("button", { name: "子任务「R16 Base」操作" }));
    await user.click(await screen.findByRole("menuitem", { name: "下移子任务" }));
    await waitFor(() => expect(pendingSubReorders.length).toBe(1));

    const staleReorderItems = [
      { ...subC, position: 0 },
      { ...updatedBase, position: 1 },
      { ...subD, position: 2 },
      { ...keepAliveReq.created, position: 3 },
      { ...postY.created, position: 4 },
    ];
    serverTask = {
      ...serverTask,
      subtasks: serverTask.subtasks.filter((s) => s.id !== subC.id),
    };
    holdTaskGets = true;
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    await user.click(screen.getByRole("button", { name: "工作台" }));
    await waitFor(() => expect(pendingTaskGets.length).toBe(1));
    await flushGets();

    await user.click(screen.getByRole("button", { name: /R16 Main Task/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(inspector.queryByText("R16 C")).not.toBeInTheDocument();

    await act(async () => {
      pendingSubReorders.shift()!(okJson({ items: staleReorderItems }));
    });
    expect(inspector.queryByText("R16 C")).not.toBeInTheDocument();
    await flushGets();
    holdTaskGets = false;

    // 4. R16-I3: Pending PATCH on R16 D -> remote deletes D -> Inbox GET observes D absent (protected while PATCH pending)
    //    -> PATCH returns 404 SUBTASK_NOT_FOUND -> D MUST disappear IMMEDIATELY (even with follow-up GETs held)!
    await user.click(inspector.getByRole("checkbox", { name: /R16 D/ }));
    await waitFor(() => expect(pendingSubPatches.length).toBe(1));

    serverTask = {
      ...serverTask,
      subtasks: serverTask.subtasks.filter((s) => s.id !== subD.id),
    };
    holdTaskGets = true;
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    await user.click(screen.getByRole("button", { name: /^收件箱/ }));
    await waitFor(() => expect(pendingTaskGets.length).toBe(1));
    await flushGets();

    await user.click(await within(screen.getByRole("main")).findByText("R16 Main Task"));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));

    // Reject PATCH with real backend 404 SUBTASK_NOT_FOUND while holding all subsequent GETs
    await act(async () => {
      pendingSubPatches.shift()!.resolve(
        new Response(
          JSON.stringify({ error: { code: "SUBTASK_NOT_FOUND", message: "Subtask not found" } }),
          { status: 404, headers: { "Content-Type": "application/json" } },
        ),
      );
    });
    expect(inspector.queryByText("R16 D")).not.toBeInTheDocument();
    await flushGets();
    holdTaskGets = false;

    // 5. R16-I4: On Dashboard, two concurrent creates (One & Two) -> release One 200 while Two stays in flight
    //    -> close & reopen the SAME task on Dashboard -> One MUST remain visible (not lost from missing overlay)!
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    await user.click(screen.getByRole("button", { name: "工作台" }));
    await user.click(await screen.findByRole("button", { name: /R16 Main Task/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));

    await user.type(inspector.getByPlaceholderText("添加子任务..."), "R16 Dual One{Enter}");
    await waitFor(() => expect(pendingSubCreates.length).toBe(1));
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    await user.click(screen.getByRole("button", { name: /R16 Main Task/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    await user.type(inspector.getByPlaceholderText("添加子任务..."), "R16 Dual Two{Enter}");
    await waitFor(() => expect(pendingSubCreates.length).toBe(2));

    const [dualOne, dualTwo] = pendingSubCreates.splice(0, 2);
    serverTask = { ...serverTask, subtasks: [...serverTask.subtasks, dualOne.created] };
    await act(async () => {
      dualOne.resolve(okJson(dualOne.created));
    });
    expect(inspector.getByText("R16 Dual One")).toBeVisible();

    // Keep dualTwo in flight -> close & reopen task from Dashboard -> Dual One MUST still be visible!
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    await user.click(screen.getByRole("button", { name: /R16 Main Task/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(inspector.getByText("R16 Dual One")).toBeVisible();

    // Finish dualTwo cleanly
    serverTask = { ...serverTask, subtasks: [...serverTask.subtasks, dualTwo.created] };
    await act(async () => {
      dualTwo.resolve(okJson(dualTwo.created));
    });
    expect(inspector.getByText("R16 Dual One")).toBeVisible();
    expect(inspector.getByText("R16 Dual Two")).toBeVisible();
  }, 25_000);

  it("isolates remote-delete PATCH/DELETE branches, blocks stale detail GET after remote delete, preserves GET-discovered subtasks across parent PATCH, orders cross-endpoint reads, and skips superseded subtask deltas", async () => {
    const user = userEvent.setup();
    const wid = "55555555-5555-4555-8555-555555555555";
    const tid = "66666666-6666-4666-8666-666666666666";
    const uuidWs = { ...ADMIN_WORKSPACE, id: wid };
    const dueIso = "2026-01-05T10:00:00Z";
    const makeSub = (id: string, title: string, position: number, isCompleted = false) => ({
      id,
      taskId: tid,
      title,
      isCompleted,
      position,
      createdAt: "2026-01-05T10:00:00Z",
    });
    const subBase = makeSub("st-r17-base", "R17 Base", 0);
    const subOnly404 = makeSub("st-r17-only404", "R17 Only404", 1);
    const subGet200 = makeSub("st-r17-get200", "R17 Get200", 2);
    const subGet500 = makeSub("st-r17-get500", "R17 Get500", 3);
    const subDel404 = makeSub("st-r17-del404", "R17 Del404", 4);
    const subJump404 = makeSub("st-r17-jump404", "R17 Jump404", 5);
    const subJump200 = makeSub("st-r17-jump200", "R17 Jump200", 6);
    const subRemoteD = makeSub("st-r17-remoted", "R17 RemoteD", 7);

    let serverTask: TaskDto = {
      ...RECURRING_TASK,
      id: tid,
      workspaceId: wid,
      projectId: null,
      title: "R17 Initial",
      dueAt: dueIso,
      subtasks: [subBase, subOnly404, subGet200, subGet500, subDel404, subJump404, subJump200],
    };

    const jumpNotification = {
      id: "n-r17-jump",
      workspaceId: wid,
      userId: ADMIN_USER.id,
      taskId: tid,
      type: "reminder_due" as const,
      title: "R17 Jump Notif",
      message: "R17 Initial",
      taskTitle: "R17 Jump Notif",
      hasDueAt: true,
      actorDisplayName: null,
      isRead: false,
      createdAt: "2026-01-05T10:00:00Z",
      readAt: null,
    } satisfies NotificationDto;

    let holdListGets = false;
    let holdDetailGets = false;
    let holdParentPatches = false;
    let holdSubPatches = false;
    let holdSubDeletes = false;
    let holdSubCreates = false;
    let createSeq = 0;

    const pendingListGets: Array<(res: Response) => void> = [];
    const pendingDetailGets: Array<(res: Response) => void> = [];
    const pendingParentPatches: Array<{ body: Record<string, unknown>; resolve: (res: Response) => void }> = [];
    const pendingSubPatches: Array<{ subId: string; patch: { isCompleted?: boolean }; resolve: (res: Response) => void }> = [];
    const pendingSubDeletes: Array<{ subId: string; resolve: (res: Response) => void }> = [];
    const pendingSubCreates: Array<{ title: string; created: TaskDto["subtasks"][number]; resolve: (res: Response) => void }> = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const { pathname } = new URL(String(input), window.location.origin);
      const method = init?.method ?? "GET";
      if (pathname.endsWith("/summary")) return okJson({ ...SUMMARY, unreadNotificationCount: 1 });
      if (pathname.endsWith("/projects")) return okJson({ items: PROJECTS.map((p) => ({ ...p, workspaceId: wid })) });
      if (pathname.endsWith("/tags")) return okJson({ items: TAGS.map((tg) => ({ ...tg, workspaceId: wid })) });
      if (pathname.endsWith("/members")) return okJson({ items: MEMBERS });
      if (pathname.endsWith("/notifications") && method === "GET") {
        return okJson({ items: [jumpNotification], unreadCount: 1 });
      }
      if (pathname.includes("/notifications/") && method === "POST") {
        return okJson({ ...jumpNotification, isRead: true, readAt: "2026-01-05T10:05:00Z" });
      }
      if (pathname.endsWith("/tasks") && method === "GET") {
        if (holdListGets) {
          return new Promise<Response>((resolve) => {
            pendingListGets.push(resolve);
          });
        }
        return okJson({ items: [serverTask] });
      }
      if (pathname.endsWith(`/tasks/${tid}`) && method === "GET") {
        if (holdDetailGets) {
          return new Promise<Response>((resolve) => {
            pendingDetailGets.push(resolve);
          });
        }
        return okJson(serverTask);
      }
      if (pathname.endsWith(`/tasks/${tid}`) && method === "PATCH") {
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        if (holdParentPatches) {
          return new Promise<Response>((resolve) => {
            pendingParentPatches.push({ body, resolve });
          });
        }
        serverTask = { ...serverTask, ...body } as TaskDto;
        return okJson({ task: serverTask, spawnedRecurringTask: null });
      }
      if (pathname.endsWith("/subtasks") && method === "POST") {
        const { title } = JSON.parse(String(init?.body ?? "{}")) as { title: string };
        createSeq += 1;
        const maxPos = serverTask.subtasks.reduce((m, s) => Math.max(m, s.position), -1);
        const created = makeSub(`st-r17-new-${createSeq}`, title, maxPos + 1);
        if (holdSubCreates) {
          return new Promise<Response>((resolve) => {
            pendingSubCreates.push({ title, created, resolve });
          });
        }
        serverTask = { ...serverTask, subtasks: [...serverTask.subtasks, created] };
        return okJson(created);
      }
      if (pathname.includes("/subtasks/") && method === "PATCH") {
        const subId = pathname.split("/").at(-1)!;
        const patch = JSON.parse(String(init?.body ?? "{}")) as { isCompleted?: boolean };
        if (holdSubPatches) {
          return new Promise<Response>((resolve) => {
            pendingSubPatches.push({ subId, patch, resolve });
          });
        }
        const existing = serverTask.subtasks.find((s) => s.id === subId);
        if (!existing) {
          return new Response(
            JSON.stringify({ error: { code: "SUBTASK_NOT_FOUND", message: "Subtask not found" } }),
            { status: 404, headers: { "Content-Type": "application/json" } },
          );
        }
        const updated = { ...existing, ...patch };
        serverTask = {
          ...serverTask,
          subtasks: serverTask.subtasks.map((s) => (s.id === subId ? updated : s)),
        };
        return okJson(updated);
      }
      if (pathname.includes("/subtasks/") && method === "DELETE") {
        const subId = pathname.split("/").at(-1)!;
        if (holdSubDeletes) {
          return new Promise<Response>((resolve) => {
            pendingSubDeletes.push({ subId, resolve });
          });
        }
        serverTask = {
          ...serverTask,
          subtasks: serverTask.subtasks.filter((s) => s.id !== subId),
        };
        return new Response(null, { status: 204 });
      }
      return okJson({ items: [], unreadCount: 0 });
    });

    const flushListGets = async () => {
      await act(async () => {
        while (pendingListGets.length > 0) {
          pendingListGets.shift()!(okJson({ items: [serverTask] }));
        }
      });
    };

    const triggerTaskHashJump = async () => {
      await act(async () => {
        window.history.replaceState(null, "", `#task/${wid}/${tid}`);
        window.dispatchEvent(new HashChangeEvent("hashchange"));
      });
    };

    render(
      <ThemeProvider>
        <ToastProvider>
          <WorkspaceShell
            user={{ ...ADMIN_USER, themeMode: "light" }}
            workspaces={[uuidWs]}
            activeWorkspace={uuidWs}
            onSelectWorkspace={vi.fn()}
            onWorkspaceUpdated={vi.fn()}
            onWorkspaceCreatedOrJoined={vi.fn()}
            onLeftWorkspace={vi.fn()}
            onLogout={vi.fn()}
          />
        </ToastProvider>
      </ThemeProvider>,
    );

    await user.click(await screen.findByRole("button", { name: "工作台" }));
    await user.click(await screen.findByRole("button", { name: /R17 Initial/ }));
    let inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));

    // --- N1-a: Standalone PATCH 404 SUBTASK_NOT_FOUND (NO prior GET observing absence) ---
    holdSubPatches = true;
    holdListGets = true;
    holdDetailGets = true;
    await user.click(inspector.getByRole("checkbox", { name: /R17 Only404/ }));
    await waitFor(() => expect(pendingSubPatches.length).toBe(1));
    serverTask = { ...serverTask, subtasks: serverTask.subtasks.filter((s) => s.id !== subOnly404.id) };
    await act(async () => {
      pendingSubPatches.shift()!.resolve(
        new Response(JSON.stringify({ error: { code: "SUBTASK_NOT_FOUND", message: "Subtask not found" } }), { status: 404, headers: { "Content-Type": "application/json" } }),
      );
    });
    expect(inspector.queryByText("R17 Only404")).not.toBeInTheDocument();
    await flushListGets();
    await act(async () => {
      while (pendingDetailGets.length > 0) pendingDetailGets.shift()!(okJson(serverTask));
    });

    // --- N1-b: GET observes absence -> delayed PATCH 200 (NOT 404!) ---
    await user.click(inspector.getByRole("checkbox", { name: /R17 Get200/ }));
    await waitFor(() => expect(pendingSubPatches.length).toBe(1));
    serverTask = { ...serverTask, subtasks: serverTask.subtasks.filter((s) => s.id !== subGet200.id) };
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    await user.click(screen.getByRole("button", { name: "刷新统计" }));
    await waitFor(() => expect(pendingListGets.length).toBe(1));
    await flushListGets();
    await user.click(screen.getByRole("button", { name: /R17 Initial/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    await act(async () => {
      pendingSubPatches.shift()!.resolve(okJson({ ...subGet200, isCompleted: true }));
    });
    expect(inspector.queryByText("R17 Get200")).not.toBeInTheDocument();
    await flushListGets();

    // --- N1-c: GET observes absence -> delayed PATCH 500 SERVER_ERROR (NOT 404!) ---
    await user.click(inspector.getByRole("checkbox", { name: /R17 Get500/ }));
    await waitFor(() => expect(pendingSubPatches.length).toBe(1));
    serverTask = { ...serverTask, subtasks: serverTask.subtasks.filter((s) => s.id !== subGet500.id) };
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    await user.click(screen.getByRole("button", { name: "刷新统计" }));
    await waitFor(() => expect(pendingListGets.length).toBe(1));
    await flushListGets();
    await user.click(screen.getByRole("button", { name: /R17 Initial/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    await act(async () => {
      pendingSubPatches.shift()!.resolve(
        new Response(JSON.stringify({ error: { code: "SERVER_ERROR", message: "Transient failure" } }), { status: 500, headers: { "Content-Type": "application/json" } }),
      );
    });
    expect(inspector.queryByText("R17 Get500")).not.toBeInTheDocument();
    await flushListGets();
    await act(async () => {
      while (pendingDetailGets.length > 0) pendingDetailGets.shift()!(okJson(serverTask));
    });

    // --- N1-d: Standalone DELETE 404 SUBTASK_NOT_FOUND stays deleted ---
    holdSubDeletes = true;
    await user.click(inspector.getByRole("button", { name: "子任务「R17 Del404」操作" }));
    await user.click(await screen.findByRole("menuitem", { name: "删除子任务「R17 Del404」" }));
    await waitFor(() => expect(pendingSubDeletes.length).toBe(1));
    serverTask = { ...serverTask, subtasks: serverTask.subtasks.filter((s) => s.id !== subDel404.id) };
    await act(async () => {
      pendingSubDeletes.shift()!.resolve(
        new Response(JSON.stringify({ error: { code: "SUBTASK_NOT_FOUND", message: "Subtask not found" } }), { status: 404, headers: { "Content-Type": "application/json" } }),
      );
    });
    expect(inspector.queryByText("R17 Del404")).not.toBeInTheDocument();
    await flushListGets();
    holdSubDeletes = false;

    // --- R17-I1a: Delayed detail GET after PATCH 404 + Dashboard refresh prune MUST re-fetch and NOT resurrect R17 Jump404 ---
    const staleBeforeJump404 = { ...serverTask };
    await user.click(inspector.getByRole("checkbox", { name: /R17 Jump404/ }));
    await waitFor(() => expect(pendingSubPatches.length).toBe(1));
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));

    await triggerTaskHashJump();
    await waitFor(() => expect(pendingDetailGets.length).toBe(1));
    const staleDetailReq1 = pendingDetailGets.shift()!;

    serverTask = { ...serverTask, subtasks: serverTask.subtasks.filter((s) => s.id !== subJump404.id) };
    await act(async () => {
      pendingSubPatches.shift()!.resolve(
        new Response(JSON.stringify({ error: { code: "SUBTASK_NOT_FOUND", message: "Subtask not found" } }), { status: 404, headers: { "Content-Type": "application/json" } }),
      );
    });
    // Complete Dashboard refresh first so settled sync entry is pruned!
    await waitFor(() => expect(pendingListGets.length).toBeGreaterThanOrEqual(1));
    await flushListGets();

    // Release stale detail GET #1 (containing R17 Jump404) -> fetchFreshTaskForJump MUST re-fetch fresh snapshot!
    await act(async () => {
      staleDetailReq1(okJson(staleBeforeJump404));
    });
    await waitFor(() => expect(pendingDetailGets.length).toBe(1));
    await act(async () => {
      pendingDetailGets.shift()!(okJson(serverTask));
    });
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(inspector.queryByText("R17 Jump404")).not.toBeInTheDocument();

    // --- R17-I1b: Delayed detail GET after Dashboard GET absence + PATCH 200 MUST NOT resurrect R17 Jump200 ---
    const staleBeforeJump200 = { ...serverTask };
    await user.click(inspector.getByRole("checkbox", { name: /R17 Jump200/ }));
    await waitFor(() => expect(pendingSubPatches.length).toBe(1));
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));

    await triggerTaskHashJump();
    await waitFor(() => expect(pendingDetailGets.length).toBe(1));
    const staleDetailReq2 = pendingDetailGets.shift()!;

    serverTask = { ...serverTask, subtasks: serverTask.subtasks.filter((s) => s.id !== subJump200.id) };
    await user.click(screen.getByRole("button", { name: "刷新统计" }));
    await waitFor(() => expect(pendingListGets.length).toBe(1));
    await flushListGets();

    await act(async () => {
      pendingSubPatches.shift()!.resolve(okJson({ ...subJump200, isCompleted: true }));
    });
    await act(async () => {
      staleDetailReq2(okJson(staleBeforeJump200));
    });
    await act(async () => {
      while (pendingDetailGets.length > 0) pendingDetailGets.shift()!(okJson(serverTask));
    });
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(inspector.queryByText("R17 Jump200")).not.toBeInTheDocument();
    await flushListGets();
    holdSubPatches = false;

    // --- R17-I2: Earlier delayed Parent PATCH must preserve GET-discovered X, then GET #2 confirms remote delete of X -> delayed POST X does NOT resurrect X ---
    holdParentPatches = true;
    holdSubCreates = true;
    const staleSnapshotBeforeX = { ...serverTask, title: "R17 Renamed I2" };
    const titleInput = inspector.getByRole("textbox", { name: "任务标题" });
    await user.clear(titleInput);
    await user.type(titleInput, "R17 Renamed I2");
    await user.tab();
    await waitFor(() => expect(pendingParentPatches.length).toBe(1));

    await user.type(inspector.getByPlaceholderText("添加子任务..."), "R17 Ephemeral X{Enter}");
    await waitFor(() => expect(pendingSubCreates.length).toBe(1));
    const postX = pendingSubCreates.shift()!;
    serverTask = { ...serverTask, subtasks: [...serverTask.subtasks, postX.created] };

    // Dashboard GET #1 discovers X
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    await user.click(screen.getByRole("button", { name: "刷新统计" }));
    await waitFor(() => expect(pendingListGets.length).toBe(1));
    await flushListGets();

    await user.click(screen.getByRole("button", { name: /R17 Renamed I2/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(inspector.getByText("R17 Ephemeral X")).toBeVisible();

    // Release earlier Parent PATCH returning snapshot WITHOUT X -> X MUST stay visible immediately (control check)!
    await act(async () => {
      pendingParentPatches.shift()!.resolve(okJson({ task: staleSnapshotBeforeX, spawnedRecurringTask: null }));
    });
    expect(inspector.getByText("R17 Ephemeral X")).toBeVisible();

    // Now remote deletes X -> Dashboard GET #2 confirms X gone -> release POST X 200 with follow-up GETs held -> X MUST NOT resurrect!
    serverTask = { ...serverTask, title: "R17 Renamed I2", subtasks: serverTask.subtasks.filter((s) => s.id !== postX.created.id) };
    await flushListGets();
    await waitFor(() => expect(inspector.queryByText("R17 Ephemeral X")).not.toBeInTheDocument());

    await act(async () => {
      postX.resolve(okJson(postX.created));
    });
    expect(inspector.queryByText("R17 Ephemeral X")).not.toBeInTheDocument();
    await flushListGets();

    // --- R17-I3: Earlier delayed Dashboard GET (without RemoteD) resolves AFTER newer detail jump GET (with RemoteD) -> RemoteD MUST stay visible even after later Parent PATCH ---
    const staleDashWithoutD = { ...serverTask };
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    await user.click(screen.getByRole("button", { name: "刷新统计" }));
    await waitFor(() => expect(pendingListGets.length).toBe(1));
    const staleDashReq = pendingListGets.shift()!;

    // Remote creates RemoteD; newer detail jump GET discovers RemoteD
    serverTask = { ...serverTask, subtasks: [...serverTask.subtasks, subRemoteD] };
    await triggerTaskHashJump();
    await waitFor(() => expect(pendingDetailGets.length).toBe(1));
    await act(async () => {
      pendingDetailGets.shift()!(okJson(serverTask));
    });
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(inspector.getByText("R17 RemoteD")).toBeVisible();

    // Start delayed subtask POST so task has active baseline containing RemoteD, then release stale Dashboard GET #1
    await user.type(inspector.getByPlaceholderText("添加子任务..."), "R17 Post During I3{Enter}");
    await waitFor(() => expect(pendingSubCreates.length).toBe(1));
    await act(async () => {
      staleDashReq(okJson({ items: [staleDashWithoutD] }));
    });
    expect(inspector.getByText("R17 RemoteD")).toBeVisible();

    // Complete POST & refresh -> RemoteD stays visible -> Parent PATCH returning RemoteD MUST keep RemoteD visible!
    const postI3 = pendingSubCreates.shift()!;
    serverTask = { ...serverTask, subtasks: [...serverTask.subtasks, postI3.created] };
    await act(async () => {
      postI3.resolve(okJson(postI3.created));
    });
    await flushListGets();
    expect(inspector.getByText("R17 RemoteD")).toBeVisible();

    holdParentPatches = false;
    const titleInput2 = inspector.getByRole("textbox", { name: "任务标题" });
    await user.clear(titleInput2);
    await user.type(titleInput2, "R17 After I3 Title");
    await user.tab();
    await waitFor(() => expect(serverTask.title).toBe("R17 After I3 Title"));
    expect(inspector.getByText("R17 RemoteD")).toBeVisible();
    await flushListGets();

    // --- R17-I4: Delayed Parent PATCH must NOT replay stale subtask delta superseded by authoritative Dashboard GET ---
    holdParentPatches = true;
    const titleInput3 = inspector.getByRole("textbox", { name: "任务标题" });
    await user.clear(titleInput3);
    await user.type(titleInput3, "R17 Final I4 Title");
    await user.tab();
    await waitFor(() => expect(pendingParentPatches.length).toBe(1));

    // Locally check Base (PATCH 200 confirms) -> remote unchecks Base -> Dashboard GET confirms Base unchecked
    await user.click(inspector.getByRole("checkbox", { name: /R17 Base/ }));
    await waitFor(() => expect(inspector.getByRole("checkbox", { name: /R17 Base/ })).toBeChecked());

    serverTask = {
      ...serverTask,
      subtasks: serverTask.subtasks.map((s) => (s.id === subBase.id ? { ...s, isCompleted: false } : s)),
    };
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    await user.click(screen.getByRole("button", { name: "刷新统计" }));
    await waitFor(() => expect(pendingListGets.length).toBe(1));
    await flushListGets();

    await user.click(screen.getByRole("button", { name: /R17 Final I4 Title/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(inspector.getByRole("checkbox", { name: /R17 Base/ })).not.toBeChecked();

    // Release delayed Parent PATCH (response also has Base unchecked) while holding follow-up GETs -> Base MUST stay unchecked!
    const parentPatchI4 = pendingParentPatches.shift()!;
    serverTask = { ...serverTask, title: "R17 Final I4 Title" };
    await act(async () => {
      parentPatchI4.resolve(okJson({ task: serverTask, spawnedRecurringTask: null }));
    });
    expect(inspector.getByRole("checkbox", { name: /R17 Base/ })).not.toBeChecked();
  }, 30_000);

  it("preserves GET-confirmed equal/conflicting subtask fields across parent PATCH, handles POST-before-PATCH remote delete, guards stale Dashboard/list reads without mutations, and avoids stale jump fallback after 3 retries", async () => {
    const user = userEvent.setup();
    const wid = "77777777-7777-4777-8777-777777777777";
    const tid = "88888888-8888-4888-8888-888888888888";
    const uuidWs = { ...ADMIN_WORKSPACE, id: wid };
    const dueIso = "2026-01-05T10:00:00Z";
    const makeSub = (id: string, title: string, position: number, isCompleted = false) => ({
      id,
      taskId: tid,
      title,
      isCompleted,
      position,
      createdAt: "2026-01-05T10:00:00Z",
    });
    const subBase = makeSub("st-r18-base", "R18 Base", 0, false);
    const subRemoteD = makeSub("st-r18-remoted", "R18 RemoteD", 1, false);
    const subRemoteE = makeSub("st-r18-remotee", "R18 RemoteE", 2, false);

    let serverTask: TaskDto = {
      ...RECURRING_TASK,
      id: tid,
      workspaceId: wid,
      projectId: null,
      title: "R18 Main Task",
      dueAt: dueIso,
      subtasks: [subBase],
    };

    // Start with initial Inbox GET held to test R18-I4 right at mount!
    let holdListGets = true;
    let holdDetailGets = false;
    let holdParentPatches = false;
    let holdSubCreates = false;
    let createSeq = 0;

    const pendingListGets: Array<{ isDashboard: boolean; resolve: (res: Response) => void }> = [];
    const pendingDetailGets: Array<(res: Response) => void> = [];
    const pendingParentPatches: Array<{ body: Record<string, unknown>; resolve: (res: Response) => void }> = [];
    const pendingSubCreates: Array<{ title: string; created: TaskDto["subtasks"][number]; resolve: (res: Response) => void }> = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const { pathname, searchParams } = new URL(String(input), window.location.origin);
      const method = init?.method ?? "GET";
      if (pathname.endsWith("/summary")) return okJson(SUMMARY);
      if (pathname.endsWith("/projects")) return okJson({ items: PROJECTS.map((p) => ({ ...p, workspaceId: wid })) });
      if (pathname.endsWith("/tags")) return okJson({ items: TAGS.map((tg) => ({ ...tg, workspaceId: wid })) });
      if (pathname.endsWith("/members")) return okJson({ items: MEMBERS });
      if (pathname.endsWith("/tasks") && method === "GET") {
        if (holdListGets) {
          const isDashboard = searchParams.get("includeArchived") === "true";
          return new Promise<Response>((resolve) => {
            pendingListGets.push({ isDashboard, resolve });
          });
        }
        return okJson({ items: [serverTask] });
      }
      if (pathname.endsWith(`/tasks/${tid}`) && method === "GET") {
        if (holdDetailGets) {
          return new Promise<Response>((resolve) => {
            pendingDetailGets.push(resolve);
          });
        }
        return okJson(serverTask);
      }
      if (pathname.endsWith(`/tasks/${tid}`) && method === "PATCH") {
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        if (holdParentPatches) {
          return new Promise<Response>((resolve) => {
            pendingParentPatches.push({ body, resolve });
          });
        }
        serverTask = { ...serverTask, ...body } as TaskDto;
        return okJson({ task: serverTask, spawnedRecurringTask: null });
      }
      if (pathname.endsWith("/subtasks") && method === "POST") {
        const { title } = JSON.parse(String(init?.body ?? "{}")) as { title: string };
        createSeq += 1;
        const maxPos = serverTask.subtasks.reduce((m, s) => Math.max(m, s.position), -1);
        const created = makeSub(`st-r18-new-${createSeq}`, title, maxPos + 1);
        if (holdSubCreates) {
          return new Promise<Response>((resolve) => {
            pendingSubCreates.push({ title, created, resolve });
          });
        }
        serverTask = { ...serverTask, subtasks: [...serverTask.subtasks, created] };
        return okJson(created);
      }
      if (pathname.includes("/subtasks/") && method === "PATCH") {
        const subId = pathname.split("/").at(-1)!;
        const patch = JSON.parse(String(init?.body ?? "{}")) as { isCompleted?: boolean };
        const existing = serverTask.subtasks.find((s) => s.id === subId)!;
        const updated = { ...existing, ...patch };
        serverTask = {
          ...serverTask,
          subtasks: serverTask.subtasks.map((s) => (s.id === subId ? updated : s)),
        };
        return okJson(updated);
      }
      return okJson({ items: [], unreadCount: 0 });
    });

    const flushListGets = async () => {
      await act(async () => {
        while (pendingListGets.length > 0) {
          pendingListGets.shift()!.resolve(okJson({ items: [serverTask] }));
        }
      });
    };

    const triggerTaskHashJump = async () => {
      await act(async () => {
        window.history.replaceState(null, "", `#task/${wid}/${tid}`);
        window.dispatchEvent(new HashChangeEvent("hashchange"));
      });
    };

    render(
      <ThemeProvider>
        <ToastProvider>
          <WorkspaceShell
            user={{ ...ADMIN_USER, themeMode: "light" }}
            workspaces={[uuidWs]}
            activeWorkspace={uuidWs}
            onSelectWorkspace={vi.fn()}
            onWorkspaceUpdated={vi.fn()}
            onWorkspaceCreatedOrJoined={vi.fn()}
            onLeftWorkspace={vi.fn()}
            onLogout={vi.fn()}
          />
        </ToastProvider>
      </ThemeProvider>,
    );

    // --- R18-I4 + R19-N1: Delayed Inbox GET (old title, without RemoteD) resolving AFTER newer detail jump GET (new title, with RemoteD)
    //                      MUST preserve BOTH the Inbox list row title AND open Inspector content! ---
    await waitFor(() => expect(pendingListGets.length).toBe(1));
    const staleInboxSnapshot = { ...serverTask };
    const staleInboxReq = pendingListGets.shift()!;

    serverTask = { ...serverTask, title: "R18 Fresh Inbox Title", subtasks: [subBase, subRemoteD] };
    await triggerTaskHashJump();
    let inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(inspector.getByText("R18 RemoteD")).toBeVisible();
    expect(inspector.getByRole("textbox", { name: "任务标题" })).toHaveValue("R18 Fresh Inbox Title");

    await act(async () => {
      staleInboxReq.resolve(okJson({ items: [staleInboxSnapshot] }));
    });
    expect(inspector.getByText("R18 RemoteD")).toBeVisible();
    expect(inspector.getByRole("textbox", { name: "任务标题" })).toHaveValue("R18 Fresh Inbox Title");
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    expect(within(screen.getByRole("main")).getByText("R18 Fresh Inbox Title")).toBeVisible();
    expect(within(screen.getByRole("main")).queryByText("R18 Main Task")).not.toBeInTheDocument();

    // --- R18-I3 + R19-N1: On Dashboard with NO in-flight mutations, delayed Dashboard GET (old title, without RemoteE) resolving AFTER newer detail jump GET (new title, with RemoteE)
    //                      MUST preserve BOTH the Dashboard card title itself AND the reopened Inspector! ---
    await user.click(screen.getByRole("button", { name: "工作台" }));
    await waitFor(() => expect(pendingListGets.some((g) => g.isDashboard)).toBe(true));
    const staleDashSnapshot = { ...serverTask };
    const staleDashReq = pendingListGets.shift()!;

    serverTask = { ...serverTask, title: "R18 Fresh Dashboard Title", subtasks: [subBase, subRemoteD, subRemoteE] };
    await triggerTaskHashJump();
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(inspector.getByText("R18 RemoteE")).toBeVisible();
    expect(inspector.getByRole("textbox", { name: "任务标题" })).toHaveValue("R18 Fresh Dashboard Title");

    await act(async () => {
      staleDashReq.resolve(okJson({ items: [staleDashSnapshot] }));
    });
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    expect(screen.queryByRole("button", { name: /R18 Fresh Inbox Title/ })).not.toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: /R18 Fresh Dashboard Title/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(inspector.getByText("R18 RemoteE")).toBeVisible();
    expect(inspector.getByRole("textbox", { name: "任务标题" })).toHaveValue("R18 Fresh Dashboard Title");

    // --- R18-I1 + N1-a: Parent PATCH holds stale unchecked Base -> local check confirms (true) -> Dashboard GET confirms SAME value (true)
    //                    -> Parent PATCH returns stale unchecked (false) -> Base MUST remain checked (true)! ---
    holdParentPatches = true;
    const staleParentUnchecked = { ...serverTask, title: "R18 Title I1" };
    const titleInput = inspector.getByRole("textbox", { name: "任务标题" });
    await user.clear(titleInput);
    await user.type(titleInput, "R18 Title I1");
    await user.tab();
    await waitFor(() => expect(pendingParentPatches.length).toBe(1));

    await user.click(inspector.getByRole("checkbox", { name: /R18 Base/ }));
    await waitFor(() => expect(inspector.getByRole("checkbox", { name: /R18 Base/ })).toBeChecked());

    // Dashboard GET confirms Base === true (same as baseline!)
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    await user.click(screen.getByRole("button", { name: "刷新统计" }));
    await waitFor(() => expect(pendingListGets.length).toBe(1));
    await flushListGets();

    await user.click(screen.getByRole("button", { name: /R18 Title I1/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(inspector.getByRole("checkbox", { name: /R18 Base/ })).toBeChecked();

    // Release delayed Parent PATCH with stale Base isCompleted: false -> Base MUST stay checked (true)!
    await act(async () => {
      pendingParentPatches.shift()!.resolve(okJson({ task: staleParentUnchecked, spawnedRecurringTask: null }));
    });
    expect(inspector.getByRole("checkbox", { name: /R18 Base/ })).toBeChecked();
    serverTask = { ...serverTask, title: "R18 Title I1" };
    await flushListGets();

    // --- N1-b: Conflicting Parent PATCH holding stale CHECKED Base (true) -> remote unchecks Base (false) -> Dashboard GET confirms false
    //           -> Parent PATCH returns stale true -> Base MUST stay unchecked (false)! ---
    const staleParentChecked = { ...serverTask, title: "R18 Title N1b" };
    const titleInput2 = inspector.getByRole("textbox", { name: "任务标题" });
    await user.clear(titleInput2);
    await user.type(titleInput2, "R18 Title N1b");
    await user.tab();
    await waitFor(() => expect(pendingParentPatches.length).toBe(1));

    serverTask = {
      ...serverTask,
      subtasks: serverTask.subtasks.map((s) => (s.id === subBase.id ? { ...s, isCompleted: false } : s)),
    };
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    await user.click(screen.getByRole("button", { name: "刷新统计" }));
    await waitFor(() => expect(pendingListGets.length).toBe(1));
    await flushListGets();

    await user.click(screen.getByRole("button", { name: /R18 Title N1b/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(inspector.getByRole("checkbox", { name: /R18 Base/ })).not.toBeChecked();

    await act(async () => {
      pendingParentPatches.shift()!.resolve(okJson({ task: staleParentChecked, spawnedRecurringTask: null }));
    });
    expect(inspector.getByRole("checkbox", { name: /R18 Base/ })).not.toBeChecked();
    serverTask = { ...serverTask, title: "R18 Title N1b" };
    await flushListGets();

    // --- R18-I2: Delayed POST X -> Dashboard GET observes X -> Parent PATCH starts -> remote deletes X -> POST X returns FIRST -> Parent PATCH returns SECOND (without X)
    //             -> X MUST disappear and stay gone! ---
    holdSubCreates = true;
    await user.type(inspector.getByPlaceholderText("添加子任务..."), "R18 Ephemeral X{Enter}");
    await waitFor(() => expect(pendingSubCreates.length).toBe(1));
    const postX = pendingSubCreates.shift()!;
    serverTask = { ...serverTask, subtasks: [...serverTask.subtasks, postX.created] };

    // Dashboard GET observes X
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    await user.click(screen.getByRole("button", { name: "刷新统计" }));
    await waitFor(() => expect(pendingListGets.length).toBe(1));
    await flushListGets();

    await user.click(screen.getByRole("button", { name: /R18 Title N1b/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(inspector.getByText("R18 Ephemeral X")).toBeVisible();

    // Start Parent PATCH AFTER GET observed X
    const titleInput3 = inspector.getByRole("textbox", { name: "任务标题" });
    await user.clear(titleInput3);
    await user.type(titleInput3, "R18 Title I2");
    await user.tab();
    await waitFor(() => expect(pendingParentPatches.length).toBe(1));

    // Remote deletes X; server's Parent PATCH response lacks X
    serverTask = {
      ...serverTask,
      title: "R18 Title I2",
      subtasks: serverTask.subtasks.filter((s) => s.id !== postX.created.id),
    };

    // Delayed POST X returns FIRST, then Parent PATCH returns SECOND (without X)
    await act(async () => {
      postX.resolve(okJson(postX.created));
    });
    await act(async () => {
      pendingParentPatches.shift()!.resolve(okJson({ task: serverTask, spawnedRecurringTask: null }));
    });
    expect(inspector.queryByText("R18 Ephemeral X")).not.toBeInTheDocument();
    await flushListGets();
    holdParentPatches = false;
    holdSubCreates = false;

    // --- R18-I5: Three consecutive detail jump GETs overtaken by newer Dashboard GETs (3rd removes R18 Base)
    //             -> 3rd stale detail GET MUST NOT resurrect R18 Base after retry exhaustion! ---
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    holdDetailGets = true;
    const staleWithBase = { ...serverTask };

    await triggerTaskHashJump();
    // Attempt 0 overtaken by Dashboard GET #1
    await waitFor(() => expect(pendingDetailGets.length).toBe(1));
    const detailAttempt0 = pendingDetailGets.shift()!;
    await user.click(screen.getByRole("button", { name: "刷新统计" }));
    await waitFor(() => expect(pendingListGets.length).toBe(1));
    await flushListGets();
    await act(async () => {
      detailAttempt0(okJson(staleWithBase));
    });

    // Attempt 1 overtaken by Dashboard GET #2
    await waitFor(() => expect(pendingDetailGets.length).toBe(1));
    const detailAttempt1 = pendingDetailGets.shift()!;
    await user.click(screen.getByRole("button", { name: "刷新统计" }));
    await waitFor(() => expect(pendingListGets.length).toBe(1));
    await flushListGets();
    await act(async () => {
      detailAttempt1(okJson(staleWithBase));
    });

    // Attempt 2 overtaken by Dashboard GET #3 which confirms R18 Base was remotely deleted!
    await waitFor(() => expect(pendingDetailGets.length).toBe(1));
    const detailAttempt2 = pendingDetailGets.shift()!;
    serverTask = {
      ...serverTask,
      subtasks: serverTask.subtasks.filter((s) => s.id !== subBase.id),
    };
    await user.click(screen.getByRole("button", { name: "刷新统计" }));
    await waitFor(() => expect(pendingListGets.length).toBe(1));
    await flushListGets();
    await act(async () => {
      detailAttempt2(okJson(staleWithBase));
    });

    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(inspector.queryByText("R18 Base")).not.toBeInTheDocument();
  }, 30_000);

  it("preserves order of all-newly-discovered subtasks across late parent PATCH, prevents stale Dashboard card from resurrecting deleted subtask during create, and integrates CommandPalette search into unified read ordering", async () => {
    const user = userEvent.setup();
    const wid = "99999999-9999-4999-8999-999999999999";
    const tid = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const uuidWs = { ...ADMIN_WORKSPACE, id: wid };
    const uuidProjects = PROJECTS.map((p) => ({ ...p, workspaceId: wid }));
    const dueIso = "2026-01-05T10:00:00Z";
    const makeSub = (id: string, title: string, position: number, isCompleted = false) => ({
      id,
      taskId: tid,
      title,
      isCompleted,
      position,
      createdAt: "2026-01-05T10:00:00Z",
    });

    const subA = makeSub("st-r19-a", "R19 Sub A", 0, false);
    const subB = makeSub("st-r19-b", "R19 Sub B", 1, false);
    const subX = makeSub("st-r19-x", "R19 Sub X", 2, false);
    const subY = makeSub("st-r19-y", "R19 Sub Y", 3, false);

    // Start with ZERO subtasks to test R19-I1 (all subtasks newly discovered!)
    let serverTask: TaskDto = {
      ...RECURRING_TASK,
      id: tid,
      workspaceId: wid,
      projectId: null,
      title: "R19 Initial Empty",
      dueAt: dueIso,
      subtasks: [],
    };

    let holdListGets = false;
    let holdParentPatches = false;
    let holdSubCreates = false;
    const pendingListGets: Array<{ isDashboard: boolean; resolve: (res: Response) => void }> = [];
    const pendingParentPatches: Array<{ body: Record<string, unknown>; resolve: (res: Response) => void }> = [];
    const pendingSubCreates: Array<{ title: string; created: TaskDto["subtasks"][number]; resolve: (res: Response) => void }> = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const { pathname, searchParams } = new URL(String(input), window.location.origin);
      const method = init?.method ?? "GET";
      if (pathname.endsWith("/summary")) return okJson(SUMMARY);
      if (pathname.endsWith("/projects")) return okJson({ items: uuidProjects });
      if (pathname.endsWith("/tags")) return okJson({ items: TAGS.map((tg) => ({ ...tg, workspaceId: wid })) });
      if (pathname.endsWith("/members")) return okJson({ items: MEMBERS });
      if (pathname.endsWith("/tasks") && method === "GET") {
        // CommandPalette search query (`?q=...`)
        if (searchParams.has("q")) {
          const q = (searchParams.get("q") ?? "").toLowerCase();
          const matched = serverTask.title.toLowerCase().includes(q) ? [serverTask] : [];
          return okJson({ items: matched });
        }
        const view = searchParams.get("view");
        const isDashboard = searchParams.get("includeArchived") === "true";
        const visibleInView =
          isDashboard || view !== "inbox" || serverTask.projectId === null;
        if (holdListGets) {
          return new Promise<Response>((resolve) => {
            pendingListGets.push({ isDashboard, resolve });
          });
        }
        return okJson({ items: visibleInView ? [serverTask] : [] });
      }
      if (pathname.endsWith(`/tasks/${tid}`) && method === "GET") {
        return okJson(serverTask);
      }
      if (pathname.endsWith(`/tasks/${tid}`) && method === "PATCH") {
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        if (holdParentPatches) {
          return new Promise<Response>((resolve) => {
            pendingParentPatches.push({ body, resolve });
          });
        }
        serverTask = { ...serverTask, ...body } as TaskDto;
        return okJson({ task: serverTask, spawnedRecurringTask: null });
      }
      if (pathname.endsWith("/subtasks") && method === "POST") {
        const { title } = JSON.parse(String(init?.body ?? "{}")) as { title: string };
        if (holdSubCreates) {
          return new Promise<Response>((resolve) => {
            pendingSubCreates.push({ title, created: subY, resolve });
          });
        }
        serverTask = { ...serverTask, subtasks: [...serverTask.subtasks, subY] };
        return okJson(subY);
      }
      return okJson({ items: [], unreadCount: 0 });
    });

    const flushListGets = async () => {
      await act(async () => {
        while (pendingListGets.length > 0) {
          const req = pendingListGets.shift()!;
          const visible = req.isDashboard || serverTask.projectId === null;
          req.resolve(okJson({ items: visible ? [serverTask] : [] }));
        }
      });
    };

    const triggerTaskHashJump = async () => {
      await act(async () => {
        window.history.replaceState(null, "", `#task/${wid}/${tid}`);
        window.dispatchEvent(new HashChangeEvent("hashchange"));
      });
    };

    render(
      <ThemeProvider>
        <ToastProvider>
          <WorkspaceShell
            user={{ ...ADMIN_USER, themeMode: "light" }}
            workspaces={[uuidWs]}
            activeWorkspace={uuidWs}
            onSelectWorkspace={vi.fn()}
            onWorkspaceUpdated={vi.fn()}
            onWorkspaceCreatedOrJoined={vi.fn()}
            onLeftWorkspace={vi.fn()}
            onLogout={vi.fn()}
          />
        </ToastProvider>
      </ThemeProvider>,
    );

    await user.click(await screen.findByRole("button", { name: "工作台" }));
    await user.click(await screen.findByRole("button", { name: /R19 Initial Empty/ }));
    let inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));

    // --- R19-I1: Task starts with 0 subtasks -> Parent PATCH delayed (returns stale [A(0), B(1)])
    //             -> newer Dashboard GET returns all-newly-discovered [B(0), A✓(1)]
    //             -> release late Parent PATCH -> MUST preserve [B(0), A✓(1)] (NOT [A✓, B])! ---
    holdParentPatches = true;
    holdListGets = true;
    const titleInput = inspector.getByRole("textbox", { name: "任务标题" });
    await user.clear(titleInput);
    await user.type(titleInput, "R19 I1 Renamed");
    await user.tab();
    await waitFor(() => expect(pendingParentPatches.length).toBe(1));

    const staleParentOrder = {
      ...serverTask,
      title: "R19 I1 Renamed",
      subtasks: [{ ...subA, position: 0, isCompleted: false }, { ...subB, position: 1, isCompleted: false }],
    };
    serverTask = {
      ...serverTask,
      subtasks: [{ ...subB, position: 0, isCompleted: false }, { ...subA, position: 1, isCompleted: true }],
    };

    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    await user.click(screen.getByRole("button", { name: "刷新统计" }));
    await waitFor(() => expect(pendingListGets.length).toBe(1));
    await flushListGets();

    await user.click(screen.getByRole("button", { name: /R19 I1 Renamed/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(
      inspector.getAllByRole("checkbox", { name: /^切换子任务/ }).map((el) => el.getAttribute("aria-label")),
    ).toEqual(["切换子任务「R19 Sub B」状态", "切换子任务「R19 Sub A」状态"]);

    // Release delayed Parent PATCH with stale [A(0), B(1)] -> order MUST stay [B, A✓]!
    await act(async () => {
      pendingParentPatches.shift()!.resolve(okJson({ task: staleParentOrder, spawnedRecurringTask: null }));
    });
    expect(
      inspector.getAllByRole("checkbox", { name: /^切换子任务/ }).map((el) => el.getAttribute("aria-label")),
    ).toEqual(["切换子任务「R19 Sub B」状态", "切换子任务「R19 Sub A」状态"]);
    expect(inspector.getByRole("checkbox", { name: /R19 Sub A/ })).toBeChecked();
    serverTask = { ...serverTask, title: "R19 I1 Renamed" };
    await flushListGets();
    holdParentPatches = false;

    // --- R19-I2: Dashboard loads [A, X] -> newer detail jump GET returns [A] (X deleted)
    //             -> user starts delayed POST Y -> closes Inspector & clicks OLD Dashboard card ([A, X])
    //             -> MUST show [A] (NOT resurrect X!), then after POST Y 200 & Dashboard refresh -> [A, Y]! ---
    serverTask = { ...serverTask, subtasks: [{ ...subA, position: 0 }, { ...subX, position: 1 }] };
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    await user.click(screen.getByRole("button", { name: "刷新统计" }));
    await waitFor(() => expect(pendingListGets.length).toBe(1));
    await flushListGets();

    // Remote deletes X; newer detail jump GET returns [A] (while Dashboard card still holds [A, X] from earlier GET!)
    serverTask = { ...serverTask, subtasks: [{ ...subA, position: 0 }] };
    await triggerTaskHashJump();
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(inspector.getByText("R19 Sub A")).toBeVisible();
    expect(inspector.queryByText("R19 Sub X")).not.toBeInTheDocument();

    // Start delayed POST Y -> close Inspector -> reopen via OLD Dashboard card -> X MUST NOT resurrect!
    holdSubCreates = true;
    await user.type(inspector.getByPlaceholderText("添加子任务..."), "R19 Sub Y{Enter}");
    await waitFor(() => expect(pendingSubCreates.length).toBe(1));
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    await user.click(screen.getByRole("button", { name: /R19 I1 Renamed/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(inspector.queryByText("R19 Sub X")).not.toBeInTheDocument();
    expect(inspector.getByText("R19 Sub A")).toBeVisible();

    // Finish POST Y 200 & refresh Dashboard -> [A, Y] (X stays gone!)
    const postY = pendingSubCreates.shift()!;
    const createdY = { ...subY, position: 1 };
    serverTask = { ...serverTask, subtasks: [{ ...subA, position: 0 }, createdY] };
    await act(async () => {
      postY.resolve(okJson(createdY));
    });
    await flushListGets();
    expect(inspector.queryByText("R19 Sub X")).not.toBeInTheDocument();
    expect(inspector.getByText("R19 Sub Y")).toBeVisible();
    holdSubCreates = false;
    holdListGets = false;

    // --- R19-I3a: Old cache has "R19 I1 Renamed" / [A, Y] -> remote updates to "R19 Fresh Palette" / [A, Y, B]
    //              -> CommandPalette searches & opens task -> MUST show fresh "R19 Fresh Palette" & Sub B! ---
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    serverTask = {
      ...serverTask,
      title: "R19 Fresh Palette",
      subtasks: [{ ...subA, position: 0 }, createdY, { ...subB, position: 2 }],
    };
    await user.click(screen.getByRole("button", { name: /搜索/ }));
    const searchInput = await screen.findByPlaceholderText(/搜索任务/);
    await user.type(searchInput, "Fresh Palette");
    await user.click(await screen.findByRole("option", { name: /R19 Fresh Palette/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(inspector.getByRole("textbox", { name: "任务标题" })).toHaveValue("R19 Fresh Palette");
    expect(inspector.getByText("R19 Sub B")).toBeVisible();

    // --- R19-I3b: On Inbox, rename task & move it out of Inbox to project "产品研发" -> Inbox refresh removes task & prunes sync overlay
    //              -> open via CommandPalette search -> MUST keep new title AND project "产品研发"! ---
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    await user.click(screen.getByRole("button", { name: /^收件箱/ }));
    await user.click(await within(screen.getByRole("main")).findByText("R19 Fresh Palette"));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));

    const titleInputMove = inspector.getByRole("textbox", { name: "任务标题" });
    await user.clear(titleInputMove);
    await user.type(titleInputMove, "R19 Moved Out Title");
    await user.tab();
    await waitFor(() => expect(serverTask.title).toBe("R19 Moved Out Title"));

    await user.click(inspector.getByRole("combobox", { name: "项目" }));
    await user.click(await screen.findByRole("option", { name: uuidProjects[0].name }));
    await waitFor(() => expect(serverTask.projectId).toBe(uuidProjects[0].id));
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    await waitFor(() =>
      expect(within(screen.getByRole("main")).queryByText("R19 Moved Out Title")).not.toBeInTheDocument(),
    );

    // Search via CommandPalette and reopen -> MUST display "R19 Moved Out Title" & project uuidProjects[0].name (NOT reverted to Inbox/old title!)
    await user.click(screen.getByRole("button", { name: /搜索/ }));
    const searchInput2 = await screen.findByPlaceholderText(/搜索任务/);
    await user.type(searchInput2, "Moved Out");
    await user.click(await screen.findByRole("option", { name: /R19 Moved Out Title/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(inspector.getByRole("textbox", { name: "任务标题" })).toHaveValue("R19 Moved Out Title");
    expect(inspector.getByRole("combobox", { name: "项目" })).toHaveTextContent(uuidProjects[0].name);
  }, 30_000);

  it("handles CommandPalette newer search over settled updates, rollback after cached optimistic search, delayed search after pruned delete, list selection from latest read, and stale search after Inbox exit", async () => {
    const user = userEvent.setup();
    const wid = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    const tid = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    const uuidWs = { ...ADMIN_WORKSPACE, id: wid };
    const uuidProjects = PROJECTS.map((p) => ({ ...p, workspaceId: wid }));
    const dueIso = "2026-01-05T10:00:00Z";
    const makeSub = (id: string, title: string, position: number) => ({
      id,
      taskId: tid,
      title,
      isCompleted: false,
      position,
      createdAt: "2026-01-05T10:00:00Z",
    });
    const subA = makeSub("st-r20-a", "R20 Sub A", 0);
    const subB = makeSub("st-r20-b", "R20 Sub B", 1);
    const subC = makeSub("st-r20-c", "R20 Sub C", 2);
    const inboxResponses: TaskDto[][] = [];

    let serverTask: TaskDto = {
      ...RECURRING_TASK,
      id: tid,
      workspaceId: wid,
      projectId: null,
      title: "R20 Initial Title",
      dueAt: dueIso,
      subtasks: [],
    };
    let taskDeletedOnServer = false;

    let holdSearchGets = false;
    let holdParentPatches = false;
    let holdDeletes = false;
    const pendingSearchGets: Array<(res: Response) => void> = [];
    const pendingParentPatches: Array<{ body: Record<string, unknown>; resolve: (res: Response) => void }> = [];
    const pendingDeletes: Array<(res: Response) => void> = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const { pathname, searchParams } = new URL(String(input), window.location.origin);
      const method = init?.method ?? "GET";
      if (pathname.endsWith("/summary")) return okJson(SUMMARY);
      if (pathname.endsWith("/projects")) return okJson({ items: uuidProjects });
      if (pathname.endsWith("/tags")) return okJson({ items: TAGS.map((tg) => ({ ...tg, workspaceId: wid })) });
      if (pathname.endsWith("/members")) return okJson({ items: MEMBERS });
      if (pathname.endsWith("/tasks") && method === "GET") {
        if (searchParams.has("q")) {
          if (holdSearchGets) {
            return new Promise<Response>((resolve) => {
              pendingSearchGets.push(resolve);
            });
          }
          const q = (searchParams.get("q") ?? "").toLowerCase();
          const matched =
            !taskDeletedOnServer && serverTask.title.toLowerCase().includes(q)
              ? [serverTask]
              : [];
          return okJson({ items: matched });
        }
        const view = searchParams.get("view");
        const isDashboard = searchParams.get("includeArchived") === "true";
        const visible =
          !taskDeletedOnServer &&
          (isDashboard || view !== "inbox" || serverTask.projectId === null);
        const items = visible ? [serverTask] : [];
        if (view === "inbox") inboxResponses.push(items);
        return okJson({ items });
      }
      if (pathname.endsWith(`/tasks/${tid}`) && method === "GET") {
        return okJson(serverTask);
      }
      if (pathname.endsWith(`/tasks/${tid}`) && method === "PATCH") {
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        if (holdParentPatches) {
          return new Promise<Response>((resolve) => {
            pendingParentPatches.push({ body, resolve });
          });
        }
        serverTask = { ...serverTask, ...body } as TaskDto;
        return okJson({ task: serverTask, spawnedRecurringTask: null });
      }
      if (pathname.endsWith(`/tasks/${tid}`) && method === "DELETE") {
        if (holdDeletes) {
          return new Promise<Response>((resolve) => {
            pendingDeletes.push(resolve);
          });
        }
        taskDeletedOnServer = true;
        return new Response(null, { status: 204 });
      }
      if (pathname.endsWith(`/tasks/${tid}/restore`) && method === "POST") {
        taskDeletedOnServer = false;
        return okJson(serverTask);
      }
      if (pathname.endsWith("/subtasks") && method === "POST") {
        serverTask = { ...serverTask, subtasks: [...serverTask.subtasks, subA] };
        return okJson(subA);
      }
      return okJson({ items: [], unreadCount: 0 });
    });

    render(
      <ThemeProvider>
        <ToastProvider>
          <WorkspaceShell
            user={{ ...ADMIN_USER, themeMode: "light" }}
            workspaces={[uuidWs]}
            activeWorkspace={uuidWs}
            onSelectWorkspace={vi.fn()}
            onWorkspaceUpdated={vi.fn()}
            onWorkspaceCreatedOrJoined={vi.fn()}
            onLeftWorkspace={vi.fn()}
            onLogout={vi.fn()}
          />
        </ToastProvider>
      </ThemeProvider>,
    );

    // --- R20-I1: On Inbox, create Sub A (leaves settled overlay in taskSync.updated) -> remote renames to "R20 Remote Title" & adds Sub B
    //             -> CommandPalette searches & opens task -> Inspector MUST show "R20 Remote Title" AND [Sub A, Sub B]! ---
    await user.click(await within(screen.getByRole("main")).findByText("R20 Initial Title"));
    let inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    await user.type(inspector.getByPlaceholderText("添加子任务..."), "R20 Sub A{Enter}");
    expect(await inspector.findByText("R20 Sub A")).toBeVisible();
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));

    serverTask = { ...serverTask, title: "R20 Remote Title", subtasks: [subA, subB] };
    await user.click(screen.getByRole("button", { name: /搜索/ }));
    await user.type(await screen.findByPlaceholderText(/搜索任务/), "Remote Title");
    await user.click(await screen.findByRole("option", { name: /R20 Remote Title/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(inspector.getByRole("textbox", { name: "任务标题" })).toHaveValue("R20 Remote Title");
    expect(inspector.getByText("R20 Sub A")).toBeVisible();
    expect(inspector.getByText("R20 Sub B")).toBeVisible();

    // --- R20-I2: Optimistic PATCH ("R20 Optimistic Fail") delayed -> open CommandPalette & search (caches optimistic title)
    //             -> PATCH fails 500 (rolls back list to "R20 Remote Title") -> click STILL-OPEN search option
    //             -> Inspector AND list MUST stay "R20 Remote Title" (NEVER overwritten by failed optimistic title)! ---
    holdParentPatches = true;
    const titleInput = inspector.getByRole("textbox", { name: "任务标题" });
    await user.clear(titleInput);
    await user.type(titleInput, "R20 Optimistic Fail");
    await user.tab();
    await waitFor(() => expect(pendingParentPatches.length).toBe(1));
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));

    await user.click(screen.getByRole("button", { name: /搜索/ }));
    await user.type(await screen.findByPlaceholderText(/搜索任务/), "Remote Title");
    const cachedOptOption = await screen.findByRole("option", { name: /R20 Optimistic Fail/ });

    // Reject PATCH 500 while CommandPalette stays open!
    await act(async () => {
      pendingParentPatches.shift()!.resolve(
        new Response(JSON.stringify({ error: { code: "SERVER_ERROR", message: "Save failed" } }), { status: 500, headers: { "Content-Type": "application/json" } }),
      );
    });
    await user.click(cachedOptOption);
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(inspector.getByRole("textbox", { name: "任务标题" })).toHaveValue("R20 Remote Title");
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    expect(within(screen.getByRole("main")).getByText("R20 Remote Title")).toBeVisible();
    expect(within(screen.getByRole("main")).queryByText("R20 Optimistic Fail")).not.toBeInTheDocument();
    holdParentPatches = false;

    // --- R20-I4: On Inbox (list still has "R20 Remote Title" / [A, B]) -> remote updates to "R20 Fresh Palette" / [A, B, C]
    //             -> CommandPalette searches -> close WITHOUT clicking -> click Inbox list row -> MUST show "R20 Fresh Palette" & Sub C! ---
    serverTask = { ...serverTask, title: "R20 Fresh Palette", subtasks: [subA, subB, subC] };
    await user.click(screen.getByRole("button", { name: /搜索/ }));
    await user.type(await screen.findByPlaceholderText(/搜索任务/), "Fresh Palette");
    expect(await screen.findByRole("option", { name: /R20 Fresh Palette/ })).toBeVisible();
    await user.keyboard("{Escape}");

    await user.click(within(screen.getByRole("main")).getByText("R20 Remote Title"));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(inspector.getByRole("textbox", { name: "任务标题" })).toHaveValue("R20 Fresh Palette");
    expect(inspector.getByText("R20 Sub C")).toBeVisible();
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));

    // --- R20-N1: Start delayed PATCH moving task out of Inbox -> open CommandPalette & start delayed search (NOT aborted!)
    //             -> PATCH confirms (updates taskLatestReadRef & triggers Inbox refresh returning [], pruning taskSync.updated)
    //             -> release delayed search returning OLD title & projectId: null -> option & Inspector MUST keep NEW title & project! ---
    await user.click(screen.getByRole("button", { name: /^收件箱/ }));
    const inbox = within(screen.getByRole("main"));
    await waitFor(() => expect(inboxResponses.at(-1)).toEqual([serverTask]));
    const staleBeforeMove = { ...serverTask };
    await user.click(await inbox.findByText("R20 Fresh Palette"));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    const moveTitleInput = inspector.getByRole("textbox", { name: "任务标题" });
    await user.clear(moveTitleInput);
    await user.type(moveTitleInput, "R20 Moved Out N1");
    await user.tab();
    await waitFor(() => expect(serverTask.title).toBe("R20 Moved Out N1"));

    holdParentPatches = true;
    await user.click(inspector.getByRole("combobox", { name: "项目" }));
    await user.click(await screen.findByRole("option", { name: uuidProjects[0].name }));
    await waitFor(() => expect(pendingParentPatches.length).toBe(1));
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));

    // Open CommandPalette and start delayed search BEFORE project-move PATCH settles!
    holdSearchGets = true;
    await user.click(screen.getByRole("button", { name: /搜索/ }));
    await user.type(await screen.findByPlaceholderText(/搜索任务/), "Fresh Palette");
    await waitFor(() => expect(pendingSearchGets.length).toBe(1));
    const staleSearchReq = pendingSearchGets.shift()!;

    // Settle project-move PATCH -> triggers Inbox refresh returning [] and prunes taskSync.updated!
    const beforeMoveRefresh = inboxResponses.length;
    serverTask = { ...serverTask, projectId: uuidProjects[0].id };
    await act(async () => {
      pendingParentPatches.shift()!.resolve(okJson({ task: serverTask, spawnedRecurringTask: null }));
    });
    holdParentPatches = false;

    await waitFor(() => {
      expect(inboxResponses.length).toBeGreaterThan(beforeMoveRefresh);
      expect(inboxResponses.at(-1)).toEqual([]);
      expect(inbox.queryByText("R20 Moved Out N1")).not.toBeInTheDocument();
    });

    // Release delayed search returning OLD pre-move snapshot -> MUST still display & open "R20 Moved Out N1" + project uuidProjects[0].name!
    await act(async () => {
      staleSearchReq(okJson({ items: [staleBeforeMove] }));
    });
    const movedOption = await screen.findByRole("option", { name: /R20 Moved Out N1/ });
    expect(movedOption).toHaveTextContent(uuidProjects[0].name);
    await user.click(movedOption);
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(inspector.getByRole("textbox", { name: "任务标题" })).toHaveValue("R20 Moved Out N1");
    expect(inspector.getByRole("combobox", { name: "项目" })).toHaveTextContent(uuidProjects[0].name);
    await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
    holdSearchGets = false;

    // --- R20-I3: On Dashboard, start delayed DELETE -> open CommandPalette & start delayed search (holding deleted task)
    //             -> DELETE succeeds (204) -> Dashboard refreshes returning [] (pruning taskSync.deleted)
    //             -> release delayed search response -> deleted task MUST NOT appear in CommandPalette! ---
    await user.click(screen.getByRole("button", { name: "工作台" }));
    await user.click(await screen.findByRole("button", { name: /R20 Moved Out N1/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));

    holdDeletes = true;
    holdSearchGets = true;
    const snapshotBeforeDelete = { ...serverTask };
    await user.click(inspector.getByRole("button", { name: /的更多操作$/ }));
    await user.click(await screen.findByRole("menuitem", { name: "删除任务" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "确认删除" }));
    await waitFor(() => expect(pendingDeletes.length).toBe(1));

    // Open CommandPalette and start delayed search while DELETE is in flight
    await user.click(screen.getByRole("button", { name: /搜索/ }));
    await user.type(await screen.findByPlaceholderText(/搜索任务/), "Moved Out");
    await waitFor(() => expect(pendingSearchGets.length).toBe(1));
    const staleSearchBeforeDelete = pendingSearchGets.shift()!;

    // DELETE succeeds (204) -> Dashboard auto-refreshes with [] and prunes taskSync.deleted!
    taskDeletedOnServer = true;
    await act(async () => {
      pendingDeletes.shift()!(new Response(null, { status: 204 }));
    });
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /R20 Moved Out N1/ })).not.toBeInTheDocument(),
    );

    // Release delayed search response containing the deleted task -> MUST NOT appear in CommandPalette!
    await act(async () => {
      staleSearchBeforeDelete(okJson({ items: [snapshotBeforeDelete] }));
    });
    expect(screen.queryByRole("option", { name: /R20 Moved Out N1/ })).not.toBeInTheDocument();

    // Undo delete -> task can be searched and opened again cleanly!
    holdSearchGets = false;
    await user.keyboard("{Escape}");
    await user.click(await screen.findByRole("button", { name: "撤销" }));
    await waitFor(() => expect(taskDeletedOnServer).toBe(false));
    await user.click(screen.getByRole("button", { name: /搜索/ }));
    await user.type(await screen.findByPlaceholderText(/搜索任务/), "Moved Out");
    await user.click(await screen.findByRole("option", { name: /R20 Moved Out N1/ }));
    inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
    expect(inspector.getByRole("textbox", { name: "任务标题" })).toHaveValue("R20 Moved Out N1");
  }, 30_000);

  function setupPaletteSync() {
    const user = userEvent.setup();
    const task = { ...RECURRING_TASK, projectId: null, title: "Sync original" } as TaskDto;
    const pendingPatches: Array<(response: Response) => void> = [];
    const dashboardRefreshes: Array<(response: Response) => void> = [];
    let loadedDashboard = false;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const { pathname, searchParams } = new URL(String(input), window.location.origin);
      if (pathname.endsWith("/summary")) {
        return okJson({ ...SUMMARY, inboxCount: task.projectId ? 0 : 1 });
      }
      if (pathname.endsWith("/projects")) return okJson({ items: PROJECTS });
      if (pathname.endsWith("/tags")) return okJson({ items: TAGS });
      if (pathname.endsWith("/members")) return okJson({ items: MEMBERS });
      if (pathname.endsWith("/tasks")) {
        if (!searchParams.has("q") && searchParams.get("includeArchived") === "true") {
          if (loadedDashboard) return new Promise<Response>(resolve => dashboardRefreshes.push(resolve));
          loadedDashboard = true;
        }
        const excluded = searchParams.get("view") === "inbox" && task.projectId !== null;
        return okJson({ items: excluded ? [] : [task] });
      }
      if (pathname.endsWith(`/tasks/${task.id}`)) {
        if (init?.method === "PATCH") return new Promise<Response>(resolve => pendingPatches.push(resolve));
        return okJson(task);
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
    async function rename() {
      const inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
      const input = inspector.getByRole("textbox", { name: "任务标题" });
      await user.clear(input);
      await user.type(input, "Sync edited");
      await user.tab();
      await waitFor(() => expect(pendingPatches).toHaveLength(1));
      await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
      return pendingPatches.shift()!;
    }
    async function search() {
      await user.click(screen.getByRole("button", { name: /搜索/ }));
      await user.type(await screen.findByPlaceholderText(/搜索任务/), "Sync");
      return screen.findByRole("option", { name: /Sync/ });
    }
    return { user, task, rename, search, dashboardRefreshes };
  }

  for (const refresh of ["failed", "delayed"]) {
    it(`keeps the saved Dashboard card after palette search with a ${refresh} refresh`, async () => {
      const { user, task, rename, search, dashboardRefreshes } = setupPaletteSync();
      await user.click(screen.getByRole("button", { name: "工作台" }));
      await user.click(await screen.findByRole("button", { name: /Sync original/ }));
      const save = await rename();
      task.title = "Sync edited";
      await act(async () => save(okJson({ task, spawnedRecurringTask: null })));
      await waitFor(() => expect(dashboardRefreshes).toHaveLength(1));
      const finish = dashboardRefreshes.shift()!;
      if (refresh === "failed") await act(async () => finish(new Response(null, { status: 500 })));
      expect(screen.getByRole("button", { name: /Sync edited/ })).toBeVisible();
      expect(await search()).toHaveTextContent("Sync edited");
      await user.keyboard("{Escape}");
      expect(screen.getByRole("button", { name: /Sync edited/ })).toBeVisible();
      if (refresh === "delayed") {
        await act(async () => finish(okJson({ items: [{ ...task, title: "Sync original" }] })));
        expect(screen.getByRole("button", { name: /Sync edited/ })).toBeVisible();
      }
    }, 15_000);
  }

  it("rolls back a failed parent PATCH to the remote title read during palette search", async () => {
    const { user, task, rename, search } = setupPaletteSync();
    const main = within(screen.getByRole("main"));
    await user.click(await main.findByText("Sync original"));
    const save = await rename();
    task.title = "Sync remote";
    const option = await search();
    expect(option).toHaveTextContent("Sync edited");
    await act(async () => save(new Response(null, { status: 500 })));
    expect(main.getByText("Sync remote")).toBeInTheDocument();
    await user.click(option);
    expect(await screen.findByRole("textbox", { name: "任务标题" })).toHaveValue("Sync remote");
  }, 15_000);

  for (const source of ["list", "palette"]) {
    it(`refreshes Inbox and keeps details open after selecting a moved task from the ${source}`, async () => {
      const { user, task, search } = setupPaletteSync();
      const inbox = screen.getByRole("button", { name: /^收件箱/ });
      await user.click(inbox);
      const main = within(screen.getByRole("main"));
      const row = await main.findByText("Sync original");
      expect(inbox).toHaveTextContent("1");
      task.projectId = PROJECTS[0].id;
      task.title = "Sync moved";
      const option = await search();
      expect(option).toHaveTextContent(PROJECTS[0].name);
      if (source === "list") {
        await user.keyboard("{Escape}");
        await user.click(row);
      } else {
        await user.click(option);
      }
      await waitFor(() => expect(inbox).not.toHaveTextContent("1"));
      const inspector = within(await screen.findByRole("dialog", { name: "任务详情面板" }));
      expect(inspector.getByRole("combobox", { name: "项目" })).toHaveTextContent(PROJECTS[0].name);
      await user.click(inspector.getByRole("button", { name: "关闭详情面板" }));
      expect(main.queryByText(/Sync (original|moved)/)).not.toBeInTheDocument();
    }, 15_000);
  }
});
