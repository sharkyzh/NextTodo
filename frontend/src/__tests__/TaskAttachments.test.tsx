import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TaskAttachmentDto, TaskDetailsPlacement, TaskDto, UserDto } from "@contracts/api";
import { TaskInspector } from "@/components/tasks/TaskInspector";

const now = "2026-12-09T00:00:00Z";
const viewer: UserDto = {
  id: "user", email: "user@example.test", displayName: "Test User", avatarColor: "#4F46E5",
  locale: "zh-CN", themeMode: "system", themePalette: "indigo", liquidGlassEnabled: false, taskDetailsPlacement: "center",
  taskDetailsWidth: "wide", listDensity: "comfortable", defaultView: "today", createdAt: now,
};
const firstTask: TaskDto = {
  id: "first", workspaceId: "workspace", title: "First task", description: "", status: "todo", priority: "none",
  position: 0, dueAt: null, remindAt: null, reminderSentAt: null, recurrenceRule: "none", recurrenceInterval: 1,
  recurrenceEndAt: null, recurrenceSpawnedTaskId: null, assigneeId: null, assignee: null, projectId: null,
  createdByUserId: viewer.id, createdAt: now, updatedAt: now, completedAt: null, tags: [], subtasks: [],
};
const photo: TaskAttachmentDto = { id: "photo", fileName: "现场.jpg", sizeBytes: 4, createdAt: now, canPreview: true };
const firstRoute = "/api/workspaces/workspace/tasks/first/attachments";

function inspector(placement: TaskDetailsPlacement, task: TaskDto = firstTask) {
  const noop = async () => {};
  return (
    <TaskInspector
      task={task} placement={placement} user={viewer} workspaceRole="member" projects={[]} tags={[]} members={[]}
      onClose={vi.fn()} onPatchTask={noop} onSnoozeTask={noop} onDeleteTask={noop} onCreateSubtask={noop}
      onUpdateSubtask={noop} onDeleteSubtask={noop} onReorderSubtasks={noop}
    />
  );
}

function json(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
}

