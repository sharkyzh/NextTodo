import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type Ref } from "react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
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

export function computeSameStatusListReorder(
  tasks: TaskDto[],
  activeId: string,
  overId: string,
  disabled: boolean,
): { request: ReorderTasksRequest; optimisticTasks: TaskDto[] } | null {
  if (disabled || activeId === overId) return null;

  const activeTask = tasks.find((t) => t.id === activeId);
  const overTask = tasks.find((t) => t.id === overId);
  if (!activeTask || !overTask) return null;

  // Never reorder completed tasks or silently change a task's status in List View
  if (activeTask.status === "done" || activeTask.status !== overTask.status) {
    return null;
  }

  const groupStatus = activeTask.status;
  const statusTasks = tasks.filter((t) => t.status === groupStatus);
  const oldIndex = statusTasks.findIndex((t) => t.id === activeId);
  const newIndex = statusTasks.findIndex((t) => t.id === overId);
  if (oldIndex === -1 || newIndex === -1 || oldIndex === newIndex) {
    return null;
  }

  const reorderedGroup = arrayMove(statusTasks, oldIndex, newIndex);
  const orderedTaskIds = reorderedGroup.map((t) => t.id);

  let groupCursor = 0;
  const optimisticTasks = tasks.map((item) =>
    item.status === groupStatus ? reorderedGroup[groupCursor++] : item,
  );

  return {
    request: {
      status: groupStatus,
      orderedTaskIds,
      movedTaskId: activeTask.id,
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
        isDragging
          ? "z-20 border-primary bg-popover opacity-90 shadow-[var(--shadow-md)]"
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

interface SortableTaskRowProps {
  task: TaskDto;
  project: ProjectDto | undefined;
  showProjectBadge: boolean;
  selected: boolean;
  density: ListDensity;
  onSelect: () => void;
  onChangeStatus: (status: TaskStatus) => void;
}

function SortableTaskRow({
  task,
  project,
  showProjectBadge,
  selected,
  density,
  onSelect,
  onChangeStatus,
}: SortableTaskRowProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: task.id, disabled: task.status === "done" });

  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <TaskRowView
      task={task}
      project={project}
      showProjectBadge={showProjectBadge}
      selected={selected}
      density={density}
      isDragging={isDragging}
      rowRef={setNodeRef}
      style={style}
      dragHandle={{ attributes, listeners }}
      onSelect={onSelect}
      onChangeStatus={onChangeStatus}
    />
  );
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

  const statusGroups = useMemo(() => {
    const order: TaskStatus[] = ["in_progress", "todo", "done"];
    return order
      .map((status) => ({
        status,
        meta: getStatusMeta(status, locale),
        items: visibleTasks.filter((task) =>
          (task.id === finishing?.task.id && finishing.navigation === navigation
            ? finishing.task.status : task.status) === status,
        ),
      }))
      .filter((group) => group.items.length > 0);
  }, [visibleTasks, finishing, navigation, locale]);

  const tasksById = useMemo(
    () => new Map(tasks.map((item) => [item.id, item])),
    [tasks],
  );

  const dndAccessibility = useMemo<{
    announcements: Announcements;
    screenReaderInstructions: ScreenReaderInstructions;
  }>(() => {
    const labelOf = (id: string | number) =>
      tasksById.get(String(id))?.title ?? String(id);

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
  }, [tasksById, t]);

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over) return;

    const result = computeSameStatusListReorder(
      tasks,
      String(active.id),
      String(over.id),
      isChronologicalView,
    );
    if (!result) return;

    onReorderTasks(result.request, result.optimisticTasks);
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
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-input bg-card/50 px-6 py-14 text-center">
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-muted-foreground">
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

  const showGroupHeaders = statusGroups.length > 1;

  return (
    <div
      ref={listRef}
      data-density={density}
      data-grouped={showGroupHeaders || undefined}
      className={cn("group/list relative", isCompact ? "space-y-2.5 pb-6" : "space-y-4 pb-8")}
    >
      {statusGroups.map((group) => {
        const isGroupSortable = group.status !== "done";
        const groupTaskIds = group.items.map((t) => t.id);

        const groupHeader = showGroupHeaders ? (
          <div
            className={cn(
              "flex items-center gap-2 px-1",
              isCompact ? "mb-1" : "mb-1.5",
            )}
          >
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: group.meta.dotColor }}
            />
            <h2 className="text-[13px] font-semibold text-text-secondary">
              {group.meta.label}
            </h2>
            <Badge variant="muted" className="tabular-nums px-1.5 py-0">
              {group.items.length}
            </Badge>
          </div>
        ) : null;

        if (!isGroupSortable) {
          return (
            <section
              key={group.status}
              aria-label={t("taskList.statusGroupAria", {
                status: group.meta.label,
              })}
            >
              {groupHeader}
              <div className={cn(isCompact ? "space-y-1" : "space-y-1.5")}>
                {group.items.map((task) => (
                  <TaskRowView
                    key={task.id}
                    task={task}
                    project={
                      task.projectId
                        ? projectsById.get(task.projectId)
                        : undefined
                    }
                    showProjectBadge={navigation.kind !== "project"}
                    selected={task.id === selectedTaskId}
                    density={density}
                    onSelect={() => onSelectTask(task.id)}
                    onChangeStatus={(status) => onChangeTaskStatus(task.id, status)}
                    onArchiveTask={onArchiveTask}
                  />
                ))}
              </div>
            </section>
          );
        }

        return (
          <section
            key={group.status}
            aria-label={t("taskList.statusGroupAria", {
              status: group.meta.label,
            })}
          >
            {groupHeader}
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              accessibility={dndAccessibility}
              onDragEnd={handleDragEnd}
            >
              <SortableContext
                id={`list-group-${group.status}`}
                items={groupTaskIds}
                strategy={verticalListSortingStrategy}
              >
                <div className={cn(isCompact ? "space-y-1" : "space-y-1.5")}>
                  {group.items.map((task) => (
                    <SortableTaskRow
                      key={task.id}
                      task={task}
                      project={
                        task.projectId
                          ? projectsById.get(task.projectId)
                          : undefined
                      }
                      showProjectBadge={navigation.kind !== "project"}
                      selected={task.id === selectedTaskId}
                      density={density}
                      onSelect={() => onSelectTask(task.id)}
                      onChangeStatus={(status) => changeStatus(task, status)}
                    />
                  ))}
                </div>
              </SortableContext>
            </DndContext>
          </section>
        );
      })}
    </div>
  );
}
