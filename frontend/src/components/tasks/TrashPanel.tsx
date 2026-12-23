import { useEffect, useRef, useState, type ComponentProps } from "react";
import { Info, RefreshCw, RotateCcw, Search, Trash2 } from "lucide-react";
import type { ListDensity } from "@contracts/api";
import { apiRequest, getErrorMessage } from "@/api/client";
import { AppHeader } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/ToastProvider";
import { formatDateTimeShort, toDateInputValue } from "@/lib/dates";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface TrashedTask {
  id: string;
  title: string;
  deletedAt: string;
  expiresAt: string;
}

interface TrashPanelProps {
  workspaceId: string;
  density: ListDensity;
  sidebarControls: Pick<ComponentProps<typeof AppHeader>,
    "sidebarCollapsedDesktop" | "onExpandDesktopSidebar" | "onOpenMobileSidebar" |
    "mobileMenuTriggerRef" | "expandSidebarTriggerRef">;
  refreshSeq: number;
  onRestored: (id: string, refreshTrash: boolean) => void;
}

const DAY_MS = 86_400_000;

export function TrashPanel({ workspaceId, density, sidebarControls, refreshSeq, onRestored }: TrashPanelProps) {
  const { locale, t } = useI18n();
  const { pushToast } = useToast();
  const [items, setItems] = useState<TrashedTask[] | null>(null);
  const [restoring, setRestoring] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [search, setSearch] = useState("");
  const [now, setNow] = useState(Date.now);
  const searchRef = useRef<HTMLInputElement>(null);
  const mounted = useRef(false);
  const path = `/workspaces/${workspaceId}/tasks`;

  useEffect(() => {
    mounted.current = true;
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => {
      mounted.current = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    setItems(null);
    apiRequest<TrashedTask[]>(`${path}/trash`, { signal: controller.signal }).then(data => {
      if (controller.signal.aborted) return;
      setNow(Date.now());
      setItems(data);
    }).catch(err => {
      if (!controller.signal.aborted) setError(getErrorMessage(err));
    });
    return () => controller.abort();
  }, [path, refresh, refreshSeq]);

  const restore = async (item: TrashedTask) => {
    setError("");
    setRestoring(item.id);
    try {
      await apiRequest<void>(`${path}/${item.id}/restore`, { method: "POST" });
      // A newly opened Trash page may have loaded before this restore finished.
      onRestored(item.id, !mounted.current);
      if (!mounted.current) return;
      setItems(current => current?.filter(task => task.id !== item.id) ?? null);
      pushToast({ title: t("trash.restored", { title: item.title }), tone: "success" });
    } catch (err) {
      if (mounted.current) setError(getErrorMessage(err));
    } finally {
      if (mounted.current) setRestoring(null);
    }
  };

  const query = search.trim().toLowerCase();
  const today = toDateInputValue(new Date(now).toISOString());
  const groups: Record<"today" | "earlier", TrashedTask[]> = { today: [], earlier: [] };
  // The API returns newest first. Group by local date, but measure retention in elapsed time.
  for (const item of items ?? []) {
    if (Date.parse(item.expiresAt) <= now || !item.title.toLowerCase().includes(query)) continue;
    const group = toDateInputValue(item.deletedAt) === today ? "today" : "earlier";
    groups[group].push(item);
  }
  const count = groups.today.length + groups.earlier.length;
  const loading = !items && !error;
  const compact = density === "compact";

  return (
    <>
      <AppHeader
        {...sidebarControls}
        title={t("tools.trash")}
        count={items ? count : null}
        description={t("trash.description")}
        actions={
          <Button
            variant="outline" aria-label={t("common.refresh")} title={t("common.refresh")}
            className="h-9 max-lg:size-11 max-lg:p-0 pointer-coarse:min-h-11"
            disabled={loading || !!restoring} aria-busy={loading}
            onClick={() => setRefresh(n => n + 1)}
          >
            <RefreshCw className={cn("size-4", loading && "motion-safe:animate-spin")} />
            <span className="hidden lg:inline">{t("common.refresh")}</span>
          </Button>
        }
      />
      <div className="flex-1 overflow-y-auto px-4 pt-2 [scrollbar-gutter:stable] sm:px-6 md:pt-4">
        <section className="task-list-width space-y-4 pb-8 text-sm" aria-label={t("tools.trash")}>
          <div className="relative sm:max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={searchRef} type="search" value={search} onChange={event => setSearch(event.target.value)}
              aria-label={t("trash.search")} placeholder={t("trash.search")}
              className="pl-9 max-lg:h-11 pointer-coarse:min-h-11"
            />
          </div>
          <p className="flex items-start gap-2 text-xs leading-5 text-text-secondary">
            <Info className="mt-0.5 size-4 shrink-0" />
            <span><span aria-hidden="true" className="md:hidden">{t("trash.description")} </span>{t("trash.permissions")}</span>
          </p>
          {error && (
            <div role="alert" className="flex items-center justify-between gap-2 rounded-xl border border-destructive/25 bg-destructive-soft px-4 py-3 text-xs wrap-anywhere text-danger-text">
              {error}
              <Button size="sm" variant="outline" className="max-lg:h-11" onClick={() => setRefresh(n => n + 1)}>
                {t("common.retry")}
              </Button>
            </div>
          )}
          {loading && <p role="status" className="py-8 text-center text-muted-foreground">{t("taskList.loadingAria")}</p>}
          {items && !count && (
            <div role="status" className="list-empty rounded-xl border border-dashed border-input bg-card/50">
              <div className="list-empty-icon"><Trash2 className="size-5" /></div>
              <h2 className="font-semibold">{query ? t("taskList.emptyFilteredTitle") : t("trash.empty")}</h2>
              {query && (
                <Button variant="outline" size="sm" className="mt-3 max-lg:h-11" onClick={() => {
                  setSearch("");
                  searchRef.current?.focus();
                }}>
                  {t("taskList.resetFilters")}
                </Button>
              )}
            </div>
          )}
          {(["today", "earlier"] as const).map(group => groups[group].length > 0 && (
            <div key={group}>
              <h2 className="mb-2 text-xs font-semibold text-text-secondary">
                {group === "today" ? t("calendar.today") : t("trash.earlier")}
              </h2>
              <ul className={compact ? "space-y-1" : "space-y-2"}>
                {groups[group].map(item => {
                  const days = Math.ceil((Date.parse(item.expiresAt) - now) / DAY_MS);
                  const deadline = t("trash.restoreBy", { date: formatDateTimeShort(item.expiresAt, locale) });
                  return (
                    <li key={item.id} data-glass-surface="task-row" className={cn(
                      "flex items-center gap-3 border border-border/75 bg-card px-3 shadow-[var(--shadow-sm)]",
                      compact ? "rounded-lg py-1.5" : "rounded-xl py-2.5",
                    )}>
                      <div className="min-w-0 flex-1">
                        <p className="font-medium wrap-anywhere">{item.title}</p>
                        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
                          <time dateTime={item.deletedAt}>
                            {t("trash.deletedAt", { date: formatDateTimeShort(item.deletedAt, locale) })}
                          </time>
                          <time dateTime={item.expiresAt} title={deadline}
                            className={cn(days <= 3 && "font-medium text-warning-text")}>
                            {days === 1 ? deadline : t("trash.daysLeft", { days })}
                          </time>
                        </div>
                      </div>
                      <Button variant="outline" size="sm" disabled={!!restoring} aria-busy={restoring === item.id}
                        className="max-lg:h-11 pointer-coarse:min-h-11"
                        onClick={() => void restore(item)} aria-label={t("trash.restoreTask", { title: item.title })}>
                        <RotateCcw className="size-3.5" /> {t("trash.restore")}
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </section>
      </div>
    </>
  );
}
