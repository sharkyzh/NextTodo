import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  useSensor,
  useSensors,
  type DndContextProps,
  type DragEndEvent,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import ReactMarkdown from "react-markdown";
import type {
  ProjectDto,
  RecurrenceRule,
  SubtaskDto,
  TagDto,
  TaskDto,
  TaskPriority,
  TaskStatus,
  UpdateTaskRequest,
  UserDto,
  WorkspaceMemberDto,
  WorkspaceRole,
} from "@contracts/api";
import {
  AlarmClock,
  ArrowDown,
  ArrowUp,
  Bell,
  Calendar,
  Check,
  Eye,
  FileEdit,
  GripVertical,
  Hash,
  ListChecks,
  Loader2,
  Plus,
  Repeat,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";
import {
  formatDateTimeShort,
  fromDateInputEndOfDay,
  fromDateTimeLocalValue,
  getMinutesUntilTomorrow9am,
  getNextWeekEndOfDayIso,
  getReminderPresetIso,
  getTodayEndOfDayIso,
  getTomorrowEndOfDayIso,
  toDateInputValue,
  toDateTimeLocalValue,
} from "@/lib/dates";
import { useI18n } from "@/lib/i18n";
import { getPriorityOptions, getStatusOptions } from "@/lib/taskMeta";

export type TaskDetailsPlacement = "center" | "right";
export type TaskDetailsWidth = "standard" | "wide";

const TASK_DETAILS_MAX_WIDTH = {
  center: { standard: "max-w-xl", wide: "max-w-3xl" },
  right: { standard: "max-w-lg", wide: "max-w-2xl" },
} as const;

interface TaskInspectorProps {
  task: TaskDto;
  placement?: TaskDetailsPlacement;
  width?: TaskDetailsWidth;
  user: UserDto;
  workspaceRole: WorkspaceRole;
  projects: ProjectDto[];
  tags: TagDto[];
  members: WorkspaceMemberDto[];
  onClose: () => void;
  onPatchTask: (taskId: string, patch: UpdateTaskRequest) => Promise<void>;
  onSnoozeTask: (taskId: string, minutes: number) => Promise<void>;
  onDeleteTask: (taskId: string) => Promise<void>;
  onCreateSubtask: (taskId: string, title: string) => Promise<void>;
  onUpdateSubtask: (
    taskId: string,
    subtaskId: string,
    patch: { title?: string; isCompleted?: boolean },
  ) => Promise<void>;
  onReorderSubtasks: (
    taskId: string,
    orderedSubtaskIds: string[],
  ) => Promise<void>;
  onDeleteSubtask: (taskId: string, subtaskId: string) => Promise<void>;
}

function SortableSubtaskRow({
  subtask,
  showDragHandle,
  isSavingOrder,
  children,
}: {
  subtask: SubtaskDto;
  showDragHandle: boolean;
  isSavingOrder: boolean;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const {
    attributes,
    listeners,
    setActivatorNodeRef,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: subtask.id, disabled: !showDragHandle || isSavingOrder });

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`group flex items-center gap-2 rounded-lg border px-2 py-1.5 ${
        isDragging
          ? "relative z-10 border-[var(--accent)] bg-[var(--bg-elevated)] shadow-[var(--shadow-md)]"
          : "border-transparent hover:border-[var(--border-subtle)] hover:bg-[var(--bg-canvas)]"
      }`}
    >
      {showDragHandle && (
        <button
          ref={setActivatorNodeRef}
          type="button"
          {...attributes}
          {...listeners}
          aria-label={t("inspector.reorderSubtaskAria", { title: subtask.title })}
          aria-roledescription={t("dnd.sortableRoleDescription")}
          className="flex size-6 shrink-0 cursor-grab touch-none items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:cursor-grabbing aria-disabled:cursor-default aria-disabled:opacity-50 pointer-coarse:size-8"
        >
          <GripVertical aria-hidden="true" className="h-3.5 w-3.5" />
        </button>
      )}
      {children}
    </div>
  );
}

