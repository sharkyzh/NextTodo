import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type DragStartEvent,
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
  CreateTaskRequest,
  ProjectDto,
  ReorderTasksRequest,
  TaskDto,
  TaskStatus,
} from "@contracts/api";
import {
  Bell,
  Calendar,
  Check,
  GripVertical,
  ListChecks,
  Loader2,
  Plus,
  Repeat,
} from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import {
  formatDueDate,
  getTodayEndOfDayIso,
  getTomorrowEndOfDayIso,
  isTaskOverdue,
} from "@/lib/dates";
import { useI18n } from "@/lib/i18n";
import {
  formatRecurrenceSummary,
  getPriorityMeta,
  getStatusMeta,
  getStatusOptions,
} from "@/lib/taskMeta";
import type { NavigationSelection } from "@/components/sidebar/Sidebar";

interface KanbanBoardViewProps {
  tasks: TaskDto[];
  projectsById: Map<string, ProjectDto>;
  navigation: NavigationSelection;
  selectedTaskId: string | null;
  loading: boolean;
  onSelectTask: (taskId: string) => void;
  onToggleComplete: (task: TaskDto) => void;
  onCreateTask: (req: CreateTaskRequest) => Promise<void>;
  onReorderTasks: (req: ReorderTasksRequest, optimisticTasks: TaskDto[]) => void;
}

const COLUMN_PREFIX = "column:";

function isColumnId(id: string): boolean {
  return id.startsWith(COLUMN_PREFIX);
}

function toColumnId(status: TaskStatus): string {
  return `${COLUMN_PREFIX}${status}`;
}

function fromColumnId(id: string): TaskStatus {
  return id.slice(COLUMN_PREFIX.length) as TaskStatus;
}

interface CardVisualProps {
  task: TaskDto;
  project: ProjectDto | undefined;
  showProject: boolean;
  selected: boolean;
  isOverlay?: boolean;
  dragHandle?: {
    attributes: DraggableAttributes;
    listeners: SyntheticListenerMap | undefined;
  };
  onSelect?: () => void;
  onToggleComplete?: () => void;
}

