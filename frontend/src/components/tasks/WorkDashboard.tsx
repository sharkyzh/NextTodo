import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  CircleDot,
  Clock,
  FolderKanban,
  RefreshCw,
  TrendingUp,
  Users,
} from "lucide-react";
import type { ProjectDto, TaskDto, WorkspaceMemberDto } from "@contracts/api";
import { api } from "@/api/endpoints";
import { getErrorMessage } from "@/api/client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatDateTimeShort, isTaskOverdue, toDateInputValue } from "@/lib/dates";
import { useI18n } from "@/lib/i18n";
import { getSmartViewMeta } from "@/lib/taskMeta";
import { cn } from "@/lib/utils";

export type DashboardTaskSyncEntry = {
  task: TaskDto;
  seq: number;
  settledAt: number | null;
  readOrder?: number;
  created?: boolean;
};

export type DashboardTaskSync = {
  updated: ReadonlyMap<string, DashboardTaskSyncEntry>;
  deleted: ReadonlyMap<string, { seq: number; settledAt: number | null }>;
  settledSeq: number;
};

type DashboardProps = {
  workspaceId: string;
  userId: string;
  members: WorkspaceMemberDto[];
  projects: ProjectDto[];
  refreshSeq?: number;
  active?: boolean;
  onInitialLoad?: () => void;
  taskSync?: DashboardTaskSync;
  getSettledSeq?: () => number;
  getNextReadOrder?: () => number;
  reconcileFetchedItems?: (
    fetchedItems: TaskDto[],
    fetchReadOrder?: number,
  ) => TaskDto[];
  onSettledSync?: (
    fetchedAtSettledSeq: number,
    fetchedItems?: TaskDto[],
    fetchReadOrder?: number,
  ) => void;
  onSelect: (task: TaskDto, readOrder?: number) => void;
};

const priority = { urgent: 0, high: 1, medium: 2, low: 3, none: 4 };

export function WorkDashboard(props: DashboardProps) {
  return <Overview key={props.workspaceId + props.userId} {...props} />;
}

