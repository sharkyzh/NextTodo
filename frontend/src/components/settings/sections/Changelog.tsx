import { ChevronDown, History } from "lucide-react";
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

const channels = ["all", "stable", "beta"] as const;
const channelOf = (version: string) => version.includes("-beta.") ? "beta" : "stable";

export default function Changelog({ history = __NEXTTODO_CHANGELOG__ }: { history?: HistoryData }) {
  const { t } = useI18n();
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
        {channels.map(channel => {
          const entries = history.entries.filter(entry => channel === "all" || channelOf(entry.version) === channel);
          return (
            <TabsContent key={channel} value={channel} className="mt-4 min-w-0">
              {!entries.length && <p className="py-5 text-center text-sm text-text-secondary">{t("changelog.empty")}</p>}
              {entries.map((entry, index) => {
                const current = entry.version === history.version;
                return (
                  <details key={entry.version} open={current || index === 0}
                    className="group relative ml-1 border-l border-border pl-5 last:border-transparent">
                    <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-md text-sm hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                      <span aria-hidden className={cn("absolute -left-[5px] size-[9px] rounded-full",
                        current ? "bg-primary ring-4 ring-brand-soft" : "bg-muted-foreground")} />
                      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 py-2">
                        <span className="font-semibold tabular-nums [overflow-wrap:anywhere]">v{entry.version}</span>
                        {current && (
                          <span className="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-medium text-primary">
                            {t("changelog.current")}
                          </span>
                        )}
                        {entry.commit && <code className="text-xs text-muted-foreground">{entry.commit}</code>}
                      </span>
                      <ChevronDown aria-hidden className="mr-1 size-4 shrink-0 text-text-secondary transition-transform group-open:rotate-180 motion-reduce:transition-none" />
                    </summary>
                    <div className="space-y-3 pb-5 pt-1 text-sm text-text-secondary">
                      {!entry.groups.length && <p>{t("changelog.noChanges")}</p>}
                      {entry.groups.map(group => (
                        <div key={group.category}>
                          <h4 className="mb-1 font-medium text-foreground">{t(`changelog.${group.category}`)}</h4>
                          <ul className="list-disc space-y-1 pl-5 leading-relaxed [overflow-wrap:anywhere] marker:text-muted-foreground">
                            {group.items.map(item => <li key={item}>{item}</li>)}
                          </ul>
                        </div>
                      ))}
                    </div>
                  </details>
                );
              })}
            </TabsContent>
          );
        })}
      </Tabs>
    </SettingsCard>
  );
}
