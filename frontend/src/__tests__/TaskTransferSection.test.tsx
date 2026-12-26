import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TaskDto, WorkspaceSummaryDto } from "@contracts/api";
import { api } from "@/api/endpoints";
import { SettingsPage } from "@/components/settings/SettingsPage";
import { TaskTransferSection } from "@/components/settings/sections/TaskTransferSection";
import { I18nProvider } from "@/lib/i18n";
import { ThemeProvider } from "@/lib/theme";

const createdAt = "2026-01-01T00:00:00Z";
const workspace: WorkspaceSummaryDto = {
  id: "design", name: "设计组", role: "member", inviteCode: null, memberCount: 3, createdAt,
};
const task: TaskDto = {
  id: "example", workspaceId: workspace.id, title: "首页", description: "初稿",
  projectId: null, assigneeId: "owner", assignee: null, createdByUserId: "other-user",
  status: "todo", priority: "high", position: 0, dueAt: null, remindAt: null, reminderSentAt: null,
  recurrenceRule: "none", recurrenceInterval: 1, recurrenceEndAt: null, recurrenceSpawnedTaskId: null,
  createdAt, updatedAt: createdAt, completedAt: null, tags: [], subtasks: [],
};

function openSection() {
  const onImported = vi.fn();
  render(
    <I18nProvider>
      <TaskTransferSection workspace={workspace} onImported={onImported} />
    </I18nProvider>,
  );
  return onImported;
}

function settings(activeWorkspace: WorkspaceSummaryDto) {
  return (
    <I18nProvider>
      <ThemeProvider>
        <SettingsPage
          activeSection="transfer"
          activeWorkspace={activeWorkspace}
          user={{
            id: "me", email: "me@example.test", displayName: "Me", avatarColor: "#123456",
            locale: "zh-CN", themeMode: "system", themePalette: "indigo", liquidGlassEnabled: false,
            taskDetailsPlacement: "center", taskDetailsWidth: "wide", listDensity: "comfortable",
            defaultView: "today", createdAt,
          }}
          sidebarCollapsedDesktop={false}
          onBack={vi.fn()}
          onChangeLocale={vi.fn()}
          onOpenMobileSidebar={vi.fn()}
          onExpandDesktopSidebar={vi.fn()}
        />
      </ThemeProvider>
    </I18nProvider>
  );
}

async function chooseFile(content: string | ArrayBuffer, name = "tasks.csv") {
  const file = new File([content], name);
  // jsdom's File does not implement arrayBuffer on all supported versions.
  if (!file.arrayBuffer) {
    Object.defineProperty(file, "arrayBuffer", {
      value: async () => typeof content === "string" ? new TextEncoder().encode(content).buffer : content,
    });
  }
  await act(async () => {
    fireEvent.change(screen.getByLabelText("选择文件"), { target: { files: [file] } });
  });
}

function captureDownloads() {
  const createUrl = vi.fn((_blob: Blob | MediaSource) => "blob:tasks");
  const revokeUrl = vi.fn();
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = createUrl;
    static revokeObjectURL = revokeUrl;
  });
  const files: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    files.push(this.download);
  });
  return { createUrl, revokeUrl, files };
}

