import { createRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import type {
  ProjectDto,
  TagDto,
  TaskDto,
  UserDto,
  WorkspaceMemberDto,
  WorkspaceSummaryCountsDto,
  WorkspaceSummaryDto,
} from "@contracts/api";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { isFocusableLiveElement } from "@/lib/focusRestore";
import { ThemeProvider } from "@/lib/theme";
import { AuthView } from "@/components/auth/AuthView";
import { DatePicker, DateTimePicker } from "@/components/ui/date-picker";
import { ToastProvider, useToast } from "@/components/ui/ToastProvider";
import { CommandPalette } from "@/components/overlays/CommandPalette";
import { Sidebar } from "@/components/sidebar/Sidebar";
import { SettingsPage } from "@/components/settings/SettingsPage";
import { QuickAddBar } from "@/components/tasks/QuickAddBar";
import { TaskInspector } from "@/components/tasks/TaskInspector";
import {
  EMPTY_TASK_FILTERS,
  WorkspaceHeader,
} from "@/components/tasks/WorkspaceHeader";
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

const WORKSPACE: WorkspaceSummaryDto = {
  id: "w-1",
  name: "NextTodo Team",
  inviteCode: "NEXTTODO99",
  role: "admin",
  memberCount: 2,
  createdAt: "2026-01-01T00:00:00Z",
};

const SECOND_WORKSPACE: WorkspaceSummaryDto = {
  id: "w-2",
  name: "Design Ops",
  inviteCode: "DESIGN2026",
  role: "member",
  memberCount: 4,
  createdAt: "2026-01-02T00:00:00Z",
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
    userId: "u-maya",
    email: "maya@nexttodo.dev",
    displayName: "Maya Lin",
    avatarColor: "#059669",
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
    description: "Launch plan",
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
  todayCount: 1,
  upcomingCount: 1,
  allOpenCount: 2,
  completedCount: 0,
  overdueCount: 0,
  unreadNotificationCount: 1,
};

function makeTask(overrides: Partial<TaskDto> = {}): TaskDto {
  return {
    id: "t-ui-1",
    workspaceId: "w-1",
    projectId: "p-1",
    title: "Polish shadcn controls",
    description: "",
    status: "todo",
    priority: "high",
    position: 0,
    dueAt: null,
    remindAt: null,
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
        taskId: "t-ui-1",
        title: "First step",
        isCompleted: false,
        position: 0,
        createdAt: "2026-01-01T00:00:00Z",
      },
      {
        id: "st-2",
        taskId: "t-ui-1",
        title: "Second step",
        isCompleted: false,
        position: 1,
        createdAt: "2026-01-01T00:00:00Z",
      },
    ],
    ...overrides,
  };
}

