import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import type { TaskDto, WorkspaceMemberDto } from "@contracts/api";
import { TaskDiscussion } from "@/components/tasks/TaskDiscussion";
import { TrashPanel } from "@/components/tasks/TrashPanel";
import { ToastProvider } from "@/components/ui/ToastProvider";

const now = "2026-12-09T00:00:00Z";
const task: TaskDto = {
  id: "t1", workspaceId: "w1", title: "Report", description: "", status: "todo", priority: "none",
  position: 0, dueAt: null, remindAt: null, reminderSentAt: null, recurrenceRule: "none", recurrenceInterval: 1,
  recurrenceEndAt: null, recurrenceSpawnedTaskId: null, assigneeId: null, assignee: null, projectId: null,
  createdByUserId: "u1", createdAt: now, updatedAt: now, completedAt: null, tags: [], subtasks: [],
};
const member: WorkspaceMemberDto = {
  userId: "u2", displayName: "小李", role: "member", email: "li@example.test", avatarColor: "#123456", joinedAt: now,
};

afterEach(() => { vi.unstubAllGlobals(); });

it("sends a selected mention with a reply and preserves the draft on a rejected submission", async () => {
  const user = userEvent.setup();
  const post = vi.fn();
  const entries = [
    { id: 1, kind: "Priority", before: "None", after: "High", at: now, author: "小李" },
    { id: 2, kind: "comment", after: "请检查", at: now, author: "小李" },
  ];
  vi.stubGlobal("fetch", async (path: string, options: RequestInit) => {
    expect(path).toBe("/api/workspaces/w1/tasks/t1/discussion");
    if (options.method === "POST") {
      post(JSON.parse(String(options.body)));
      return Response.json({ error: { code: "INVALID", message: "成员已退出" } }, { status: 400 });
    }
    return Response.json({ entries, notification: "auto" });
  });
  render(<TaskDiscussion task={task} members={[member]} />);
  expect(screen.getByRole("tab", { name: "讨论" })).toHaveAttribute("aria-selected", "true");
  await user.click(await screen.findByRole("button", { name: "回复" }));
  const text = screen.getByRole("textbox", { name: "填写评论" });
  await user.type(text, "@小");
  await user.click(screen.getByRole("button", { name: "@小李" }));
  await user.type(text, "收到");
  await user.click(screen.getByRole("button", { name: "发送评论" }));
  expect(post).toHaveBeenCalledWith({ text: "收到", mentions: ["u2"], replyTo: 2 });
  expect(await screen.findByRole("alert")).toHaveTextContent("成员已退出");
  expect(text).toHaveValue("收到");
  await user.click(screen.getByRole("tab", { name: "动态" }));
  expect(screen.getByText("优先级 · 无 → 高")).toBeVisible();
  await user.keyboard("{ArrowLeft}");
  expect(screen.getByRole("textbox", { name: "填写评论" })).toHaveValue("收到");
});

it("dismisses the mention menu with Escape and lets the keyboard select a member", async () => {
  const user = userEvent.setup();
  vi.stubGlobal("fetch", async () => Response.json({ entries: [], notification: "auto" }));
  render(<TaskDiscussion task={task} members={[member]} />);
  const trigger = screen.getByRole("button", { name: "提及成员" });
  await user.click(trigger);
  expect(await screen.findByRole("menuitem", { name: /小李.*li@example.test/ })).toBeVisible();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  await user.keyboard("{ArrowDown}");
  await waitFor(() => expect(screen.getByRole("menuitem")).toHaveFocus());
  await user.keyboard("{Enter}");
  expect(await screen.findByRole("button", { name: "@小李" })).toBeVisible();
  expect(screen.getByRole("textbox", { name: "填写评论" })).toHaveFocus();
});

