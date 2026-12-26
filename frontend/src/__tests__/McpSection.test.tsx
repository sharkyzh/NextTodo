import { afterEach, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { api } from "@/api/endpoints";
import { I18nProvider } from "@/lib/i18n";
import { McpSection } from "@/components/settings/sections/McpSection";
import type { WorkspaceSummaryDto } from "@contracts/api";

const spaces: WorkspaceSummaryDto[] = ["Alpha", "Beta"].map(name => ({
  id: name, name, inviteCode: null, role: "member", memberCount: 2, createdAt: "2026-01-01T00:00:00Z",
}));

afterEach(() => vi.restoreAllMocks());

it("requires fresh consent when changing workspace and only shows a new secret once", async () => {
  const user = userEvent.setup();
  vi.spyOn(api.mcpTokens, "list").mockResolvedValue([]);
  const create = vi.spyOn(api.mcpTokens, "create").mockImplementation(async request => ({
    token: {
      ...request, id: "grant", active: true, createdAt: "2026-01-01T00:00:00Z",
      expiresAt: "2026-01-31T00:00:00Z", revokedAt: null, lastUsedAt: null,
    },
    secret: "one-time-value",
  }));
  const revoke = vi.spyOn(api.mcpTokens, "revoke").mockResolvedValue();
  render(<I18nProvider><McpSection workspaces={spaces} /></I18nProvider>);
  await user.type(await screen.findByLabelText("令牌名称"), "Assistant");
  const choose = async (name: string) => {
    await user.click(screen.getByRole("combobox"));
    await user.click(screen.getByRole("option", { name }));
  };
  await choose("Alpha");
  await user.click(screen.getByLabelText("完成任务"));
  await user.click(screen.getByLabelText(/我同意/));
  await choose("Beta");
  expect(screen.getByLabelText("完成任务")).not.toBeChecked();
  expect(screen.getByRole("button", { name: "创建令牌" })).toBeDisabled();
  await user.click(screen.getByLabelText(/我同意/));
  await user.click(screen.getByRole("button", { name: "创建令牌" }));
  expect(create).toHaveBeenCalledWith({ name: "Assistant", workspaceId: "Beta", days: 30, scopes: ["tasks:read"], consent: true });
  expect(await screen.findByDisplayValue("one-time-value")).toHaveFocus();
  await user.click(screen.getByRole("button", { name: "关闭" }));
  expect(screen.queryByDisplayValue("one-time-value")).toBeNull();
  const trigger = screen.getByRole("button", { name: "撤销" });
  await user.click(trigger);
  await user.keyboard("{Escape}");
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(revoke).not.toHaveBeenCalled();
  await user.click(trigger);
  await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "撤销" }));
  expect(revoke).toHaveBeenCalledWith("grant");
  expect(await screen.findByText("已撤销")).toBeVisible();
});
