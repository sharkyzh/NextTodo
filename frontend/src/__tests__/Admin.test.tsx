import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type {
  AdminLogPage,
  AdminSnapshot,
  AdminTeam,
  AdminUpdatesStatus,
  AdminUser,
  AuthResponse,
  WorkspaceSummaryDto,
} from "@contracts/api";
import { ApiError } from "@/api/client";
import { api } from "@/api/endpoints";
import { App } from "@/App";
import { AdminUpdates } from "@/components/admin/AdminUpdates";
import * as logFormat from "@/components/admin/adminLogFormat";
import {
  buildLogsCsv,
  buildLogsJson,
  formatLogAction,
  formatLogDetail,
  sanitizeCsvCell,
} from "@/components/admin/adminLogFormat";
import { translate } from "@/lib/i18n";

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const session: AuthResponse = {
  adminRole: "root",
  createLimit: 0,
  createdCount: 0,
  user: {
    id: "me",
    displayName: "Admin",
    email: "root@example.com",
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
  },
  workspaces: [],
};

function snapshot(
  role: AdminUser["role"],
  overrides: Partial<AdminSnapshot> = {},
): AdminSnapshot {
  const admin: AdminUser = {
    ...session.user,
    status: "active",
    role,
    lastLoginAt: null,
    reviewedAt: null,
    reason: "",
    rejection: "",
    invitedTeam: null,
    createLimit: null,
    userMb: null,
    bytes: 0,
    hasCreatedContent: false,
  };
  const base: AdminSnapshot = {
    users: [
      admin,
      {
        ...admin,
        id: "pending",
        displayName: "Lin",
        email: "lin@example.com",
        avatarColor: "#0EA5E9",
        status: "pending",
        role: "none",
        reason: "Test request",
      },
      {
        ...admin,
        id: "member",
        displayName: "Chen",
        email: "chen@example.com",
        avatarColor: "#10B981",
        role: "none",
      },
    ],
    teams: [
      {
        id: "team",
        name: "Engineering",
        ownerId: "me",
        createdAt: admin.createdAt,
        disabled: false,
        memberLimit: null,
        teamMb: null,
        taskCount: 12,
        bytes: 80_000_000,
        memberIds: ["me", "member"],
        inviteRevoked: false,
        inviteExpiresAt: null,
        inviteUses: 0,
        inviteLimit: -1,
        allowRegistration: true,
        inviteHistory: [],
        isEmptySoloTeam: false,
      },
    ],
    settings: {
      registrationMode: "open",
      reviewRequired: true,
      allowReapply: true,
      inviteExempt: false,
      allowInvitedRegistration: true,
      maintenance: false,
      uploadsEnabled: true,
      emailNotifications: false,
      createLimit: 3,
      joinLimit: -1,
      memberLimit: -1,
      inviteDays: -1,
      inviteUses: -1,
      fileMb: 10,
      userMb: -1,
      teamMb: -1,
      totalMb: 100,
      warningPercent: 80,
      loginNotice: "",
      banner: "",
      popup: "",
    },
    diagnostics: {
      version: "test",
      schemaVersion: 3,
      uptimeSeconds: 100,
      databaseBytes: 128,
      databaseWalBytes: 0,
      attachmentBytes: 0,
      mailConfigured: false,
      lastBackupAt: null,
      healthy: true,
      generatedAt: "2026-01-02T00:00:00Z",
      totalLogsCount: 0,
    },
    smtp: {
      host: null,
      port: 587,
      from: null,
      user: null,
      passwordConfigured: false,
    },
    trend: [{ date: "2026-01-01", users: 3, tasks: 12 }],
    logs: [],
  };
  return { ...base, ...overrides };
}

afterEach(() => {
  window.history.replaceState(null, "", "/");
  vi.restoreAllMocks();
});

async function selectAdminSignOut(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: /打开账户菜单/ }));
  await user.click(await screen.findByRole("menuitem", { name: "退出登录" }));
}

function mockLogPages(logs: AdminSnapshot["logs"]) {
  return vi.spyOn(api.admin, "logs").mockImplementation(async ({ page, pageSize, category }) => {
    const filtered = category ? logs.filter((log) => log.action.split(".")[0] === category) : logs;
    return {
      items: filtered.slice((page - 1) * pageSize, page * pageSize),
      total: logs.length,
      matched: filtered.length,
      snapshot: "702",
      actorIds: [...new Set(logs.map((log) => log.actorId))],
    };
  });
}

async function openAdmin(
  role: AdminUser["role"] = "root",
  account = session.user,
  customSnapshot?: AdminSnapshot,
  initialPath = "/admin",
) {
  window.history.replaceState(null, "", initialPath);
  vi.spyOn(api.auth, "me").mockResolvedValue({ ...session, user: account, adminRole: role });
  vi.spyOn(api.admin, "load").mockResolvedValue(customSnapshot ?? snapshot(role));
  mockLogPages(customSnapshot?.logs ?? []);
  vi.spyOn(api.admin, "save").mockResolvedValue(undefined);
  render(<App />);
  if (initialPath === "/admin") {
    await screen.findByText("活跃用户");
  } else if (initialPath === "/admin/settings" && (role === "root" || role === "auditor")) {
    await screen.findByRole("navigation", { name: "设置分类导航" });
  } else {
    await screen.findByRole("button", { name: "刷新" });
  }
  return userEvent.setup();
}