it("saves comment notification preferences independently and keeps the previous mode on failure", async () => {
  const user = userEvent.setup();
  const save = vi.fn()
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(Response.json({ error: { code: "ERROR", message: "保存失败" } }, { status: 400 }));
  vi.stubGlobal("fetch", async (path: string, options: RequestInit) => {
    if (options.method === "POST") return save(path, JSON.parse(String(options.body)));
    return Response.json({ entries: [], notification: "auto" });
  });
  render(<TaskDiscussion task={task} members={[member]} />);
  expect(screen.getByRole("textbox", { name: "填写评论" })).toBeVisible();
  const mode = await screen.findByRole("combobox", { name: "评论通知" });
  await user.click(mode);
  await user.keyboard("{Escape}");
  await waitFor(() => expect(mode).toHaveFocus());
  expect(save).not.toHaveBeenCalled();
  await user.click(mode);
  await user.click(await screen.findByRole("option", { name: "关注全部评论" }));
  await waitFor(() => expect(mode).toHaveTextContent("关注全部评论"));
  expect(save).toHaveBeenCalledWith("/api/workspaces/w1/tasks/t1/discussion/notification", { mode: "watch" });
  await user.click(mode);
  await user.click(await screen.findByRole("option", { name: "静音（含提及）" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("保存失败");
  expect(mode).toHaveTextContent("关注全部评论");
});

function trashPage(onRestored = vi.fn()) {
  return (
    <ToastProvider>
      <TrashPanel workspaceId="w1" onRestored={onRestored} refreshSeq={0} density="comfortable"
        sidebarControls={{ sidebarCollapsedDesktop: false, onExpandDesktopSidebar: vi.fn(), onOpenMobileSidebar: vi.fn() }}
      />
    </ToastProvider>
  );
}

it("groups trash by local deletion date, warns within 72 hours and resets title search", async () => {
  const user = userEvent.setup();
  const noon = new Date(2026, 11, 31, 12).getTime();
  const hour = 3_600_000;
  const time = (hours: number) => new Date(noon + hours * hour).toISOString();
  const clock = vi.spyOn(Date, "now").mockReturnValue(noon);
  try {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json([
      { id: "1", title: "Report", deletedAt: time(-1), expiresAt: time(719) },
      { id: "2", title: "Review", deletedAt: time(-647), expiresAt: time(73) },
      { id: "3", title: "Plan", deletedAt: time(-648), expiresAt: time(72) },
      { id: "4", title: "Expired", deletedAt: time(-720), expiresAt: time(0) },
    ])));
    render(trashPage());
    expect(await screen.findByText("剩余 3 天")).toHaveClass("text-warning-text");
    expect(screen.getByText("剩余 4 天")).not.toHaveClass("text-warning-text");
    expect(screen.getByText("今天").parentElement).toHaveTextContent("Report");
    expect(screen.getByText("更早").parentElement).toHaveTextContent("Plan");
    expect(screen.queryByText("Expired")).not.toBeInTheDocument();
    const search = screen.getByRole("searchbox", { name: "搜索回收站中的任务" });
    await user.type(search, " rep ");
    expect(screen.getByText("Report")).toBeVisible();
    expect(screen.queryByText("更早")).not.toBeInTheDocument();
    await user.type(search, "x");
    expect(screen.getByText("没有符合筛选条件的任务")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "重置筛选" }));
    expect(search).toHaveFocus();
    expect(screen.getByText("Plan")).toBeVisible();
    expect(fetch).toHaveBeenCalledTimes(1);
  } finally {
    clock.mockRestore();
  }
});

it("keeps the task visible when restore fails and removes it only after a successful restore", async () => {
  const user = userEvent.setup();
  const onRestored = vi.fn();
  const restore = vi.fn()
    .mockResolvedValueOnce(Response.json({ error: { code: "ERROR", message: "恢复失败" } }, { status: 404 }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", async (path: string, options: RequestInit) => {
    if (options.method === "POST") {
      expect(path).toBe("/api/workspaces/w1/tasks/t1/restore");
      return restore();
    }
    return Response.json([{ id: "t1", title: "Report", deletedAt: new Date(), expiresAt: new Date(Date.now() + 30 * 86_400_000) }]);
  });
  render(trashPage(onRestored));
  const button = await screen.findByRole("button", { name: "恢复「Report」" });
  await user.click(button);
  expect(await screen.findByRole("alert")).toHaveTextContent("恢复失败");
  expect(onRestored).not.toHaveBeenCalled();
  await user.click(button);
  await waitFor(() => expect(onRestored).toHaveBeenCalledOnce());
  expect(onRestored).toHaveBeenCalledWith("t1", false);
  expect(await screen.findByText("已恢复「Report」")).toBeVisible();
  expect(screen.getByText("回收站是空的")).toBeVisible();
  expect(screen.queryByText("Report")).not.toBeInTheDocument();
});
