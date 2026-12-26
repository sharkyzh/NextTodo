import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type {
  ProjectDto,
  TagDto,
  TaskDto,
  UserDto,
  WorkspaceMemberDto,
  WorkspaceSummaryCountsDto,
  WorkspaceSummaryDto,
} from "@contracts/api";
import { ThemeProvider } from "@/lib/theme";
import { ToastProvider } from "@/components/ui/ToastProvider";
import {
  EMPTY_TASK_FILTERS,
  WorkspaceHeader,
} from "@/components/tasks/WorkspaceHeader";
import {
  TaskListView,
  computeListReorder,
} from "@/components/tasks/TaskListView";
import { TaskInspector } from "@/components/tasks/TaskInspector";
import { QuickAddBar } from "@/components/tasks/QuickAddBar";
import { KanbanBoardView } from "@/components/tasks/KanbanBoardView";
import { CommandPalette } from "@/components/overlays/CommandPalette";
import { WorkspaceShell } from "@/components/workspace/WorkspaceShell";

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

const WORKSPACE: WorkspaceSummaryDto = {
  id: "w-1",
  name: "NextTodo Team",
  inviteCode: "NEXTTODO99",
  role: "admin",
  memberCount: 2,
  createdAt: "2026-01-01T00:00:00Z",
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

const ACTIVE_PROJECT: ProjectDto = {
  id: "p-1",
  workspaceId: "w-1",
  name: "Product Launch",
  color: "#4F46E5",
  description: null,
  sortOrder: 0,
  isArchived: false,
  openTaskCount: 2,
  createdAt: "2026-01-01T00:00:00Z",
};

const ARCHIVED_PROJECT: ProjectDto = {
  id: "p-arch",
  workspaceId: "w-1",
  name: "Legacy Archive",
  color: "#64748B",
  description: null,
  sortOrder: 1,
  isArchived: true,
  openTaskCount: 1,
  createdAt: "2026-01-01T00:00:00Z",
};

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
  overdueCount: 0,
  unreadNotificationCount: 0,
};

function makeTask(overrides: Partial<TaskDto> = {}): TaskDto {
  return {
    id: "t-1",
    workspaceId: "w-1",
    projectId: "p-1",
    title: "Draft launch notes",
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
    createdByUserId: ADMIN_USER.id,
    completedAt: null,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-02T00:00:00Z",
    tags: [],
    subtasks: [],
    ...overrides,
  };
}

function okJson(data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function renderTaskNotes(description: string) {
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => okJson({ items: [] }));
  const save = vi.fn().mockResolvedValue(true);
  const close = vi.fn();
  const noop = async () => {};
  const inspector = (value: string) => (
    <TaskInspector
      task={makeTask({ description: value })} user={ADMIN_USER} workspaceRole="admin"
      projects={[ACTIVE_PROJECT]} tags={TAGS} members={MEMBERS}
      onClose={close} onPatchTask={save} onSnoozeTask={noop} onDeleteTask={noop}
      onCreateSubtask={noop} onUpdateSubtask={noop} onReorderSubtasks={noop} onDeleteSubtask={noop}
    />
  );
  const { rerender } = render(inspector(description));
  return { save, close, update: (value: string) => rerender(inspector(value)) };
}

