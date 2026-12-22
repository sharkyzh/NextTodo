import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ProjectDto, TaskDto, WorkspaceMemberDto } from "@contracts/api";
import { QuickAddBar } from "@/components/tasks/QuickAddBar";
import { KanbanBoardView } from "@/components/tasks/KanbanBoardView";
import { BulkPanel } from "@/components/tasks/BulkPanel";
import { WorkspaceTools } from "@/components/tasks/WorkspaceTools";
import { TaskCalendarView } from "@/components/tasks/TaskCalendarView";
import { api } from "@/api/endpoints";
import { movePlan, planSegments } from "@/components/tasks/PlanningTimeline";
import { parseQuickCapture } from "@/lib/quickCapture";
import { getTaskCalendarDays, stepTaskCalendar } from "@/lib/taskCalendar";

const now = new Date(2026, 11, 17, 10);
afterEach(() => { vi.restoreAllMocks(); });
const iso = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).toISOString();
const member: WorkspaceMemberDto = {
  userId: "maya", displayName: "林雅", email: "maya@example.com", avatarColor: "#059669", role: "member", joinedAt: now.toISOString(),
};
const project: ProjectDto = {
  id: "p", name: "开发", workspaceId: "w", color: "#4f46e5", description: null, isArchived: false,
  openTaskCount: 1, sortOrder: 0, createdAt: now.toISOString(),
};
const task: TaskDto = {
  id: "review", title: "评审", workspaceId: "w", description: "", projectId: null, position: 0, status: "todo",
  priority: "none", dueAt: iso(20, 11), remindAt: null, reminderSentAt: null, recurrenceRule: "none",
  recurrenceInterval: 1, recurrenceEndAt: null, recurrenceSpawnedTaskId: null, assigneeId: null,
  assignee: null, createdByUserId: "maya", completedAt: null, createdAt: now.toISOString(), updatedAt: now.toISOString(), tags: [], subtasks: [],
};

