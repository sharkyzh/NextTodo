import { type SyntheticEvent, useRef, useState } from "react";
import { ChevronDown, History, Layers } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { SettingsCard } from "../SettingsCard";

type Category = "breaking" | "security" | "feat" | "fix" | "perf" | "ui" | "docs" | "internal";
interface HistoryData {
  version: string;
  entries: {
    version: string;
    commit?: string;
    groups: { category: Category; items: string[] }[];
  }[];
}

declare const __NEXTTODO_CHANGELOG__: HistoryData;

type Entry = HistoryData["entries"][number];
type Channel = typeof channels[number];
const channels = ["all", "stable", "beta"] as const;
const channelOf = (version: string) => version.includes("-beta.") ? "beta" : "stable";
const baseOf = (version: string) => version.split("-beta.")[0];
const seriesPageSize = 10;
const stablePageSize = 20;

const improvement = "bg-[color-mix(in_srgb,var(--info-soft),var(--danger-soft))] text-[color:color-mix(in_srgb,var(--info-text),var(--danger-text))]";
const categoryStyle: Record<Category, string> = {
  feat: "bg-success-soft text-success-text",
  fix: "bg-warning-soft text-warning-text",
  security: "bg-warning-soft text-warning-text",
  breaking: "bg-destructive-soft text-danger-text",
  docs: "bg-info-soft text-info-text",
  ui: improvement,
  perf: improvement,
  internal: "bg-muted text-text-secondary",
};
const summaryClass = "flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-md px-1.5 py-1 text-sm hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden";
const chevron = <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none" />;

