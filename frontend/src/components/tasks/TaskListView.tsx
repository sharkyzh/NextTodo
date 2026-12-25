import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type Ref } from "react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  rectIntersection,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type CollisionDetection,
  type DragEndEvent,
  type DragMoveEvent,
  type DraggableAttributes,
  type ScreenReaderInstructions,
} from "@dnd-kit/core";
import type { SyntheticListenerMap } from "@dnd-kit/core/dist/hooks/utilities";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type {
  ListDensity,
  ProjectDto,
  ReorderTasksRequest,
  TaskDto,
  TaskStatus,
} from "@contracts/api";
import {
  Archive,
  Bell,
  Calendar,
  CheckCircle2,
  Ellipsis,
  GripVertical,
  Inbox,
  ListChecks,
  Repeat,
  Sparkles,
} from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/badge";
import { TaskCheckMark, TaskTags } from "@/components/tasks/TaskCardParts";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { formatDueDate, isTaskOverdue } from "@/lib/dates";
import { useI18n } from "@/lib/i18n";
import {
  canArchiveTask,
  formatRecurrenceSummary,
  getPriorityMeta,
  getStatusMeta,
  getStatusOptions,
} from "@/lib/taskMeta";
import { cn } from "@/lib/utils";
import type { NavigationSelection } from "@/components/sidebar/Sidebar";

interface TaskListViewProps {
  automaticSort?: boolean;
  tasks: TaskDto[];
  projectsById: Map<string, ProjectDto>;
  navigation: NavigationSelection;
  selectedTaskId: string | null;
  hasActiveFilters: boolean;
  loading: boolean;
  density?: ListDensity;
  onSelectTask: (taskId: string) => void;
  onChangeTaskStatus: (taskId: string, status: TaskStatus) => void;
  onArchiveTask?: (taskId: string) => void;
  onReorderTasks: (req: ReorderTasksRequest, optimisticTasks: TaskDto[]) => void;
  onResetFilters: () => void;
  onAddTask?: () => void;
}

const listStatuses: TaskStatus[] = ["in_progress", "todo", "done"];

function groupStatusOf(id: string) {
  return listStatuses.find((status) => id === `list-group-${status}`);
}

export function computeListReorder(
  tasks: TaskDto[],
  activeId: string,
  overId: string,
  disabled: boolean,
  insertAfter = false,
): { request: ReorderTasksRequest; optimisticTasks: TaskDto[] } | null {
  if (disabled || activeId === overId) return null;

  const activeTask = tasks.find((task) => task.id === activeId);
  const overTask = tasks.find((task) => task.id === overId);
  const status = overTask?.status ?? groupStatusOf(overId);
  if (!activeTask || activeTask.isArchived || !status || overTask?.isArchived) return null;

  const group = tasks.filter((task) => task.status === status && !task.isArchived);
  const index = overTask ? group.indexOf(overTask) : 0;
  if (activeTask.status === status) {
    const oldIndex = group.indexOf(activeTask);
    if (status === "done" || oldIndex === index) return null;

    const reordered = arrayMove(group, oldIndex, index);
    let cursor = 0;
    return {
      request: { status, orderedTaskIds: reordered.map((task) => task.id), movedTaskId: activeId },
      optimisticTasks: tasks.map((task) =>
        task.status === status && !task.isArchived ? reordered[cursor++] : task,
      ),
    };
  }

  const moved = {
    ...activeTask,
    status,
    completedAt: status === "done" ? new Date().toISOString() : null,
  };
  const optimisticTasks = tasks.filter((task) => task.id !== activeId);
  const anchor = overTask ?? group[0];
  const position = anchor ? optimisticTasks.indexOf(anchor) : optimisticTasks.length;
  optimisticTasks.splice(position + (overTask && insertAfter ? 1 : 0), 0, moved);

  return {
    request: {
      status,
      orderedTaskIds: optimisticTasks
        .filter((task) => task.status === status && !task.isArchived)
        .map((task) => task.id),
      movedTaskId: activeId,
    },
    optimisticTasks,
  };
}

