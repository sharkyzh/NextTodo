import { afterEach, expect, it, vi } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PushChannelDto, WorkspaceSummaryDto } from "@contracts/api";
import { NotificationTabs } from "@/components/settings/sections/PushNotifications";
import { TeamPageFixture } from "@/test/TeamPageFixture";
import { PushApps } from "@/components/admin/PushApps";
import { I18nProvider } from "@/lib/i18n";
import { ToastProvider } from "@/components/ui/ToastProvider";

const workspace: WorkspaceSummaryDto = {
  id: "design", name: "Design", inviteCode: null, role: "member", memberCount: 2, createdAt: "2026-09-01T00:00:00Z",
};
const channel: PushChannelDto = {
  destination: "manual",
  id: "first", name: "Chat", platform: "telegram", projectId: null, mode: "private", timeZone: "UTC",
  enabled: true, reminder: true, creation: false, statusChange: false, deletion: false, assignment: false, comment: false, mention: false,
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
        <TeamPageFixture workspace={ws} members={[]}
          user={{ id: "user", email: "user@example.test", displayName: "User", avatarColor: "#123456",
            locale: "zh-CN", themeMode: "system", themePalette: "indigo", liquidGlassEnabled: false,
            taskDetailsPlacement: "center", taskDetailsWidth: "standard", listDensity: "comfortable",
            defaultView: "inbox", createdAt: ws.createdAt }}
          onWorkspaceUpdated={vi.fn()}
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

it.each([
  ["creation", "任务创建"],
  ["statusChange", "任务状态变更"],
  ["deletion", "删除任务"],
])("saves %s separately for personal and team channels", async (event, label) => {
  const user = userEvent.setup();
  const admin = { ...workspace, role: "admin" } satisfies WorkspaceSummaryDto;
  const group = { ...channel, id: "team", destination: "group" };
  const fetch = vi.spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({ channels: [channel], platforms: [] }))
    .mockResolvedValueOnce(Response.json({ ...channel, [event]: true }))
    .mockResolvedValueOnce(Response.json([group]))
    .mockResolvedValueOnce(Response.json({ items: [] }))
    .mockResolvedValueOnce(Response.json({ ...group, [event]: true }));
  const view = render(page(admin));
  await user.click(screen.getByRole("tab", { name: "个人推送" }));
  const personal = await screen.findByRole("checkbox", { name: `Telegram · ${label}` });
  expect(personal).not.toBeChecked();
  await user.click(personal);
  await waitFor(() => expect(personal).toBeChecked());
  expect(String(fetch.mock.calls[1][0])).toContain("/push/personal");
  const subscriptions = { creation: false, statusChange: false, deletion: false, reminder: true, assignment: false, [event]: true };
  expect(JSON.parse(String(fetch.mock.calls[1][1]?.body))).toMatchObject(subscriptions);
  view.rerender(teamSettings(admin));
  await user.click(screen.getByRole("button", { name: "团队推送" }));
  const team = await screen.findByRole("checkbox", { name: `Telegram · ${label}` });
  expect(team).not.toBeChecked();
  await user.click(team);
  await waitFor(() => expect(team).toBeChecked());
  expect(String(fetch.mock.calls[4][0])).toContain("/push/team");
  expect(JSON.parse(String(fetch.mock.calls[4][1]?.body))).toMatchObject({ id: "team", ...subscriptions });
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
  expect(screen.queryByRole("button", { name: /^连接 / })).not.toBeInTheDocument();
  view.rerender(teamSettings(workspace));
  expect(screen.queryByRole("button", { name: "团队推送" })).not.toBeInTheDocument();
  expect(fetch).toHaveBeenCalledTimes(1);
  view.rerender(teamSettings(admin));
  await user.click(screen.getByRole("button", { name: "团队推送" }));
  await user.click(await screen.findByRole("button", { name: "连接 Telegram" }));
  expect(screen.getByLabelText(/Bot Token/, { selector: "input" })).toBeVisible();
  view.rerender(teamSettings(workspace));
  expect(screen.queryByLabelText(/Bot Token/)).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "工作区设置", current: "page" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "团队推送" })).not.toBeInTheDocument();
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
  await user.click(screen.getByRole("button", { name: "团队推送" }));
  const connect = await screen.findByRole("button", { name: "连接 Telegram" });
  expect(screen.queryByRole("button", { name: "添加渠道" })).not.toBeInTheDocument();
  await user.click(connect);
  await user.keyboard("{Escape}");
  await waitFor(() => expect(connect).toHaveFocus());
  await user.keyboard("{Enter}");
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByRole("heading", { name: "添加推送渠道" })).toHaveFocus();
  const token = dialog.getByLabelText(/Bot Token/, { selector: "input" });
  expect(token).toHaveAttribute("type", "password");
  await user.type(token, "temporary");
  await user.click(dialog.getByRole("button", { name: "推送范围" }));
  await user.click(screen.getByRole("checkbox", { name: "Design brief" }));
  await user.keyboard("{Escape}");
  await user.click(dialog.getByRole("button", { name: /显示机器人令牌/ }));
  expect(token).toHaveAttribute("type", "text");
  await user.click(dialog.getByRole("radio", { name: "简要内容" }));
  expect(dialog.getByText("确认新版首页设计稿")).toBeVisible();
  expect(dialog.queryByText(/负责人 · 林夏/)).not.toBeInTheDocument();
  expect(dialog.getByText(/📅 截止/)).toBeVisible();
  await user.click(dialog.getByRole("radio", { name: "详细内容" }));
  expect(dialog.getByText(/🟠 优先级 · 高/)).toBeVisible();
  await user.click(dialog.getByRole("button", { name: "企业微信" }));
  expect(dialog.getByRole("button", { name: "企业微信", pressed: true })).toHaveFocus();
  expect(dialog.getByRole("radio", { name: "仅提示" })).toBeChecked();
  expect(dialog.getByText("请登录 NextTodo 查看详情。")).toBeVisible();
  expect(dialog.getByLabelText("Webhook 地址")).toHaveValue("");
  expect(dialog.getByLabelText("Webhook 地址")).toHaveAttribute("type", "password");
  await user.type(dialog.getByLabelText("群聊名称"), "Chat");
  await user.type(dialog.getByLabelText("Webhook 地址"), "https://example.invalid/");
  const range = dialog.getByRole("button", { name: "推送范围" });
  await user.click(range);
  expect(screen.getByRole("checkbox", { name: "全部项目" })).toBeChecked();
  await user.click(screen.getByRole("checkbox", { name: "Design brief" }));
  expect(screen.getByRole("checkbox", { name: "全部项目" })).not.toBeChecked();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(range).toHaveFocus());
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
    platform: "wecom", projectId: "p1", projectIds: ["p1"], credentials: { address: "https://example.invalid/" }, mode: "detail",
  });
});