export function TaskInspector({
  task,
  placement = "center",
  width = "wide",
  user,
  workspaceRole,
  projects,
  tags,
  members,
  onClose,
  onPatchTask,
  onSnoozeTask,
  onDeleteTask,
  onCreateSubtask,
  onUpdateSubtask,
  onReorderSubtasks,
  onDeleteSubtask,
}: TaskInspectorProps) {
  const { locale, t } = useI18n();
  const priorityOptions = getPriorityOptions(locale);
  const statusOptions = getStatusOptions(locale);
  const subtaskSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const [titleDraft, setTitleDraft] = useState(task.title);
  const [descDraft, setDescDraft] = useState(task.description);
  const [notesTab, setNotesTab] = useState<"write" | "preview">(
    task.description.trim().length > 0 ? "preview" : "write",
  );
  const [dueDraft, setDueDraft] = useState(() =>
    toDateTimeLocalValue(task.dueAt),
  );
  const [remindDraft, setRemindDraft] = useState(() =>
    toDateTimeLocalValue(task.remindAt),
  );
  const [recurrenceEndDraft, setRecurrenceEndDraft] = useState(() =>
    toDateInputValue(task.recurrenceEndAt),
  );
  const [recurrenceIntervalDraft, setRecurrenceIntervalDraft] = useState(() =>
    String(task.recurrenceInterval || 1),
  );
  const [newSubtaskTitle, setNewSubtaskTitle] = useState("");
  const [editingSubtaskId, setEditingSubtaskId] = useState<string | null>(null);
  const [editingSubtaskTitle, setEditingSubtaskTitle] = useState("");
  const [isSavingSubtaskOrder, setIsSavingSubtaskOrder] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const draggingSubtaskRef = useRef(false);
  const newSubtaskComposingRef = useRef(false);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  const activeProjects = projects.filter(
    (p) => !p.isArchived || p.id === task.projectId,
  );
  const canDelete =
    workspaceRole === "admin" || task.createdByUserId === user.id;

  useEffect(() => {
    const opener = document.activeElement;
    closeButtonRef.current?.focus({ preventScroll: true });
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) {
        opener.focus({ preventScroll: true });
      }
    };
  }, []);

  // Reset per-task drafts cleanly if task.id changes without remounting
  useEffect(() => {
    setNotesTab(task.description.trim().length > 0 ? "preview" : "write");
    setNewSubtaskTitle("");
    setEditingSubtaskId(null);
    setEditingSubtaskTitle("");
    setConfirmDelete(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task.id]);

  // Keep buffered drafts aligned with external task updates (presets, snooze, rollback)
  useEffect(() => {
    setTitleDraft(task.title);
  }, [task.title]);

  useEffect(() => {
    setDescDraft(task.description);
  }, [task.description]);

  useEffect(() => {
    setDueDraft(toDateTimeLocalValue(task.dueAt));
  }, [task.dueAt]);

  useEffect(() => {
    setRemindDraft(toDateTimeLocalValue(task.remindAt));
  }, [task.remindAt]);

  useEffect(() => {
    setRecurrenceEndDraft(toDateInputValue(task.recurrenceEndAt));
  }, [task.recurrenceEndAt]);

  useEffect(() => {
    setRecurrenceIntervalDraft(String(task.recurrenceInterval || 1));
  }, [task.recurrenceInterval]);

  const sortedSubtasks = [...task.subtasks].sort(
    (a, b) => a.position - b.position,
  );
  const subtaskIds = sortedSubtasks.map((subtask) => subtask.id);
  const subtaskTitle = (id: UniqueIdentifier) =>
    sortedSubtasks.find((subtask) => subtask.id === id)?.title ?? String(id);
  const subtaskDragAccessibility: DndContextProps["accessibility"] = {
    screenReaderInstructions: { draggable: t("dnd.screenReaderDraggable") },
    announcements: {
      onDragStart: ({ active }) =>
        t("dnd.dragStart", { title: subtaskTitle(active.id) }),
      onDragOver: ({ active, over }) =>
        over
          ? t("dnd.dragOver", {
              title: subtaskTitle(active.id),
              target: subtaskTitle(over.id),
            })
          : t("dnd.dragOverNone", { title: subtaskTitle(active.id) }),
      onDragEnd: ({ active, over }) =>
        over
          ? t("dnd.dragEnd", {
              title: subtaskTitle(active.id),
              target: subtaskTitle(over.id),
            })
          : t("dnd.dragEndNone", { title: subtaskTitle(active.id) }),
      onDragCancel: ({ active }) =>
        t("dnd.dragCancel", { title: subtaskTitle(active.id) }),
    },
  };
  const completedSubtaskCount = sortedSubtasks.filter(
    (s) => s.isCompleted,
  ).length;
  const taskTagIds = new Set(task.tags.map((t) => t.id));

  const commitTitle = async () => {
    const trimmed = titleDraft.trim();
    if (!trimmed) {
      setTitleDraft(task.title);
      return;
    }
    if (trimmed === task.title) return;
    await onPatchTask(task.id, { title: trimmed });
  };

  const commitDescription = async () => {
    if (descDraft === task.description) return;
    setBusyAction("notes");
    try {
      await onPatchTask(task.id, { description: descDraft });
    } finally {
      setBusyAction(null);
    }
  };

  const commitDueDraft = async (rawValue: string = dueDraft) => {
    const currentFormatted = toDateTimeLocalValue(task.dueAt);
    if (rawValue === currentFormatted) return;
    if (!rawValue.trim()) {
      if (task.dueAt !== null) {
        await onPatchTask(task.id, { dueAt: null });
      }
      return;
    }
    const parsed = fromDateTimeLocalValue(rawValue);
    if (!parsed) {
      setDueDraft(currentFormatted);
      return;
    }
    await onPatchTask(task.id, { dueAt: parsed });
  };

  const applyDuePreset = async (iso: string | null) => {
    setDueDraft(toDateTimeLocalValue(iso));
    await onPatchTask(task.id, { dueAt: iso });
  };

  const commitRemindDraft = async (rawValue: string = remindDraft) => {
    const currentFormatted = toDateTimeLocalValue(task.remindAt);
    if (rawValue === currentFormatted) return;
    if (!rawValue.trim()) {
      if (task.remindAt !== null) {
        await onPatchTask(task.id, { remindAt: null });
      }
      return;
    }
    const parsed = fromDateTimeLocalValue(rawValue);
    if (!parsed) {
      setRemindDraft(currentFormatted);
      return;
    }
    await onPatchTask(task.id, { remindAt: parsed });
  };

  const applyRemindPreset = async (iso: string | null) => {
    setRemindDraft(toDateTimeLocalValue(iso));
    await onPatchTask(task.id, { remindAt: iso });
  };

  const commitRecurrenceEndDraft = async (
    rawValue: string = recurrenceEndDraft,
  ) => {
    const currentFormatted = toDateInputValue(task.recurrenceEndAt);
    if (rawValue === currentFormatted) return;
    if (!rawValue.trim()) {
      if (task.recurrenceEndAt !== null) {
        await onPatchTask(task.id, { recurrenceEndAt: null });
      }
      return;
    }
    const parsed = fromDateInputEndOfDay(rawValue);
    if (!parsed) {
      setRecurrenceEndDraft(currentFormatted);
      return;
    }
    await onPatchTask(task.id, { recurrenceEndAt: parsed });
  };

  const commitRecurrenceInterval = async () => {
    const trimmed = recurrenceIntervalDraft.trim();
    if (!trimmed) {
      setRecurrenceIntervalDraft(String(task.recurrenceInterval || 1));
      return;
    }
    const parsed = Number.parseInt(trimmed, 10);
    if (Number.isNaN(parsed)) {
      setRecurrenceIntervalDraft(String(task.recurrenceInterval || 1));
      return;
    }
    const clamped = Math.max(1, Math.min(3650, parsed));
    setRecurrenceIntervalDraft(String(clamped));
    if (clamped !== task.recurrenceInterval) {
      await onPatchTask(task.id, { recurrenceInterval: clamped });
    }
  };

  const handleToggleTag = async (tagId: string) => {
    const next = new Set(taskTagIds);
    if (next.has(tagId)) {
      next.delete(tagId);
    } else {
      next.add(tagId);
    }
    await onPatchTask(task.id, { tagIds: Array.from(next) });
  };

  const handleAddSubtask = async (e: FormEvent) => {
    e.preventDefault();
    if (newSubtaskComposingRef.current) return;
    const trimmed = newSubtaskTitle.trim();
    if (!trimmed) return;
    setBusyAction("add-subtask");
    try {
      await onCreateSubtask(task.id, trimmed);
      setNewSubtaskTitle("");
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveSubtaskRename = async (subtask: SubtaskDto) => {
    const trimmed = editingSubtaskTitle.trim();
    setEditingSubtaskId(null);
    if (!trimmed || trimmed === subtask.title) return;
    await onUpdateSubtask(task.id, subtask.id, { title: trimmed });
  };

  const handleMoveSubtask = async (index: number, nextIndex: number) => {
    if (
      isSavingSubtaskOrder ||
      index === nextIndex ||
      index < 0 ||
      nextIndex < 0 ||
      nextIndex >= subtaskIds.length
    ) {
      return;
    }

    setIsSavingSubtaskOrder(true);
    try {
      await onReorderSubtasks(task.id, arrayMove(subtaskIds, index, nextIndex));
    } finally {
      setIsSavingSubtaskOrder(false);
    }
  };

  const handleSubtaskDragEnd = ({ active, over }: DragEndEvent) => {
    draggingSubtaskRef.current = false;
    if (!over) return;

    void handleMoveSubtask(
      subtaskIds.indexOf(String(active.id)),
      subtaskIds.indexOf(String(over.id)),
    );
  };

  const handleSnooze = async (minutes: number, key: string) => {
    setBusyAction(key);
    try {
      await onSnoozeTask(task.id, minutes);
    } finally {
      setBusyAction(null);
    }
  };

  const handleDelete = async () => {
    if (!canDelete) return;
    setBusyAction("delete");
    try {
      await onDeleteTask(task.id);
    } finally {
      setBusyAction(null);
    }
  };

  const isDone = task.status === "done";
  const parsedIntervalDraft = Number.parseInt(
    recurrenceIntervalDraft.trim(),
    10,
  );
  const displayRecurrenceInterval =
    !Number.isNaN(parsedIntervalDraft) && parsedIntervalDraft >= 1
      ? parsedIntervalDraft
      : task.recurrenceInterval || 1;
  const isSingularInterval = displayRecurrenceInterval === 1;
  const recurrenceUnit =
    task.recurrenceRule === "daily"
      ? t(
          isSingularInterval
            ? "inspector.recurrenceUnitDailySingular"
            : "inspector.recurrenceUnitDaily",
        )
      : task.recurrenceRule === "weekly"
        ? t(
            isSingularInterval
              ? "inspector.recurrenceUnitWeeklySingular"
              : "inspector.recurrenceUnitWeekly",
          )
        : task.recurrenceRule === "monthly"
          ? t(
              isSingularInterval
                ? "inspector.recurrenceUnitMonthlySingular"
                : "inspector.recurrenceUnitMonthly",
            )
          : "";

  const handleDialogKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape" && draggingSubtaskRef.current) {
      // The drag sensor still receives Escape, and the workspace leaves the dialog open.
      event.preventDefault();
    }
    if (event.key !== "Tab" || event.defaultPrevented) return;

    const controls = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>(
        "button, input, select, textarea, a[href]",
      ),
    ).filter((control) => control.tabIndex >= 0 && !control.matches(":disabled"));
    const first = controls[0];
    const last = controls[controls.length - 1];
    const boundary = event.shiftKey ? first : last;
    const next = event.shiftKey ? last : first;
    if (next && event.target === boundary) {
      event.preventDefault();
      next.focus();
    }
  };

  const opensFromRight = placement === "right";
  const content = (
    <div
      className={`relative flex max-h-full min-h-0 w-full flex-col overflow-hidden border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-lg)] ${
        TASK_DETAILS_MAX_WIDTH[placement][width]
      } ${
        opensFromRight
          ? "animate-slide-in-right rounded-l-2xl border-l"
          : "rounded-2xl border"
      }`}
    >
      {/* Inspector Header */}
      <div className="flex shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
        <button
          type="button"
          onClick={() =>
            void onPatchTask(task.id, { status: isDone ? "todo" : "done" })
          }
          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
            isDone
              ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
              : "border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          }`}
        >
          <Check className="h-3.5 w-3.5" />
          {isDone ? t("inspector.completed") : t("inspector.markComplete")}
        </button>

        <button
          ref={closeButtonRef}
          type="button"
          onClick={onClose}
          title={t("inspector.closeTitle")}
          aria-label={t("inspector.closeAria")}
          className="rounded-lg p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Scrollable body */}
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 py-4">
        {/* Editable Title */}
        <div>
          <input
            aria-label={t("inspector.taskTitleAria")}
            type="text"
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={() => void commitTitle()}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === "Enter") {
                e.currentTarget.blur();
              }
            }}
            className={`w-full bg-transparent text-base font-semibold tracking-tight focus:outline-none ${
              isDone
                ? "text-[var(--text-muted)] line-through"
                : "text-[var(--text-primary)]"
            }`}
          />
        </div>

        {/* Core properties grid */}
        <div className="grid grid-cols-2 gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-3 text-xs">
          <div>
            <label
              htmlFor="inspector-status"
              className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]"
            >
              {t("inspector.status")}
            </label>
            <select
              id="inspector-status"
              value={task.status}
              onChange={(e) =>
                void onPatchTask(task.id, {
                  status: e.target.value as TaskStatus,
                })
              }
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
            >
              {statusOptions.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="inspector-priority"
              className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]"
            >
              {t("inspector.priority")}
            </label>
            <select
              id="inspector-priority"
              value={task.priority}
              onChange={(e) =>
                void onPatchTask(task.id, {
                  priority: e.target.value as TaskPriority,
                })
              }
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
            >
              {priorityOptions.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="inspector-assignee"
              className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]"
            >
              {t("inspector.assignee")}
            </label>
            <select
              id="inspector-assignee"
              value={task.assigneeId ?? ""}
              onChange={(e) =>
                void onPatchTask(task.id, {
                  assigneeId: e.target.value || null,
                })
              }
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
            >
              <option value="">{t("header.unassigned")}</option>
              {members.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.displayName}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="inspector-project"
              className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]"
            >
              {t("inspector.project")}
            </label>
            <select
              id="inspector-project"
              value={task.projectId ?? ""}
              onChange={(e) =>
                void onPatchTask(task.id, {
                  projectId: e.target.value || null,
                })
              }
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
            >
              <option value="">{t("inspector.inboxNoProject")}</option>
              {activeProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Tags */}
        <div>
          <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            <Hash className="h-3 w-3" />
            {t("inspector.tags")}
          </div>
          {tags.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">
              {t("inspector.noTags")}
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {tags.map((tag) => {
                const active = taskTagIds.has(tag.id);
                return (
                  <button
                    key={tag.id}
                    type="button"
                    onClick={() => void handleToggleTag(tag.id)}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs transition-colors ${
                      active
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
                    }`}
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: tag.color }}
                    />
                    {tag.name}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Due Date & Time */}
        <div className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-3">
          <div className="flex items-center justify-between">
            <label
              htmlFor="inspector-due"
              className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]"
            >
              <Calendar className="h-3 w-3" />
              {t("inspector.dueDate")}
            </label>
            {task.dueAt && (
              <button
                type="button"
                onClick={() => void applyDuePreset(null)}
                className="text-[11px] text-[var(--text-muted)] hover:text-[var(--danger)]"
              >
                {t("common.clear")}
              </button>
            )}
          </div>
          <input
            id="inspector-due"
            type="datetime-local"
            value={dueDraft}
            onChange={(e) => setDueDraft(e.target.value)}
            onBlur={() => void commitDueDraft()}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === "Enter") {
                e.preventDefault();
                void commitDueDraft();
              }
            }}
            className="tabular-nums w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
          />
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => void applyDuePreset(getTodayEndOfDayIso())}
              className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            >
              {t("quickAdd.dueToday")}
            </button>
            <button
              type="button"
              onClick={() => void applyDuePreset(getTomorrowEndOfDayIso())}
              className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            >
              {t("quickAdd.dueTomorrow")}
            </button>
            <button
              type="button"
              onClick={() => void applyDuePreset(getNextWeekEndOfDayIso())}
              className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            >
              {t("quickAdd.dueNextWeek")}
            </button>
          </div>
        </div>

        {/* Reminder & Quick Snooze */}
        <div className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-3">
          <div className="flex items-center justify-between">
            <label
              htmlFor="inspector-remind"
              className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]"
            >
              <Bell className="h-3 w-3" />
              {t("inspector.reminder")}
            </label>
            {task.remindAt && (
              <button
                type="button"
                onClick={() => void applyRemindPreset(null)}
                className="text-[11px] text-[var(--text-muted)] hover:text-[var(--danger)]"
              >
                {t("common.clear")}
              </button>
            )}
          </div>
          <input
            id="inspector-remind"
            type="datetime-local"
            value={remindDraft}
            onChange={(e) => setRemindDraft(e.target.value)}
            onBlur={() => void commitRemindDraft()}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === "Enter") {
                e.preventDefault();
                void commitRemindDraft();
              }
            }}
            className="tabular-nums w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
          />

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
              <AlarmClock className="h-3 w-3" />
              {t("inspector.snooze")}
            </span>
            <button
              type="button"
              disabled={busyAction === "snooze-15"}
              onClick={() => void handleSnooze(15, "snooze-15")}
              className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
            >
              {t("inspector.snooze15m")}
            </button>
            <button
              type="button"
              disabled={busyAction === "snooze-60"}
              onClick={() => void handleSnooze(60, "snooze-60")}
              className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
            >
              {t("inspector.snooze1h")}
            </button>
            <button
              type="button"
              disabled={busyAction === "snooze-tmrw"}
              onClick={() =>
                void handleSnooze(getMinutesUntilTomorrow9am(), "snooze-tmrw")
              }
              className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
            >
              {t("inspector.snoozeTomorrow")}
            </button>
            {!task.remindAt && (
              <button
                type="button"
                onClick={() =>
                  void applyRemindPreset(getReminderPresetIso("in1h"))
                }
                className="ml-auto text-[11px] font-medium text-[var(--accent)] hover:underline"
              >
                {t("inspector.setReminder1h")}
              </button>
            )}
          </div>
        </div>

        {/* Recurrence Editor */}
        <div className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-3">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            <Repeat className="h-3 w-3" />
            {t("inspector.recurrence")}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <select
              aria-label={t("inspector.recurrenceRuleAria")}
              value={task.recurrenceRule}
              onChange={(e) => {
                const rule = e.target.value as RecurrenceRule;
                if (rule === "none") {
                  setRecurrenceIntervalDraft("1");
                  setRecurrenceEndDraft("");
                }
                void onPatchTask(
                  task.id,
                  rule === "none"
                    ? {
                        recurrenceRule: "none",
                        recurrenceInterval: 1,
                        recurrenceEndAt: null,
                      }
                    : {
                        recurrenceRule: rule,
                        recurrenceInterval: Math.max(
                          1,
                          Math.min(3650, task.recurrenceInterval || 1),
                        ),
                      },
                );
              }}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
            >
              <option value="none">{t("inspector.recurrenceNone")}</option>
              <option value="daily">{t("inspector.recurrenceDaily")}</option>
              <option value="weekly">{t("inspector.recurrenceWeekly")}</option>
              <option value="monthly">{t("inspector.recurrenceMonthly")}</option>
            </select>

            {task.recurrenceRule !== "none" && (
              <label className="flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-xs text-[var(--text-secondary)]">
                <span className="shrink-0">{t("inspector.recurrenceEvery")}</span>
                <input
                  aria-label={t("inspector.recurrenceIntervalAria")}
                  type="number"
                  min={1}
                  max={3650}
                  value={recurrenceIntervalDraft}
                  onChange={(e) => setRecurrenceIntervalDraft(e.target.value)}
                  onBlur={() => void commitRecurrenceInterval()}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void commitRecurrenceInterval();
                    }
                  }}
                  className="tabular-nums w-12 min-w-0 bg-transparent text-center font-medium text-[var(--text-primary)] focus:outline-none"
                />
                {recurrenceUnit && (
                  <span className="shrink-0">{recurrenceUnit}</span>
                )}
              </label>
            )}
          </div>

          {task.recurrenceRule !== "none" && (
            <div className="flex items-center gap-2 pt-0.5">
              <label
                htmlFor="inspector-recurrence-end"
                className="text-[11px] text-[var(--text-muted)]"
              >
                {t("inspector.endsOn")}
              </label>
              <input
                id="inspector-recurrence-end"
                type="date"
                value={recurrenceEndDraft}
                onChange={(e) => setRecurrenceEndDraft(e.target.value)}
                onBlur={() => void commitRecurrenceEndDraft()}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void commitRecurrenceEndDraft();
                  }
                }}
                className="tabular-nums flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              />
              {task.recurrenceEndAt && (
                <button
                  type="button"
                  onClick={() => {
                    setRecurrenceEndDraft("");
                    void onPatchTask(task.id, { recurrenceEndAt: null });
                  }}
                  className="text-[11px] text-[var(--text-muted)] hover:text-[var(--danger)]"
                >
                  {t("common.clear")}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Markdown Notes */}
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {t("inspector.notesMarkdown")}
            </span>
            <div className="inline-flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setNotesTab("write")}
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium ${
                  notesTab === "write"
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-sm)]"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                <FileEdit className="h-3 w-3" />
                {t("inspector.write")}
              </button>
              <button
                type="button"
                onClick={() => {
                  void commitDescription();
                  setNotesTab("preview");
                }}
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium ${
                  notesTab === "preview"
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-sm)]"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Eye className="h-3 w-3" />
                {t("inspector.preview")}
              </button>
            </div>
          </div>

          {notesTab === "write" ? (
            <div>
              <textarea
                aria-label={t("inspector.taskNotesAria")}
                rows={5}
                value={descDraft}
                onChange={(e) => setDescDraft(e.target.value)}
                onBlur={() => void commitDescription()}
                placeholder={t("inspector.notesPlaceholder")}
                className="w-full resize-y rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
              />
              {descDraft !== task.description && (
                <div className="mt-1.5 flex justify-end">
                  <button
                    type="button"
                    disabled={busyAction === "notes"}
                    onClick={() => void commitDescription()}
                    className="inline-flex items-center gap-1 rounded-md bg-[var(--accent)] px-2.5 py-1 text-[11px] font-medium text-[var(--on-accent)] hover:bg-[var(--accent-hover)]"
                  >
                    {busyAction === "notes" && (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    )}
                    {t("inspector.saveNotes")}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div
              onClick={() => setNotesTab("write")}
              className="min-h-[84px] cursor-text rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 px-3 py-2.5"
            >
              {descDraft.trim() ? (
                <div className="prose-nexttodo">
                  <ReactMarkdown
                    components={{
                      a: ({ node: _node, ...props }) => (
                        <a
                          {...props}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                        />
                      ),
                    }}
                  >
                    {descDraft}
                  </ReactMarkdown>
                </div>
              ) : (
                <p className="text-xs italic text-[var(--text-muted)]">
                  {t("inspector.clickToAddNotes")}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Subtasks Checklist */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              <ListChecks className="h-3.5 w-3.5" />
              {t("inspector.subtasks")}
            </span>
            {sortedSubtasks.length > 0 && (
              <span className="tabular-nums text-[11px] text-[var(--text-muted)]">
                {t("inspector.subtasksDone", {
                  completed: completedSubtaskCount,
                  total: sortedSubtasks.length,
                })}
              </span>
            )}
          </div>

          {sortedSubtasks.length > 0 && (
            <div className="mb-2.5 h-1 w-full overflow-hidden rounded-full bg-[var(--bg-hover)]">
              <div
                className="h-full rounded-full bg-[var(--accent)] transition-all duration-200"
                style={{
                  width: `${Math.round((completedSubtaskCount / sortedSubtasks.length) * 100)}%`,
                }}
              />
            </div>
          )}

          <DndContext
            sensors={subtaskSensors}
            collisionDetection={(args) =>
              args.pointerCoordinates ? pointerWithin(args) : closestCenter(args)
            }
            accessibility={subtaskDragAccessibility}
            onDragStart={() => {
              draggingSubtaskRef.current = true;
            }}
            onDragEnd={handleSubtaskDragEnd}
            onDragCancel={() => {
              draggingSubtaskRef.current = false;
            }}
          >
            <SortableContext
              items={subtaskIds}
              strategy={verticalListSortingStrategy}
            >
              <div className="space-y-1">
                {sortedSubtasks.map((subtask, index) => (
                  <SortableSubtaskRow
                    key={subtask.id}
                    subtask={subtask}
                    showDragHandle={subtaskIds.length > 1}
                    isSavingOrder={isSavingSubtaskOrder}
                  >
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={subtask.isCompleted}
                      aria-label={t("inspector.toggleSubtaskAria", {
                        title: subtask.title,
                      })}
                      onClick={() =>
                        void onUpdateSubtask(task.id, subtask.id, {
                          isCompleted: !subtask.isCompleted,
                        })
                      }
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                        subtask.isCompleted
                          ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                          : "border-[var(--border-strong)] hover:border-[var(--accent)]"
                      }`}
                    >
                      {subtask.isCompleted && (
                        <Check className="h-2.5 w-2.5 stroke-[3]" />
                      )}
                    </button>

                    {editingSubtaskId === subtask.id ? (
                      <input
                        type="text"
                        autoFocus
                        value={editingSubtaskTitle}
                        onChange={(e) => setEditingSubtaskTitle(e.target.value)}
                        onBlur={() => void handleSaveSubtaskRename(subtask)}
                        onKeyDown={(e) => {
                          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                          if (e.key === "Enter") {
                            e.preventDefault();
                            void handleSaveSubtaskRename(subtask);
                          } else if (e.key === "Escape") {
                            e.preventDefault();
                            e.stopPropagation();
                            setEditingSubtaskId(null);
                          }
                        }}
                        className="min-w-0 flex-1 rounded bg-[var(--bg-surface)] px-1.5 py-0.5 text-xs text-[var(--text-primary)] ring-1 ring-[var(--accent)] focus:outline-none"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingSubtaskId(subtask.id);
                          setEditingSubtaskTitle(subtask.title);
                        }}
                        className={`min-w-0 flex-1 truncate text-left text-xs ${
                          subtask.isCompleted
                            ? "text-[var(--text-muted)] line-through"
                            : "text-[var(--text-primary)]"
                        }`}
                      >
                        {subtask.title}
                      </button>
                    )}

                    <div className="flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                      <button
                        type="button"
                        disabled={isSavingSubtaskOrder || index === 0}
                        aria-label={t("inspector.moveSubtaskUpAria")}
                        onClick={() => void handleMoveSubtask(index, index - 1)}
                        className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-30"
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={
                          isSavingSubtaskOrder || index === subtaskIds.length - 1
                        }
                        aria-label={t("inspector.moveSubtaskDownAria")}
                        onClick={() => void handleMoveSubtask(index, index + 1)}
                        className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-30"
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        aria-label={t("inspector.deleteSubtaskAria", {
                          title: subtask.title,
                        })}
                        onClick={() => void onDeleteSubtask(task.id, subtask.id)}
                        className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </SortableSubtaskRow>
                ))}
              </div>
            </SortableContext>
          </DndContext>

          <form onSubmit={handleAddSubtask} className="mt-2 flex gap-1.5">
            <input
              type="text"
              value={newSubtaskTitle}
              onChange={(e) => setNewSubtaskTitle(e.target.value)}
              onCompositionStart={() => {
                newSubtaskComposingRef.current = true;
              }}
              onCompositionEnd={() => {
                newSubtaskComposingRef.current = false;
              }}
              onKeyDown={(e) => {
                if (
                  e.nativeEvent.isComposing ||
                  e.keyCode === 229 ||
                  newSubtaskComposingRef.current
                ) {
                  if (e.key === "Enter") {
                    e.preventDefault();
                  }
                  return;
                }
              }}
              placeholder={t("inspector.addSubtaskPlaceholder")}
              className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!newSubtaskTitle.trim() || busyAction === "add-subtask"}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-45"
            >
              <Plus className="h-3.5 w-3.5" />
              {t("common.add")}
            </button>
          </form>
        </div>
      </div>

      {/* Footer: timestamps & role-aware delete */}
      <div className="shrink-0 border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-5 py-3">
        <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
          <span className="tabular-nums">
            {t("inspector.updatedAt", {
              time: formatDateTimeShort(task.updatedAt, locale),
            })}
          </span>

          {canDelete ? (
            confirmDelete ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="rounded px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                >
                  {t("common.cancel")}
                </button>
                <button
                  type="button"
                  disabled={busyAction === "delete"}
                  onClick={() => void handleDelete()}
                  className="inline-flex items-center gap-1 rounded-md bg-[var(--danger)] px-2.5 py-1 text-[11px] font-medium text-white hover:opacity-90 disabled:opacity-50"
                >
                  {busyAction === "delete" && (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  )}
                  {t("inspector.confirmDelete")}
                </button>
              </div>
            ) : (
              <button
                type="button"
                data-testid="delete-task-button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[var(--danger)] transition-colors hover:bg-[var(--danger-soft)]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {t("inspector.deleteTask")}
              </button>
            )
          ) : (
            <span
              data-testid="delete-restricted-note"
              className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)]"
            >
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
              {t("inspector.deleteRestricted")}
            </span>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("inspector.asideAria")}
      className={`fixed inset-0 z-50 flex overflow-hidden ${
        opensFromRight
          ? "justify-end pl-6 sm:pl-0"
          : "items-center justify-center p-3 sm:p-6"
      }`}
      onKeyDown={handleDialogKeyDown}
    >
      <div
        aria-hidden="true"
        className={`absolute inset-0 ${
          opensFromRight ? "bg-black/25" : "bg-black/45 backdrop-blur-[2px]"
        }`}
        onClick={onClose}
      />
      {content}
    </div>
  );
}
