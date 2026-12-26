import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type Ref,
} from "react";
import { createPortal } from "react-dom";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useDraggable,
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
  UpdateTaskRequest,
  WorkspaceMemberDto,
} from "@contracts/api";
import {
  Archive,
  Bell,
  Calendar,
  Ellipsis,
  GripVertical,
  Layers,
  ListChecks,
  Plus,
  Repeat,
} from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/badge";
import { TaskCheckMark, TaskTags } from "@/components/tasks/TaskCardParts";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  formatDueDate,
  isTaskOverdue,
} from "@/lib/dates";
import { useI18n } from "@/lib/i18n";
import {
  canArchiveTask,
  formatRecurrenceSummary,
  getPriorityMeta,
  getPriorityOptions,
  getStatusOptions,
} from "@/lib/taskMeta";
import { useIsDesktop } from "@/lib/useMediaQuery";
import { cn } from "@/lib/utils";
import type { NavigationSelection } from "@/components/sidebar/Sidebar";
import { QuickAddBar } from "@/components/tasks/QuickAddBar";
import { BoardControls, ColumnEditor, boardColors } from "./BoardControls";
import type { CustomBoard } from "@/lib/useCustomBoard";

interface KanbanBoardViewProps {
  customBoard?: CustomBoard;
  availableTasks?: TaskDto[];
  onRefresh?: () => void;
  groupBy?: GroupBy;
  onGroupChange?: (value: GroupBy) => void;
  automaticSort?: boolean;
  groupTarget?: HTMLDivElement | null;
  tasks: TaskDto[];
  projectsById: Map<string, ProjectDto>;
  members?: WorkspaceMemberDto[];
  navigation: NavigationSelection;
  selectedTaskId: string | null;
  loading: boolean;
  addRequested?: boolean;
  onAddRequestHandled?: () => void;
  onSelectTask: (taskId: string) => void;
  onToggleComplete: (task: TaskDto) => void;
  onArchiveTask?: (taskId: string) => void;
  onArchiveAll?: (taskIds: string[]) => void;
  archiveAllDisabled?: boolean;
  archivingCompleted?: boolean;
  onCreateTask: (req: CreateTaskRequest, afterCreate?: (id: string) => Promise<void>) => Promise<void>;
  onPatchTask?: (id: string, patch: UpdateTaskRequest) => Promise<boolean>;
  onReorderTasks: (req: ReorderTasksRequest, optimisticTasks: TaskDto[]) => void;
}

type GroupBy = "status" | "assignee" | "priority";
interface BoardColumn {
  value: string;
  label: string;
  dotColor: string;
  patch: Pick<UpdateTaskRequest, "status" | "priority" | "assigneeId">;
}

function groupKey(task: TaskDto, groupBy: GroupBy, board?: CustomBoard) {
  if (board) return board.positions.get(task.id)?.column ?? "ungrouped";
  return groupBy === "assignee" ? task.assigneeId ?? "unassigned" : task[groupBy];
}

const COLUMN_PREFIX = "column:";

function isColumnId(id: string): boolean {
  return id.startsWith(COLUMN_PREFIX);
}

