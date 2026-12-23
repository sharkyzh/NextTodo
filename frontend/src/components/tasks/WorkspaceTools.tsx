import { useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { BookMarked, ListChecks, SlidersHorizontal } from "lucide-react";
import type { TaskDto, ProjectDto, TagDto, WorkspaceMemberDto } from "@contracts/api";
import { useI18n } from "@/lib/i18n";
import { emptyRules, hasRules, ruleLabels, type TaskRules, type Rule } from "@/lib/taskRules";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TemplatesPanel } from "./TaskTemplates";
import { BulkPanel } from "./BulkPanel";

interface WorkspaceToolsProps {
  children?: ReactNode;
  templateTarget?: HTMLDivElement | null;
  workspaceId: string;
  userId: string;
  members: WorkspaceMemberDto[];
  projects: ProjectDto[];
  tags: TagDto[];
  tasks: TaskDto[];
  rules?: TaskRules;
  onApply: (rules?: TaskRules) => void;
  onSelect: (task: TaskDto) => void;
  onChanged: () => void;
}

function RulesEditor({ rules, onApply, projects, members, tags }: Pick<WorkspaceToolsProps, "rules" | "onApply" | "projects" | "members" | "tags">) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(rules ?? emptyRules);
  function toggle(key: Rule, type: "rules" | "exclude") {
    const next = {
      ...draft, rules: draft.rules.filter(k => k !== key), exclude: draft.exclude.filter(k => k !== key),
    };
    if (!draft[type].includes(key)) next[type].push(key);
    setDraft(next);
  }

  const groups = [
    ["projects", t("tools.groupProjects"), projects.map(p => [p.id, p.name])],
    ["people", t("tools.groupAssignees"), members.map(m => [m.userId, m.displayName])],
    ["tags", t("tools.groupTags"), tags.map(item => [item.id, item.name])],
  ] as const;

  return <div className="space-y-4 text-sm">
    <div className="flex flex-wrap items-center gap-2">
      <span>{t("tools.matchPrefix")}</span>
      <Select value={draft.match} onValueChange={match => {
        if (match === "all" || match === "any") setDraft({ ...draft, match });
      }}>
        <SelectTrigger aria-label={t("tools.matchModeAria")} className="h-9 max-lg:min-h-11 pointer-coarse:min-h-11">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{t("tools.matchAll")}</SelectItem>
          <SelectItem value="any">{t("tools.matchAny")}</SelectItem>
        </SelectContent>
      </Select>
    </div>
    <div className="grid gap-1 sm:grid-cols-2 sm:gap-x-6">
      {(Object.keys(ruleLabels) as Rule[]).map(key => {
        const ruleName = t(`rules.${key}`);
        return <div key={key} className="flex items-center justify-between border-b border-border py-1">
          <label className="flex min-h-8 items-center gap-2">
            <input type="checkbox" className="accent-primary" checked={draft.rules.includes(key)} onChange={() => toggle(key, "rules")} />
            {ruleName}
          </label>
          <Button size="xs" variant={draft.exclude.includes(key) ? "destructive" : "ghost"}
            aria-label={t("tools.excludeRuleAria", { rule: ruleName })}
            aria-pressed={draft.exclude.includes(key)} onClick={() => toggle(key, "exclude")}>
            {t("tools.exclude")}
          </Button>
        </div>;
      })}
    </div>
    {groups.map(([key, name, values]) => values.length > 0 && <fieldset key={key}>
      <legend className="mb-1 font-medium">{name}</legend>
      <div className="flex max-h-28 flex-wrap gap-x-4 gap-y-1 overflow-auto">
        {values.map(([id, label]) => <label key={id} className="flex min-w-0 items-center gap-1.5 py-1">
          <input type="checkbox" className="accent-primary" checked={draft[key].includes(id)} onChange={e => setDraft({
            ...draft, [key]: e.target.checked ? [...draft[key], id] : draft[key].filter(k => k !== id),
          })} />
          <span className="truncate">{label}</span>
        </label>)}
      </div>
    </fieldset>)}
    <p className="text-xs text-muted-foreground">{t("tools.rulesHint")}</p>
    <div className="flex justify-end gap-2">
      <Button variant="ghost" onClick={() => onApply(undefined)}>{t("tools.clearRules")}</Button>
      <Button onClick={() => onApply(hasRules(draft) ? draft : undefined)}>{t("tools.applyFilters")}</Button>
    </div>
  </div>;
}

