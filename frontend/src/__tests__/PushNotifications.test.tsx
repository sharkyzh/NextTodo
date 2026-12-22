import { afterEach, expect, it, vi } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PushChannelDto, WorkspaceSummaryDto } from "@contracts/api";
import { NotificationTabs } from "@/components/settings/sections/PushNotifications";
import { TeamSettingsModal } from "@/components/modals/TeamSettingsModal";
import { PushApps } from "@/components/admin/PushApps";
import { I18nProvider } from "@/lib/i18n";
import { ToastProvider } from "@/components/ui/ToastProvider";

const workspace: WorkspaceSummaryDto = {
  id: "design", name: "Design", inviteCode: null, role: "member", memberCount: 2, createdAt: "2026-09-01T00:00:00Z",
};
const channel: PushChannelDto = {
  destination: "manual",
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

function teamSettings(ws: WorkspaceSummaryDto) {
  return (
    <I18nProvider>
      <ToastProvider>
        <TeamSettingsModal open initialTab="general" workspace={ws} members={[]}
          user={{ id: "user", email: "user@example.test", displayName: "User", avatarColor: "#123456",
            locale: "zh-CN", themeMode: "system", themePalette: "indigo", liquidGlassEnabled: false,
            taskDetailsPlacement: "center", taskDetailsWidth: "standard", listDensity: "comfortable",
            defaultView: "inbox", createdAt: ws.createdAt }}
          onClose={vi.fn()} onWorkspaceUpdated={vi.fn()} onWorkspaceCreatedOrJoined={vi.fn()}
          onLeftWorkspace={vi.fn()} onMembersChanged={async () => {}} />
      </ToastProvider>
    </I18nProvider>
  );
}

afterEach(() => { vi.restoreAllMocks(); });

it("isolates member channels, keeps saved credentials out of edits and restores focus on Escape", async () => {
  const user = userEvent.setup();
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json({ channels: [channel], platforms: [] }))
    .mockResolvedValueOnce(Response.json({ ...channel, assignment: true }));
  render(page());
  expect(screen.queryByRole("tab", { name: "团队推送" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("tab", { name: "个人推送" }));
  const edit = await screen.findByRole("button", { name: "编辑渠道 Telegram" });
  expect(String(fetch.mock.calls[0][0])).toContain("/workspaces/design/push/personal");
  await user.click(edit);
  expect(screen.queryByLabelText(/Bot Token/)).not.toBeInTheDocument();
  expect(screen.queryByRole("checkbox", { name: "更换连接凭证" })).not.toBeInTheDocument();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(edit).toHaveFocus());
  const box = screen.getByRole("checkbox", { name: "Telegram · 指派给我" });
  await user.click(box);
  await waitFor(() => expect(box).toBeChecked());
  const body = JSON.parse(String(fetch.mock.calls[1][1]?.body));
  expect(body).toMatchObject({ id: channel.id, assignment: true, reminder: true });
  expect(body).not.toHaveProperty("credentials");
  expect(body).not.toHaveProperty("timeZone");
});

it("keeps the last confirmed subscription after a failed save, and confirms tests before sending", async () => {
  const user = userEvent.setup();
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json({ channels: [channel], platforms: [] }))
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

it("keeps team credentials out of personal settings and hides group controls after demotion", async () => {
  const user = userEvent.setup();
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json({ channels: [], platforms: [] }))
    .mockResolvedValueOnce(Response.json([])).mockResolvedValueOnce(Response.json({ items: [] }));
  const admin = { ...workspace, role: "admin" } satisfies WorkspaceSummaryDto;
  const view = render(page(admin));
  expect(screen.queryByRole("tab", { name: "团队推送" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("tab", { name: "个人推送" }));
  expect(await screen.findByRole("button", { name: "绑定账号 Telegram" })).toBeDisabled();
  expect(screen.queryByRole("button", { name: "添加渠道" })).not.toBeInTheDocument();
  view.rerender(teamSettings(workspace));
  expect(screen.queryByRole("tab", { name: "团队推送" })).not.toBeInTheDocument();
  expect(fetch).toHaveBeenCalledTimes(1);
  view.rerender(teamSettings(admin));
  await user.click(screen.getByRole("tab", { name: "团队推送" }));
  await user.click(await screen.findByRole("button", { name: "添加渠道" }));
  expect(screen.getByLabelText(/Bot Token/, { selector: "input" })).toBeVisible();
  view.rerender(teamSettings(workspace));
  expect(screen.queryByLabelText(/Bot Token/)).not.toBeInTheDocument();
  expect(screen.getByRole("tab", { name: "工作区", selected: true })).toBeVisible();
  expect(screen.queryByRole("tab", { name: "团队推送" })).not.toBeInTheDocument();
});

it("tests only the saved application revision without submitting a draft secret", async () => {
  const user = userEvent.setup();
  const app = { platform: "telegram", revision: "original" };
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json([app]))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  render(<I18nProvider><ToastProvider><PushApps className="" /></ToastProvider></I18nProvider>);
  const opener = screen.getByRole("button", { name: "通知服务" });
  await user.click(opener);
  await user.type(await screen.findByLabelText(/Bot Token/), "draft");
  await user.click(screen.getByRole("button", { name: "测试已保存的连接" }));
  expect(String(fetch.mock.calls[1][0])).toContain("/admin/push-apps/test");
  expect(JSON.parse(String(fetch.mock.calls[1][1]?.body))).toEqual(app);
  await user.click(screen.getByRole("button", { name: "飞书" }));
  expect(screen.queryByRole("button", { name: "测试已保存的连接" })).not.toBeInTheDocument();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(opener).toHaveFocus());
});

it("resets credentials on platform change and sends a team project only to its workspace", async () => {
  const user = userEvent.setup();
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json({ items: [{ id: "p1", name: "Design brief" }] }))
    .mockResolvedValueOnce(Response.json({ ...channel, platform: "wecom", projectId: "p1" }));
  render(teamSettings({ ...workspace, role: "admin" }));
  await user.click(screen.getByRole("tab", { name: "团队推送" }));
  const add = await screen.findByRole("button", { name: "添加渠道" });
  await user.click(add);
  await user.keyboard("{Escape}");
  await waitFor(() => expect(add).toHaveFocus());
  await user.click(add);
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByRole("heading", { name: "添加推送渠道" })).toHaveFocus();
  const token = dialog.getByLabelText(/Bot Token/, { selector: "input" });
  expect(token).toHaveAttribute("type", "password");
  await user.type(token, "temporary");
  await user.click(dialog.getByRole("button", { name: /显示机器人令牌/ }));
  expect(token).toHaveAttribute("type", "text");
  await user.click(dialog.getByRole("radio", { name: "简要内容" }));
  expect(dialog.getByText("确认新版首页设计稿")).toBeVisible();
  expect(dialog.queryByText(/负责人 · 林夏/)).not.toBeInTheDocument();
  await user.click(dialog.getByRole("button", { name: "企业微信" }));
  expect(dialog.getByRole("button", { name: "企业微信", pressed: true })).toHaveFocus();
  expect(dialog.getByRole("radio", { name: "仅提示" })).toBeChecked();
  expect(dialog.getByText("请登录 NextTodo 查看详情。")).toBeVisible();
  expect(dialog.getByLabelText("Webhook 地址")).toHaveValue("");
  expect(dialog.getByLabelText("Webhook 地址")).toHaveAttribute("type", "password");
  await user.type(dialog.getByLabelText("群聊名称"), "Chat");
  await user.type(dialog.getByLabelText("Webhook 地址"), "https://example.invalid/");
  await user.selectOptions(dialog.getByRole("combobox", { name: "推送范围" }), "p1");
  await user.click(dialog.getByRole("radio", { name: "仅提示" }));
  await user.keyboard("{ArrowRight}{ArrowRight}");
  expect(dialog.getByRole("radio", { name: "详细内容" })).toBeChecked();
  expect(dialog.getByText(/负责人 · 林夏/)).toBeInTheDocument();
  expect(dialog.getByText("截止时间按服务器时区显示。")).toBeInTheDocument();
  await user.click(dialog.getByRole("button", { name: "保存渠道" }));
  await screen.findByText(/Chat · Design brief/);
  expect(String(fetch.mock.calls[2][0])).toContain("/design/push/team");
  expect(JSON.parse(String(fetch.mock.calls[2][1]?.body))).not.toHaveProperty("timeZone");
  expect(JSON.parse(String(fetch.mock.calls[2][1]?.body))).toMatchObject({
    platform: "wecom", projectId: "p1", credentials: { address: "https://example.invalid/" }, mode: "detail",
  });
});