function mockAttachments(handler: (path: string, options: RequestInit) => Promise<Response>) {
  vi.stubGlobal("fetch", (path: string, options: RequestInit) =>
    path.endsWith("/discussion") ? Promise.resolve(json({ entries: [], notification: "auto" })) : handler(path, options));
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("task attachments", () => {
  it("shows the current file limit and blocks uploads when storage is full", async () => {
    mockAttachments(async () => json({
      items: [photo], upload: { enabled: true, fileMb: 2, limited: true, nearLimit: true, full: true },
    }));
    render(inspector("right"));
    expect(await screen.findByText(/存储空间已用完/)).toBeVisible();
    expect(screen.getByRole("button", { name: "上传附件" })).toBeDisabled();
    expect(screen.getByText(photo.fileName)).toBeVisible();
  });

  it("warns at the configured threshold without blocking uploads", async () => {
    mockAttachments(async () => json({
      items: [], upload: { enabled: true, fileMb: 2, limited: true, nearLimit: true, full: false },
    }));
    render(inspector("right"));
    expect(await screen.findByText(/每个不超过 2 MB.*预警/)).toBeVisible();
    expect(screen.getByRole("button", { name: "上传附件" })).toBeEnabled();
  });

  it.each(["center", "right"] as const)("uploads a batch, previews, downloads and confirms deletion in %s details", async (placement) => {
    const user = userEvent.setup();
    let resolveFirstUpload: (response: Response) => void = () => {};
    const firstUpload = new Promise<Response>((resolve) => { resolveFirstUpload = resolve; });
    const fetchMock = vi.fn(async (path: string, options: RequestInit) => {
      if (options.method === "POST" && path === firstRoute) {
        const file = (options.body as FormData).get("file") as File;
        return file.name === photo.fileName ? firstUpload : json({ error: { code: "TEST_REJECTED", message: "上传被拒绝" } }, 400);
      }
      if (options.method === "DELETE" && path === `${firstRoute}/${photo.id}`) return new Response(null, { status: 204 });
      if (path === `${firstRoute}/${photo.id}/download`) return new Response("original bytes");
      if (path === firstRoute) return json({ items: [] });
      throw new Error(`Unexpected request: ${path}`);
    });
    mockAttachments(fetchMock);
    const NativeURL = URL;
    vi.stubGlobal("URL", class extends NativeURL {
      static createObjectURL = vi.fn(() => "blob:test-attachment");
      static revokeObjectURL = vi.fn();
    });
    const clickedDownloads: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clickedDownloads.push(this.download);
    });

    render(inspector(placement));
    const section = await screen.findByRole("region", { name: "附件" });
    await within(section).findByText("暂无附件");
    await user.upload(within(section).getByLabelText("上传附件"), [
      new File(["jpeg"], photo.fileName, { type: "image/jpeg" }),
      new File(["report"], "报告.pdf", { type: "application/pdf" }),
    ]);
    expect(await within(section).findByRole("status")).toHaveTextContent("正在上传 1/2");
    const request = fetchMock.mock.calls.find(([, options]) => options.method === "POST")?.[1];
    expect(request?.headers).toMatchObject({ "X-Requested-With": "NextTodo" });
    expect(request?.headers).not.toHaveProperty("Content-Type");

    await act(async () => { resolveFirstUpload(json(photo, 201)); });
    expect(await within(section).findByText("现场.jpg")).toBeVisible();
    expect(await within(section).findByText("报告.pdf：上传被拒绝")).toBeVisible();

    await user.click(within(section).getByRole("button", { name: "预览 现场.jpg" }));
    const preview = await screen.findByRole("dialog", { name: photo.fileName });
    expect(within(preview).getByRole("img", { name: photo.fileName })).toHaveAttribute("src", `${firstRoute}/${photo.id}/preview`);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: photo.fileName })).not.toBeInTheDocument());
    expect(within(section).getByText("现场.jpg")).toBeVisible();

    await user.click(within(section).getByRole("button", { name: "下载 现场.jpg" }));
    await waitFor(() => expect(clickedDownloads).toEqual([photo.fileName]));

    await user.click(within(section).getByRole("button", { name: "删除 现场.jpg" }));
    const confirmation = await screen.findByRole("alertdialog", { name: "删除附件" });
    expect(fetchMock.mock.calls.some(([, options]) => options.method === "DELETE")).toBe(false);
    await user.click(within(confirmation).getByRole("button", { name: "删除" }));
    await waitFor(() => expect(within(section).queryByText("现场.jpg")).not.toBeInTheDocument());
  });

  it("aborts the previous task's list request and shows member read-only actions", async () => {
    let resolvePrevious: (response: Response) => void = () => {};
    const previous = new Promise<Response>((resolve) => { resolvePrevious = resolve; });
    const second = { ...firstTask, id: "second", title: "Second task", createdByUserId: "another-user" };
    const fetchMock = vi.fn(async (path: string, _options: RequestInit) => path === firstRoute
      ? previous
      : json({ items: [{ ...photo, id: "report", fileName: "second.pdf", canPreview: false }] }));
    mockAttachments(fetchMock);

    const { rerender } = render(inspector("right"));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const signal = fetchMock.mock.calls[0][1].signal;
    rerender(inspector("right", second));
    expect(signal?.aborted).toBe(true);
    expect(await screen.findByText("second.pdf")).toBeVisible();
    await act(async () => { resolvePrevious(json({ items: [photo] })); });

    const section = screen.getByRole("region", { name: "附件" });
    expect(within(section).queryByText(photo.fileName)).not.toBeInTheDocument();
    expect(within(section).queryByRole("button", { name: "上传附件" })).not.toBeInTheDocument();
    expect(within(section).queryByRole("button", { name: "删除 second.pdf" })).not.toBeInTheDocument();
    expect(within(section).getByRole("button", { name: "下载 second.pdf" })).toBeVisible();
  });

  it("lets users retry a malformed attachment list without closing task details", async () => {
    const user = userEvent.setup();
    mockAttachments(vi.fn()
      .mockResolvedValueOnce(json({ title: "Unexpected task response" }))
      .mockResolvedValueOnce(json({ items: [photo] })));

    render(inspector("center"));
    const section = screen.getByRole("region", { name: "附件" });
    expect(await within(section).findByRole("alert")).toBeVisible();
    await user.click(within(section).getByRole("button", { name: "重试" }));
    expect(await within(section).findByText(photo.fileName)).toBeVisible();
  });
});