function toColumnId(key: string): string {
  return `${COLUMN_PREFIX}${key}`;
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
  columns?: BoardColumn[];
  currentColumn?: string;
  onMove?: (target: BoardColumn) => void;
  onArchive?: () => void;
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
  columns,
  currentColumn,
  onMove,
  onArchive,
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
  const dueLabel = task.dueAt ? formatDueDate(task.dueAt, undefined, locale) : null;
  const moveTriggerId = `kanban-move-${task.id}`;

  return (
    <div
      onClick={onSelect}
      data-glass-surface="kanban-card"
      data-task-id={isOverlay ? undefined : task.id}
      data-selected={selected ? "true" : undefined}
      data-drag-overlay={isOverlay ? "true" : undefined}
      className={cn(
        "group min-w-0 cursor-pointer rounded-xl border p-3 transition-colors max-sm:p-2",
        isOverlay
          ? "rotate-[1deg] border-primary bg-popover shadow-[var(--shadow-lg)]"
          : selected
            ? "border-primary bg-active-surface/45 shadow-[var(--shadow-sm)]"
            : "border-border bg-card shadow-[var(--shadow-sm)] hover:border-input hover:bg-[color-mix(in_srgb,var(--card)_94%,var(--primary))]",
      )}
    >
      <div className="flex items-start gap-1.5 max-sm:gap-0">
        {dragHandle ? (
          <button
            type="button"
            aria-label={t("kanban.moveAria", { title: task.title })}
            {...dragHandle.attributes}
            aria-roledescription={t("dnd.sortableRoleDescription")}
            {...dragHandle.listeners}
            onClick={(e) => e.stopPropagation()}
            className="flex h-6 w-4 shrink-0 items-center justify-center rounded cursor-grab touch-none text-muted-foreground opacity-50 transition-opacity hover:text-text-secondary active:cursor-grabbing group-hover:opacity-100 focus:opacity-100 max-lg:h-11 max-lg:w-7 max-lg:opacity-100 pointer-coarse:h-11 pointer-coarse:w-7 pointer-coarse:opacity-100"
          >
            <GripVertical className="h-3.5 w-3.5" />
          </button>
        ) : (
          <span
            aria-hidden="true"
            className="mt-0.5 rounded p-0.5 text-muted-foreground opacity-70"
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
          className="group/check flex size-6 shrink-0 items-center justify-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/50 max-lg:size-11 pointer-coarse:size-11"
        >
          <TaskCheckMark done={isDone} />
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSelect?.();
          }}
          className={cn(
            "min-w-0 flex-1 line-clamp-3 break-words self-start text-left text-[15px] leading-snug font-medium focus:outline-none focus-visible:underline max-lg:pt-3 lg:pt-0.5 lg:pointer-coarse:pt-3",
            isDone ? "text-muted-foreground" : "text-foreground",
          )}
        >
          <span title={task.title} className={isDone ? "task-strike line-through" : undefined}>{task.title}</span>
        </button>

        {onMove && (onArchive || !columns || columns.length > 1) && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                id={moveTriggerId}
                aria-label={t(onArchive ? "taskList.actionsAria" : "kanban.moveMenuAria", { title: task.title })}
                onClick={(e) => e.stopPropagation()}
                className="task-actions max-lg:size-11 pointer-coarse:size-11"
              >
                <Ellipsis className="size-4" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              onClick={(e) => e.stopPropagation()}
              onCloseAutoFocus={(event) => {
                const trigger = document.getElementById(moveTriggerId);
                if (trigger?.getClientRects().length) {
                  event.preventDefault();
                  trigger.focus({ preventScroll: true });
                } else {
                  const column = document.getElementById(toColumnId(currentColumn ?? task.status));
                  if (column) {
                    event.preventDefault();
                    column.focus({ preventScroll: true });
                  }
                }
              }}
            >
              {columns?.filter(col => col.value !== currentColumn).map(col => (
                  <DropdownMenuItem key={col.value} onSelect={() => onMove(col)}>
                    {t("kanban.moveToStatus", { label: col.label })}
                  </DropdownMenuItem>
                ))}
              {onArchive && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={onArchive}>
                    <Archive className="size-3.5" aria-hidden="true" />
                    {t("taskList.moveToArchive")}
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      <div className="mt-2 flex items-start gap-1.5">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 text-xs">
          {dueLabel && (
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

          {showProject && project && (
            <span className="inline-flex items-center gap-1 text-muted-foreground">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: project.color }}
              />
              <span className="max-w-[95px] truncate">{project.name}</span>
            </span>
          )}

          {recurrenceLabel && (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="text-muted-foreground">
                  <Repeat className="h-3 w-3" />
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
                <span className="text-muted-foreground">
                  <Bell className="h-3 w-3" />
                </span>
              </TooltipTrigger>
              <TooltipContent>{t("kanban.reminderSet")}</TooltipContent>
            </Tooltip>
          )}

          {totalSubtasks > 0 && (
            <span className={cn("inline-flex items-center gap-1 tabular-nums",
              completedSubtasks === totalSubtasks ? "text-success-text" : "text-muted-foreground")}>
              <ListChecks className="h-3 w-3" />
              {completedSubtasks}/{totalSubtasks}
            </span>
          )}
        </div>

        {(task.assignee || onArchive) && (
          <div className="flex shrink-0 items-center gap-1">
            {task.assignee && (
              <Avatar
                name={task.assignee.displayName}
                color={task.assignee.avatarColor}
                size="xs"
              />
            )}
            {onArchive && (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="max-lg:size-11 pointer-coarse:size-11"
                title={t("inspector.archiveTask")}
                aria-label={t("taskList.archiveAria", { title: task.title })}
                onClick={(event) => {
                  event.stopPropagation();
                  onArchive();
                }}
              >
                <Archive className="size-4" aria-hidden="true" />
              </Button>
            )}
          </div>
        )}
      </div>

      {task.tags.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          <TaskTags tags={task.tags} />
        </div>
      )}
    </div>
  );
}

function SortableKanbanCard({
  columns,
  currentColumn,
  task,
  project,
  showProject,
  selected,
  onSelect,
  onToggleComplete,
  onMove,
  onArchive,
}: {
  task: TaskDto;
  project: ProjectDto | undefined;
  showProject: boolean;
  selected: boolean;
  onSelect: () => void;
  onToggleComplete: () => void;
  columns: BoardColumn[];
  currentColumn: string;
  onMove: (target: BoardColumn) => void;
  onArchive?: () => void;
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
        columns={columns}
        currentColumn={currentColumn}
        task={task}
        project={project}
        showProject={showProject}
        selected={selected}
        dragHandle={{ attributes, listeners }}
        onSelect={onSelect}
        onToggleComplete={onToggleComplete}
        onMove={onMove}
        onArchive={onArchive}
      />
    </div>
  );
}

function ColumnHandle({ value, label }: { value: string; label: string }) {
  const { t } = useI18n();
  const drag = useDraggable({ id: toColumnId(value) });
  return <Button variant="ghost" size="icon-xs" className="hidden cursor-grab touch-none lg:inline-flex"
    ref={drag.setNodeRef} {...drag.listeners} {...drag.attributes} aria-label={t("boards.drag", { name: label })}>
    <GripVertical className="size-3.5" />
  </Button>;
}

function KanbanColumn({
  customBoard,
  automaticSort,
  column,
  columns,
  tasks,
  projectsById,
  projects,
  members,
  navigation,
  selectedTaskId,
  canAddTask,
  visibleOnMobile,
  adding,
  inputRef,
  onStartAdding,
  onStopAdding,
  onSelectTask,
  onToggleComplete,
  onMoveTask,
  onArchiveTask,
  onArchiveAll,
  archiveAllDisabled,
  archivingCompleted,
  onCreateTask,
}: {
  customBoard?: CustomBoard;
  automaticSort: boolean;
  column: BoardColumn;
  columns: BoardColumn[];
  tasks: TaskDto[];
  projectsById: Map<string, ProjectDto>;
  projects: ProjectDto[];
  members: WorkspaceMemberDto[];
  navigation: NavigationSelection;
  selectedTaskId: string | null;
  canAddTask: boolean;
  visibleOnMobile: boolean;
  adding: boolean;
  inputRef?: Ref<HTMLInputElement>;
  onStartAdding: () => void;
  onStopAdding: () => void;
  onSelectTask: (taskId: string) => void;
  onToggleComplete: (task: TaskDto) => void;
  onMoveTask: (task: TaskDto, target: BoardColumn) => void;
  onArchiveTask?: (taskId: string) => void;
  onArchiveAll?: () => void;
  archiveAllDisabled: boolean;
  archivingCompleted: boolean;
  onCreateTask: (req: CreateTaskRequest) => Promise<void>;
}) {
  const { t } = useI18n();
  const { value, label, dotColor, patch } = column;
  const editable = customBoard?.owner && customBoard.layout?.columns.find(item => item.id === value);
  const { setNodeRef, isOver } = useDroppable({ id: toColumnId(value) });
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const composerRef = useRef<HTMLDivElement>(null);
  const ids = useMemo(() => tasks.map((t) => t.id), [tasks]);

  const closeComposer = () => {
    if (composerRef.current?.contains(document.activeElement)) {
      addButtonRef.current?.focus({ preventScroll: true });
    }
    onStopAdding();
  };

  return (
    <section
      ref={setNodeRef}
      id={toColumnId(value)}
      tabIndex={-1}
      data-glass-surface="kanban-column"
      data-drop-over={isOver ? "true" : undefined}
      aria-label={t("kanban.columnAria", { label })}
      className={cn(
        "flex min-w-0 flex-col rounded-2xl border p-3 transition-colors max-sm:px-1.5 lg:min-h-0",
        !visibleOnMobile && "max-lg:hidden",
        isOver
          ? "border-primary bg-brand-soft/35"
          : "border-border bg-muted/65",
      )}
    >
      <div className={cn("mb-3 flex shrink-0 items-center justify-between px-1", canAddTask && "max-lg:-mt-2 max-lg:mb-1")}>
        <div className={cn("flex min-w-0 items-center gap-2", canAddTask && "max-lg:sr-only")}>
          {editable && <ColumnHandle value={value} label={label} />}
          <span
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: dotColor }}
          />
          <h2 className="truncate text-xs font-semibold text-foreground" title={label}>{label}</h2>
          <Badge variant="muted" className="tabular-nums px-1.5 py-0 text-[11px]">
            {tasks.length}
          </Badge>
        </div>
        <div className="flex shrink-0 items-center gap-1 max-lg:flex-wrap">
          {editable && customBoard && <ColumnEditor board={customBoard} column={editable} />}
          {onArchiveAll && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={archiveAllDisabled || archivingCompleted}
              onClick={onArchiveAll}
              className="text-muted-foreground hover:text-foreground max-lg:min-h-11"
            >
              <Archive className="size-3.5" aria-hidden="true" />
              {t(archivingCompleted ? "kanban.archivingCompleted" : "kanban.archiveAll")}
            </Button>
          )}
          {canAddTask && (
            <Button
              ref={addButtonRef}
              variant="ghost"
              size="icon-xs"
              onClick={onStartAdding}
              aria-label={t("kanban.addTaskToColumnAria", { label })}
              className="text-muted-foreground hover:text-foreground max-lg:h-11 max-lg:w-auto max-lg:px-2"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="lg:hidden">{t("kanban.addTask")}</span>
            </Button>
          )}
        </div>
      </div>

      {canAddTask && adding && (
        <div ref={composerRef}>
          <QuickAddBar
            inputRef={inputRef}
            navigation={navigation}
            projects={projects}
            members={members}
            columnStatus={patch.status}
            defaultPriority={patch.priority}
            defaultAssigneeId={patch.assigneeId ?? ""}
            onCancel={closeComposer}
            onCreateTask={async (request) => {
              await onCreateTask(request);
              closeComposer();
            }}
          />
        </div>
      )}

      <SortableContext items={ids} strategy={automaticSort ? () => null : verticalListSortingStrategy}>
        <div className={cn(
          "flex-1 space-y-2 lg:-mx-2 lg:min-h-0 lg:overflow-y-auto lg:overscroll-y-contain lg:px-2 lg:py-1",
          "lg:[scrollbar-width:thin] lg:[scrollbar-color:var(--border-strong)_transparent] lg:hover:[scrollbar-color:var(--text-muted)_transparent]",
        )}>
          {tasks.map((task) => (
            <SortableKanbanCard
              columns={columns}
              currentColumn={value}
              key={task.id}
              task={task}
              project={
                task.projectId ? projectsById.get(task.projectId) : undefined
              }
              showProject={navigation.kind !== "project"}
              selected={task.id === selectedTaskId}
              onSelect={() => onSelectTask(task.id)}
              onToggleComplete={() => onToggleComplete(task)}
              onMove={(targetStatus) => onMoveTask(task, targetStatus)}
              onArchive={
                onArchiveTask && canArchiveTask(task)
                  ? () => onArchiveTask(task.id)
                  : undefined
              }
            />
          ))}
          {tasks.length === 0 && !adding && (
            <div className="rounded-xl border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">
              <span className="lg:hidden">{t("kanban.emptyColumn")}</span>
              <span className="hidden lg:inline">{t("kanban.dropHere")}</span>
            </div>
          )}
        </div>
      </SortableContext>

      {canAddTask && !adding && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onStartAdding}
          className="mt-2.5 hidden w-full justify-start text-muted-foreground hover:text-foreground lg:flex"
        >
          <Plus className="h-3.5 w-3.5" />
          {t("kanban.addTask")}
        </Button>
      )}
    </section>
  );
}

