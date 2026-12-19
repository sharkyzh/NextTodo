import { useEffect, useMemo, useRef, useState } from "react";
import {
  DndContext, DragOverlay, MouseSensor, TouchSensor, pointerWithin,
  useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent,
} from "@dnd-kit/core";
import { GripVertical } from "lucide-react";
import type { TaskDto, UpdateTaskRequest } from "@contracts/api";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { toDateInputValue } from "@/lib/dates";

const minutesPerSlot = 30;
const slots = Array.from({ length: 24 * 60 / minutesPerSlot }, (_, index) => index * minutesPerSlot);
const clock = (minutes: number) =>
  String(Math.floor(minutes / 60)).padStart(2, "0") + ":" + String(minutes % 60).padStart(2, "0");
const wallMinutes = (date: Date) => date.getHours() * 60 + date.getMinutes();

interface Segment {
  task: TaskDto;
  start: number;
  end: number;
  lane: number;
  count: number;
  conflict: boolean;
  startsHere: boolean;
  endsHere: boolean;
}

// Clip cross-midnight plans to each local day and give overlapping plans separate lanes.
export function planSegments(tasks: TaskDto[], day: Date) {
  const tomorrow = new Date(day);
  tomorrow.setDate(day.getDate() + 1);
  const segments: Segment[] = [];
  for (const task of tasks) {
    if (task.isArchived || !task.plannedStartAt || !task.plannedEndAt) continue;
    const start = new Date(task.plannedStartAt);
    const end = new Date(task.plannedEndAt);
    if (end <= day || start >= tomorrow || start >= end) continue;
    const from = start < day ? 0 : wallMinutes(start);
    const to = end >= tomorrow ? 1440 : wallMinutes(end);
    segments.push({
      task, start: from, end: to, startsHere: start >= day, endsHere: end <= tomorrow,
      lane: 0, count: 1, conflict: false,
    });
  }
  segments.sort((a, b) => a.start - b.start || a.end - b.end);
  const lanes: Segment[] = [];
  let cluster: Segment[] = [];
  for (const item of segments) {
    if (lanes.every(last => last.end <= item.start)) {
      for (const previous of cluster) previous.count = lanes.length;
      lanes.length = 0;
      cluster = [];
    }
    for (const last of lanes) {
      if (last.end > item.start && last.task.assigneeId === item.task.assigneeId) {
        last.conflict = item.conflict = true;
      }
    }
    const free = lanes.findIndex(last => last.end <= item.start);
    item.lane = free === -1 ? lanes.length : free;
    lanes[item.lane] = item;
    cluster.push(item);
  }
  for (const item of cluster) item.count = lanes.length;
  return segments;
}

export function movePlan(task: TaskDto, target: string, resize: boolean): UpdateTaskRequest | null {
  if (task.status === "done" || task.isArchived) return null;
  if (target === "unscheduled") {
    return !resize && task.plannedStartAt ? { plannedStartAt: null, plannedEndAt: null } : null;
  }
  const point = new Date(target);
  if (!Number.isFinite(point.getTime())) return null;
  const previousStart = task.plannedStartAt && new Date(task.plannedStartAt);
  const previousEnd = task.plannedEndAt && new Date(task.plannedEndAt);
  if (resize) {
    point.setMinutes(point.getMinutes() + minutesPerSlot);
    if (!previousStart || point <= previousStart) return null;
    return { plannedStartAt: previousStart.toISOString(), plannedEndAt: point.toISOString() };
  }
  const duration = previousEnd && previousStart ? previousEnd.getTime() - previousStart.getTime() : 3_600_000;
  return { plannedStartAt: point.toISOString(), plannedEndAt: new Date(point.getTime() + duration).toISOString() };
}

function Slot({ day, minutes }: { day: Date; minutes: number }) {
  const date = new Date(day);
  date.setHours(0, minutes, 0, 0);
  const unavailable = wallMinutes(date) !== minutes;
  const { setNodeRef, isOver } = useDroppable({ id: unavailable ? "invalid-" + day.getTime() + minutes : date.toISOString() });
  return (
    <div ref={setNodeRef} className={cn("h-[30px] border-b border-border",
      minutes % 60 === 0 && "border-dashed border-border/50", unavailable && "bg-muted",
      !unavailable && isOver && "bg-brand-badge-bg text-center text-xs font-medium text-primary")}>
      {!unavailable && isOver && clock(minutes)}
    </div>
  );
}

