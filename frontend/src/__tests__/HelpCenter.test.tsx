import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { I18nProvider, LOCALE_STORAGE_KEY, isAppLocale } from "@/lib/i18n";
import HelpCenter from "@/components/help/HelpCenter";
import { articleImage, articleLink, articles, articlesFor, translationHref } from "@/components/help/helpArticles";

const originalUrl = window.location.href;
const originalState = window.history.state;
afterEach(() => window.history.replaceState(originalState, "", originalUrl));

function openHelp(path: string) {
  window.history.replaceState(null, "", path);
  const lang = new URLSearchParams(window.location.search).get("lang");
  render(<I18nProvider initialLocale={isAppLocale(lang) ? lang : undefined}><HelpCenter /></I18nProvider>);
  return within(screen.getByRole("article"));
}

it("opens an article from a table without leaving a nested static site and restores deep links", async () => {
  const guide = openHelp("/manual/help/index.html");
  const join = guide.getByRole("link", { name: "加入团队" });
  expect(join.closest("table")).toBeInTheDocument();
  fireEvent.click(join);
  expect(window.location.pathname).toBe("/manual/help/index.html");
  expect(window.location.search).toBe("?page=guide/workspaces.md");
  expect(document.activeElement).toBe(document.getElementById("加入已有团队"));
  act(() => {
    window.history.replaceState(null, "", "/manual/help/index.html?page=guide/quick-start.md#2-添加明天的评审任务");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  expect(document.activeElement).toBe(document.getElementById("2-添加明天的评审任务"));
  await Promise.resolve();
  expect(document.title).toContain("五分钟上手");
  expect(guide.getAllByRole("img").every(img => !/^https?:/.test(img.getAttribute("src") ?? ""))).toBe(true);
});

it("searches inside sections locally and navigates to a matching heading", () => {
  openHelp("/help");
  const search = screen.getByRole("searchbox", { name: "搜索文档" });
  fireEvent.change(search, { target: { value: "不存在的章节xyz" } });
  expect(screen.getByRole("status")).toHaveTextContent("未找到");
  fireEvent.change(search, { target: { value: "pkce s256" } });
  const results = within(screen.getByRole("navigation", { name: "文档目录" }));
  fireEvent.click(results.getByRole("link", { name: /连接客户端/ }));
  expect(window.location.search).toBe("?page=guide/mcp.md");
  expect(document.activeElement).toBe(document.getElementById("连接客户端"));
  fireEvent.click(screen.getByRole("button", { name: "清除搜索" }));
  expect(search).toHaveFocus();
  expect(results.getByRole("link", { name: /AI 助手/ })).toHaveAttribute("aria-current", "page");
});

it("allows only published pages and locally bundled images", () => {
  openHelp("/help?page=../../.env");
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("NextTodo 文档中心");
  expect(articles.some(item => item.file.includes("development"))).toBe(false);
  expect(articleImage(articles[0], "https://example.org/tracker.png")).toBeUndefined();
  expect(articleImage(articles[0], "//example.org/tracker.png")).toBeUndefined();
  expect(articleLink(articles[0], "javascript:alert(1)")).toBeUndefined();
  expect(articleLink(articles[0], "../Deploy/linux/DEPLOY-LINUX.md#首次安装"))
    .toBe("?page=Deploy/linux/DEPLOY-LINUX.md#" + encodeURIComponent("首次安装"));
});

it("opens the English manual from the app language and keeps English results and links together", () => {
  localStorage.setItem(LOCALE_STORAGE_KEY, "en");
  const guide = openHelp("/help/");
  expect(guide.getByRole("link", { name: "Join the team" })).toHaveAttribute("href",
    "?page=guide/workspaces.md&lang=en#join-an-existing-team");
  const search = screen.getByRole("searchbox", { name: "Search documentation" });
  fireEvent.change(search, { target: { value: "中断后怎么继续" } });
  expect(screen.getByRole("status")).toHaveTextContent("No matching sections");
  fireEvent.change(search, { target: { value: "resume after an interruption" } });
  fireEvent.keyDown(search, { key: "Enter" });
  expect(window.location.search).toBe("?page=guide/transfer.md&lang=en");
  expect(document.activeElement).toBe(document.getElementById("resume-after-an-interruption"));
  expect(screen.getByRole("link", { name: "Switch language to Simplified Chinese" }))
    .toHaveAttribute("href", "?lang=zh-CN&page=guide/transfer.md#中断后怎么继续");
});

it("keeps an explicit manual language separate from the account, including on a nested site", () => {
  localStorage.setItem(LOCALE_STORAGE_KEY, "zh-CN");
  const guide = openHelp("/manual/?lang=en&page=guide/quick-start.md");
  expect(screen.getByRole("article")).toHaveAttribute("lang", "en");
  expect(guide.getAllByRole("img")).toHaveLength(3);
  fireEvent.click(guide.getByRole("link", { name: "Teamwork" }));
  expect(window.location.href).toContain("/manual/?page=guide/workspaces.md&lang=en");
  expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe("zh-CN");
});

it("pairs all published sections and resolves each language's own illustrations", () => {
  const english = articlesFor("en");
  expect(english.map(item => item.page)).toEqual(articles.map(item => item.page));
  for (const [i, article] of english.entries()) {
    const original = articles[i];
    expect(article.sections.map(s => s.level), article.file).toEqual(original.sections.map(s => s.level));
    expect(new Set(article.sections.map(s => s.id)).size).toBe(article.sections.length);
    for (const [j, section] of article.sections.entries()) {
      expect(translationHref(original, "#" + encodeURIComponent(original.sections[j].id)))
        .toBe("?lang=en&page=" + article.page + "#" + section.id);
      for (const match of section.body.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)) {
        expect(match[1]).toContain("assets/en/");
        expect(articleImage(article, match[1])).toBeTruthy();
      }
    }
  }
});