export function WorkspaceTools(props: WorkspaceToolsProps) {
  const { t } = useI18n();
  const { workspaceId, userId, tasks, projects, members, tags, onChanged, rules, children, templateTarget } = props;
  const titles = {
    rules: t("tools.advancedFilters"),
    bulk: t("tools.bulkActions"),
    templates: t("tools.templates"),
  };
  const [panel, setPanel] = useState<keyof typeof titles | null>(null);
  const [busy, setBusy] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const openerRef = useRef<HTMLButtonElement>(null);
  const ruleCount = rules
    ? rules.rules.length + rules.exclude.length + rules.projects.length + rules.tags.length + rules.people.length
    : 0;

  function open(key: keyof typeof titles, opener: HTMLButtonElement) {
    openerRef.current = opener;
    setPanel(key);
  }

  const templates = (
    <Button type="button" size="sm" variant="ghost" aria-label={titles.templates} title={titles.templates}
      className="h-9 shrink-0 gap-1.5 px-2 text-xs text-text-secondary max-lg:size-11 max-lg:p-0 pointer-coarse:min-h-11"
      onClick={event => open("templates", event.currentTarget)}>
      <BookMarked className="size-3.5" aria-hidden="true" />
      <span className={templateTarget ? "hidden lg:inline" : "hidden @4xl:inline"}>{titles.templates}</span>
    </Button>
  );

  return <>
    <Button type="button" variant="ghost" aria-label={titles.rules} title={titles.rules}
      data-filter-active={ruleCount || undefined}
      aria-description={ruleCount ? t("header.activeFilterCount", { count: ruleCount }) : undefined}
      className={cn(
        "h-9 gap-1.5 px-2 text-xs text-text-secondary max-lg:min-h-11 pointer-coarse:min-h-11",
        ruleCount ? "border hover:bg-brand-badge-bg hover:text-primary" : "-ml-2",
      )}
      onClick={event => open("rules", event.currentTarget)}>
      <SlidersHorizontal className="size-3.5" aria-hidden="true" />
      <span className="hidden lg:inline">{t("header.filters")}</span>
      <span className="lg:hidden">{titles.rules}</span>
      {ruleCount > 0 && <span aria-hidden="true" className="font-semibold tabular-nums">{ruleCount}</span>}
    </Button>
    {children}
    <div className="ml-auto flex items-center gap-1">
      {templateTarget ? createPortal(templates, templateTarget) : templates}
      <Button type="button" variant="ghost" disabled={!tasks.length} aria-label={titles.bulk} title={titles.bulk}
        className="h-9 gap-1.5 px-2 text-xs text-text-secondary max-lg:min-h-11 pointer-coarse:min-h-11"
        onClick={event => open("bulk", event.currentTarget)}>
        <ListChecks className="size-3.5" aria-hidden="true" />
        {titles.bulk}
      </Button>
    </div>
    <Dialog open={panel !== null} onOpenChange={open => { if (!open && !busy) setPanel(null); }}>
      <DialogContent aria-describedby={undefined} className="max-h-[88dvh] overflow-y-auto sm:max-w-2xl"
        onOpenAutoFocus={event => {
          if (!openerRef.current) return;
          event.preventDefault();
          titleRef.current?.focus({ preventScroll: true });
        }}
        onCloseAutoFocus={event => {
          if (!openerRef.current) return;
          event.preventDefault();
          openerRef.current.focus({ preventScroll: true });
        }}>
        <DialogTitle ref={titleRef} tabIndex={-1} className="outline-none">
          {panel && titles[panel]}
        </DialogTitle>
        {panel === "rules" && <RulesEditor {...props} onApply={next => { props.onApply(next); setPanel(null); }} />}
        {panel === "templates" && <TemplatesPanel {...{ workspaceId, userId, projects, tags }} onCreated={task => {
          onChanged();
          openerRef.current = null;
          setPanel(null);
          props.onSelect(task);
        }} />}
        {panel === "bulk" && <BulkPanel {...{ workspaceId, tasks, projects, members, tags, onChanged }} onBusyChange={setBusy} />}
      </DialogContent>
    </Dialog>
  </>;
}