function Overview({
  workspaceId,
  userId,
  members,
  projects,
  refreshSeq = 0,
  active = true,
  onInitialLoad,
  taskSync,
  getSettledSeq,
  getNextReadOrder,
  reconcileFetchedItems,
  onSettledSync,
  onSelect,
}: DashboardProps) {
  const { locale, t } = useI18n();
  const [personal, setPersonal] = useState(true);
  const [days, setDays] = useState(7);
  const [revision, setRevision] = useState(0);
  const [tasks, setTasks] = useState<TaskDto[] | null>(null);
  const [tasksSettledSeq, setTasksSettledSeq] = useState(0);
  const [tasksReadOrder, setTasksReadOrder] = useState<number | undefined>(
    undefined,
  );
  const tasksLoadedRef = useRef(false);
  tasksLoadedRef.current = tasks !== null;
  const settledSeqRef = useRef(taskSync?.settledSeq ?? 0);
  settledSeqRef.current = taskSync?.settledSeq ?? 0;
  const getSettledSeqRef = useRef(getSettledSeq);
  getSettledSeqRef.current = getSettledSeq;
  const getNextReadOrderRef = useRef(getNextReadOrder);
  getNextReadOrderRef.current = getNextReadOrder;
  const reconcileFetchedItemsRef = useRef(reconcileFetchedItems);
  reconcileFetchedItemsRef.current = reconcileFetchedItems;
  const onSettledSyncRef = useRef(onSettledSync);
  onSettledSyncRef.current = onSettledSync;
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState("");

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const hasLoaded = tasksLoadedRef.current;
    const fetchStartSettledSeq = getSettledSeqRef.current
      ? getSettledSeqRef.current()
      : settledSeqRef.current;
    const fetchReadOrder = getNextReadOrderRef.current
      ? getNextReadOrderRef.current()
      : undefined;
    if (hasLoaded) {
      setRefreshing(true);
      setRefreshError("");
    } else {
      setError("");
    }
    void api.tasks.list(workspaceId, { view: "all", includeCompleted: true, includeArchived: true }, controller.signal)
      .then(data => {
        if (controller.signal.aborted) return;
        const reconciledItems = reconcileFetchedItemsRef.current
          ? reconcileFetchedItemsRef.current(data.items, fetchReadOrder)
          : data.items;
        setTasks(reconciledItems);
        if (!hasLoaded) onInitialLoad?.();
        setTasksSettledSeq(fetchStartSettledSeq);
        setTasksReadOrder(fetchReadOrder);
        setError("");
        setRefreshError("");
        onSettledSyncRef.current?.(fetchStartSettledSeq, data.items, fetchReadOrder);
      })
      .catch(err => {
        if (controller.signal.aborted) return;
        const message = getErrorMessage(err);
        if (tasksLoadedRef.current) {
          setRefreshError(message);
        } else {
          setError(message);
          onInitialLoad?.();
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setRefreshing(false);
        }
      });
    return () => controller.abort();
  }, [workspaceId, revision, refreshSeq, active, onInitialLoad]);

  const reload = () => setRevision(value => value + 1);
  if (error && !tasks) return <Card role="alert" className="space-y-3 rounded-xl p-5 shadow-[var(--shadow-sm)]">
    <p className="text-sm text-danger-text">{error}</p>
    <Button onClick={reload} size="sm" variant="outline">{t("common.retry")}</Button>
  </Card>;
  if (!tasks) return <Card role="status" className="rounded-xl p-6 text-sm text-muted-foreground shadow-[var(--shadow-sm)]">
    {t("dashboard.loading")}
  </Card>;

  const effectiveTasks: TaskDto[] = (() => {
    if (!taskSync || (taskSync.updated.size === 0 && taskSync.deleted.size === 0)) {
      return tasks;
    }
    const seen = new Set<string>();
    const merged: TaskDto[] = [];
    for (const task of tasks) {
      seen.add(task.id);
      const del = taskSync.deleted.get(task.id);
      if (del && (del.settledAt === null || del.settledAt > tasksSettledSeq)) {
        continue;
      }
      const upd = taskSync.updated.get(task.id);
      if (upd && (upd.settledAt === null || upd.settledAt > tasksSettledSeq)) {
        merged.push(upd.task);
      } else {
        merged.push(task);
      }
    }
    for (const [id, upd] of taskSync.updated) {
      if (
        !seen.has(id) &&
        upd.created &&
        upd.task.workspaceId === workspaceId &&
        (upd.settledAt === null || upd.settledAt > tasksSettledSeq)
      ) {
        const del = taskSync.deleted.get(id);
        if (!del || (del.settledAt !== null && del.settledAt <= tasksSettledSeq)) {
          merged.push(upd.task);
        }
      }
    }
    return merged;
  })();

  const now = new Date();
  const midnight = (offset: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  const today = midnight(0).getTime();
  const tomorrow = midnight(1).getTime();
  const monday = midnight(-((now.getDay() + 6) % 7)).getTime();
  const scoped = personal ? effectiveTasks.filter(task => (task.assigneeId ?? task.createdByUserId) === userId) : effectiveTasks;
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
    {
      label: t("dashboard.metricTodo"),
      count: open.filter(task => task.status === "todo").length,
      icon: CircleDot,
      iconClass: "bg-muted text-text-secondary",
      valueClass: "text-foreground",
    },
    {
      label: t("dashboard.metricInProgress"),
      count: open.filter(task => task.status === "in_progress").length,
      icon: Clock,
      iconClass: "bg-brand-soft text-primary",
      valueClass: "text-foreground",
    },
    {
      label: t("dashboard.metricDoneThisWeek"),
      count: thisWeek,
      icon: CheckCircle2,
      iconClass: "bg-success-soft text-success-text",
      valueClass: "text-foreground",
    },
    {
      label: t("dashboard.metricOverdue"),
      count: overdue.length,
      icon: AlertTriangle,
      iconClass: overdue.length > 0 ? "bg-destructive-soft text-danger-text" : "bg-muted text-muted-foreground",
      valueClass: overdue.length > 0 ? "text-danger-text" : "text-foreground",
    },
  ] as const;
  const memberNames = new Map(members.map(m => [m.userId, m.displayName]));
  const inboxLabel = getSmartViewMeta("inbox", locale).label;

  function taskList(title: string, items: TaskDto[], isRisk: boolean) {
    return <Card className="min-w-0 space-y-3 rounded-xl p-4 shadow-[var(--shadow-sm)] sm:p-5">
      <div className="flex items-center gap-2">
        <span
          aria-hidden="true"
          className={cn(
            "grid size-7 shrink-0 place-items-center rounded-lg",
            isRisk && items.length > 0
              ? "bg-destructive-soft text-danger-text"
              : "bg-brand-soft text-primary",
          )}
        >
          {isRisk ? <AlertTriangle className="size-3.5" /> : <Clock className="size-3.5" />}
        </span>
        <h3 className="text-sm font-semibold text-foreground">{title} · {items.length}</h3>
      </div>
      {!items.length && <p className="py-2 text-xs text-muted-foreground">{t("dashboard.noTasks")}</p>}
      <div className="max-h-56 divide-y divide-border overflow-y-auto">
        {items.map(task => <button key={task.id} type="button" onClick={() => tasksReadOrder !== undefined ? onSelect(task, tasksReadOrder) : onSelect(task)}
          className="group flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium text-foreground">{task.title}</span>
            <span className={cn("mt-0.5 block truncate text-xs", isRisk ? "text-danger-text" : "text-muted-foreground")}>
              {!personal && (memberNames.get(task.assigneeId ?? "") ?? t("dashboard.unassigned"))}
              {!personal && " · "}
              {isRisk || !task.plannedStartAt ? t("dashboard.duePrefix") : t("dashboard.plannedPrefix")}
              {formatDateTimeShort(isRisk ? task.dueAt! : task.plannedStartAt ?? task.dueAt!, locale)}
            </span>
          </span>
          <ArrowUpRight aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-primary" />
        </button>)}
      </div>
    </Card>;
  }

  return <div className="space-y-4 text-sm" aria-busy={refreshing}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <div
          role="group"
          aria-label={t("dashboard.scopeAria")}
          data-glass-surface="segmented"
          className="inline-grid grid-cols-2"
        >
          {[true, false].map(mine => (
            <button
              key={String(mine)}
              type="button"
              aria-pressed={personal === mine}
              onClick={() => setPersonal(mine)}
              className="h-7 rounded-md px-3 text-xs whitespace-nowrap max-md:h-11"
            >
              {mine ? t("dashboard.personal") : t("dashboard.team")}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          {personal ? t("dashboard.personalScopeDesc") : t("dashboard.teamScopeDesc")}
        </p>
      </div>
      <Button
        variant="outline"
        size="icon-sm"
        aria-label={t("dashboard.refreshAria")}
        onClick={() => {
          if (!refreshing) reload();
        }}
      >
        <RefreshCw aria-hidden className={cn("size-4", refreshing && "motion-safe:animate-spin")} />
      </Button>
    </div>

    {refreshError && (
      <div
        role="alert"
        className="flex items-center justify-between gap-3 rounded-xl border border-destructive/25 bg-destructive-soft px-4 py-3 text-xs text-danger-text"
      >
        <span className="flex min-w-0 items-center gap-2">
          <AlertTriangle aria-hidden="true" className="size-4 shrink-0" />
          <span className="min-w-0 wrap-anywhere">{refreshError}</span>
        </span>
        <Button
          variant="outline"
          size="xs"
          onClick={reload}
          className="h-7 shrink-0 px-2.5 text-xs"
        >
          {t("common.retry")}
        </Button>
      </div>
    )}

    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {metrics.map(({ label, count, icon: Icon, iconClass, valueClass }) => (
        <Card key={label} className="rounded-xl p-4 shadow-[var(--shadow-sm)]">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <dt className="text-xs font-medium text-text-secondary">{label}</dt>
              <dd className={cn("mt-1.5 text-2xl font-semibold tracking-tight tabular-nums", valueClass)}>
                {count}
              </dd>
            </div>
            <span
              aria-hidden="true"
              className={cn("grid size-8 shrink-0 place-items-center rounded-lg", iconClass)}
            >
              <Icon className="size-4" />
            </span>
          </div>
        </Card>
      ))}
    </dl>

    <Card className="min-w-0 space-y-3 rounded-xl p-4 shadow-[var(--shadow-sm)] sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-lg bg-brand-soft text-primary">
          <TrendingUp className="size-3.5" />
        </span>
        <h3 className="mr-auto text-sm font-semibold text-foreground">
          {t("dashboard.completedTrend")} · {trend.reduce((sum, v) => sum + v.count, 0)}
        </h3>
        <div
          role="group"
          aria-label={t("dashboard.periodAria")}
          data-glass-surface="segmented"
          className="inline-grid grid-cols-2"
        >
          {[7, 30].map(period => (
            <button
              key={period}
              type="button"
              aria-pressed={period === days}
              onClick={() => setDays(period)}
              className="h-7 rounded-md px-2.5 text-xs whitespace-nowrap max-md:h-11"
            >
              {t("dashboard.lastDays", { days: period })}
            </button>
          ))}
        </div>
      </div>
      <ol className="flex h-32 items-end gap-1 border-b border-border bg-linear-to-t from-muted/40 to-transparent pt-2">
        {trend.map(day => <li key={day.key} title={`${day.key} · ${day.count}`}
          className="group relative flex h-full min-w-0 flex-1 flex-col items-center justify-end">
          <span className="sr-only">{day.key} · {day.count}</span>
          {days === 7 && <span aria-hidden className="mb-1 text-[11px] text-muted-foreground tabular-nums">{day.count}</span>}
          <div aria-hidden className={cn("w-3/4 max-w-10 rounded-t transition-opacity bg-primary group-hover:opacity-80", !day.count && "bg-border/80")}
            style={{ height: day.count ? `${Math.max(day.count / peak * 78, 8)}%` : 2 }} />
        </li>)}
      </ol>
      <div className="flex justify-between text-[11px] text-muted-foreground tabular-nums">
        {trend.map((day, i) => (days === 7 || i % 7 === 0 && i < 28 || i === days - 1) && <span key={day.key}>{day.label}</span>)}
      </div>
    </Card>

    <div className="grid gap-4 sm:grid-cols-2">
      {taskList(t("dashboard.todayFocus"), focus, false)}
      {taskList(t("dashboard.overdueRisks"), overdue, true)}
    </div>

    <div className={cn("grid gap-4", !personal && "sm:grid-cols-2")}>
      <Card className="min-w-0 space-y-3 rounded-xl p-4 shadow-[var(--shadow-sm)] sm:p-5">
        <div className="flex items-center gap-2">
          <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-lg bg-brand-soft text-primary">
            <FolderKanban className="size-3.5" />
          </span>
          <h3 className="text-sm font-semibold text-foreground">{t("dashboard.projectProgress")}</h3>
        </div>
        {!progress.size && <p className="text-xs text-muted-foreground">{t("dashboard.noTasks")}</p>}
        <div className="space-y-2.5">
          {[...projects, { id: "", name: inboxLabel, color: "var(--primary)" }].map(project => {
            const data = progress.get(project.id);
            if (!data) return null;
            const percent = Math.round(100 * data.done / data.total);
            return <div key={project.id} className="space-y-1">
              <div className="flex justify-between gap-2 text-xs">
                <span className="flex min-w-0 items-center gap-1.5 font-medium text-foreground">
                  <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ backgroundColor: project.color }} />
                  <span className="truncate">{project.name}</span>
                </span>
                <span className="shrink-0 text-text-secondary tabular-nums">{data.done}/{data.total} · {percent}%</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${percent}%` }} />
              </div>
            </div>;
          })}
        </div>
      </Card>
      {!personal && <Card className="min-w-0 space-y-3 rounded-xl p-4 shadow-[var(--shadow-sm)] sm:p-5">
        <div className="flex items-center gap-2">
          <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-lg bg-info-soft text-info-text">
            <Users className="size-3.5" />
          </span>
          <h3 className="text-sm font-semibold text-foreground">{t("dashboard.memberOpenTasks")}</h3>
        </div>
        <div className="divide-y divide-border">
          {[...members, { userId: "", displayName: t("dashboard.unassigned") }].map(member => (
            <div key={member.userId} className="flex items-center justify-between gap-2 py-2 text-xs first:pt-0 last:pb-0">
              <span className="truncate font-medium text-foreground">{member.displayName}</span>
              <span className="rounded-md bg-muted px-2 py-0.5 font-medium text-text-secondary tabular-nums">
                {load.get(member.userId) ?? 0}
              </span>
            </div>
          ))}
        </div>
      </Card>}
    </div>
  </div>;
}
