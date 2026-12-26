import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { ArrowLeft, ArrowRight, BookOpen, Languages, List, Search, X } from "lucide-react";
import { AppHeader, AppMain, AppShell, AppSidebar, sidebarItemClass } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { HelpArticle } from "./HelpArticle";
import { articleHref, articlesFor, chapters, searchArticles, translationHref, type Article } from "./helpArticles";
import "./help.css";

function currentPage(articles: Article[]) {
  const page = new URLSearchParams(window.location.search).get("page");
  const article = articles.find(item => item.page === page || item.file === page);
  return { article: article ?? articles[0], hash: window.location.hash };
}

function GuideNavigation({ article }: { article: Article }) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const articles = articlesFor(article.locale);
  const results = searchArticles(query, article.locale);
  const firstResult = useRef<HTMLAnchorElement>(null);

  function reset() {
    setQuery("");
    input.current?.focus();
  }

  return (
    <>
      <a className="flex min-h-16 items-center gap-2 px-5 text-base font-semibold md:min-h-[76px]"
        href={articleHref(articles[0])}>
        <BookOpen className="size-5 text-primary" />{t("help.title")}
      </a>
      <div className="relative mx-3 mb-3">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input ref={input} type="search" value={query} placeholder={t("help.search")} aria-label={t("help.search")}
          className={cn("bg-card pl-9 shadow-none max-lg:h-11 pointer-coarse:h-11", query ? "pr-11" : "pr-3")}
          onChange={event => setQuery(event.target.value)}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (event.key === "Enter") firstResult.current?.click();
            if (event.key === "Escape" && query) {
              event.preventDefault();
              reset();
            }
          }}
        />
        {query && (
          <Button variant="ghost" size="icon" className="absolute top-1/2 right-0.5 -translate-y-1/2 max-lg:size-11 pointer-coarse:size-11"
            aria-label={t("help.clear")} onClick={reset}>
            <X />
          </Button>
        )}
      </div>
      <nav aria-label={t("help.navigation")} data-sidebar-nav="" className="min-h-0 flex-1 overflow-y-auto px-3 pb-6">
        {query.trim() ? (
          <>
            <p role="status" className="my-2 px-2 text-xs text-text-secondary tabular-nums">
              {results.length ? t("help.matches", { count: results.length }) : t("help.empty")}
            </p>
            {results.map(({ article: match, section, snippet }, i) => (
              <a key={articleHref(match, section.id)} ref={i === 0 ? firstResult : null}
                href={articleHref(match, section.id)} lang={article.locale}
                className="block rounded-lg px-2 py-2.5 text-sm wrap-anywhere hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
                <span className="block font-medium">{section.title}</span>
                {section.level !== 1 && <span className="block text-xs text-primary">{match.title}</span>}
                <span className="mt-1 line-clamp-2 text-xs leading-5 text-text-secondary">{snippet}</span>
              </a>
            ))}
          </>
        ) : chapters.map(group => (
          <div key={group.label} className="mb-4">
            <h2 className="px-2.5 py-2 text-xs font-semibold text-muted-foreground">{t(group.label)}</h2>
            {group.files.map(file => {
              const item = articles.find(entry => entry.file === file);
              return item && <a key={file} lang={article.locale} aria-current={item === article ? "page" : undefined}
                className={cn(sidebarItemClass, "max-lg:min-h-11 pointer-coarse:min-h-11 aria-[current=page]:text-primary")}
                href={articleHref(item)}>{item.title}</a>;
            })}
          </div>
        ))}
      </nav>
    </>
  );
}

function Contents({ article, hash }: { article: Article; hash: string }) {
  const { t } = useI18n();
  return (
    <nav lang={article.locale} aria-label={t("help.toc")} className="mt-2 border-l border-border">
      {article.sections.slice(1).map(section => (
        <a key={section.id} href={"#" + section.id}
          aria-current={hash === "#" + encodeURIComponent(section.id) ? "location" : undefined}
          className={cn(
            "-ml-px flex items-center border-l border-transparent px-3 py-1.5 text-[13px] leading-5 text-text-secondary hover:text-primary focus-visible:ring-2 focus-visible:ring-ring aria-[current=location]:border-primary aria-[current=location]:text-primary max-lg:min-h-11 pointer-coarse:min-h-11",
            section.level === 3 && "pl-6",
          )}>
          {section.title}
        </a>
      ))}
    </nav>
  );
}

