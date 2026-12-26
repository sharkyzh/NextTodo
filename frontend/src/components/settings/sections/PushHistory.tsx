import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, RefreshCw, RotateCcw } from "lucide-react";
import type { PushLogDto, PushLogPage, PushLogQuery, PushScope } from "@contracts/api";
import { getErrorMessage } from "@/api/client";
import { api } from "@/api/endpoints";
import { FilterToolbar } from "@/components/FilterToolbar";
import { PaginationBar, Table } from "@/components/admin/AdminControls";
import { AdminFilters } from "@/components/admin/AdminListToolbar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type Filters = {
  channelId: string;
  state: PushLogDto["state"] | "";
  kind: PushLogDto["kind"] | "";
};

const empty: Filters = { channelId: "", state: "", kind: "" };
const states: PushLogDto["state"][] = ["pending", "sent", "failed", "skipped"];

export function PushHistory({ workspaceId, scope, channels, events, onBack }: {
  workspaceId: string;
  scope: PushScope;
  channels: { value: string; label: string; icon: ReactNode }[];
  events: { value: PushLogDto["kind"]; label: string }[];
  onBack: () => void;
}) {
  const { t, locale } = useI18n();
  const heading = useRef<HTMLHeadingElement>(null);
  const [query, setQuery] = useState<PushLogQuery>({ page: 1, pageSize: 25 });
  const [result, setResult] = useState<PushLogPage>();
  const [error, setError] = useState("");
  const loading = !result && !error;
  const filtered = !!(query.channelId || query.state || query.kind);

  useEffect(() => { heading.current?.focus(); }, []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setError("");
    setResult(undefined);
    api.push(workspaceId, scope).history(query, signal).then(data => {
      if (signal.aborted) return;
      // Retention or channel removal can shrink the last page between requests.
      const lastPage = Math.max(1, Math.ceil(data.total / query.pageSize));
      if (query.page > lastPage) {
        setQuery({ ...query, page: lastPage });
        return;
      }
      setResult(data);
    }).catch((err: unknown) => {
      if (!signal.aborted) setError(getErrorMessage(err));
    });
    return () => controller.abort();
  }, [workspaceId, scope, query]);

  function apply(filters: Filters) {
    setQuery({
      page: 1, pageSize: query.pageSize,
      channelId: filters.channelId || undefined,
      state: filters.state || undefined,
      kind: filters.kind || undefined,
    });
  }

  function refresh() {
    setQuery({ ...query });
  }

  return (
    <div className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" className="h-9 px-2 max-lg:h-11" onClick={onBack}>
          <ArrowLeft aria-hidden className="size-4" />{t("push.back")}
        </Button>
        <h2 ref={heading} tabIndex={-1} className="rounded-md text-lg font-semibold focus-visible:outline-2 focus-visible:outline-ring">
          {t("push.history")}
        </h2>
        <Button variant="outline" className="ml-auto h-9 max-lg:h-11" aria-busy={loading} disabled={loading} onClick={refresh}>
          <RefreshCw aria-hidden className={cn("size-4", loading && "motion-safe:animate-spin")} />{t("common.refresh")}
        </Button>
      </div>
      <p className="text-xs text-text-secondary">{t("push.historyHint")}</p>
      <FilterToolbar className="flex flex-wrap items-center gap-1.5 space-y-0">
        <AdminFilters<Filters>
          filters={{ channelId: query.channelId ?? "", state: query.state ?? "", kind: query.kind ?? "" }}
          empty={empty}
          fields={[
            { key: "channelId", label: t("push.channels"), all: t("push.allChannels"), options: channels },
            { key: "state", label: t("admin.status"), all: t("admin.allStatuses"),
              options: states.map(state => ({ value: state, label: t(`push.${state}`) })) },
            { key: "kind", label: t("push.event"), all: t("push.allEvents"), options: events },
          ]}
          onChange={apply}
        />
        <Button variant="ghost" className="ml-auto h-9 max-lg:h-11" disabled={!filtered} onClick={() => apply(empty)}>
          <RotateCcw aria-hidden className="size-4" />{t("common.resetFilters")}
        </Button>
      </FilterToolbar>
      {loading && <p role="status" className="text-sm text-muted-foreground">{t("push.loading")}</p>}
      {error && (
        <div role="alert" className="flex items-center justify-between gap-2 rounded-xl border border-destructive/25 bg-destructive-soft px-4 py-3 text-xs text-danger-text">
          <span className="wrap-anywhere">{error}</span>
          <Button variant="outline" className="max-lg:h-11" onClick={refresh}>{t("common.retry")}</Button>
        </div>
      )}
      {result && (
        <div className="@container max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11">
          <Table
            headers={[
              { label: t("push.channels"), className: "md:w-1/4 md:pr-2 md:@xl:w-[30%]", cellClassName: "md:pr-2" },
              { label: t("push.event"), className: "md:px-2", cellClassName: "md:min-w-24 md:px-2 md:@xl:min-w-28" },
              { label: t("push.createdAt"), className: "md:px-2", cellClassName: "md:px-2" },
              { label: t("admin.status"), className: "md:px-2", cellClassName: "md:px-2" },
              { label: t("push.attemptCount"), align: "right", className: "md:w-px md:pl-2", cellClassName: "md:pl-2" },
            ]}
            empty={filtered ? (
              <>
                <p>{t("admin.emptyFiltered")}</p>
                <Button variant="outline" className="max-lg:h-11" onClick={() => apply(empty)}>{t("common.resetFilters")}</Button>
              </>
            ) : t("push.empty")}
            rows={result.items.map((log, index) => {
              const channel = channels.find(item => item.value === log.channelId);
              const time = new Date(log.createdAt);
              return {
                key: index,
                cells: [
                  <div className="flex items-center gap-2 font-medium md:@max-xl:text-xs">
                    {channel?.icon}<span className="min-w-0 wrap-anywhere">{channel?.label ?? log.channelName}</span>
                  </div>,
                  <span className="text-balance md:@max-xl:text-xs">{events.find(item => item.value === log.kind)?.label}</span>,
                  <time className="text-xs text-text-secondary" dateTime={log.createdAt}>
                    <span className="whitespace-nowrap">{time.toLocaleDateString(locale)}</span>{" "}
                    <span className="whitespace-nowrap">{time.toLocaleTimeString(locale)}</span>
                  </time>,
                  <div className="space-y-1">
                    <Badge variant={log.state === "failed" ? "destructive" : "secondary"} className={cn(
                      "text-xs", log.state === "sent" && "bg-success-soft text-success-text",
                      log.state === "pending" && "bg-warning-soft text-warning-text",
                    )}>{t(`push.${log.state}`)}</Badge>
                    {log.failure && <p className="text-xs text-danger-text">{t(`push.${log.failure}`)}</p>}
                  </div>,
                  <span className="block max-md:text-left">{log.attempts}</span>,
                ],
              };
            })}
          />
          <PaginationBar
            page={query.page}
            pageSize={query.pageSize}
            total={result.total}
            summary={t("admin.logCount", { total: result.total })}
            onPageChange={page => {
              heading.current?.focus();
              setQuery({ ...query, page });
            }}
          />
        </div>
      )}
    </div>
  );
}