interface TaskRowViewProps {
  task: TaskDto;
  project: ProjectDto | undefined;
  showProjectBadge: boolean;
  selected: boolean;
  density: ListDensity;
  showCompletionDate?: boolean;
  isDragging?: boolean;
  insert?: "before" | "after";
  rowRef?: Ref<HTMLDivElement>;
  style?: CSSProperties;
  dragHandle?: {
    attributes: DraggableAttributes;
    listeners: SyntheticListenerMap | undefined;
  };
  onSelect: () => void;
  onChangeStatus: (status: TaskStatus) => void;
  onArchiveTask?: (taskId: string) => void;
}

function TaskRowView({
  task,
  project,
  showProjectBadge,
  selected,
  density,
  showCompletionDate = false,
  isDragging = false,
  insert,
  rowRef,
  style,
  dragHandle,
  onSelect,
  onChangeStatus,
  onArchiveTask,
}: TaskRowViewProps) {
  const { locale, t } = useI18n();
  const isCompact = density === "compact";
  const statusTriggerId = `task-list-status-${task.id}`;
  const statusOptions = getStatusOptions(locale);
  const restoreStatusFocus = (event: Event) => {
    // The row can remount in a different status group after a change.
    event.preventDefault();
    document.getElementById(statusTriggerId)?.focus({ preventScroll: true });
  };
  const isDone = task.status === "done";
  const onArchive = onArchiveTask && canArchiveTask(task)
    ? () => onArchiveTask(task.id)
    : undefined;
  const overdue = isTaskOverdue(task);
  const recurrenceLabel = formatRecurrenceSummary(
    task.recurrenceRule,
    task.recurrenceInterval,
    locale,
  );
  const completedSubtasks = task.subtasks.filter((s) => s.isCompleted).length;
  const totalSubtasks = task.subtasks.length;
  const priorityInfo = getPriorityMeta(task.priority, locale);
  const dueLabel = task.dueAt ? formatDueDate(task.dueAt, undefined, locale) : null;

  return (
    <div
      ref={rowRef}
      style={style}
      data-testid={`task-row-${task.id}`}
      data-task-id={task.id}
      data-glass-surface="task-row"
      data-selected={selected ? "true" : undefined}
      className={cn(
        "group relative flex items-start border transition-colors max-md:gap-0.5 max-md:px-1 max-md:py-1.5",
        dragHandle && "max-md:min-h-20",
        isCompact
          ? "gap-1.5 rounded-lg px-2 py-1.5"
          : "gap-1.5 rounded-xl px-2 py-2.5",
        insert === "before" && "before:absolute before:inset-x-0 before:-top-1 before:h-0.5 before:bg-primary",
        insert === "after" && "after:absolute after:inset-x-0 after:-bottom-1 after:h-0.5 after:bg-primary",
        isDragging
          ? "border-primary bg-popover opacity-35"
          : selected
            ? "border-primary/60 bg-active-surface/55 shadow-[var(--shadow-sm)]"
            : "border-border/75 bg-card shadow-[var(--shadow-sm)] hover:border-input hover:bg-[color-mix(in_srgb,var(--card)_95%,var(--primary))]",
      )}
    >
      {/* Drag handle (rendered only when sortable reordering is enabled) */}
      {dragHandle && (
        <button
          type="button"
          aria-label={t("taskList.reorderAria", { title: task.title })}
          {...dragHandle.attributes}
          aria-roledescription={t("dnd.sortableRoleDescription")}
          {...dragHandle.listeners}
          className="flex size-6 items-center justify-center rounded cursor-grab touch-none text-muted-foreground opacity-0 transition-opacity hover:text-text-secondary active:cursor-grabbing group-hover:opacity-100 focus:opacity-100 max-lg:opacity-100 max-md:absolute max-md:bottom-0.5 max-md:left-1.5 max-md:h-7 max-md:w-11 pointer-coarse:opacity-100 md:pointer-coarse:size-11"
        >
          <GripVertical className="h-3.5 w-3.5" />
        </button>
      )}

      {/* Things-style circular checkbox */}
      <button
        type="button"
        role="checkbox"
        aria-checked={isDone}
        aria-label={
          isDone
            ? t("taskList.markIncompleteAria", { title: task.title })
            : t("taskList.completeAria", { title: task.title })
        }
        onClick={(e) => {
          e.stopPropagation();
          onChangeStatus(isDone ? "todo" : "done");
        }}
        className="group/check flex size-6 shrink-0 items-center justify-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/50 max-md:size-11 pointer-coarse:size-11"
      >
        <TaskCheckMark done={isDone} compact={isCompact} />
      </button>

      {/* Main clickable content */}
      <div
        role="button"
        tabIndex={0}
        onClick={onSelect}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelect();
          }
        }}
        className={cn(
          "grid min-w-0 flex-1 cursor-pointer grid-cols-[minmax(0,1fr)_auto] self-center rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/40 max-md:py-2",
          task.assignee && "gap-x-1.5",
        )}
      >
        <span
          className={cn(
            "col-start-1 row-start-1 min-w-0 transition-colors max-md:col-span-2 max-md:line-clamp-2 max-md:break-words md:truncate",
            isCompact ? "text-[13px] leading-snug font-semibold" : "text-[15px] leading-snug font-medium",
            isDone ? "text-muted-foreground" : "text-foreground",
          )}
        >
          <span title={task.title} className={isDone ? "task-strike line-through" : undefined}>{task.title}</span>
        </span>

        {task.assignee && (
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="col-start-2 row-start-2 inline-flex size-6 items-center justify-center self-center md:row-start-1 md:row-end-3 md:size-8">
                <Avatar
                  name={task.assignee.displayName}
                  color={task.assignee.avatarColor}
                  size="xs"
                  title={t("taskList.assignedTo", {
                    name: task.assignee.displayName,
                  })}
                />
              </span>
            </TooltipTrigger>
            <TooltipContent>
              {t("taskList.assignedTo", { name: task.assignee.displayName })}
            </TooltipContent>
          </Tooltip>
        )}

        {/* Metadata strip */}
        <div
          className={cn(
            "col-start-1 row-start-2 flex flex-wrap items-center gap-x-2 text-muted-foreground empty:hidden",
            isCompact ? "mt-0.5 gap-y-0.5 text-[11px]" : "mt-1 gap-y-1 text-xs",
          )}
        >
          {showCompletionDate && task.completedAt ? (
            <time
              dateTime={task.completedAt}
              className="inline-flex items-center gap-1 text-xs font-medium text-text-secondary"
            >
              <CheckCircle2 className="size-3 shrink-0" aria-hidden="true" />
              {t("taskList.completedOn", {
                date: new Date(task.completedAt).toLocaleDateString(locale, { dateStyle: "medium" }),
              })}
            </time>
          ) : dueLabel && (
            <span
              className={cn(
                "tabular-nums inline-flex items-center gap-1 text-xs font-medium",
                overdue ? "text-danger-text" : "text-text-secondary",
              )}
            >
              <Calendar className="size-3 shrink-0" aria-hidden="true" />
              {overdue ? t("taskList.overdueWithDate", { date: dueLabel }) : dueLabel}
            </span>
          )}

          {task.priority !== "none" && (
            <Badge
              variant="secondary"
              className={cn(
                "rounded px-1.5 py-0 text-[11px] font-medium",
                task.priority === "high" || task.priority === "urgent"
                  ? priorityInfo.badgeClass
                  : "bg-transparent px-0 text-muted-foreground",
              )}
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: priorityInfo.dotColor }}
              />
              {priorityInfo.shortLabel}
            </Badge>
          )}

          {showProjectBadge && project && (
            <span className="inline-flex items-center gap-1 text-text-secondary">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: project.color }}
              />
              <span className="max-w-[120px] truncate">{project.name}</span>
            </span>
          )}

          {recurrenceLabel && (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex items-center gap-1 text-muted-foreground">
                  <Repeat className="h-3 w-3" />
                  <span>{recurrenceLabel}</span>
                </span>
              </TooltipTrigger>
              <TooltipContent>
                {t("taskList.repeatsTitle", { label: recurrenceLabel })}
              </TooltipContent>
            </Tooltip>
          )}

          {(task.remindAt || task.nextRelativeReminderAt) && (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex items-center text-muted-foreground">
                  <Bell className="h-3 w-3" />
                </span>
              </TooltipTrigger>
              <TooltipContent>{t("taskList.reminderScheduled")}</TooltipContent>
            </Tooltip>
          )}

          {totalSubtasks > 0 && (
            <span className={cn("inline-flex items-center gap-1 tabular-nums",
              completedSubtasks === totalSubtasks ? "text-success-text" : "text-muted-foreground")}>
              <ListChecks className="h-3 w-3" />
              {completedSubtasks}/{totalSubtasks}
            </span>
          )}

          <TaskTags tags={task.tags} />
        </div>
      </div>

      {onArchive ? (
        <div className="flex shrink-0 items-center gap-0.5 self-center">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="max-md:size-11 pointer-coarse:size-11"
            title={t("inspector.archiveTask")}
            aria-label={t("taskList.archiveAria", { title: task.title })}
            onClick={onArchive}
          >
            <Archive className="size-4" aria-hidden="true" />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                id={statusTriggerId}
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t("taskList.actionsAria", { title: task.title })}
                className="task-actions max-md:size-11 pointer-coarse:size-11 data-[state=open]:bg-accent data-[state=open]:text-accent-foreground"
              >
                <Ellipsis className="size-4" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" onCloseAutoFocus={restoreStatusFocus}>
              {statusOptions.map((status) => (
                <DropdownMenuItem
                  key={status.value}
                  disabled={status.value === task.status}
                  onSelect={() => onChangeStatus(status.value)}
                >
                  <span
                    aria-hidden="true"
                    className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: status.dotColor }}
                  />
                  {status.label}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={onArchive}>
                <Archive className="size-3.5" aria-hidden="true" />
                {t("taskList.moveToArchive")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ) : (
        <Select
          value={task.status}
          onValueChange={(value) => onChangeStatus(value as TaskStatus)}
        >
          <SelectTrigger
            id={statusTriggerId}
            aria-label={t("taskList.changeStatusAria", { title: task.title })}
            size="sm"
            className={cn(
              "shrink-0 self-center shadow-none",
              "md:group-data-[grouped]/list:size-8 group-data-[grouped]/list:justify-center group-data-[grouped]/list:border-transparent group-data-[grouped]/list:bg-transparent group-data-[grouped]/list:p-0 group-data-[grouped]/list:[&>svg]:hidden",
              "hover:bg-accent! focus-visible:bg-accent! data-[state=open]:bg-accent!",
              "max-md:size-11 max-md:justify-center max-md:border-transparent max-md:bg-transparent max-md:p-0 max-md:[&>span]:flex-none max-md:[&>svg]:hidden",
              "pointer-coarse:min-h-11 pointer-coarse:min-w-11",
            )}
          >
            <span className="task-actions hidden text-text-secondary group-data-[grouped]/list:inline-flex max-md:inline-flex">
              <Ellipsis className="size-4" aria-hidden="true" />
            </span>
            <span className="group-data-[grouped]/list:sr-only max-md:sr-only">
              <SelectValue />
            </span>
          </SelectTrigger>
          <SelectContent align="end" onCloseAutoFocus={restoreStatusFocus}>
            {statusOptions.map((status) => (
              <SelectItem key={status.value} value={status.value}>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: status.dotColor }}
                  />
                  {status.label}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </div>
  );
}

function SortableTaskRow(props: TaskRowViewProps) {
  const { task } = props;
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: task.id,
    disabled: { draggable: task.isArchived, droppable: task.isArchived },
  });

  return (
    <TaskRowView
      {...props}
      isDragging={isDragging}
      rowRef={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      dragHandle={task.isArchived ? undefined : { attributes, listeners }}
    />
  );
}

function ListGroupHeader({ status, count, compact }: {
  status: TaskStatus;
  count: number;
  compact: boolean;
}) {
  const { t, locale } = useI18n();
  const meta = getStatusMeta(status, locale);
  const { setNodeRef, isOver } = useDroppable({ id: `list-group-${status}` });

  return (
    <div
      ref={setNodeRef}
      data-drop-over={isOver || undefined}
      className={cn(
        "flex items-center gap-2 rounded-lg px-1",
        count === 0
          ? "min-h-12 border border-dashed border-input px-3"
          : compact ? "mb-1" : "mb-1.5",
        isOver && "bg-active-surface ring-1 ring-primary",
      )}
    >
      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: meta.dotColor }} />
      <h2 className="text-[13px] font-semibold text-text-secondary">{meta.label}</h2>
      <Badge variant="muted" className="tabular-nums px-1.5 py-0">{count}</Badge>
      {count === 0 && (
        <span className="text-xs text-muted-foreground">{t("kanban.dropHere")}</span>
      )}
    </div>
  );
}