it("searches and edits a team selection without widening an empty or manually complete scope", async () => {
  const user = userEvent.setup();
  const projects = ["Alpha", "Beta", "Gamma"].map(name => ({ id: name[0], name }));
  const saved = { ...channel, destination: "group", projectId: "A", projectIds: ["A", "B"] };
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json([saved]))
    .mockResolvedValueOnce(Response.json({ items: projects }))
    .mockResolvedValueOnce(Response.json({ ...saved, projectIds: ["A", "B", "G"] }));
  render(teamSettings({ ...workspace, role: "admin" }));
  await user.click(screen.getByRole("button", { name: "团队推送" }));
  await user.click(await screen.findByRole("button", { name: "编辑渠道 Telegram" }));
  const range = screen.getByRole("button", { name: "推送范围" });
  const save = screen.getByRole("button", { name: "保存渠道" });
  expect(range).toHaveTextContent("Alpha、Beta");
  await user.click(range);
  const checkbox = (name: string) => screen.getByRole("checkbox", { name });
  expect(checkbox("Alpha")).toBeChecked();
  expect(checkbox("Beta")).toBeChecked();
  await user.click(checkbox("全部项目"));
  expect(checkbox("Alpha")).not.toBeChecked();
  await user.click(screen.getByRole("button", { name: "清空选择" }));
  expect(save).toBeDisabled();
  await user.click(checkbox("Alpha"));
  await user.click(checkbox("Beta"));
  const search = screen.getByRole("searchbox", { name: "搜索项目" });
  await user.type(search, "gAM");
  expect(screen.queryByRole("checkbox", { name: "Alpha" })).toBeNull();
  await user.keyboard("{ArrowDown}{ArrowDown}");
  expect(checkbox("Gamma")).toHaveFocus();
  await user.keyboard(" ");
  expect(checkbox("Gamma")).toBeChecked();
  expect(checkbox("全部项目")).not.toBeChecked();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(range).toHaveFocus());
  expect(range).toHaveTextContent("+1");
  await user.click(save);
  await screen.findByText(/Chat · 已选 3 个项目/);
  expect(JSON.parse(String(fetch.mock.calls[2][1]?.body))).toMatchObject({ projectIds: ["A", "B", "G"] });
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
    .mockResolvedValueOnce(Response.json({ id: "one", expiresAt: new Date(Date.now() + 300000),
      startUrl: "https://t.me/example", botName: "example", bindingCode: "816294" }));
  render(page());
  await user.click(screen.getByRole("tab", { name: "个人推送" }));
  await user.click(await screen.findByRole("button", { name: "绑定账号 Telegram" }));
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.queryByLabelText(/Bot Token/)).not.toBeInTheDocument();
  await user.click(dialog.getByRole("button", { name: "生成绑定链接和绑定码" }));
  expect(await dialog.findByRole("link", { name: "打开 Telegram 机器人" })).toBeVisible();
  expect(dialog.getByText(/@example/)).toBeVisible();
  expect(dialog.getByText("816294")).toBeVisible();
  await user.click(dialog.getByRole("button", { name: "复制" }));
  expect(await navigator.clipboard.readText()).toBe("816294");
  expect(dialog.getByRole("button", { name: "已复制" })).toBeVisible();
  await user.click(dialog.getByRole("button", { name: "飞书" }));
  expect(dialog.queryByText("816294")).toBeNull();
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