describe("TaskTransferSection", () => {
  beforeEach(() => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected network request"));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("downloads only active-workspace ordinary tasks, including completed tasks", async () => {
    const list = vi.spyOn(api.tasks, "list").mockResolvedValue({ items: [
      task,
      { ...task, id: "finished", title: "已交付", status: "done", completedAt: createdAt },
      { ...task, id: "archived", title: "归档", isArchived: true },
      { ...task, id: "repeat", title: "重复", recurrenceRule: "weekly" },
      { ...task, id: "foreign", title: "另一个团队", workspaceId: "other" },
    ] });
    const { files, createUrl, revokeUrl } = captureDownloads();
    openSection();
    vi.useFakeTimers();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "导出 JSON" }));
    });
    expect(list).toHaveBeenCalledWith(workspace.id, expect.objectContaining({
      view: "all", includeCompleted: true, includeArchived: false,
    }), expect.any(AbortSignal));
    expect(files).toEqual([expect.stringMatching(/\.json$/)]);
    vi.runOnlyPendingTimers();
    expect(revokeUrl).toHaveBeenCalledWith("blob:tasks");
    vi.useRealTimers();
    const blob = createUrl.mock.calls[0][0];
    if (!(blob instanceof Blob)) throw new Error("Expected a downloadable file");
    const content = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(blob);
    });
    expect(JSON.parse(content)).toEqual([
      expect.objectContaining({ title: "首页", status: "todo" }),
      expect.objectContaining({ title: "已交付", status: "done" }),
    ]);
    expect(content).not.toMatch(/workspaceId|createdByUserId|assigneeId/);
  });

  it("prevents importing every row when one record is invalid, even after a valid preview", async () => {
    const create = vi.spyOn(api.tasks, "create").mockResolvedValue(task);
    openSection();
    await chooseFile("title\nA");
    expect(screen.getByRole("button", { name: /确认导入/ })).toBeEnabled();
    await chooseFile('[{"title":"B"},{"title":"C","workspaceId":"another"}]', "tasks.json");
    expect(screen.getByRole("alert")).toHaveTextContent("共 2 条，1 条有误");
    expect(screen.getByText(/请只使用支持的字段/)).toBeVisible();
    const confirm = screen.getByRole("button", { name: /确认导入/ });
    expect(confirm).toBeDisabled();
    await userEvent.click(confirm);
    expect(create).not.toHaveBeenCalled();
  });

  it("rejects malformed UTF-8 and oversized files without exposing an import action", async () => {
    const create = vi.spyOn(api.tasks, "create").mockResolvedValue(task);
    openSection();
    await chooseFile(new Uint8Array([0xff]).buffer);
    expect(screen.getByRole("alert")).toHaveTextContent(/UTF-8/);
    await chooseFile(new ArrayBuffer(5 * 1024 * 1024 + 1));
    expect(screen.getByRole("alert")).toHaveTextContent(/超过 5 MiB/);
    expect(screen.queryByRole("button", { name: /确认导入/ })).not.toBeInTheDocument();
    expect(create).not.toHaveBeenCalled();
  });

  it("shows the parsed tasks before confirmation and creates them only in the selected workspace", async () => {
    const create = vi.spyOn(api.tasks, "create").mockResolvedValue(task);
    const onImported = openSection();
    await chooseFile("title,priority\n评审,high\n复盘,low");
    expect(screen.getByText("评审")).toBeVisible();
    expect(screen.getByText("复盘")).toBeVisible();
    expect(create).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "确认导入 2 条任务" }));
    expect(create).toHaveBeenCalledTimes(2);
    expect(create).toHaveBeenNthCalledWith(1, workspace.id, expect.objectContaining({ title: "评审", priority: "high" }));
    expect(create).toHaveBeenNthCalledWith(2, workspace.id, expect.objectContaining({ title: "复盘", priority: "low" }));
    expect(screen.getByRole("status")).toHaveTextContent("已向「设计组」新增 2 条任务");
    expect(screen.queryByRole("button", { name: /确认导入/ })).not.toBeInTheDocument();
    expect(onImported).toHaveBeenCalledOnce();
  });

  it("stops after an ambiguous failure without replaying the batch", async () => {
    const create = vi.spyOn(api.tasks, "create").mockResolvedValueOnce(task)
      .mockRejectedValueOnce(new Error("Lost response")).mockResolvedValue(task);
    const onImported = openSection();
    await chooseFile('[{"title":"A"},{"title":"B"},{"title":"C"}]', "tasks.json");
    await userEvent.click(screen.getByRole("button", { name: /确认导入/ }));
    expect(create).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("alert")).toHaveTextContent("已确认新增 1 条，在第 2 条停止");
    expect(screen.queryByRole("button", { name: /确认导入/ })).not.toBeInTheDocument();
    expect(onImported).toHaveBeenCalledOnce();
  });

  it("discards the previous preview and stops sending rows when settings change workspaces", async () => {
    let resolveFirst!: (saved: TaskDto) => void;
    const first = new Promise<TaskDto>(resolve => { resolveFirst = resolve; });
    const create = vi.spyOn(api.tasks, "create").mockReturnValueOnce(first).mockResolvedValue(task);
    const page = render(settings(workspace));
    await chooseFile("title\n设计组任务\n后续任务");
    await userEvent.click(screen.getByRole("button", { name: /确认导入/ }));
    expect(create).toHaveBeenCalledWith(workspace.id, expect.objectContaining({ title: "设计组任务" }));
    page.rerender(settings({ ...workspace, id: "other", name: "运营组" }));
    expect(screen.getByText(/当前工作区 · 运营组/)).toBeVisible();
    expect(screen.queryByText("后续任务")).not.toBeInTheDocument();
    await act(async () => { resolveFirst(task); });
    expect(create).toHaveBeenCalledOnce();
    expect(screen.queryByText(/已向「设计组」/)).not.toBeInTheDocument();
  });

  it("does not download a late export after changing workspaces", async () => {
    let finish!: (result: { items: TaskDto[] }) => void;
    const pending = new Promise<{ items: TaskDto[] }>(resolve => { finish = resolve; });
    const list = vi.spyOn(api.tasks, "list").mockReturnValue(pending);
    const { createUrl } = captureDownloads();
    const page = render(settings(workspace));
    await userEvent.click(screen.getByRole("button", { name: "导出 CSV" }));
    page.rerender(settings({ ...workspace, id: "other", name: "运营组" }));
    expect(list.mock.calls[0][2]?.aborted).toBe(true);
    await act(async () => { finish({ items: [task] }); });
    expect(createUrl).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "导出 CSV" })).toBeEnabled();
  });
});