const listCollision: CollisionDetection = (args) => {
  if (!args.pointerCoordinates) return closestCenter(args);

  // Include the gap between adjacent rows without accepting drops outside the list.
  const { x, y } = args.pointerCoordinates;
  return rectIntersection({
    ...args,
    collisionRect: { left: x, right: x + 1, top: y - 8, bottom: y + 8, width: 1, height: 16 },
  });
};

function insertAfterRow({ active, over }: DragMoveEvent) {
  const rect = active.rect.current.translated;
  return !!rect && !!over && rect.top + rect.height / 2 > over.rect.top + over.rect.height / 2;
}

export function TaskListView({
  tasks,
  projectsById,
  navigation,
  selectedTaskId,
  hasActiveFilters,
  loading,
  density = "comfortable",
  onSelectTask,
  onChangeTaskStatus,
  onArchiveTask,
  onReorderTasks,
  automaticSort = false,
  onResetFilters,
  onAddTask,
}: TaskListViewProps) {
  const { locale, t } = useI18n();
  const listRef = useRef<HTMLDivElement>(null);
  // Keep the check and strike visible in the original group even on a fast refetch.
  // Mutations and drag ordering always use the live tasks.
  const [finishing, setFinishing] = useState<{
    task: TaskDto;
    index: number;
    navigation: NavigationSelection;
  } | null>(null);
  useEffect(() => {
    if (!finishing) return;
    const timer = window.setTimeout(() => setFinishing(null), 220);
    return () => window.clearTimeout(timer);
  }, [finishing]);

  const changeStatus = (task: TaskDto, status: TaskStatus) => {
    if (status === "done" && window.matchMedia("(prefers-reduced-motion: no-preference)").matches) {
      setFinishing({ task, index: tasks.indexOf(task), navigation });
    }
    onChangeTaskStatus(task.id, status);
  };

  const visibleTasks = useMemo(() => {
    if (!finishing || finishing.navigation !== navigation || loading) return tasks;
    const current = tasks.find((item) => item.id === finishing.task.id);
    if (current && current.status !== "done") return tasks;
    const rows = tasks.filter((item) => item.id !== finishing.task.id);
    rows.splice(finishing.index, 0, current ?? { ...finishing.task, status: "done" });
    return rows;
  }, [tasks, finishing, navigation, loading]);

  const rowPositions = useRef(new Map<Element, number>());
  const previousNavigation = useRef(navigation);
  useLayoutEffect(() => {
    const list = listRef.current;
    const sameView = previousNavigation.current === navigation;
    previousNavigation.current = navigation;
    const before = rowPositions.current;
    const after = new Map<Element, number>();
    rowPositions.current = after;
    if (!list || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    // Animate retained rows closing a gap without overriding dnd-kit's transform.
    for (const row of list.querySelectorAll<HTMLElement>('[data-glass-surface="task-row"]')) {
      after.set(row, row.offsetTop);
    }
    if (!sameView || after.size >= before.size) return;
    after.forEach((top, row) => {
      const previous = before.get(row);
      if (previous === undefined || previous === top) return;
      row.animate?.([{ translate: `0 ${previous - top}px` }, { translate: "0 0" }],
        { duration: 190, easing: "ease-out" });
    });
  }, [visibleTasks, loading, density, navigation]);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const isCompletedView =
    navigation.kind === "view" && navigation.view === "completed";
  const isArchivedView =
    navigation.kind === "view" && navigation.view === "archived";
  const isChronologicalView =
    isCompletedView ||
    isArchivedView ||
    (navigation.kind === "view" && navigation.view === "upcoming");

  const [activeId, setActiveId] = useState<string | null>(null);
  const [insertion, setInsertion] = useState<{ id: string; edge: "before" | "after" } | null>(null);
  const statusGroups = useMemo(() => {
    const groups = listStatuses.map((status) => ({
      status,
      meta: getStatusMeta(status, locale),
      items: visibleTasks.filter((task) =>
        (task.id === finishing?.task.id && finishing.navigation === navigation
          ? finishing.task.status : task.status) === status,
      ),
    }));
    // Append empty targets during a drag so the source stays under the pointer.
    const populated = groups.filter((group) => group.items.length > 0);
    return activeId ? [...populated, ...groups.filter((group) => !group.items.length)] : populated;
  }, [visibleTasks, finishing, navigation, locale, activeId]);

  const tasksById = useMemo(
    () => new Map(tasks.map((item) => [item.id, item])),
    [tasks],
  );

  const dndAccessibility = useMemo<{
    announcements: Announcements;
    screenReaderInstructions: ScreenReaderInstructions;
  }>(() => {
    const labelOf = (id: string | number) => {
      const status = groupStatusOf(String(id));
      return status ? getStatusMeta(status, locale).label : tasksById.get(String(id))?.title ?? String(id);
    };

    return {
      screenReaderInstructions: {
        draggable: t("dnd.screenReaderDraggable"),
      },
      announcements: {
        onDragStart: ({ active }) =>
          t("dnd.dragStart", { title: labelOf(active.id) }),
        onDragOver: ({ active, over }) =>
          over
            ? t("dnd.dragOver", {
                title: labelOf(active.id),
                target: labelOf(over.id),
              })
            : t("dnd.dragOverNone", { title: labelOf(active.id) }),
        onDragEnd: ({ active, over }) =>
          over
            ? t("dnd.dragEnd", {
                title: labelOf(active.id),
                target: labelOf(over.id),
              })
            : t("dnd.dragEndNone", { title: labelOf(active.id) }),
        onDragCancel: ({ active }) =>
          t("dnd.dragCancel", { title: labelOf(active.id) }),
      },
    };
  }, [tasksById, locale, t]);

  const clearDrag = () => {
    setActiveId(null);
    setInsertion(null);
  };

  const updateInsertion = (event: DragMoveEvent) => {
    const target = event.over && tasksById.get(String(event.over.id));
    if (!target || target.status === tasksById.get(String(event.active.id))?.status) {
      setInsertion(null);
      return;
    }
    const edge = insertAfterRow(event) ? "after" : "before";
    setInsertion((current) => current?.id === target.id && current.edge === edge
      ? current : { id: target.id, edge });
  };

  const handleDragEnd = (event: DragEndEvent) => {
    clearDrag();
    if (automaticSort) return;
    const { active, over } = event;
    if (!over) return;

    const result = computeListReorder(
      tasks,
      String(active.id),
      String(over.id),
      isChronologicalView,
      insertAfterRow(event),
    );
    if (result) onReorderTasks(result.request, result.optimisticTasks);
  };

  if (loading) {
    return (
      <div className="space-y-2" aria-label={t("taskList.loadingAria")}>
        {[0, 1, 2, 3, 4].map((idx) => (
          <div
            key={idx}
            className="h-14 animate-pulse rounded-xl border border-border bg-card"
          />
        ))}
      </div>
    );
  }

  if (visibleTasks.length === 0) {
    const isInboxView =
      navigation.kind === "view" && navigation.view === "inbox";
    const EmptyIcon = isArchivedView
      ? Archive
      : isCompletedView
        ? CheckCircle2
        : isInboxView
          ? Inbox
          : Sparkles;

    return (
      <div className="list-empty rounded-xl border border-dashed border-input bg-card/50">
        <div className="list-empty-icon" aria-hidden="true">
          <EmptyIcon className="h-5 w-5" />
        </div>
        <h3 className="text-sm font-semibold text-foreground">
          {hasActiveFilters
            ? t("taskList.emptyFilteredTitle")
            : isArchivedView
              ? t("taskList.emptyArchivedTitle")
              : isCompletedView
                ? t("taskList.emptyCompletedTitle")
                : isInboxView
                  ? t("taskList.emptyInboxTitle")
                  : navigation.kind === "view" && navigation.view === "today"
                    ? t("taskList.emptyTodayTitle")
                    : t("taskList.emptyDefaultTitle")}
        </h3>
        <p className="mt-1 max-w-xs text-xs text-muted-foreground">
          {hasActiveFilters
            ? t("taskList.emptyFilteredDesc")
            : isArchivedView
              ? t("taskList.emptyArchivedDesc")
              : isCompletedView
                ? t("taskList.emptyCompletedDesc")
                : isInboxView ? t("taskList.emptyInboxDesc") : t("taskList.emptyDefaultDesc")}
        </p>
        {!hasActiveFilters && !isCompletedView && !isArchivedView && onAddTask && (
          <Button variant="outline" size="sm" onClick={onAddTask} className="mt-3 max-md:h-11">
            {t("kanban.addTask")}
          </Button>
        )}
        {hasActiveFilters && (
          <Button
            variant="outline"
            size="sm"
            onClick={onResetFilters}
            className="mt-3"
          >
            {t("taskList.resetFilters")}
          </Button>
        )}
      </div>
    );
  }

  const isCompact = density === "compact";

  // Chronological views keep the server order and disable drag-and-drop.
  if (isChronologicalView) {
    return (
      <div
        ref={listRef}
        data-density={density}
        className={cn("relative", isCompact ? "space-y-1 pb-6" : "space-y-1.5 pb-8")}
      >
        {visibleTasks.map((task) => (
          <TaskRowView
            key={task.id}
            task={task}
            project={
              task.projectId ? projectsById.get(task.projectId) : undefined
            }
            showProjectBadge
            showCompletionDate={isArchivedView}
            selected={task.id === selectedTaskId}
            density={density}
            onSelect={() => onSelectTask(task.id)}
            onChangeStatus={(status) => changeStatus(task, status)}
            onArchiveTask={onArchiveTask}
          />
        ))}
      </div>
    );
  }

  const showGroupHeaders = statusGroups.filter((group) => group.items.length > 0).length > 1;
  const Row = automaticSort ? TaskRowView : SortableTaskRow;
  const activeTask = activeId ? tasksById.get(activeId) : undefined;

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={listCollision}
      accessibility={dndAccessibility}
      onDragStart={({ active }) => setActiveId(String(active.id))}
      onDragMove={updateInsertion}
      onDragOver={updateInsertion}
      onDragCancel={clearDrag}
      onDragEnd={handleDragEnd}
    >
      <div
        ref={listRef}
        data-density={density}
        data-grouped={showGroupHeaders || undefined}
        className={cn("group/list relative", isCompact ? "space-y-2.5 pb-6" : "space-y-4 pb-8")}
      >
        {statusGroups.map(({ status, items, meta }) => (
          <section
            key={status}
            aria-label={t("taskList.statusGroupAria", { status: meta.label })}
          >
            {(showGroupHeaders || items.length === 0) && (
              <ListGroupHeader status={status} count={items.length} compact={isCompact} />
            )}
            <SortableContext
              id={`list-group-${status}`}
              items={items.map((task) => task.id)}
              strategy={status === "done" ? () => null : verticalListSortingStrategy}
            >
              <div className={isCompact ? "space-y-1" : "space-y-1.5"}>
                {items.map((task) => (
                  <Row
                    key={task.id}
                    task={task}
                    project={task.projectId ? projectsById.get(task.projectId) : undefined}
                    showProjectBadge={navigation.kind !== "project"}
                    selected={task.id === selectedTaskId}
                    density={density}
                    insert={insertion?.id === task.id ? insertion.edge : undefined}
                    onSelect={() => onSelectTask(task.id)}
                    onChangeStatus={(status) => changeStatus(task, status)}
                    onArchiveTask={onArchiveTask}
                  />
                ))}
              </div>
            </SortableContext>
          </section>
        ))}
      </div>
      <DragOverlay dropAnimation={null}>
        {activeTask && (
          <div
            aria-hidden="true"
            className="pointer-events-none flex h-full items-center gap-2 rounded-xl border border-primary bg-popover/80 px-3 text-sm text-popover-foreground shadow-[var(--shadow-md)]"
          >
            <GripVertical className="size-4 shrink-0 text-muted-foreground" />
            <span className="truncate">{activeTask.title}</span>
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}
