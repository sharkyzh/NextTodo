import { useState } from "react";
import { BookMarked, ChartNoAxesColumn, ListChecks, SlidersHorizontal, Trash2 } from "lucide-react";
import type { TaskDto, ProjectDto, TagDto, WorkspaceMemberDto } from "@contracts/api";
import { useI18n } from "@/lib/i18n";
import { emptyRules, hasRules, ruleLabels, type TaskRules, type Rule } from "@/lib/taskRules";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { TemplatesPanel } from "./TaskTemplates";
import { TrashPanel } from "./TrashPanel";
import { WorkDashboard } from "./WorkDashboard";
import { BulkPanel } from "./BulkPanel";

interface WorkspaceToolsProps {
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
  const zh = useI18n().locale === "zh-CN";
  const [draft, setDraft] = useState(rules ?? emptyRules);
  function toggle(key: Rule, type: "rules" | "exclude") {
    const next = {
      ...draft, rules: draft.rules.filter(k => k !== key), exclude: draft.exclude.filter(k => k !== key),
    };
    if (!draft[type].includes(key)) next[type].push(key);
    setDraft(next);
  }

  const groups = [
    ["projects", zh ? "项目" : "Projects", projects.map(p => [p.id, p.name])],
    ["people", zh ? "负责人" : "Assignees", members.map(m => [m.userId, m.displayName])],
    ["tags", zh ? "标签" : "Tags", tags.map(t => [t.id, t.name])],
  ] as const;

  return <div className="space-y-4 text-sm">
    <div className="flex flex-wrap items-center gap-2">
      <span>{zh ? "在当前范围内匹配" : "Within the current scope, match"}</span>
      <select className="rounded-md border bg-background p-1.5" aria-label={zh ? "组合方式" : "Match mode"}
        value={draft.match} onChange={e => setDraft({ ...draft, match: e.target.value as "all" | "any" })}>
        <option value="all">{zh ? "全部条件" : "All conditions"}</option>
        <option value="any">{zh ? "任意条件" : "Any condition"}</option>
      </select>
    </div>
    <div className="grid gap-1 sm:grid-cols-2 sm:gap-x-6">
      {(Object.keys(ruleLabels) as Rule[]).map(key => <div key={key} className="flex items-center justify-between border-b py-1">
        <label className="flex min-h-8 items-center gap-2">
          <input type="checkbox" checked={draft.rules.includes(key)} onChange={() => toggle(key, "rules")} />
          {ruleLabels[key][zh ? 0 : 1]}
        </label>
        <Button size="xs" variant={draft.exclude.includes(key) ? "destructive" : "ghost"}
          aria-label={(zh ? "排除" : "Exclude ") + ruleLabels[key][zh ? 0 : 1]}
          aria-pressed={draft.exclude.includes(key)} onClick={() => toggle(key, "exclude")}>
          {zh ? "排除" : "Exclude"}
        </Button>
      </div>)}
    </div>
    {groups.map(([key, name, values]) => values.length > 0 && <fieldset key={key}>
      <legend className="mb-1 font-medium">{name}</legend>
      <div className="flex max-h-28 flex-wrap gap-x-4 gap-y-1 overflow-auto">
        {values.map(([id, label]) => <label key={id} className="flex min-w-0 items-center gap-1.5 py-1">
          <input type="checkbox" checked={draft[key].includes(id)} onChange={e => setDraft({
            ...draft, [key]: e.target.checked ? [...draft[key], id] : draft[key].filter(k => k !== id),
          })} />
          <span className="truncate">{label}</span>
        </label>)}
      </div>
    </fieldset>)}
    <p className="text-xs text-muted-foreground">{zh ? "同组多选匹配任一项，排除条件始终生效。应用后可通过「保存视图」复用。" : "Selections in a group match any item. Exclusions always apply. Save a view to reuse these rules."}</p>
    <div className="flex justify-end gap-2">
      <Button variant="ghost" onClick={() => onApply(undefined)}>{zh ? "清空条件" : "Clear rules"}</Button>
      <Button onClick={() => onApply(hasRules(draft) ? draft : undefined)}>{zh ? "应用筛选" : "Apply"}</Button>
    </div>
  </div>;
}

export function WorkspaceTools(props: WorkspaceToolsProps) {
  const zh = useI18n().locale === "zh-CN";
  const { workspaceId, userId, tasks, projects, members, tags, onChanged, rules } = props;
  const panels = [
    ["dashboard", ChartNoAxesColumn, zh ? "工作台" : "Dashboard"],
    ["rules", SlidersHorizontal, zh ? "高级筛选" : "Advanced filters"],
    ["bulk", ListChecks, zh ? "批量操作" : "Bulk actions"],
    ["templates", BookMarked, zh ? "任务模板" : "Templates"],
    ["trash", Trash2, zh ? "回收站" : "Trash"],
  ] as const;
  const [panel, setPanel] = useState<typeof panels[number][0] | null>(null);
  const [busy, setBusy] = useState(false);
  function select(task: TaskDto) {
    setPanel(null);
    props.onSelect(task);
  }
  return <>
    <div className="mb-3 flex flex-wrap items-center gap-1 text-muted-foreground">
      {panels.map(([key, Icon, label]) => <Button type="button" key={key} size="sm"
        variant={key === "rules" && hasRules(rules) ? "secondary" : "ghost"}
        disabled={key === "bulk" && !tasks.length}
        className="gap-1.5 px-2 text-xs max-md:min-h-10" onClick={() => setPanel(key)}>
        <Icon className="size-3.5" />{label}{key === "rules" && hasRules(rules) && " •"}
      </Button>)}
    </div>
    <Dialog open={panel !== null} onOpenChange={open => { if (!open && !busy) setPanel(null); }}>
      <DialogContent aria-describedby={undefined} className="max-h-[88dvh] overflow-y-auto sm:max-w-2xl">
        <DialogTitle>{panels.find(([key]) => key === panel)?.[2]}</DialogTitle>
        {panel === "rules" && <RulesEditor {...props} onApply={next => { props.onApply(next); setPanel(null); }} />}
        {panel === "templates" && <TemplatesPanel {...{ workspaceId, userId, projects, tags }} onCreated={task => { onChanged(); select(task); }} />}
        {panel === "trash" && <TrashPanel workspaceId={workspaceId} onRestored={onChanged} />}
        {panel === "bulk" && <BulkPanel {...{ workspaceId, tasks, projects, members, tags, onChanged }} onBusyChange={setBusy} />}
        {panel === "dashboard" && <WorkDashboard {...{ workspaceId, userId, projects, members }} onSelect={select} />}
      </DialogContent>
    </Dialog>
  </>;
}