export default function HelpCenter() {
  const { t, locale } = useI18n();
  const articles = articlesFor(locale);
  const [mobile, setMobile] = useState(false);
  const [location, setLocation] = useState(() => currentPage(articles));
  const { article, hash } = location;
  const index = articles.indexOf(article);
  const prev = articles[index - 1];
  const next = articles[index + 1];
  const reader = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLButtonElement>(null);
  const contents = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const sync = () => setLocation(currentPage(articles));
    window.addEventListener("popstate", sync);
    window.addEventListener("hashchange", sync);
    return () => {
      window.removeEventListener("popstate", sync);
      window.removeEventListener("hashchange", sync);
    };
  }, [articles]);

  useEffect(() => {
    const previous = document.title;
    // The locale provider sets the application title when it mounts.
    let active = true;
    queueMicrotask(() => {
      if (active) document.title = index ? article.title + " · " + t("help.title") : article.title;
    });
    return () => {
      active = false;
      document.title = previous;
    };
  }, [article, index, t]);

  useLayoutEffect(() => {
    if (contents.current) contents.current.open = false;
    const target = article.sections.find(s => "#" + encodeURIComponent(s.id) === hash);
    if (target) {
      const element = document.getElementById(target.id);
      element?.focus({ preventScroll: true });
      element?.scrollIntoView?.({ block: "start" });
    } else if (reader.current) {
      reader.current.scrollTop = 0;
      reader.current.focus({ preventScroll: true });
    }
  }, [location, article, hash]);

  function navigate(event: MouseEvent<HTMLDivElement>) {
    if (event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const href = event.target instanceof Element ? event.target.closest("a")?.getAttribute("href") : null;
    if (!href || !(href.startsWith("?page=") || href.startsWith("#"))) return;
    event.preventDefault();
    if (new URL(href, window.location.href).href !== window.location.href) {
      window.history.pushState(null, "", href);
    }
    setMobile(false);
    setLocation(currentPage(articles));
  }

  return (
    <div onClick={navigate} className="help-center">
      <AppShell>
        <AppSidebar title={t("help.navigation")} desktopMode="expanded" isOpenMobile={mobile}
          onCloseMobile={() => setMobile(false)} mobileReturnFocusTo={() => menu.current}>
          {() => <GuideNavigation article={article} />}
        </AppSidebar>
        <AppMain>
          <AppHeader title={article.title} description={t(article.group)}
            sidebarCollapsedDesktop={false} onExpandDesktopSidebar={() => {}}
            mobileMenuTriggerRef={menu} onOpenMobileSidebar={() => setMobile(true)}
            actions={
              <div className="flex items-center gap-2">
                <Button asChild variant="outline" className="h-9 max-lg:h-11 pointer-coarse:h-11 max-sm:px-2">
                  <a href={translationHref(article, hash)} hrefLang={locale === "en" ? "zh-CN" : "en"}
                    aria-label={t(locale === "en" ? "language.switchToZh" : "language.switchToEn")}>
                    <Languages className="max-sm:hidden" />
                    <span className="max-sm:hidden">{t(locale === "en" ? "language.zhCN" : "language.en")}</span>
                    <span className="min-w-7 sm:hidden">{t(locale === "en" ? "language.shortZh" : "language.shortEn")}</span>
                  </a>
                </Button>
                {import.meta.env.MODE !== "docs" &&
                  <Button asChild variant="outline" className="h-9 max-lg:h-11 pointer-coarse:h-11 max-sm:w-11 max-sm:p-0">
                    <a href="../" aria-label={t("help.return")}><ArrowLeft /><span className="max-sm:sr-only">{t("help.return")}</span></a>
                  </Button>
                }
              </div>
            }
          />
          <div ref={reader} tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto focus:outline-none">
            <div className="mx-auto grid max-w-6xl grid-cols-1 gap-10 px-4 pt-4 pb-12 sm:px-8 sm:pt-7 xl:grid-cols-[minmax(0,1fr)_13rem]">
              <div className="mx-auto w-full max-w-[51rem] min-w-0">
                <details ref={contents} className="mb-4 border-b border-border pb-2 text-sm xl:hidden">
                  <summary className="cursor-pointer leading-11 font-medium">{t("help.toc")}</summary>
                  <Contents article={article} hash={hash} />
                </details>
                <HelpArticle article={article} />
                <footer className="mt-10 grid grid-cols-2 gap-6 border-t border-border pt-5 text-sm text-primary">
                  {prev && <a href={articleHref(prev)}>
                    <span className="mb-1 flex items-center gap-1 text-xs text-text-secondary"><ArrowLeft className="size-3" />{t("help.previous")}</span>
                    {prev.title}
                  </a>}
                  {next && <a href={articleHref(next)} className="col-start-2 text-right">
                    <span className="mb-1 flex items-center justify-end gap-1 text-xs text-text-secondary">{t("help.next")}<ArrowRight className="size-3" /></span>
                    {next.title}
                  </a>}
                </footer>
              </div>
              <aside className="sticky top-6 hidden max-h-[calc(100dvh-8rem)] self-start overflow-auto xl:block">
                <p className="flex items-center gap-2 text-sm font-semibold"><List className="size-4" />{t("help.toc")}</p>
                <Contents article={article} hash={hash} />
              </aside>
            </div>
          </div>
        </AppMain>
      </AppShell>
    </div>
  );
}