describe("Quick capture", () => {
  it("extracts localized times, priority, exact project and assignee names and repeating dates", () => {
    const parse = (title: string) => parseQuickCapture(title, [project], [member], [], now);
    expect(parse("明天下午3点半 评审 #开发 @林雅 !高")).toMatchObject({
      title: "评审", patch: { projectId: "p", assigneeId: "maya", priority: "high", dueAt: iso(18, 15, 30) },
    });
    expect(parse("下周一上午9点提交周报").patch.dueAt).toBe(iso(21, 9));
    expect(parse("每周五下午5点整理工作总结").patch).toMatchObject({ recurrenceRule: "weekly", dueAt: iso(18, 17) });
    expect(parse("每个工作日 08:30 晨会").patch).toMatchObject({ recurrenceRule: "weekdays", dueAt: iso(18, 8, 30) });
    expect(parse("30分钟后提醒我检查服务器")).toMatchObject({ title: "检查服务器", patch: { dueAt: iso(17, 10, 30), remindAt: iso(17, 10, 30) } });
  });

  it("keeps invalid dates, ambiguous mentions and ordinary email addresses intact", () => {
    const text = "2027年2月29日联系 a@example.com @林雅 #未知";
    expect(parseQuickCapture(text, [], [member, { ...member, userId: "other" }], [], now)).toMatchObject({ title: text, patch: {} });
    for (const title of ["明天25:70 查看", "明天 9:1 查看", "2026-12-012 测试", "明天下午13点执行", "每周一、三、五 巡检", "2026年2月30日 检查"]) {
      expect(parseQuickCapture(title, [], [], [], now)).toMatchObject({ title, patch: {} });
    }
    expect(parseQuickCapture("发给 a@林雅 @林雅 #Product Launch", [{ ...project, name: "Product Launch" }], [member], [], now))
      .toMatchObject({ title: "发给 a@林雅", patch: { assigneeId: "maya", projectId: "p" } });
  });

  it("allows disabling a detected token and retains unsaved pasted lines on failure", async () => {
    const user = userEvent.setup();
    const create = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("offline"));
    render(<QuickAddBar navigation={{ kind: "view", view: "inbox" }} projects={[]} members={[]} onCreateTask={create} />);
    await user.click(screen.getByRole("textbox"));
    await user.paste("明天发布 !高\n讨论\n回顾");
    await user.click(screen.getByRole("button", { name: "取消识别 明天" }));
    await user.click(screen.getByRole("button", { name: "添加 (3)" }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    expect(create).toHaveBeenNthCalledWith(1, expect.objectContaining({ title: "明天发布", priority: "high", dueAt: null }));
    expect(screen.getByDisplayValue("讨论")).toBeInTheDocument();
    expect(screen.getByDisplayValue("回顾")).toBeInTheDocument();
  });
});

it("moves a card to a member or priority without changing its status", async () => {
  const user = userEvent.setup();
  const patch = vi.fn().mockResolvedValue(true);
  const reorder = vi.fn();
  render(<KanbanBoardView tasks={[task]} projectsById={new Map()} members={[member]} navigation={{ kind: "view", view: "all" }}
    selectedTaskId={null} loading={false} onSelectTask={vi.fn()} onToggleComplete={vi.fn()}
    onPatchTask={patch} onReorderTasks={reorder} onCreateTask={vi.fn()} />);
  for (const [index, group] of ["按负责人", "按优先级"].entries()) {
    await user.click(screen.getByRole("button", { name: group }));
    await user.click(screen.getByRole("button", { name: "更改「评审」所在列" }));
    await user.click(await screen.findByRole("menuitem", { name: index ? /紧急/ : /林雅/ }));
  }
  expect(patch.mock.calls).toEqual([["review", { assigneeId: "maya" }], ["review", { priority: "urgent" }]]);
  expect(reorder).not.toHaveBeenCalled();
});

describe("Planning timeline", () => {
  it("opens unscheduled tasks from the day view and navigates by local days", async () => {
    const user = userEvent.setup();
    const select = vi.fn();
    const date = vi.fn();
    const mode = vi.fn();
    render(<TaskCalendarView tasks={[task, { ...task, id: "two", title: "讨论", plannedStartAt: iso(17, 8), plannedEndAt: iso(17, 9) }]}
      mode="day" date={now} loading={false} onMoveTask={vi.fn()} onPatchTask={vi.fn()}
      onChangeDate={date} onChangeMode={mode} onAddTask={vi.fn()} onSelectTask={select} />);
    await user.click(screen.getByRole("button", { name: "评审" }));
    expect(select).toHaveBeenCalledWith(task);
    expect(screen.getByRole("button", { name: /讨论 · 08:00–09:00/ })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "后一天" }));
    expect(date).toHaveBeenCalledWith(new Date(2026, 11, 18, 10));
    await user.click(screen.getByRole("button", { name: "周排期" }));
    expect(mode).toHaveBeenCalledWith("agenda");
  });

  it("schedules, shifts, resizes and removes a plan while leaving the deadline alone", () => {
    const first = movePlan(task, iso(18, 9), false);
    expect(first).toEqual({ plannedStartAt: iso(18, 9), plannedEndAt: iso(18, 10) });
    const plan = { ...task, ...first };
    expect(movePlan(plan, iso(19, 13, 30), false)).toEqual({ plannedStartAt: iso(19, 13, 30), plannedEndAt: iso(19, 14, 30) });
    expect(movePlan(plan, iso(18, 10, 30), true)).toEqual({ plannedStartAt: iso(18, 9), plannedEndAt: iso(18, 11) });
    expect(movePlan(plan, iso(18, 8, 30), true)).toBeNull();
    expect(movePlan(plan, "unscheduled", false)).toEqual({ plannedStartAt: null, plannedEndAt: null });
  });

  it("clips across midnight, places overlapping plans side by side and distinguishes assignees", () => {
    const day = getTaskCalendarDays(now, "day")[0];
    expect(day).toEqual(new Date(2026, 11, 17));
    expect(stepTaskCalendar(day, "day", 1)).toEqual(new Date(2026, 11, 18));
    expect(getTaskCalendarDays(now, "agenda")).toHaveLength(7);
    const segments = planSegments([
      { ...task, plannedStartAt: iso(16, 22), plannedEndAt: iso(17, 2) },
      { ...task, plannedStartAt: iso(17, 1), plannedEndAt: iso(17, 3) },
      { ...task, assigneeId: "other", plannedStartAt: iso(17, 2), plannedEndAt: iso(17, 4) },
    ], day);
    expect(segments).toMatchObject([
      { start: 0, end: 120, count: 2, conflict: true, startsHere: false },
      { start: 60, end: 180, lane: 1, conflict: true },
      { start: 120, end: 240, lane: 0, conflict: false },
    ]);
  });
});