describe("Stage 4 frontend fixes", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("discards mobile filter drafts on Escape and applies changes only on confirmation", async () => {
    const user = userEvent.setup();
    const onChangeFilters = vi.fn();
    render(
      <WorkspaceHeader
        navigation={{ kind: "view", view: "today" }}
        activeProject={null}
        displayMode="list"
        filters={{ ...EMPTY_TASK_FILTERS, priority: "high" }}
        members={MEMBERS}
        tags={TAGS}
        taskCount={2}
        sidebarCollapsedDesktop={false}
        onExpandDesktopSidebar={vi.fn()}
        onChangeDisplayMode={vi.fn()}
        onChangeFilters={onChangeFilters}
        onNewTaskClick={vi.fn()}
        onOpenMobileSidebar={vi.fn()}
      />,
    );
    const trigger = screen.getByRole("button", { name: "筛选" });
    await user.click(trigger);
    await user.click(screen.getByRole("button", { name: "重置筛选" }));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(onChangeFilters).not.toHaveBeenCalled();
    await user.click(trigger);
    const panel = within(screen.getByRole("dialog", { name: "筛选" }));
    expect(panel.getByRole("combobox", { name: "按优先级筛选" })).toHaveTextContent("高");
    await user.click(panel.getByRole("button", { name: "重置筛选" }));
    expect(onChangeFilters).not.toHaveBeenCalled();
    await user.click(panel.getByRole("button", { name: "应用筛选" }));
    expect(onChangeFilters).toHaveBeenCalledTimes(1);
    expect(onChangeFilters).toHaveBeenCalledWith(EMPTY_TASK_FILTERS);
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("shows status filters only in the list and preserves them when clearing board filters", async () => {
    const user = userEvent.setup();
    const onChangeFilters = vi.fn();

    const { rerender } = render(
      <WorkspaceHeader
        navigation={{ kind: "view", view: "today" }}
        activeProject={null}
        displayMode="list"
        filters={{ ...EMPTY_TASK_FILTERS, status: "in_progress", priority: "high" }}
        members={MEMBERS}
        tags={TAGS}
        taskCount={2}
        sidebarCollapsedDesktop={false}
        onExpandDesktopSidebar={vi.fn()}
        onChangeDisplayMode={vi.fn()}
        onChangeFilters={onChangeFilters}
        onNewTaskClick={vi.fn()}
        onOpenMobileSidebar={vi.fn()}
      />,
    );

    const statusSelect = screen.getByRole("combobox", { name: "按状态筛选" });
    expect(statusSelect).toHaveTextContent("进行中");
    await user.click(statusSelect);
    const listBox = screen.getByRole("listbox");
    expect(within(listBox).getByRole("option", { name: "未完成" })).toBeInTheDocument();
    expect(within(listBox).getByRole("option", { name: "待办" })).toBeInTheDocument();
    expect(within(listBox).getByRole("option", { name: "进行中" })).toBeInTheDocument();
    expect(within(listBox).getByRole("option", { name: "已完成" })).toBeInTheDocument();
    await user.keyboard("{Escape}");

    const clearButton = screen.getByRole("button", { name: /清除 \(2\)/i });
    await user.click(clearButton);
    expect(onChangeFilters).toHaveBeenCalledWith(EMPTY_TASK_FILTERS);

    rerender(
      <WorkspaceHeader
        navigation={{ kind: "view", view: "today" }}
        activeProject={null}
        displayMode="board"
        filters={{ ...EMPTY_TASK_FILTERS, status: "in_progress", priority: "high" }}
        members={MEMBERS}
        tags={TAGS}
        taskCount={2}
        completedTaskCount={1}
        sidebarCollapsedDesktop={false}
        onExpandDesktopSidebar={vi.fn()}
        onChangeDisplayMode={vi.fn()}
        onChangeFilters={onChangeFilters}
        onNewTaskClick={vi.fn()}
        onOpenMobileSidebar={vi.fn()}
      />,
    );
    expect(screen.queryByRole("combobox", { name: "按状态筛选" })).not.toBeInTheDocument();
    expect(screen.getByText("筛选结果 1 未完成 · 1 已完成")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "移除筛选「进行中」" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "移除筛选「高优先级」" }));
    expect(onChangeFilters).toHaveBeenLastCalledWith({ ...EMPTY_TASK_FILTERS, status: "in_progress" });
    await user.click(screen.getByRole("button", { name: "清除 (1)" }));
    expect(onChangeFilters).toHaveBeenLastCalledWith({
      ...EMPTY_TASK_FILTERS,
      status: "in_progress",
    });

    // Completed view hides the status filter completely
    rerender(
      <WorkspaceHeader
        navigation={{ kind: "view", view: "completed" }}
        activeProject={null}
        displayMode="list"
        filters={EMPTY_TASK_FILTERS}
        members={MEMBERS}
        tags={TAGS}
        taskCount={1}
        sidebarCollapsedDesktop={false}
        onExpandDesktopSidebar={vi.fn()}
        onChangeDisplayMode={vi.fn()}
        onChangeFilters={onChangeFilters}
        onNewTaskClick={vi.fn()}
        onOpenMobileSidebar={vi.fn()}
      />,
    );
    expect(screen.queryByRole("combobox", { name: "按状态筛选" })).not.toBeInTheDocument();
  });

  it("keeps completed history read-only and supports reordering within and across open list groups", () => {
    const tInProg1 = makeTask({ id: "t-ip-1", title: "Build UI", status: "in_progress", position: 0 });
    const tInProg2 = makeTask({ id: "t-ip-2", title: "Fix DnD", status: "in_progress", position: 1 });
    const tTodo1 = makeTask({ id: "t-todo-1", title: "Write tests", status: "todo", position: 0 });
    const tTodo2 = makeTask({ id: "t-todo-2", title: "Ship release", status: "todo", position: 1 });
    const tDone1 = makeTask({ id: "t-done-1", title: "Done task", status: "done", completedAt: "2026-01-03T00:00:00Z" });
    const projectsById = new Map([[ACTIVE_PROJECT.id, ACTIVE_PROJECT]]);

    // Completed view -> no drag handles at all
    const { rerender } = render(
      <TaskListView
        tasks={[tDone1]}
        projectsById={projectsById}
        navigation={{ kind: "view", view: "completed" }}
        selectedTaskId={null}
        hasActiveFilters={false}
        loading={false}
        onSelectTask={vi.fn()}
        onChangeTaskStatus={vi.fn()}
        onReorderTasks={vi.fn()}
        onResetFilters={vi.fn()}
      />,
    );
    expect(screen.queryAllByRole("button", { name: /^拖拽排序/i })).toHaveLength(0);

    // Open view with both In Progress and Todo -> subtle status group headers + drag handles
    const openTasks = [tInProg1, tInProg2, tTodo1, tTodo2];
    rerender(
      <TaskListView
        tasks={openTasks}
        projectsById={projectsById}
        navigation={{ kind: "view", view: "today" }}
        selectedTaskId={null}
        hasActiveFilters={false}
        loading={false}
        onSelectTask={vi.fn()}
        onChangeTaskStatus={vi.fn()}
        onReorderTasks={vi.fn()}
        onResetFilters={vi.fn()}
      />,
    );
    expect(screen.getByRole("heading", { name: "进行中" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "待办" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^拖拽排序/i })).toHaveLength(4);

    expect(computeListReorder(openTasks, tTodo1.id, tInProg2.id, true)).toBeNull();
    expect(computeListReorder(openTasks, tTodo1.id, tTodo1.id, false)).toBeNull();
    expect(computeListReorder(openTasks, tTodo1.id, "missing", false)).toBeNull();
    expect(computeListReorder(openTasks, "missing", tTodo1.id, false)).toBeNull();

    const moved = computeListReorder(openTasks, tTodo1.id, tInProg2.id, false);
    expect(moved?.request).toEqual({
      status: "in_progress",
      orderedTaskIds: [tInProg1.id, tTodo1.id, tInProg2.id],
      movedTaskId: tTodo1.id,
    });
    expect(moved?.optimisticTasks.map((task) => [task.id, task.status])).toEqual([
      [tInProg1.id, "in_progress"],
      [tTodo1.id, "in_progress"],
      [tInProg2.id, "in_progress"],
      [tTodo2.id, "todo"],
    ]);
    expect(tTodo1.status).toBe("todo");
    expect(computeListReorder(openTasks, tInProg1.id, tTodo2.id, false, true)?.request).toEqual({
      status: "todo",
      orderedTaskIds: [tTodo1.id, tTodo2.id, tInProg1.id],
      movedTaskId: tInProg1.id,
    });

    const empty = computeListReorder([tTodo1], tTodo1.id, "list-group-in_progress", false);
    expect(empty?.request).toEqual({
      status: "in_progress", orderedTaskIds: [tTodo1.id], movedTaskId: tTodo1.id,
    });
    const completed = computeListReorder(openTasks, tTodo1.id, "list-group-done", false);
    expect(completed?.optimisticTasks.find((task) => task.id === tTodo1.id)).toMatchObject({
      status: "done", completedAt: expect.any(String),
    });
    const reopened = computeListReorder([tDone1, tTodo1], tDone1.id, tTodo1.id, false);
    expect(reopened?.optimisticTasks[0]).toMatchObject({
      id: tDone1.id, status: "todo", completedAt: null,
    });
    expect(computeListReorder([tDone1, { ...tDone1, id: "other" }], tDone1.id, "other", false)).toBeNull();
    expect(computeListReorder([{ ...tDone1, isArchived: true }, tTodo1], tDone1.id, tTodo1.id, false)).toBeNull();

    const sameStatusResult = computeListReorder(
      openTasks,
      tTodo1.id,
      tTodo2.id,
      false,
    );
    expect(sameStatusResult).not.toBeNull();
    expect(sameStatusResult?.request).toEqual({
      status: "todo",
      orderedTaskIds: [tTodo2.id, tTodo1.id],
      movedTaskId: tTodo1.id,
    });
    expect(sameStatusResult?.optimisticTasks.map((t) => `${t.id}:${t.status}`)).toEqual([
      "t-ip-1:in_progress",
      "t-ip-2:in_progress",
      "t-todo-2:todo",
      "t-todo-1:todo",
    ]);
  });

  it("lets a keyboard drag reach an empty status group and only saves on drop", async () => {
    const user = userEvent.setup();
    const task = makeTask({ id: "start", title: "Start task", status: "todo" });
    const onReorderTasks = vi.fn();
    // jsdom has no layout. Place the empty targets below the one visible task.
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const group = this.closest("section")?.getAttribute("aria-label");
      const top = group === "进行中任务" ? 60 : group === "已完成任务" ? 120 : 0;
      return new DOMRect(0, top, 320, 48);
    });
    render(
      <TaskListView
        tasks={[task]}
        projectsById={new Map()}
        navigation={{ kind: "view", view: "today" }}
        selectedTaskId={null}
        hasActiveFilters={false}
        loading={false}
        onSelectTask={vi.fn()}
        onChangeTaskStatus={vi.fn()}
        onReorderTasks={onReorderTasks}
        onResetFilters={vi.fn()}
      />,
    );
    const handle = screen.getByRole("button", { name: "拖拽排序「Start task」" });
    handle.focus();
    await user.keyboard("[Space]{ArrowDown}");
    expect(await screen.findByRole("heading", { name: "进行中" })).toBeVisible();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("heading", { name: "进行中" })).not.toBeInTheDocument();
    expect(onReorderTasks).not.toHaveBeenCalled();

    handle.focus();
    await user.keyboard("[Space]{ArrowDown}[Space]");
    expect(onReorderTasks).toHaveBeenCalledExactlyOnceWith(
      { status: "in_progress", movedTaskId: task.id, orderedTaskIds: [task.id] },
      [{ ...task, status: "in_progress", completedAt: null }],
    );
  });

  function renderInspector(task: TaskDto, width: "wide" | "standard" = "wide") {
    vi.spyOn(globalThis, "fetch").mockImplementation(async input => okJson(
      String(input).endsWith("/discussion") ? { entries: [], notification: "auto" } : { items: [] },
    ));
    const onPatchTask = vi.fn().mockResolvedValue(undefined);
    const onSnoozeTask = vi.fn().mockResolvedValue(undefined);
    const inspector = (current: TaskDto) => (
      <TaskInspector
        key={current.id}
        width={width}
        task={current}
        user={ADMIN_USER}
        workspaceRole="admin"
        projects={[ACTIVE_PROJECT]}
        tags={TAGS}
        members={MEMBERS}
        onClose={vi.fn()}
        onPatchTask={onPatchTask}
        onSnoozeTask={onSnoozeTask}
        onDeleteTask={vi.fn().mockResolvedValue(undefined)}
        onCreateSubtask={vi.fn().mockResolvedValue(undefined)}
        onUpdateSubtask={vi.fn().mockResolvedValue(undefined)}
        onReorderSubtasks={vi.fn().mockResolvedValue(undefined)}
        onDeleteSubtask={vi.fn().mockResolvedValue(undefined)}
      />
    );
    const { rerender } = render(inspector(task));
    return { onPatchTask, onSnoozeTask, switchTask: (next: TaskDto) => rerender(inspector(next)) };
  }

  it("keeps the draft when navigating compact properties and closes only the active layer", async () => {
    const user = userEvent.setup();
    const { onPatchTask } = renderInspector(makeTask({
      id: "compact", tags: [], dueAt: "2026-12-25T07:00:00Z", remindAt: null, reminderOffsets: [],
    }), "standard");
    await screen.findByText("暂无附件");
    const draft = screen.getByRole("textbox", { name: "填写评论" });
    await user.type(draft, "保留草稿");
    const properties = screen.getByRole("button", { name: "任务属性" });
    await user.click(properties);
    expect(screen.getByRole("button", { name: "返回任务" })).toHaveFocus();
    const reminder = screen.getByRole("button", { name: "提醒" });
    expect(reminder).toHaveAccessibleDescription("未设置提醒");
    await user.click(reminder);
    expect(screen.queryByRole("button", { name: "+1 小时" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "提前 15 分钟" }));
    expect(onPatchTask).toHaveBeenCalledWith("compact", { reminderOffsets: [15] });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(reminder).toHaveFocus());
    const tags = screen.getByRole("button", { name: "标签" });
    expect(tags).not.toHaveTextContent("release");
    await user.click(tags);
    await user.click(screen.getByRole("button", { name: "release" }));
    expect(onPatchTask).toHaveBeenLastCalledWith("compact", { tagIds: [TAGS[0].id] });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(tags).toHaveFocus());
    await user.keyboard("{Escape}");
    expect(properties).toHaveFocus();
    expect(draft).toBeVisible();
    expect(draft).toHaveValue("保留草稿");
  });

  it("buffers TaskInspector interval and date edits and saves the local recurrence end date", async () => {
    const user = userEvent.setup();
    const { onPatchTask } = renderInspector(makeTask({
      id: "t-a",
      dueAt: new Date(2026, 5, 10, 9, 0).toISOString(),
      recurrenceRule: "weekly",
      recurrenceInterval: 2,
      recurrenceEndAt: new Date(2026, 5, 25, 23, 59).toISOString(),
    }));
    await screen.findByText("暂无附件");

    // Buffered recurrence interval: allows empty while typing, commits clamped 1..3650 on blur
    const recurrence = screen.getByRole("button", { name: "重复" });
    expect(screen.queryByLabelText("重复间隔")).not.toBeInTheDocument();
    await user.click(recurrence);
    const intervalInput = screen.getByLabelText("重复间隔");
    await user.clear(intervalInput);
    expect(intervalInput).toHaveValue(null);
    expect(onPatchTask).not.toHaveBeenCalled();

    await user.type(intervalInput, "9999");
    expect(onPatchTask).not.toHaveBeenCalled();
    await user.tab();
    expect(onPatchTask).toHaveBeenCalledWith("t-a", {
      recurrenceInterval: 3650,
    });

    // Buffered dueAt via localized DateTimePicker: selecting day & editing time does not patch until Apply
    onPatchTask.mockClear();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(recurrence).toHaveFocus());
    const dueTrigger = screen.getByLabelText("截止时间");
    expect(dueTrigger).toHaveTextContent("2026年6月10日 09:00");
    await user.click(dueTrigger);
    const duePopover = screen.getByRole("dialog", { name: "截止时间" });
    const calendarGrid = within(duePopover).getByRole("grid");
    const june15Btn = within(calendarGrid).getByRole("button", {
      name: /2026年6月15日/,
    });
    await user.click(june15Btn);
    const timeInput = within(duePopover).getByLabelText("时间");
    fireEvent.change(timeInput, { target: { value: "14:30" } });
    expect(onPatchTask).not.toHaveBeenCalled();
    await user.click(within(duePopover).getByRole("button", { name: "确定" }));
    expect(onPatchTask).toHaveBeenCalledTimes(1);
    expect(onPatchTask).toHaveBeenCalledWith("t-a", {
      dueAt: new Date(2026, 5, 15, 14, 30, 0, 0).toISOString(),
    });

    // Recurrence end DatePicker displays local June 25 (even in negative UTC offsets) and commits exact end-of-day ISO
    onPatchTask.mockClear();
    await user.click(recurrence);
    const endsOnTrigger = screen.getByLabelText("结束日期");
    expect(endsOnTrigger).toHaveTextContent("2026年6月25日");
    await user.click(endsOnTrigger);
    const endsOnPopover = screen.getByRole("dialog", { name: "结束日期" });
    await user.click(
      within(endsOnPopover).getByRole("button", { name: /2026年6月20日/ }),
    );
    expect(onPatchTask).toHaveBeenCalledTimes(1);
    expect(onPatchTask).toHaveBeenCalledWith("t-a", {
      recurrenceEndAt: new Date(2026, 5, 20, 23, 59, 0, 0).toISOString(),
    });
  });

  it("snoozes and edits TaskInspector reminders in Beijing time", async () => {
    const user = userEvent.setup();
    vi.setSystemTime(new Date("2026-12-09T02:41:00Z"));
    const { onPatchTask, onSnoozeTask } = renderInspector(makeTask({
      id: "t-a",
      remindAt: "2026-12-09T03:41:00.809Z",
    }));
    await screen.findByText("暂无附件");

    const summary = screen.getByRole("button", { name: "提醒" });
    expect(summary).toHaveTextContent("11:41");
    await user.click(summary);
    const reminderActions = within(screen.getByRole("dialog", { name: "提醒设置" }));
    const remindTrigger = reminderActions.getByRole("button", { name: "提醒设置" });
    expect(remindTrigger).toHaveTextContent("2026年12月9日 11:41");
    await user.click(reminderActions.getByRole("button", { name: "+1 小时" }));
    expect(onSnoozeTask).toHaveBeenLastCalledWith("t-a", 60);
    await user.click(reminderActions.getByRole("button", { name: "明天" }));
    expect(onSnoozeTask).toHaveBeenLastCalledWith("t-a", 22 * 60 + 19);
    await user.click(remindTrigger);
    const remindPopover = screen.getByRole("dialog", { name: "提醒" });
    expect(within(remindPopover).getByLabelText("时间")).toHaveValue("11:41");
    await user.click(
      within(remindPopover).getByRole("button", { name: /2026年12月10日/ }),
    );
    fireEvent.change(within(remindPopover).getByLabelText("时间"), {
      target: { value: "08:15" },
    });
    expect(onPatchTask).not.toHaveBeenCalled();
    await user.click(
      within(remindPopover).getByRole("button", { name: "确定" }),
    );
    expect(onPatchTask).toHaveBeenCalledTimes(1);
    expect(onPatchTask).toHaveBeenCalledWith("t-a", {
      remindAt: "2026-12-10T00:15:00.000Z",
    });
  });

  it("isolates TaskInspector drafts on task switch, opens Markdown links safely, and stops Escape propagation on subtask rename", async () => {
    const user = userEvent.setup();
    const windowEscapeSpy = vi.fn();
    const onWindowKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") windowEscapeSpy();
    };
    window.addEventListener("keydown", onWindowKeyDown);

    try {
      const taskWithMarkdown = makeTask({
        id: "t-a",
        title: "Task A",
        description: "Check [NextTodo Docs](https://example.com/docs)",
        subtasks: [
          {
            id: "st-1",
            taskId: "t-a",
            title: "Original subtask",
            isCompleted: false,
            position: 0,
            createdAt: "2026-01-01T00:00:00Z",
          },
        ],
      });
      const taskEmptyDesc = makeTask({
        id: "t-b",
        title: "Task B",
        description: "",
      });

      const { switchTask, onPatchTask } = renderInspector(taskWithMarkdown);
      await screen.findByText("暂无附件");
      // Markdown links open independently of editing.
      const mdLink = screen.getByRole("link", { name: "NextTodo Docs" });
      expect(mdLink).toHaveAttribute("target", "_blank");
      expect(mdLink).toHaveAttribute("rel", "noopener noreferrer");
      fireEvent.click(mdLink);
      expect(screen.queryByLabelText("任务备注")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "展开全文" })).not.toBeInTheDocument();

      // Nested Escape on subtask rename does NOT bubble to window
      await user.click(screen.getByRole("button", { name: "Original subtask" }));
      const renameInput = screen.getByDisplayValue("Original subtask");
      expect(renameInput).toBeInTheDocument();
      await user.keyboard("{Escape}");
      expect(screen.queryByDisplayValue("Original subtask")).not.toBeInTheDocument();
      expect(windowEscapeSpy).not.toHaveBeenCalled();

      // Switching tasks resets drafts and returns notes to preview.
      const newSubtaskInput = screen.getByPlaceholderText("添加子任务...");
      await user.type(newSubtaskInput, "Unsaved subtask draft");
      expect(newSubtaskInput).toHaveValue("Unsaved subtask draft");

      switchTask(taskEmptyDesc);

      await screen.findByText("暂无附件");
      expect(screen.getByPlaceholderText("添加子任务...")).toHaveValue("");
      expect(screen.queryByLabelText("任务备注")).not.toBeInTheDocument();
      const addNotes = screen.getByRole("button", { name: "添加备注" });
      const attachments = screen.getByRole("heading", { name: "附件" });
      expect(screen.getByPlaceholderText("添加子任务...")).toAppearBefore(attachments);
      expect(attachments).toAppearBefore(addNotes);
      expect(addNotes).toAppearBefore(screen.getByRole("tab", { name: "讨论" }));
      expect(screen.queryByRole("heading", { name: "备注" })).not.toBeInTheDocument();
      await user.click(addNotes);
      const notes = screen.getByLabelText("任务备注");
      expect(notes).toHaveFocus();
      expect(notes).toHaveValue("");
      onPatchTask.mockClear();
      await user.type(notes, "**验收说明**");
      expect(onPatchTask).not.toHaveBeenCalled();
      await user.tab();
      expect(screen.queryByLabelText("任务备注")).not.toBeInTheDocument();
      expect(screen.getByText("验收说明").tagName).toBe("STRONG");
      expect(onPatchTask).toHaveBeenCalledTimes(1);
      expect(onPatchTask).toHaveBeenCalledWith("t-b", { description: "**验收说明**" });
      await user.click(screen.getByText("验收说明"));
      expect(screen.getByLabelText("任务备注")).toHaveValue("**验收说明**");
    } finally {
      window.removeEventListener("keydown", onWindowKeyDown);
    }
  });

  it("edits notes on keyboard focus, respects composition and saves cleared notes on Escape", async () => {
    const user = userEvent.setup();
    const { save, close } = renderTaskNotes("**已有备注**");
    await screen.findByText("暂无附件");
    const subtask = screen.getByPlaceholderText("添加子任务...");
    const heading = screen.getByRole("heading", { name: "备注" });
    expect(screen.getByRole("heading", { name: "附件" })).toAppearBefore(heading);
    expect(heading).toAppearBefore(screen.getByText("已有备注"));
    expect(screen.getByText("已有备注")).toAppearBefore(screen.getByRole("tab", { name: "讨论" }));
    screen.getByRole("button", { name: "上传附件" }).focus();
    await user.tab();
    const notes = screen.getByLabelText("任务备注");
    expect(notes).toHaveFocus();
    expect(notes).toHaveValue("**已有备注**");
    await user.click(subtask);
    expect(subtask).toHaveFocus();
    expect(save).not.toHaveBeenCalled();

    const preview = screen.getByText("已有备注");
    const selection = window.getSelection()!;
    selection.selectAllChildren(preview);
    fireEvent.click(preview);
    expect(preview).toBeInTheDocument();
    selection.removeAllRanges();
    await user.click(preview);
    const editor = screen.getByLabelText("任务备注");
    await user.clear(editor);
    fireEvent.keyDown(editor, { key: "Escape", isComposing: true });
    expect(editor).toHaveFocus();
    expect(save).not.toHaveBeenCalled();
    await user.keyboard("{Escape}");
    expect(close).not.toHaveBeenCalled();
    expect(save).toHaveBeenCalledExactlyOnceWith("t-1", { description: "" });
    expect(screen.getByRole("button", { name: "添加备注" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("previews notes immediately, preserves the draft through an optimistic rollback and retries", async () => {
    const user = userEvent.setup();
    const { save, update } = renderTaskNotes("原文");
    let finishSave!: (success: boolean) => void;
    save.mockImplementationOnce(() => new Promise<boolean>((resolve) => {
      finishSave = resolve;
    }));
    await screen.findByText("暂无附件");
    await user.click(screen.getByText("原文"));
    const editor = screen.getByLabelText("任务备注");
    await user.clear(editor);
    await user.type(editor, "**新内容**");
    await user.click(screen.getByLabelText("任务标题"));
    expect(screen.getByText("新内容")).toBeInTheDocument();
    expect(save).toHaveBeenCalledExactlyOnceWith("t-1", { description: "**新内容**" });
    update("**新内容**");
    update("原文");
    finishSave(false);
    const retry = await screen.findByRole("button", { name: "重试" });
    expect(screen.getByText("新内容")).toBeInTheDocument();
    await user.click(retry);
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith("t-1", { description: "**新内容**" });
    update("**新内容**");
    expect(screen.queryByRole("button", { name: "重试" })).not.toBeInTheDocument();
    update("远端更新");
    expect(screen.getByText("远端更新")).toBeInTheDocument();
  });

  it("keeps long notes expanded across edits and commits before outside dismissal", async () => {
    const user = userEvent.setup();
    // jsdom does not lay out the preview.
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(300);
    const text = "第一段\n\n第二段";
    const { save, close } = renderTaskNotes(text);
    await screen.findByText("暂无附件");
    await user.click(screen.getByRole("button", { name: "展开全文" }));
    await user.click(screen.getByText("第二段"));
    await user.tab();
    expect(screen.getByRole("button", { name: "收起全文" })).toHaveAttribute("aria-expanded", "true");
    expect(save).not.toHaveBeenCalled();
    await user.click(screen.getByText("第一段"));
    await user.type(screen.getByLabelText("任务备注"), "补充");
    await user.click(document.querySelector('[data-slot="dialog-overlay"]')!);
    expect(close).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledExactlyOnceWith("t-1", { description: text + "补充" });
    expect(save.mock.invocationCallOrder[0]).toBeLessThan(close.mock.invocationCallOrder[0]);
  });

  it("defaults QuickAddBar to tomorrow in Upcoming view, includes selected archived project, and preserves draft on failure", async () => {
    const user = userEvent.setup();
    vi.setSystemTime(new Date(2026, 11, 8, 10));
    const inputRef = createRef<HTMLInputElement>();
    const onCreateTask = vi
      .fn()
      .mockRejectedValueOnce(new Error("Server error"))
      .mockResolvedValueOnce(undefined);

    const { rerender } = render(
      <QuickAddBar
        inputRef={inputRef}
        navigation={{ kind: "view", view: "upcoming" }}
        projects={[ACTIVE_PROJECT, ARCHIVED_PROJECT]}
        members={MEMBERS}
        onCreateTask={onCreateTask}
      />,
    );

    const input = screen.getByPlaceholderText(/添加即将到来的任务/i);
    await user.type(input, "Prepare quarterly roadmap");
    expect(screen.getByRole("button", { name: "快速添加截止日期" })).toHaveTextContent(
      "2026年12月9日 23:59",
    );

    // Failed submit preserves user's draft text without unhandled rejection
    await user.click(screen.getByRole("button", { name: /^添加$/i }));
    await waitFor(() => expect(onCreateTask).toHaveBeenCalledTimes(1));
    expect(input).toHaveValue("Prepare quarterly roadmap");
    expect(onCreateTask.mock.calls[0][0].dueAt).toBe(
      new Date(2026, 11, 9, 23, 59).toISOString(),
    );

    // Navigating to an archived project includes it in the project select
    rerender(
      <QuickAddBar
        inputRef={inputRef}
        navigation={{ kind: "project", projectId: ARCHIVED_PROJECT.id }}
        projects={[ACTIVE_PROJECT, ARCHIVED_PROJECT]}
        members={MEMBERS}
        onCreateTask={onCreateTask}
      />,
    );
    const projectSelect = screen.getByRole("combobox", { name: "快速添加项目" });
    expect(projectSelect).toHaveTextContent(/Legacy Archive（已归档）/i);
    await user.click(projectSelect);
    expect(
      within(screen.getByRole("listbox")).getByRole("option", {
        name: /Legacy Archive（已归档）/i,
      }),
    ).toBeInTheDocument();
    await user.keyboard("{Escape}");
  });

  it("saves a specific date and time from QuickAddBar and resets the deadline after creating the task", async () => {
    const user = userEvent.setup();
    vi.setSystemTime(new Date(2026, 11, 8, 10));
    const onCreateTask = vi.fn().mockResolvedValue(undefined);
    render(
      <QuickAddBar
        inputRef={createRef<HTMLInputElement>()}
        navigation={{ kind: "view", view: "inbox" }}
        projects={[]}
        members={[]}
        onCreateTask={onCreateTask}
      />,
    );

    await user.type(screen.getByRole("textbox"), "Prepare handover");
    const statusSelect = screen.getByRole("combobox", { name: "快速添加状态" });
    await user.click(statusSelect);
    await user.click(screen.getByRole("option", { name: "进行中" }));
    const trigger = screen.getByRole("button", { name: "快速添加截止日期" });
    await user.click(trigger);
    await user.click(screen.getByRole("button", { name: "下周" }));
    expect(trigger).toHaveTextContent("2026年12月15日 23:59");

    await user.click(trigger);
    const picker = within(screen.getByRole("dialog", { name: "快速添加截止日期" }));
    await user.click(picker.getByRole("button", { name: /2026年12月16日/ }));
    fireEvent.change(picker.getByLabelText("时间"), { target: { value: "14:35" } });
    await user.click(picker.getByRole("button", { name: "确定" }));
    expect(trigger).toHaveTextContent("2026年12月16日 14:35");
    expect(onCreateTask).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "添加" }));
    expect(onCreateTask).toHaveBeenCalledWith(expect.objectContaining({
      title: "Prepare handover",
      status: "in_progress",
      dueAt: new Date(2026, 11, 16, 14, 35).toISOString(),
    }));
    expect(trigger).toHaveTextContent("无截止日期");
    expect(statusSelect).toHaveTextContent("待办");
  });

  it("sets project, assignee, priority, and deadline when adding a task in a Kanban column", async () => {
    const user = userEvent.setup();
    vi.setSystemTime(new Date(2026, 11, 8, 10));
    const onCreateTask = vi.fn().mockResolvedValue(undefined);
    render(
      <KanbanBoardView
        tasks={[]}
        projectsById={new Map([[ACTIVE_PROJECT.id, ACTIVE_PROJECT]])}
        members={MEMBERS}
        navigation={{ kind: "view", view: "today" }}
        selectedTaskId={null}
        loading={false}
        onSelectTask={vi.fn()}
        onToggleComplete={vi.fn()}
        onCreateTask={onCreateTask}
        onReorderTasks={vi.fn()}
      />,
    );

    const column = within(screen.getByRole("region", { name: "进行中列" }));
    await user.click(column.getByRole("button", { name: "向进行中列添加任务" }));
    await user.type(column.getByRole("textbox"), "Review release");
    await user.click(column.getByRole("combobox", { name: "快速添加优先级" }));
    await user.click(screen.getByRole("option", { name: "高" }));
    await user.click(column.getByRole("combobox", { name: "快速添加负责人" }));
    await user.click(screen.getByRole("option", { name: MEMBERS[0].displayName }));
    await user.click(column.getByRole("combobox", { name: "快速添加项目" }));
    await user.click(screen.getByRole("option", { name: ACTIVE_PROJECT.name }));
    await user.click(column.getByRole("button", { name: "截止时间" }));
    const picker = within(screen.getByRole("dialog", { name: "截止时间" }));
    await user.click(picker.getByRole("button", { name: /2026年12月9日/ }));
    fireEvent.change(picker.getByLabelText("时间"), { target: { value: "00:00" } });
    await user.click(picker.getByRole("button", { name: "确定" }));
    await user.click(column.getByRole("button", { name: "添加" }));
    expect(onCreateTask).toHaveBeenNthCalledWith(1, expect.objectContaining({
      title: "Review release",
      status: "in_progress",
      priority: "high",
      assigneeId: MEMBERS[0].userId,
      projectId: ACTIVE_PROJECT.id,
      dueAt: new Date(2026, 11, 9, 0, 0).toISOString(),
    }));

    await user.click(column.getByRole("button", { name: "向进行中列添加任务" }));
    await user.type(column.getByRole("textbox"), "Schedule a follow-up");
    const trigger = column.getByRole("button", { name: "截止时间" });
    expect(trigger).toHaveTextContent("2026年12月8日 23:59");
    await user.click(trigger);
    await user.click(screen.getByRole("button", { name: "清除" }));
    await user.click(column.getByRole("button", { name: "添加" }));
    expect(onCreateTask).toHaveBeenNthCalledWith(2, expect.objectContaining({
      title: "Schedule a follow-up",
      dueAt: null,
    }));
  });

  it("keeps Completed columns for existing work and avoids nested interactive controls on Kanban cards", () => {
    const tDone = makeTask({ id: "t-d", title: "Shipped feature", status: "done" });
    const projectsById = new Map([[ACTIVE_PROJECT.id, ACTIVE_PROJECT]]);

    render(
      <KanbanBoardView
        tasks={[tDone]}
        projectsById={projectsById}
        navigation={{ kind: "view", view: "completed" }}
        selectedTaskId={null}
        loading={false}
        onSelectTask={vi.fn()}
        onToggleComplete={vi.fn()}
        onCreateTask={vi.fn().mockResolvedValue(undefined)}
        onReorderTasks={vi.fn()}
      />,
    );

    const todoCol = screen.getByRole("region", { name: "待办列" });
    const inProgCol = screen.getByRole("region", { name: "进行中列" });
    const doneCol = screen.getByRole("region", { name: "已完成列" });

    expect(within(todoCol).queryByRole("button", { name: /添加任务/i })).not.toBeInTheDocument();
    expect(within(inProgCol).queryByRole("button", { name: /添加任务/i })).not.toBeInTheDocument();
    expect(within(doneCol).queryByRole("button", { name: /添加任务/i })).not.toBeInTheDocument();

    // Drag handle has touch-none and is NOT an ancestor of checkbox or title button
    const dragHandle = within(doneCol).getByRole("button", {
      name: "移动「Shipped feature」",
    });
    const checkbox = within(doneCol).getByRole("checkbox", {
      name: "切换「Shipped feature」完成状态",
    });
    const titleBtn = within(doneCol).getByRole("button", {
      name: "Shipped feature",
    });

    expect(dragHandle.className).toContain("touch-none");
    expect(dragHandle.contains(checkbox)).toBe(false);
    expect(dragHandle.contains(titleBtn)).toBe(false);
    expect(titleBtn.contains(checkbox)).toBe(false);
  });

  it("shows 'Searching...' in CommandPalette while debounced query is pending", async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, "fetch").mockImplementation(
      () => new Promise(() => {}),
    );

    render(
      <CommandPalette
        open
        workspaceId="w-1"
        projects={[ACTIVE_PROJECT]}
        displayMode="list"
        onClose={vi.fn()}
        onSelectTask={vi.fn()}
        onSelectNavigation={vi.fn()}
        onQuickAdd={vi.fn()}
        onToggleDisplayMode={vi.fn()}
        onCycleTheme={vi.fn()}
        onOpenTeamSettings={vi.fn()}
        onOpenNotifications={vi.fn()}
      />,
    );

    const input = screen.getByPlaceholderText(/搜索任务/i);
    await user.type(input, "zzzz-nonexistent-query");

    expect(screen.getByText("正在搜索...")).toBeInTheDocument();
    expect(
      screen.queryByText(/未找到与/i),
    ).not.toBeInTheDocument();
  });

  it("shows open and completed project tasks on the board while preserving the list filter", async () => {
    const user = userEvent.setup();
    const openTask = makeTask();
    const doneTask = makeTask({
      id: "t-done",
      title: "Publish launch notes",
      status: "done",
      completedAt: "2026-01-03T00:00:00Z",
    });
    let taskQuery = new URLSearchParams();
    let releaseBoard!: () => void;
    const boardReady = new Promise<void>((resolve) => { releaseBoard = resolve; });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const { pathname, searchParams } = new URL(
        String(input),
        window.location.origin,
      );
      if (pathname.endsWith("/summary")) return okJson(SUMMARY);
      if (pathname.endsWith("/projects"))
        return okJson({ items: [ACTIVE_PROJECT] });
      if (pathname.endsWith("/tags")) return okJson({ items: TAGS });
      if (pathname.endsWith("/members")) return okJson({ items: MEMBERS });
      if (pathname.endsWith("/notifications"))
        return okJson({ items: [], unreadCount: 0 });
      if (pathname.endsWith("/tasks")) {
        taskQuery = searchParams;
        if (taskQuery.get("projectId") !== ACTIVE_PROJECT.id) {
          return okJson({ items: [] });
        }
        const status = taskQuery.get("status");
        const includeCompleted = taskQuery.get("includeCompleted") === "true";
        if (includeCompleted) await boardReady;
        const items = [openTask, doneTask].filter((task) =>
          status ? task.status === status : includeCompleted || task.status !== "done",
        );
        return okJson({ items });
      }
      return okJson({});
    });

    render(
      <ThemeProvider>
        <ToastProvider>
          <WorkspaceShell
            user={ADMIN_USER}
            workspaces={[WORKSPACE]}
            activeWorkspace={WORKSPACE}
            onSelectWorkspace={vi.fn()}
            onWorkspaceUpdated={vi.fn()}
            onWorkspaceCreatedOrJoined={vi.fn()}
            onLeftWorkspace={vi.fn()}
            onRefreshWorkspaces={vi.fn().mockResolvedValue(undefined)}
            onLogout={vi.fn()}
          />
        </ToastProvider>
      </ThemeProvider>,
    );

    await user.click(
      await screen.findByRole("button", { name: /^Product Launch/ }),
    );
    expect(await screen.findByText(openTask.title)).toBeInTheDocument();
    expect(screen.queryByText(doneTask.title)).not.toBeInTheDocument();

    const statusSelect = screen.getByRole("combobox", { name: "按状态筛选" });
    await user.click(statusSelect);
    await user.click(screen.getByRole("option", { name: "已完成" }));

    expect(await screen.findByText(doneTask.title)).toBeInTheDocument();
    expect(screen.queryByText(openTask.title)).not.toBeInTheDocument();
    expect(taskQuery.get("projectId")).toBe(ACTIVE_PROJECT.id);
    expect(taskQuery.get("status")).toBe("done");

    await user.click(screen.getByRole("button", { name: "看板" }));
    expect(screen.queryByText("0 未完成 · 1 已完成")).not.toBeInTheDocument();
    releaseBoard();
    expect(await screen.findByText("1 未完成 · 1 已完成")).toBeInTheDocument();
    const todoColumn = await screen.findByRole("region", { name: "待办列" });
    const doneColumn = screen.getByRole("region", { name: "已完成列" });
    expect(within(todoColumn).getByText(openTask.title)).toBeInTheDocument();
    expect(within(doneColumn).getByText(doneTask.title)).toBeInTheDocument();
    expect(taskQuery.get("projectId")).toBe(ACTIVE_PROJECT.id);
    expect(taskQuery.get("includeCompleted")).toBe("true");
    expect(taskQuery.has("includeArchived")).toBe(false);
    expect(taskQuery.has("status")).toBe(false);

    await user.click(screen.getByRole("button", { name: "列表" }));
    expect(screen.getByRole("combobox", { name: "按状态筛选" })).toHaveTextContent("已完成");
    expect(await screen.findByText(doneTask.title)).toBeInTheDocument();
    expect(screen.queryByText(openTask.title)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^今天/ }));
    expect(screen.getByRole("combobox", { name: "按状态筛选" })).toHaveTextContent("已完成");
    await waitFor(() => expect(taskQuery.get("view")).toBe("today"));
    expect(taskQuery.get("status")).toBe("done");
  });

  it("moves an existing task from Todo to In Progress using its list row", async () => {
    const user = userEvent.setup();
    let task = makeTask();
    const updateTask = vi.fn();

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const { pathname } = new URL(String(input), window.location.origin);
      if (pathname.endsWith("/summary")) return okJson(SUMMARY);
      if (pathname.endsWith("/projects")) {
        return okJson({ items: [ACTIVE_PROJECT] });
      }
      if (pathname.endsWith("/tags")) return okJson({ items: TAGS });
      if (pathname.endsWith("/members")) return okJson({ items: MEMBERS });
      if (pathname.endsWith("/notifications")) {
        return okJson({ items: [], unreadCount: 0 });
      }
      if (pathname.endsWith("/tasks")) return okJson({ items: [task] });
      if (pathname.endsWith(`/tasks/${task.id}`) && init?.method === "PATCH") {
        updateTask(JSON.parse(String(init.body)));
        task = { ...task, status: "in_progress" };
        return okJson({ task, spawnedRecurringTask: null });
      }
      return okJson({});
    });

    render(
      <ThemeProvider>
        <ToastProvider>
          <WorkspaceShell
            user={ADMIN_USER}
            workspaces={[WORKSPACE]}
            activeWorkspace={WORKSPACE}
            onSelectWorkspace={vi.fn()}
            onWorkspaceUpdated={vi.fn()}
            onWorkspaceCreatedOrJoined={vi.fn()}
            onLeftWorkspace={vi.fn()}
            onLogout={vi.fn()}
          />
        </ToastProvider>
      </ThemeProvider>,
    );

    const statusName = { name: `修改「${task.title}」的状态` };
    const status = await screen.findByRole("combobox", statusName);
    expect(status).toHaveTextContent("待办");
    await user.click(status);
    await user.click(screen.getByRole("option", { name: "进行中" }));

    expect(updateTask).toHaveBeenCalledExactlyOnceWith({
      status: "in_progress",
    });
    const group = await screen.findByRole("region", { name: "进行中任务" });
    const movedStatus = within(group).getByRole("combobox", statusName);
    expect(movedStatus).toHaveTextContent("进行中");
    await waitFor(() => expect(movedStatus).toHaveFocus());
    expect(screen.queryByRole("dialog", { name: "任务详情面板" })).toBeNull();
  });

  it("passes status filter in WorkspaceShell GET /tasks and aborts in-flight task fetch on unmount", async () => {
    const user = userEvent.setup();
    const taskRequests: { url: string; signal?: AbortSignal | null }[] = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/projects")) return okJson({ items: [ACTIVE_PROJECT] });
      if (url.includes("/tags")) return okJson({ items: TAGS });
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      if (url.includes("/notifications"))
        return okJson({ items: [], unreadCount: 0 });
      if (url.includes("/tasks")) {
        taskRequests.push({ url, signal: init?.signal });
        return okJson({ items: [] });
      }
      return okJson({});
    });

    const { unmount } = render(
      <ThemeProvider>
        <ToastProvider>
          <WorkspaceShell
            user={ADMIN_USER}
            workspaces={[WORKSPACE]}
            activeWorkspace={WORKSPACE}
            onSelectWorkspace={vi.fn()}
            onWorkspaceUpdated={vi.fn()}
            onWorkspaceCreatedOrJoined={vi.fn()}
            onLeftWorkspace={vi.fn()}
            onRefreshWorkspaces={vi.fn().mockResolvedValue(undefined)}
            onLogout={vi.fn()}
          />
        </ToastProvider>
      </ThemeProvider>,
    );

    await waitFor(() => expect(taskRequests.length).toBeGreaterThan(0));
    expect(taskRequests[0].signal).toBeInstanceOf(AbortSignal);

    await user.click(screen.getByRole("combobox", { name: "按状态筛选" }));
    await user.click(screen.getByRole("option", { name: "进行中" }));

    await waitFor(() => {
      expect(
        taskRequests.some((r) => r.url.includes("status=in_progress")),
      ).toBe(true);
    });

    const latestSignal = taskRequests[taskRequests.length - 1].signal;
    unmount();
    expect(latestSignal?.aborted).toBe(true);
  });
});
