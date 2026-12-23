import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import Changelog from "@/components/settings/sections/Changelog";
import { I18nProvider, LOCALE_STORAGE_KEY } from "@/lib/i18n";

it("defaults to the installed channel and supports keyboard filtering and expansion", async () => {
  const user = userEvent.setup();
  render(<Changelog history={{
    version: "1.1.0-beta.2",
    entries: [
      { version: "1.1.0-beta.2", commit: "1234abcd", groups: [{ category: "fix", items: ["修复跨日提醒"] }] },
      { version: "1.1.0-beta.1", groups: [] },
      { version: "1.0.0", groups: [{ category: "feat", items: ["<b>团队任务</b>"] }] },
    ],
  }} />);
  expect(screen.getByRole("tab", { name: "Beta 版" })).toHaveAttribute("aria-selected", "true");
  expect(screen.getByText("修复跨日提醒")).toBeVisible();
  expect(screen.getByText("当前版本").closest("summary")).toHaveTextContent("v1.1.0-beta.2");
  expect(screen.queryByText("v1.0.0")).not.toBeInTheDocument();
  const old = screen.getByText("v1.1.0-beta.1");
  expect(old.closest("details")).not.toHaveAttribute("open");
  await user.click(old);
  expect(screen.getByText("本版本暂无可展示的更新内容。")).toBeVisible();
  await user.click(screen.getByRole("tab", { name: "Beta 版" }));
  await user.keyboard("{ArrowLeft}");
  expect(await screen.findByText("<b>团队任务</b>")).toBeVisible();
  expect(screen.queryByText("1234abcd")).not.toBeInTheDocument();
  await user.click(screen.getByRole("tab", { name: "全部版本" }));
  expect(screen.getByText("1234abcd")).toBeVisible();
  expect(screen.getByText("v1.0.0")).toBeVisible();
});

it("groups Betas by base version, counts changes and retains channel-specific progress", async () => {
  const user = userEvent.setup();
  const betas = (base: string, total: number) => Array.from({ length: total }, (_, i) => ({
    version: `${base}-beta.${total - i}`, groups: [],
  }));
  render(<Changelog history={{
    version: "1.1.0-beta.15",
    entries: [
      { version: "1.1.0-beta.15", groups: [{ category: "feat", items: ["团队设置", "任务模板"] }] },
      { version: "1.1.0-beta.14", groups: [
        { category: "fix", items: ["提醒", "搜索"] }, { category: "ui", items: ["布局"] },
      ] },
      ...betas("1.1.0", 13), { version: "1.0.0", groups: [] }, ...betas("1.0.0", 12),
    ],
  }} />);
  expect(screen.getByText("新增功能 2")).toBeVisible();
  expect(screen.getByText("14 个历史版本")).toBeVisible();
  expect(screen.getAllByText(/-beta\./)).toHaveLength(4);
  expect(screen.getByText("修复 2")).toBeVisible();
  expect(screen.getByText("优化 1")).toBeVisible();
  await user.click(screen.getByText("v1.1.0-beta.14"));
  expect(screen.getByText("提醒")).toBeVisible();
  screen.getByRole("button", { name: "加载更多（剩余 11 个版本）" }).focus();
  await user.keyboard("{Enter}");
  expect(screen.getAllByText(/-beta\./)).toHaveLength(14);
  expect(screen.getByText("v1.1.0-beta.11").closest("summary")).toHaveFocus();

  await user.click(screen.getByRole("tab", { name: "全部版本" }));
  expect(screen.getAllByText(/-beta\./)).toHaveLength(4);
  expect(screen.getByText("13 个历史版本")).toBeVisible();
  expect(screen.getByText("v1.0.0 系列").closest("details")).not.toHaveAttribute("open");
  await user.click(screen.getByText("v1.0.0 系列"));
  expect(await screen.findByText("v1.0.0")).toBeVisible();
  expect(screen.getByText("v1.0.0-beta.4")).toBeVisible();
  expect(screen.queryByText("v1.0.0-beta.3")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "查看其余 3 个版本" }));
  expect(screen.getByText("v1.0.0-beta.1")).toBeVisible();
  await user.click(screen.getByText("v1.0.0 系列"));
  await user.click(screen.getByRole("tab", { name: "正式版" }));
  expect(screen.getByText("v1.0.0")).toBeVisible();
  expect(screen.queryByRole("button", { name: /加载更多/ })).not.toBeInTheDocument();
  await user.click(screen.getByRole("tab", { name: "Beta 版" }));
  expect(screen.getByText("提醒")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "查看其余 1 个版本" }));
  expect(screen.getAllByText(/-beta\./)).toHaveLength(15);
  expect(screen.getByText("v1.1.0-beta.1").closest("summary")).toHaveFocus();
  expect(screen.queryByRole("button", { name: /加载更多|查看其余/ })).not.toBeInTheDocument();
  await user.click(screen.getByText("v1.0.0 系列"));
  expect(await screen.findByText("v1.0.0-beta.3")).toBeVisible();
  expect(screen.queryByText("v1.0.0")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "查看其余 2 个版本" })).toBeVisible();
});

it("includes an older installed version on the first page without duplicating it", async () => {
  const user = userEvent.setup();
  localStorage.setItem(LOCALE_STORAGE_KEY, "en");
  const entries = Array.from({ length: 22 }, (_, i) => ({ version: `1.0.${22 - i}`, groups: [] }));
  render(<I18nProvider><Changelog history={{ version: "1.0.1", entries }} /></I18nProvider>);
  expect(screen.getAllByText(/^v1\./)).toHaveLength(20);
  expect(screen.getByText("Current").closest("details")).toHaveAttribute("open");
  await user.click(screen.getByRole("button", { name: "Load more (2 remaining)" }));
  expect(screen.getAllByText(/^v1\./)).toHaveLength(22);
  expect(screen.getByText("v1.0.1")).toBeVisible();
  expect(screen.getByText("v1.0.2")).toBeVisible();
});

it("shows the stable channel and a localized empty history", async () => {
  const user = userEvent.setup();
  localStorage.setItem(LOCALE_STORAGE_KEY, "en");
  render(<I18nProvider><Changelog history={{
    version: "1.0.0", entries: [{ version: "1.0.0", groups: [] }],
  }} /></I18nProvider>);
  expect(screen.getByRole("tab", { name: "Stable" })).toHaveAttribute("aria-selected", "true");
  expect(screen.getByText("Current")).toBeVisible();
  await user.click(screen.getByRole("tab", { name: "Beta" }));
  expect(screen.getByText("No versions in this channel yet.")).toBeVisible();
});