describe("site administration", () => {
  it("keeps access restrictions in the icon sidebar and applies admin collapse preferences independently", async () => {
    const user = await openAdmin("operator");
    await user.click(screen.getByRole("button", { name: "收起侧边栏" }));
    const rail = screen.getByRole("navigation", { name: "系统管理" });
    expect(within(rail).queryByRole("button", { name: "系统设置" })).toBeNull();
    expect(within(rail).queryByRole("button", { name: "系统更新" })).toBeNull();
    await user.click(within(rail).getByRole("button", { name: "用户" }));
    expect(await screen.findByRole("heading", { name: "用户" })).toBeVisible();

    const sidebar = screen.getByRole("complementary");
    await user.click(within(sidebar).getByRole("button", { name: "外观与语言" }));
    const dialog = await screen.findByRole("dialog", { name: "外观与语言" });
    const admin = within(dialog).getByRole("group", { name: "系统管理" });
    const workspace = within(dialog).getByRole("group", { name: "工作区" });
    await user.click(within(admin).getByRole("radio", { name: "完全隐藏" }));
    expect(within(workspace).getByRole("radio", { name: "仅显示图标" })).toBeChecked();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(sidebar).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "展开侧边栏" }));
    expect(screen.getByRole("searchbox", { name: "搜索用户或团队" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "收起侧边栏" }));
    expect(screen.queryByRole("complementary")).toBeNull();
  });

  it.each(["operator", "auditor"] as const)("hides updates from %s even on a direct link", async (role) => {
    const load = vi.spyOn(api.admin, "updates");
    await openAdmin(role, session.user, undefined, "/admin/updates");
    await waitFor(() => expect(window.location.pathname).toBe("/admin"));
    expect(screen.queryByText("系统更新")).not.toBeInTheDocument();
    expect(load).not.toHaveBeenCalled();
  });

  it("checks master and confirms the exact commit and daily schedule separately", async () => {
    const latest = "b".repeat(40);
    const sha256 = "c".repeat(64);
    vi.spyOn(api.admin, "updates").mockResolvedValue({
      currentVersion: "1.0.0", online: true, queued: false,
      state: {
        phase: "available", channel: "master", current: "a".repeat(40), latest, latestVersion: "1.0.0", automatic: false,
        source: "github", release: { publishedAt: 1797650000, size: 1572864, sha256, notes: "更新了提醒功能" },
        checkedAt: 1797650000, history: [],
      },
    });
    const submit = vi.spyOn(api.admin, "submitUpdate").mockResolvedValue(undefined);
    const user = await openAdmin("root", session.user, undefined, "/admin/updates");
    await user.click(await screen.findByRole("button", { name: "检查更新" }));
    expect(submit).toHaveBeenCalledWith({ action: "check", channel: "master" });
    expect(screen.getAllByText("v1.0.0")).toHaveLength(2);
    expect(screen.getByText(latest.slice(0, 10))).toBeInTheDocument();
    expect(screen.getByText("更新了提醒功能")).toBeVisible();
    expect(screen.getByText(/1\.50 MB/)).toBeVisible();
    expect(screen.getByRole("link", { name: "GitHub Releases" })).toHaveAttribute(
      "href", "https://github.com/sharkyzh/NextTodo/releases/tag/v1.0.0",
    );
    await user.click(screen.getByRole("button", { name: "立即升级" }));
    const dialog = screen.getByRole("alertdialog");
    expect(dialog).toHaveAccessibleName("确认升级？");
    expect(dialog).toHaveTextContent("正式版");
    expect(dialog).toHaveTextContent("v1.0.0");
    expect(dialog).toHaveTextContent("更新了提醒功能");
    expect(dialog).toHaveAccessibleDescription(/重启服务.*暂停写入.*升级失败.*回滚.*备份时点/s);
    expect(dialog).not.toHaveTextContent(/SHA256|master/);
    expect(dialog).not.toHaveTextContent(latest.slice(0, 10));
    expect(dialog).not.toHaveTextContent(sha256);
    expect(submit).toHaveBeenCalledTimes(1);
    await user.click(within(dialog).getByRole("button", { name: "立即升级" }));
    expect(submit).toHaveBeenLastCalledWith({ action: "install", channel: "master", commit: latest, sha256 });
    const toggle = screen.getByRole("switch", { name: "每天自动更新" });
    expect(toggle).not.toBeChecked();
    await user.click(toggle);
    expect(screen.getByRole("alertdialog")).toHaveTextContent("03:00");
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "确认" }));
    expect(submit).toHaveBeenLastCalledWith({ action: "enable", channel: "master" });
  });

  const updateState: NonNullable<AdminUpdatesStatus["state"]> = {
    phase: "downloading", channel: "master", current: "a".repeat(40), latest: "b".repeat(40),
    latestVersion: "1.1.0", automatic: false, source: "github", checkedAt: 1797650000, history: [],
    release: { publishedAt: 1797650000, size: 2097152, sha256: "c".repeat(64), notes: "" },
  };
  const updateStatus = { currentVersion: "1.0.0", online: true, queued: false };
  const progress = { downloadedBytes: 1048576, step: null, recovery: null, accessDenied: false };

  it("previews Beta release notes and restores focus on Escape without installing", async () => {
    const user = userEvent.setup();
    const notes = "## 重要变更\n\n- 请先备份\n\n## 新增功能\n\n- 支持**提醒**\n\n## 工程维护\n\n- 更新构建脚本\n";
    vi.spyOn(api.admin, "updates").mockResolvedValue({
      ...updateStatus,
      state: { ...updateState, phase: "available", channel: "Dev", latestVersion: "1.1.0-beta.2",
        release: { ...updateState.release!, notes } },
    });
    const submit = vi.spyOn(api.admin, "submitUpdate").mockResolvedValue(undefined);
    render(<AdminUpdates />);
    const install = await screen.findByRole("button", { name: "立即升级" });
    await user.click(install);
    const dialog = screen.getByRole("alertdialog");
    expect(dialog).toHaveTextContent("v1.0.0");
    expect(dialog).toHaveTextContent("v1.1.0-beta.2");
    expect(dialog).toHaveTextContent("Beta 版");
    expect(dialog).not.toHaveTextContent("Dev");
    expect(within(dialog).getByText("请先备份")).toBeVisible();
    expect(within(dialog).getByText("提醒").tagName).toBe("STRONG");
    const maintenance = within(dialog).getByText("更新构建脚本");
    expect(maintenance).not.toBeVisible();
    await user.click(within(dialog).getByText("工程维护"));
    expect(maintenance).toBeVisible();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(install).toHaveFocus());
    expect(submit).not.toHaveBeenCalled();
  });

  it("allows cancellation when the release has no notes", async () => {
    const user = userEvent.setup();
    vi.spyOn(api.admin, "updates").mockResolvedValue({
      ...updateStatus, state: { ...updateState, phase: "available" },
    });
    const submit = vi.spyOn(api.admin, "submitUpdate").mockResolvedValue(undefined);
    render(<AdminUpdates />);
    await user.click(await screen.findByRole("button", { name: "立即升级" }));
    const dialog = screen.getByRole("alertdialog");
    expect(dialog).toHaveTextContent("本版本暂无可展示的更新内容。");
    expect(within(dialog).getByRole("button", { name: "立即升级" })).toBeEnabled();
    await user.click(within(dialog).getByRole("button", { name: "取消" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(submit).not.toHaveBeenCalled();
  });

  it("requires fresh confirmation when polling replaces the package for the same version", async () => {
    vi.useFakeTimers();
    try {
      const state = { ...updateState, phase: "available" as const };
      const read = vi.spyOn(api.admin, "updates").mockResolvedValue({ ...updateStatus, state });
      const submit = vi.spyOn(api.admin, "submitUpdate").mockResolvedValue(undefined);
      render(<AdminUpdates />);
      await act(() => vi.advanceTimersByTimeAsync(0));
      fireEvent.click(screen.getByRole("button", { name: "立即升级" }));
      expect(screen.getByRole("alertdialog")).toBeVisible();
      const sha256 = "d".repeat(64);
      read.mockResolvedValue({
        ...updateStatus, state: { ...state, release: { ...state.release!, sha256, notes: "重新打包" } },
      });
      await act(() => vi.advanceTimersByTimeAsync(15000));
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
      expect(submit).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "立即升级" }));
      const dialog = screen.getByRole("alertdialog");
      expect(dialog).toHaveTextContent("重新打包");
      fireEvent.click(within(dialog).getByRole("button", { name: "立即升级" }));
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(submit).toHaveBeenCalledWith({ action: "install", channel: "master", commit: state.latest, sha256 });
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows the GitHub quota and unlocks checks at the reset time without polling GitHub", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-12-31T15:59:58Z"));
      const retryAt = Date.now() / 1000 + 3;
      const submit = vi.spyOn(api.admin, "submitUpdate").mockResolvedValue(undefined);
      vi.spyOn(api.admin, "updates").mockResolvedValue({
        ...updateStatus,
        state: { ...updateState, phase: "checkFailed", history: [
          { result: "checkFailed", channel: "master", at: retryAt - 3, automatic: false, commit: null,
            version: null, checkError: { code: "rateLimit", limit: 60, retryAt } },
        ] },
      });
      render(<AdminUpdates />);
      await act(() => vi.advanceTimersByTimeAsync(0));
      const status = screen.getByRole("status", { name: "系统更新" });
      expect(status).toHaveTextContent("60/60 次");
      expect(status).toHaveTextContent(new Date(retryAt * 1000).toLocaleString("zh-CN"));
      const check = screen.getByRole("button", { name: /检查更新/ });
      const channel = screen.getByRole("combobox", { name: "更新通道" });
      expect(check).toBeDisabled();
      expect(channel).toBeDisabled();
      expect(screen.getByRole("switch")).toBeEnabled();
      await act(() => vi.advanceTimersByTimeAsync(2000));
      expect(check).toHaveTextContent("0:01");
      await act(() => vi.advanceTimersByTimeAsync(1000));
      expect(check).toBeEnabled();
      expect(channel).toBeEnabled();
      expect(status).toHaveTextContent("可以重新检查更新");
      expect(submit).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps old check failures readable and displays the specific reason for a denied request", async () => {
    const entry = { result: "checkFailed" as const, automatic: false, commit: null, version: null, channel: null };
    vi.spyOn(api.admin, "updates").mockResolvedValue({
      ...updateStatus,
      state: { ...updateState, phase: "checkFailed", history: [
        { ...entry, at: 1797650000, checkError: { code: "forbidden", limit: null, retryAt: null } },
        { ...entry, at: 1797640000 },
      ] },
    });
    render(<AdminUpdates />);
    await waitFor(() => expect(screen.getByRole("status", { name: "系统更新" })).toHaveTextContent("拒绝了请求（403）"));
    expect(screen.getByRole("button", { name: "检查更新" })).toBeEnabled();
    expect(screen.getByText(/worker.log/)).not.toBeVisible();
    expect(screen.getAllByText(/拒绝了请求/)).toHaveLength(2);
  });

  it("shows the latest failure and lets admins inspect older update results independently", async () => {
    const user = userEvent.setup();
    const entry = { automatic: false, channel: null, commit: "1234567890abcdef", version: "1.1.0" };
    vi.spyOn(api.admin, "updates").mockResolvedValue({
      ...updateStatus,
      state: { ...updateState, phase: "idle", history: [
        { ...entry, at: 1797650000, result: "deployFailed" },
        { ...entry, at: 1797640000, result: "success", automatic: true },
        { ...entry, at: 1797630000, result: "notForward", version: null, commit: null },
      ] },
    });
    render(<AdminUpdates />);
    const latest = await screen.findByText("部署失败");
    const failure = screen.getByText(/核实服务和回滚状态/);
    const skipped = screen.getByText(/目标版本较旧/);
    expect(failure).toBeVisible();
    expect(skipped).not.toBeVisible();
    expect(screen.getByText("升级成功")).toBeVisible();
    expect(screen.getByText("自动")).toBeVisible();
    expect(screen.getByText("版本未知")).toBeVisible();
    await user.click(screen.getByText("已跳过"));
    expect(skipped).toBeVisible();
    await user.click(latest);
    expect(failure).not.toBeVisible();
    expect(skipped).toBeVisible();
  });

  it("retains byte progress while reconnecting and reports service access and recovery separately", async () => {
    vi.useFakeTimers();
    try {
      vi.spyOn(api.admin, "updates")
        .mockResolvedValueOnce({ ...updateStatus, state: { ...updateState, progress } })
        .mockRejectedValueOnce(new Error("offline"))
        .mockResolvedValue({ ...updateStatus, state: { ...updateState, phase: "deployFailed",
          progress: { ...progress, step: "stopping", accessDenied: true, recovery: "restored" } } });
      render(<AdminUpdates />);
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(screen.getByRole("progressbar", { name: "下载" })).toHaveAttribute("aria-valuenow", "50");
      expect(screen.getByText(/1.00 \/ 2.00 MB/)).toHaveTextContent("50%");
      expect(screen.getByRole("button", { name: "检查更新" })).toBeDisabled();
      await act(() => vi.advanceTimersByTimeAsync(1000));
      expect(screen.getByText(/正在自动重连/)).toBeVisible();
      expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "50");
      await act(() => vi.advanceTimersByTimeAsync(3000));
      expect(screen.getByText(/无法停止 NextTodo.Api/)).toBeVisible();
      expect(screen.getByRole("progressbar", { name: "停服" })).toBeVisible();
      expect(screen.getByText(/访问被拒绝/)).toBeVisible();
      expect(screen.getByText(/已恢复升级前的状态/)).toBeVisible();
      expect(screen.getByRole("button", { name: "重新升级" })).toBeEnabled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not offer an immediate retry after recovery fails", async () => {
    vi.spyOn(api.admin, "updates").mockResolvedValue({
      ...updateStatus,
      state: { ...updateState, phase: "deployFailed", progress: { ...progress, step: "health", recovery: "failed" } },
    });
    render(<AdminUpdates />);
    expect(await screen.findByText(/未通过健康检查/)).toBeVisible();
    expect(screen.getByText(/恢复失败/)).toBeVisible();
    expect(screen.queryByRole("button", { name: /立即升级|重新升级/ })).not.toBeInTheDocument();
  });

  it("uses stages without inventing percentages for an older worker and reloads only for a live success", async () => {
    vi.useFakeTimers();
    try {
      const success = { ...updateStatus, state: { ...updateState, current: updateState.latest, phase: "success" as const } };
      vi.spyOn(api.admin, "updates").mockResolvedValueOnce({ ...updateStatus, state: updateState }).mockResolvedValue(success);
      const view = render(<AdminUpdates />);
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(screen.getByRole("progressbar")).not.toHaveAttribute("aria-valuenow");
      expect(screen.getByText("第 2 / 4 步")).toBeVisible();
      await act(() => vi.advanceTimersByTimeAsync(1500));
      expect(screen.getByText(/即将重新加载页面/)).toBeVisible();
      expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
      view.unmount();
      render(<AdminUpdates />);
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(screen.queryByText(/即将重新加载页面/)).not.toBeInTheDocument();
      expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
      expect(screen.getByText("升级成功")).toBeVisible();
    } finally {
      vi.useRealTimers();
    }
  });

  it("paginates and filters update history, links versions and commits, and renders Markdown release notes", async () => {
    const user = userEvent.setup();
    const notes = [
      "**Full Changelog**: https://github.com/sharkyzh/NextTodo/commits/v0.0.1-beta.11",
      "",
      "- Added pagination",
      "- [Unsafe](javascript:alert(1))",
    ].join("\n");
    const history: NonNullable<AdminUpdatesStatus["state"]>["history"] = [
      { at: 1797650700, commit: "1111111111111111111111111111111111111111", version: "0.0.1-beta.11", channel: "Dev", result: "success", automatic: false },
      { at: 1797650600, commit: "2222222222222222222222222222222222222222", version: "0.0.1-beta.10", channel: "Dev", result: "success", automatic: false },
      { at: 1797650500, commit: "3333333333333333333333333333333333333333", version: "0.0.1-beta.9", channel: "Dev", result: "deployFailed", automatic: false },
      { at: 1797650400, commit: "4444444444444444444444444444444444444444", version: "0.0.1-beta.8", channel: "Dev", result: "success", automatic: true },
      { at: 1797650300, commit: "5555555555555555555555555555555555555555", version: "0.0.1-beta.7", channel: "Dev", result: "success", automatic: false },
      { at: 1797650200, commit: "6666666666666666666666666666666666666666", version: "0.0.1-beta.6", channel: "Dev", result: "downloadFailed", automatic: false },
      { at: 1797650100, commit: "7777777777777777777777777777777777777777", version: "0.0.1-beta.5", channel: "Dev", result: "success", automatic: false },
    ];
    vi.spyOn(api.admin, "updates").mockResolvedValue({
      currentVersion: "0.0.1-beta.11",
      online: true,
      queued: false,
      state: {
        ...updateState,
        phase: "current",
        channel: "Dev",
        current: "1111111111111111111111111111111111111111",
        latest: "1111111111111111111111111111111111111111",
        latestVersion: "0.0.1-beta.11",
        release: { ...updateState.release!, notes },
        history,
      },
    });
    render(<AdminUpdates />);

    // Markdown release notes: bold, auto-linked https URL, unsafe protocol stripped
    const changelogHeading = await screen.findByText("Full Changelog");
    expect(changelogHeading.tagName).toBe("STRONG");
    const changelogLink = screen.getByRole("link", {
      name: "https://github.com/sharkyzh/NextTodo/commits/v0.0.1-beta.11",
    });
    expect(changelogLink).toHaveAttribute(
      "href",
      "https://github.com/sharkyzh/NextTodo/commits/v0.0.1-beta.11",
    );
    expect(changelogLink).toHaveAttribute("target", "_blank");
    expect(screen.queryByRole("link", { name: "Unsafe" })).not.toBeInTheDocument();
    expect(screen.getByText("Unsafe")).toBeVisible();

    // Daily automatic update card uses flex-row layout
    const autoSwitch = screen.getByRole("switch", { name: "每天自动更新" });
    expect(autoSwitch.closest('[data-slot="card"]')).toHaveClass("flex", "flex-row");

    // Page 1 shows first 5 records and GitHub links for versions & commits
    expect(screen.getByText("共 7 条记录")).toBeVisible();
    expect(screen.getByText("第 1 / 2 页")).toBeVisible();
    expect(screen.getByRole("link", { name: "v0.0.1-beta.11" })).toHaveAttribute(
      "href",
      "https://github.com/sharkyzh/NextTodo/releases/tag/v0.0.1-beta.11",
    );
    expect(screen.getByRole("link", { name: "3333333333" })).toHaveAttribute(
      "href",
      "https://github.com/sharkyzh/NextTodo/commit/3333333333333333333333333333333333333333",
    );
    expect(screen.queryByRole("link", { name: "v0.0.1-beta.6" })).not.toBeInTheDocument();

    // Page 2 shows remaining 2 records and does not auto-expand non-latest failure
    await user.click(screen.getByRole("button", { name: "下一页" }));
    expect(screen.getByText("第 2 / 2 页")).toBeVisible();
    expect(screen.getByRole("link", { name: "v0.0.1-beta.6" })).toBeVisible();
    expect(screen.getByRole("link", { name: "v0.0.1-beta.5" })).toBeVisible();
    expect(screen.getByText(/发布包下载失败/)).not.toBeVisible();
    expect(screen.queryByRole("link", { name: "v0.0.1-beta.11" })).not.toBeInTheDocument();

    // Clicking the version link inside a failed row does not toggle its details
    const failedVersionLink = screen.getByRole("link", { name: "v0.0.1-beta.6" });
    failedVersionLink.addEventListener("click", (e) => e.preventDefault());
    await user.click(failedVersionLink);
    expect(screen.getByText(/发布包下载失败/)).not.toBeVisible();

    // Filtering to issues resets to page 1 and shows only the 2 non-success records
    await user.click(screen.getByRole("button", { name: "仅异常 (2)" }));
    expect(screen.getByText("匹配 2 条，共 7 条")).toBeVisible();
    expect(screen.getByRole("link", { name: "v0.0.1-beta.9" })).toBeVisible();
    expect(screen.getByRole("link", { name: "v0.0.1-beta.6" })).toBeVisible();
    expect(screen.queryByRole("link", { name: "v0.0.1-beta.11" })).not.toBeInTheDocument();

    // Switching back to all restores page 1
    await user.click(screen.getByRole("button", { name: "全部 (7)" }));
    expect(screen.getByText("第 1 / 2 页")).toBeVisible();
    expect(screen.getByRole("link", { name: "v0.0.1-beta.11" })).toBeVisible();
  });

  it("confirms the impact on daily upgrades before switching from stable to Beta", async () => {
    const state = {
      phase: "current" as const, current: "a".repeat(40), latest: "a".repeat(40), latestVersion: "1.0.0",
      source: "github", release: { publishedAt: 1797650000, size: 1572864, sha256: "d".repeat(64), notes: "" },
      automatic: true, checkedAt: 1797650000, history: [],
    };
    const read = vi.spyOn(api.admin, "updates").mockResolvedValue({
      currentVersion: "1.0.0", online: true, queued: false, state: { ...state, channel: "master" },
    });
    const submit = vi.spyOn(api.admin, "submitUpdate").mockResolvedValue(undefined);
    const user = await openAdmin("root", session.user, undefined, "/admin/updates");
    const channel = await screen.findByRole("combobox", { name: "更新通道" });
    expect(channel).toHaveTextContent("正式版 (master)");
    await user.click(channel);
    await user.click(await screen.findByRole("option", { name: "Beta 版 (Dev)" }));
    const dialog = screen.getByRole("alertdialog");
    expect(dialog).toHaveTextContent("03:00");
    expect(dialog).toHaveTextContent("Beta 版 (Dev)");
    expect(submit).not.toHaveBeenCalled();
    read.mockResolvedValue({
      currentVersion: "1.0.0", online: true, queued: false,
      state: { ...state, phase: "available", channel: "Dev", latestVersion: "1.0.0-beta.2" },
    });
    await user.click(within(dialog).getByRole("button", { name: "确认" }));
    expect(submit).toHaveBeenCalledWith({ action: "channel", channel: "Dev" });
    await waitFor(() => expect(channel).toHaveTextContent("Beta 版 (Dev)"));
    expect(screen.getByText("v1.0.0-beta.2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "立即升级" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "检查更新" }));
    expect(submit).toHaveBeenLastCalledWith({ action: "check", channel: "Dev" });
  });

  it("keeps pending registrations signed out and displays the review notice", async () => {
    vi.spyOn(api.auth, "me").mockRejectedValue(new Error("signed out"));
    vi.spyOn(api.auth, "config").mockResolvedValue({
      registrationMode: "open",
      reviewRequired: true,
    });
    const register = vi.spyOn(api.auth, "register").mockResolvedValue({ pending: true });
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "注册账号" }));
    await user.type(screen.getByLabelText("显示名称"), "Lin");
    await user.type(screen.getByLabelText("用户名"), "lin");
    await user.type(screen.getByLabelText("邮箱"), "lin@example.com");
    await user.type(screen.getByLabelText("密码"), "test-only");
    await user.type(screen.getByLabelText("申请理由（选填）"), "Team");
    await user.click(screen.getByRole("button", { name: "提交注册申请" }));
    expect(register).toHaveBeenCalledWith(expect.objectContaining({ reason: "Team" }));
    expect(await screen.findByText(/申请已提交/)).toBeVisible();
    expect(screen.getByRole("button", { name: "登录" })).toBeVisible();
  });

  it("prevents ordinary users with zero quota from creating a team or querying the admin endpoint on any /admin path", async () => {
    window.history.replaceState(null, "", "/admin/users?id=member");
    vi.spyOn(api.auth, "me").mockResolvedValue({ ...session, adminRole: "none" });
    const load = vi.spyOn(api.admin, "load");
    render(<App />);
    await screen.findByText(/已达到创建上限/);
    expect(screen.getByRole("button", { name: /创建/ })).toBeDisabled();
    expect(screen.getByRole("textbox")).toBeEnabled();
    expect(screen.queryByRole("link", { name: "系统管理" })).toBeNull();
    expect(load).not.toHaveBeenCalled();
  });

  it("uses personal appearance preferences without loading workspace data or changing site settings", async () => {
    const tasks = vi.spyOn(api.tasks, "list");
    const notifications = vi.spyOn(api.notifications, "list");
    const update = vi.spyOn(api.auth, "updatePreferences").mockResolvedValue({
      ...session.user,
      themeMode: "dark",
      themePalette: "cloud",
      liquidGlassEnabled: true,
    });
    const user = await openAdmin("auditor", {
      ...session.user,
      themeMode: "dark",
      themePalette: "rose",
      liquidGlassEnabled: true,
    });
    expect(document.documentElement).toHaveClass("dark");
    expect(document.documentElement).toHaveAttribute("data-theme-palette", "rose");
    expect(document.documentElement).toHaveAttribute("data-liquid-glass");
    await user.click(screen.getByRole("button", { name: "外观与语言" }));
    await user.click(screen.getByRole("radio", { name: "云蓝" }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update.mock.calls[0][0]).toEqual({ themePalette: "cloud" });
    expect(document.documentElement).toHaveAttribute("data-theme-palette", "cloud");
    expect(document.documentElement).toHaveAttribute("data-liquid-glass");
    expect(api.admin.save).not.toHaveBeenCalled();
    expect(tasks).not.toHaveBeenCalled();
    expect(notifications).not.toHaveBeenCalled();
  });

  it("navigates from the mobile drawer, preserves filters after viewing details and supports sidebar search", async () => {
    const user = await openAdmin();
    const openMenu = screen.getByRole("button", { name: "打开导航栏" });
    await user.click(openMenu);
    const drawer = within(await screen.findByRole("dialog", { name: "系统管理" }));
    await user.click(drawer.getByRole("button", { name: "用户" }));
    await waitFor(() => expect(openMenu).toHaveFocus());
    expect(window.location.pathname).toBe("/admin/users");
    const search = screen.getByRole("searchbox", { name: "搜索名称或邮箱" });
    await user.type(search, "chen");
    const identity = screen.getByRole("button", { name: /Chen chen@example.com/ });
    await user.click(identity);
    expect(window.location.search).toBe("?id=member");
    const details = within(await screen.findByRole("dialog", { name: "Chen" }));
    expect(details.getByRole("heading", { name: "Chen" })).toHaveFocus();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(identity).toHaveFocus());
    expect(window.location.search).toBe("");
    expect(search).toHaveValue("chen");
    await user.type(screen.getByRole("searchbox", { name: "搜索用户或团队" }), "Engin");
    await user.click(screen.getByRole("button", { name: "Engineering" }));
    expect(await screen.findByRole("dialog", { name: "Engineering" })).toBeVisible();
    expect(window.location.pathname).toBe("/admin/teams");
    expect(window.location.search).toBe("?id=team");
    expect(api.admin.save).not.toHaveBeenCalled();
  });

  it("restores focus to the current mobile menu when switching between overview and settings", async () => {
    const user = await openAdmin();
    for (const section of ["系统设置", "概览"]) {
      await user.click(screen.getByRole("button", { name: "打开导航栏" }));
      const drawer = within(await screen.findByRole("dialog", { name: "系统管理" }));
      await user.click(drawer.getByRole("button", { name: section }));
      expect(await screen.findByRole("heading", { name: section, level: 1 })).toBeVisible();
      await waitFor(() => expect(screen.getByRole("button", { name: "打开导航栏" })).toHaveFocus());
    }
  });

  it("opens user details from the users list identity row without a redundant view action column", async () => {
    const user = await openAdmin("root", session.user, snapshot("root"), "/admin/users");
    const identityButton = await screen.findByRole("button", { name: /Chen chen@example.com/ });
    expect(screen.queryByRole("button", { name: "查看" })).toBeNull();
    await user.click(identityButton);
    const details = within(await screen.findByRole("dialog", { name: "Chen" }));
    expect(details.getAllByText("chen@example.com").length).toBeGreaterThanOrEqual(1);
  });

  it.each([
    { path: "/admin/users", name: "Chen", id: "member" },
    { path: "/admin/teams", name: "Engineering", id: "team" },
  ])("opens details from the status badge and row padding on $path", async ({ path, name, id }) => {
    const user = await openAdmin("root", session.user, undefined, path);
    const row = await screen.findByRole("row", { name: new RegExp(name) });
    const trigger = within(row).getByRole("button");
    for (const target of [within(row).getByText("正常"), row]) {
      await user.click(target);
      expect(window.location.search).toBe(`?id=${id}`);
      expect(await screen.findByRole("dialog", { name })).toBeVisible();
      await user.keyboard("{Escape}");
      await waitFor(() => expect(trigger).toHaveFocus());
    }
  });

  it("uses styled AlertDialog instead of window.confirm on unsaved navigation and saves full settings", async () => {
    const user = await openAdmin();
    const confirmSpy = vi.spyOn(window, "confirm");
    await user.click(screen.getByRole("button", { name: "系统设置" }));
    const review = screen.getByRole("switch", { name: "审核新用户注册" });
    await user.click(review);
    await user.click(screen.getByRole("radio", { name: "仅限邀请" }));
    await user.click(screen.getByRole("button", { name: "概览" }));

    expect(confirmSpy).not.toHaveBeenCalled();
    const alert = within(await screen.findByRole("alertdialog"));
    expect(alert.getByText("放弃未保存的更改？")).toBeVisible();
    await user.click(alert.getByRole("button", { name: "取消" }));

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(review).not.toBeChecked();
    await user.click(screen.getByRole("button", { name: "保存" }));
    expect(api.admin.save).toHaveBeenCalledWith("settings", {
      ...snapshot("root").settings,
      registrationMode: "invite_only",
      reviewRequired: false,
    });
  });

  it("hides the review banner until a refresh finds pending applications", async () => {
    const data = snapshot("root");
    const user = await openAdmin("root", session.user, {
      ...data,
      users: data.users.filter((item) => item.status !== "pending"),
    });
    expect(screen.queryByText(/等待审核|已处理全部申请/)).not.toBeInTheDocument();

    vi.mocked(api.admin.load).mockResolvedValueOnce(data);
    await user.click(screen.getByRole("button", { name: "刷新" }));
    expect(await screen.findByRole("button", { name: /1 份申请等待审核/ })).toBeVisible();
  });

  it("reviews selected applications only after confirmation and supports quick reject chips", async () => {
    const user = await openAdmin("operator");
    await user.click(screen.getByText("1 份申请等待审核"));
    expect(screen.getByText("Test request")).toBeVisible();
    await user.click(screen.getByLabelText("全选"));
    await user.click(screen.getAllByRole("button", { name: "拒绝" })[0]);
    const dialog = within(screen.getByRole("dialog"));
    await user.click(dialog.getByRole("button", { name: "当前暂不对外开放注册。" }));
    const reasonBox = dialog.getByLabelText("拒绝原因");
    expect(reasonBox).toHaveValue("当前暂不对外开放注册。");
    await user.clear(reasonBox);
    await user.type(reasonBox, "Invalid");
    expect(api.admin.save).not.toHaveBeenCalled();
    const data = snapshot("operator");
    vi.mocked(api.admin.load).mockResolvedValueOnce({
      ...data,
      users: data.users.map((item) =>
        item.status === "pending" ? { ...item, status: "rejected" } : item,
      ),
    });
    await user.click(dialog.getByRole("button", { name: "确认" }));
    expect(api.admin.save).toHaveBeenCalledWith("review", {
      ids: ["pending"],
      approve: false,
      reason: "Invalid",
    });
    expect(await screen.findByText("已处理全部申请")).toBeVisible();
  });

  it("does not announce completion if another application arrives during review", async () => {
    const user = await openAdmin("operator");
    await user.click(screen.getByText("1 份申请等待审核"));
    await user.click(screen.getByLabelText("全选"));
    await user.click(screen.getAllByRole("button", { name: "通过" })[0]);
    const data = snapshot("operator");
    vi.mocked(api.admin.load).mockResolvedValueOnce({
      ...data,
      users: data.users.map((item) =>
        item.id === "member" ? { ...item, status: "pending" } : { ...item, status: "active" },
      ),
    });
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "确认" }));
    expect(await screen.findByText("已保存")).toBeVisible();
    expect(screen.queryByText("已处理全部申请")).not.toBeInTheDocument();
  });

  it("redirects operators away from settings and hides the entry in both menus", async () => {
    const user = await openAdmin("operator", session.user, undefined, "/admin/settings");
    expect(await screen.findByText("1 份申请等待审核")).toBeVisible();
    expect(window.location.pathname).toBe("/admin");
    expect(screen.queryByRole("button", { name: "系统设置" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "打开导航栏" }));
    const drawer = within(await screen.findByRole("dialog", { name: "系统管理" }));
    expect(drawer.queryByRole("button", { name: "系统设置" })).toBeNull();
    await user.click(drawer.getByRole("button", { name: "用户" }));
    await user.click(await screen.findByRole("button", { name: /Chen chen@example.com/ }));
    const dialog = within(await screen.findByRole("dialog", { name: "Chen" }));
    expect(dialog.getByLabelText("可创建团队数")).toBeEnabled();
    expect(dialog.queryByRole("combobox", { name: "系统角色" })).toBeNull();
  });

  it("removes the settings page when a refresh changes the current role to operator", async () => {
    const user = await openAdmin("root", session.user, undefined, "/admin/settings");
    expect(await screen.findByRole("switch", { name: "审核新用户注册" })).toBeEnabled();
    vi.mocked(api.admin.load).mockResolvedValueOnce(snapshot("operator"));
    await user.click(screen.getByRole("button", { name: "刷新" }));
    await waitFor(() => expect(window.location.pathname).toBe("/admin"));
    expect(screen.queryByRole("button", { name: "系统设置" })).toBeNull();
    expect(screen.queryByRole("switch", { name: "审核新用户注册" })).toBeNull();
  });

  it("shows auditors the configured settings as text without editing controls", async () => {
    const base = snapshot("auditor");
    const user = await openAdmin("auditor", session.user, {
      ...base,
      settings: { ...base.settings, banner: "维护公告", createLimit: 0 },
    });
    await user.click(screen.getByRole("button", { name: "系统设置" }));
    expect(screen.getByText("开放注册")).toBeVisible();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.queryByRole("button", { name: "邮件服务" })).toBeNull();
    await user.click(await screen.findByRole("button", { name: "系统公告" }));
    expect(screen.getByText("维护公告")).toBeVisible();
    expect(screen.queryByRole("textbox")).toBeNull();
    await user.click(await screen.findByRole("button", { name: "团队配额" }));
    expect(screen.getByText("0")).toBeVisible();
    expect(screen.getAllByText("不限").length).toBeGreaterThan(0);
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.queryByRole("spinbutton")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "保存" })).toBeNull();
    expect(api.admin.save).not.toHaveBeenCalled();
  });

  it("shows auditors user quotas without offering changes", async () => {
    const base = snapshot("auditor");
    base.users[2].userMb = 25;
    await openAdmin("auditor", session.user, base, "/admin/users?id=member");
    const dialog = within(await screen.findByRole("dialog", { name: "Chen" }));
    expect(dialog.getByText("继承全局 (3)")).toBeVisible();
    expect(dialog.getByText("25")).toBeVisible();
    expect(dialog.queryByRole("spinbutton")).toBeNull();
    expect(dialog.queryByRole("button", { name: "保存" })).toBeNull();
    expect(dialog.queryByRole("button", { name: "禁用" })).toBeNull();
  });

  it("shows auditors team quotas and registration status without mutation controls", async () => {
    const user = await openAdmin("auditor");
    await user.click(screen.getByRole("button", { name: "团队" }));
    await user.click(screen.getByRole("button", { name: "Engineering" }));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText("允许此团队邀请新用户注册")).toBeVisible();
    expect(dialog.getByText("已开启")).toBeVisible();
    expect(dialog.queryByRole("switch")).toBeNull();
    expect(dialog.queryByRole("spinbutton")).toBeNull();
    expect(dialog.queryByRole("button", { name: "保存" })).toBeNull();
    expect(dialog.queryByRole("button", { name: "撤销邀请码" })).toBeNull();
    expect(api.admin.save).not.toHaveBeenCalled();
  });

  it("validates invite limits and preserves the rest of the settings when saving a zero team quota", async () => {
    const user = await openAdmin();
    expect(screen.getByText("附件用量达到预警阈值。")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "系统设置" }));
    await user.click(await screen.findByRole("button", { name: "邀请策略" }));
    const days = screen.getByLabelText("有效天数");
    await user.clear(days);
    await user.type(days, "0");
    await user.click(screen.getByRole("button", { name: "保存" }));
    expect(api.admin.save).not.toHaveBeenCalled();
    await user.clear(days);
    await user.type(days, "7");
    await user.click(await screen.findByRole("button", { name: "团队配额" }));
    const limit = screen.getByLabelText("可创建团队数");
    await user.clear(limit);
    await user.type(limit, "0");
    await user.click(screen.getByRole("button", { name: "保存" }));
    expect(api.admin.save).toHaveBeenCalledWith("settings", {
      ...snapshot("root").settings,
      createLimit: 0,
    });
    await user.click(await screen.findByRole("button", { name: "邀请策略" }));
    expect(screen.getByLabelText("有效天数")).toHaveValue(7);
    await user.click(screen.getByRole("button", { name: "取消" }));
    expect(screen.getByLabelText("有效天数")).toHaveValue(-1);
    expect(screen.queryByRole("button", { name: "保存" })).toBeNull();
  });

  it("syncs section/id URLs, normalizes unknown /admin subpaths, and responds to popstate", async () => {
    await openAdmin("root", session.user, undefined, "/admin/unknown/path");
    await screen.findByText("1 份申请等待审核");
    await waitFor(() => expect(window.location.pathname).toBe("/admin"));

    act(() => {
      window.history.pushState(null, "", "/admin/users?id=member");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(await screen.findByRole("dialog", { name: "Chen" })).toBeVisible();

    act(() => {
      window.history.pushState(null, "", "/admin/teams?id=team");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(await screen.findByRole("dialog", { name: "Engineering" })).toBeVisible();
  });

  it("navigates SPA between starter workspace and /admin and silently refreshes /api/auth/me on exit", async () => {
    const meSpy = vi
      .spyOn(api.auth, "me")
      .mockResolvedValueOnce({ ...session, adminRole: "root" })
      .mockResolvedValueOnce({
        ...session,
        adminRole: "root",
        announcement: "已更新全站公告",
      });
    vi.spyOn(api.admin, "load").mockResolvedValue(snapshot("root"));
    const user = userEvent.setup();

    window.history.replaceState(null, "", "/");
    render(<App />);
    const adminLink = await screen.findByRole("link", { name: "系统管理" });
    await user.click(adminLink);

    expect(await screen.findByText("1 份申请等待审核")).toBeVisible();
    expect(window.location.pathname).toBe("/admin");

    const backLink = screen.getByRole("link", { name: "返回工作区" });
    await user.click(backLink);

    expect(window.location.pathname).toBe("/");
    await waitFor(() => expect(meSpy).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("已更新全站公告")).toBeVisible();
  });

  it("explains short passwords and allows direct password changes without SMTP", async () => {
    const user = await openAdmin("root", session.user, snapshot("root"), "/admin/users?id=member");
    const dialog = within(await screen.findByRole("dialog", { name: "Chen" }));
    const input = dialog.getByLabelText("新密码");
    const submit = dialog.getByRole("button", { name: "设置新密码" });
    expect(input).toHaveAttribute("placeholder", "请输入 8～128 个字符");
    expect(submit).toBeDisabled();
    expect(dialog.getByRole("button", { name: "邮件发送重置码" })).toBeDisabled();
    expect(dialog.getByText(/SMTP/)).toHaveTextContent("仍可直接设置新密码");

    await user.type(input, " " + "a".repeat(7));
    expect(input).toBeInvalid();
    expect(input).toHaveAccessibleDescription("密码至少需要 8 个字符，首尾空格不计入长度。");
    expect(submit).toBeDisabled();
    await user.keyboard("{Enter}");
    expect(api.admin.save).not.toHaveBeenCalled();

    await user.type(input, "a");
    expect(input).toBeValid();
    expect(dialog.queryByText(/密码至少需要/)).toBeNull();
    expect(submit).toBeEnabled();
    await user.click(submit);
    expect(api.admin.save).toHaveBeenCalledWith("user", {
      id: "member",
      action: "password",
      password: "a".repeat(8),
    });
    await waitFor(() => expect(input).toHaveValue(""));
  });

  it("resets UserDetails state when switching between users via key", async () => {
    const base = snapshot("root");
    const extraUser: AdminUser = {
      ...base.users[2],
      id: "auditor-user",
      displayName: "Zhou",
      email: "zhou@example.com",
      role: "auditor",
    };
    const user = await openAdmin(
      "root",
      session.user,
      { ...base, users: [...base.users, extraUser] },
      "/admin/users?id=member",
    );

    const chenDialog = within(await screen.findByRole("dialog", { name: "Chen" }));
    await user.click(chenDialog.getByRole("combobox", { name: "系统角色" }));
    await user.click(await screen.findByRole("option", { name: "运营管理员" }));
    expect(chenDialog.getByRole("combobox", { name: "系统角色" })).toHaveTextContent(
      "运营管理员",
    );

    act(() => {
      window.history.pushState(null, "", "/admin/users?id=auditor-user");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    const zhouDialog = within(await screen.findByRole("dialog", { name: "Zhou" }));
    expect(zhouDialog.getAllByRole("spinbutton")).toHaveLength(2);
    expect(zhouDialog.getByRole("combobox", { name: "系统角色" })).toHaveTextContent("审计员");
    expect(zhouDialog.getByRole("button", { name: "禁用" })).toBeEnabled();
  });

  it("handles totalMb = 0 storage warnings and jumps from top storage teams to team details", async () => {
    const base = snapshot("root");
    const zeroUsedSnap: AdminSnapshot = {
      ...base,
      settings: { ...base.settings, totalMb: 0 },
    };
    const user = await openAdmin("root", session.user, zeroUsedSnap);
    const bar = screen.getByRole("progressbar", { name: "附件存储" });
    expect(bar).toHaveAttribute("aria-valuemin", "0");
    expect(bar).toHaveAttribute("aria-valuemax", "100");
    expect(bar).toHaveAttribute("aria-valuenow", "100");
    expect(screen.getByText("100.0%")).toBeVisible();
    expect(screen.getByText("附件用量达到预警阈值。")).toBeVisible();

    await user.click(screen.getByRole("button", { name: /Engineering/ }));
    expect(await screen.findByRole("dialog", { name: "Engineering" })).toBeVisible();
    expect(window.location.pathname).toBe("/admin/teams");
    expect(window.location.search).toBe("?id=team");
  });

  it("shows zero-quota blocked note when totalMb = 0 and used = 0", async () => {
    const base = snapshot("root");
    const emptyZeroSnap: AdminSnapshot = {
      ...base,
      settings: { ...base.settings, totalMb: 0 },
      teams: [{ ...base.teams[0], bytes: 0 }],
    };
    await openAdmin("root", session.user, emptyZeroSnap);
    expect(screen.getByText("0 B / 0 MB")).toBeVisible();
    expect(screen.getByText("总配额为 0 MB，当前禁止上传新附件。")).toBeVisible();
    expect(screen.queryByRole("progressbar", { name: "附件存储" })).toBeNull();
  });

  it("displays persistent maintenance banner and confirms maintenance activation via AlertDialog", async () => {
    const base = snapshot("root");
    const user = await openAdmin("root", session.user, {
      ...base,
      settings: { ...base.settings, maintenance: true },
    });
    expect(screen.getByText("系统当前处于维护模式")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "前往关闭" }));
    expect(window.location.pathname).toBe("/admin/settings");
    expect(await screen.findByRole("switch", { name: "维护模式" })).toBeChecked();
  });

  it("keeps unsaved counts per settings section while navigating and reverting edits", async () => {
    const user = await openAdmin("root", session.user, undefined, "/admin/settings");
    const nav = within(await screen.findByRole("navigation", { name: "设置分类导航" }));
    const registration = nav.getByRole("button", { name: "注册策略" });
    const quotas = nav.getByRole("button", { name: "团队配额" });
    expect(registration).toHaveAttribute("aria-current", "location");
    const pane = within(screen.getByRole("region", { name: "注册策略" }));
    expect(pane.getByRole("heading", { name: "注册策略" })).toBeVisible();
    const header = screen.getByRole("heading", { level: 1, name: "系统设置" }).closest("header");
    expect(header).toContainElement(screen.getByText("配置注册规则、资源限额与系统公告。"));
    expect(header).toContainElement(screen.getByRole("button", { name: "外观与语言" }));
    const refresh = screen.getByRole("button", { name: "刷新" });
    expect(header).toContainElement(refresh);
    expect(refresh).toBeEnabled();
    expect(header).toContainElement(screen.getByRole("link", { name: "返回工作区" }));

    const review = pane.getByRole("switch", { name: "审核新用户注册" });
    await user.click(review);
    await user.click(quotas);
    expect(quotas).toHaveAttribute("aria-current", "location");
    expect(quotas).toHaveFocus();
    expect(screen.getByRole("region", { name: "团队配额" })).toBeVisible();
    expect(registration).not.toHaveAttribute("aria-current");
    expect(registration).toHaveAccessibleDescription("有 1 项未保存更改");
    expect(quotas).not.toHaveAccessibleDescription();
    expect(screen.queryByRole("switch", { name: "审核新用户注册" })).toBeNull();
    expect(screen.queryByRole("button", { name: "保存" })).toBeNull();
    const limit = screen.getByLabelText("可创建团队数");
    await user.clear(limit);
    expect(quotas).toHaveAccessibleDescription("有 1 项未保存更改");
    expect(screen.getByText("有 1 项未保存更改")).toBeVisible();
    await user.type(limit, "3");
    expect(quotas).not.toHaveAccessibleDescription();
    expect(registration).toHaveAccessibleDescription("有 1 项未保存更改");
    await user.click(registration);
    const restoredReview = screen.getByRole("switch", { name: "审核新用户注册" });
    expect(restoredReview).not.toBeChecked();
    await user.click(restoredReview);
    expect(registration).not.toHaveAccessibleDescription();
    expect(api.admin.save).not.toHaveBeenCalled();
  });

  it("checks invitation conflicts against saved policy and preserves hidden review choices across shortcuts", async () => {
    const base = snapshot("root");
    const user = await openAdmin("root", session.user, {
      ...base,
      settings: { ...base.settings, allowInvitedRegistration: false },
    }, "/admin/settings");
    await user.click(screen.getByRole("switch", { name: "受邀用户免审核" }));
    await user.click(screen.getByRole("radio", { name: "关闭注册" }));
    expect(screen.getByText("当前生效 · 开放注册")).toBeVisible();
    expect(screen.queryByRole("switch", { name: "审核新用户注册" })).toBeNull();
    await user.keyboard("{ArrowLeft}");
    expect(screen.getByRole("radio", { name: "仅限邀请" })).toBeChecked();
    expect(screen.getByRole("alert")).toHaveTextContent(/新用户将完全无法注册/);
    await user.click(screen.getByRole("button", { name: "查看邀请策略" }));
    await user.click(screen.getByRole("switch", { name: "允许团队邀请新用户注册" }));
    await user.click(screen.getByRole("button", { name: "注册策略" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/新用户将完全无法注册/);
    expect(screen.getByRole("switch", { name: "受邀用户免审核" })).toBeChecked();
    await user.click(screen.getByRole("button", { name: "配置邮件服务" }));
    expect(screen.getByRole("button", { name: "邮件服务" })).toHaveFocus();
    await user.type(screen.getByLabelText("SMTP 服务器"), "smtp.example.test");
    await user.click(screen.getByRole("button", { name: "保存" }));
    expect(screen.getByLabelText("发件人邮箱")).toBeInvalid();
    expect(api.admin.save).not.toHaveBeenCalled();
  });

  it("validates edited limits while paused and retains drafts after a failed section save", async () => {
    const user = await openAdmin("root", session.user, undefined, "/admin/settings");
    await user.click(screen.getByRole("button", { name: "附件存储" }));
    const fileSize = screen.getByLabelText("单个文件 (MB)");
    await user.clear(fileSize);
    await user.click(screen.getByRole("switch", { name: "允许上传附件" }));
    await user.click(screen.getByRole("button", { name: "保存" }));
    expect(fileSize).toBeVisible();
    expect(fileSize).toBeInvalid();
    expect(api.admin.save).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "系统公告" }));
    await user.type(screen.getByLabelText("登录页公告"), "Draft");
    vi.mocked(api.admin.save).mockRejectedValueOnce(new Error("Save failed"));
    await user.click(screen.getByRole("button", { name: "保存" }));
    expect(api.admin.save).toHaveBeenCalledWith("settings", {
      ...snapshot("root").settings,
      loginNotice: "Draft",
    });
    expect(screen.getByLabelText("登录页公告")).toHaveValue("Draft");
    expect(screen.getByRole("button", { name: "保存" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "取消" }));
    await user.click(screen.getByRole("button", { name: "附件存储" }));
    expect(screen.getByLabelText("单个文件 (MB)")).toBeInvalid();
    expect(screen.getByRole("switch", { name: "允许上传附件" })).not.toBeChecked();
  });

  it("enforces settings SMTP guard, invite-only conflict warning, exact dirty reset, and maintenance AlertDialog", async () => {
    const confirmSpy = vi.spyOn(window, "confirm");
    const user = await openAdmin("root", session.user, undefined, "/admin/settings");
    const emailSwitch = await screen.findByRole("switch", { name: "邮件通知审核结果" });
    expect(emailSwitch).toBeDisabled();

    expect(screen.queryByRole("button", { name: "保存" })).toBeNull();

    // Exact dirty tracking: edit and revert back to original -> clean again
    const reviewSwitch = screen.getByRole("switch", { name: "审核新用户注册" });
    await user.click(reviewSwitch);
    expect(screen.getByText("有 1 项未保存更改")).toBeVisible();
    expect(screen.getByRole("button", { name: "保存" })).toBeEnabled();
    expect(screen.queryByRole("switch", { name: "邮件通知审核结果" })).toBeNull();
    await user.click(reviewSwitch);
    expect(screen.queryByRole("button", { name: "保存" })).toBeNull();

    // Conflicts must be evaluated against saved values in the other section.
    await user.click(screen.getByRole("radio", { name: "仅限邀请" }));
    await user.click(await screen.findByRole("button", { name: "邀请策略" }));
    await user.click(screen.getByRole("switch", { name: "允许团队邀请新用户注册" }));
    expect(screen.queryByRole("alert")).toBeNull();
    await user.click(await screen.findByRole("button", { name: "维护模式" }));
    await user.click(screen.getByRole("switch", { name: "维护模式" }));
    await user.click(screen.getByRole("button", { name: "保存" }));
    expect(confirmSpy).not.toHaveBeenCalled();
    const alert = within(await screen.findByRole("alertdialog"));
    expect(alert.getByText("确认开启维护模式？")).toBeVisible();
    await user.click(alert.getByRole("button", { name: "确认开启维护模式" }));
    await waitFor(() =>
      expect(api.admin.save).toHaveBeenCalledWith(
        "settings",
        { ...snapshot("root").settings, maintenance: true },
      ),
    );
  });

  it("supports cross-sheet jumping between UserDetails and TeamDetails and AlertDialog for invite rotation", async () => {
    const confirmSpy = vi.spyOn(window, "confirm");
    const user = await openAdmin("root", session.user, undefined, "/admin/users?id=member");
    const userSheet = within(await screen.findByRole("dialog", { name: "Chen" }));
    expect(userSheet.getByText(/未配置 SMTP，无法通过邮件发送重置码/)).toBeVisible();

    await user.click(userSheet.getByRole("button", { name: "Engineering" }));
    const teamSheet = within(await screen.findByRole("dialog", { name: "Engineering" }));
    expect(window.location.pathname).toBe("/admin/teams");

    await user.click(teamSheet.getByRole("button", { name: "重新生成邀请码" }));
    expect(confirmSpy).not.toHaveBeenCalled();
    const alert = within(await screen.findByRole("alertdialog"));
    await user.click(alert.getByRole("button", { name: "确认" }));
    await waitFor(() =>
      expect(api.admin.save).toHaveBeenCalledWith("team", {
        id: "team",
        action: "rotate",
        inviteDays: -1,
        inviteUses: -1,
      }),
    );

    await user.click(teamSheet.getByRole("button", { name: "Chen" }));
    expect(await screen.findByRole("dialog", { name: "Chen" })).toBeVisible();
    expect(window.location.pathname).toBe("/admin/users");
  });

  it("preserves UI data with warning banner when post-save reload fails, and offers Retry on initial load error", async () => {
    window.history.replaceState(null, "", "/admin/settings");
    vi.spyOn(api.auth, "me").mockResolvedValue({ ...session, adminRole: "root" });
    const loadSpy = vi
      .spyOn(api.admin, "load")
      .mockRejectedValueOnce(new Error("Network down"))
      .mockResolvedValueOnce(snapshot("root"))
      .mockRejectedValueOnce(new Error("Reload failed"));
    vi.spyOn(api.admin, "save").mockResolvedValue(undefined);

    const user = userEvent.setup();
    render(<App />);
    const errorCard = await screen.findByRole("alert");
    expect(errorCard).toHaveTextContent("Network down");
    await user.click(within(errorCard).getByRole("button", { name: "重试" }));

    const reviewSwitch = await screen.findByRole("switch", { name: "审核新用户注册" });
    await user.click(reviewSwitch);
    await user.click(screen.getByRole("button", { name: "保存" }));

    const reloadAlert = await screen.findByRole("alert");
    expect(reloadAlert).toHaveTextContent("操作已完成，刷新失败。请重新加载数据。");
    // Data is NOT wiped!
    expect(screen.getByRole("switch", { name: "审核新用户注册" })).toBeVisible();
    expect(loadSpy).toHaveBeenCalledTimes(3);
  });

  it("links unconfigured diagnostics to SMTP, reports invalid fields and tests after saving", async () => {
    const base = snapshot("root");
    const user = await openAdmin("root", session.user, base, "/admin/diagnostics");
    const send = vi.spyOn(api.admin, "testMail").mockResolvedValue(undefined);
    await user.click(await screen.findByRole("button", { name: "配置邮件服务" }));
    expect(screen.getByText("未配置")).toBeVisible();
    expect(screen.queryByRole("button", { name: "发送测试邮件" })).toBeNull();
    const host = screen.getByLabelText("SMTP 服务器");
    const port = screen.getByLabelText("端口");
    const from = screen.getByLabelText("发件人邮箱");
    await user.clear(port);
    await user.type(port, "65536");
    await user.type(from, "invalid");
    await user.click(screen.getByRole("button", { name: "保存" }));
    expect(host).toHaveAccessibleDescription("请输入 SMTP 服务器地址。");
    expect(port).toHaveAccessibleDescription("端口须为 1 到 65535 之间的整数。");
    expect(from).toHaveAccessibleDescription("请输入有效的发件人邮箱。");
    expect(api.admin.save).not.toHaveBeenCalled();
    await user.type(host, "smtp.example.test");
    await user.clear(port);
    await user.type(port, "587");
    await user.clear(from);
    await user.type(from, "mailer@example.test");
    expect(screen.queryByRole("alert")).toBeNull();
    vi.mocked(api.admin.load).mockResolvedValue({
      ...base,
      smtp: { ...base.smtp, host: "smtp.example.test", from: "mailer@example.test" },
      diagnostics: { ...base.diagnostics, mailConfigured: true },
    });
    await user.click(screen.getByRole("button", { name: "保存" }));
    expect(await screen.findByText("已配置")).toBeVisible();
    expect(send).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "发送测试邮件" }));
    expect(await screen.findByText("发送成功")).toBeVisible();
    expect(send).toHaveBeenCalledWith({ to: "root@example.com" });
  });

  it("keeps SMTP drafts separate from the test recipient and allows retry after delivery fails", async () => {
    const base = snapshot("root");
    const user = await openAdmin("root", session.user, {
      ...base,
      diagnostics: { ...base.diagnostics, mailConfigured: true },
      smtp: { ...base.smtp, host: "smtp.example.test", from: "mail@example.test", passwordConfigured: true },
    }, "/admin/settings");
    const send = vi.spyOn(api.admin, "testMail")
      .mockRejectedValueOnce(new Error("Delivery error"))
      .mockResolvedValueOnce(undefined);
    await user.click(screen.getByRole("button", { name: "邮件服务" }));
    const password = screen.getByLabelText("SMTP 密码（可选）");
    const recipient = screen.getByLabelText("收件人邮箱");
    const test = screen.getByRole("button", { name: "发送测试邮件" });
    expect(password).toHaveValue("");
    await user.click(password);
    await user.paste("x".repeat(513));
    await user.tab();
    expect(password).toHaveAccessibleDescription("SMTP 密码不能超过 512 个字符。");
    await user.clear(password);
    expect(password).toBeValid();
    await user.clear(recipient);
    await user.type(recipient, "admin@test.example");
    expect(screen.queryByRole("button", { name: "保存" })).toBeNull();
    await user.type(password, "draft");
    await user.click(screen.getByRole("button", { name: "显示密码" }));
    expect(password).toHaveAttribute("type", "text");
    expect(test).toBeDisabled();
    expect(screen.getByText(/请先保存或取消修改/)).toBeVisible();
    await user.click(test);
    expect(send).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "取消" }));
    expect(password).toHaveAttribute("type", "password");
    expect(password).toHaveValue("");
    expect(recipient).toHaveValue("admin@test.example");
    await user.click(test);
    expect(await screen.findByText("发送失败")).toBeVisible();
    expect(send).toHaveBeenCalledWith({ to: "admin@test.example" });
    await user.click(test);
    expect(await screen.findByText("发送成功")).toBeVisible();
    expect(send).toHaveBeenCalledTimes(2);
    expect(api.admin.save).not.toHaveBeenCalled();
    await user.clear(recipient);
    expect(screen.queryByText("发送成功")).toBeNull();
    expect(test).toBeDisabled();
    await user.type(recipient, "invalid");
    await user.click(test);
    expect(recipient).toBeInvalid();
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("does not label a replacement SMTP configuration with an earlier test result", async () => {
    const base = snapshot("root");
    const initial = {
      ...base,
      diagnostics: { ...base.diagnostics, mailConfigured: true },
      smtp: { ...base.smtp, host: "smtp.initial.test", from: "sender@example.test" },
    };
    const user = await openAdmin("root", session.user, initial, "/admin/settings");
    const pending = createDeferred<void>();
    vi.spyOn(api.admin, "testMail").mockReturnValueOnce(pending.promise);
    await user.click(screen.getByRole("button", { name: "邮件服务" }));
    await user.click(screen.getByRole("button", { name: "发送测试邮件" }));
    vi.mocked(api.admin.load).mockResolvedValue({
      ...initial,
      smtp: { ...initial.smtp, host: "smtp.replacement.test" },
    });
    await user.click(screen.getByRole("button", { name: "刷新" }));
    expect(await screen.findByDisplayValue("smtp.replacement.test")).toBeVisible();
    await act(async () => pending.resolve(undefined));
    expect(await screen.findByRole("button", { name: "发送测试邮件" })).toBeEnabled();
    expect(screen.queryByText("发送成功")).toBeNull();
  });

  it("prevents another mail test across settings and diagnostics while sending", async () => {
    const base = snapshot("root");
    const user = await openAdmin("root", session.user, {
      ...base,
      diagnostics: { ...base.diagnostics, mailConfigured: true },
    }, "/admin/settings");
    const pending = createDeferred<void>();
    const send = vi.spyOn(api.admin, "testMail").mockReturnValueOnce(pending.promise);
    await user.click(screen.getByRole("button", { name: "邮件服务" }));
    await user.click(screen.getByRole("button", { name: "发送测试邮件" }));
    expect(screen.getByLabelText("SMTP 服务器")).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "维护与诊断" }));
    expect(screen.getByRole("button", { name: "正在发送…" })).toBeDisabled();
    await act(async () => pending.resolve(undefined));
    expect(await screen.findByRole("button", { name: "发送测试邮件" })).toBeEnabled();
    expect(send).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("发送成功")).toBeNull();
  });

  it("renders Diagnostics uptime with days, WAL bytes, backup hint, and root SMTP test-mail form", async () => {
    const base = snapshot("root");
    const diagSnap: AdminSnapshot = {
      ...base,
      diagnostics: {
        ...base.diagnostics,
        uptimeSeconds: 90_060, // 1d 1h 1m
        databaseWalBytes: 4096,
        mailConfigured: true,
        lastBackupAt: null,
      },
    };
    const testMailSpy = vi.spyOn(api.admin, "testMail").mockResolvedValue(undefined);
    const user = await openAdmin("root", session.user, diagSnap, "/admin/diagnostics");

    expect(await screen.findByText("1 天 1 小时 1 分钟")).toBeVisible();
    expect(screen.getByText("4.1 KB")).toBeVisible();
    expect(screen.getByText(/SystemAdmin:BackupMarker/)).toBeVisible();

    const recipientInput = screen.getByLabelText("收件人邮箱");
    expect(recipientInput).toHaveValue("root@example.com");
    await user.click(screen.getByRole("button", { name: "发送测试邮件" }));

    await waitFor(() =>
      expect(testMailSpy).toHaveBeenCalledWith({ to: "root@example.com" }),
    );
    expect(await screen.findByText("测试邮件已发送至 root@example.com")).toBeVisible();
  });

  it("localizes, filters, jumps from ActivityLog targets, and exports CSV safely without formula injection", async () => {
    const base = snapshot("root");
    const logSnap: AdminSnapshot = {
      ...base,
      diagnostics: { ...base.diagnostics, totalLogsCount: 620 },
      logs: [
        {
          at: "2026-01-02T10:00:00Z",
          actorId: "me",
          action: "settings",
          target: "NextTodo",
          detail: "RegistrationMode open → invite_only · ReviewRequired true → false",
        },
        {
          at: "2026-01-02T11:00:00Z",
          actorId: "me",
          action: "team.disable",
          target: "team",
          detail: "Disabled false → true",
        },
        {
          at: "2026-01-02T12:00:00Z",
          actorId: "me",
          action: "mail.test",
          target: "root@example.com",
          detail: "",
        },
      ],
    };
    const user = await openAdmin("root", session.user, logSnap, "/admin");
    const download = vi.spyOn(logFormat, "downloadTextFile").mockImplementation(() => {});
    mockLogPages([...logSnap.logs, ...Array.from({ length: 617 }, (_, i) => ({
      ...logSnap.logs[2], target: `archive-${i}`,
    }))]);
    await user.click(screen.getByRole("button", { name: "操作日志" }));

    expect(await screen.findByText("更新系统设置")).toBeVisible();
    expect(screen.getByText(/注册模式: 开放注册 → 仅限邀请/)).toBeVisible();
    expect(screen.getByText("共 620 条")).toBeVisible();
    expect(screen.getByText("第 1 / 25 页")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "导出 JSON" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(JSON.parse(download.mock.calls[0][0])).toHaveLength(620);
    expect(download.mock.calls[0][0]).toContain("archive-616");
    expect(api.admin.logs).toHaveBeenCalledWith(
      expect.objectContaining({ page: 2, pageSize: 500, snapshot: "702" }), expect.any(AbortSignal),
    );

    // Filter by category
    await user.click(screen.getByRole("button", { name: "筛选" }));
    await user.click(screen.getByRole("combobox", { name: "操作分类" }));
    await user.click(await screen.findByRole("option", { name: "团队管理" }));
    await user.click(screen.getByRole("button", { name: "应用筛选" }));
    expect(await screen.findByText("匹配 1 条，共 620 条")).toBeVisible();
    expect(screen.queryByRole("button", { name: "下一页" })).toBeNull();
    expect(screen.queryByText("更新系统设置")).toBeNull();
    expect(screen.getByText("禁用团队")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "导出 CSV" }));
    expect(download.mock.calls[1][0]).toContain("禁用团队");
    expect(download.mock.calls[1][0]).not.toContain("archive-616");

    // Click target team -> jumps directly to team DetailSheet
    await user.click(screen.getByRole("button", { name: "Engineering" }));
    expect(await screen.findByRole("dialog", { name: "Engineering" })).toBeVisible();
    expect(window.location.pathname).toBe("/admin/teams");

    // Verify safe CSV & JSON export helpers directly
    expect(sanitizeCsvCell("=CMD|' /C calc'!A0")).toBe("\"'=CMD|' /C calc'!A0\"");
    expect(sanitizeCsvCell("+1+1")).toBe("\"'+1+1\"");
    expect(sanitizeCsvCell("-100")).toBe("\"'-100\"");
    expect(sanitizeCsvCell("@SUM(A1)")).toBe("\"'@SUM(A1)\"");
    expect(sanitizeCsvCell('hello "world", ok')).toBe('"hello ""world"", ok"');

    const csv = buildLogsCsv(
      [
        {
          time: "2026-01-02T10:00:00Z",
          actor: "Admin",
          action: "更新系统设置",
          actionCode: "settings",
          target: "=danger",
          detail: "A → B",
          rawDetail: "A → B",
        },
      ],
      ["时间", "操作人", "操作", "对象", "详情"],
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("\"'=danger\"");

    const json = buildLogsJson([
      {
        time: "2026-01-02T10:00:00Z",
        actor: "Admin",
        action: "更新系统设置",
        actionCode: "settings",
        target: "NextTodo",
        detail: "A → B",
        rawDetail: "A → B",
      },
    ]);
    expect(JSON.parse(json)[0].actionCode).toBe("settings");
  });

  it("ignores obsolete searches, retries failures and clears logs when access is revoked", async () => {
    const user = await openAdmin("root", session.user, undefined, "/admin/logs");
    expect(await screen.findByText("共 0 条")).toBeVisible();
    const slow = createDeferred<AdminLogPage>();
    const logs = vi.mocked(api.admin.logs).mockReturnValueOnce(slow.promise)
      .mockRejectedValueOnce(new Error("查询失败"))
      .mockResolvedValueOnce({ items: [], total: 620, matched: 0, snapshot: "702" })
      .mockRejectedValueOnce(new ApiError(403, "ADMIN_REQUIRED", "Revoked"));
    const search = screen.getByRole("searchbox", { name: "搜索操作、对象、操作人或详情" });
    await user.type(search, "禁用团队");
    await waitFor(() => expect(logs).toHaveBeenCalledWith(
      expect.objectContaining({ query: "禁用团队", actionCodes: ["team.disable"], page: 1 }), expect.any(AbortSignal),
    ));
    await user.type(search, "a");
    expect(await screen.findByText("查询失败")).toBeVisible();
    expect(screen.getByRole("button", { name: "导出 CSV" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "重试" }));
    expect(await screen.findByText("匹配 0 条，共 620 条")).toBeVisible();
    await act(async () => slow.resolve({ items: [], total: 17, matched: 0, snapshot: "702" }));
    expect(screen.getByText("匹配 0 条，共 620 条")).toBeVisible();
    await user.clear(search);
    expect(await screen.findByRole("alert")).toHaveTextContent("无权访问系统管理");
    expect(screen.queryByRole("button", { name: "导出 CSV" })).toBeNull();
  });

  it("supports trend range switching with interactive zero-value days and newest-first table summary", async () => {
    const base = snapshot("root");
    const trend = Array.from({ length: 14 }, (_, idx) => ({
      date: `2026-01-${String(idx + 1).padStart(2, "0")}`,
      users: idx === 13 ? 4 : 0,
      tasks: idx === 13 ? 9 : idx === 10 ? 2 : 0,
    }));
    const user = await openAdmin("root", session.user, { ...base, trend });

    const week = screen.getByRole("radio", { name: "近 7 天" });
    await user.click(week);
    expect(screen.getByRole("heading", { name: "新增记录趋势" })).toBeVisible();
    expect(week).toHaveAttribute("aria-checked", "true");
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("radio", { name: "近 14 天", checked: true })).toHaveFocus();
    await user.keyboard("{ArrowLeft}");
    expect(week).toHaveFocus();
    const zeroDayButtons = screen.getAllByRole("button", { name: "2026-01-08: 0" });
    expect(zeroDayButtons.length).toBeGreaterThan(0);
    await user.click(zeroDayButtons[0]);
    expect(screen.getAllByText("2026-01-08 · 0").length).toBeGreaterThan(0);

    await user.click(screen.getByText("查看每日数据（UTC）"));
    expect(screen.getByText("合计")).toBeVisible();
  });

  it("shows indeterminate select-all, source filter in Applications, UserDetails recent logs jump, and empty transfer hint", async () => {
    const base = snapshot("root");
    const secondPending: AdminUser = {
      ...base.users[1],
      id: "pending-2",
      displayName: "Wu",
      email: "wu@example.com",
      invitedTeam: "Engineering",
      reason: "Invited friend",
    };
    const soloTeam = {
      ...base.teams[0],
      id: "solo-team",
      name: "Solo",
      memberIds: ["me"],
    };
    const customSnap: AdminSnapshot = {
      ...base,
      users: [...base.users, secondPending],
      teams: [base.teams[0], soloTeam],
      logs: [
        {
          at: "2026-01-02T09:00:00Z",
          actorId: "me",
          action: "user.logout",
          target: "member",
          detail: "TokenVersion 1 → 2",
        },
      ],
    };
    const user = await openAdmin("root", session.user, customSnap, "/admin/review");

    const checkboxes = await screen.findAllByRole("checkbox");
    // checkboxes[0] is Select All, [1] and [2] are row checkboxes
    await user.click(checkboxes[1]);
    expect((checkboxes[0] as HTMLInputElement).indeterminate).toBe(true);

    // Filter by source: invited only -> only Wu visible
    await user.click(screen.getByRole("button", { name: "筛选" }));
    await user.click(screen.getByRole("combobox", { name: "注册来源" }));
    await user.click(await screen.findByRole("option", { name: "受邀注册" }));
    await user.click(screen.getByRole("button", { name: "应用筛选" }));
    expect(screen.getByText("Wu")).toBeVisible();
    expect(screen.queryByText("Lin")).toBeNull();

    // Open Solo team -> empty transfer candidates hint & disabled selector
    await user.click(screen.getByRole("button", { name: "团队" }));
    await user.click(screen.getByRole("button", { name: "Solo" }));
    const soloSheet = within(await screen.findByRole("dialog", { name: "Solo" }));
    expect(soloSheet.getByText("暂无其他活跃成员可移交所有权。")).toBeVisible();
    expect(soloSheet.getByRole("combobox", { name: "新所有者" })).toBeDisabled();
    await user.keyboard("{Escape}");

    // Open Chen -> recent activity logs -> jump to Logs pre-filtered by chen@example.com
    await user.click(screen.getByRole("button", { name: "用户" }));
    await user.click(screen.getByRole("button", { name: /Chen chen@example.com/ }));
    const chenSheet = within(await screen.findByRole("dialog", { name: "Chen" }));
    expect(chenSheet.getByText(/会话版本: 1 → 2/)).toBeVisible();
    await user.click(chenSheet.getByRole("button", { name: "查看全部日志" }));
    expect(window.location.pathname).toBe("/admin/logs");
    expect(screen.getByRole("searchbox", { name: "搜索操作、对象、操作人或详情" })).toHaveValue(
      "chen@example.com",
    );
  });

  it("leaves test-mail recipient empty for non-email root accounts and hides the form for non-root roles", async () => {
    const base = snapshot("root");
    const mailSnap: AdminSnapshot = {
      ...base,
      diagnostics: { ...base.diagnostics, mailConfigured: true },
    };
    const rootNoEmail = { ...session.user, email: "admin" };
    const snapNoEmail: AdminSnapshot = {
      ...mailSnap,
      users: [{ ...mailSnap.users[0], email: "admin" }, ...mailSnap.users.slice(1)],
    };
    await openAdmin("root", rootNoEmail, snapNoEmail, "/admin/diagnostics");
    expect(await screen.findByLabelText("收件人邮箱")).toHaveValue("");
  });

  it("hides the SMTP test-mail form for operators", async () => {
    const base = snapshot("operator");
    const mailSnap: AdminSnapshot = {
      ...base,
      diagnostics: { ...base.diagnostics, mailConfigured: true },
    };
    await openAdmin("operator", session.user, mailSnap, "/admin/diagnostics");
    await screen.findByText("已配置");
    expect(screen.queryByRole("button", { name: "发送测试邮件" })).toBeNull();
  });

  it("guards real browser back and forward navigation via AlertDialog when AdminSettings is dirty", async () => {
    const user = await openAdmin("root", session.user, undefined, "/admin");
    await user.click(screen.getByRole("button", { name: "系统设置" }));
    expect(window.location.pathname).toBe("/admin/settings");

    // Navigate forward to logs, then back cleanly to settings so we have both Back and Forward entries
    await user.click(screen.getByRole("button", { name: "操作日志" }));
    expect(window.location.pathname).toBe("/admin/logs");

    act(() => {
      window.history.back();
    });
    await waitFor(() => expect(window.location.pathname).toBe("/admin/settings"));
    const reviewSwitch = await screen.findByRole("switch", { name: "审核新用户注册" });
    expect(reviewSwitch).toBeChecked();

    // Dirty the settings form
    await user.click(reviewSwitch);
    expect(reviewSwitch).not.toBeChecked();

    // 1. Browser Back -> AlertDialog; Cancel keeps draft and URL intact
    act(() => {
      window.history.back();
    });
    const backAlert = within(await screen.findByRole("alertdialog"));
    expect(backAlert.getByText("放弃未保存的更改？")).toBeVisible();
    await waitFor(() => expect(window.location.pathname).toBe("/admin/settings"));
    await user.click(backAlert.getByRole("button", { name: "取消" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(window.location.pathname).toBe("/admin/settings");
    expect(reviewSwitch).not.toBeChecked();

    // 2. Browser Forward -> AlertDialog; Cancel keeps draft, then Forward + Confirm navigates without re-prompting
    act(() => {
      window.history.forward();
    });
    const fwdAlert1 = within(await screen.findByRole("alertdialog"));
    await waitFor(() => expect(window.location.pathname).toBe("/admin/settings"));
    await user.click(fwdAlert1.getByRole("button", { name: "取消" }));
    expect(reviewSwitch).not.toBeChecked();

    act(() => {
      window.history.forward();
    });
    const fwdAlert2 = within(await screen.findByRole("alertdialog"));
    await user.click(fwdAlert2.getByRole("button", { name: "放弃更改" }));
    await waitFor(() => expect(window.location.pathname).toBe("/admin/logs"));
    expect(screen.queryByRole("alertdialog")).toBeNull();

    // 3. Go back cleanly to settings, dirty again, then Browser Back + Confirm navigates cleanly to /admin
    act(() => {
      window.history.back();
    });
    const reviewSwitchAgain = await screen.findByRole("switch", { name: "审核新用户注册" });
    await user.click(reviewSwitchAgain);
    act(() => {
      window.history.back();
    });
    const backAlert2 = within(await screen.findByRole("alertdialog"));
    await user.click(backAlert2.getByRole("button", { name: "放弃更改" }));
    await waitFor(() => expect(window.location.pathname).toBe("/admin"));
    expect(await screen.findByText("1 份申请等待审核")).toBeVisible();
    expect(screen.queryByRole("alertdialog")).toBeNull();

    // 4. Unknown external popstate (no __ntHistoryIdx) while dirty restores via pushState & confirms via navigatePath
    await user.click(screen.getByRole("button", { name: "系统设置" }));
    const reviewSwitchThird = await screen.findByRole("switch", { name: "审核新用户注册" });
    await user.click(reviewSwitchThird);
    act(() => {
      window.history.pushState(null, "", "/admin/logs");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    const extAlert = within(await screen.findByRole("alertdialog"));
    expect(window.location.pathname).toBe("/admin/settings");
    await user.click(extAlert.getByRole("button", { name: "放弃更改" }));
    await waitFor(() => expect(window.location.pathname).toBe("/admin/logs"));
  });

  it("commits settings immediately on POST 204 even when GET reload fails and guards reload banner button when dirty", async () => {
    window.history.replaceState(null, "", "/admin/settings");
    vi.spyOn(api.auth, "me").mockResolvedValue({ ...session, adminRole: "root" });
    const initialSnap = snapshot("root");
    const loadSpy = vi
      .spyOn(api.admin, "load")
      .mockResolvedValueOnce(initialSnap)
      .mockRejectedValueOnce(new Error("Reload failed"))
      .mockResolvedValueOnce({
        ...initialSnap,
        settings: { ...initialSnap.settings, maintenance: false },
      });
    const saveSpy = vi.spyOn(api.admin, "save").mockResolvedValue(undefined);

    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole("button", { name: "维护模式" }));
    const maintenanceSwitch = await screen.findByRole("switch", { name: "维护模式" });
    expect(maintenanceSwitch).not.toBeChecked();
    expect(screen.queryByText("系统当前处于维护模式")).toBeNull();

    // Turn maintenance ON -> confirm AlertDialog -> POST 204 succeeds, GET reload fails
    await user.click(maintenanceSwitch);
    await user.click(screen.getByRole("button", { name: "保存" }));
    const confirmDialog = within(await screen.findByRole("alertdialog"));
    await user.click(confirmDialog.getByRole("button", { name: "确认开启维护模式" }));

    // Maintenance banner appears immediately AND reload-failed banner is shown
    expect(await screen.findByText("系统当前处于维护模式")).toBeVisible();
    const reloadAlert = await screen.findByRole("alert");
    expect(reloadAlert).toHaveTextContent("操作已完成，刷新失败。请重新加载数据。");

    // The successful POST sets the new baseline even when reloading fails.
    expect(screen.queryByRole("button", { name: "保存" })).toBeNull();
    expect(maintenanceSwitch).toBeChecked();

    // Toggling Maintenance back OFF marks form dirty (1 change) and enables Save
    await user.click(maintenanceSwitch);
    expect(maintenanceSwitch).not.toBeChecked();
    expect(screen.getByText("有 1 项未保存更改")).toBeVisible();
    expect(screen.getByRole("button", { name: "保存" })).toBeEnabled();

    // Clicking the reload-failed banner's Reload button while dirty opens discard AlertDialog
    await user.click(within(reloadAlert).getByRole("button", { name: "刷新" }));
    const discardDialog = within(await screen.findByRole("alertdialog"));
    expect(discardDialog.getByText("放弃未保存的更改？")).toBeVisible();
    expect(loadSpy).toHaveBeenCalledTimes(2);
    await user.click(discardDialog.getByRole("button", { name: "取消" }));
    expect(maintenanceSwitch).not.toBeChecked();

    // Cancel reverts to committed maintenance: true (NOT the stale false!)
    await user.click(screen.getByRole("button", { name: "取消" }));
    expect(maintenanceSwitch).toBeChecked();
    expect(screen.queryByRole("button", { name: "保存" })).toBeNull();

    // Toggle Maintenance back OFF and save -> succeeds cleanly
    await user.click(maintenanceSwitch);
    await user.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() =>
      expect(saveSpy).toHaveBeenLastCalledWith(
        "settings",
        expect.objectContaining({ maintenance: false }),
      ),
    );
    await waitFor(() => expect(screen.queryByText("系统当前处于维护模式")).toBeNull());
  });

  it("does not overwrite dirty AdminSettings drafts when a delayed testMail reload completes", async () => {
    const base = snapshot("root");
    const mailSnap: AdminSnapshot = {
      ...base,
      diagnostics: { ...base.diagnostics, mailConfigured: true },
    };
    const testMailDeferred = createDeferred<void>();
    const reloadDeferred = createDeferred<AdminSnapshot>();

    window.history.replaceState(null, "", "/admin/diagnostics");
    vi.spyOn(api.auth, "me").mockResolvedValue({ ...session, adminRole: "root" });
    const loadSpy = vi
      .spyOn(api.admin, "load")
      .mockResolvedValueOnce(mailSnap)
      .mockReturnValueOnce(reloadDeferred.promise);
    vi.spyOn(api.admin, "testMail").mockReturnValueOnce(testMailDeferred.promise);

    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole("button", { name: "发送测试邮件" }));

    // Navigate to settings while testMail is still in flight and edit loginNotice
    await user.click(screen.getByRole("button", { name: "系统设置" }));
    await user.click(await screen.findByRole("button", { name: "系统公告" }));
    const loginNotice = await screen.findByLabelText("登录页公告");
    await user.type(loginNotice, "Unsaved maintenance notice");
    expect(screen.getByText("有 1 项未保存更改")).toBeVisible();

    // Resolve delayed testMail and its follow-up snapshot reload (fresh object with identical settings)
    await act(async () => {
      testMailDeferred.resolve(undefined);
    });
    await waitFor(() => expect(loadSpy).toHaveBeenCalledTimes(2));

    await act(async () => {
      reloadDeferred.resolve({
        ...mailSnap,
        settings: { ...mailSnap.settings },
        logs: [
          {
            at: "2026-01-03T00:00:00Z",
            actorId: "me",
            action: "mail.test",
            target: "root@example.com",
            detail: "",
          },
        ],
      });
    });

    // Dirty draft must remain completely untouched
    expect(loginNotice).toHaveValue("Unsaved maintenance notice");
    expect(screen.getByText("有 1 项未保存更改")).toBeVisible();
  });

  it("never triggers GET /api/admin if an admin logs out and an ordinary user signs in while testMail is in flight (C1)", async () => {
    const base = snapshot("root");
    const mailSnap: AdminSnapshot = {
      ...base,
      diagnostics: { ...base.diagnostics, mailConfigured: true },
    };
    const testMailDeferred = createDeferred<void>();

    window.history.replaceState(null, "", "/admin/diagnostics");
    vi.spyOn(api.auth, "me").mockResolvedValue({ ...session, adminRole: "root" });
    const loadSpy = vi.spyOn(api.admin, "load").mockResolvedValue(mailSnap);
    vi.spyOn(api.admin, "testMail").mockReturnValueOnce(testMailDeferred.promise);
    vi.spyOn(api.auth, "logout").mockResolvedValue(undefined);
    vi.spyOn(api.auth, "config").mockResolvedValue({ registrationMode: "open" });
    vi.spyOn(api.auth, "login").mockResolvedValue({
      ...session,
      adminRole: "none",
      user: {
        ...session.user,
        id: "regular-user",
        displayName: "Regular",
        email: "regular@example.com",
      },
    });

    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole("button", { name: "发送测试邮件" }));
    expect(loadSpy).toHaveBeenCalledTimes(1);

    // Log out while testMail is in flight (confirm clean-state sign-out dialog)
    await selectAdminSignOut(user);
    const logoutConfirm = within(await screen.findByRole("alertdialog"));
    await user.click(logoutConfirm.getByRole("button", { name: "退出登录" }));
    await screen.findByRole("button", { name: "登录" });

    // Log in as an ordinary user
    await user.type(screen.getByLabelText("邮箱或用户名"), "regular@example.com");
    await user.type(screen.getByLabelText("密码"), "Password123!");
    await user.click(screen.getByRole("button", { name: "登录" }));
    await screen.findByText(/已达到创建上限/);

    // Now resolve the old admin's in-flight testMail
    await act(async () => {
      testMailDeferred.resolve(undefined);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    // Must NOT have queried /api/admin under the ordinary user session
    expect(loadSpy).toHaveBeenCalledTimes(1);
  });

  it("handles 401, cross-account user switches, and out-of-order silent /api/auth/me refreshes on SPA exit", async () => {
    const user = userEvent.setup();

    // 1. 401 on SPA exit clears expired session
    window.history.replaceState(null, "", "/");
    vi.spyOn(api.auth, "me")
      .mockResolvedValueOnce({ ...session, adminRole: "root" })
      .mockRejectedValueOnce(new ApiError(401, "UNAUTHORIZED", "Expired"));
    vi.spyOn(api.auth, "config").mockResolvedValue({ registrationMode: "open" });
    vi.spyOn(api.admin, "load").mockResolvedValue(snapshot("root"));

    const first = render(<App />);
    await user.click(await screen.findByRole("link", { name: "系统管理" }));
    await screen.findByText("1 份申请等待审核");
    await user.click(screen.getByRole("link", { name: "返回工作区" }));
    expect(await screen.findByText("登录会话已过期，请重新登录。")).toBeVisible();
    first.unmount();

    // 2. Cross-account me.user.id atomically applies new user without cross-account mixing
    vi.restoreAllMocks();
    window.history.replaceState(null, "", "/");
    vi.spyOn(api.auth, "me")
      .mockResolvedValueOnce({ ...session, adminRole: "root" })
      .mockResolvedValueOnce({
        ...session,
        adminRole: "none",
        announcement: "Other account notice",
        user: {
          ...session.user,
          id: "other-user",
          displayName: "Other",
          email: "other@example.com",
        },
        workspaces: [],
      });
    vi.spyOn(api.admin, "load").mockResolvedValue(snapshot("root"));

    const second = render(<App />);
    await user.click(await screen.findByRole("link", { name: "系统管理" }));
    await screen.findByText("1 份申请等待审核");
    await user.click(screen.getByRole("link", { name: "返回工作区" }));
    expect(await screen.findByText("Other account notice")).toBeVisible();
    // New ordinary account must NOT retain the old admin link
    expect(screen.queryByRole("link", { name: "系统管理" })).toBeNull();
    second.unmount();

    // 3. Out-of-order silent refreshes ignore the late older response
    vi.restoreAllMocks();
    window.history.replaceState(null, "", "/");
    const firstExitMe = createDeferred<AuthResponse>();
    const secondExitMe = createDeferred<AuthResponse>();
    vi.spyOn(api.auth, "me")
      .mockResolvedValueOnce({ ...session, adminRole: "root" })
      .mockReturnValueOnce(firstExitMe.promise)
      .mockReturnValueOnce(secondExitMe.promise);
    vi.spyOn(api.admin, "load").mockResolvedValue(snapshot("root"));

    render(<App />);
    await user.click(await screen.findByRole("link", { name: "系统管理" }));
    await screen.findByText("1 份申请等待审核");
    await user.click(screen.getByRole("link", { name: "返回工作区" }));

    // Re-enter /admin and exit again before firstExitMe resolves
    await user.click(await screen.findByRole("link", { name: "系统管理" }));
    await screen.findByText("1 份申请等待审核");
    await user.click(screen.getByRole("link", { name: "返回工作区" }));

    // Resolve newer refresh first, then stale older refresh
    await act(async () => {
      secondExitMe.resolve({ ...session, adminRole: "root", announcement: "最新公告" });
    });
    expect(await screen.findByText("最新公告")).toBeVisible();

    await act(async () => {
      firstExitMe.resolve({ ...session, adminRole: "root", announcement: "过期旧公告" });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(screen.getByText("最新公告")).toBeVisible();
    expect(screen.queryByText("过期旧公告")).toBeNull();
  });

  it("clears snapshot and renders Denied or Maintenance cards on real 403 responses", async () => {
    const user = userEvent.setup();

    // 1. Initial load 403 ADMIN_REQUIRED -> Denied card
    window.history.replaceState(null, "", "/admin");
    vi.spyOn(api.auth, "me").mockResolvedValue({ ...session, adminRole: "root" });
    vi.spyOn(api.admin, "load").mockRejectedValueOnce(
      new ApiError(403, "ADMIN_REQUIRED", "Permission denied"),
    );

    const first = render(<App />);
    const deniedCard = await screen.findByRole("alert");
    expect(deniedCard).toHaveTextContent("无权访问系统管理");
    expect(within(deniedCard).getByRole("link", { name: "返回工作区" })).toBeVisible();
    first.unmount();

    // 2. Refresh on /admin/logs with existing snapshot returns 403 ADMIN_REQUIRED -> clears snapshot & hides CSV export
    vi.restoreAllMocks();
    window.history.replaceState(null, "", "/admin/logs");
    vi.spyOn(api.auth, "me").mockResolvedValue({ ...session, adminRole: "root" });
    const logSnap: AdminSnapshot = {
      ...snapshot("root"),
      logs: [
        {
          at: "2026-01-02T10:00:00Z",
          actorId: "me",
          action: "mail.test",
          target: "root@example.com",
          detail: "",
        },
      ],
    };
    vi.spyOn(api.admin, "load")
      .mockResolvedValueOnce(logSnap)
      .mockRejectedValueOnce(new ApiError(403, "ADMIN_REQUIRED", "Revoked"))
      .mockResolvedValueOnce(logSnap)
      .mockRejectedValueOnce(new ApiError(403, "MAINTENANCE", "系统维护中"));

    mockLogPages(logSnap.logs);
    render(<App />);
    await waitFor(() => expect(screen.getByRole("button", { name: "导出 CSV" })).toBeEnabled());

    await user.click(screen.getByRole("button", { name: "刷新" }));
    const deniedAfterRefresh = await screen.findByRole("alert");
    expect(deniedAfterRefresh).toHaveTextContent("无权访问系统管理");
    expect(screen.queryByRole("button", { name: "导出 CSV" })).toBeNull();
    expect(screen.queryByRole("button", { name: "用户" })).toBeNull();
    expect(screen.queryByRole("searchbox", { name: "搜索用户或团队" })).toBeNull();

    // Recover and then hit 403 MAINTENANCE on refresh -> clears snapshot & renders Retry + Back buttons
    await user.click(screen.getByRole("button", { name: "刷新" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "导出 CSV" })).toBeEnabled());
    expect(screen.getByRole("button", { name: "系统设置" })).toBeVisible();

    await user.click(screen.getByRole("button", { name: "刷新" }));
    const maintenanceCard = await screen.findByRole("alert");
    expect(maintenanceCard).toHaveTextContent("系统维护中");
    expect(within(maintenanceCard).getByRole("button", { name: "重试" })).toBeVisible();
    expect(within(maintenanceCard).getByRole("link", { name: "返回工作区" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "导出 CSV" })).toBeNull();
  });

  it("confirms permanent deletion by email, restores focus on Escape and removes the user even if refresh fails", async () => {
    const user = await openAdmin("root", session.user, undefined, "/admin/users?id=member");
    const sheet = await screen.findByRole("dialog", { name: "Chen" });
    const trigger = within(sheet).getByRole("button", { name: "永久删除用户" });
    await user.click(trigger);
    const confirm = await screen.findByRole("alertdialog");
    expect(confirm).toHaveTextContent("chen@example.com");
    expect(confirm).toHaveTextContent("无法撤销");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(api.admin.save).not.toHaveBeenCalled();

    vi.mocked(api.admin.load).mockRejectedValueOnce(new Error("Offline"));
    await user.keyboard("{Enter}");
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "永久删除用户" }));
    expect(api.admin.save).toHaveBeenCalledExactlyOnceWith("user", { id: "member", action: "delete" });
    await waitFor(() => expect(window.location.search).toBe(""));
    expect(screen.queryByText("chen@example.com")).toBeNull();
    expect(screen.getByText("lin@example.com")).toBeVisible();
  });

  it.each(["operator", "auditor"] as const)("hides permanent deletion from %s", async (role) => {
    await openAdmin(role, session.user, undefined, "/admin/users?id=member");
    const sheet = await screen.findByRole("dialog", { name: "Chen" });
    expect(within(sheet).queryByRole("button", { name: "永久删除用户" })).toBeNull();
  });

  it("names the only empty team and confirms its exact ID together with the user", async () => {
    const data = snapshot("root");
    data.teams[0] = { ...data.teams[0], ownerId: "member", memberIds: ["member"], taskCount: 0, bytes: 0, isEmptySoloTeam: true };
    const user = await openAdmin("root", session.user, data, "/admin/users?id=member");
    const sheet = within(await screen.findByRole("dialog", { name: "Chen" }));
    await user.click(sheet.getByRole("button", { name: "永久删除用户" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("将同时永久删除空团队「Engineering」");
    vi.mocked(api.admin.load).mockResolvedValueOnce({ ...data, teams: [], users: data.users.slice(0, 2) });
    await user.click(within(dialog).getByRole("button", { name: "永久删除用户" }));
    expect(api.admin.save).toHaveBeenCalledExactlyOnceWith("user", {
      id: "member", action: "delete", deleteTeamId: "team",
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("explains why permanent deletion is blocked for owners and creators", async () => {
    const data = snapshot("root");
    data.teams[0].ownerId = "member";
    data.users[2].hasCreatedContent = true;
    await openAdmin("root", session.user, data, "/admin/users?id=member");
    const sheet = within(await screen.findByRole("dialog", { name: "Chen" }));
    expect(sheet.getByText(/请先移交/)).toBeVisible();
    expect(sheet.getByText(/含回收站/)).toBeVisible();
    expect(sheet.queryByRole("button", { name: "永久删除用户" })).toBeNull();
  });

  it("resets UserDetails role on status change and resets TeamDetails transfer candidate and rotate form", async () => {
    const base = snapshot("root");
    const activeChen = base.users[2];
    const disabledChen: AdminUser = { ...activeChen, status: "disabled" };

    window.history.replaceState(null, "", "/admin/users?id=member");
    vi.spyOn(api.auth, "me").mockResolvedValue({ ...session, adminRole: "root" });
    const loadSpy = vi
      .spyOn(api.admin, "load")
      .mockResolvedValueOnce(base)
      .mockResolvedValueOnce({ ...base, users: [base.users[0], base.users[1], disabledChen] })
      .mockResolvedValueOnce(base);
    vi.spyOn(api.admin, "save").mockResolvedValue(undefined);

    const user = userEvent.setup();
    const first = render(<App />);
    const chenSheet = within(await screen.findByRole("dialog", { name: "Chen" }));
    await user.click(chenSheet.getByRole("combobox", { name: "系统角色" }));
    await user.click(await screen.findByRole("option", { name: "运营管理员" }));
    expect(chenSheet.getByRole("combobox", { name: "系统角色" })).toHaveTextContent("运营管理员");

    // Disable Chen -> status changes -> re-enable -> role selector must be reset to 普通用户
    await user.click(chenSheet.getByRole("button", { name: "禁用" }));
    const confirmDisable = within(await screen.findByRole("alertdialog"));
    await user.click(confirmDisable.getByRole("button", { name: "确认" }));
    await waitFor(() => expect(loadSpy).toHaveBeenCalledTimes(2));

    await user.click(chenSheet.getByRole("button", { name: "启用" }));
    const confirmEnable = within(await screen.findByRole("alertdialog"));
    await user.click(confirmEnable.getByRole("button", { name: "确认" }));
    await waitFor(() => expect(loadSpy).toHaveBeenCalledTimes(3));
    expect(chenSheet.getByRole("combobox", { name: "系统角色" })).toHaveTextContent("普通用户");
    first.unmount();

    // TeamDetails: candidate removal clears ownerId and rotate resets form inputs even if values match
    vi.restoreAllMocks();
    window.history.replaceState(null, "", "/admin/teams?id=team");
    vi.spyOn(api.auth, "me").mockResolvedValue({ ...session, adminRole: "root" });
    const teamWithNoCandidate: AdminSnapshot = {
      ...base,
      users: [base.users[0], base.users[1], disabledChen],
    };
    vi.spyOn(api.admin, "load")
      .mockResolvedValueOnce(base)
      .mockResolvedValueOnce(base) // rotate returns identical inviteExpiresAt/inviteLimit (-1/null)
      .mockResolvedValueOnce(teamWithNoCandidate);
    vi.spyOn(api.admin, "save").mockResolvedValue(undefined);

    render(<App />);
    const teamSheet = within(await screen.findByRole("dialog", { name: "Engineering" }));

    // Edit rotate form inputs, rotate, and verify form resets back to global settings (-1)
    const daysInput = teamSheet.getByLabelText("有效天数");
    await user.clear(daysInput);
    await user.type(daysInput, "14");
    expect(daysInput).toHaveValue(14);
    await user.click(teamSheet.getByRole("button", { name: "重新生成邀请码" }));
    const rotateAlert = within(await screen.findByRole("alertdialog"));
    await user.click(rotateAlert.getByRole("button", { name: "确认" }));
    await waitFor(() => expect(teamSheet.getByLabelText("有效天数")).toHaveValue(-1));

    // Select candidate Chen, then disable team/refresh so Chen is no longer eligible -> transfer disabled & cleared
    await user.click(teamSheet.getByRole("combobox", { name: "新所有者" }));
    await user.click(await screen.findByRole("option", { name: /Chen/ }));
    expect(teamSheet.getByRole("button", { name: "转移所有权" })).toBeEnabled();

    await user.click(teamSheet.getByRole("button", { name: "禁用" }));
    const disableTeamAlert = within(await screen.findByRole("alertdialog"));
    await user.click(disableTeamAlert.getByRole("button", { name: "确认" }));

    await waitFor(() =>
      expect(teamSheet.getByText("暂无其他活跃成员可移交所有权。")).toBeVisible(),
    );
    expect(teamSheet.getByRole("button", { name: "转移所有权" })).toBeDisabled();
  });

  it("restores focus cleanly when closing Confirm and controlled ConfirmDialog inside DetailSheet", async () => {
    const user = await openAdmin("root", session.user, undefined, "/admin/teams?id=team");
    const teamSheet = within(await screen.findByRole("dialog", { name: "Engineering" }));

    // 1. <Confirm> (native AlertDialogTrigger): Cancel and Escape both restore focus
    const revokeBtn = teamSheet.getByRole("button", { name: "撤销邀请码" });
    await user.click(revokeBtn);
    const revokeAlert1 = within(await screen.findByRole("alertdialog"));
    await user.click(revokeAlert1.getByRole("button", { name: "取消" }));
    await waitFor(() => expect(revokeBtn).toHaveFocus());

    await user.click(revokeBtn);
    await screen.findByRole("alertdialog");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(revokeBtn).toHaveFocus());

    // 2. Controlled <ConfirmDialog> (Rotate invite): Cancel and Escape both restore focus
    const rotateBtn = teamSheet.getByRole("button", { name: "重新生成邀请码" });
    await user.click(rotateBtn);
    const rotateAlert1 = within(await screen.findByRole("alertdialog"));
    await user.click(rotateAlert1.getByRole("button", { name: "取消" }));
    await waitFor(() => expect(rotateBtn).toHaveFocus());

    await user.click(rotateBtn);
    await screen.findByRole("alertdialog");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(rotateBtn).toHaveFocus());
  });

  it("classifies disabled teams' invite status as Team disabled and filters them accurately", async () => {
    const matchMedia = window.matchMedia;
    vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
      ...matchMedia(query),
      matches: query === "(min-width: 1024px)",
    }));
    const base = snapshot("root");
    const disabledTeam: AdminTeam = {
      ...base.teams[0],
      id: "team-disabled",
      name: "Archived Ops",
      disabled: true,
      inviteRevoked: false,
      inviteExpiresAt: null,
      inviteLimit: -1,
    };
    const user = await openAdmin(
      "root",
      session.user,
      { ...base, teams: [base.teams[0], disabledTeam] },
      "/admin/teams",
    );

    // Filter invite status = 团队已禁用 -> only Archived Ops visible
    expect(screen.getByRole("combobox", { name: "状态" })).toHaveTextContent("全部状态");
    expect(screen.getByRole("combobox", { name: "邀请码状态" })).toHaveTextContent("全部邀请码");
    await user.click(screen.getByRole("combobox", { name: "邀请码状态" }));
    await user.click(await screen.findByRole("option", { name: "团队已禁用" }));
    expect(screen.getByRole("button", { name: "Archived Ops" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Engineering" })).toBeNull();

    // Open disabled team -> Invitations shows 团队已禁用 badge and explanatory note
    await user.click(screen.getByRole("button", { name: "Archived Ops" }));
    const sheet = within(await screen.findByRole("dialog", { name: "Archived Ops" }));
    expect(sheet.getByText("团队已禁用")).toBeVisible();
    expect(sheet.getByText(/该团队当前已禁用，所有邀请码均已暂停生效/)).toBeVisible();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Archived Ops" })).toBeNull());

    // Filter invite status = 正常 -> excludes disabled team
    await user.click(screen.getByRole("combobox", { name: "邀请码状态" }));
    await user.click(await screen.findByRole("option", { name: "正常" }));
    expect(screen.getByRole("button", { name: "Engineering" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Archived Ops" })).toBeNull();
    const status = screen.getByRole("combobox", { name: "状态" });
    await user.click(status);
    await user.click(screen.getByRole("option", { name: "正常" }));
    expect(status).toHaveTextContent("团队 · 正常");
    expect(screen.getByRole("combobox", { name: "邀请码状态" })).toHaveTextContent("邀请码 · 正常");
    await user.click(screen.getByRole("button", { name: "清除团队状态筛选" }));
    expect(status).toHaveFocus();
    expect(screen.getByText("匹配 1 条，共 2 条")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "清除邀请码状态筛选" }));
    expect(screen.getByText("共 2 个团队")).toBeVisible();
  });

  it("discards mobile team filter drafts and only applies confirmed selections", async () => {
    const base = snapshot("root");
    const revoked = { ...base.teams[0], id: "ops", name: "Operations", inviteRevoked: true };
    const user = await openAdmin("root", session.user, { ...base, teams: [...base.teams, revoked] }, "/admin/teams");
    const filters = await screen.findByRole("button", { name: "筛选" });
    await user.click(filters);
    await user.click(screen.getByRole("combobox", { name: "邀请码状态" }));
    await user.click(screen.getByRole("option", { name: "已撤销" }));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(filters).toHaveFocus());
    expect(screen.getByText("共 2 个团队")).toBeVisible();

    await user.click(filters);
    const invite = screen.getByRole("combobox", { name: "邀请码状态" });
    expect(invite).toHaveTextContent("全部邀请码");
    await user.click(invite);
    await user.click(screen.getByRole("option", { name: "已撤销" }));
    expect(screen.getByText("共 2 个团队")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "应用筛选" }));
    await waitFor(() => expect(filters).toHaveFocus());
    expect(screen.getByRole("button", { name: "Operations" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Engineering" })).toBeNull();
    await user.click(screen.getByRole("button", { name: /清除邀请码状态筛选/ }));
    expect(screen.getByText("共 2 个团队")).toBeVisible();
  });

  it("maintains WCAG AA contrast without opacity-60 on dependent settings and high-contrast notice counters", async () => {
    const user = await openAdmin("root", session.user, undefined, "/admin/settings");

    await user.click(await screen.findByRole("button", { name: "附件存储" }));
    await user.click(await screen.findByRole("switch", { name: "允许上传附件" }));
    expect(screen.getByText(/当前已暂停上传附件/)).toBeVisible();
    expect(document.querySelector(".opacity-60")).toBeNull();

    await user.click(await screen.findByRole("button", { name: "注册策略" }));
    await user.click(screen.getByRole("switch", { name: "审核新用户注册" }));
    expect(screen.getByText(/未开启注册审核/)).toBeVisible();
    expect(document.querySelector(".opacity-60")).toBeNull();

    // Notice character counter >= 1800 uses high-contrast semantic warning-text token, >= 2000 uses destructive
    await user.click(await screen.findByRole("button", { name: "系统公告" }));
    const bannerBox = screen.getByLabelText("工作区横幅") as HTMLTextAreaElement;
    await user.click(bannerBox);
    await user.paste("a".repeat(1850));
    const nearLimitCounter = screen.getByText("1850 / 2000");
    expect(nearLimitCounter).toHaveClass("text-warning-text");
    expect(nearLimitCounter).not.toHaveClass("text-warning");

    await user.paste("b".repeat(150));
    const atLimitCounter = screen.getByText("2000 / 2000");
    expect(atLimitCounter).toHaveClass("text-destructive");
  });

  it("supports multi-column sorting and 20-row (Users/Teams) & 25-row (Logs) pagination boundaries", async () => {
    const base = snapshot("root");
    const extraUsers: AdminUser[] = Array.from({ length: 21 }, (_, idx) => ({
      ...base.users[2],
      id: `u-${idx + 1}`,
      displayName: `User ${String(idx + 1).padStart(2, "0")}`,
      email: `user${idx + 1}@example.com`,
      createdAt: `2026-01-${String(Math.min(28, idx + 1)).padStart(2, "0")}T00:00:00Z`,
      bytes: idx === 0 ? 9_000_000 : idx * 1000,
    }));
    const extraTeams: AdminTeam[] = Array.from({ length: 21 }, (_, idx) => ({
      ...base.teams[0],
      id: `t-${idx + 1}`,
      name: `Team ${String(idx + 1).padStart(2, "0")}`,
      createdAt: `2026-01-${String(Math.min(28, idx + 1)).padStart(2, "0")}T00:00:00Z`,
      taskCount: idx === 0 ? 500 : idx,
      bytes: idx * 10_000,
    }));
    const extraLogs = Array.from({ length: 26 }, (_, idx) => ({
      at: `2026-01-02T${String(idx % 24).padStart(2, "0")}:00:00Z`,
      actorId: "me",
      action: "mail.test",
      target: `log-target-${idx + 1}@example.com`,
      detail: "",
    }));

    const user = await openAdmin(
      "root",
      session.user,
      { ...base, users: [base.users[0], ...extraUsers], teams: extraTeams, logs: extraLogs },
      "/admin/users",
    );

    // Users: 22 total -> page 1 of 2 (20 rows)
    expect(await screen.findByText("共 22 位用户")).toBeVisible();
    expect(screen.getByText("第 1 / 2 页")).toBeVisible();
    // Sort by storage_desc -> User 01 (9 MB) moves to page 1
    await user.click(screen.getByRole("combobox", { name: "排序方式" }));
    await user.click(await screen.findByRole("option", { name: "附件用量从高到低" }));
    expect(screen.getByRole("button", { name: /User 01/ })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "下一页" }));
    expect(await screen.findByText("第 2 / 2 页")).toBeVisible();
    expect(screen.getByText("共 22 位用户")).toBeVisible();

    // Teams: 21 total -> page 1 of 2 (20 rows)
    await user.click(screen.getByRole("button", { name: "团队" }));
    expect(await screen.findByText("共 21 个团队")).toBeVisible();
    expect(screen.getByText("第 1 / 2 页")).toBeVisible();
    await user.click(screen.getByRole("combobox", { name: "排序方式" }));
    await user.click(await screen.findByRole("option", { name: "任务数从高到低" }));
    expect(screen.getByRole("button", { name: "Team 01" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "下一页" }));
    expect(await screen.findByText("第 2 / 2 页")).toBeVisible();
    expect(screen.getByText("共 21 个团队")).toBeVisible();

    // Logs: 26 total -> page 1 of 2 (25 rows), page 2 has 26th log
    await user.click(screen.getByRole("button", { name: "操作日志" }));
    expect(await screen.findByText("共 26 条")).toBeVisible();
    expect(screen.getByText("第 1 / 2 页")).toBeVisible();
    expect(screen.queryByText("log-target-26@example.com")).toBeNull();
    await user.click(screen.getByRole("button", { name: "下一页" }));
    expect(await screen.findByText("第 2 / 2 页")).toBeVisible();
    expect(screen.getByText("共 26 条")).toBeVisible();
    expect(screen.getByText("log-target-26@example.com")).toBeVisible();
  });

  it("formats quoted/type-strict admin logs losslessly, handles mail.failed reset, and displays Peak 0 for all-zero trends", async () => {
    const tZh = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) =>
      translate("zh-CN", key, params);
    const tEn = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) =>
      translate("en", key, params);
    const helpersZh = {
      t: tZh,
      resolveName: (id: string) => (id === "u1" ? "Alice" : id),
      formatDate: (iso: string | null) => iso ?? "—",
    };
    const helpersEn = { ...helpersZh, t: tEn };

    // Important #7: accurate user.reset label & mail.failed "reset" detail
    expect(formatLogAction("user.reset", tZh).label).toBe("发起密码重置");
    expect(formatLogAction("user.reset", tEn).label).toBe("Password reset requested");
    expect(
      formatLogDetail(
        { at: "2026-01-01T00:00:00Z", actorId: "me", action: "mail.failed", target: "u1", detail: "reset" },
        helpersZh,
      ),
    ).toBe("密码重置邮件发送失败");
    expect(
      formatLogDetail(
        { at: "2026-01-01T00:00:00Z", actorId: "me", action: "mail.failed", target: "u1", detail: "reset" },
        helpersEn,
      ),
    ).toBe("Password reset email delivery failed");

    // Important #8: quote-aware & type-strict parsing
    expect(
      formatLogDetail(
        {
          at: "2026-01-01T00:00:00Z",
          actorId: "me",
          action: "settings",
          target: "NextTodo",
          detail: 'Banner "" → "hello · world → \\"true\\"" · Maintenance false → true',
        },
        helpersZh,
      ),
    ).toBe('工作区横幅: — → hello · world → "true" · 维护模式: 否 → 是');

    // Text fields never coerce literal "true"/"false"/"null"
    expect(
      formatLogDetail(
        {
          at: "2026-01-01T00:00:00Z",
          actorId: "me",
          action: "settings",
          target: "NextTodo",
          detail: 'Popup "true" → "null" · LoginNotice "false" → ""',
        },
        helpersZh,
      ),
    ).toBe("首次登录弹窗: true → null · 登录页公告: false → —");

    // Malformed legacy detail falls back safely without mangling
    const legacyRaw = "Banner hello · world → broken · Maintenance false → true";
    expect(
      formatLogDetail(
        { at: "2026-01-01T00:00:00Z", actorId: "me", action: "settings", target: "NextTodo", detail: legacyRaw },
        helpersZh,
      ),
    ).toBe(legacyRaw);

    const unclosedRaw = 'Banner "" → "unclosed';
    expect(
      formatLogDetail(
        { at: "2026-01-01T00:00:00Z", actorId: "me", action: "settings", target: "NextTodo", detail: unclosedRaw },
        helpersZh,
      ),
    ).toBe(unclosedRaw);

    // Nit #2 & Nit #4: all-zero trend chart shows Peak 0 and segmented controls have zero dangling aria-controls
    const base = snapshot("root");
    const zeroTrendSnap: AdminSnapshot = {
      ...base,
      trend: [
        { date: "2026-01-01", users: 0, tasks: 0 },
        { date: "2026-01-02", users: 0, tasks: 0 },
      ],
    };
    const user = await openAdmin("root", session.user, zeroTrendSnap, "/admin");
    expect(screen.getAllByText("峰值 0")).toHaveLength(2);
    expect(document.querySelectorAll("[aria-controls]")).toHaveLength(0);

    // Applications radiogroup also has zero dangling aria-controls
    await user.click(screen.getByRole("button", { name: /注册审核/ }));
    expect(screen.getByRole("radiogroup", { name: "审核记录" })).toBeVisible();
    const pendingRadio = screen.getByRole("radio", { name: /待审核/ });
    expect(pendingRadio).toHaveAttribute("aria-checked", "true");
    expect(pendingRadio).not.toHaveAttribute("aria-controls");
    expect(pendingRadio).toHaveAccessibleName("待审核 1");
    await user.click(pendingRadio);
    await user.keyboard("{ArrowRight}");
    const approved = screen.getByRole("radio", { name: "已通过 0", checked: true });
    expect(approved).toHaveFocus();
    expect(pendingRadio.tabIndex).toBe(-1);
    expect(approved.tabIndex).toBe(0);
  });

  it("handles clean DetailSheet history, invalid ?id= cleanup, and one-shot Logs filter jump without resurrecting old filters", async () => {
    // 1. Invalid ?id= is cleared via replaceState once data loads
    const user = await openAdmin("root", session.user, undefined, "/admin/users?id=nonexistent");
    await waitFor(() => expect(window.location.search).toBe(""));
    expect(window.location.pathname).toBe("/admin/users");

    // 2. Opening DetailSheet from list and closing via Escape calls history.back (no duplicate /admin/users entry)
    const backSpy = vi.spyOn(window.history, "back");
    await user.click(screen.getByRole("button", { name: /Chen chen@example.com/ }));
    expect(window.location.search).toBe("?id=member");
    expect(await screen.findByRole("dialog", { name: "Chen" })).toBeVisible();

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Chen" })).toBeNull());
    expect(backSpy).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe("");
    backSpy.mockRestore();

    // 3. One-shot Logs filter jump does NOT resurrect when leaving Logs and clicking Logs in sidebar
    await user.click(screen.getByRole("button", { name: /Chen chen@example.com/ }));
    const chenSheet = within(await screen.findByRole("dialog", { name: "Chen" }));
    await user.click(chenSheet.getByRole("button", { name: "查看全部日志" }));
    expect(window.location.pathname).toBe("/admin/logs");
    expect(screen.getByRole("searchbox", { name: "搜索操作、对象、操作人或详情" })).toHaveValue(
      "chen@example.com",
    );

    await user.click(screen.getByRole("button", { name: "概览" }));
    await screen.findByText("1 份申请等待审核");
    await user.click(screen.getByRole("button", { name: "操作日志" }));
    expect(screen.getByRole("searchbox", { name: "搜索操作、对象、操作人或详情" })).toHaveValue("");
  });

  it("closes a deep-linked DetailSheet with replaceState rather than history.back", async () => {
    const user = await openAdmin("root", session.user, undefined, "/admin/users?id=member");
    expect(await screen.findByRole("dialog", { name: "Chen" })).toBeVisible();
    const backSpy = vi.spyOn(window.history, "back");
    const replaceSpy = vi.spyOn(window.history, "replaceState");

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Chen" })).toBeNull());
    expect(backSpy).not.toHaveBeenCalled();
    expect(replaceSpy).toHaveBeenCalledWith(expect.anything(), "", "/admin/users");
    expect(window.location.search).toBe("");
  });

  it("prevents stale in-flight GET from resurrecting snapshot after 403 mutation and stops follow-up GET after 403 load", async () => {
    const user = userEvent.setup();
    const base = snapshot("root");
    const mailSnap: AdminSnapshot = {
      ...base,
      diagnostics: { ...base.diagnostics, mailConfigured: true },
    };

    // 1a. In-flight GET /api/admin + testMail returns 403 ADMIN_REQUIRED -> later GET resolution must NOT resurrect snapshot
    window.history.replaceState(null, "", "/admin/diagnostics");
    vi.spyOn(api.auth, "me").mockResolvedValue({ ...session, adminRole: "root" });
    const delayedRefreshGet = createDeferred<AdminSnapshot>();
    const testMail403 = createDeferred<void>();
    vi.spyOn(api.admin, "load")
      .mockResolvedValueOnce(mailSnap)
      .mockReturnValueOnce(delayedRefreshGet.promise);
    vi.spyOn(api.admin, "testMail").mockReturnValueOnce(testMail403.promise);

    const first = render(<App />);
    await user.click(await screen.findByRole("button", { name: "发送测试邮件" }));
    await user.click(screen.getByRole("button", { name: "刷新" }));

    await act(async () => {
      testMail403.reject(new ApiError(403, "ADMIN_REQUIRED", "Revoked"));
    });
    expect(await screen.findByText("无权访问系统管理")).toBeVisible();

    // Earlier in-flight GET resolves later (even ignoring AbortSignal)
    await act(async () => {
      delayedRefreshGet.resolve(mailSnap);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(screen.getByText("无权访问系统管理")).toBeVisible();
    expect(screen.queryByRole("button", { name: "发送测试邮件" })).toBeNull();
    first.unmount();

    // 1b. In-flight background GET + save returns 403 MAINTENANCE -> later GET resolution must NOT resurrect snapshot
    vi.restoreAllMocks();
    window.history.replaceState(null, "", "/admin/diagnostics");
    vi.spyOn(api.auth, "me").mockResolvedValue({ ...session, adminRole: "root" });
    const delayedBgGet = createDeferred<AdminSnapshot>();
    const save403 = createDeferred<void>();
    vi.spyOn(api.admin, "load")
      .mockResolvedValueOnce(mailSnap)
      .mockReturnValueOnce(delayedBgGet.promise);
    vi.spyOn(api.admin, "testMail").mockResolvedValueOnce(undefined);
    vi.spyOn(api.admin, "save").mockReturnValueOnce(save403.promise);

    const second = render(<App />);
    await user.click(await screen.findByRole("button", { name: "发送测试邮件" }));
    await waitFor(() => expect(api.admin.load).toHaveBeenCalledTimes(2));

    await user.click(screen.getByRole("button", { name: "系统设置" }));
    await user.click(await screen.findByRole("switch", { name: "审核新用户注册" }));
    await user.click(screen.getByRole("button", { name: "保存" }));

    await act(async () => {
      save403.reject(new ApiError(403, "MAINTENANCE", "系统维护中"));
    });
    const maintenanceCard = await screen.findByRole("alert");
    expect(maintenanceCard).toHaveTextContent("系统维护中");

    await act(async () => {
      delayedBgGet.resolve(mailSnap);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(screen.getByRole("alert")).toHaveTextContent("系统维护中");
    expect(screen.queryByRole("switch", { name: "审核新用户注册" })).toBeNull();
    second.unmount();

    // 2. testMail in flight + GET /api/admin returns 403 ADMIN_REQUIRED -> delayed testMail completes -> NO follow-up GET
    vi.restoreAllMocks();
    window.history.replaceState(null, "", "/admin/diagnostics");
    vi.spyOn(api.auth, "me").mockResolvedValue({ ...session, adminRole: "root" });
    const loadSpy = vi
      .spyOn(api.admin, "load")
      .mockResolvedValueOnce(mailSnap)
      .mockRejectedValueOnce(new ApiError(403, "ADMIN_REQUIRED", "Revoked"));
    const delayedTestMail = createDeferred<void>();
    vi.spyOn(api.admin, "testMail").mockReturnValueOnce(delayedTestMail.promise);

    render(<App />);
    await user.click(await screen.findByRole("button", { name: "发送测试邮件" }));
    await user.click(screen.getByRole("button", { name: "刷新" }));
    expect(await screen.findByText("无权访问系统管理")).toBeVisible();
    expect(loadSpy).toHaveBeenCalledTimes(2);

    await act(async () => {
      delayedTestMail.resolve(undefined);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(loadSpy).toHaveBeenCalledTimes(2);
    expect(screen.getByText("无权访问系统管理")).toBeVisible();
  });

  it("isolates inviteCodeInput and remounts WorkspaceShell across account switches sharing a workspace ID", async () => {
    const user = userEvent.setup();

    // 1. No-workspace Admin A enters inviteCodeInput -> visits /admin -> returns as no-workspace Account B -> input cleared
    window.history.replaceState(null, "", "/");
    vi.spyOn(api.auth, "me")
      .mockResolvedValueOnce({ ...session, adminRole: "root", workspaces: [] })
      .mockResolvedValueOnce({
        ...session,
        adminRole: "none",
        user: {
          ...session.user,
          id: "account-b",
          displayName: "Account B",
          email: "b@example.com",
        },
        workspaces: [],
      });
    vi.spyOn(api.admin, "load").mockResolvedValue(snapshot("root"));

    const first = render(<App />);
    const inviteInput = await screen.findByLabelText("通过邀请码加入");
    await user.type(inviteInput, "SECRET99");
    expect(inviteInput).toHaveValue("SECRET99");

    await user.click(screen.getByRole("link", { name: "系统管理" }));
    await screen.findByText("1 份申请等待审核");
    await user.click(screen.getByRole("link", { name: "返回工作区" }));

    await waitFor(() => expect(screen.queryByRole("link", { name: "系统管理" })).toBeNull());
    expect(screen.getByLabelText("通过邀请码加入")).toHaveValue("");
    first.unmount();

    // 2. Two accounts sharing the SAME workspace ID switch on /admin exit -> WorkspaceShell remounts cleanly
    vi.restoreAllMocks();
    window.history.replaceState(null, "", "/admin");
    const sharedWorkspace: WorkspaceSummaryDto = {
      id: "shared-ws",
      name: "Shared Team",
      role: "admin",
      inviteCode: "SHARED01",
      memberCount: 2,
      createdAt: "2026-01-01T00:00:00Z",
    };
    const exitMeDeferred = createDeferred<AuthResponse>();
    vi.spyOn(api.auth, "me")
      .mockResolvedValueOnce({
        ...session,
        adminRole: "root",
        workspaces: [sharedWorkspace],
      })
      .mockReturnValueOnce(exitMeDeferred.promise);
    vi.spyOn(api.admin, "load").mockResolvedValue(snapshot("root"));
    vi.spyOn(api.members, "list").mockResolvedValue({ items: [] });
    vi.spyOn(api.projects, "list").mockResolvedValue({ items: [] });
    vi.spyOn(api.tags, "list").mockResolvedValue({ items: [] });
    vi.spyOn(api.summary, "get").mockResolvedValue({
      inboxCount: 0,
      todayCount: 0,
      upcomingCount: 0,
      allOpenCount: 0,
      completedCount: 0,
      overdueCount: 0,
      unreadNotificationCount: 0,
    });
    vi.spyOn(api.tasks, "list").mockResolvedValue({ items: [] });
    vi.spyOn(api.notifications, "list").mockResolvedValue({ items: [], unreadCount: 0 });

    render(<App />);
    await screen.findByText("1 份申请等待审核");
    await user.click(screen.getByRole("link", { name: "返回工作区" }));

    // Account A is briefly shown in shared-ws before silent /auth/me switches to Account B;
    // dirty local UI state inside WorkspaceShell (QuickAdd input)
    const quickAdd = await screen.findByPlaceholderText(/添加今天要完成的任务|添加任务/);
    await user.type(quickAdd, "Account A draft");
    expect(quickAdd).toHaveValue("Account A draft");

    // Silent /auth/me resolves with Account B sharing the exact same workspace ID "shared-ws"
    await act(async () => {
      exitMeDeferred.resolve({
        ...session,
        adminRole: "none",
        user: {
          ...session.user,
          id: "account-b",
          displayName: "Account B",
          email: "b@example.com",
        },
        workspaces: [{ ...sharedWorkspace, role: "member" }],
      });
    });

    await waitFor(() =>
      expect(screen.getByPlaceholderText(/添加今天要完成的任务|添加任务/)).toHaveValue(""),
    );
  });

  it("clears busy cleanly when testMail background reload supersedes an active manual Refresh", async () => {
    const base = snapshot("root");
    const mailSnap: AdminSnapshot = {
      ...base,
      diagnostics: { ...base.diagnostics, mailConfigured: true },
    };
    const testMailDeferred = createDeferred<void>();
    const manualRefreshDeferred = createDeferred<AdminSnapshot>();
    const bgReloadDeferred = createDeferred<AdminSnapshot>();

    window.history.replaceState(null, "", "/admin/diagnostics");
    vi.spyOn(api.auth, "me").mockResolvedValue({ ...session, adminRole: "root" });
    const loadSpy = vi
      .spyOn(api.admin, "load")
      .mockResolvedValueOnce(mailSnap)
      .mockReturnValueOnce(manualRefreshDeferred.promise)
      .mockReturnValueOnce(bgReloadDeferred.promise);
    vi.spyOn(api.admin, "testMail").mockReturnValueOnce(testMailDeferred.promise);

    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole("button", { name: "发送测试邮件" }));
    const refreshBtn = screen.getByRole("button", { name: "刷新" });
    await user.click(refreshBtn);
    expect(refreshBtn).toBeDisabled();
    expect(loadSpy).toHaveBeenCalledTimes(2);

    // testMail finishes while manual Refresh is still in flight -> starts background reload (#3) & aborts #2
    await act(async () => {
      testMailDeferred.resolve(undefined);
    });
    await waitFor(() => expect(loadSpy).toHaveBeenCalledTimes(3));

    // Reject aborted manual Refresh (#2) and resolve background reload (#3)
    await act(async () => {
      manualRefreshDeferred.reject(new DOMException("Aborted", "AbortError"));
      bgReloadDeferred.resolve(mailSnap);
    });

    // busy MUST clear so Refresh is enabled and sidebar navigation works
    await waitFor(() => expect(refreshBtn).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "系统设置" }));
    expect(window.location.pathname).toBe("/admin/settings");
    expect(await screen.findByRole("switch", { name: "审核新用户注册" })).toBeVisible();
  });

  it("keeps contiguous history indices across Personal Settings and guards multi-step history.go(-3) back to Workspace", async () => {
    const sharedWorkspace: WorkspaceSummaryDto = {
      id: "ws-history",
      name: "History Team",
      role: "admin",
      inviteCode: "HIST0001",
      memberCount: 1,
      createdAt: "2026-01-01T00:00:00Z",
    };

    window.history.replaceState(null, "", "/");
    vi.spyOn(api.auth, "me").mockResolvedValue({
      ...session,
      adminRole: "root",
      workspaces: [sharedWorkspace],
    });
    vi.spyOn(api.admin, "load").mockResolvedValue(snapshot("root"));
    vi.spyOn(api.members, "list").mockResolvedValue({ items: [] });
    vi.spyOn(api.projects, "list").mockResolvedValue({ items: [] });
    vi.spyOn(api.tags, "list").mockResolvedValue({ items: [] });
    vi.spyOn(api.summary, "get").mockResolvedValue({
      inboxCount: 0,
      todayCount: 0,
      upcomingCount: 0,
      allOpenCount: 0,
      completedCount: 0,
      overdueCount: 0,
      unreadNotificationCount: 0,
    });
    vi.spyOn(api.tasks, "list").mockResolvedValue({ items: [] });
    vi.spyOn(api.notifications, "list").mockResolvedValue({ items: [], unreadCount: 0 });

    const user = userEvent.setup();
    render(<App />);

    // 1. Initial Workspace (/) -> open Personal Settings (#/settings -> replaceState to #/settings/appearance)
    await user.click(await screen.findByRole("button", { name: /^打开账户菜单（/ }));
    await user.click(screen.getByRole("menuitem", { name: "设置" }));
    await screen.findByRole("heading", { name: "设置" });
    expect(window.location.hash).toBe("#/settings");
    await user.click(screen.getByRole("button", { name: "外观与语言" }));
    expect(window.location.hash).toBe("#/settings/appearance");

    // 2. Navigate from Personal Settings -> /admin -> /admin/settings
    await user.click(screen.getByRole("button", { name: /^打开账户菜单（/ }));
    await user.click(screen.getByRole("menuitem", { name: "系统管理" }));
    await screen.findByText("1 份申请等待审核");
    expect(window.location.pathname).toBe("/admin");

    await user.click(screen.getByRole("button", { name: "系统设置" }));
    expect(window.location.pathname).toBe("/admin/settings");
    const reviewSwitch = await screen.findByRole("switch", { name: "审核新用户注册" });
    await user.click(reviewSwitch);
    expect(reviewSwitch).not.toBeChecked();

    // 3. Jump back 3 entries (/admin/settings -> /admin -> /#/settings/appearance -> /) -> Cancel keeps URL & draft intact
    act(() => {
      window.history.go(-3);
    });
    const alert1 = within(await screen.findByRole("alertdialog"));
    expect(alert1.getByText("放弃未保存的更改？")).toBeVisible();
    await waitFor(() => expect(window.location.pathname).toBe("/admin/settings"));
    expect(window.location.hash).toBe("");
    await user.click(alert1.getByRole("button", { name: "取消" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(window.location.pathname).toBe("/admin/settings");
    expect(reviewSwitch).not.toBeChecked();

    // 4. Jump back 3 entries again -> Confirm navigates cleanly back to initial Workspace (/)
    act(() => {
      window.history.go(-3);
    });
    const alert2 = within(await screen.findByRole("alertdialog"));
    await user.click(alert2.getByRole("button", { name: "放弃更改" }));
    await waitFor(() => {
      expect(window.location.pathname).toBe("/");
      expect(window.location.hash).toBe("");
    });
    expect(await screen.findByPlaceholderText(/添加今天要完成的任务|添加任务/)).toBeVisible();
    expect(screen.queryByRole("heading", { name: "设置" })).toBeNull();

    // 5. Re-enter /admin/settings (dirty) and verify an unexpected popstate while restore is pending is NOT blindly dropped
    await user.click(screen.getByRole("button", { name: /^打开账户菜单（/ }));
    await user.click(screen.getByRole("menuitem", { name: "系统管理" }));
    await screen.findByText("1 份申请等待审核");
    await user.click(screen.getByRole("button", { name: "系统设置" }));
    const reviewSwitchAgain = await screen.findByRole("switch", { name: "审核新用户注册" });
    await user.click(reviewSwitchAgain);
    const goSpy = vi.spyOn(window.history, "go").mockImplementationOnce(() => {});
    act(() => {
      window.history.back();
    });
    const pendingAlert = within(await screen.findByRole("alertdialog"));
    expect(goSpy).toHaveBeenCalledWith(1);
    goSpy.mockRestore();
    await user.click(pendingAlert.getByRole("button", { name: "取消" }));
    // Dispatch an unexpected popstate that does NOT match expectedUrl (/admin/settings) -> must be guarded, not dropped
    act(() => {
      window.history.pushState(null, "", "/admin/logs");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    const unexpectedAlert = within(await screen.findByRole("alertdialog"));
    expect(window.location.pathname).toBe("/admin/settings");
    await user.click(unexpectedAlert.getByRole("button", { name: "放弃更改" }));
    await waitFor(() => expect(window.location.pathname).toBe("/admin/logs"));
  });

  it("resets AdminSettings draft on discard so a failed logout does not disarm the leave guard", async () => {
    const logoutSpy = vi
      .spyOn(api.auth, "logout")
      .mockRejectedValueOnce(new ApiError(502, "HTTP_502", "Bad Gateway"));
    const user = await openAdmin("root", session.user, undefined, "/admin/settings");

    const reviewSwitch = await screen.findByRole("switch", { name: "审核新用户注册" });
    expect(reviewSwitch).toBeChecked();
    await user.click(reviewSwitch);
    expect(reviewSwitch).not.toBeChecked();
    expect(screen.getByText("有 1 项未保存更改")).toBeVisible();

    // Sign Out -> Confirm discard -> logout fails (502)
    await selectAdminSignOut(user);
    const discardDialog = within(await screen.findByRole("alertdialog"));
    await user.click(discardDialog.getByRole("button", { name: "放弃更改" }));

    await waitFor(() => expect(logoutSpy).toHaveBeenCalledTimes(1));
    // Draft must be cleanly reset to saved baseline (reviewRequired: true)
    await waitFor(() => expect(reviewSwitch).toBeChecked());
    expect(screen.queryByRole("button", { name: "保存" })).toBeNull();

    // Edit again and attempt navigation -> discard AlertDialog MUST still trigger
    await user.click(reviewSwitch);
    expect(reviewSwitch).not.toBeChecked();
    await user.click(screen.getByRole("button", { name: "概览" }));
    const navAlert = within(await screen.findByRole("alertdialog"));
    expect(navAlert.getByText("放弃未保存的更改？")).toBeVisible();
  });

  it("preserves literal null in legacy unquoted notice logs while treating quoted empty string as dash", () => {
    const tZh = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) =>
      translate("zh-CN", key, params);
    const helpersZh = {
      t: tZh,
      resolveName: (id: string) => id,
      formatDate: (iso: string | null) => iso ?? "—",
    };

    expect(
      formatLogDetail(
        {
          at: "2026-01-01T00:00:00Z",
          actorId: "me",
          action: "settings",
          target: "NextTodo",
          detail: "Banner hello → null",
        },
        helpersZh,
      ),
    ).toBe("工作区横幅: hello → null");

    expect(
      formatLogDetail(
        {
          at: "2026-01-01T00:00:00Z",
          actorId: "me",
          action: "settings",
          target: "NextTodo",
          detail: 'Banner "" → "null"',
        },
        helpersZh,
      ),
    ).toBe("工作区横幅: — → null");
  });

  it("preserves DetailSheet list-origin in history.state across browser Back and Forward", async () => {
    const user = await openAdmin("root", session.user, undefined, "/admin/users");

    await user.click(await screen.findByRole("button", { name: /Chen chen@example.com/ }));
    expect(await screen.findByRole("dialog", { name: "Chen" })).toBeVisible();
    expect(window.location.search).toBe("?id=member");

    // Browser Back closes sheet to /admin/users
    act(() => {
      window.history.back();
    });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Chen" })).toBeNull());
    expect(window.location.pathname).toBe("/admin/users");
    expect(window.location.search).toBe("");

    // Browser Forward reopens sheet with list-origin preserved in history.state
    act(() => {
      window.history.forward();
    });
    expect(await screen.findByRole("dialog", { name: "Chen" })).toBeVisible();
    expect(window.location.search).toBe("?id=member");

    // Closing sheet uses history.back() instead of replaceState (no duplicate adjacent list entry)
    const backSpy = vi.spyOn(window.history, "back");
    const replaceSpy = vi.spyOn(window.history, "replaceState");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Chen" })).toBeNull());
    expect(backSpy).toHaveBeenCalledTimes(1);
    expect(replaceSpy).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe("/admin/users");
    expect(window.location.search).toBe("");
  });

  it("ignores delayed starter workspace create/join responses after silent /admin exit switches accounts (B1)", async () => {
    const user = userEvent.setup();
    const createWsDeferred = createDeferred<WorkspaceSummaryDto>();
    const joinWsDeferred = createDeferred<WorkspaceSummaryDto>();
    const accountB: AuthResponse = {
      ...session,
      adminRole: "none",
      createLimit: 3,
      createdCount: 0,
      user: {
        ...session.user,
        id: "account-b",
        displayName: "Account B",
        email: "b@example.com",
      },
      workspaces: [],
    };

    // 1. Delayed create from Admin A must NOT pollute Account B
    window.history.replaceState(null, "", "/");
    vi.spyOn(api.auth, "me")
      .mockResolvedValueOnce({ ...session, adminRole: "root", createLimit: 3, createdCount: 0, workspaces: [] })
      .mockResolvedValueOnce(accountB);
    vi.spyOn(api.admin, "load").mockResolvedValue(snapshot("root"));
    vi.spyOn(api.workspaces, "create").mockReturnValueOnce(createWsDeferred.promise);

    const first = render(<App />);
    await user.click(await screen.findByRole("button", { name: "创建工作区" }));
    await user.click(screen.getByRole("link", { name: "系统管理" }));
    await screen.findByText("1 份申请等待审核");
    await user.click(screen.getByRole("link", { name: "返回工作区" }));

    await waitFor(() => expect(screen.queryByRole("link", { name: "系统管理" })).toBeNull());
    expect(screen.getByRole("heading", { name: "暂无工作区" })).toBeVisible();
    expect(screen.getByRole("button", { name: "创建工作区" })).toBeEnabled();

    await act(async () => {
      createWsDeferred.resolve({
        id: "ws-from-a",
        name: "Admin A Secret Workspace",
        inviteCode: "SECRETAA",
        role: "admin",
        memberCount: 1,
        createdAt: "2026-01-01T00:00:00Z",
      });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(screen.getByRole("heading", { name: "暂无工作区" })).toBeVisible();
    expect(screen.queryByText("Admin A Secret Workspace")).toBeNull();
    expect(screen.getByText(/已创建团队 0 \/ 3/)).toBeVisible();
    first.unmount();

    // 2. Delayed join from Admin A must NOT pollute Account B
    vi.restoreAllMocks();
    window.history.replaceState(null, "", "/");
    vi.spyOn(api.auth, "me")
      .mockResolvedValueOnce({ ...session, adminRole: "root", createLimit: 3, createdCount: 0, workspaces: [] })
      .mockResolvedValueOnce(accountB);
    vi.spyOn(api.admin, "load").mockResolvedValue(snapshot("root"));
    vi.spyOn(api.workspaces, "join").mockReturnValueOnce(joinWsDeferred.promise);

    render(<App />);
    const inviteInput = await screen.findByLabelText("通过邀请码加入");
    await user.type(inviteInput, "JOIN1234");
    await user.click(screen.getByRole("button", { name: "加入" }));
    await user.click(screen.getByRole("link", { name: "系统管理" }));
    await screen.findByText("1 份申请等待审核");
    await user.click(screen.getByRole("link", { name: "返回工作区" }));

    await waitFor(() => expect(screen.queryByRole("link", { name: "系统管理" })).toBeNull());
    expect(screen.getByLabelText("通过邀请码加入")).toHaveValue("");

    await act(async () => {
      joinWsDeferred.resolve({
        id: "ws-joined-by-a",
        name: "Joined By A",
        inviteCode: "JOINEDAA",
        role: "member",
        memberCount: 2,
        createdAt: "2026-01-01T00:00:00Z",
      });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(screen.getByRole("heading", { name: "暂无工作区" })).toBeVisible();
    expect(screen.queryByText("Joined By A")).toBeNull();
  });

  it("invalidates stale silent /auth/me refresh when user creates a workspace after exiting /admin (I1)", async () => {
    const user = userEvent.setup();
    const staleMeDeferred = createDeferred<AuthResponse>();
    const createdWorkspace: WorkspaceSummaryDto = {
      id: "ws-newly-created",
      name: "Fresh Team",
      inviteCode: "FRESH001",
      role: "admin",
      memberCount: 1,
      createdAt: "2026-01-01T00:00:00Z",
    };

    window.history.replaceState(null, "", "/admin");
    vi.spyOn(api.auth, "me")
      .mockResolvedValueOnce({ ...session, adminRole: "root", createLimit: 3, createdCount: 0, workspaces: [] })
      .mockReturnValueOnce(staleMeDeferred.promise);
    vi.spyOn(api.admin, "load").mockResolvedValue(snapshot("root"));
    vi.spyOn(api.workspaces, "create").mockResolvedValueOnce(createdWorkspace);
    vi.spyOn(api.members, "list").mockResolvedValue({ items: [] });
    vi.spyOn(api.projects, "list").mockResolvedValue({ items: [] });
    vi.spyOn(api.tags, "list").mockResolvedValue({ items: [] });
    vi.spyOn(api.summary, "get").mockResolvedValue({
      inboxCount: 0,
      todayCount: 0,
      upcomingCount: 0,
      allOpenCount: 0,
      completedCount: 0,
      overdueCount: 0,
      unreadNotificationCount: 0,
    });
    vi.spyOn(api.tasks, "list").mockResolvedValue({ items: [] });
    vi.spyOn(api.notifications, "list").mockResolvedValue({ items: [], unreadCount: 0 });

    render(<App />);
    await screen.findByText("1 份申请等待审核");
    await user.click(screen.getByRole("link", { name: "返回工作区" }));

    // Create a new workspace while the silent /auth/me from /admin exit is still pending
    await user.click(await screen.findByRole("button", { name: "创建工作区" }));
    expect(await screen.findByText("Fresh Team")).toBeVisible();

    // Now the older /auth/me resolves with stale empty workspaces -> MUST NOT wipe the newly created workspace
    await act(async () => {
      staleMeDeferred.resolve({
        ...session,
        adminRole: "root",
        createLimit: 3,
        createdCount: 0,
        workspaces: [],
      });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(screen.getByText("Fresh Team")).toBeVisible();
    expect(screen.queryByRole("heading", { name: "暂无工作区" })).toBeNull();
  });

  it("marks list-origin in history.state when opening a DetailSheet from same-section sidebar search (N1)", async () => {
    const user = await openAdmin("root", session.user, undefined, "/admin/users");

    const nav = screen.getByRole("navigation", { name: "系统管理" });
    const quickSearch = await screen.findByRole("searchbox", { name: "搜索用户或团队" });
    await user.type(quickSearch, "Chen");
    await user.click(within(nav).getByRole("button", { name: /Chen/ }));
    expect(await screen.findByRole("dialog", { name: "Chen" })).toBeVisible();
    expect(window.location.pathname).toBe("/admin/users");
    expect(window.location.search).toBe("?id=member");

    // Back -> Forward -> Close must use history.back() without creating duplicate /admin/users entries
    act(() => {
      window.history.back();
    });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Chen" })).toBeNull());

    act(() => {
      window.history.forward();
    });
    expect(await screen.findByRole("dialog", { name: "Chen" })).toBeVisible();

    const backSpy = vi.spyOn(window.history, "back");
    const replaceSpy = vi.spyOn(window.history, "replaceState");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Chen" })).toBeNull());
    expect(backSpy).toHaveBeenCalledTimes(1);
    expect(replaceSpy).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe("/admin/users");
    expect(window.location.search).toBe("");
    backSpy.mockRestore();
    replaceSpy.mockRestore();

    // Same check on Teams section via sidebar quick search
    await user.click(within(nav).getByRole("button", { name: "团队" }));
    expect(window.location.pathname).toBe("/admin/teams");
    await user.type(quickSearch, "Engin");
    await user.click(within(nav).getByRole("button", { name: /Engineering/ }));
    expect(await screen.findByRole("dialog", { name: "Engineering" })).toBeVisible();
    expect(window.location.search).toBe("?id=team");

    act(() => {
      window.history.back();
    });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Engineering" })).toBeNull());
    act(() => {
      window.history.forward();
    });
    expect(await screen.findByRole("dialog", { name: "Engineering" })).toBeVisible();

    const teamBackSpy = vi.spyOn(window.history, "back");
    const teamReplaceSpy = vi.spyOn(window.history, "replaceState");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Engineering" })).toBeNull());
    expect(teamBackSpy).toHaveBeenCalledTimes(1);
    expect(teamReplaceSpy).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe("/admin/teams");
    expect(window.location.search).toBe("");
  });

  it("still applies cross-account silent /auth/me switch when Account A create/join resolves before /auth/me returns (Round 4 B1/I1)", async () => {
    const user = userEvent.setup();
    const accountB: AuthResponse = {
      ...session,
      adminRole: "none",
      createLimit: 3,
      createdCount: 0,
      user: {
        ...session.user,
        id: "account-b",
        displayName: "Account B",
        email: "b@example.com",
      },
      workspaces: [],
    };
    const mockWorkspaceApis = () => {
      vi.spyOn(api.members, "list").mockResolvedValue({ items: [] });
      vi.spyOn(api.projects, "list").mockResolvedValue({ items: [] });
      vi.spyOn(api.tags, "list").mockResolvedValue({ items: [] });
      vi.spyOn(api.summary, "get").mockResolvedValue({
        inboxCount: 0,
        todayCount: 0,
        upcomingCount: 0,
        allOpenCount: 0,
        completedCount: 0,
        overdueCount: 0,
        unreadNotificationCount: 0,
      });
      vi.spyOn(api.tasks, "list").mockResolvedValue({ items: [] });
      vi.spyOn(api.notifications, "list").mockResolvedValue({ items: [], unreadCount: 0 });
    };

    // 1. Account A exits /admin -> silent /auth/me (for Account B) pending -> Account A creates workspace FIRST -> /auth/me (B) resolves SECOND -> MUST switch to Account B
    window.history.replaceState(null, "", "/admin");
    const switchMeCreate = createDeferred<AuthResponse>();
    vi.spyOn(api.auth, "me")
      .mockResolvedValueOnce({ ...session, adminRole: "root", createLimit: 3, createdCount: 0, workspaces: [] })
      .mockReturnValueOnce(switchMeCreate.promise);
    vi.spyOn(api.admin, "load").mockResolvedValue(snapshot("root"));
    vi.spyOn(api.workspaces, "create").mockResolvedValueOnce({
      id: "ws-created-by-a",
      name: "Admin A Team",
      inviteCode: "TEAMAAAA",
      role: "admin",
      memberCount: 1,
      createdAt: "2026-01-01T00:00:00Z",
    });
    mockWorkspaceApis();

    const first = render(<App />);
    await screen.findByText("1 份申请等待审核");
    await user.click(screen.getByRole("link", { name: "返回工作区" }));
    await user.click(await screen.findByRole("button", { name: "创建工作区" }));
    expect(await screen.findByText("Admin A Team")).toBeVisible();

    // Now silent /auth/me returns Account B -> must NOT be dropped despite workspaceStateEpoch bump!
    await act(async () => {
      switchMeCreate.resolve(accountB);
    });
    expect(await screen.findByRole("heading", { name: "暂无工作区" })).toBeVisible();
    expect(screen.queryByText("Admin A Team")).toBeNull();
    expect(screen.queryByRole("link", { name: "系统管理" })).toBeNull();
    first.unmount();

    // 2. Same opposite-order check for join path
    vi.restoreAllMocks();
    window.history.replaceState(null, "", "/admin");
    const switchMeJoin = createDeferred<AuthResponse>();
    vi.spyOn(api.auth, "me")
      .mockResolvedValueOnce({ ...session, adminRole: "root", createLimit: 3, createdCount: 0, workspaces: [] })
      .mockReturnValueOnce(switchMeJoin.promise);
    vi.spyOn(api.admin, "load").mockResolvedValue(snapshot("root"));
    vi.spyOn(api.workspaces, "join").mockResolvedValueOnce({
      id: "ws-joined-by-a",
      name: "Admin A Joined Team",
      inviteCode: "JOINAAAA",
      role: "member",
      memberCount: 2,
      createdAt: "2026-01-01T00:00:00Z",
    });
    mockWorkspaceApis();

    render(<App />);
    await screen.findByText("1 份申请等待审核");
    await user.click(screen.getByRole("link", { name: "返回工作区" }));
    const inviteInput = await screen.findByLabelText("通过邀请码加入");
    await user.type(inviteInput, "JOINAAAA");
    await user.click(screen.getByRole("button", { name: "加入" }));
    expect(await screen.findByText("Admin A Joined Team")).toBeVisible();

    await act(async () => {
      switchMeJoin.resolve(accountB);
    });
    expect(await screen.findByRole("heading", { name: "暂无工作区" })).toBeVisible();
    expect(screen.queryByText("Admin A Joined Team")).toBeNull();
    expect(screen.queryByRole("link", { name: "系统管理" })).toBeNull();
  });

  it("does not double-increment createdCount when same-account /auth/me already includes the newly created workspace (Round 4 Important)", async () => {
    const user = userEvent.setup();
    const createWsDeferred = createDeferred<WorkspaceSummaryDto>();
    const exitMeDeferred = createDeferred<AuthResponse>();
    const createdWorkspace: WorkspaceSummaryDto = {
      id: "ws-once",
      name: "Single Created Team",
      inviteCode: "ONCE0001",
      role: "admin",
      memberCount: 1,
      createdAt: "2026-01-01T00:00:00Z",
    };

    window.history.replaceState(null, "", "/admin");
    vi.spyOn(api.auth, "me")
      .mockResolvedValueOnce({ ...session, adminRole: "root", createLimit: 3, createdCount: 0, workspaces: [] })
      .mockReturnValueOnce(exitMeDeferred.promise);
    vi.spyOn(api.admin, "load").mockResolvedValue(snapshot("root"));
    vi.spyOn(api.workspaces, "create").mockReturnValueOnce(createWsDeferred.promise);
    vi.spyOn(api.members, "list").mockResolvedValue({ items: [] });
    vi.spyOn(api.projects, "list").mockResolvedValue({ items: [] });
    vi.spyOn(api.tags, "list").mockResolvedValue({ items: [] });
    vi.spyOn(api.summary, "get").mockResolvedValue({
      inboxCount: 0,
      todayCount: 0,
      upcomingCount: 0,
      allOpenCount: 0,
      completedCount: 0,
      overdueCount: 0,
      unreadNotificationCount: 0,
    });
    vi.spyOn(api.tasks, "list").mockResolvedValue({ items: [] });
    vi.spyOn(api.notifications, "list").mockResolvedValue({ items: [], unreadCount: 0 });

    render(<App />);
    await screen.findByText("1 份申请等待审核");
    await user.click(screen.getByRole("link", { name: "返回工作区" }));

    // Click Create Workspace while silent /auth/me is still in flight
    await user.click(await screen.findByRole("button", { name: "创建工作区" }));

    // Silent /auth/me returns FIRST already reflecting createdWorkspace and createdCount: 1
    await act(async () => {
      exitMeDeferred.resolve({
        ...session,
        adminRole: "root",
        createLimit: 3,
        createdCount: 1,
        workspaces: [createdWorkspace],
      });
    });
    expect(await screen.findByText("Single Created Team")).toBeVisible();

    // Then the create response resolves SECOND -> must NOT increment createdCount to 2
    await act(async () => {
      createWsDeferred.resolve(createdWorkspace);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    // Open Team Settings -> Create Team tab to verify TeamUsage displays 1 / 3 (NOT 2 / 3)
    await user.click(screen.getByRole("button", { name: /Single Created Team/ }));
    await user.click(await screen.findByRole("menuitem", { name: "创建团队" }));
    expect(await screen.findByText("已创建团队 1 / 3")).toBeVisible();
  });

  it("aligns admin sidebar icons, glass hooks, semantic warning token, status badges, forced-colors focus, and dark-mode avatar fallbacks with workspace theming", async () => {
    const user = userEvent.setup();
    const baseData = snapshot("root");
    const dataWithEmptyAvatar: AdminSnapshot = {
      ...baseData,
      users: baseData.users.map((u) =>
        u.id === "member" ? { ...u, avatarColor: "" } : u,
      ),
    };

    window.history.replaceState(null, "", "/admin");
    vi.spyOn(api.auth, "me").mockResolvedValue({
      ...session,
      user: {
        ...session.user,
        avatarColor: "",
        themeMode: "dark",
        themePalette: "cloud",
        liquidGlassEnabled: true,
      },
    });
    vi.spyOn(api.admin, "load").mockResolvedValue(dataWithEmptyAvatar);

    const { container } = render(<App />);

    // 1. Overview review banner has warning glass hook, high-contrast warning-text CTA, and forced-colors focus
    const reviewBanner = await screen.findByRole("button", { name: /1 份申请等待审核/ });
    expect(reviewBanner).toHaveAttribute("data-glass-surface", "admin-warning-banner");
    expect(reviewBanner).toHaveClass("forced-colors:focus-visible:outline-2");
    expect(within(reviewBanner).getByText("查看")).toHaveClass("text-warning-text");

    // Interactive KPI card buttons & trend range radios keep forced-colors focus outlines
    const activeUsersKpi = screen.getByRole("button", { name: /活跃用户/ });
    expect(activeUsersKpi).toHaveClass("forced-colors:focus-visible:outline-2");
    const trendRadio = screen.getByRole("radio", { name: "近 30 天" });
    expect(trendRadio).toHaveClass("forced-colors:focus-visible:outline-2");

    // 2. Sidebar nav icons highlight active section with text-primary matching workspace Sidebar
    const desktopSidebar = container.querySelector('[data-sidebar-surface="desktop"]') as HTMLElement;
    const nav = within(desktopSidebar);
    const overviewBtn = nav.getByRole("button", { name: "概览" });
    expect(overviewBtn.querySelector("svg")).toHaveClass("text-muted-foreground", "group-aria-[current=page]:text-primary");

    // Footer user Avatar fallback also carries text-primary-foreground when avatarColor is empty
    const footerAvatar = desktopSidebar.querySelector(':scope > div:last-child span[aria-hidden="true"]');
    expect(footerAvatar).toHaveClass("text-primary-foreground");

    // 3. Sidebar quick search fallback Avatar carries text-primary-foreground for dark-mode contrast
    const quickSearch = nav.getByRole("searchbox", { name: "搜索用户或团队" });
    await user.type(quickSearch, "Chen");
    const quickSearchUserBtn = nav.getByRole("button", { name: /Chen/ });
    const fallbackAvatar = quickSearchUserBtn.querySelector('span[aria-hidden="true"]');
    expect(fallbackAvatar).toHaveClass("text-primary-foreground");
    await user.clear(quickSearch);

    // 4. Teams table header border/mobile sr-only, row-scoped StatusBadge bg-accent, and detail sheet fallback Avatar
    await user.click(nav.getByRole("button", { name: "团队" }));
    const teamBtn = await screen.findByRole("button", { name: /Engineering/ });
    const tableHead = teamBtn.closest("table")?.querySelector("thead");
    expect(tableHead).toHaveClass("border-b", "border-border", "max-md:sr-only");
    const teamRow = teamBtn.closest("tr") as HTMLElement;
    const statusBadge = teamRow.querySelector('[data-slot="badge"][data-variant="secondary"]');
    expect(statusBadge).not.toBeNull();
    expect(statusBadge).toHaveClass("bg-accent");
    expect(statusBadge).not.toHaveClass("bg-muted/80");

    await user.click(teamBtn);
    const teamDialog = await screen.findByRole("dialog", { name: "Engineering" });
    const memberChip = within(teamDialog).getByRole("button", { name: "Chen" });
    expect(memberChip.querySelector('span[aria-hidden="true"]')).toHaveClass("text-primary-foreground");
    await user.keyboard("{Escape}");

    // Review segmented pill radios also carry forced-colors focus outline
    await user.click(nav.getByRole("button", { name: /^注册审核/ }));
    const reviewTabRadio = await screen.findByRole("radio", { name: /待审核/ });
    expect(reviewTabRadio).toHaveClass("forced-colors:focus-visible:outline-2");

    // 5. Settings sticky subnav, maintenance danger card glass hook, and semantic warning text token
    await user.click(nav.getByRole("button", { name: "系统设置" }));
    const settingsSubnav = await screen.findByRole("navigation", { name: "设置分类导航" });
    expect(settingsSubnav).toHaveAttribute("data-glass-surface", "admin-subnav");
    expect(settingsSubnav.className).toContain("bg-background/80");
    expect(settingsSubnav.className).not.toMatch(/\bbg-background\b(?!\/)/);

    await user.click(await screen.findByRole("button", { name: "维护模式" }));
    const maintenanceCard = document.getElementById("settings-maintenance");
    expect(maintenanceCard).toHaveAttribute("data-glass-surface", "admin-warning-card");

    await user.click(await screen.findByRole("button", { name: "系统公告" }));
    const loginNotice = screen.getByLabelText("登录页公告");
    await user.click(loginNotice);
    await user.paste("a".repeat(1850));
    const counter = screen.getByText("1850 / 2000");
    expect(counter).toHaveClass("text-warning-text");
    expect(counter.className).not.toContain("amber-");
  });

  it("covers SMTP single label, Diagnostics centering, clean sign-out confirmation, quick-search '/' shortcut, DatePickers, and detail hero headers", async () => {
    const originalMatchMedia = window.matchMedia;
    vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
      ...originalMatchMedia(query),
      matches: query === "(min-width: 1024px)",
    }));
    const logoutSpy = vi.spyOn(api.auth, "logout").mockResolvedValue(undefined);
    vi.spyOn(api.auth, "config").mockResolvedValue({ registrationMode: "open" });
    const user = await openAdmin("root", session.user, snapshot("root"), "/admin/settings");

    // 1. SMTP has a single section action, displayed only while editing.
    await user.click(await screen.findByRole("button", { name: "邮件服务" }));
    expect(screen.queryByRole("button", { name: "保存" })).toBeNull();
    const host = screen.getByLabelText("SMTP 服务器");
    await user.type(host, "smtp.test");
    expect(screen.getByRole("button", { name: "保存" }).closest("#settings-smtp")).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "取消" }));
    expect(host).toHaveValue("");
    expect(screen.queryByRole("button", { name: "保存" })).toBeNull();

    // 2. Diagnostics root grid is centered with mx-auto
    await user.click(screen.getByRole("button", { name: "维护与诊断" }));
    const healthHeading = await screen.findByRole("heading", { name: "服务状态" });
    const diagnosticsGrid = healthHeading.closest(".grid");
    expect(diagnosticsGrid).toHaveClass("mx-auto", "max-w-4xl");

    // 3. UsersView uses DatePicker buttons (no native input[type="date"]), right-aligned numeric headers/mobile wrappers, and UserDetails hero header
    await user.click(screen.getByRole("button", { name: "用户" }));
    const registration = await screen.findByRole("button", { name: "注册日期" });
    await user.click(registration);
    const startPicker = await screen.findByRole("button", { name: "注册起始日期" });
    const endPicker = screen.getByRole("button", { name: "注册截止日期" });
    expect(startPicker).toBeVisible();
    expect(endPicker).toBeVisible();
    expect(document.querySelector('input[type="date"]')).toBeNull();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(registration).toHaveFocus());

    // Numeric cells wrap content in max-md:text-right so mobile stacked cards align numeric values right
    const chenRow = screen.getByRole("button", { name: /Chen chen@example.com/ }).closest("tr") as HTMLElement;
    const chenCells = chenRow.querySelectorAll("td");
    expect(chenCells[3].querySelector(".max-md\\:text-right")).not.toBeNull();
    expect(chenCells[4].querySelector(".max-md\\:text-right")).not.toBeNull();

    // "/" shortcut focuses quick search on desktop when not typing in an input, and respects consumed events
    const desktopSidebar = document.querySelector('[data-sidebar-surface="desktop"]') as HTMLElement;
    const quickSearch = within(desktopSidebar).getByRole("searchbox", { name: "搜索用户或团队" });
    expect(quickSearch).not.toHaveFocus();
    await user.keyboard("{Control>}k{/Control}");
    expect(quickSearch).toHaveFocus();
    await user.type(quickSearch, "Chen{Escape}");
    expect(quickSearch).toHaveValue("");
    await user.tab();
    const consumedSlash = new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true });
    consumedSlash.preventDefault();
    act(() => {
      window.dispatchEvent(consumedSlash);
    });
    expect(quickSearch).not.toHaveFocus();
    await user.keyboard("/");
    expect(quickSearch).toHaveFocus();

    // Typing "/" inside an active search input appends normally instead of being hijacked
    const userSearch = screen.getByRole("searchbox", { name: "搜索名称或邮箱" });
    await user.click(userSearch);
    await user.keyboard("/");
    expect(userSearch).toHaveValue("/");
    await user.clear(userSearch);

    // UserDetails hero summary header keeps long emails wrappable (break-all)
    await user.click(screen.getByRole("button", { name: /Chen chen@example.com/ }));
    const userDialog = await screen.findByRole("dialog", { name: "Chen" });
    const userHero = userDialog.querySelector('[data-detail-hero="user"]');
    expect(userHero).not.toBeNull();
    const heroEmail = within(userHero as HTMLElement).getByText("chen@example.com");
    expect(heroEmail).toBeVisible();
    expect(heroEmail).toHaveClass("break-all");
    expect(heroEmail).not.toHaveClass("truncate");

    // "/" shortcut is suppressed while a dialog is open
    await user.keyboard("/");
    expect(quickSearch).not.toHaveFocus();
    await user.keyboard("{Escape}");

    // 4. TeamDetails hero summary header
    await user.click(within(desktopSidebar).getByRole("button", { name: "团队" }));
    await user.click(await screen.findByRole("button", { name: /Engineering/ }));
    const teamDialog = await screen.findByRole("dialog", { name: "Engineering" });
    const teamHero = teamDialog.querySelector('[data-detail-hero="team"]');
    expect(teamHero).not.toBeNull();
    expect(within(teamHero as HTMLElement).getByText("Engineering")).toBeVisible();
    await user.keyboard("{Escape}");

    // 5. Clean-state sign-out opens ConfirmDialog; cancel keeps session, confirm logs out
    await selectAdminSignOut(user);
    const cancelAlert = within(await screen.findByRole("alertdialog"));
    expect(cancelAlert.getByText("确定退出当前管理会话吗？")).toBeVisible();
    await user.click(cancelAlert.getByRole("button", { name: "取消" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(logoutSpy).not.toHaveBeenCalled();

    await selectAdminSignOut(user);
    const confirmAlert = within(await screen.findByRole("alertdialog"));
    await user.click(confirmAlert.getByRole("button", { name: "退出登录" }));
    await waitFor(() => expect(logoutSpy).toHaveBeenCalledTimes(1));
  });

  it("clears individual desktop user filters without dropping the other selections", async () => {
    const matchMedia = window.matchMedia;
    vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
      ...matchMedia(query),
      matches: query === "(min-width: 1024px)",
    }));
    const user = await openAdmin("root", session.user, snapshot("root"), "/admin/users");
    const status = await screen.findByRole("combobox", { name: "状态" });
    const role = screen.getByRole("combobox", { name: "角色筛选" });
    expect(status).toHaveTextContent("全部状态");
    expect(role).toHaveTextContent("全部角色");
    await user.click(status);
    await user.click(screen.getByRole("option", { name: "正常" }));
    await user.click(role);
    await user.click(screen.getByRole("option", { name: "普通用户" }));
    expect(screen.getByText("匹配 1 条，共 3 条")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "清除状态筛选" }));
    expect(status).toHaveFocus();
    expect(role).toHaveTextContent("普通用户");
    expect(screen.getByText("匹配 2 条，共 3 条")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "清除系统角色筛选" }));
    expect(screen.getByText("共 3 位用户")).toBeVisible();
  });

  it("filters UsersView via DatePicker local-day selection, auto-clears inverted range, guards SMTP-only dirty sign-out, and suppresses '/' on mobile", async () => {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth();
    const baseSnap = snapshot("root");
    const datedSnap: AdminSnapshot = {
      ...baseSnap,
      users: baseSnap.users.map((item) => {
        if (item.id === "me") {
          return { ...item, createdAt: new Date(year, month, 1, 12, 0).toISOString() };
        }
        if (item.id === "pending") {
          return { ...item, createdAt: new Date(year, month, 5, 12, 0).toISOString() };
        }
        return { ...item, createdAt: new Date(year, month, 20, 12, 0).toISOString() };
      }),
    };

    // 1. Mobile viewport (< 1024px, drawer closed): "/" must NOT preventDefault or focus hidden desktop search
    const originalMatchMedia = window.matchMedia;
    vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
      ...originalMatchMedia(query),
      matches: false,
    }));
    const user = await openAdmin("root", session.user, datedSnap, "/admin/users");
    const desktopSidebar = document.querySelector('[data-sidebar-surface="desktop"]') as HTMLElement;
    const hiddenDesktopSearch = within(desktopSidebar).getByRole("searchbox", { name: "搜索用户或团队" });
    const slashEvent = new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true });
    act(() => {
      window.dispatchEvent(slashEvent);
    });
    expect(slashEvent.defaultPrevented).toBe(false);
    expect(hiddenDesktopSearch).not.toHaveFocus();

    // 2. DatePicker interaction: select start day 15 -> only Chen (day 20) remains
    const filters = screen.getByRole("button", { name: "筛选" });
    await user.click(filters);
    await user.click(screen.getByRole("combobox", { name: "状态" }));
    await user.click(screen.getByRole("option", { name: "待审核" }));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(filters).toHaveFocus());
    expect(screen.getByText("共 3 位用户")).toBeVisible();
    const applyFilters = async () => {
      await user.click(screen.getByRole("button", { name: "应用筛选" }));
      await waitFor(() => expect(filters).toHaveFocus());
    };
    await user.click(filters);
    await user.click(screen.getByRole("button", { name: "注册起始日期" }));
    const startPopover = within(await screen.findByRole("dialog", { name: "注册起始日期" }));
    await user.click(startPopover.getByRole("button", { name: new RegExp(`^${year}年${month + 1}月15日 `) }));
    expect(screen.getByText("共 3 位用户")).toBeVisible();
    await applyFilters();

    expect(screen.getByRole("button", { name: /Chen chen@example.com/ })).toBeVisible();
    expect(screen.queryByRole("button", { name: /Lin lin@example.com/ })).toBeNull();
    expect(screen.getByText("匹配 1 条，共 3 条")).toBeVisible();

    // Selecting an out-of-order end date (day 10 < day 15) auto-clears start date
    await user.click(filters);
    await user.click(screen.getByRole("button", { name: "注册截止日期" }));
    const endPopover = within(await screen.findByRole("dialog", { name: "注册截止日期" }));
    await user.click(endPopover.getByRole("button", { name: new RegExp(`^${year}年${month + 1}月10日 `) }));

    expect(screen.getByRole("button", { name: "注册起始日期" })).toHaveTextContent("选择日期");
    await applyFilters();
    expect(screen.getByRole("button", { name: /Lin lin@example.com/ })).toBeVisible();
    expect(screen.queryByRole("button", { name: /Chen chen@example.com/ })).toBeNull();
    expect(screen.getByText("匹配 2 条，共 3 条")).toBeVisible();

    // Clear end date from popover restores all users
    await user.click(filters);
    await user.click(screen.getByRole("button", { name: "注册截止日期" }));
    const endPopoverAgain = within(await screen.findByRole("dialog", { name: "注册截止日期" }));
    await user.click(endPopoverAgain.getByRole("button", { name: "清除" }));
    await applyFilters();
    expect(screen.getByText("共 3 位用户")).toBeVisible();

    // Re-apply start date and reset filters via toolbar Reset button
    await user.click(filters);
    await user.click(screen.getByRole("button", { name: "注册起始日期" }));
    const startPopoverAgain = within(await screen.findByRole("dialog", { name: "注册起始日期" }));
    await user.click(startPopoverAgain.getByRole("button", { name: new RegExp(`^${year}年${month + 1}月15日 `) }));
    await applyFilters();
    expect(screen.getByText("匹配 1 条，共 3 条")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "重置筛选" }));
    expect(screen.getByText("共 3 位用户")).toBeVisible();

    // 3. SMTP-only dirty state activates discard guard on Sign Out and resets SMTP host draft on Discard
    const logoutSpy = vi
      .spyOn(api.auth, "logout")
      .mockRejectedValueOnce(new ApiError(502, "HTTP_502", "Bad Gateway"));
    await user.click(within(desktopSidebar).getByRole("button", { name: "系统设置" }));
    await user.click(await screen.findByRole("button", { name: "邮件服务" }));
    const smtpHostInput = await screen.findByLabelText("SMTP 服务器");
    expect(smtpHostInput).toHaveValue("");
    await user.type(smtpHostInput, "smtp.unsaved.test");
    expect(smtpHostInput).toHaveValue("smtp.unsaved.test");

    const smtpSubnavBtn = within(screen.getByRole("navigation", { name: "设置分类导航" })).getByRole("button", {
      name: "邮件服务",
    });
    expect(smtpSubnavBtn).toHaveAttribute("aria-description", "有 1 项未保存更改");

    await selectAdminSignOut(user);
    const discardAlert = within(await screen.findByRole("alertdialog"));
    expect(discardAlert.getByText("放弃未保存的更改？")).toBeVisible();
    expect(discardAlert.queryByText("确定退出当前管理会话吗？")).toBeNull();
    await user.click(discardAlert.getByRole("button", { name: "放弃更改" }));

    await waitFor(() => expect(logoutSpy).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(smtpHostInput).toHaveValue(""));
    expect(smtpSubnavBtn).not.toHaveAttribute("aria-description");
  });

  it("preserves leave guard across independent settings/SMTP saves, post-save reload failures, and reports SMTP unsaved status accurately", async () => {
    const base = snapshot("root");
    const smtpSnap: AdminSnapshot = {
      ...base,
      smtp: {
        host: "smtp.initial.test",
        port: 587,
        from: "noreply@initial.test",
        user: "mailer",
        passwordConfigured: false,
      },
    };
    const saveReloadDeferred = createDeferred<AdminSnapshot>();

    window.history.replaceState(null, "", "/admin/settings");
    vi.spyOn(api.auth, "me").mockResolvedValue({ ...session, adminRole: "root" });
    const loadSpy = vi
      .spyOn(api.admin, "load")
      .mockResolvedValueOnce(smtpSnap)
      .mockReturnValueOnce(saveReloadDeferred.promise)
      .mockRejectedValueOnce(new ApiError(500, "HTTP_500", "Reload failed"));
    const saveSpy = vi.spyOn(api.admin, "save").mockResolvedValue(undefined);
    const logoutSpy = vi.spyOn(api.auth, "logout").mockResolvedValue(undefined);

    const user = userEvent.setup();
    render(<App />);

    const smtpNav = await screen.findByRole("button", { name: "邮件服务" });
    await user.click(smtpNav);
    const smtpHostInput = screen.getByLabelText("SMTP 服务器");
    const desktopSidebar = document.querySelector('[data-sidebar-surface="desktop"]') as HTMLElement;

    await user.clear(smtpHostInput);
    await user.type(smtpHostInput, "smtp.changed.test");
    expect(screen.getByText("有 1 项未保存更改")).toBeVisible();
    expect(smtpNav).toHaveAccessibleDescription("有 1 项未保存更改");

    await user.click(await screen.findByRole("button", { name: "系统公告" }));
    expect(screen.queryByRole("button", { name: "保存" })).toBeNull();
    await user.type(screen.getByLabelText("登录页公告"), "Notice v1");
    expect(screen.getByText("有 1 项未保存更改")).toBeVisible();
    expect(smtpNav).toHaveAccessibleDescription("有 1 项未保存更改");

    // 3. Save SiteSettings while SMTP is still dirty -> leave guard remains active WHILE post-save reload is pending!
    await user.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(saveSpy).toHaveBeenCalledWith("settings", expect.any(Object)));
    await waitFor(() => expect(loadSpy).toHaveBeenCalledTimes(2));

    await selectAdminSignOut(user);
    const guardDuringReload = within(await screen.findByRole("alertdialog"));
    expect(guardDuringReload.getByText("放弃未保存的更改？")).toBeVisible();
    await user.click(guardDuringReload.getByRole("button", { name: "取消" }));
    expect(logoutSpy).not.toHaveBeenCalled();

    // Finish first post-save reload; SMTP draft and leave guard stay intact
    await act(async () => {
      saveReloadDeferred.resolve({
        ...smtpSnap,
        settings: { ...smtpSnap.settings, loginNotice: "Notice v1" },
      });
    });
    await user.click(smtpNav);
    const restoredHost = screen.getByLabelText("SMTP 服务器");
    await waitFor(() => expect(restoredHost).not.toBeDisabled());
    expect(restoredHost).toHaveValue("smtp.changed.test");
    expect(screen.getByText("有 1 项未保存更改")).toBeVisible();

    // A successful SMTP save clears only this draft even if the reload fails.
    await user.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(saveSpy).toHaveBeenCalledWith("smtp", expect.objectContaining({ host: "smtp.changed.test" })));
    await waitFor(() => expect(loadSpy).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(restoredHost).not.toBeDisabled());
    expect(screen.queryByRole("button", { name: "保存" })).toBeNull();
    expect(smtpNav).not.toHaveAttribute("aria-description");

    await user.clear(restoredHost);
    await user.type(restoredHost, "smtp.after-reload-fail.test");
    expect(screen.getByText("有 1 项未保存更改")).toBeVisible();

    await selectAdminSignOut(user);
    const guardAfterFail = within(await screen.findByRole("alertdialog"));
    expect(guardAfterFail.getByText("放弃未保存的更改？")).toBeVisible();
    await user.click(guardAfterFail.getByRole("button", { name: "取消" }));

    // Also verify Applications >100 bulk-review error text uses high-contrast text-danger-text class
    const manyPendingSnap: AdminSnapshot = {
      ...base,
      users: [
        base.users[0],
        ...Array.from({ length: 101 }, (_, idx) => ({
          ...base.users[1],
          id: `pending-${idx}`,
          email: `applicant${idx}@example.com`,
          displayName: `Applicant ${idx}`,
        })),
      ],
    };
    loadSpy.mockResolvedValueOnce(manyPendingSnap);
    await user.click(within(desktopSidebar).getByRole("button", { name: /注册审核/ }));
    const discardBeforeApps = within(await screen.findByRole("alertdialog"));
    await user.click(discardBeforeApps.getByRole("button", { name: "放弃更改" }));
    await user.click((await screen.findAllByRole("button", { name: "刷新" }))[0]);
    await waitFor(() => expect(loadSpy).toHaveBeenCalledTimes(4));
    const selectAllCheckbox = await screen.findByRole("checkbox", { name: "全选" });
    await user.click(selectAllCheckbox);
    const maxReviewAlert = await screen.findByRole("alert");
    expect(maxReviewAlert).toHaveTextContent(/100/);
    expect(maxReviewAlert).toHaveClass("text-danger-text");
    expect(maxReviewAlert).not.toHaveClass("text-destructive");
    const selectedCounter = screen.getByText(/已选\s*101/);
    expect(selectedCounter).toHaveClass("text-foreground");
    expect(selectedCounter).not.toHaveClass("text-primary");
    expect(logoutSpy).not.toHaveBeenCalled();
  });
});