export default function Changelog({ history = __NEXTTODO_CHANGELOG__ }: { history?: HistoryData }) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [limits, setLimits] = useState<Record<string, number>>({});
  const nextFocus = useRef<string | null>(null);

  // Tabs unmount inactive panels. Keep each channel's disclosure state here.
  function disclosure(key: string, initial: boolean) {
    const open = expanded[key] ?? initial;
    return {
      open,
      onToggle(event: SyntheticEvent<HTMLDetailsElement>) {
        const value = event.currentTarget.open;
        if (value !== open) setExpanded(previous => ({ ...previous, [key]: value }));
      },
    };
  }

  function categoryBadge({ category, items }: Entry["groups"][number], full: boolean) {
    return (
      <Badge key={category} className={cn("rounded-md px-1.5 py-0 text-xs tabular-nums", categoryStyle[category])}>
        {full ? t(`changelog.${category}`) : t(`changelog.short.${category}`)} {items.length}
      </Badge>
    );
  }

  function renderEntry(entry: Entry, channel: Channel, first = false) {
    const current = entry.version === history.version;
    const key = `${channel}:${entry.version}`;
    const state = disclosure(key, current || first);
    return (
      <details key={key} {...state} className={cn("group relative", current && "mb-2 sm:pl-5")}>
        <summary
          ref={node => {
            if (node && nextFocus.current === key) {
              nextFocus.current = null;
              node.focus();
            }
          }}
          className={cn(summaryClass, "relative flex-wrap gap-y-1 sm:gap-x-3", current && "max-sm:pl-0")}
        >
          <span aria-hidden className={cn("absolute rounded-full", current
            ? "left-[-15px] size-2.5 bg-primary ring-4 ring-brand-soft max-sm:hidden"
            : "-left-[17px] size-2 bg-muted-foreground group-open:bg-primary sm:-left-[25px]")} />
          <span className={cn("font-semibold tabular-nums [overflow-wrap:anywhere]", current && "sm:text-base")}>
            v{entry.version}
          </span>
          {current ? (
            <Badge variant="brand" className="rounded-md px-1.5 py-0 text-xs">{t("changelog.current")}</Badge>
          ) : entry.groups.length > 0 && (
            <span className="flex flex-wrap gap-1 max-sm:order-last max-sm:w-full max-sm:pb-1">
              {entry.groups.map(group => categoryBadge(group, false))}
            </span>
          )}
          <span className="flex-1" />
          {entry.commit && <code className={cn("text-xs text-muted-foreground", current && "max-sm:hidden")}>{entry.commit}</code>}
          {chevron}
        </summary>
        {state.open && (
          <div className="space-y-3 px-1.5 pb-4 pt-1 text-sm text-text-secondary">
            {!entry.groups.length && <p>{t("changelog.noChanges")}</p>}
            {entry.groups.map(group => (
              <div key={group.category}>
                <h4 className="mb-1.5 font-medium text-foreground">
                  {current ? categoryBadge(group, true) : t(`changelog.${group.category}`)}
                </h4>
                <ul className="list-disc space-y-1 pl-5 leading-relaxed [overflow-wrap:anywhere] marker:text-muted-foreground">
                  {group.items.map(item => <li key={item}>{item}</li>)}
                </ul>
              </div>
            ))}
          </div>
        )}
      </details>
    );
  }

  function renderBatch(entries: Entry[], channel: Channel, key: string, initial: number) {
    const limit = limits[key] ?? initial;
    const remaining = entries.length - limit;
    const step = channel === "stable" ? stablePageSize : seriesPageSize;
    return (
      <>
        <div className="ml-2 border-l border-border pl-3 sm:pl-5">
          {entries.slice(0, limit).map((entry, i) => renderEntry(entry, channel, channel === "stable" && i === 0 && channelOf(history.version) !== channel))}
        </div>
        {remaining > 0 && (
          <Button
            variant="ghost"
            className="my-1 min-h-9 w-full text-primary tabular-nums max-lg:min-h-11 pointer-coarse:min-h-11"
            onClick={() => {
              nextFocus.current = `${channel}:${entries[limit].version}`;
              setLimits(previous => ({ ...previous, [key]: limit + step }));
            }}
          >
            {t(channel !== "stable" && remaining <= step ? "changelog.showRest" : "changelog.loadMore", { count: remaining })}
            <ChevronDown aria-hidden className="size-4" />
          </Button>
        )}
      </>
    );
  }

  const current = history.entries.find(entry => entry.version === history.version);
  function renderHistory(channel: Channel) {
    const installed = current && (channel === "all" || channelOf(current.version) === channel) ? current : undefined;
    const entries = history.entries.filter(entry =>
      entry.version !== history.version && (channel === "all" || channelOf(entry.version) === channel));
    if (!installed && !entries.length) {
      return <p className="py-10 text-center text-sm text-text-secondary">{t("changelog.empty")}</p>;
    }
    const series = new Map<string, Entry[]>();
    if (channel !== "stable") {
      for (const entry of entries) {
        const base = baseOf(entry.version);
        if (!series.has(base)) series.set(base, []);
        series.get(base)?.push(entry);
      }
    }
    return (
      <>
        {installed && renderEntry(installed, channel)}
        {channel === "stable" && renderBatch(entries, channel, channel, stablePageSize - (installed ? 1 : 0))}
        {Array.from(series, ([base, versions]) => {
          const key = `${channel}:series:${base}`;
          if (versions.length === 1 && versions[0].version === base) {
            return <div key={key} className="ml-2 border-l border-border pl-3 sm:pl-5">{renderEntry(versions[0], channel)}</div>;
          }
          const active = base === baseOf(history.version);
          const state = disclosure(key, active);
          return (
            <details key={key} {...state} className="group/series border-t border-border py-1.5 last:pb-0">
              <summary className={cn(summaryClass, "pl-0")}>
                <Layers aria-hidden className="size-[18px] shrink-0 text-primary" />
                <span className="flex-1 font-semibold tabular-nums">{t("changelog.series", { version: base })}</span>
                <span className="text-xs text-muted-foreground tabular-nums">{t("changelog.historyCount", { count: versions.length })}</span>
                <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open/series:rotate-180 motion-reduce:transition-none" />
              </summary>
              {state.open && renderBatch(versions, channel, key, active ? 3 : seriesPageSize)}
            </details>
          );
        })}
      </>
    );
  }

  return (
    <SettingsCard>
      <Tabs defaultValue={channelOf(history.version)}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="flex items-center gap-2 font-semibold">
            <History className="size-4 text-primary" aria-hidden />
            {t("changelog.title")}
          </h3>
          <TabsList className="grid grid-cols-3 max-sm:w-full" aria-label={t("changelog.title")}>
            {channels.map(channel => (
              <TabsTrigger key={channel} value={channel} className="max-lg:min-h-11 pointer-coarse:min-h-11">
                {t(`changelog.${channel}`)}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        {channels.map(channel => (
          <TabsContent key={channel} value={channel} className="mt-3 min-w-0">
            {renderHistory(channel)}
          </TabsContent>
        ))}
      </Tabs>
    </SettingsCard>
  );
}
