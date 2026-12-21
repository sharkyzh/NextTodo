import { afterEach, expect, it, vi } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PushChannelDto, WorkspaceSummaryDto } from "@contracts/api";
import { NotificationTabs } from "@/components/settings/sections/PushNotifications";
import { I18nProvider } from "@/lib/i18n";
import { ToastProvider } from "@/components/ui/ToastProvider";

const workspace: WorkspaceSummaryDto = {
  id: "design", name: "Design", inviteCode: null, role: "member", memberCount: 2, createdAt: "2026-09-01T00:00:00Z",
};
const channel: PushChannelDto = {
  id: "first", name: "Chat", platform: "telegram", projectId: null, mode: "private", timeZone: "UTC",
  enabled: true, reminder: true, assignment: false, comment: false, mention: false,
};
function page(ws = workspace) {
  return (
    <I18nProvider>
      <ToastProvider>
        <NotificationTabs key={ws.id} workspace={ws}>Local</NotificationTabs>
      </ToastProvider>
    </I18nProvider>
  );
}
afterEach(() => { vi.restoreAllMocks(); });

it("isolates member channels, keeps saved credentials out of edits and restores focus on Escape", async () => {
  const user = userEvent.setup();
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json([channel]))
    .mockResolvedValueOnce(Response.json({ ...channel, assignment: true }));
  render(page());
  expect(screen.queryByRole("tab", { name: "团队推送" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("tab", { name: "个人推送" }));
  const edit = await screen.findByRole("button", { name: "编辑渠道 Telegram" });
  expect(String(fetch.mock.calls[0][0])).toContain("/workspaces/design/push/personal");
  await user.click(edit);
  expect(screen.queryByLabelText(/Bot Token/)).not.toBeInTheDocument();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(edit).toHaveFocus());
  const box = screen.getByRole("checkbox", { name: "Telegram · 指派给我" });
  await user.click(box);
  await waitFor(() => expect(box).toBeChecked());
  const body = JSON.parse(String(fetch.mock.calls[1][1]?.body));
  expect(body).toMatchObject({ id: channel.id, assignment: true, reminder: true });
  expect(body).not.toHaveProperty("credentials");
});

it("keeps the last confirmed subscription after a failed save, and confirms tests before sending", async () => {
  const user = userEvent.setup();
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json([channel]))
    .mockResolvedValueOnce(Response.json({ error: { code: "INVALID", message: "Failed save" } }, { status: 400 }))
    .mockResolvedValueOnce(Response.json({ state: "failed", failure: "rejected" }));
  render(page());
  await user.click(screen.getByRole("tab", { name: "个人推送" }));
  const box = await screen.findByRole("checkbox", { name: "Telegram · 任务提醒" });
  await user.click(box);
  expect(await screen.findByRole("alert")).toHaveTextContent("Failed save");
  expect(box).toBeChecked();
  await user.click(screen.getByRole("button", { name: "测试推送 Telegram" }));
  expect(fetch).toHaveBeenCalledTimes(2);
  await user.click(screen.getByRole("button", { name: "发送测试" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("平台未接受请求");
  expect(String(fetch.mock.calls[2][0])).toContain("/personal/first/test");
});

it("resets credentials on platform change and sends a team project only to its workspace", async () => {
  const user = userEvent.setup();
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json({ items: [{ id: "p1", name: "Design brief" }] }))
    .mockResolvedValueOnce(Response.json({ ...channel, platform: "wecom", projectId: "p1" }));
  render(page({ ...workspace, role: "admin" }));
  await user.click(screen.getByRole("tab", { name: "团队推送" }));
  await user.click(await screen.findByRole("button", { name: "添加渠道" }));
  const dialog = within(screen.getByRole("dialog"));
  await user.type(dialog.getByLabelText(/Bot Token/), "temporary");
  await user.click(dialog.getByRole("button", { name: "企业微信" }));
  expect(dialog.getByLabelText("Webhook 地址")).toHaveValue("");
  await user.type(dialog.getByLabelText("群聊名称"), "Chat");
  await user.type(dialog.getByLabelText("Webhook 地址"), "https://example.invalid/");
  await user.selectOptions(dialog.getByRole("combobox", { name: "推送范围" }), "p1");
  await user.selectOptions(dialog.getByRole("combobox", { name: "消息内容" }), "detail");
  expect(dialog.getByText(/负责人 · 林夏/)).toBeInTheDocument();
  await user.click(dialog.getByRole("button", { name: "保存" }));
  await screen.findByText(/Chat · Design brief/);
  expect(String(fetch.mock.calls[2][0])).toContain("/design/push/team");
  expect(JSON.parse(String(fetch.mock.calls[2][1]?.body))).toMatchObject({
    platform: "wecom", projectId: "p1", credentials: { address: "https://example.invalid/" }, mode: "detail",
  });
});

it("does not display late responses from another workspace", async () => {
  const user = userEvent.setup();
  let finish!: (response: Response) => void;
  vi.spyOn(globalThis, "fetch").mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce(Response.json([]));
  const view = render(page());
  await user.click(screen.getByRole("tab", { name: "个人推送" }));
  view.rerender(page({ ...workspace, id: "other" }));
  await user.click(screen.getByRole("tab", { name: "个人推送" }));
  await screen.findByRole("button", { name: "连接 Telegram" });
  await act(async () => finish(Response.json([channel])));
  expect(screen.queryByText(/Chat ·/)).not.toBeInTheDocument();
});