function KanbanCardContent({
  task,
  project,
  showProject,
  selected,
  isOverlay,
  dragHandle,
  onSelect,
  onToggleComplete,
}: CardVisualProps) {
  const { locale, t } = useI18n();
  const isDone = task.status === "done";
  const overdue = isTaskOverdue(task);
  const priorityInfo = getPriorityMeta(task.priority, locale);
  const recurrenceLabel = formatRecurrenceSummary(
    task.recurrenceRule,
    task.recurrenceInterval,
    locale,
  );
  const completedSubtasks = task.subtasks.filter((s) => s.isCompleted).length;
  const totalSubtasks = task.subtasks.length;

  return (
    <div
      onClick={onSelect}
      className={`group cursor-pointer rounded-xl border p-3 transition-all ${
        isOverlay
          ? "rotate-[1deg] border-[var(--accent)] bg-[var(--bg-elevated)] shadow-[var(--shadow-lg)]"
          : selected
            ? "border-[var(--accent)] bg-[var(--bg-active)]/45 shadow-[var(--shadow-sm)]"
            : "border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] shadow-[var(--shadow-sm)]"
      }`}
    >
      <div className="flex items-start gap-1.5">
        {dragHandle ? (
          <button
            type="button"
            aria-label={t("kanban.moveAria", { title: task.title })}
            {...dragHandle.attributes}
            aria-roledescription={t("dnd.sortableRoleDescription")}
            {...dragHandle.listeners}
            onClick={(e) => e.stopPropagation()}
            className="mt-0.5 cursor-grab touch-none rounded p-0.5 text-[var(--text-muted)] opacity-55 transition-opacity hover:text-[var(--text-secondary)] active:cursor-grabbing group-hover:opacity-100 focus:opacity-100 max-lg:opacity-100"
          >
            <GripVertical className="h-3.5 w-3.5" />
          </button>
        ) : (
          <span
            aria-hidden="true"
            className="mt-0.5 rounded p-0.5 text-[var(--text-muted)] opacity-70"
          >
            <GripVertical className="h-3.5 w-3.5" />
          </span>
        )}

        <button
          type="button"
          role="checkbox"
          aria-checked={isDone}
          aria-label={t("kanban.toggleAria", { title: task.title })}
          onClick={(e) => {
            e.stopPropagation();
            onToggleComplete?.();
          }}
          className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-[1.75px] transition-colors ${
            isDone
              ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
              : "border-[var(--border-strong)] hover:border-[var(--accent)]"
          }`}
        >
          {isDone && <Check className="h-2.5 w-2.5 stroke-[3]" />}
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSelect?.();
          }}
          className={`flex-1 text-left text-[13px] font-medium leading-snug focus:outline-none focus-visible:underline ${
            isDone
              ? "text-[var(--text-muted)] line-through"
              : "text-[var(--text-primary)]"
          }`}
        >
          {task.title}
        </button>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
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

          {showProject && project && (
            <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: project.color }}
              />
              <span className="max-w-[95px] truncate">{project.name}</span>
            </span>
          )}

          {task.dueAt && (
            <span
              className={`tabular-nums inline-flex items-center gap-1 ${
                overdue
                  ? "font-medium text-[var(--danger)]"
                  : "text-[var(--text-muted)]"
              }`}
            >
              <Calendar className="h-3 w-3" />
              {formatDueDate(task.dueAt, undefined, locale)}
            </span>
          )}

          {recurrenceLabel && (
            <span
              title={t("taskList.repeatsTitle", { label: recurrenceLabel })}
              className="text-[var(--text-muted)]"
            >
              <Repeat className="h-3 w-3" />
            </span>
          )}

          {task.remindAt && (
            <span title={t("kanban.reminderSet")} className="text-[var(--text-muted)]">
              <Bell className="h-3 w-3" />
            </span>
          )}

          {totalSubtasks > 0 && (
            <span className="tabular-nums inline-flex items-center gap-0.5 text-[var(--text-muted)]">
              <ListChecks className="h-3 w-3" />
              {completedSubtasks}/{totalSubtasks}
            </span>
          )}
        </div>

        {task.assignee && (
          <Avatar
            name={task.assignee.displayName}
            color={task.assignee.avatarColor}
            size="xs"
          />
        )}
      </div>

      {task.tags.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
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
        </div>
      )}
    </div>
  );
}

function SortableKanbanCard({
  task,
  project,
  showProject,
  selected,
  onSelect,
  onToggleComplete,
}: {
  task: TaskDto;
  project: ProjectDto | undefined;
  showProject: boolean;
  selected: boolean;
  onSelect: () => void;
  onToggleComplete: () => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: task.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div ref={setNodeRef} style={style} className={isDragging ? "opacity-35" : ""}>
      <KanbanCardContent
        task={task}
        project={project}
        showProject={showProject}
        selected={selected}
        dragHandle={{ attributes, listeners }}
        onSelect={onSelect}
        onToggleComplete={onToggleComplete}
      />
    </div>
  );
}

function KanbanColumn({
  status,
  label,
  dotColor,
  tasks,
  projectsById,
  navigation,
  selectedTaskId,
  canAddTask,
  onSelectTask,
  onToggleComplete,
  onCreateInColumn,
}: {
  status: TaskStatus;
  label: string;
  dotColor: string;
  tasks: TaskDto[];
  projectsById: Map<string, ProjectDto>;
  navigation: NavigationSelection;
  selectedTaskId: string | null;
  canAddTask: boolean;
  onSelectTask: (taskId: string) => void;
  onToggleComplete: (task: TaskDto) => void;
  onCreateInColumn: (status: TaskStatus, title: string) => Promise<void>;
}) {
  const { locale, t } = useI18n();
  const { setNodeRef, isOver } = useDroppable({ id: toColumnId(status) });
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const isComposingRef = useRef(false);

  const ids = useMemo(() => tasks.map((t) => t.id), [tasks]);

  useEffect(() => {
    if (!canAddTask) {
      setAdding(false);
    }
  }, [canAddTask]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isComposingRef.current) return;
    const trimmed = draft.trim();
    if (!trimmed || saving) return;
    setSaving(true);
    try {
      await onCreateInColumn(status, trimmed);
      setDraft("");
      setAdding(false);
    } catch {
      // Error toast is already surfaced by WorkspaceShell; preserve user's draft text
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      ref={setNodeRef}
      aria-label={t("kanban.columnAria", { label })}
      className={`flex min-h-[380px] w-full flex-col rounded-2xl border p-3 transition-colors lg:min-w-[270px] lg:flex-1 ${
        isOver
          ? "border-[var(--accent)] bg-[var(--accent-soft)]/35"
          : "border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/70"
      }`}
    >
      <div className="mb-3 flex items-center justify-between px-1">
        <div className="flex items-center gap-2">
          <span
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: dotColor }}
          />
          <h2 className="text-xs font-semibold text-[var(--text-primary)]">
            {label}
          </h2>
          <span className="tabular-nums rounded-full bg-[var(--bg-hover)] px-1.5 py-0.25 text-[11px] font-medium text-[var(--text-muted)]">
            {tasks.length}
          </span>
        </div>
        {canAddTask && (
          <button
            type="button"
            onClick={() => setAdding(true)}
            aria-label={t("kanban.addTaskToColumnAria", { label })}
            className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <div className="flex-1 space-y-2">
          {tasks.map((task) => (
            <SortableKanbanCard
              key={task.id}
              task={task}
              project={
                task.projectId ? projectsById.get(task.projectId) : undefined
              }
              showProject={navigation.kind !== "project"}
              selected={task.id === selectedTaskId}
              onSelect={() => onSelectTask(task.id)}
              onToggleComplete={() => onToggleComplete(task)}
            />
          ))}
          {tasks.length === 0 && !adding && (
            <div className="rounded-xl border border-dashed border-[var(--border-subtle)] px-3 py-6 text-center text-xs text-[var(--text-muted)]">
              {t("kanban.dropHere")}
            </div>
          )}
        </div>
      </SortableContext>

      {canAddTask &&
        (adding ? (
          <form onSubmit={handleSubmit} className="mt-2.5 space-y-1.5">
            <input
              type="text"
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onCompositionStart={() => {
                isComposingRef.current = true;
              }}
              onCompositionEnd={() => {
                isComposingRef.current = false;
              }}
              onKeyDown={(e) => {
                if (
                  e.nativeEvent.isComposing ||
                  e.keyCode === 229 ||
                  isComposingRef.current
                ) {
                  if (e.key === "Enter") {
                    e.preventDefault();
                  }
                  return;
                }
                if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  setAdding(false);
                  setDraft("");
                }
              }}
              placeholder={t("kanban.newColumnTaskPlaceholder", {
                label: locale === "en" ? label.toLowerCase() : label,
              })}
              className="w-full rounded-lg border border-[var(--accent)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none"
            />
            <div className="flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setAdding(false);
                  setDraft("");
                }}
                className="rounded-md px-2 py-1 text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
              >
                {t("common.cancel")}
              </button>
              <button
                type="submit"
                disabled={!draft.trim() || saving}
                className="inline-flex items-center gap-1 rounded-md bg-[var(--accent)] px-2.5 py-1 text-[11px] font-medium text-[var(--on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                {saving && <Loader2 className="h-3 w-3 animate-spin" />}
                {t("common.add")}
              </button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="mt-2.5 flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <Plus className="h-3.5 w-3.5" />
            {t("kanban.addTask")}
          </button>
        ))}
    </section>
  );
}

export function KanbanBoardView({
  tasks,
  projectsById,
  navigation,
  selectedTaskId,
  loading,
  onSelectTask,
  onToggleComplete,
  onCreateTask,
  onReorderTasks,
}: KanbanBoardViewProps) {
  const { locale, t } = useI18n();
  const statusOptions = getStatusOptions(locale);
  const [activeDragId, setActiveDragId] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const isCompletedView =
    navigation.kind === "view" && navigation.view === "completed";

  const grouped = useMemo(() => {
    const map: Record<TaskStatus, TaskDto[]> = {
      todo: [],
      in_progress: [],
      done: [],
    };
    for (const task of tasks) {
      map[task.status].push(task);
    }
    return map;
  }, [tasks]);

  const activeDragTask = useMemo(
    () => tasks.find((t) => t.id === activeDragId) ?? null,
    [tasks, activeDragId],
  );

  const tasksById = useMemo(
    () => new Map(tasks.map((item) => [item.id, item])),
    [tasks],
  );

  const dndAccessibility = useMemo<{
    announcements: Announcements;
    screenReaderInstructions: ScreenReaderInstructions;
  }>(() => {
    const taskTitleOf = (id: string | number) =>
      tasksById.get(String(id))?.title ?? String(id);
    const targetLabelOf = (id: string | number) => {
      const key = String(id);
      if (isColumnId(key)) {
        return getStatusMeta(fromColumnId(key), locale).label;
      }
      return tasksById.get(key)?.title ?? key;
    };

    return {
      screenReaderInstructions: {
        draggable: t("dnd.screenReaderDraggable"),
      },
      announcements: {
        onDragStart: ({ active }) =>
          t("dnd.dragStart", { title: taskTitleOf(active.id) }),
        onDragOver: ({ active, over }) =>
          over
            ? t("dnd.dragOver", {
                title: taskTitleOf(active.id),
                target: targetLabelOf(over.id),
              })
            : t("dnd.dragOverNone", { title: taskTitleOf(active.id) }),
        onDragEnd: ({ active, over }) =>
          over
            ? t("dnd.dragEnd", {
                title: taskTitleOf(active.id),
                target: targetLabelOf(over.id),
              })
            : t("dnd.dragEndNone", { title: taskTitleOf(active.id) }),
        onDragCancel: ({ active }) =>
          t("dnd.dragCancel", { title: taskTitleOf(active.id) }),
      },
    };
  }, [tasksById, locale, t]);

  const handleDragStart = (event: DragStartEvent) => {
    setActiveDragId(String(event.active.id));
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveDragId(null);
    const { active, over } = event;
    if (!over) return;

    const activeId = String(active.id);
    const overId = String(over.id);

    const movedTask = tasks.find((t) => t.id === activeId);
    if (!movedTask) return;

    const sourceStatus = movedTask.status;
    let targetStatus: TaskStatus;
    let targetIndex: number;

    if (isColumnId(overId)) {
      targetStatus = fromColumnId(overId);
      targetIndex = grouped[targetStatus].length;
    } else {
      const overTask = tasks.find((t) => t.id === overId);
      if (!overTask) return;
      targetStatus = overTask.status;
      targetIndex = grouped[targetStatus].findIndex((t) => t.id === overId);
    }

    if (sourceStatus === targetStatus) {
      const colTasks = grouped[sourceStatus];
      const oldIndex = colTasks.findIndex((t) => t.id === activeId);
      if (oldIndex === -1 || targetIndex === -1) {
        return;
      }
      const clampedTargetIndex = Math.min(targetIndex, colTasks.length - 1);
      if (oldIndex === clampedTargetIndex) {
        return;
      }
      const nextCol = arrayMove(colTasks, oldIndex, clampedTargetIndex);
      const prevIds = colTasks.map((t) => t.id);
      const nextIds = nextCol.map((t) => t.id);
      if (
        prevIds.length === nextIds.length &&
        prevIds.every((id, idx) => id === nextIds[idx])
      ) {
        return;
      }

      const nextAll = [
        ...tasks.filter((t) => t.status !== sourceStatus),
        ...nextCol,
      ];
      onReorderTasks(
        {
          status: targetStatus,
          orderedTaskIds: nextIds,
          movedTaskId: activeId,
        },
        nextAll,
      );
      return;
    }

    // Cross-column move
    const updatedMoved: TaskDto = {
      ...movedTask,
      status: targetStatus,
      completedAt:
        targetStatus === "done" ? new Date().toISOString() : null,
    };

    const nextSource = grouped[sourceStatus].filter((t) => t.id !== activeId);
    const nextTarget = [...grouped[targetStatus]];
    const insertAt = Math.max(0, Math.min(targetIndex, nextTarget.length));
    nextTarget.splice(insertAt, 0, updatedMoved);

    const nextAll: TaskDto[] = [
      ...(sourceStatus === "todo"
        ? nextSource
        : targetStatus === "todo"
          ? nextTarget
          : grouped.todo),
      ...(sourceStatus === "in_progress"
        ? nextSource
        : targetStatus === "in_progress"
          ? nextTarget
          : grouped.in_progress),
      ...(sourceStatus === "done"
        ? nextSource
        : targetStatus === "done"
          ? nextTarget
          : grouped.done),
    ];

    onReorderTasks(
      {
        status: targetStatus,
        orderedTaskIds: nextTarget.map((t) => t.id),
        movedTaskId: activeId,
      },
      nextAll,
    );
  };

  const handleCreateInColumn = async (status: TaskStatus, title: string) => {
    const dueAt =
      navigation.kind === "view" && navigation.view === "today"
        ? getTodayEndOfDayIso()
        : navigation.kind === "view" && navigation.view === "upcoming"
          ? getTomorrowEndOfDayIso()
          : null;

    await onCreateTask({
      title,
      status,
      projectId: navigation.kind === "project" ? navigation.projectId : null,
      dueAt,
    });
  };

  if (loading) {
    return (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {[0, 1, 2].map((col) => (
          <div
            key={col}
            className="h-80 animate-pulse rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]"
          />
        ))}
      </div>
    );
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      accessibility={dndAccessibility}
      onDragStart={handleDragStart}
      onDragCancel={() => setActiveDragId(null)}
      onDragEnd={handleDragEnd}
    >
      <div className="flex flex-col gap-4 pb-8 lg:flex-row lg:items-start">
        {statusOptions.map((col) => (
          <KanbanColumn
            key={col.value}
            status={col.value}
            label={col.label}
            dotColor={col.dotColor}
            tasks={grouped[col.value]}
            projectsById={projectsById}
            navigation={navigation}
            selectedTaskId={selectedTaskId}
            canAddTask={!isCompletedView || col.value === "done"}
            onSelectTask={onSelectTask}
            onToggleComplete={onToggleComplete}
            onCreateInColumn={handleCreateInColumn}
          />
        ))}
      </div>

      <DragOverlay>
        {activeDragTask ? (
          <KanbanCardContent
            task={activeDragTask}
            project={
              activeDragTask.projectId
                ? projectsById.get(activeDragTask.projectId)
                : undefined
            }
            showProject={navigation.kind !== "project"}
            selected={false}
            isOverlay
          />
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
