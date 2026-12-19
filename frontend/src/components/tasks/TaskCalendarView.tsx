import { useMemo, useState, type ReactNode } from "react";
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import type { ProjectDto, TaskDto, UpdateTaskRequest } from "@contracts/api";
import { PlanningTimeline } from "./PlanningTimeline";
import { Check, ChevronLeft, ChevronRight, GripVertical, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isTaskOverdue, toDateInputValue } from "@/lib/dates";
import { useI18n } from "@/lib/i18n";
import { getTaskCalendarDays, stepTaskCalendar, type TaskCalendarMode } from "@/lib/taskCalendar";
import { getPriorityMeta } from "@/lib/taskMeta";
import { useIsDesktop } from "@/lib/useMediaQuery";
import { cn } from "@/lib/utils";

interface TaskCalendarViewProps {
  date: Date;
  mode: TaskCalendarMode;
  tasks: TaskDto[];
  projectsById?: Map<string, ProjectDto>;
  loading: boolean;
  onChangeDate: (date: Date) => void;
  onChangeMode: (mode: TaskCalendarMode) => void;
  onAddTask: (date: Date) => void;
  onSelectTask: (task: TaskDto) => void;
  onMoveTask: (task: TaskDto, day: Date) => Promise<void>;
  onPatchTask: (id: string, patch: UpdateTaskRequest) => Promise<boolean>;
}

