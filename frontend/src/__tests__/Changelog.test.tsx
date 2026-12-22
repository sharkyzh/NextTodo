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
