import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type {
  ProjectDto,
  TagDto,
  TaskDto,
  TaskMutationResponse,
  UserDto,
  WorkspaceMemberDto,
  WorkspaceSummaryCountsDto,
  WorkspaceSummaryDto,
} from "@contracts/api";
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
  createdAt: "2026-01-01T00:00:00Z",
};

const MEMBER_USER: UserDto = {
  id: "u-member",
  email: "maya@nexttodo.dev",
  displayName: "Maya Lin",
  avatarColor: "#059669",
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

describe("Workspace task list, recurrence toast, and RBAC", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders tasks, toggles completion, shows recurrence spawn toast, and queries includeCompleted=true in Board view", async () => {
    const user = userEvent.setup();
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

    const taskListUrls: string[] = [];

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
        const resp: TaskMutationResponse = {
          task: completedTask,
          spawnedRecurringTask: spawnedTask,
        };
        return okJson(resp);
      }

      if (url.includes("/tasks") && method === "GET") {
        taskListUrls.push(url);
        return okJson({ items: [RECURRING_TASK] });
      }

      return okJson({});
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

    // Wait for task row + metadata
    expect(await screen.findByText("Weekly metrics sync")).toBeInTheDocument();
    const taskRow = screen.getByTestId(`task-row-${RECURRING_TASK.id}`);
    expect(within(taskRow).getByText("1/2")).toBeInTheDocument();
    expect(within(taskRow).getByText("Weekly")).toBeInTheDocument();
    expect(within(taskRow).getByText("Product Launch")).toBeInTheDocument();

    // Complete recurring task -> toast surfaces spawned occurrence
    const checkbox = screen.getByRole("checkbox", {
      name: /Complete "Weekly metrics sync"/i,
    });
    await user.click(checkbox);

    expect(
      await screen.findByText("Next recurring task created"),
    ).toBeInTheDocument();

    // Switch to Board view -> requests includeCompleted=true
    await user.click(screen.getByRole("button", { name: /^Board$/i }));
    await waitFor(() => {
      expect(
        taskListUrls.some((u) => u.includes("includeCompleted=true")),
      ).toBe(true);
    });
  });

  it("enforces role-based UI controls for Admin vs Member in TeamSettingsModal and TaskInspector", () => {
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
      screen.queryByTestId("workspace-invite-code"),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/Invite codes are only visible to workspace admins/i),
    ).toBeInTheDocument();
  });

  it("restricts task deletion for non-creator Members, permits Admin & Creator, and renders safe Markdown", () => {
    const asyncNoop = vi.fn().mockResolvedValue(undefined);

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

    expect(screen.queryByTestId("delete-task-button")).not.toBeInTheDocument();
    expect(screen.getByTestId("delete-restricted-note")).toHaveTextContent(
      /Only admins or creator can delete/i,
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
    expect(screen.getByTestId("delete-task-button")).toBeInTheDocument();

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
    expect(screen.getByTestId("delete-task-button")).toBeInTheDocument();
  });
});
