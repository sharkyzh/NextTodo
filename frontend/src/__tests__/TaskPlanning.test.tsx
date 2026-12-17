import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TaskDto } from "@contracts/api";
import { api } from "@/api/endpoints";
import { PlannedTime, ReminderOptions, RepeatOptions } from "@/components/tasks/TaskScheduleFields";
import { WorkDashboard } from "@/components/tasks/WorkDashboard";

const now = "2026-12-09T00:00:00Z";
const task: TaskDto = {
  id: "review", title: "评审", workspaceId: "w", description: "", projectId: null, position: 0, status: "todo",
  priority: "high", dueAt: now, remindAt: null, reminderSentAt: null, recurrenceRule: "weekly_days",
  recurrenceInterval: 1, recurrenceEndAt: null, recurrenceSpawnedTaskId: null, assigneeId: null,
  assignee: null, createdByUserId: "me", completedAt: null, createdAt: now, updatedAt: now, tags: [], subtasks: [],
};
const member = {
  userId: "other", displayName: "Alex", email: "alex@example.test", avatarColor: "#059669", role: "member" as const, joinedAt: now,
};

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe("task planning", () => {
  it("commits both boundaries without changing the deadline", async () => {
    const user = userEvent.setup();
    const patch = vi.fn().mockResolvedValue(true);
    render(<PlannedTime task={task} patch={patch} busy={false} />);
    await user.click(screen.getByRole("button", { name: "计划开始" }));
    fireEvent.change(screen.getByLabelText("时间"), { target: { value: "10:15" } });
    await user.click(screen.getByRole("button", { name: "确定" }));
    expect(patch).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "保存时段" }));
    const fields = patch.mock.calls[0][1];
    expect(new Date(fields.plannedStartAt).getHours()).toBe(10);
    expect(Date.parse(fields.plannedEndAt) - Date.parse(fields.plannedStartAt)).toBe(3_600_000);
    expect(fields.dueAt).toBeUndefined();
  });

  it("preserves existing reminder offsets and only offers email to its recipient", async () => {
    const user = userEvent.setup();
    const patch = vi.fn().mockResolvedValue(true);
    const data = { ...task, reminderOffsets: [60] };
    const { rerender } = render(<ReminderOptions task={data} patch={patch} userId="other" busy={false} />);
    expect(screen.queryByRole("checkbox")).toBeNull();
    await user.click(screen.getByRole("button", { name: "提前 15 分钟" }));
    expect(patch).toHaveBeenCalledWith("review", { reminderOffsets: [60, 15] });
    rerender(<ReminderOptions task={data} patch={patch} userId="me" busy={false} />);
    await user.click(screen.getByRole("checkbox", { name: /SMTP/ }));
    expect(patch).toHaveBeenCalledWith("review", { emailReminder: true });
  });

  it("keeps at least one selected weekday and accepts a finite series", async () => {
    const user = userEvent.setup();
    const patch = vi.fn().mockResolvedValue(true);
    render(<RepeatOptions task={{ ...task, recurrenceWeekdays: [1] }} patch={patch} busy={false} />);
    expect(screen.getByRole("button", { name: "一" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "三" }));
    expect(patch).toHaveBeenCalledWith("review", { recurrenceWeekdays: [1, 3] });
    await user.type(screen.getByRole("spinbutton"), "4{Enter}");
    expect(patch).toHaveBeenCalledWith("review", { recurrenceRemaining: 4 });
    await user.click(screen.getByText("跳过本次"));
    expect(patch).not.toHaveBeenCalledWith("review", { skipOccurrence: true });
    await user.click(screen.getByText("确认跳过"));
    expect(patch).toHaveBeenCalledWith("review", { skipOccurrence: true });
  });
});

describe("work dashboard", () => {
  it("groups completions by local day, includes archives and scopes tasks by owner", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 17, 10));
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const today = { ...task, dueAt: new Date(2026, 11, 17, 12).toISOString() };
    const overdue = { ...task, id: "past", title: "队友任务", assigneeId: "other" };
    const done = { ...task, id: "done", status: "done" as const,
      isArchived: true, completedAt: new Date(2026, 11, 14, 0, 1).toISOString() };
    const older = { ...done, id: "old", completedAt: new Date(2026, 10, 22).toISOString() };
    const list = vi.spyOn(api.tasks, "list").mockResolvedValue({ items: [today, overdue, done, older] });
    render(<WorkDashboard workspaceId="w" userId="me" members={[member]} projects={[]} onSelect={onSelect} />);
    expect(await screen.findByText("2026-12-14 · 1")).toBeInTheDocument();
    expect(list).toHaveBeenCalledWith("w", { view: "all", includeCompleted: true, includeArchived: true }, expect.anything());
    expect(screen.getByText("本周完成").nextElementSibling).toHaveTextContent("1");
    expect(screen.getByText("完成趋势 · 1")).toBeInTheDocument();
    expect(screen.queryByText("队友任务")).toBeNull();
    await user.click(screen.getByText("评审"));
    expect(onSelect).toHaveBeenCalledWith(today);
    await user.click(screen.getByText("近 30 天"));
    expect(screen.getByText("完成趋势 · 2")).toBeInTheDocument();
    await user.click(screen.getByText("团队"));
    expect(screen.getByText("2/4 · 50%")).toBeInTheDocument();
    expect(screen.getByText("逾期风险 · 1")).toBeInTheDocument();
    expect(within(screen.getByText("Alex").parentElement!).getByText("1")).toBeVisible();
    await user.click(screen.getByText("队友任务"));
    expect(onSelect).toHaveBeenCalledWith(overdue);
    expect(list).toHaveBeenCalledTimes(1);
  });
});