function okJson(data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

describe("shadcn/ui full interactive upgrade", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("releases the quick add focus on Escape and keeps the draft for the next edit", async () => {
    const user = userEvent.setup();
    const create = vi.fn();
    render(
      <I18nProvider>
        <QuickAddBar inputRef={createRef()} navigation={{ kind: "view", view: "today" }}
          projects={PROJECTS} members={MEMBERS} onCreateTask={create} />
      </I18nProvider>,
    );
    const title = screen.getByRole("textbox", { name: "任务标题" });
    await user.type(title, "草稿{Escape}v");
    expect(title).not.toHaveFocus();
    expect(title).toHaveValue("草稿");
    expect(screen.queryByRole("combobox", { name: "快速添加优先级" })).toBeNull();
    await user.click(title);
    expect(screen.getByRole("combobox", { name: "快速添加优先级" })).toBeInTheDocument();
    expect(create).not.toHaveBeenCalled();
  });

  it("maps Radix Select sentinel values cleanly across WorkspaceHeader, QuickAddBar, and TaskInspector", async () => {
    const user = userEvent.setup();
    const onChangeFilters = vi.fn();

    const { unmount } = render(
      <I18nProvider>
        <WorkspaceHeader
          navigation={{ kind: "view", view: "today" }}
          activeProject={null}
          displayMode="list"
          filters={{ ...EMPTY_TASK_FILTERS, assigneeId: "u-maya", tagId: "tag-1" }}
          members={MEMBERS}
          tags={TAGS}
          taskCount={3}
          sidebarCollapsedDesktop={false}
          onExpandDesktopSidebar={vi.fn()}
          onChangeDisplayMode={vi.fn()}
          onChangeFilters={onChangeFilters}
          onNewTaskClick={vi.fn()}
          onOpenMobileSidebar={vi.fn()}
        />
      </I18nProvider>,
    );

    // Resetting assignee back to "All" sentinel produces empty string filter
    await user.click(screen.getByRole("combobox", { name: "按负责人筛选" }));
    await user.click(screen.getByRole("option", { name: "负责人：全部" }));
    expect(onChangeFilters).toHaveBeenCalledWith(
      expect.objectContaining({ assigneeId: "" }),
    );

    // Resetting tag back to "All" sentinel produces empty string filter
    await user.click(screen.getByRole("combobox", { name: "按标签筛选" }));
    await user.click(screen.getByRole("option", { name: "标签：全部" }));
    expect(onChangeFilters).toHaveBeenLastCalledWith(
      expect.objectContaining({ tagId: "" }),
    );
    unmount();

    // QuickAddBar maps sentinels to null on submit
    const onCreateTask = vi.fn().mockResolvedValue(undefined);
    const inputRef = createRef<HTMLInputElement>();
    const quickAdd = render(
      <I18nProvider>
        <QuickAddBar
          inputRef={inputRef}
          navigation={{ kind: "project", projectId: "p-1" }}
          projects={PROJECTS}
          members={MEMBERS}
          onCreateTask={onCreateTask}
        />
      </I18nProvider>,
    );

    const input = screen.getByPlaceholderText(/添加任务/);
    await user.type(input, "Inbox task via sentinel");
    await user.click(screen.getByRole("combobox", { name: "快速添加项目" }));
    await user.click(screen.getByRole("option", { name: "收件箱" }));
    await user.click(screen.getByRole("combobox", { name: "快速添加优先级" }));
    await user.click(screen.getByRole("option", { name: "紧急" }));
    await user.click(screen.getByRole("button", { name: "添加" }));

    await waitFor(() => expect(onCreateTask).toHaveBeenCalledTimes(1));
    expect(onCreateTask).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Inbox task via sentinel",
        priority: "urgent",
        projectId: null,
        assigneeId: null,
      }),
    );
    quickAdd.unmount();

    // TaskInspector maps Unassigned and Inbox sentinels to null PATCH payloads
    const onPatchTask = vi.fn().mockResolvedValue(undefined);
    render(
      <I18nProvider>
        <TaskInspector
          task={makeTask()}
          user={ADMIN_USER}
          workspaceRole="admin"
          projects={PROJECTS}
          tags={TAGS}
          members={MEMBERS}
          onClose={vi.fn()}
          onPatchTask={onPatchTask}
          onSnoozeTask={vi.fn().mockResolvedValue(undefined)}
          onDeleteTask={vi.fn().mockResolvedValue(undefined)}
          onCreateSubtask={vi.fn().mockResolvedValue(undefined)}
          onUpdateSubtask={vi.fn().mockResolvedValue(undefined)}
          onReorderSubtasks={vi.fn().mockResolvedValue(undefined)}
          onDeleteSubtask={vi.fn().mockResolvedValue(undefined)}
        />
      </I18nProvider>,
    );

    await user.click(screen.getByLabelText("负责人"));
    await user.click(screen.getByRole("option", { name: "未指派" }));
    expect(onPatchTask).toHaveBeenCalledWith("t-ui-1", { assigneeId: null });

    await user.click(screen.getByLabelText("项目"));
    await user.click(screen.getByRole("option", { name: "收件箱（无项目）" }));
    expect(onPatchTask).toHaveBeenCalledWith("t-ui-1", { projectId: null });
  });

  it("supports localized DateTimePicker buffered commit, Clear, and live zh-CN/en locale switching", async () => {
    const user = userEvent.setup();
    const onCommit = vi.fn();
    const onDateChange = vi.fn();
    const initialLocalDueIso = new Date(2026, 5, 15, 14, 30, 0, 0).toISOString();

    function PickerHarness() {
      const { toggleLocale } = useI18n();
      return (
        <div>
          <button type="button" onClick={toggleLocale}>
            Switch Locale
          </button>
          <DateTimePicker
            id="test-dt"
            ariaLabel="Due Picker"
            value={initialLocalDueIso}
            onCommit={onCommit}
          />
          <DatePicker
            id="test-d"
            ariaLabel="End Picker"
            value="2026-06-20"
            onChange={onDateChange}
          />
        </div>
      );
    }

    render(
      <I18nProvider>
        <PickerHarness />
      </I18nProvider>,
    );

    const dtTrigger = screen.getByRole("button", { name: "Due Picker" });
    const dateTrigger = screen.getByRole("button", { name: "End Picker" });

    // Default zh-CN formatting (timezone-independent local fixture)
    expect(dtTrigger.textContent).toBe("2026年6月15日 14:30");
    expect(dateTrigger.textContent).toBe("2026年6月20日");

    // Open DateTimePicker: calendar nav buttons are localized in Chinese (B9)
    await user.click(dtTrigger);
    const dtPopover = screen.getByRole("dialog", { name: "Due Picker" });
    expect(
      within(dtPopover).getByRole("button", { name: "上个月" }),
    ).toBeInTheDocument();
    expect(
      within(dtPopover).getByRole("button", { name: "下个月" }),
    ).toBeInTheDocument();

    // Editing time without Apply does NOT commit
    const timeInput = within(dtPopover).getByLabelText("时间");
    fireEvent.change(timeInput, { target: { value: "16:45" } });
    expect(onCommit).not.toHaveBeenCalled();

    // Clicking Apply commits exact expected local ISO once
    await user.click(within(dtPopover).getByRole("button", { name: "确定" }));
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(
      new Date(2026, 5, 15, 16, 45, 0, 0).toISOString(),
    );

    // Switch live to English -> trigger formats and popover controls switch to English
    await user.click(screen.getByRole("button", { name: "Switch Locale" }));
    expect(dtTrigger.textContent).toBe("Jun 15, 2026 14:30");
    expect(dateTrigger.textContent).toBe("Jun 20, 2026");

    await user.click(dtTrigger);
    const enPopover = screen.getByRole("dialog", { name: "Due Picker" });
    expect(
      within(enPopover).getByRole("button", { name: "Previous month" }),
    ).toBeInTheDocument();
    expect(
      within(enPopover).getByRole("button", { name: "Next month" }),
    ).toBeInTheDocument();
    expect(within(enPopover).getByLabelText("Time")).toBeInTheDocument();
    await user.click(within(enPopover).getByRole("button", { name: "Clear" }));
    expect(onCommit).toHaveBeenLastCalledWith(null);

    // DatePicker Clear action commits null
    await user.click(dateTrigger);
    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(onDateChange).toHaveBeenCalledWith(null);
  });

  it("runs async server search in cmdk CommandPalette and selects returned tasks", async () => {
    const user = userEvent.setup();
    const matchedTask = makeTask({ id: "t-search", title: "Quarterly OKR review" });
    const onSelectTask = vi.fn();
    const onClose = vi.fn();

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      okJson({ items: [matchedTask] }),
    );

    render(
      <I18nProvider>
        <CommandPalette
          open
          workspaceId="w-1"
          projects={PROJECTS}
          displayMode="list"
          onClose={onClose}
          onSelectTask={onSelectTask}
          onSelectNavigation={vi.fn()}
          onQuickAdd={vi.fn()}
          onToggleDisplayMode={vi.fn()}
          onCycleTheme={vi.fn()}
          onOpenTeamSettings={vi.fn()}
          onOpenNotifications={vi.fn()}
        />
      </I18nProvider>,
    );

    const searchInput = screen.getByPlaceholderText(/搜索任务/);
    await user.type(searchInput, "OKR");

    const taskOption = await screen.findByRole("option", {
      name: /Quarterly OKR review/,
    });
    await user.click(taskOption);
    expect(onSelectTask).toHaveBeenCalledWith(matchedTask);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("renders Sonner toasts via ToastProvider and invokes action callbacks", async () => {
    const user = userEvent.setup();
    const onUndo = vi.fn();

    function ToastTrigger() {
      const { pushToast } = useToast();
      return (
        <button
          type="button"
          onClick={() =>
            pushToast({
              title: "已归档任务",
              description: "可随时撤销此操作",
              tone: "success",
              action: { label: "撤销", onClick: onUndo },
            })
          }
        >
          Trigger Toast
        </button>
      );
    }

    render(
      <I18nProvider>
        <ThemeProvider>
          <ToastProvider>
            <ToastTrigger />
          </ToastProvider>
        </ThemeProvider>
      </I18nProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Trigger Toast" }));
    expect(await screen.findByText("已归档任务")).toBeInTheDocument();
    expect(screen.getByText("可随时撤销此操作")).toBeInTheDocument();

    const undoButton = await screen.findByRole("button", { name: "撤销" });
    await user.click(undoButton);
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it("keeps TaskInspector open when dismissing nested AlertDialog or subtask drag via Escape", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onDeleteTask = vi.fn().mockResolvedValue(undefined);
    const asyncNoop = vi.fn().mockResolvedValue(undefined);

    render(
      <I18nProvider>
        <TaskInspector
          task={makeTask()}
          placement="right"
          width="standard"
          user={ADMIN_USER}
          workspaceRole="admin"
          projects={PROJECTS}
          tags={TAGS}
          members={MEMBERS}
          onClose={onClose}
          onPatchTask={asyncNoop}
          onSnoozeTask={asyncNoop}
          onDeleteTask={onDeleteTask}
          onCreateSubtask={asyncNoop}
          onUpdateSubtask={asyncNoop}
          onReorderSubtasks={asyncNoop}
          onDeleteSubtask={asyncNoop}
        />
      </I18nProvider>,
    );

    expect(
      screen.getByRole("dialog", { name: "任务详情面板" }),
    ).toBeInTheDocument();

    // 1. Open delete AlertDialog -> pressing Escape closes ONLY AlertDialog, leaving TaskInspector open
    const more = screen.getByRole("button", { name: /的更多操作$/ });
    await user.click(more);
    await user.click(await screen.findByRole("menuitem", { name: "删除任务" }));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(
      screen.getByRole("dialog", { name: "任务详情面板" }),
    ).toBeInTheDocument();

    // 2. Start keyboard subtask drag -> pressing Escape cancels drag without closing TaskInspector
    const firstHandle = screen.getByRole("button", {
      name: "拖拽排序子任务「First step」",
    });
    firstHandle.focus();
    await user.keyboard("[Space]");
    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    expect(
      screen.getByRole("dialog", { name: "任务详情面板" }),
    ).toBeInTheDocument();

    // 3. Confirm delete via AlertDialog calls onDeleteTask
    await user.click(more);
    await user.click(await screen.findByRole("menuitem", { name: "删除任务" }));
    await user.click(screen.getByRole("button", { name: "确认删除" }));
    expect(onDeleteTask).toHaveBeenCalledExactlyOnceWith("t-ui-1");
  });

  it("opens Sidebar DropdownMenus and opens NotificationCenter via CommandPalette even when sidebar is collapsed", async () => {
    const user = userEvent.setup();
    const onSelectWorkspace = vi.fn();
    const onEditProject = vi.fn();

    const sidebarRender = render(
      <I18nProvider>
        <ThemeProvider>
          <Sidebar
            user={ADMIN_USER}
            workspaces={[WORKSPACE, SECOND_WORKSPACE]}
            activeWorkspace={WORKSPACE}
            summary={SUMMARY}
            projects={PROJECTS}
            tags={TAGS}
            navigation={{ kind: "view", view: "today" }}
            selectedTagFilterId={null}
            unreadNotifications={1}
            isCollapsedDesktop={false}
            isOpenMobile={false}
            onToggleCollapseDesktop={vi.fn()}
            onCloseMobile={vi.fn()}
            onSelectWorkspace={onSelectWorkspace}
            onSelectNavigation={vi.fn()}
            onToggleTagFilter={vi.fn()}
            onOpenCommandPalette={vi.fn()}
            onOpenNotifications={vi.fn()}
            onOpenSettings={vi.fn()}
            onOpenTeamModal={vi.fn()}
            onCreateProject={vi.fn()}
            onEditProject={onEditProject}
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

    // Workspace switcher DropdownMenu
    await user.click(screen.getByRole("button", { name: /NextTodo Team/ }));
    await user.click(screen.getByRole("menuitem", { name: /Design Ops/ }));
    expect(onSelectWorkspace).toHaveBeenCalledWith("w-2");

    // Project options DropdownMenu
    await user.click(
      screen.getByRole("button", { name: "项目「Product Launch」的操作" }),
    );
    await user.click(screen.getByRole("menuitem", { name: "编辑" }));
    expect(onEditProject).toHaveBeenCalledWith(PROJECTS[0]);
    sidebarRender.unmount();

    // Collapsed desktop sidebar + CommandPalette -> "打开通知中心" opens NotificationCenter dialog cleanly
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/summary")) return okJson(SUMMARY);
      return okJson({ items: [], unreadCount: 0 });
    });

    render(
      <I18nProvider>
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
        </ThemeProvider>
      </I18nProvider>,
    );

    await user.click(screen.getByRole("button", { name: "收起侧边栏" }));
    await user.keyboard("{Control>}k{/Control}");
    await user.click(screen.getByRole("option", { name: "打开通知中心" }));
    expect(
      await screen.findByRole("dialog", { name: "通知中心" }),
    ).toBeInTheDocument();
  });

  it("renders all palette previews and toggles glass in standalone settings", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <I18nProvider>
        <ThemeProvider>
          <ToastProvider>
            <SettingsPage
              user={ADMIN_USER}
              taskDetailsPlacement="center"
              taskDetailsWidth="wide"
              sidebarCollapsedDesktop={false}
              onChangeTaskDetailsPlacement={vi.fn()}
              onChangeTaskDetailsWidth={vi.fn()}
              onChangeLocale={vi.fn()}
              onBack={vi.fn()}
              onOpenMobileSidebar={vi.fn()}
              onExpandDesktopSidebar={vi.fn()}
            />
          </ToastProvider>
        </ThemeProvider>
      </I18nProvider>,
    );

    await user.click(screen.getByRole("button", { name: "外观与语言" }));

    for (const palette of ["indigo", "teal", "amber", "rose", "cloud"]) {
      expect(
        container.querySelector(`[data-theme-palette="${palette}"]`),
      ).not.toBeNull();
    }

    await user.click(screen.getByRole("radio", { name: "暮莓" }));
    expect(document.documentElement).toHaveAttribute(
      "data-theme-palette",
      "rose",
    );
    await user.click(screen.getByRole("radio", { name: "深色" }));
    expect(document.documentElement).toHaveClass("dark");
    expect(document.documentElement).toHaveAttribute(
      "data-theme-palette",
      "rose",
    );
    await user.click(screen.getByRole("switch", { name: "液态玻璃" }));
    expect(document.documentElement).toHaveClass("dark");
    expect(document.documentElement).toHaveAttribute("data-liquid-glass");
    expect(document.documentElement).toHaveAttribute(
      "data-theme-palette",
      "rose",
    );
  });

  it("B1 + B2: preserves local calendar date for ISO timestamps, untouched seconds/DST timestamps, rejects empty time & DST spring-forward gaps, and allows explicit 00:00", async () => {
    const user = userEvent.setup();
    const onCommit = vi.fn();

    // B1: Local end-of-day ISO timestamp must always display local June 15 (never UTC next day in negative offsets)
    const localEndOfDayIso = new Date(2026, 5, 15, 23, 59, 0, 0).toISOString();
    // B2: Timestamp with non-zero seconds & milliseconds must not be mutated if Apply is clicked untouched
    const exactTimestampIso = new Date(
      2026,
      5,
      15,
      14,
      30,
      45,
      678,
    ).toISOString();

    const { unmount } = render(
      <I18nProvider>
        <div>
          <DatePicker
            id="b1-date"
            ariaLabel="Recurrence End"
            value={localEndOfDayIso}
            onChange={vi.fn()}
          />
          <DateTimePicker
            id="b2-dt"
            ariaLabel="Exact Due"
            value={exactTimestampIso}
            onCommit={onCommit}
          />
        </div>
      </I18nProvider>,
    );

    expect(
      screen.getByRole("button", { name: "Recurrence End" }),
    ).toHaveTextContent("2026年6月15日");

    // Clicking Apply without changing local date or HH:mm closes without calling onCommit
    const dtTrigger = screen.getByRole("button", { name: "Exact Due" });
    await user.click(dtTrigger);
    await user.click(screen.getByRole("button", { name: "确定" }));
    expect(onCommit).not.toHaveBeenCalled();

    // Clearing time input shows inline error, disables Apply, and Enter does not fall back to 00:00
    await user.click(dtTrigger);
    const timeInput = screen.getByLabelText("时间");
    fireEvent.change(timeInput, { target: { value: "" } });
    expect(screen.getByRole("alert")).toHaveTextContent("请输入有效时间（HH:mm）。");
    expect(screen.getByRole("button", { name: "确定" })).toBeDisabled();
    fireEvent.keyDown(timeInput, { key: "Enter" });
    expect(onCommit).not.toHaveBeenCalled();

    // Explicit 00:00 is valid and commits exact local midnight
    fireEvent.change(timeInput, { target: { value: "00:00" } });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    const applyBtn = screen.getByRole("button", { name: "确定" });
    expect(applyBtn).toBeEnabled();
    await user.click(applyBtn);
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(
      new Date(2026, 5, 15, 0, 0, 0, 0).toISOString(),
    );
    unmount();

    // Spring-forward DST nonexistent local time (e.g., 2026-03-08 02:30 -> rolls to 03:30)
    const RealDate = globalThis.Date;
    const dstDateIso = new RealDate(2026, 2, 8, 10, 0, 0, 0).toISOString();
    const DstSimDate = new Proxy(RealDate, {
      construct(target, args, newTarget) {
        if (
          args.length >= 5 &&
          args[0] === 2026 &&
          args[1] === 2 &&
          args[2] === 8 &&
          args[3] === 2 &&
          args[4] === 30
        ) {
          return Reflect.construct(target, [2026, 2, 8, 3, 30, 0, 0], newTarget);
        }
        return Reflect.construct(target, args, newTarget);
      },
    });

    const onDstCommit = vi.fn();
    vi.stubGlobal("Date", DstSimDate);
    try {
      render(
        <I18nProvider>
          <DateTimePicker
            id="b2-dst"
            ariaLabel="DST Picker"
            value={dstDateIso}
            onCommit={onDstCommit}
          />
        </I18nProvider>,
      );

      await user.click(screen.getByRole("button", { name: "DST Picker" }));
      const dstTimeInput = screen.getByLabelText("时间");
      fireEvent.change(dstTimeInput, { target: { value: "02:30" } });
      expect(screen.getByRole("alert")).toHaveTextContent(/夏令时/);
      expect(screen.getByRole("button", { name: "确定" })).toBeDisabled();
      fireEvent.keyDown(dstTimeInput, { key: "Enter" });
      expect(onDstCommit).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("B3: prevents CommandPalette from executing stale search results while a newer query is debouncing or in flight", async () => {
    const user = userEvent.setup();
    const alphaTask = makeTask({ id: "t-alpha", title: "Alpha roadmap" });
    const onSelectTask = vi.fn();
    const onClose = vi.fn();

    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url.includes("q=Alpha")) {
        return Promise.resolve(okJson({ items: [alphaTask] }));
      }
      // Keep Beta fetch pending indefinitely
      return new Promise<Response>(() => {});
    });

    render(
      <I18nProvider>
        <CommandPalette
          open
          workspaceId="w-1"
          projects={PROJECTS}
          displayMode="list"
          onClose={onClose}
          onSelectTask={onSelectTask}
          onSelectNavigation={vi.fn()}
          onQuickAdd={vi.fn()}
          onToggleDisplayMode={vi.fn()}
          onCycleTheme={vi.fn()}
          onOpenTeamSettings={vi.fn()}
          onOpenNotifications={vi.fn()}
        />
      </I18nProvider>,
    );

    const searchInput = screen.getByPlaceholderText(/搜索任务/);
    await user.type(searchInput, "Alpha");
    expect(
      await screen.findByRole("option", { name: /Alpha roadmap/ }),
    ).toBeInTheDocument();

    // Change query to Beta (keep Beta fetch pending) and immediately press Enter
    await user.clear(searchInput);
    await user.type(searchInput, "Beta");
    expect(
      screen.queryByRole("option", { name: /Alpha roadmap/ }),
    ).not.toBeInTheDocument();

    fireEvent.keyDown(searchInput, { key: "Enter" });
    expect(onSelectTask).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("B4 + B5: blocks Ctrl+K while a Select or NotificationCenter is open, and focuses the current view's task input from CommandPalette", async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/projects")) return okJson({ items: PROJECTS });
      if (url.includes("/tags")) return okJson({ items: TAGS });
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      return okJson({ items: [], unreadCount: 0 });
    });

    render(
      <I18nProvider>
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
        </ThemeProvider>
      </I18nProvider>,
    );

    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "按优先级筛选" })).toBeInTheDocument(),
    );

    // B4: Open Priority Select -> Ctrl+K must NOT open CommandPalette
    await user.click(screen.getByRole("combobox", { name: "按优先级筛选" }));
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    await user.keyboard("{Control>}k{/Control}");
    expect(
      screen.queryByRole("dialog", { name: "命令面板" }),
    ).not.toBeInTheDocument();
    await user.keyboard("{Escape}");

    // B5 (List view): Ctrl+K -> "新建任务" focuses QuickAddBar input (not document.body)
    await user.keyboard("{Control>}k{/Control}");
    expect(
      await screen.findByRole("dialog", { name: "命令面板" }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("option", { name: /新建任务/ }));
    const quickAddInput = screen.getByPlaceholderText(/添加今天要完成的任务/);
    await waitFor(() => expect(document.activeElement).toBe(quickAddInput));

    // B5 (Board): Ctrl+K -> "新建任务" opens and focuses the board's composer.
    await user.click(screen.getByRole("button", { name: "看板" }));
    expect(
      screen.queryByPlaceholderText(/添加今天要完成的任务/),
    ).not.toBeInTheDocument();

    await user.keyboard("{Control>}k{/Control}");
    expect(
      await screen.findByRole("dialog", { name: "命令面板" }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("option", { name: /新建任务/ }));

    const boardInput = await screen.findByRole("textbox", { name: "向待办列添加任务" });
    await waitFor(() => expect(boardInput).toHaveFocus());
    expect(screen.getByRole("button", { name: "看板" })).toHaveAttribute("aria-pressed", "true");
  });

  it("B6 + I6 + N1: keeps Sonner action buttons clickable while modal TaskInspector is open without closing modal, supports durationMs <= 0 persistence, and localizes region aria-label", async () => {
    const user = userEvent.setup();
    const onViewNext = vi.fn();
    const onCloseInspector = vi.fn();
    const toastInfoSpy = vi.spyOn(toast, "info");

    function ModalWithToastHarness() {
      const { pushToast } = useToast();
      return (
        <>
          <TaskInspector
            task={makeTask()}
            placement="center"
            width="standard"
            user={ADMIN_USER}
            workspaceRole="admin"
            projects={PROJECTS}
            tags={TAGS}
            members={MEMBERS}
            onClose={onCloseInspector}
            onPatchTask={async () => {
              pushToast({
                title: "已创建下一个重复任务",
                tone: "success",
                action: { label: "查看下一项", onClick: onViewNext },
              });
              pushToast({
                title: "常驻提示",
                tone: "info",
                durationMs: 0,
              });
            }}
            onSnoozeTask={vi.fn().mockResolvedValue(undefined)}
            onDeleteTask={vi.fn().mockResolvedValue(undefined)}
            onCreateSubtask={vi.fn().mockResolvedValue(undefined)}
            onUpdateSubtask={vi.fn().mockResolvedValue(undefined)}
            onReorderSubtasks={vi.fn().mockResolvedValue(undefined)}
            onDeleteSubtask={vi.fn().mockResolvedValue(undefined)}
          />
        </>
      );
    }

    render(
      <I18nProvider>
        <ThemeProvider>
          <ToastProvider>
            <ModalWithToastHarness />
          </ToastProvider>
        </ThemeProvider>
      </I18nProvider>,
    );

    // N1: Localized Sonner containerAriaLabel
    expect(screen.getByLabelText(/通知提示/)).toBeInTheDocument();

    // Trigger toast from inside open modal TaskInspector
    await user.click(screen.getByRole("button", { name: "标记完成" }));

    // I6: durationMs: 0 maps to Number.POSITIVE_INFINITY
    expect(toastInfoSpy).toHaveBeenCalledWith(
      "常驻提示",
      expect.objectContaining({ duration: Number.POSITIVE_INFINITY }),
    );

    // B6: Toast action button is clickable while modal is open and does NOT dismiss the modal
    const viewNextBtn = await screen.findByRole("button", { name: "查看下一项" });
    await user.click(viewNextBtn);
    expect(onViewNext).toHaveBeenCalledTimes(1);
    expect(onCloseInspector).not.toHaveBeenCalled();
    expect(
      screen.getByRole("dialog", { name: "任务详情面板" }),
    ).toBeInTheDocument();
  });

  it("B7 + I3: exposes explicit aria-labels on mobile view switcher buttons and uses pure displayName for Assignee Select typeahead", async () => {
    const user = userEvent.setup();
    const onChangeFilters = vi.fn();
    const typeaheadMembers: WorkspaceMemberDto[] = [
      {
        userId: "u-alice",
        email: "alice@nexttodo.dev",
        displayName: "Alice Chen",
        avatarColor: "#4F46E5",
        role: "admin",
        joinedAt: "2026-01-01T00:00:00Z",
      },
      {
        userId: "u-bob",
        email: "bob@nexttodo.dev",
        displayName: "Bob Lin",
        avatarColor: "#059669",
        role: "member",
        joinedAt: "2026-01-02T00:00:00Z",
      },
    ];

    render(
      <I18nProvider>
        <WorkspaceHeader
          navigation={{ kind: "view", view: "today" }}
          activeProject={null}
          displayMode="list"
          filters={EMPTY_TASK_FILTERS}
          members={typeaheadMembers}
          tags={TAGS}
          taskCount={2}
          sidebarCollapsedDesktop={false}
          onExpandDesktopSidebar={vi.fn()}
          onChangeDisplayMode={vi.fn()}
          onChangeFilters={onChangeFilters}
          onNewTaskClick={vi.fn()}
          onOpenMobileSidebar={vi.fn()}
        />
      </I18nProvider>,
    );

    // B7: Explicit aria-labels remain non-empty even when <span className="hidden sm:inline"> is hidden
    const listBtn = screen.getByRole("button", { name: "列表" });
    const boardBtn = screen.getByRole("button", { name: "看板" });
    expect(listBtn).toHaveAttribute("aria-label", "列表");
    expect(boardBtn).toHaveAttribute("aria-label", "看板");

    // I3: Assignee Select options expose pure displayName and typeahead matches "al" -> "Alice Chen"
    await user.click(screen.getByRole("combobox", { name: "按负责人筛选" }));
    const aliceOption = screen.getByRole("option", { name: "Alice Chen" });
    expect(aliceOption.querySelector('[aria-hidden="true"]')).not.toBeNull();
    await user.keyboard("al");
    await waitFor(() => expect(document.activeElement).toBe(aliceOption));
    await user.keyboard("{Enter}");
    expect(onChangeFilters).toHaveBeenCalledWith(
      expect.objectContaining({ assigneeId: "u-alice" }),
    );
  });

  it("I2: resets deleted selections in QuickAddBar and displays labeled fallback options in TaskInspector for removed members/projects", async () => {
    const user = userEvent.setup();
    const onCreateTask = vi.fn().mockResolvedValue(undefined);
    const inputRef = createRef<HTMLInputElement>();

    const { rerender, unmount } = render(
      <I18nProvider>
        <QuickAddBar
          inputRef={inputRef}
          navigation={{ kind: "project", projectId: "p-1" }}
          projects={PROJECTS}
          members={MEMBERS}
          onCreateTask={onCreateTask}
        />
      </I18nProvider>,
    );

    const input = screen.getByPlaceholderText(/添加任务/);
    await user.type(input, "Check stale drafts");
    await user.click(screen.getByRole("combobox", { name: "快速添加负责人" }));
    await user.click(screen.getByRole("option", { name: "Maya Lin" }));
    expect(
      screen.getByRole("combobox", { name: "快速添加负责人" }),
    ).toHaveTextContent("Maya Lin");
    expect(
      screen.getByRole("combobox", { name: "快速添加项目" }),
    ).toHaveTextContent("Product Launch");

    // Remove p-1 and u-maya from props -> selections reset cleanly to inbox/unassigned
    rerender(
      <I18nProvider>
        <QuickAddBar
          inputRef={inputRef}
          navigation={{ kind: "project", projectId: "p-1" }}
          projects={[]}
          members={[MEMBERS[0]]}
          onCreateTask={onCreateTask}
        />
      </I18nProvider>,
    );

    expect(
      screen.getByRole("combobox", { name: "快速添加负责人" }),
    ).toHaveTextContent("未指派");
    expect(
      screen.getByRole("combobox", { name: "快速添加项目" }),
    ).toHaveTextContent("收件箱");

    await user.click(screen.getByRole("button", { name: "添加" }));
    await waitFor(() => expect(onCreateTask).toHaveBeenCalledTimes(1));
    expect(onCreateTask).toHaveBeenCalledWith(
      expect.objectContaining({
        assigneeId: null,
        projectId: null,
      }),
    );
    unmount();

    // TaskInspector displays explicit labeled fallback options instead of blank triggers
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => okJson({ items: [] }));
    render(
      <I18nProvider>
        <TaskInspector
          task={makeTask({
            assigneeId: "u-departed",
            assignee: {
              userId: "u-departed",
              displayName: "Sam Former",
              avatarColor: "#64748B",
              email: "sam@nexttodo.dev",
            },
            projectId: "p-deleted",
          })}
          user={ADMIN_USER}
          workspaceRole="admin"
          projects={PROJECTS}
          tags={TAGS}
          members={MEMBERS}
          onClose={vi.fn()}
          onPatchTask={vi.fn().mockResolvedValue(undefined)}
          onSnoozeTask={vi.fn().mockResolvedValue(undefined)}
          onDeleteTask={vi.fn().mockResolvedValue(undefined)}
          onCreateSubtask={vi.fn().mockResolvedValue(undefined)}
          onUpdateSubtask={vi.fn().mockResolvedValue(undefined)}
          onReorderSubtasks={vi.fn().mockResolvedValue(undefined)}
          onDeleteSubtask={vi.fn().mockResolvedValue(undefined)}
        />
      </I18nProvider>,
    );

    await screen.findByText("暂无附件");
    expect(screen.getByLabelText("负责人")).toHaveTextContent(
      "Sam Former（已移除成员）",
    );
    expect(screen.getByLabelText("项目")).toHaveTextContent("未知项目");
  });

  it("I4 + I5: uses the workspace for NotificationCenter and restores focus for overlays across the 1024px breakpoint", async () => {
    const user = userEvent.setup();
    let isDesktopMatches = true;
    const listeners = new Set<(event: MediaQueryListEvent) => void>();
    const originalMatchMedia = window.matchMedia;

    const triggerBreakpointChange = (nextDesktop: boolean) => {
      isDesktopMatches = nextDesktop;
      const event = {
        matches: nextDesktop,
        media: "(min-width: 1024px)",
      } as MediaQueryListEvent;
      for (const listener of listeners) {
        listener(event);
      }
    };

    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: (query: string): MediaQueryList => ({
        get matches() {
          return query.includes("1024px") ? isDesktopMatches : false;
        },
        media: query,
        onchange: null,
        addListener: (cb) => {
          listeners.add(cb as (e: MediaQueryListEvent) => void);
        },
        removeListener: (cb) => {
          listeners.delete(cb as (e: MediaQueryListEvent) => void);
        },
        addEventListener: (_type: string, cb: EventListenerOrEventListenerObject) => {
          if (typeof cb === "function") {
            listeners.add(cb as (e: MediaQueryListEvent) => void);
          }
        },
        removeEventListener: (
          _type: string,
          cb: EventListenerOrEventListenerObject,
        ) => {
          if (typeof cb === "function") {
            listeners.delete(cb as (e: MediaQueryListEvent) => void);
          }
        },
        dispatchEvent: () => false,
      }),
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/summary")) return okJson(SUMMARY);
      if (url.includes("/projects")) return okJson({ items: PROJECTS });
      if (url.includes("/tags")) return okJson({ items: TAGS });
      if (url.includes("/members")) return okJson({ items: MEMBERS });
      return okJson({ items: [], unreadCount: 0 });
    });

    try {
      render(
        <I18nProvider>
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
          </ThemeProvider>
        </I18nProvider>,
      );

      await waitFor(() =>
        expect(
          screen.getByRole("button", { name: "项目「Product Launch」的操作" }),
        ).toBeInTheDocument(),
      );

      // I5 desktop path: NotificationCenter renders inside the workspace content area
      const workspace = screen.getByRole("main").parentElement;
      const bellBtn = screen.getByRole("button", { name: "打开通知中心" });
      await user.click(bellBtn);
      const notificationDialog = await screen.findByRole("dialog", { name: "通知中心" });
      expect(notificationDialog.parentElement).toBe(workspace);
      expect(notificationDialog).toHaveFocus();
      await user.keyboard("{Escape}");
      await waitFor(() => expect(document.activeElement).toBe(bellBtn));

      // I4: Opening ProjectModal via DropdownMenu and pressing Escape restores focus to project trigger
      const projectOptionsBtn = screen.getByRole("button", {
        name: "项目「Product Launch」的操作",
      });
      await user.click(projectOptionsBtn);
      await user.click(screen.getByRole("menuitem", { name: "编辑" }));
      expect(
        await screen.findByRole("dialog", { name: "编辑项目" }),
      ).toBeInTheDocument();
      await user.keyboard("{Escape}");
      await waitFor(() => expect(document.activeElement).toBe(projectOptionsBtn));

      // I4: Opening TeamSettingsModal via Workspace switcher DropdownMenu restores focus to workspace switcher
      const wsSwitcherBtn = screen.getByRole("button", { name: /NextTodo Team/ });
      await user.click(wsSwitcherBtn);
      await user.click(screen.getByRole("menuitem", { name: "创建团队" }));
      expect(
        await screen.findByRole("dialog", { name: "团队与工作区" }),
      ).toBeInTheDocument();
      await user.keyboard("{Escape}");
      await waitFor(() => expect(document.activeElement).toBe(wsSwitcherBtn));

      // I4: Opening TagModal via + New Tag restores focus to + New Tag button
      const newTagBtn = screen.getByRole("button", { name: "新建标签" });
      await user.click(newTagBtn);
      expect(
        await screen.findByRole("dialog", { name: "新建标签" }),
      ).toBeInTheDocument();
      await user.keyboard("{Escape}");
      await waitFor(() => expect(document.activeElement).toBe(newTagBtn));

      // I4 + I5: Collapsing the sidebar keeps the same workspace container and the expand button receives focus on close
      await user.click(screen.getByRole("button", { name: "收起侧边栏" }));
      const expandBtn = screen.getByRole("button", { name: "展开侧边栏" });
      (document.activeElement as HTMLElement | null)?.blur();
      await user.keyboard("{Control>}k{/Control}");
      await user.click(screen.getByRole("option", { name: "打开通知中心" }));
      expect(
        (await screen.findByRole("dialog", { name: "通知中心" })).parentElement,
      ).toBe(workspace);
      await user.keyboard("{Escape}");
      await waitFor(() => expect(document.activeElement).toBe(expandBtn));
      await user.click(expandBtn);

      // I5 + I4 mobile path: switch to mobile (< 1024px), open mobile Sidebar Sheet
      act(() => {
        triggerBreakpointChange(false);
      });
      const mobileMenuBtn = screen.getByRole("button", { name: "打开导航栏" });
      await user.click(mobileMenuBtn);
      expect(
        document.querySelector('[data-slot="sheet-content"]'),
      ).not.toBeNull();

      // Crossing back to desktop (>= 1024px) auto-closes mobile Sidebar Sheet cleanly
      act(() => {
        triggerBreakpointChange(true);
      });
      await waitFor(() =>
        expect(
          document.querySelector('[data-slot="sheet-content"]'),
        ).toBeNull(),
      );

      // Mobile Sidebar -> click Notification bell closes mobile Sheet and restores focus to mobile menu button on close
      act(() => {
        triggerBreakpointChange(false);
      });
      await user.click(mobileMenuBtn);
      const mobileSheet = document.querySelector<HTMLElement>(
        '[data-slot="sheet-content"]',
      );
      expect(mobileSheet).not.toBeNull();
      const mobileBell = within(mobileSheet!).getByRole("button", {
        name: "打开通知中心",
      });
      await user.click(mobileBell);
      await waitFor(() =>
        expect(
          document.querySelector('[data-slot="sheet-content"]'),
        ).toBeNull(),
      );
      expect(
        await screen.findByRole("dialog", { name: "通知中心" }),
      ).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "关闭通知中心" }));
      await waitFor(() => expect(document.activeElement).toBe(mobileMenuBtn));
    } finally {
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        value: originalMatchMedia,
      });
    }
  });

  it("I7: switches AuthView with the keyboard and keeps one labelled form with unique input IDs", async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(okJson({ registrationMode: "open" }));
    render(
      <I18nProvider>
        <ThemeProvider>
          <AuthView onAuthenticated={vi.fn()} />
        </ThemeProvider>
      </I18nProvider>,
    );

    const assertAuthForm = (title: string, action: string) => {
      const form = screen.getByRole("form");
      expect(form).toHaveAccessibleName(title);
      const toggle = screen.getByRole("button", { name: action });
      expect(toggle).toHaveAttribute("aria-controls", form.id);
      expect(document.querySelectorAll("#auth-email")).toHaveLength(1);
      expect(document.querySelectorAll("#auth-password")).toHaveLength(1);
      return toggle;
    };

    await screen.findByRole("button", { name: "注册账号" });
    assertAuthForm("欢迎回来", "注册账号").focus();
    await user.keyboard("{Enter}");
    const back = assertAuthForm("注册账号", "返回登录");
    expect(document.querySelectorAll("#auth-display-name")).toHaveLength(1);
    expect(screen.getByLabelText("显示名称")).toHaveFocus();

    back.focus();
    await user.keyboard(" ");
    assertAuthForm("欢迎回来", "注册账号");
    expect(screen.getByLabelText("邮箱或管理员账号")).toHaveFocus();
    expect(screen.queryByLabelText("显示名称")).not.toBeInTheDocument();
  });

  it("B1/B2 low-year: preserves 0099 calendar date in DatePicker and leaves untouched 0099 ISO unchanged in DateTimePicker", async () => {
    const user = userEvent.setup();
    const onDateChange = vi.fn();
    const onDateTimeCommit = vi.fn();

    render(
      <I18nProvider>
        <DatePicker
          id="low-year-date"
          value="0099-06-15"
          ariaLabel="低年份日期"
          onChange={onDateChange}
        />
        <DateTimePicker
          id="low-year-dt"
          value="0099-06-15T12:30:47.123Z"
          ariaLabel="低年份日期时间"
          onCommit={onDateTimeCommit}
        />
      </I18nProvider>,
    );

    const dateTrigger = screen.getByLabelText("低年份日期");
    expect(dateTrigger).not.toHaveTextContent("选择日期");
    expect(dateTrigger).toHaveTextContent("0099");

    const dtTrigger = screen.getByLabelText("低年份日期时间");
    expect(dtTrigger).toHaveTextContent("0099");
    await user.click(dtTrigger);
    await user.click(screen.getByRole("button", { name: "确定" }));
    expect(onDateTimeCommit).not.toHaveBeenCalled();

    // Year 0000 must display as 0000 (ISO uuuu), never 0001 (calendar era yyyy)
    render(
      <I18nProvider>
        <DatePicker
          id="year-zero-date"
          value="0000-06-15"
          ariaLabel="零年份日期"
          onChange={vi.fn()}
        />
        <DateTimePicker
          id="year-zero-dt"
          value="0000-06-15T12:30:00.000Z"
          ariaLabel="零年份日期时间"
          onCommit={vi.fn()}
        />
      </I18nProvider>,
    );
    const y0Date = screen.getByLabelText("零年份日期");
    expect(y0Date).toHaveTextContent("0000年6月15日");
    expect(y0Date).not.toHaveTextContent("0001");
    expect(screen.getByLabelText("零年份日期时间")).toHaveTextContent("0000年");
    await user.click(y0Date);
    expect(
      screen.getByRole("button", { name: /0000年6月15日/ }),
    ).toBeInTheDocument();
  });

  it("B5 completed view + B4 stacked TaskInspector + Escape focus restore on CommandPalette", async () => {
    const user = userEvent.setup();
    const recurringTask: TaskDto = makeTask({
      id: "task-rec",
      title: "Recurring report",
      recurrenceRule: "daily",
      recurrenceInterval: 1,
    });
    const nextTask: TaskDto = makeTask({
      id: "task-rec-next",
      title: "Recurring report (next)",
      recurrenceRule: "daily",
      recurrenceInterval: 1,
    });

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(
      async (input, init) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url.endsWith("/summary")) {
          return okJson({
            inboxCount: 1,
            todayCount: 1,
            upcomingCount: 0,
            allOpenCount: 1,
            completedCount: 1,
            overdueCount: 0,
            unreadNotificationCount: 0,
            projectCounts: [],
          });
        }
        if (url.endsWith("/projects")) return okJson({ items: PROJECTS });
        if (url.endsWith("/tags")) return okJson({ items: TAGS });
        if (url.endsWith("/members")) return okJson({ items: MEMBERS });
        if (url.includes("/notifications")) {
          return okJson({ items: [], unreadCount: 0 });
        }
        if (url.includes(`/tasks/${recurringTask.id}`) && method === "PATCH") {
          return okJson({
            task: { ...recurringTask, status: "done" },
            spawnedRecurringTask: nextTask,
          });
        }
        if (url.endsWith("/attachments")) return okJson({ items: [] });
        if (url.endsWith(`/tasks/${nextTask.id}`) && method === "GET") {
          return okJson(nextTask);
        }
        if (url.includes("/tasks")) {
          return okJson({ items: [recurringTask] });
        }
        return okJson({});
      },
    );

    try {
      render(
        <I18nProvider>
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
          </ThemeProvider>
        </I18nProvider>,
      );

      await screen.findByRole("button", { name: /^Recurring report/ });

      // Double Ctrl+K opens and closes standalone CommandPalette cleanly
      const priorityFilter = screen.getByRole("combobox", {
        name: "按优先级筛选",
      });
      priorityFilter.focus();
      expect(document.activeElement).toBe(priorityFilter);
      await user.keyboard("{Control>}k{/Control}");
      expect(
        await screen.findByRole("dialog", { name: "命令面板" }),
      ).toBeInTheDocument();
      await user.keyboard("{Control>}k{/Control}");
      await waitFor(() => {
        expect(
          screen.queryByRole("dialog", { name: "命令面板" }),
        ).not.toBeInTheDocument();
        expect(document.activeElement).toBe(priorityFilter);
      });

      // Escape closing CommandPalette restores focus to the filter that opened it
      await user.keyboard("{Control>}k{/Control}");
      expect(
        await screen.findByRole("dialog", { name: "命令面板" }),
      ).toBeInTheDocument();
      await user.keyboard("{Escape}");
      await waitFor(() =>
        expect(document.activeElement).toBe(priorityFilter),
      );

      // B5: Completed list view -> CommandPalette "新建任务" leaves Completed and focuses QuickAddBar
      await user.click(screen.getByRole("button", { name: /已完成/ }));
      expect(
        screen.queryByRole("textbox", { name: "任务标题" }),
      ).not.toBeInTheDocument();
      await user.keyboard("{Control>}k{/Control}");
      await user.click(screen.getByRole("option", { name: /新建任务/ }));
      await waitFor(() => {
        const quickAdd = screen.getByRole("textbox", { name: "任务标题" });
        expect(quickAdd).toHaveFocus();
      });

      // B5: Completed board view opens the Inbox composer in the same layout.
      await user.click(screen.getByRole("button", { name: "看板" }));
      const desktopSidebar = document.querySelector<HTMLElement>(
        '[data-sidebar-surface="desktop"]',
      )!;
      await user.click(
        within(desktopSidebar).getByRole("button", { name: /已完成/ }),
      );
      await user.keyboard("{Control>}k{/Control}");
      await user.click(screen.getByRole("option", { name: /新建任务/ }));
      await waitFor(() => {
        const quickAdd = screen.getByRole("textbox", { name: "向待办列添加任务" });
        expect(quickAdd).toHaveFocus();
      });
      expect(screen.getByRole("heading", { name: "收件箱" })).toBeVisible();
      expect(screen.getByRole("button", { name: "看板", pressed: true })).toBeVisible();

      // B4: Complete recurring task -> open CommandPalette -> click toast "查看下一项" -> TaskInspector on top
      await user.click(
        screen.getByRole("checkbox", { name: /Recurring report/ }),
      );
      const viewNextBtn = await screen.findByRole("button", {
        name: "查看下一项",
      });
      await user.keyboard("{Control>}k{/Control}");
      expect(
        await screen.findByRole("dialog", { name: "命令面板" }),
      ).toBeInTheDocument();
      await user.click(viewNextBtn);
      expect(
        await screen.findByRole("dialog", { name: "任务详情面板" }),
      ).toBeInTheDocument();

      // Pressing Ctrl+K while TaskInspector is on top must NOT close underlying CommandPalette
      await user.keyboard("{Control>}k{/Control}");
      expect(
        screen.getByRole("dialog", { name: "任务详情面板" }),
      ).toBeInTheDocument();
      expect(
        document.querySelector('[data-slot="command"]'),
      ).not.toBeNull();
    } finally {
      fetchMock.mockRestore();
    }
  });

  it("I5 live breakpoint NotificationCenter persistence, I4 responsive hidden-button skip & 404 notification focus restore, and mobile Sidebar Escape focus restore", async () => {
    const user = userEvent.setup();
    const originalMatchMedia = window.matchMedia;
    let isDesktop = true;
    const listeners = new Set<(event: MediaQueryListEvent) => void>();

    const triggerBreakpointChange = (nextDesktop: boolean) => {
      isDesktop = nextDesktop;
      const event = {
        matches: nextDesktop,
        media: "(min-width: 1024px)",
      } as MediaQueryListEvent;
      for (const listener of listeners) {
        listener(event);
      }
    };

    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: (query: string): MediaQueryList => ({
        matches: query === "(min-width: 1024px)" ? isDesktop : false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: (
          _type: string,
          listener: EventListenerOrEventListenerObject,
        ) => {
          if (query === "(min-width: 1024px)" && typeof listener === "function") {
            listeners.add(listener as (event: MediaQueryListEvent) => void);
          }
        },
        removeEventListener: (
          _type: string,
          listener: EventListenerOrEventListenerObject,
        ) => {
          if (typeof listener === "function") {
            listeners.delete(listener as (event: MediaQueryListEvent) => void);
          }
        },
        dispatchEvent: () => false,
      }),
    });

    const missingTaskNotification = {
      id: "notif-404",
      workspaceId: WORKSPACE.id,
      userId: ADMIN_USER.id,
      taskId: "task-deleted-404",
      type: "task_assigned" as const,
      title: "Deleted task notification",
      message: "Task was removed",
      actorDisplayName: "Alex",
      taskTitle: "Gone Task",
      hasDueAt: null,
      isRead: false,
      createdAt: "2026-06-15T10:00:00.000Z",
    };

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(
      async (input) => {
        const url = String(input);
        if (url.endsWith("/summary")) {
          return okJson({
            inboxCount: 0,
            todayCount: 0,
            upcomingCount: 0,
            allOpenCount: 0,
            completedCount: 0,
            overdueCount: 0,
            unreadNotificationCount: 1,
            projectCounts: [],
          });
        }
        if (url.endsWith("/projects")) return okJson({ items: PROJECTS });
        if (url.endsWith("/tags")) return okJson({ items: TAGS });
        if (url.endsWith("/members")) return okJson({ items: MEMBERS });
        if (url.includes("/notifications")) {
          return okJson({
            items: [missingTaskNotification],
            unreadCount: 1,
          });
        }
        if (url.includes("/tasks/task-deleted-404")) {
          return new Response(
            JSON.stringify({
              error: { code: "NOT_FOUND", message: "Task not found" },
            }),
            { status: 404, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.includes("/tasks")) return okJson({ items: [] });
        return okJson({});
      },
    );

    try {
      render(
        <I18nProvider>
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
          </ThemeProvider>
        </I18nProvider>,
      );

      await screen.findByRole("button", { name: "新建项目" });

      // I5: Open NotificationCenter via CommandPalette from desktop header button, then cross 1024px -> stays OPEN
      const newTaskBtn = screen.getByRole("button", { name: "新建任务" });
      act(() => {
        newTaskBtn.focus();
      });
      await user.keyboard("{Control>}k{/Control}");
      await user.click(screen.getByRole("option", { name: "打开通知中心" }));
      const notificationDialog = await screen.findByRole("dialog", { name: "通知中心" });
      const openTaskButton = within(notificationDialog).getByRole("button", {
        name: "查看任务",
      });
      act(() => openTaskButton.focus());

      act(() => {
        triggerBreakpointChange(false);
      });
      expect(screen.getByRole("dialog", { name: "通知中心" })).toBe(notificationDialog);
      expect(openTaskButton).toHaveFocus();

      // I4: Clicking a notification whose task returns 404 shows error toast and restores focus (not body)
      await user.click(openTaskButton);
      await screen.findByText("任务已不存在");
      await waitFor(() => expect(document.activeElement).not.toBe(document.body));

      // Switch back to desktop, open ProjectModal from desktop sidebar, narrow to mobile, press Escape -> focuses visible mobile nav button
      act(() => {
        triggerBreakpointChange(true);
      });
      const desktopNewProjectBtn = screen.getByRole("button", {
        name: "新建项目",
      });
      await user.click(desktopNewProjectBtn);
      expect(
        await screen.findByRole("dialog", { name: "新建项目" }),
      ).toBeInTheDocument();
      act(() => {
        triggerBreakpointChange(false);
      });
      await user.keyboard("{Escape}");
      const mobileMenuBtn = screen.getByRole("button", { name: "打开导航栏" });
      await waitFor(() => expect(document.activeElement).toBe(mobileMenuBtn));

      // Mobile Sidebar opened via menu button restores focus back to menu button on Escape
      await user.click(mobileMenuBtn);
      expect(
        document.querySelector('[data-slot="sheet-content"]'),
      ).not.toBeNull();
      await user.keyboard("{Escape}");
      await waitFor(() => {
        expect(
          document.querySelector('[data-slot="sheet-content"]'),
        ).toBeNull();
        expect(document.activeElement).toBe(mobileMenuBtn);
      });
    } finally {
      fetchMock.mockRestore();
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        value: originalMatchMedia,
      });
    }
  });

  it("B6 stacked overflow toasts: keeps hidden 5th+ toast pointer-events: none while visible toasts stay clickable", async () => {
    const user = userEvent.setup();
    const hiddenAction = vi.fn();
    const visibleAction = vi.fn();

    function OverflowToastHarness() {
      const { pushToast } = useToast();
      return (
        <button
          type="button"
          onClick={() => {
            pushToast({
              title: "Toast 1 (overflow hidden)",
              action: { label: "Hidden Action", onClick: hiddenAction },
              durationMs: 0,
            });
            for (let i = 2; i <= 4; i++) {
              pushToast({ title: `Toast ${i}`, durationMs: 0 });
            }
            pushToast({
              title: "Toast 5 (visible front)",
              action: { label: "Visible Action", onClick: visibleAction },
              durationMs: 0,
            });
          }}
        >
          Push 5 Toasts
        </button>
      );
    }

    render(
      <I18nProvider>
        <ThemeProvider>
          <ToastProvider>
            <OverflowToastHarness />
          </ToastProvider>
        </ThemeProvider>
      </I18nProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Push 5 Toasts" }));
    await screen.findByText("Toast 5 (visible front)");

    const hiddenToast = document.querySelector<HTMLElement>(
      '[data-sonner-toast][data-visible="false"]',
    );
    expect(hiddenToast).not.toBeNull();
    expect(window.getComputedStyle(hiddenToast!).pointerEvents).toBe("none");
    const hiddenBtn = within(hiddenToast!).getByRole("button", {
      name: "Hidden Action",
    });
    expect(window.getComputedStyle(hiddenBtn).pointerEvents).toBe("none");

    const visibleBtn = screen.getByRole("button", { name: "Visible Action" });
    await user.click(visibleBtn);
    expect(visibleAction).toHaveBeenCalledTimes(1);
    expect(hiddenAction).not.toHaveBeenCalled();
  });

  it("Final pass checks: computed display:none on viewport-only ancestor, delayed 404 does not steal user focus, and mobile-search -> desktop Escape CommandPalette lands on desktop search button", async () => {
    const user = userEvent.setup();
    const originalMatchMedia = window.matchMedia;
    let isDesktop = true;
    const listeners = new Set<(event: MediaQueryListEvent) => void>();

    const triggerBreakpointChange = (nextDesktop: boolean) => {
      isDesktop = nextDesktop;
      const event = {
        matches: nextDesktop,
        media: "(min-width: 1024px)",
      } as MediaQueryListEvent;
      for (const listener of listeners) {
        listener(event);
      }
    };

    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: (query: string): MediaQueryList => ({
        matches: query === "(min-width: 1024px)" ? isDesktop : false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: (
          _type: string,
          listener: EventListenerOrEventListenerObject,
        ) => {
          if (query === "(min-width: 1024px)" && typeof listener === "function") {
            listeners.add(listener as (event: MediaQueryListEvent) => void);
          }
        },
        removeEventListener: (
          _type: string,
          listener: EventListenerOrEventListenerObject,
        ) => {
          if (typeof listener === "function") {
            listeners.delete(listener as (event: MediaQueryListEvent) => void);
          }
        },
        dispatchEvent: () => false,
      }),
    });

    // 1. CSS display:none on data-viewport-only ancestor must still be rejected by isFocusableLiveElement
    const styleEl = document.createElement("style");
    styleEl.textContent = ".force-hide-for-test { display: none; }";
    document.head.appendChild(styleEl);
    const hiddenWrapper = document.createElement("div");
    hiddenWrapper.dataset.viewportOnly = "desktop";
    hiddenWrapper.className = "force-hide-for-test";
    const hiddenBtn = document.createElement("button");
    hiddenWrapper.appendChild(hiddenBtn);
    document.body.appendChild(hiddenWrapper);

    let reject404Task!: (res: Response) => void;
    const delayed404Notification = {
      id: "notif-delayed-404",
      workspaceId: WORKSPACE.id,
      userId: ADMIN_USER.id,
      taskId: "task-slow-404",
      type: "task_assigned" as const,
      title: "Slow deleted task",
      message: "Will 404 after delay",
      actorDisplayName: "Alex",
      taskTitle: "Slow Task",
      hasDueAt: null,
      isRead: false,
      createdAt: "2026-06-15T10:00:00.000Z",
    };

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(
      async (input) => {
        const url = String(input);
        if (url.endsWith("/summary")) {
          return okJson({
            inboxCount: 0,
            todayCount: 0,
            upcomingCount: 0,
            allOpenCount: 0,
            completedCount: 0,
            overdueCount: 0,
            unreadNotificationCount: 1,
            projectCounts: [],
          });
        }
        if (url.endsWith("/projects")) return okJson({ items: PROJECTS });
        if (url.endsWith("/tags")) return okJson({ items: TAGS });
        if (url.endsWith("/members")) return okJson({ items: MEMBERS });
        if (url.includes("/notifications")) {
          return okJson({ items: [delayed404Notification], unreadCount: 1 });
        }
        if (url.includes("/tasks/task-slow-404")) {
          return new Promise<Response>((resolve) => {
            reject404Task = resolve;
          });
        }
        if (url.includes("/tasks")) return okJson({ items: [] });
        return okJson({});
      },
    );

    try {
      expect(isFocusableLiveElement(hiddenBtn)).toBe(false);

      render(
        <I18nProvider>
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
          </ThemeProvider>
        </I18nProvider>,
      );

      await screen.findByRole("button", { name: "新建项目" });

      // 2. Delayed 404 notification jump must NOT steal focus if user moved focus to QuickAddBar
      await user.click(screen.getByRole("button", { name: "打开通知中心" }));
      await user.click(screen.getByRole("button", { name: "查看任务" }));
      const quickAdd = screen.getByPlaceholderText(/添加今天要完成的任务|添加任务/);
      await user.click(quickAdd);
      expect(document.activeElement).toBe(quickAdd);

      act(() => {
        reject404Task(
          new Response(
            JSON.stringify({
              error: { code: "NOT_FOUND", message: "Not found" },
            }),
            { status: 404, headers: { "Content-Type": "application/json" } },
          ),
        );
      });
      await screen.findByText("任务已不存在");
      expect(document.activeElement).toBe(quickAdd);

      // 3. Mobile sidebar search -> CommandPalette -> resize to desktop -> Escape lands on desktop sidebar search button
      act(() => {
        triggerBreakpointChange(false);
      });
      await user.click(screen.getByRole("button", { name: "打开导航栏" }));
      const mobileSheet = document.querySelector<HTMLElement>(
        '[data-slot="sheet-content"]',
      )!;
      await user.click(
        within(mobileSheet).getByRole("button", { name: /搜索任务/ }),
      );
      expect(
        await screen.findByRole("dialog", { name: "命令面板" }),
      ).toBeInTheDocument();

      act(() => {
        triggerBreakpointChange(true);
      });
      await user.keyboard("{Escape}");
      const desktopSearchBtn = document.querySelector<HTMLElement>(
        '[data-sidebar-surface="desktop"] [data-sidebar-trigger="command-palette"]',
      )!;
      await waitFor(() => expect(document.activeElement).toBe(desktopSearchBtn));
    } finally {
      hiddenWrapper.remove();
      styleEl.remove();
      fetchMock.mockRestore();
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        value: originalMatchMedia,
      });
    }
  });

  it("renders QuickAddBar DateTimePicker non-modally without conflicting exit animations, preserves Calendar nav nodes, and supports one-click outside interaction", async () => {
    const user = userEvent.setup();
    const onCreateTask = vi.fn().mockResolvedValue(undefined);
    const inputRef = createRef<HTMLInputElement>();

    const { unmount } = render(
      <I18nProvider>
        <QuickAddBar
          inputRef={inputRef}
          navigation={{ kind: "view", view: "today" }}
          projects={PROJECTS}
          members={MEMBERS}
          onCreateTask={onCreateTask}
        />
      </I18nProvider>,
    );

    const titleInput = screen.getByPlaceholderText(/添加今天要完成的任务/);
    await user.click(titleInput);

    const dueTrigger = screen.getByRole("button", { name: "快速添加截止日期" });

    // Opens immediately on mouse pointerdown (before pointerup/click) without double-toggling on click
    await user.pointer({ keys: "[MouseLeft>]", target: dueTrigger });
    const popover = screen.getByRole("dialog", { name: "快速添加截止日期" });
    await user.pointer("[/MouseLeft]");
    expect(
      screen.getByRole("dialog", { name: "快速添加截止日期" }),
    ).toBe(popover);

    // Explicit animated={false} omits tw-animate-css open/close animation classes
    expect(popover.className).not.toContain("animate-in");
    expect(popover.className).not.toContain("animate-out");
    // Non-modal popover must not lock body pointer-events or scroll
    expect(document.body.style.pointerEvents).not.toBe("none");
    expect(document.body).not.toHaveAttribute("data-scroll-locked");

    // Calendar navigation chevron stays mounted across date selections and day buttons snap without transition delay
    const prevBtn = within(popover).getByRole("button", { name: "上个月" });
    const prevSvgBefore = prevBtn.querySelector("svg");
    const dayButtons = within(within(popover).getByRole("grid")).getAllByRole(
      "button",
    );
    expect(dayButtons[14].className).not.toContain("transition-colors");
    await user.click(dayButtons[14]);
    expect(prevBtn.querySelector("svg")).toBe(prevSvgBefore);

    // Second mouse pointerdown on trigger closes immediately without reopening on click
    await user.pointer({ keys: "[MouseLeft>]", target: dueTrigger });
    expect(
      screen.queryByRole("dialog", { name: "快速添加截止日期" }),
    ).not.toBeInTheDocument();
    await user.pointer("[/MouseLeft]");
    expect(
      screen.queryByRole("dialog", { name: "快速添加截止日期" }),
    ).not.toBeInTheDocument();

    // Synthetic click (e.g. keyboard Enter/Space or touch) still opens cleanly
    fireEvent.click(dueTrigger);
    expect(
      screen.getByRole("dialog", { name: "快速添加截止日期" }),
    ).toBeInTheDocument();

    // Clicking outside directly on the title input closes the popover and keeps focus on the input
    await user.click(titleInput);
    expect(
      screen.queryByRole("dialog", { name: "快速添加截止日期" }),
    ).not.toBeInTheDocument();
    expect(document.activeElement).toBe(titleInput);

    // Re-opening discards the uncommitted day edit and supports instant preset commit
    await user.click(dueTrigger);
    const reopenedPopover = screen.getByRole("dialog", {
      name: "快速添加截止日期",
    });
    await user.click(
      within(reopenedPopover).getByRole("button", { name: "明天" }),
    );
    expect(
      screen.queryByRole("dialog", { name: "快速添加截止日期" }),
    ).not.toBeInTheDocument();
    expect(document.body.style.pointerEvents).not.toBe("none");

    unmount();

    // External value changes while DateTimePicker is open still synchronize draft inputs
    function ControlledPickerHarness() {
      const [val, setVal] = useState<string | null>(
        new Date(2026, 5, 10, 9, 0, 0, 0).toISOString(),
      );
      return (
        <div>
          <button
            type="button"
            onClick={() =>
              setVal(new Date(2026, 5, 18, 17, 45, 0, 0).toISOString())
            }
          >
            External Update
          </button>
          <DateTimePicker
            id="sync-dt"
            ariaLabel="Sync Picker"
            value={val}
            onCommit={setVal}
          />
        </div>
      );
    }

    render(
      <I18nProvider>
        <ControlledPickerHarness />
      </I18nProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Sync Picker" }));
    const syncPopover = screen.getByRole("dialog", { name: "Sync Picker" });
    expect(within(syncPopover).getByLabelText("时间")).toHaveValue("09:00");
    fireEvent.click(screen.getByRole("button", { name: "External Update" }));
    expect(within(syncPopover).getByLabelText("时间")).toHaveValue("17:45");
  });
});