function PlanCard({ task, day, segment, busy, onSelect }: {
  task: TaskDto; day?: Date; segment?: Segment; busy: boolean; onSelect: (task: TaskDto) => void;
}) {
  const { t } = useI18n();
  const disabled = busy || task.status === "done";
  const key = task.id + ":" + (day?.getTime() ?? "");
  const drag = useDraggable({ id: "move:" + key, disabled: disabled || segment?.startsHere === false });
  const resize = useDraggable({ id: "resize:" + key, disabled: disabled || !segment?.endsHere });
  const warning = segment?.conflict ? t("planning.conflict") : "";
  const range = segment ? clock(segment.start) + "–" + clock(segment.end) : "";
  const description = [task.title, task.assignee?.displayName, range, warning].filter(Boolean).join(" · ");
  return (
    <div ref={drag.setNodeRef} title={description}
      className={cn(
        "flex min-w-0 overflow-hidden rounded-md border text-xs",
        segment
          ? task.status === "done"
            ? "absolute bg-muted text-text-secondary line-through"
            : "absolute bg-active-surface text-primary"
          : task.status === "done"
            ? "bg-muted text-text-secondary line-through"
            : "bg-card text-foreground",
        segment?.conflict
          ? "border-warning/60 bg-warning-soft text-warning-text"
          : "border-border",
        (drag.isDragging || resize.isDragging) && "opacity-40",
      )}
      style={segment ? {
        top: segment.start, height: Math.max(22, segment.end - segment.start - 1),
        left: (100 * segment.lane / segment.count) + "%", width: (100 / segment.count) + "%",
      } : undefined}>
      {!disabled && segment?.startsHere !== false && (
        <button type="button" {...drag.attributes} {...drag.listeners} aria-label={t("planning.scheduleAria", { title: task.title })}
          className="shrink-0 cursor-grab touch-none px-0.5 text-muted-foreground hover:text-primary max-md:px-1.5">
          <GripVertical className="size-3.5" />
        </button>
      )}
      <button type="button" className={cn("min-w-0 flex-1 truncate px-1 text-left hover:underline", !segment && "py-2 max-md:min-h-11")}
        aria-label={description} onClick={() => onSelect(task)}>
        {warning && <span aria-hidden="true">⚠ </span>}{task.title}
        {segment && segment.end - segment.start >= 42 && <span className="block truncate text-[10px] tabular-nums">{range}</span>}
      </button>
      {!disabled && segment?.endsHere && (
        <button type="button" ref={resize.setNodeRef} {...resize.attributes} {...resize.listeners}
          aria-label={t("planning.resizeAria", { title: task.title })}
          className="absolute inset-x-1 bottom-0 h-2 cursor-ns-resize touch-none rounded-b border-b-2 border-current opacity-50 hover:opacity-100" />
      )}
    </div>
  );
}

function Unscheduled({ tasks, busy, onSelect }: { tasks: TaskDto[]; busy: boolean; onSelect: (task: TaskDto) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: "unscheduled" });
  const { t } = useI18n();
  return (
    <aside
      ref={setNodeRef}
      data-glass-surface="planning-panel"
      data-drop-over={isOver ? "true" : undefined}
      className={cn("space-y-1.5 overflow-y-auto rounded-lg border border-border bg-sidebar p-2 max-md:max-h-40", isOver && "bg-active-surface ring-1 ring-ring")}
    >
      <h3 className="px-1 text-xs font-semibold">{t("planning.unscheduled")} · {tasks.length}</h3>
      {tasks.map(task => <PlanCard key={task.id} task={task} busy={busy} onSelect={onSelect} />)}
    </aside>
  );
}

export function PlanningTimeline({ days, tasks, loading, onPatchTask, onSelectTask }: {
  days: Date[]; tasks: TaskDto[]; loading: boolean;
  onPatchTask: (id: string, patch: UpdateTaskRequest) => Promise<boolean>;
  onSelectTask: (task: TaskDto) => void;
}) {
  const { locale, t } = useI18n();
  const [moving, setMoving] = useState(false);
  const [active, setActive] = useState<TaskDto>();
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => { if (scroller.current) scroller.current.scrollTop = 7 * 60; }, []);
  const plans = useMemo(() => days.map(day => planSegments(tasks, day)), [days, tasks]);
  const unplanned = tasks.filter(task => !task.plannedStartAt && task.status !== "done" && !task.isArchived);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
  );
  const finish = async ({ over, active: drag }: DragEndEvent) => {
    setActive(undefined);
    if (!over || !active || moving || loading) return;
    const patch = movePlan(active, String(over.id), String(drag.id).startsWith("resize:"));
    if (!patch) return;
    setMoving(true);
    try {
      await onPatchTask(active.id, patch);
    } finally {
      setMoving(false);
    }
  };
  const header = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "numeric" });
  return (
    <DndContext sensors={sensors} collisionDetection={pointerWithin}
      onDragStart={({ active }) => setActive(tasks.find(task => task.id === String(active.id).split(":")[1]))}
      onDragCancel={() => setActive(undefined)} onDragEnd={finish}>
      <p className="mb-2 text-xs text-muted-foreground">{t("planning.hint")}</p>
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 md:h-[65vh] md:grid-cols-[12rem_minmax(0,1fr)]">
        <Unscheduled tasks={unplanned} busy={moving || loading} onSelect={onSelectTask} />
        <div
          ref={scroller}
          data-glass-surface="planning-panel"
          className="min-w-0 overflow-auto rounded-lg border border-border bg-background max-md:max-h-[57vh]"
        >
          <div className="grid" style={{ gridTemplateColumns: `3.25rem repeat(${days.length}, minmax(7rem, 1fr))` }}>
            <div className="sticky left-0 top-0 z-20 border-b border-border bg-sidebar" />
            {days.map(day => <div key={day.getTime()} className="sticky top-0 z-10 border-b border-l border-border bg-sidebar py-2 text-center text-xs font-medium">
              {header.format(day)}
            </div>)}
            <div className="sticky left-0 z-[1] bg-background text-center text-[11px] tabular-nums text-muted-foreground">
              {slots.filter(n => n % 60 === 0).map(n => <div className="h-[60px]" key={n}>{clock(n)}</div>)}
            </div>
            {days.map((day, i) => (
              <div className="relative border-l border-border" key={day.getTime()} data-plan-date={toDateInputValue(day.toISOString())}>
                {slots.map(minutes => <Slot key={minutes} day={day} minutes={minutes} />)}
                {plans[i].map(segment => <PlanCard key={segment.task.id} task={segment.task} day={day} segment={segment}
                  busy={moving || loading} onSelect={onSelectTask} />)}
              </div>
            ))}
          </div>
        </div>
      </div>
      <DragOverlay dropAnimation={null}>
        {active && <div className="truncate rounded bg-card p-1 text-xs opacity-80 shadow">{active.title}</div>}
      </DragOverlay>
    </DndContext>
  );
}