it("migrates a visible legacy group only with a private message code and keeps the subscription", async () => {
  const user = userEvent.setup();
  const legacy = { ...channel, platform: "wecom", destination: "group", assignment: true };
  const fetch = vi.spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({ channels: [legacy], platforms: ["wecom"] }))
    .mockResolvedValueOnce(Response.json({ id: "challenge", expiresAt: new Date(Date.now() + 300000), startUrl: null }))
    .mockResolvedValueOnce(Response.json({ ...legacy, destination: "direct" }));
  render(page());
  await user.click(screen.getByRole("tab", { name: "个人推送" }));
  expect(await screen.findByText(/旧版群机器人/)).toBeVisible();
  expect(screen.getByRole("button", { name: "绑定账号 飞书" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "编辑渠道 企业微信" }));
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.queryByLabelText(/Webhook/)).not.toBeInTheDocument();
  await user.click(dialog.getByRole("checkbox", { name: "改为绑定个人账号" }));
  await user.click(dialog.getByRole("button", { name: "保存渠道" }));
  expect(fetch).toHaveBeenCalledTimes(1);
  await user.type(dialog.getByLabelText(/企业微信成员账号/), "member");
  await user.click(dialog.getByRole("button", { name: "发送验证码" }));
  expect(JSON.parse(String(fetch.mock.calls[1][1]?.body))).toEqual({ platform: "wecom", recipient: "member" });
  await user.type(await dialog.findByLabelText("私聊验证码"), "123456");
  await user.click(dialog.getByRole("button", { name: "保存渠道" }));
  expect(await screen.findByText("已验证私聊")).toBeVisible();
  const saved = JSON.parse(String(fetch.mock.calls[2][1]?.body));
  expect(saved).toMatchObject({ id: channel.id, assignment: true, binding: { id: "challenge", code: "123456" } });
  expect(saved).not.toHaveProperty("credentials");
  expect(screen.queryByText(/旧版群机器人/)).not.toBeInTheDocument();
});

