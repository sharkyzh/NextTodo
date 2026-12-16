import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AdminSnapshot, AdminUser, AuthResponse } from "@contracts/api";
import { api } from "@/api/endpoints";
import { App } from "@/App";

const session: AuthResponse = {
  adminRole: "root", createLimit: 0, createdCount: 0,
  user: {
    id: "me", displayName: "Admin", email: "root@example.com", avatarColor: "#4F46E5",
    locale: "zh-CN", themeMode: "system", themePalette: "indigo", liquidGlassEnabled: false,
    taskDetailsPlacement: "center", taskDetailsWidth: "wide", listDensity: "comfortable",
    defaultView: "today", createdAt: "2026-01-01T00:00:00Z",
  },
  workspaces: [],
};

function snapshot(role: AdminUser["role"]): AdminSnapshot {
  const admin: AdminUser = {
    ...session.user, status: "active", role, lastLoginAt: null, reviewedAt: null, reason: "",
    rejection: "", invitedTeam: null, createLimit: null, userMb: null, bytes: 0,
  };
  return {
    users: [
      admin,
      { ...admin, id: "pending", displayName: "Lin", email: "lin@example.com", status: "pending", role: "none", reason: "Test request" },
      { ...admin, id: "member", displayName: "Chen", email: "chen@example.com", role: "none" },
    ],
    teams: [{
      id: "team", name: "Engineering", ownerId: "me", createdAt: admin.createdAt, disabled: false, memberLimit: null,
      teamMb: null, taskCount: 12, bytes: 80_000_000, memberIds: ["me", "member"], inviteRevoked: false, inviteExpiresAt: null,
      inviteUses: 0, inviteLimit: -1, allowRegistration: true, inviteHistory: [],
    }],
    settings: {
      registrationMode: "open", reviewRequired: true, allowReapply: true, inviteExempt: false,
      allowInvitedRegistration: true, maintenance: false, uploadsEnabled: true, emailNotifications: false,
      createLimit: 3, joinLimit: -1, memberLimit: -1, inviteDays: -1, inviteUses: -1, fileMb: 10,
      userMb: -1, teamMb: -1, totalMb: 100, warningPercent: 80, loginNotice: "", banner: "", popup: "",
    },
    diagnostics: {
      version: "test", schemaVersion: 3, uptimeSeconds: 100, databaseBytes: 128, attachmentBytes: 0,
      mailConfigured: false, lastBackupAt: null, healthy: true,
    },
    trend: [{ date: "2026-01-01", users: 3, tasks: 12 }], logs: [],
  };
}

afterEach(() => {
  window.history.replaceState(null, "", "/");
  vi.restoreAllMocks();
});

async function openAdmin(role: AdminUser["role"] = "root") {
  window.history.replaceState(null, "", "/admin");
  vi.spyOn(api.auth, "me").mockResolvedValue({ ...session, adminRole: role });
  vi.spyOn(api.admin, "load").mockResolvedValue(snapshot(role));
  vi.spyOn(api.admin, "save").mockResolvedValue(undefined);
  render(<App />);
  await screen.findByText("1 份申请等待审核");
  return userEvent.setup();
}

describe("site administration", () => {
  it("keeps pending registrations signed out and displays the review notice", async () => {
    vi.spyOn(api.auth, "me").mockRejectedValue(new Error("signed out"));
    vi.spyOn(api.auth, "config").mockResolvedValue({ registrationMode: "open", reviewRequired: true });
    const register = vi.spyOn(api.auth, "register").mockResolvedValue({ pending: true });
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "注册账号" }));
    await user.type(screen.getByLabelText("显示名称"), "Lin");
    await user.type(screen.getByLabelText("邮箱"), "lin@example.com");
    await user.type(screen.getByLabelText("密码"), "test-only");
    await user.type(screen.getByLabelText("申请理由（选填）"), "Team");
    await user.click(screen.getByRole("button", { name: "提交注册申请" }));
    expect(register).toHaveBeenCalledWith(expect.objectContaining({ reason: "Team" }));
    expect(await screen.findByText(/申请已提交/)).toBeVisible();
    expect(screen.getByRole("button", { name: "登录" })).toBeVisible();
  });

  it("prevents ordinary users with zero quota from creating a team or querying the admin endpoint", async () => {
    window.history.replaceState(null, "", "/admin");
    vi.spyOn(api.auth, "me").mockResolvedValue({ ...session, adminRole: "none" });
    const load = vi.spyOn(api.admin, "load");
    render(<App />);
    await screen.findByText(/已达到创建上限/);
    expect(screen.getByRole("button", { name: /创建/ })).toBeDisabled();
    expect(screen.getByRole("textbox")).toBeEnabled();
    expect(screen.queryByRole("link", { name: "系统管理" })).toBeNull();
    expect(load).not.toHaveBeenCalled();
  });

  it("reviews selected applications only after confirmation", async () => {
    const user = await openAdmin("operator");
    await user.click(screen.getByText("1 份申请等待审核"));
    expect(screen.getByText("Test request")).toBeVisible();
    await user.click(screen.getByLabelText("全选"));
    await user.click(screen.getAllByRole("button", { name: "拒绝" })[0]);
    const dialog = within(screen.getByRole("dialog"));
    await user.type(dialog.getByLabelText("拒绝原因"), "Invalid");
    expect(api.admin.save).not.toHaveBeenCalled();
    await user.click(dialog.getByRole("button", { name: "确认" }));
    expect(api.admin.save).toHaveBeenCalledWith("review", { ids: ["pending"], approve: false, reason: "Invalid" });
  });

  it("disables mutations for auditors even in team detail", async () => {
    const user = await openAdmin("auditor");
    await user.click(screen.getByRole("button", { name: "团队" }));
    await user.click(screen.getByRole("button", { name: "Engineering" }));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByRole("checkbox")).toBeDisabled();
    expect(dialog.queryByRole("button", { name: "撤销邀请码" })).toBeNull();
    expect(api.admin.save).not.toHaveBeenCalled();
  });

  it("validates invite limits and preserves the rest of the settings when saving a zero team quota", async () => {
    const user = await openAdmin();
    expect(screen.getByText("附件用量达到预警阈值。")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "系统设置" }));
    const days = screen.getByLabelText("有效天数");
    await user.clear(days);
    await user.type(days, "0");
    await user.click(screen.getByRole("button", { name: "保存" }));
    expect(api.admin.save).not.toHaveBeenCalled();
    await user.clear(days);
    await user.type(days, "7");
    const limit = screen.getByLabelText("可创建团队数");
    await user.clear(limit);
    await user.type(limit, "0");
    await user.click(screen.getByRole("button", { name: "保存" }));
    expect(api.admin.save).toHaveBeenCalledWith("settings", { ...snapshot("root").settings, inviteDays: 7, createLimit: 0 });
  });
});