export function KanbanBoardView({
  customBoard,
  availableTasks = [],
  onRefresh,
  groupBy: controlledGroup,
  onGroupChange,
  groupTarget,
  tasks,
  projectsById,
  members = [],
  navigation,
  selectedTaskId,
  loading,
  addRequested = false,
  onAddRequestHandled,
  onSelectTask,
  onToggleComplete,
  onArchiveTask,
  onArchiveAll,
  archiveAllDisabled = false,
  archivingCompleted = false,
  onCreateTask,
  onPatchTask,
  onReorderTasks,
  automaticSort = false,
}: KanbanBoardViewProps) {
  const { locale, t } = useI18n();
  const [localGroup, setLocalGroup] = useState<GroupBy>("status");
  const groupBy = controlledGroup ?? localGroup;
  const setGroupBy = onGroupChange ?? setLocalGroup;
  const [placementError, setPlacementError] = useState(false);
  const columns = useMemo<BoardColumn[]>(() => {
    if (customBoard) return [
      { value: "ungrouped", label: t("boards.ungrouped"), dotColor: "var(--muted-foreground)", patch: {} },
      ...(customBoard.layout?.columns ?? []).map(col => ({
        value: col.id, label: col.name, dotColor: boardColors[col.color], patch: {},
      })),
    ];
    if (groupBy === "priority") {
      return getPriorityOptions(locale).map(col => ({ ...col, patch: { priority: col.value } }));
    }
    if (groupBy === "assignee") {
      return [
        { value: "unassigned", label: t("header.unassigned"), dotColor: "var(--muted-foreground)", patch: { assigneeId: null } },
        ...members.map(m => ({ value: m.userId, label: m.displayName, dotColor: m.avatarColor, patch: { assigneeId: m.userId } })),
      ];
    }
    return getStatusOptions(locale).map(col => ({ ...col, patch: { status: col.value } }));
  }, [locale, t, members, groupBy, customBoard]);
  const projects = useMemo(() => [...projectsById.values()], [projectsById]);
  const isDesktop = useIsDesktop();
  const [activeDragId, setActiveDragId] = useState<string | null>(null);
  const [mobileStatus, setMobileStatus] = useState("todo");
  const [composingStatus, setComposingStatus] = useState<string | null>(null);
  const composerInputRef = useRef<HTMLInputElement>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const isCompletedView =
    navigation.kind === "view" && navigation.view === "completed";
  const isChronologicalView =
    isCompletedView ||
    (navigation.kind === "view" && navigation.view === "upcoming");
  const visibleStatus = isCompletedView && groupBy === "status" ? "done" :
    columns.some(col => col.value === mobileStatus) ? mobileStatus : columns[0].value;

  useEffect(() => {
    setMobileStatus("todo");
    if (isCompletedView) setComposingStatus(null);
  }, [isCompletedView]);

  useEffect(() => {
    if (!addRequested || loading || isCompletedView || (customBoard && !customBoard.layout)) return;
    const targetStatus = isDesktop ? columns[0].value : visibleStatus;
    setMobileStatus(targetStatus);
    setComposingStatus(targetStatus);
    if (targetStatus === composingStatus) {
      window.requestAnimationFrame(() => composerInputRef.current?.focus());
    }
    onAddRequestHandled?.();
  }, [
    addRequested,
    loading,
    customBoard,
    isCompletedView,
    isDesktop,
    visibleStatus,
    columns,
    composingStatus,
    onAddRequestHandled,
  ]);

  const groups = useMemo(() => {
    const items = new Map(columns.map(col => [col.value, [] as TaskDto[]]));
    for (const task of tasks) {
      (items.get(groupKey(task, groupBy, customBoard)) ?? items.get(customBoard ? "ungrouped" : "unassigned"))?.push(task);
    }
    if (customBoard) {
      const rank = (task: TaskDto) => customBoard.positions.get(task.id)?.index ?? Number.MAX_SAFE_INTEGER;
      for (const group of items.values()) group.sort((a, b) => rank(a) - rank(b));
    }
    return items;
  }, [tasks, columns, groupBy, customBoard]);
  const grouped = {
    todo: groups.get("todo") ?? [],
    in_progress: groups.get("in_progress") ?? [],
    done: groups.get("done") ?? [],
  };
  const archivableTaskIds = grouped.done.filter(canArchiveTask).map((task) => task.id);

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
        return columns.find(col => toColumnId(col.value) === key)?.label ?? key;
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
  }, [tasksById, columns, t]);

  const handleDragStart = (event: DragStartEvent) => {
    setActiveDragId(String(event.active.id));
  };

  const moveCard = (taskId: string, column: string, overId?: string) => {
    if (!customBoard || customBoard.busy || taskId === overId) return;
    const ids = (groups.get(column) ?? []).map(task => task.id);
    const index = overId ? ids.indexOf(overId) : -1;
    const orderedTaskIds = ids.filter(id => id !== taskId);
    orderedTaskIds.splice(index < 0 ? orderedTaskIds.length : index, 0, taskId);
    if (ids.length === orderedTaskIds.length && ids.every((id, i) => id === orderedTaskIds[i])) return;
    void customBoard.move({ taskId, columnId: column === "ungrouped" ? null : column, orderedTaskIds });
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveDragId(null);
    const { active, over } = event;
    if (!over) return;

    const activeId = String(active.id);
    const overId = String(over.id);

    const targetTask = tasksById.get(overId);
    const target = columns.find(col => targetTask
      ? groupKey(targetTask, groupBy, customBoard) === col.value : toColumnId(col.value) === overId);
    if (!target) return;
    if (customBoard) {
      if (isColumnId(activeId)) {
        const items = customBoard.layout?.columns ?? [];
        const source = items.find(item => toColumnId(item.id) === activeId);
        const index = items.findIndex(item => item.id === target.value);
        if (source && index >= 0 && source.id !== target.value && customBoard.owner)
          void customBoard.changeColumn({ ...source, index });
      } else if (tasksById.has(activeId)) moveCard(activeId, target.value, targetTask?.id);
      return;
    }
    const movedTask = tasksById.get(activeId);
    if (!movedTask) return;
    if (automaticSort || !target.patch.status) {
      if (groupKey(movedTask, groupBy) !== target.value) void onPatchTask?.(activeId, target.patch);
      return;
    }

    const sourceStatus = movedTask.status;
    let targetStatus: TaskStatus;
    let targetIndex: number;

    if (isColumnId(overId)) {
      targetStatus = target.patch.status;
      targetIndex = grouped[targetStatus].length;
    } else {
      const overTask = tasks.find((t) => t.id === overId);
      if (!overTask) return;
      targetStatus = overTask.status;
      targetIndex = grouped[targetStatus].findIndex((t) => t.id === overId);
    }

    if (sourceStatus === targetStatus) {
      if (isChronologicalView || sourceStatus === "done") return;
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

    moveToColumn(movedTask, targetStatus, targetIndex);
  };

  const moveToColumn = (
    movedTask: TaskDto,
    targetStatus: TaskStatus,
    targetIndex: number,
  ) => {
    const { id, status: sourceStatus } = movedTask;
    const updatedMoved: TaskDto = {
      ...movedTask,
      status: targetStatus,
      completedAt:
        targetStatus === "done" ? new Date().toISOString() : null,
    };

    const nextSource = grouped[sourceStatus].filter((t) => t.id !== id);
    const nextTarget = [...grouped[targetStatus]];
    const insertAt = Math.max(0, Math.min(targetIndex, nextTarget.length));
    nextTarget.splice(insertAt, 0, updatedMoved);

    const nextGroups = {
      ...grouped,
      [sourceStatus]: nextSource,
      [targetStatus]: nextTarget,
    };

    onReorderTasks(
      {
        status: targetStatus,
        orderedTaskIds: nextTarget.map((t) => t.id),
        movedTaskId: id,
      },
      [...nextGroups.todo, ...nextGroups.in_progress, ...nextGroups.done],
    );
  };

  const controls = customBoard && <BoardControls board={customBoard} tasks={tasks} available={availableTasks} refresh={onRefresh} />;
  if (customBoard?.error && !customBoard.layout) return controls;
  if (loading || (customBoard && !customBoard.layout)) {
    return (
      <div
        className="grid gap-4 lg:grid-cols-[repeat(3,minmax(18rem,1fr))]"
        aria-label={t("taskList.loadingAria")}
      >
        {[0, 1, 2].map((col) => (
          <div
            key={col}
            className={cn(
              "h-80 motion-safe:animate-pulse rounded-2xl border border-border bg-muted/65",
              col > 0 && "max-lg:hidden",
            )}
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
      {controls && (isDesktop && groupTarget ? createPortal(controls, groupTarget) : controls)}
      {placementError && <p role="alert" className="mb-2 text-xs text-danger-text">{t("boards.createdError")}</p>}
      {!customBoard && onPatchTask && isDesktop && groupTarget && createPortal(
        <Select
          value={groupBy}
          disabled={composingStatus !== null}
          onValueChange={next => {
            if (next === "status" || next === "assignee" || next === "priority") {
              setGroupBy(next);
              setMobileStatus("");
            }
          }}
        >
          <SelectTrigger
            aria-label={t("kanban.groupByAria")}
            className="h-9 text-text-secondary shadow-none"
          >
            <Layers className="size-3.5" aria-hidden="true" />
            <span className="hidden text-muted-foreground @3xl:inline">{t("kanban.groupByAria")}</span>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="status">{t("inspector.status")}</SelectItem>
            <SelectItem value="assignee">{t("inspector.assignee")}</SelectItem>
            <SelectItem value="priority">{t("inspector.priority")}</SelectItem>
          </SelectContent>
        </Select>,
        groupTarget,
      )}
      {!customBoard && onPatchTask && (!isDesktop || !groupTarget) && (
        <div
          role="group"
          aria-label={t("kanban.groupByAria")}
          data-glass-surface="segmented"
          data-segmented-count="multi"
          className="mb-3 inline-flex flex-wrap lg:self-start"
        >
          {(["status", "assignee", "priority"] as const).map(key => (
            <Button key={key} type="button" size="sm" aria-pressed={key === groupBy}
              disabled={composingStatus !== null && groupBy !== key}
              variant="ghost"
              className="rounded-md max-lg:min-h-11 max-[360px]:px-2"
              onClick={() => { if (groupBy !== key) { setGroupBy(key); setMobileStatus(""); } }}>
              {t(
                key === "status"
                  ? "kanban.groupByStatus"
                  : key === "assignee"
                    ? "kanban.groupByAssignee"
                    : "kanban.groupByPriority",
              )}
            </Button>
          ))}
        </div>
      )}
      {(!isCompletedView || groupBy !== "status") && (
        <div
          role="group"
          aria-label={t("kanban.columnsAria")}
          data-glass-surface="segmented"
          data-segmented-count="multi"
          className="mb-3 grid auto-cols-[minmax(6rem,1fr)] grid-flow-col gap-1 overflow-x-auto lg:hidden"
        >
          {columns.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              aria-pressed={value === visibleStatus}
              onClick={() => setMobileStatus(value)}
              className="flex min-h-11 flex-wrap items-center justify-center gap-x-1 rounded-md px-1.5 text-xs"
            >
              <span className="max-w-full truncate" title={label}>{label}</span>
              <span className="tabular-nums text-[11px] text-muted-foreground">
                {groups.get(value)?.length}
              </span>
            </button>
          ))}
        </div>
      )}
      <div aria-busy={customBoard?.busy} inert={customBoard?.busy} className="grid gap-4 pb-8 lg:min-h-0 lg:flex-1 lg:grid-flow-col lg:auto-cols-[minmax(18rem,1fr)] lg:grid-rows-1 lg:overflow-x-auto lg:pb-4">
        {columns.map((col) => (
          <KanbanColumn
            key={col.value}
            customBoard={customBoard}
            automaticSort={automaticSort}
            column={col}
            columns={columns}
            tasks={groups.get(col.value) ?? []}
            projectsById={projectsById}
            projects={projects}
            members={members}
            navigation={navigation}
            selectedTaskId={selectedTaskId}
            canAddTask={!isCompletedView}
            visibleOnMobile={col.value === visibleStatus}
            adding={composingStatus === col.value}
            inputRef={composingStatus === col.value ? composerInputRef : undefined}
            onStartAdding={() => {
              setComposingStatus(col.value);
              if (composingStatus === col.value) composerInputRef.current?.focus();
            }}
            onStopAdding={() =>
              setComposingStatus((current) => current === col.value ? null : current)
            }
            onSelectTask={onSelectTask}
            onToggleComplete={onToggleComplete}
            onArchiveTask={onArchiveTask}
            onArchiveAll={
              col.patch.status === "done" && onArchiveAll && archivableTaskIds.length > 0
                ? () => onArchiveAll(archivableTaskIds)
                : undefined
            }
            archiveAllDisabled={archiveAllDisabled}
            archivingCompleted={archivingCompleted}
            onMoveTask={(task, target) => {
              if (customBoard) return moveCard(task.id, target.value);
              const status = target.patch.status;
              if (status && !automaticSort) moveToColumn(task, status, grouped[status].length);
              else void onPatchTask?.(task.id, target.patch);
            }}
            onCreateTask={customBoard && (customBoard.manual || col.value !== "ungrouped")
              ? request => onCreateTask(request, async taskId => {
                const placed = await customBoard.move({
                  taskId, columnId: col.value === "ungrouped" ? null : col.value, orderedTaskIds: [taskId],
                });
                setPlacementError(!placed);
              }) : onCreateTask}
          />
        ))}
      </div>

      <DragOverlay>
        {activeDragId && isColumnId(activeDragId) && <div className="w-max rounded-xl border bg-card p-3 text-sm shadow-sm">
          {columns.find(col => toColumnId(col.value) === activeDragId)?.label}
        </div>}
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