describe("Bulk actions", () => {
  it("focuses the title on open, tabs to the action selector and restores focus on Escape", async () => {
    const user = userEvent.setup();
    render(<WorkspaceTools workspaceId="w" userId={member.userId} members={[member]} projects={[project]}
      tags={[]} tasks={[task]} onApply={vi.fn()} onSelect={vi.fn()} onChanged={vi.fn()} />);
    const opener = screen.getByRole("button", { name: "批量操作" });
    await user.click(opener);
    expect(screen.getByRole("heading", { name: "批量操作" })).toHaveFocus();
    await user.tab();
    const action = screen.getByRole("combobox", { name: "批量操作类型" });
    expect(action).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("option", { name: "指派负责人" })).toBeVisible();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(action).toHaveFocus());
    await user.tab();
    const target = screen.getByRole("combobox", { name: "指派负责人" });
    expect(target).toHaveFocus();
    await user.keyboard("{Enter}");
    await user.click(await screen.findByRole("option", { name: member.displayName }));
    await waitFor(() => expect(target).toHaveFocus());
    expect(target).toHaveTextContent(member.displayName);
    await user.click(action);
    await user.click(await screen.findByRole("option", { name: "移动到项目" }));
    expect(screen.getByRole("combobox", { name: "移动到项目" })).toHaveTextContent("请选择");
    await waitFor(() => expect(action).toHaveFocus());
    await user.keyboard("{Escape}");
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it("preserves other tags, reports partial failures and retries only the failed task", async () => {
    const user = userEvent.setup();
    const tag = { id: "a", name: "前端", workspaceId: "w", color: "#ff0000", createdAt: now.toISOString() };
    const update = vi.spyOn(api.tasks, "update").mockResolvedValue({ task, spawnedRecurringTask: null })
      .mockRejectedValueOnce(new Error("无法修改"));
    const changed = vi.fn();
    const busy = vi.fn();
    render(<BulkPanel workspaceId="w" members={[member]} projects={[project]} tags={[tag]}
      tasks={[task, { ...task, id: "other", title: "讨论", tags: [{ ...tag, id: "b" }] }]}
      onChanged={changed} onBusyChange={busy} />);
    await user.click(screen.getByRole("combobox", { name: "批量操作类型" }));
    await user.click(await screen.findByRole("option", { name: "添加标签" }));
    await user.click(screen.getByRole("combobox", { name: "添加标签" }));
    await user.click(await screen.findByRole("option", { name: tag.name }));
    await user.click(screen.getByLabelText(/全选/));
    await user.click(screen.getByRole("button", { name: "应用操作 (2)" }));
    expect(update.mock.calls).toEqual([
      ["w", task.id, { tagIds: ["a"] }],
      ["w", "other", { tagIds: ["b", "a"] }],
    ]);
    expect(screen.getByRole("status")).toHaveTextContent("成功 1 项，失败 1 项");
    expect(screen.getByRole("checkbox", { name: "评审" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "讨论" })).not.toBeChecked();
    await user.click(screen.getByRole("button", { name: "应用操作 (1)" }));
    expect(update).toHaveBeenLastCalledWith("w", task.id, { tagIds: ["a"] });
    expect(changed).toHaveBeenCalledTimes(2);
    expect(busy.mock.calls).toEqual([[true], [false], [true], [false]]);
  });

  it("only archives completed tasks and requires explicit trash confirmation for the current selection", async () => {
    const user = userEvent.setup();
    const archive = vi.spyOn(api.tasks, "archive").mockResolvedValue(task);
    const remove = vi.spyOn(api.tasks, "delete").mockResolvedValue();
    render(<BulkPanel workspaceId="w" members={[]} projects={[]} tags={[]} onChanged={vi.fn()}
      tasks={[task, { ...task, title: "发布", id: "done", status: "done" }, { ...task, id: "external", workspaceId: "x" }]} />);
    await user.click(screen.getByRole("combobox", { name: "批量操作类型" }));
    await user.click(await screen.findByRole("option", { name: "归档已完成任务" }));
    await user.click(screen.getByLabelText(/全选/));
    await user.click(screen.getByRole("button", { name: "应用操作 (1)" }));
    expect(archive).toHaveBeenCalledExactlyOnceWith("w", "done");
    await user.click(screen.getByRole("combobox", { name: "批量操作类型" }));
    await user.click(await screen.findByRole("option", { name: "移入回收站" }));
    await user.click(screen.getByLabelText(/全选/));
    expect(screen.getByRole("button", { name: "应用操作 (2)" })).toBeDisabled();
    await user.click(screen.getByLabelText(/确认将所选/));
    await user.click(screen.getByLabelText("发布"));
    expect(screen.getByRole("button", { name: "应用操作 (1)" })).toBeDisabled();
    await user.click(screen.getByLabelText(/确认将所选/));
    await user.click(screen.getByRole("button", { name: "应用操作 (1)" }));
    expect(remove).toHaveBeenCalledExactlyOnceWith("w", task.id);
  });
});