function CalendarTask({ task, project, onSelect, moving }: {
  task: TaskDto;
  project?: ProjectDto;
  onSelect: (task: TaskDto) => void;
  moving: boolean;
}) {
  const { locale, t } = useI18n();
  const done = task.status === "done";
  const overdue = isTaskOverdue(task);
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } = useDraggable({
    id: task.id,
    disabled: done || moving,
  });
  const due = task.dueAt ? new Date(task.dueAt) : null;
  const time = due && (due.getHours() !== 23 || due.getMinutes() !== 59)
    ? due.toLocaleTimeString(locale === "zh-CN" ? "zh-CN" : "en-US", { hour: "2-digit", minute: "2-digit" })
    : null;
  const priorityMeta =
    !done && (task.priority === "urgent" || task.priority === "high")
      ? getPriorityMeta(task.priority, locale)
      : null;

  return (
    <div
      ref={setNodeRef}
      className={cn(
        "flex min-w-0 items-stretch rounded-md border border-border bg-card text-foreground",
        done && "bg-muted/40 text-text-secondary",
        overdue && "border-destructive/30 border-l-[3px] border-l-destructive bg-destructive-soft text-foreground",
        isDragging && "opacity-40",
      )}
    >
      <button
        type="button"
        title={task.title}
        onClick={() => onSelect(task)}
        className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 rounded-md px-2 py-1 text-left text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring max-lg:min-h-10"
      >
        {done && <Check className="size-3 shrink-0" aria-hidden="true" />}
        {project && (
          <span
            aria-hidden="true"
            data-calendar-project-dot={project.id}
            className="size-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: project.color }}
          />
        )}
        {priorityMeta && (
          <span
            aria-hidden="true"
            data-calendar-priority-dot={task.priority}
            className={cn(
              "size-1.5 shrink-0 rotate-45 rounded-[1px]",
              task.priority === "urgent" ? "bg-destructive" : "bg-warning",
            )}
          />
        )}
        <span className={cn("min-w-0 truncate", done && "line-through")}>{task.title}</span>
        <span
          className={cn(
            "flex shrink-0 items-center gap-1 text-[11px] tabular-nums",
            overdue
              ? "text-danger-text"
              : done
                ? "text-text-secondary"
                : "text-muted-foreground",
          )}
        >
          {time && <span>{time}</span>}
          {project && <span className="sr-only">{project.name}</span>}
          {priorityMeta && <span className="sr-only">{priorityMeta.label}</span>}
          {done && <span className="sr-only">{t("calendar.completed")}</span>}
          {overdue && <span className="font-medium text-danger-text">{t("calendar.overdue")}</span>}
        </span>
      </button>
      {!done && (
        <button
          ref={setActivatorNodeRef}
          {...listeners}
          type="button"
          tabIndex={-1}
          disabled={moving}
          aria-label={t("calendar.dragTask", { title: task.title })}
          aria-describedby={attributes["aria-describedby"]}
          className="flex w-6 shrink-0 touch-none cursor-grab items-center justify-center rounded-r-md text-muted-foreground hover:bg-accent active:cursor-grabbing disabled:cursor-default max-lg:w-11"
        >
          <GripVertical className="size-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

function CalendarDay({ id, desktop, outsideMonth, children }: {
  id: string;
  desktop: boolean;
  outsideMonth: boolean;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <div
      ref={setNodeRef}
      data-calendar-date={id}
      data-drop-target={isOver || undefined}
      className={cn(
        "group/day min-w-0 bg-background",
        desktop && "min-h-28 p-1.5",
        outsideMonth && "bg-muted text-muted-foreground",
        isOver && "relative z-10 bg-active-surface text-text-secondary ring-2 ring-inset ring-ring",
      )}
    >
      {children}
    </div>
  );
}

export function TaskCalendarView({
  date, mode, tasks, projectsById, loading, onChangeDate, onChangeMode, onAddTask, onSelectTask, onMoveTask, onPatchTask,
}: TaskCalendarViewProps) {
  const { locale, t } = useI18n();
  const desktop = useIsDesktop();
  const days = useMemo(() => getTaskCalendarDays(date, mode), [date, mode]);
  const [expandedDay, setExpandedDay] = useState<string | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
  );

  const tasksByDay = useMemo(() => {
    const byDay = new Map<string, TaskDto[]>();
    if (loading) return byDay;
    for (const task of tasks) {
      const key = toDateInputValue(task.dueAt);
      if (!key || task.isArchived) continue;
      const items = byDay.get(key);
      if (items) items.push(task);
      else byDay.set(key, [task]);
    }
    for (const items of byDay.values()) {
      // Within a day, deadline order already puts overdue open tasks first.
      items.sort((a, b) =>
        (mode === "month" ? Number(a.status === "done") - Number(b.status === "done") : 0) ||
        Date.parse(a.dueAt!) - Date.parse(b.dueAt!),
      );
    }
    return byDay;
  }, [tasks, loading, mode]);

  const activeTask = tasks.find((task) => task.id === draggedId);
  const selectedKey = toDateInputValue(date.toISOString());
  const todayKey = toDateInputValue(new Date().toISOString());
  const currentTasks = tasksByDay.get(selectedKey) ?? [];
  const intlLocale = locale === "zh-CN" ? "zh-CN" : "en-US";
  const fullDate = new Intl.DateTimeFormat(intlLocale, { dateStyle: "full" });
  const rangeDate = new Intl.DateTimeFormat(intlLocale, { dateStyle: "medium" });
  const monthTitle = new Intl.DateTimeFormat(intlLocale, { month: "long", year: "numeric" });
  const weekday = new Intl.DateTimeFormat(intlLocale, { weekday: "short" });
  const planning = mode === "day" || mode === "agenda";
  const period = mode === "month" ? monthTitle.format(date) : mode === "day" ? fullDate.format(date) : rangeDate.formatRange(days[0], days[6]);
  const labels = {
    month: t("calendar.month"), week: t("calendar.week"),
    day: t("calendar.dayPlan"),
    agenda: t("calendar.weekPlan"),
  };
  const findDay = (id: UniqueIdentifier) => days.find((day) => toDateInputValue(day.toISOString()) === id);
  const taskTitle = (id: UniqueIdentifier) => tasks.find((task) => task.id === id)?.title ?? "";
  const dayTitle = (id: UniqueIdentifier) => {
    const day = findDay(id);
    return day ? fullDate.format(day) : String(id);
  };

  const handleDragEnd = async ({ active, over }: DragEndEvent) => {
    setDraggedId(null);
    if (!over || moving) return;
    const task = tasks.find((item) => item.id === active.id);
    const day = findDay(over.id);
    if (!task?.dueAt || task.status === "done" || !day || toDateInputValue(task.dueAt) === over.id) return;

    setMoving(true);
    try {
      await onMoveTask(task, day);
    } finally {
      setMoving(false);
    }
  };

  const renderTasks = (items: TaskDto[]) => items.map((task) => (
    <CalendarTask
      key={task.id}
      task={task}
      project={task.projectId ? projectsById?.get(task.projectId) : undefined}
      onSelect={onSelectTask}
      moving={moving}
    />
  ));

  return (
    <section data-calendar-view className="mx-auto max-w-screen-2xl pb-5" aria-label={t("calendar.title")} aria-busy={loading}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 className="text-base font-semibold tabular-nums text-foreground" aria-live="polite">{period}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label={t("header.viewModeAria")}
            className="inline-flex max-w-full flex-wrap"
            data-glass-surface="segmented"
            data-segmented-count="multi"
          >
            {(["month", "week", "day", "agenda"] as const).map((item) => (
              <Button
                key={item}
                type="button"
                size="sm"
                variant="ghost"
                aria-pressed={mode === item}
                className="rounded-md max-lg:min-h-11 max-sm:px-2"
                onClick={() => onChangeMode(item)}
              >
                {labels[item]}
              </Button>
            ))}
          </div>
          <div className="flex items-center gap-1">
            <Button type="button" variant="outline" size="icon-sm" onClick={() => onChangeDate(stepTaskCalendar(date, mode, -1))} aria-label={mode === "day" ? t("calendar.previousDay") : t(mode === "month" ? "calendar.previousMonth" : "calendar.previousWeek")}>
              <ChevronLeft aria-hidden="true" />
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => onChangeDate(new Date())}>{t("calendar.today")}</Button>
            <Button type="button" variant="outline" size="icon-sm" onClick={() => onChangeDate(stepTaskCalendar(date, mode, 1))} aria-label={mode === "day" ? t("calendar.nextDay") : t(mode === "month" ? "calendar.nextMonth" : "calendar.nextWeek")}>
              <ChevronRight aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>

      {planning ? (
        <PlanningTimeline days={days} tasks={tasks} loading={loading} onPatchTask={onPatchTask} onSelectTask={onSelectTask} />
      ) : <DndContext
        sensors={sensors}
        collisionDetection={pointerWithin}
        autoScroll={desktop}
        accessibility={{
          screenReaderInstructions: { draggable: t("calendar.dragInstructions") },
          announcements: {
            onDragStart: ({ active }) => t("dnd.dragStart", { title: taskTitle(active.id) }),
            onDragOver: ({ active, over }) => over
              ? t("dnd.dragOver", { title: taskTitle(active.id), target: dayTitle(over.id) })
              : t("dnd.dragOverNone", { title: taskTitle(active.id) }),
            onDragEnd: ({ active, over }) => over
              ? t("dnd.dragEnd", { title: taskTitle(active.id), target: dayTitle(over.id) })
              : t("dnd.dragEndNone", { title: taskTitle(active.id) }),
            onDragCancel: ({ active }) => t("dnd.dragCancel", { title: taskTitle(active.id) }),
          },
        }}
        onDragStart={({ active }) => setDraggedId(String(active.id))}
        onDragCancel={() => setDraggedId(null)}
        onDragEnd={handleDragEnd}
      >
        <div data-glass-surface="calendar" className="overflow-hidden rounded-xl border border-border bg-border max-lg:sticky max-lg:top-0 max-lg:z-10">
          <div className="grid grid-cols-7 bg-background text-center text-xs font-medium text-muted-foreground glass:bg-transparent">
            {days.slice(0, 7).map((day) => <div key={day.toISOString()} className="py-1.5">{weekday.format(day)}</div>)}
          </div>
          <div className="grid grid-cols-7 gap-px border-t border-border bg-border">
            {days.map((day) => {
              const id = toDateInputValue(day.toISOString());
              const items = tasksByDay.get(id) ?? [];
              const selected = selectedKey === id;
              const today = todayKey === id;
              const outsideMonth = mode === "month" && day.getMonth() !== date.getMonth();
              const expanded = expandedDay === id;
              const visible = mode === "month" && !expanded ? items.slice(0, 3) : items;
              const dayLabel = fullDate.format(day);
              return (
                <CalendarDay key={id} id={id} desktop={desktop} outsideMonth={outsideMonth}>
                  <div className="flex min-w-0 items-center justify-between">
                    <button
                      type="button"
                      aria-label={t("calendar.dayCount", { date: dayLabel, count: items.length })}
                      aria-pressed={selected}
                      aria-current={today ? "date" : undefined}
                      onClick={() => onChangeDate(day)}
                      className={cn(
                        "relative flex h-7 min-w-7 items-center justify-center rounded-md px-1.5 text-xs tabular-nums outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-lg:h-9 max-lg:w-full",
                        outsideMonth && "text-muted-foreground",
                        selected && "bg-active-surface font-semibold text-primary",
                        today && "bg-primary font-semibold text-primary-foreground hover:bg-primary-hover",
                        selected && today && "ring-2 ring-primary/30 ring-offset-1 ring-offset-background",
                      )}
                    >
                      {day.getDate()}
                      {!desktop && items.length > 0 && <span className={cn("absolute bottom-1 size-1 rounded-full", today ? "bg-primary-foreground" : "bg-primary")} aria-hidden="true" />}
                    </button>
                    {desktop && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={t("calendar.addOnDay", { date: dayLabel })}
                        onClick={() => onAddTask(day)}
                        className={cn(
                          "text-muted-foreground hover:text-primary",
                          !today && !selected && "pointer-fine:opacity-0 group-hover/day:opacity-100 group-focus-within/day:opacity-100",
                        )}
                      >
                        <Plus className="size-3.5" aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                  {desktop && (
                    <div className="mt-1 grid gap-1">
                      {renderTasks(visible)}
                      {mode === "month" && items.length > 3 && (
                        <Button type="button" variant="ghost" size="xs" aria-expanded={expanded}
                          aria-label={expanded ? t("calendar.showLess") : t("calendar.showMore", { count: items.length - 3 })}
                          onClick={() => setExpandedDay(expanded ? null : id)} className="justify-start px-1 text-muted-foreground">
                          {expanded ? t("calendar.showLess") : t("calendar.moreCount", { count: items.length - 3 })}
                        </Button>
                      )}
                    </div>
                  )}
                </CalendarDay>
              );
            })}
          </div>
        </div>

        {!desktop && (
          <div className="mt-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-sm font-medium text-foreground">{t("calendar.dayTasks", { date: fullDate.format(date) })}</h3>
              <Button type="button" variant="outline" size="icon-sm" className="size-11" aria-label={t("calendar.addOnDay", { date: fullDate.format(date) })} onClick={() => onAddTask(date)}>
                <Plus aria-hidden="true" />
              </Button>
            </div>
            <div className="grid gap-1.5">
              {renderTasks(currentTasks)}
              {!loading && currentTasks.length === 0 && <p className="py-2 text-sm text-muted-foreground">{t("calendar.noTasks")}</p>}
            </div>
          </div>
        )}

        <DragOverlay dropAnimation={null} zIndex={30}>
          {activeTask && <div className="truncate rounded-md border border-primary/40 bg-card px-2 py-1 text-xs shadow-lg">{activeTask.title}</div>}
        </DragOverlay>
      </DndContext>}
      {loading && <p role="status" className="mt-2 text-xs text-muted-foreground">{t("calendar.loading")}</p>}
    </section>
  );
}
