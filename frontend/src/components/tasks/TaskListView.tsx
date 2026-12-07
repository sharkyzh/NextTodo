import { useMemo, type CSSProperties, type Ref } from "react";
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
  ProjectDto,
  ReorderTasksRequest,
  TaskDto,
  TaskPriority,
  TaskStatus,
} from "@contracts/api";
import {
  Bell,
  Calendar,
  Check,
  CheckCircle2,
  GripVertical,
  Inbox,
  ListChecks,
  Repeat,
  Sparkles,
} from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { formatDueDate, isTaskOverdue } from "@/lib/dates";
import { useI18n } from "@/lib/i18n";
import {
  formatRecurrenceSummary,
  getPriorityMeta,
  getStatusMeta,
} from "@/lib/taskMeta";
import type { NavigationSelection } from "@/components/sidebar/Sidebar";

interface TaskListViewProps {
  tasks: TaskDto[];
  projectsById: Map<string, ProjectDto>;
  navigation: NavigationSelection;
  selectedTaskId: string | null;
  hasActiveFilters: boolean;
  loading: boolean;
  onSelectTask: (taskId: string) => void;
  onToggleComplete: (task: TaskDto) => void;
  onReorderTasks: (req: ReorderTasksRequest, optimisticTasks: TaskDto[]) => void;
  onResetFilters: () => void;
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

function getCheckboxRingClass(priority: TaskPriority, done: boolean): string {
  if (done) {
    return "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]";
  }
  switch (priority) {
    case "urgent":
      return "border-red-500/75 hover:border-red-500 hover:bg-red-500/10";
    case "high":
      return "border-amber-500/75 hover:border-amber-500 hover:bg-amber-500/10";
    case "medium":
      return "border-blue-500/70 hover:border-blue-500 hover:bg-blue-500/10";
    default:
      return "border-[var(--border-strong)] hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]";
  }
}

interface TaskRowViewProps {
  task: TaskDto;
  project: ProjectDto | undefined;
  showProjectBadge: boolean;
  selected: boolean;
  isDragging?: boolean;
  rowRef?: Ref<HTMLDivElement>;
  style?: CSSProperties;
  dragHandle?: {
    attributes: DraggableAttributes;
    listeners: SyntheticListenerMap | undefined;
  };
  onSelect: () => void;
  onToggleComplete: () => void;
}

function TaskRowView({
  task,
  project,
  showProjectBadge,
  selected,
  isDragging = false,
  rowRef,
  style,
  dragHandle,
  onSelect,
  onToggleComplete,
}: TaskRowViewProps) {
  const { locale, t } = useI18n();
  const isDone = task.status === "done";
  const overdue = isTaskOverdue(task);
  const recurrenceLabel = formatRecurrenceSummary(
    task.recurrenceRule,
    task.recurrenceInterval,
    locale,
  );
  const completedSubtasks = task.subtasks.filter((s) => s.isCompleted).length;
  const totalSubtasks = task.subtasks.length;
  const priorityInfo = getPriorityMeta(task.priority, locale);

  return (
    <div
      ref={rowRef}
      style={style}
      data-testid={`task-row-${task.id}`}
      className={`group flex items-start gap-2 rounded-xl border px-2.5 py-2.5 transition-all ${
        isDragging
          ? "z-20 border-[var(--accent)] bg-[var(--bg-elevated)] opacity-90 shadow-[var(--shadow-md)]"
          : selected
            ? "border-[var(--accent)]/60 bg-[var(--bg-active)]/55 shadow-[var(--shadow-sm)]"
            : "border-transparent bg-[var(--bg-surface)] hover:border-[var(--border-subtle)] hover:bg-[var(--bg-surface)] shadow-[0_1px_0_var(--border-subtle)]"
      }`}
    >
      {/* Drag handle (rendered only when sortable reordering is enabled) */}
      {dragHandle && (
        <button
          type="button"
          aria-label={t("taskList.reorderAria", { title: task.title })}
          {...dragHandle.attributes}
          aria-roledescription={t("dnd.sortableRoleDescription")}
          {...dragHandle.listeners}
          className="mt-0.5 cursor-grab touch-none rounded p-0.5 text-[var(--text-muted)] opacity-0 transition-opacity hover:text-[var(--text-secondary)] active:cursor-grabbing group-hover:opacity-100 focus:opacity-100 max-lg:opacity-100"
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
          onToggleComplete();
        }}
        className={`mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border-[1.75px] transition-all ${getCheckboxRingClass(
          task.priority,
          isDone,
        )} ${isDone ? "animate-check-pop" : ""}`}
      >
        {isDone && <Check className="h-2.5 w-2.5 stroke-[3]" />}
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
        className="min-w-0 flex-1 cursor-pointer text-left focus:outline-none"
      >
        <div className="flex items-center justify-between gap-2">
          <span
            className={`truncate text-sm font-medium transition-colors ${
              isDone
                ? "text-[var(--text-muted)] line-through"
                : "text-[var(--text-primary)]"
            }`}
          >
            {task.title}
          </span>

          {task.assignee && (
            <Avatar
              name={task.assignee.displayName}
              color={task.assignee.avatarColor}
              size="xs"
              title={t("taskList.assignedTo", {
                name: task.assignee.displayName,
              })}
            />
          )}
        </div>

        {/* Metadata strip */}
        <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[var(--text-muted)]">
          {task.status === "in_progress" && (
            <span className="inline-flex items-center gap-1 font-medium text-[var(--accent)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
              {getStatusMeta("in_progress", locale).label}
            </span>
          )}

          {task.priority !== "none" && (
            <span
              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.25 text-[10px] font-medium ${priorityInfo.badgeClass}`}
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: priorityInfo.dotColor }}
              />
              {priorityInfo.shortLabel}
            </span>
          )}

          {showProjectBadge && project && (
            <span className="inline-flex items-center gap-1 text-[var(--text-secondary)]">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: project.color }}
              />
              <span className="max-w-[120px] truncate">{project.name}</span>
            </span>
          )}

          {task.dueAt && (
            <span
              className={`tabular-nums inline-flex items-center gap-1 ${
                overdue
                  ? "font-medium text-[var(--danger)]"
                  : "text-[var(--text-secondary)]"
              }`}
            >
              <Calendar className="h-3 w-3" />
              {formatDueDate(task.dueAt, undefined, locale)}
            </span>
          )}

          {recurrenceLabel && (
            <span
              title={t("taskList.repeatsTitle", { label: recurrenceLabel })}
              className="inline-flex items-center gap-1 text-[var(--text-muted)]"
            >
              <Repeat className="h-3 w-3" />
              <span>{recurrenceLabel}</span>
            </span>
          )}

          {task.remindAt && (
            <span
              title={t("taskList.reminderScheduled")}
              className="inline-flex items-center text-[var(--text-muted)]"
            >
              <Bell className="h-3 w-3" />
            </span>
          )}

          {totalSubtasks > 0 && (
            <span className="tabular-nums inline-flex items-center gap-1 text-[var(--text-muted)]">
              <ListChecks className="h-3 w-3" />
              {completedSubtasks}/{totalSubtasks}
            </span>
          )}

          {task.tags.slice(0, 3).map((tag) => (
            <span
              key={tag.id}
              className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-hover)] px-1.5 py-0.25 text-[10px] text-[var(--text-secondary)]"
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: tag.color }}
              />
              {tag.name}
            </span>
          ))}
          {task.tags.length > 3 && (
            <span className="text-[10px] text-[var(--text-muted)]">
              +{task.tags.length - 3}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

interface SortableTaskRowProps {
  task: TaskDto;
  project: ProjectDto | undefined;
  showProjectBadge: boolean;
  selected: boolean;
  onSelect: () => void;
  onToggleComplete: () => void;
}

function SortableTaskRow({
  task,
  project,
  showProjectBadge,
  selected,
  onSelect,
  onToggleComplete,
}: SortableTaskRowProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: task.id });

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
      isDragging={isDragging}
      rowRef={setNodeRef}
      style={style}
      dragHandle={{ attributes, listeners }}
      onSelect={onSelect}
      onToggleComplete={onToggleComplete}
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
  onSelectTask,
  onToggleComplete,
  onReorderTasks,
  onResetFilters,
}: TaskListViewProps) {
  const { locale, t } = useI18n();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const isCompletedView =
    navigation.kind === "view" && navigation.view === "completed";
  const isChronologicalView =
    isCompletedView ||
    (navigation.kind === "view" && navigation.view === "upcoming");

  const statusGroups = useMemo(() => {
    const order: TaskStatus[] = ["in_progress", "todo", "done"];
    return order
      .map((status) => ({
        status,
        meta: getStatusMeta(status, locale),
        items: tasks.filter((t) => t.status === status),
      }))
      .filter((group) => group.items.length > 0);
  }, [tasks, locale]);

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
            className="h-14 animate-pulse rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
          />
        ))}
      </div>
    );
  }

  if (tasks.length === 0) {
    const isInboxView =
      navigation.kind === "view" && navigation.view === "inbox";
    const EmptyIcon = isCompletedView
      ? CheckCircle2
      : isInboxView
        ? Inbox
        : Sparkles;

    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)]/50 px-6 py-14 text-center">
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--bg-hover)] text-[var(--text-muted)]">
          <EmptyIcon className="h-5 w-5" />
        </div>
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">
          {hasActiveFilters
            ? t("taskList.emptyFilteredTitle")
            : isCompletedView
              ? t("taskList.emptyCompletedTitle")
              : isInboxView
                ? t("taskList.emptyInboxTitle")
                : t("taskList.emptyDefaultTitle")}
        </h3>
        <p className="mt-1 max-w-xs text-xs text-[var(--text-muted)]">
          {hasActiveFilters
            ? t("taskList.emptyFilteredDesc")
            : isCompletedView
              ? t("taskList.emptyCompletedDesc")
              : t("taskList.emptyDefaultDesc")}
        </p>
        {hasActiveFilters && (
          <button
            type="button"
            onClick={onResetFilters}
            className="mt-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
          >
            {t("taskList.resetFilters")}
          </button>
        )}
      </div>
    );
  }

  // Chronological views (Completed sorted by completedAt DESC, Upcoming sorted by dueAt ASC):
  // render flat chronological order with drag-and-drop disabled.
  if (isChronologicalView) {
    return (
      <div className="space-y-1.5 pb-8">
        {tasks.map((task) => (
          <TaskRowView
            key={task.id}
            task={task}
            project={
              task.projectId ? projectsById.get(task.projectId) : undefined
            }
            showProjectBadge
            selected={task.id === selectedTaskId}
            onSelect={() => onSelectTask(task.id)}
            onToggleComplete={() => onToggleComplete(task)}
          />
        ))}
      </div>
    );
  }

  const showGroupHeaders = statusGroups.length > 1;

  return (
    <div className="space-y-4 pb-8">
      {statusGroups.map((group) => {
        const isGroupSortable = group.status !== "done";
        const groupTaskIds = group.items.map((t) => t.id);

        const groupHeader = showGroupHeaders ? (
          <div className="mb-1.5 flex items-center gap-2 px-1">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: group.meta.dotColor }}
            />
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {group.meta.label}
            </h2>
            <span className="tabular-nums rounded-full bg-[var(--bg-hover)] px-1.5 py-0.25 text-[10px] font-medium text-[var(--text-muted)]">
              {group.items.length}
            </span>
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
              <div className="space-y-1.5">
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
                    onSelect={() => onSelectTask(task.id)}
                    onToggleComplete={() => onToggleComplete(task)}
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
                <div className="space-y-1.5">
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
                      onSelect={() => onSelectTask(task.id)}
                      onToggleComplete={() => onToggleComplete(task)}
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