it("does not reuse a personal verification across platforms", async () => {
  const user = userEvent.setup();
  const fetch = vi.spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({ channels: [], platforms: ["telegram", "feishu"] }))
    .mockResolvedValueOnce(Response.json({ id: "one", expiresAt: new Date(Date.now() + 300000), startUrl: "https://t.me/example" }));
  render(page());
  await user.click(screen.getByRole("tab", { name: "个人推送" }));
  await user.click(await screen.findByRole("button", { name: "绑定账号 Telegram" }));
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.queryByLabelText(/Bot Token/)).not.toBeInTheDocument();
  await user.click(dialog.getByRole("button", { name: "生成专属绑定链接" }));
  expect(await dialog.findByRole("link", { name: "打开 Telegram 机器人" })).toBeVisible();
  await user.click(dialog.getByRole("button", { name: "飞书" }));
  expect(dialog.queryByRole("link")).toBeNull();
  await user.type(dialog.getByLabelText("个人账号备注"), "Example");
  await user.click(dialog.getByRole("button", { name: "保存渠道" }));
  expect(dialog.getByRole("alert")).toHaveTextContent("请先完成私聊验证");
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("does not display late responses from another workspace", async () => {
  const user = userEvent.setup();
  let finish!: (response: Response) => void;
  vi.spyOn(globalThis, "fetch").mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce(Response.json({ channels: [], platforms: [] }));
  const view = render(page());
  await user.click(screen.getByRole("tab", { name: "个人推送" }));
  view.rerender(page({ ...workspace, id: "other" }));
  await user.click(screen.getByRole("tab", { name: "个人推送" }));
  expect(await screen.findByRole("button", { name: "绑定账号 Telegram" })).toBeDisabled();
  await act(async () => finish(Response.json({ channels: [channel], platforms: [] })));
  expect(screen.queryByText(/Chat ·/)).not.toBeInTheDocument();
});
