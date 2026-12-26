import type { AppLocale } from "@contracts/api";

const files = import.meta.glob<string>([
  "../../../../README{,.en}.md",
  "../../../../docs/{README,configuration,data-and-privacy,operations}.md",
  "../../../../docs/en/{README,configuration,data-and-privacy,operations}.md",
  "../../../../docs/guide/{quick-start,practices,tasks,workspaces,notifications,mcp,administration,transfer}.md",
  "../../../../docs/en/guide/{quick-start,practices,tasks,workspaces,notifications,mcp,administration,transfer}.md",
  "../../../../Deploy/DEPLOY-WINDOWS{,.en}.md",
  "../../../../Deploy/linux/DEPLOY-LINUX{,.en}.md",
], { eager: true, query: "?raw", import: "default" });

const pictures = import.meta.glob<string>(
  "../../../../docs/assets/{,en/}{quick-add,mobile-inbox,reminder,task-details,task-board,team-dashboard,task-transfer,admin-setup}.png",
  { eager: true, query: "?url", import: "default" },
);

export const chapters = [
  { label: "help.start", files: ["docs/README.md", "docs/guide/quick-start.md", "docs/guide/practices.md", "README.md"] },
  { label: "help.guides", files: [
    "docs/guide/tasks.md", "docs/guide/workspaces.md", "docs/guide/notifications.md",
    "docs/guide/transfer.md", "docs/guide/mcp.md", "docs/data-and-privacy.md",
  ] },
  { label: "help.manage", files: [
    "docs/guide/administration.md", "Deploy/DEPLOY-WINDOWS.md", "Deploy/linux/DEPLOY-LINUX.md",
    "docs/configuration.md", "docs/operations.md",
  ] },
] as const;

function sections(markdown: string) {
  const result: { title: string; level: number; id: string; body: string }[] = [];
  let fenced = false;
  for (const line of markdown.split(/\r?\n/)) {
    if (line.startsWith("```")) fenced = !fenced;
    const heading = !fenced && /^(#{1,3}) (.+)/.exec(line);
    if (heading) {
      const title = heading[2].trim();
      const id = title.toLowerCase().replace(/[^\p{L}\p{N}\p{M} _-]/gu, "").replaceAll(" ", "-");
      result.push({ title, id, level: heading[1].length, body: "" });
    } else if (result.length) {
      result[result.length - 1].body += line + "\n";
    }
  }
  return result;
}

function buildArticles(locale: AppLocale) {
  return chapters.flatMap(({ label, files: paths }) => paths.map(file => {
    // Keep existing page URLs stable. Only Markdown links need the localized source path.
    const source = locale === "zh-CN" ? file : file.startsWith("docs/")
      ? file.replace("docs/", "docs/en/") : file.replace(/\.md$/, ".en.md");
    const parts = sections(files["../../../../" + source]);
    return {
      file, source, locale, group: label, title: parts[0].title, sections: parts,
      page: file === "README.md" ? "product.md" : file.replace(/^docs\//, ""),
    };
  }));
}

export const articles = buildArticles("zh-CN");
const english = buildArticles("en");
export const articlesFor = (locale: AppLocale) => locale === "en" ? english : articles;

export type Article = typeof articles[number];

export function articleHref(article: Article, id = "") {
  const lang = article.locale === "en" || new URLSearchParams(window.location.search).has("lang")
    ? "&lang=" + article.locale : "";
  return "?page=" + article.page + lang + (id ? "#" + id : "");
}

// A language change opens a localized document without changing the user's app preference.
export function translationHref(article: Article, hash: string) {
  const target = articlesFor(article.locale === "en" ? "zh-CN" : "en")
    .find(item => item.page === article.page);
  if (!target) return;
  const index = article.sections.findIndex(s => "#" + encodeURIComponent(s.id) === hash);
  const section = target.sections[index];
  const anchor = section && section.level === article.sections[index].level ? "#" + section.id : "";
  return "?lang=" + target.locale + "&page=" + target.page + anchor;
}

// Resolve Markdown paths from the source document, independently of the site mount point.
function resolveFile(file: string, url: string) {
  const base = new URL(file, "https://docs.invalid/");
  const target = new URL(url, base);
  if (target.origin !== base.origin) return;
  return { path: target.pathname.slice(1), hash: target.hash };
}

export function articleLink(article: Article, href: string) {
  if (!href || href.startsWith("#") || /^https?:\/\//i.test(href)) return href;
  const target = resolveFile(article.source, href);
  if (!target) return;
  if (import.meta.env.PROD && ["LICENSE", "NOTICE", "THIRD_PARTY_NOTICES.md"].includes(target.path)) {
    return import.meta.env.BASE_URL + "licenses/" + target.path.replace(/\.md$/, "") + ".txt";
  }
  const local = articlesFor(article.locale).find(item => item.source === target.path);
  if (local) return articleHref(local) + target.hash;
  const alternate = articlesFor(article.locale === "en" ? "zh-CN" : "en")
    .find(item => item.source === target.path);
  if (alternate) return "?lang=" + alternate.locale + "&page=" + alternate.page + target.hash;
  return "https://github.com/sharkyzh/NextTodo/blob/master/" + target.path + target.hash;
}

export function articleImage(article: Article, src: string) {
  const target = resolveFile(article.source, src);
  return target && pictures["../../../../" + target.path];
}

const searchIndex = [...articles, ...english].flatMap(article => article.sections.map(section => {
  const plain = section.body.replace(/!?\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/[\s|`*]+/g, " ").trim();
  return { article, section, plain, text: (section.title + " " + plain).toLowerCase() };
}));

export function searchArticles(query: string, locale: AppLocale) {
  const term = query.trim().toLowerCase();
  if (!term) return [];
  return searchIndex.filter(item => item.article.locale === locale && item.text.includes(term)).map(({ article, section, plain, text }) => {
    const index = text.indexOf(term);
    const start = Math.max(0, index - section.title.length - 15);
    return {
      article, section, titleMatch: index < section.title.length,
      snippet: (start ? "…" : "") + plain.slice(start, start + 58),
    };
  }).sort((a, b) => Number(b.titleMatch) - Number(a.titleMatch));
}
