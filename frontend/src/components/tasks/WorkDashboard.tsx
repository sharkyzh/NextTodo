import { useEffect, useState } from "react";
import { ArrowUpRight, RefreshCw } from "lucide-react";
import type { ProjectDto, TaskDto, WorkspaceMemberDto } from "@contracts/api";
import { api } from "@/api/endpoints";
import { getErrorMessage } from "@/api/client";
import { Button } from "@/components/ui/button";
import { formatDateTimeShort, isTaskOverdue, toDateInputValue } from "@/lib/dates";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type DashboardProps = {
  workspaceId: string;
  userId: string;
  members: WorkspaceMemberDto[];
  projects: ProjectDto[];
  onSelect: (task: TaskDto) => void;
};

const priority = { urgent: 0, high: 1, medium: 2, low: 3, none: 4 };

export function WorkDashboard(props: DashboardProps) {
  return <Overview key={props.workspaceId + props.userId} {...props} />;
}

function Overview({ workspaceId, userId, members, projects, onSelect }: DashboardProps) {
  const { locale, t } = useI18n();
  const zh = locale === "zh-CN";
  const [personal, setPersonal] = useState(true);
  const [days, setDays] = useState(7);
  const [revision, setRevision] = useState(0);
  const [tasks, setTasks] = useState<TaskDto[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    setTasks(null);
    void api.tasks.list(workspaceId, { view: "all", includeCompleted: true, includeArchived: true }, controller.signal)
      .then(data => { if (!controller.signal.aborted) setTasks(data.items); })
      .catch(err => { if (!controller.signal.aborted) setError(getErrorMessage(err)); });
    return () => controller.abort();
  }, [workspaceId, revision]);

  const reload = () => setRevision(value => value + 1);
  if (error) return <div role="alert" className="space-y-2">
    <p className="text-sm text-destructive">{error}</p>
    <Button onClick={reload} size="sm" variant="outline">{t("common.retry")}</Button>
  </div>;
  if (!tasks) return <p role="status" className="text-sm text-muted-foreground">{zh ? "正在读取工作区任务…" : "Loading workspace tasks…"}</p>;

  const now = new Date();
  const midnight = (offset: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  const today = midnight(0).getTime();
  const tomorrow = midnight(1).getTime();
  const monday = midnight(-((now.getDay() + 6) % 7)).getTime();
  const scoped = personal ? tasks.filter(task => (task.assigneeId ?? task.createdByUserId) === userId) : tasks;
  const open = scoped.filter(task => task.status !== "done");
  const completed = scoped.filter(task => task.status === "done" && task.completedAt);
  const totals = new Map<string, number>();
  let thisWeek = 0;
  for (const task of completed) {
    const key = toDateInputValue(task.completedAt);
    totals.set(key, (totals.get(key) ?? 0) + 1);
    const at = Date.parse(task.completedAt!);
    if (at >= monday && at < tomorrow) thisWeek++;
  }
  const trend = Array.from({ length: days }, (_, i) => {
    const day = midnight(i + 1 - days);
    const key = toDateInputValue(day.toISOString());
    return { key, label: `${day.getMonth() + 1}/${day.getDate()}`, count: totals.get(key) ?? 0 };
  });
  const peak = Math.max(1, ...trend.map(day => day.count));
  const overdue = open.filter(task => isTaskOverdue(task, now))
    .sort((a, b) => Date.parse(a.dueAt!) - Date.parse(b.dueAt!));
  const focus = open.filter(task => {
    if (isTaskOverdue(task, now)) return false;
    const plannedToday = task.plannedStartAt && task.plannedEndAt &&
      Date.parse(task.plannedStartAt) < tomorrow && Date.parse(task.plannedEndAt) > today;
    return plannedToday || (task.dueAt && Date.parse(task.dueAt) < tomorrow);
  }).sort((a, b) => priority[a.priority] - priority[b.priority] ||
    Date.parse(a.plannedStartAt ?? a.dueAt!) - Date.parse(b.plannedStartAt ?? b.dueAt!));
  const progress = new Map<string, { done: number; total: number }>();
  const load = new Map<string, number>();
  for (const task of scoped) {
    const key = task.projectId ?? "";
    const counts = progress.get(key) ?? { done: 0, total: 0 };
    counts.total++;
    if (task.status === "done") counts.done++;
    progress.set(key, counts);
    const owner = task.assigneeId ?? "";
    if (task.status !== "done") load.set(owner, (load.get(owner) ?? 0) + 1);
  }
  const metrics = [
    [zh ? "待办" : "To do", open.filter(task => task.status === "todo").length],
    [zh ? "进行中" : "In progress", open.filter(task => task.status === "in_progress").length],
    [zh ? "本周完成" : "Done this week", thisWeek],
    [zh ? "已逾期" : "Overdue", overdue.length],
  ] as const;
  const section = "min-w-0 space-y-2 rounded-xl border border-border bg-background/70 p-3";
  const memberNames = new Map(members.map(m => [m.userId, m.displayName]));

  function taskList(title: string, items: TaskDto[], isRisk: boolean) {
    return <section className={section}>
      <h3 className="font-medium">{title} · {items.length}</h3>
      {!items.length && <p className="text-xs text-muted-foreground">{zh ? "暂无任务" : "No tasks"}</p>}
      <div className="max-h-48 divide-y divide-border overflow-y-auto">
        {items.map(task => <button key={task.id} type="button" onClick={() => onSelect(task)}
          className="flex w-full items-center gap-2 rounded-md px-1 py-2 text-left hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
          <span className="min-w-0 flex-1">
            <span className="block truncate">{task.title}</span>
            <span className={cn("block truncate text-xs", isRisk ? "text-destructive" : "text-muted-foreground")}>
              {!personal && (memberNames.get(task.assigneeId ?? "") ?? (zh ? "未分配" : "Unassigned"))}
              {!personal && " · "}
              {isRisk || !task.plannedStartAt ? (zh ? "截止 " : "Due ") : (zh ? "计划 " : "Planned ")}
              {formatDateTimeShort(isRisk ? task.dueAt! : task.plannedStartAt ?? task.dueAt!, locale)}
            </span>
          </span>
          <ArrowUpRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        </button>)}
      </div>
    </section>;
  }

  return <div className="space-y-3 text-sm">
    <div className="flex flex-wrap items-center gap-1">
      {[true, false].map(mine => <Button key={String(mine)} size="sm" aria-pressed={personal === mine}
        variant={personal === mine ? "default" : "ghost"} onClick={() => setPersonal(mine)}>
        {mine ? zh ? "个人" : "Personal" : zh ? "团队" : "Team"}
      </Button>)}
      <Button className="ml-auto" variant="ghost" size="icon-sm" aria-label={zh ? "刷新统计" : "Refresh dashboard"} onClick={reload}>
        <RefreshCw aria-hidden className="size-4" />
      </Button>
    </div>
    <p className="text-xs text-muted-foreground">{personal
      ? zh ? "统计指派给我和我创建的未分配任务，含归档。" : "Assigned to me or created by me without an assignee, including archived tasks."
      : zh ? "统计工作区全部任务，含归档。" : "All workspace tasks, including archived tasks."}</p>
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {metrics.map(([label, count], i) => <div key={label} className="rounded-lg bg-muted/70 p-3">
        <dt className="text-xs text-muted-foreground">{label}</dt>
        <dd className={cn("mt-1 text-xl font-semibold tabular-nums", i === 3 && count > 0 && "text-destructive")}>{count}</dd>
      </div>)}
    </dl>
    <section className={section}>
      <div className="flex flex-wrap items-center gap-1">
        <h3 className="mr-auto font-medium">{zh ? "完成趋势" : "Completed"} · {trend.reduce((sum, v) => sum + v.count, 0)}</h3>
        {[7, 30].map(period => <Button key={period} size="xs" aria-pressed={period === days}
          variant={period === days ? "outline" : "ghost"} onClick={() => setDays(period)}>
          {zh ? `近 ${period} 天` : `Last ${period} days`}
        </Button>)}
      </div>
      <ol className="flex h-28 items-end gap-0.5 border-b border-border">
        {trend.map(day => <li key={day.key} title={`${day.key} · ${day.count}`}
          className="group relative flex h-full min-w-0 flex-1 flex-col items-center justify-end">
          <span className="sr-only">{day.key} · {day.count}</span>
          {days === 7 && <span aria-hidden className="text-xs text-muted-foreground">{day.count}</span>}
          <div aria-hidden className={cn("w-3/4 max-w-10 rounded-t bg-primary group-hover:opacity-75", !day.count && "bg-muted")}
            style={{ height: day.count ? `${day.count / peak * 78}%` : 2 }} />
        </li>)}
      </ol>
      <div className="flex justify-between text-[11px] text-muted-foreground">
        {trend.map((day, i) => (days === 7 || i % 7 === 0 && i < 28 || i === days - 1) && <span key={day.key}>{day.label}</span>)}
      </div>
    </section>
    <div className="grid gap-3 sm:grid-cols-2">
      {taskList(zh ? "今日重点" : "Today’s focus", focus, false)}
      {taskList(zh ? "逾期风险" : "Overdue risks", overdue, true)}
    </div>
    <div className={cn("grid gap-3", !personal && "sm:grid-cols-2")}>
      <section className={section}>
        <h3 className="font-medium">{zh ? "项目进度" : "Project progress"}</h3>
        {!progress.size && <p className="text-xs text-muted-foreground">{zh ? "暂无任务" : "No tasks"}</p>}
        {[...projects, { id: "", name: zh ? "收件箱" : "Inbox" }].map(project => {
          const data = progress.get(project.id);
          if (!data) return null;
          const percent = Math.round(100 * data.done / data.total);
          return <div key={project.id} className="space-y-1">
            <div className="flex justify-between gap-2 text-xs">
              <span className="truncate">{project.name}</span>
              <span className="shrink-0 text-muted-foreground">{data.done}/{data.total} · {percent}%</span>
            </div>
            <div className="h-1.5 rounded-full bg-muted">
              <div className="h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
            </div>
          </div>;
        })}
      </section>
      {!personal && <section className={section}>
        <h3 className="font-medium">{zh ? "成员未完成任务" : "Open tasks by member"}</h3>
        {[...members, { userId: "", displayName: zh ? "未分配" : "Unassigned" }].map(member => (
          <div key={member.userId} className="flex justify-between gap-2 text-xs">
            <span className="truncate">{member.displayName}</span>
            <span className="tabular-nums">{load.get(member.userId) ?? 0}</span>
          </div>
        ))}
      </section>}
    </div>
  </div>;
}
