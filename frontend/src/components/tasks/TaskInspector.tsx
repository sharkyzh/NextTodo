import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { VisuallyHidden } from "radix-ui";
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
  TaskDetailsPlacement,
  TaskDetailsWidth,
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
  Archive,
  ArrowDown,
  ArrowUp,
  Bell,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  Clock,
  FileText,
  Flag,
  Folder,
  Ellipsis,
  GripVertical,
  Hash,
  ListChecks,
  Loader2,
  Plus,
  Repeat,
  ShieldAlert,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/button";
import { DatePicker, DateTimePicker } from "@/components/ui/date-picker";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import {
  formatDateTimeShort,
  fromDateInputEndOfDay,
  getMinutesUntilTomorrow9am,
  getNextWeekEndOfDayIso,
  getReminderPresetIso,
  getTodayEndOfDayIso,
  getTomorrowEndOfDayIso,
  TASK_REMINDER_TIME_ZONE,
} from "@/lib/dates";
import { useI18n } from "@/lib/i18n";
import { canArchiveTask, formatRecurrenceSummary, getPriorityOptions, getStatusOptions } from "@/lib/taskMeta";
import { PlannedTime, ReminderOptions, RepeatOptions, useReminderOffsetLabel } from "./TaskScheduleFields";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { cn } from "@/lib/utils";
import { TaskAttachments } from "./TaskAttachments";
import { TemplateActions } from "./TaskTemplates";
import { TaskDiscussion } from "./TaskDiscussion";

export type { TaskDetailsPlacement, TaskDetailsWidth };

const TASK_DETAILS_MAX_WIDTH = {
  center: { standard: "max-w-xl", wide: "max-w-3xl lg:max-w-5xl" },
  right: { standard: "max-w-lg", wide: "max-w-2xl" },
} as const;

const UNASSIGNED_SENTINEL = "__unassigned__";
const INBOX_SENTINEL = "__inbox__";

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
  onPatchTask: (taskId: string, patch: UpdateTaskRequest) => Promise<boolean | void>;
  onArchiveTask?: (taskId: string) => Promise<void>;
  onSnoozeTask: (taskId: string, minutes: number) => Promise<void>;
  onDeleteTask: (taskId: string) => Promise<void>;
  onCopied?: (task: TaskDto) => void;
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

const propertyRow = "grid min-w-0 grid-cols-[5.75rem_minmax(0,1fr)] items-center gap-1 rounded-lg hover:bg-accent";
const propertyControl = "h-auto min-h-10 w-full min-w-0 border-transparent bg-transparent px-1.5 text-[13px] shadow-none hover:border-transparent hover:bg-transparent";

function PropertyEditor({ label, icon, summary, children, side, editorTitle }: {
  label: string;
  icon: ReactNode;
  summary: ReactNode;
  children: ReactNode;
  side: "left" | "bottom";
  editorTitle?: string;
}) {
  const summaryId = useId();
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" aria-label={label} aria-describedby={summaryId}
          className={cn(propertyRow, "min-h-11 w-full text-left text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/50")}>
          <span className="flex items-center gap-2 text-text-secondary [&>svg]:size-4 [&>svg]:shrink-0">
            {icon}{label}
          </span>
          <span id={summaryId} className="flex min-w-0 flex-wrap items-center gap-1.5 px-1.5 py-1.5 text-[13px] text-text-secondary tabular-nums wrap-anywhere">
            {summary}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent side={side} align={side === "left" ? "center" : "end"}
        aria-label={editorTitle ?? label}
        className="max-h-[var(--radix-popover-content-available-height)] w-80 max-w-[calc(100vw-1rem)] space-y-3 overflow-y-auto overscroll-contain p-4 max-lg:[&_button]:min-h-11 pointer-coarse:[&_button]:min-h-11">
        {children}
      </PopoverContent>
    </Popover>
  );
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
      className={cn(
        "flex items-center gap-2 rounded-lg border px-2 py-1 max-md:gap-0.5 max-md:px-0 max-md:py-0.5 pointer-coarse:gap-0.5",
        isDragging
          ? "relative z-10 border-primary bg-popover shadow-[var(--shadow-md)]"
          : "border-transparent hover:border-border hover:bg-background",
      )}
    >
      {showDragHandle && (
        <button
          ref={setActivatorNodeRef}
          type="button"
          {...attributes}
          {...listeners}
          aria-label={t("inspector.reorderSubtaskAria", {
            title: subtask.title,
          })}
          aria-roledescription={t("dnd.sortableRoleDescription")}
          className="flex size-6 shrink-0 cursor-grab touch-none items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground active:cursor-grabbing aria-disabled:cursor-default aria-disabled:opacity-50 pointer-coarse:size-8"
        >
          <GripVertical aria-hidden="true" className="h-3.5 w-3.5" />
        </button>
      )}
      {children}
    </div>
  );
}

const NOTES_PREVIEW_HEIGHT = 116; // Roughly five lines of body text.

function NotesPreview({ text, expanded, setExpanded, onEdit }: {
  text: string;
  expanded: boolean;
  setExpanded: (value: boolean) => void;
  onEdit: () => void;
}) {
  const { t } = useI18n();
  const contentRef = useRef<HTMLDivElement>(null);
  const [overflows, setOverflows] = useState(false);

  useEffect(() => {
    const content = contentRef.current;
    if (!content) return;
    const measure = () => setOverflows(content.offsetHeight > NOTES_PREVIEW_HEIGHT);
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    measure();
    return () => observer.disconnect();
  }, []);

  return (
    <div className="text-text-secondary">
      <div
        tabIndex={0}
        role="group"
        aria-label={t("inspector.notesMarkdown")}
        className="cursor-text rounded-md focus-visible:ring-2 focus-visible:ring-ring/50"
        onFocus={(event) => {
          // Wait for a pointer click so dragging can select text and links stay interactive.
          if (event.target === event.currentTarget && event.currentTarget.matches(":focus-visible")) {
            onEdit();
          }
        }}
        onClick={(event) => {
          const selection = window.getSelection();
          if (selection && !selection.isCollapsed && event.currentTarget.contains(selection.anchorNode)) return;
          onEdit();
        }}
      >
        <div className="overflow-hidden" style={{ maxHeight: expanded ? undefined : NOTES_PREVIEW_HEIGHT }}>
          <div ref={contentRef} className="prose-nexttodo">
            <ReactMarkdown
              components={{
                a: ({ node: _node, ...props }) => (
                  <a
                    {...props}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    onFocus={() => overflows && setExpanded(true)}
                  />
                ),
              }}
            >
              {text}
            </ReactMarkdown>
          </div>
        </div>
      </div>
      {overflows && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="mb-2 ml-3 text-primary"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {t(expanded ? "inspector.collapseNotes" : "inspector.expandNotes")}
        </Button>
      )}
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
  onPatchTask: saveTask,
  onArchiveTask,
  onSnoozeTask,
  onDeleteTask,
  onCopied,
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
  const [notesDraft, setNotesDraft] = useState<string | null>(null);
  const descDraft = notesDraft ?? task.description;
  const [isEditingNotes, setIsEditingNotes] = useState(false);
  const [notesExpanded, setNotesExpanded] = useState(false);
  const [notesSaveState, setNotesSaveState] = useState<"saving" | "failed" | null>(null);
  const [recurrenceIntervalDraft, setRecurrenceIntervalDraft] = useState(() =>
    String(task.recurrenceInterval || 1),
  );
  const [newSubtaskTitle, setNewSubtaskTitle] = useState("");
  const [editingSubtaskId, setEditingSubtaskId] = useState<string | null>(null);
  const [editingSubtaskTitle, setEditingSubtaskTitle] = useState("");
  const [isSavingSubtaskOrder, setIsSavingSubtaskOrder] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const [saveState, setSaveState] = useState<"saving" | "saved" | "saveFailed" | null>(null);
  const pendingSaves = useRef(0);
  const saveFailed = useRef(false);

  async function onPatchTask(id: string, patch: UpdateTaskRequest) {
    if (!pendingSaves.current) saveFailed.current = false;
    pendingSaves.current++;
    setSaveState("saving");
    try {
      const saved = (await saveTask(id, patch)) !== false;
      if (!saved) saveFailed.current = true;
      return saved;
    } catch {
      saveFailed.current = true;
      return false;
    } finally {
      if (--pendingSaves.current === 0) {
        setSaveState(saveFailed.current ? "saveFailed" : "saved");
      }
    }
  }
  const draggingSubtaskRef = useRef(false);
  const editingSubtaskIdRef = useRef<string | null>(null);
  editingSubtaskIdRef.current = editingSubtaskId;
  const newSubtaskComposingRef = useRef(false);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const notesInputRef = useRef<HTMLTextAreaElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);

  const activeProjects = projects.filter(
    (p) => !p.isArchived || p.id === task.projectId,
  );
  const hasAssigneeInMembers =
    !task.assigneeId || members.some((m) => m.userId === task.assigneeId);
  const missingAssigneeLabel = task.assignee?.displayName
    ? t("inspector.formerMemberNamed", { name: task.assignee.displayName })
    : t("inspector.formerMember");
  const hasProjectInOptions =
    !task.projectId || activeProjects.some((p) => p.id === task.projectId);
  const canDelete =
    workspaceRole === "admin" || task.createdByUserId === user.id;

  // Deterministic opener focus restoration on unmount
  useEffect(() => {
    const opener = document.activeElement;
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) {
        opener.focus({ preventScroll: true });
      }
    };
  }, []);

  // Native Escape guard on inline subtask rename input so Escape cancels rename without
  // bubbling to Radix DismissableLayer or window listeners.
  useEffect(() => {
    const el = renameInputRef.current;
    if (!el || !editingSubtaskId) return;
    const onNativeKeyDown = (ev: globalThis.KeyboardEvent) => {
      if (ev.key === "Escape" && !ev.isComposing && ev.keyCode !== 229) {
        ev.preventDefault();
        ev.stopPropagation();
        setEditingSubtaskId(null);
      }
    };
    el.addEventListener("keydown", onNativeKeyDown);
    return () => el.removeEventListener("keydown", onNativeKeyDown);
  }, [editingSubtaskId]);

  // Reset per-task drafts cleanly if task.id changes without remounting
  useEffect(() => {
    setIsEditingNotes(false);
    setNotesDraft(null);
    setNotesExpanded(false);
    setNotesSaveState(null);
    setNewSubtaskTitle("");
    setEditingSubtaskId(null);
    setEditingSubtaskTitle("");
    setDeleteDialogOpen(false);
    setShowProperties(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task.id]);

  // Keep buffered drafts aligned with external task updates
  useEffect(() => {
    setTitleDraft(task.title);
  }, [task.title]);

  // An optimistic update can match the draft before the server accepts it.
  useEffect(() => {
    if (!isEditingNotes && !notesSaveState && notesDraft === task.description) {
      setNotesDraft(null);
    }
  }, [isEditingNotes, notesSaveState, notesDraft, task.description]);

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
  const taskTagIds = new Set(task.tags.map((tg) => tg.id));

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
    if (descDraft === task.description && notesSaveState !== "failed") return;
    setNotesSaveState("saving");
    const saved = await onPatchTask(task.id, { description: descDraft });
    setNotesSaveState(saved ? null : "failed");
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
      setDeleteDialogOpen(false);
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
      : task.recurrenceRule === "weekly" || task.recurrenceRule === "weekly_days"
        ? t(
            isSingularInterval
              ? "inspector.recurrenceUnitWeeklySingular"
              : "inspector.recurrenceUnitWeekly",
          )
        : task.recurrenceRule === "yearly"
          ? locale === "zh-CN" ? "年" : isSingularInterval ? "year" : "years"
        : task.recurrenceRule === "weekdays"
          ? locale === "zh-CN" ? "工作日" : isSingularInterval ? "weekday" : "weekdays"
        : task.recurrenceRule !== "none"
          ? t(
              isSingularInterval
                ? "inspector.recurrenceUnitMonthlySingular"
                : "inspector.recurrenceUnitMonthly",
            )
          : "";

  const narrow = useMediaQuery("(max-width: 1023px)");
  const split = placement === "center" && width === "wide" && !narrow;
  const side = split ? "left" : "bottom";
  const [showProperties, setShowProperties] = useState(false);
  const summaryRef = useRef<HTMLButtonElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const previousScroll = useRef<number | null>(null);

  useLayoutEffect(() => {
    if (previousScroll.current === null) return;
    if (showProperties && !split) {
      if (scrollRef.current) scrollRef.current.scrollTop = 0;
      backRef.current?.focus({ preventScroll: true });
    } else {
      if (scrollRef.current) scrollRef.current.scrollTop = previousScroll.current;
      previousScroll.current = null;
      summaryRef.current?.focus({ preventScroll: true });
      setShowProperties(false);
    }
  }, [showProperties, split]);

  const returnToTask = () => setShowProperties(false);

  const handleEscapeKeyDown = (event: KeyboardEvent) => {
    if (!split && showProperties) {
      event.preventDefault();
      if (!event.isComposing && event.keyCode !== 229) returnToTask();
      return;
    }
    if (notesInputRef.current) {
      event.preventDefault();
      if (!event.isComposing && event.keyCode !== 229) notesInputRef.current.blur();
      return;
    }
    if (draggingSubtaskRef.current || editingSubtaskIdRef.current) {
      event.preventDefault();
    }
  };

  const handleOpenAutoFocus = (event: Event) => {
    event.preventDefault();
    closeButtonRef.current?.focus({ preventScroll: true });
  };

  const closeInspector = () => {
    // Outside pointer-down can dismiss the inspector before the textarea loses focus.
    notesInputRef.current?.blur();
    onClose();
  };

  const dirty = titleDraft !== task.title || descDraft !== task.description ||
    recurrenceIntervalDraft !== String(task.recurrenceInterval || 1);
  const feedback = saveState === "saving" || saveState === "saveFailed"
    ? saveState : dirty ? "unsaved" : saveState;

  const deleteItem = canDelete && (
    <DropdownMenuItem variant="destructive" onSelect={() => setDeleteDialogOpen(true)}>
      <Trash2 className="size-4" />
      {t("inspector.deleteTask")}
    </DropdownMenuItem>
  );
  const offsets = task.reminderOffsets ?? [];
  const reminderCount = offsets.length + (task.remindAt ? 1 : 0);
  const offsetLabel = useReminderOffsetLabel();
  const reminderSummary = reminderCount > 1
    ? t("inspector.reminderCount", { count: reminderCount })
    : task.remindAt
      ? new Date(task.remindAt).toLocaleString(locale, {
          timeZone: TASK_REMINDER_TIME_ZONE, month: "short", day: "numeric",
          hour: "2-digit", minute: "2-digit", hour12: false,
        })
      : offsets.length ? offsetLabel(offsets[0]) : t("inspector.noReminder");
  const feedbackLabel = (
    <span aria-live="polite" aria-atomic="true" className={cn("tabular-nums", feedback === "saveFailed" && "text-danger-text")}>
      {feedback ? t(`inspector.${feedback}`) : t("inspector.updatedAt", {
        time: formatDateTimeShort(task.updatedAt, locale),
      })}
    </span>
  );

  const innerBody = (
    <>
      <div className="flex shrink-0 items-center gap-1 border-b border-border px-2 py-2 text-text-secondary sm:px-5 sm:py-3 max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 pointer-coarse:[&_button]:min-h-11 pointer-coarse:[&_button]:min-w-11">
        <Select
          value={task.projectId ?? INBOX_SENTINEL}
          onValueChange={(next) =>
            void onPatchTask(task.id, {
              projectId: next === INBOX_SENTINEL ? null : next,
            })
          }
        >
          <SelectTrigger id="inspector-project" aria-label={t("inspector.project")} className="min-w-0 max-w-[50%] shrink truncate border-transparent bg-transparent px-2 text-[13px] font-semibold shadow-none hover:border-transparent hover:bg-accent">
            <Folder className="size-4 text-muted-foreground" style={{ color: activeProjects.find(p => p.id === task.projectId)?.color }} />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={INBOX_SENTINEL}>
              {t("inspector.inboxNoProject")}
            </SelectItem>
            {task.projectId && !hasProjectInOptions && (
              <SelectItem
                value={task.projectId}
                textValue={t("inspector.unknownProject")}
              >
                <span className="truncate text-muted-foreground">
                  {t("inspector.unknownProject")}
                </span>
              </SelectItem>
            )}
            {activeProjects.map((p) => {
              const projectLabel = p.isArchived
                ? t("quickAdd.archivedSuffix", { name: p.name })
                : p.name;
              return (
                <SelectItem key={p.id} value={p.id} textValue={projectLabel}>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="truncate">{projectLabel}</span>
                  </span>
                </SelectItem>
              );
            })}
          </SelectContent>
        </Select>
        <div className="flex-1" />
        <Button
          type="button"
          variant={isDone ? "secondary" : "default"}
          size="sm"
          onClick={() =>
            void onPatchTask(task.id, { status: isDone ? "todo" : "done" })
          }
          className={cn(
            "h-8 max-sm:gap-1 max-sm:px-2",
            isDone &&
              "border border-primary bg-brand-badge-bg text-primary hover:bg-brand-badge-bg hover:text-primary",
          )}
        >
          <Check className="h-3.5 w-3.5" />
          {isDone ? t("inspector.completed") : t("inspector.markComplete")}
        </Button>
        {onArchiveTask && canArchiveTask(task) && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t("inspector.archiveTask")}
            title={t("inspector.archiveTask")}
            disabled={busyAction !== null || notesSaveState === "saving"}
            onClick={async () => {
              setBusyAction("archive");
              try {
                await onArchiveTask(task.id);
              } finally {
                setBusyAction(null);
              }
            }}
          >
            {busyAction === "archive" ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Archive className="size-3.5" aria-hidden="true" />
            )}
          </Button>
        )}
        {(onCopied || canDelete) && (
          <DropdownMenu>
            {onCopied ? (
              <TemplateActions task={task} onCreated={onCopied} moreButtonRef={moreButtonRef}>
                {deleteItem}
              </TemplateActions>
            ) : (
              <DropdownMenuContent align="end">{deleteItem}</DropdownMenuContent>
            )}
            <DropdownMenuTrigger asChild>
              <Button ref={moreButtonRef} type="button" variant="ghost" size="icon-sm"
                className="max-md:size-11" aria-label={t("taskList.actionsAria", { title: task.title })}
                disabled={busyAction === "delete"}>
                {busyAction === "delete" ? <Loader2 className="size-4 animate-spin" /> : <Ellipsis className="size-4" />}
              </Button>
            </DropdownMenuTrigger>
          </DropdownMenu>
        )}
        <Button
          ref={closeButtonRef}
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={closeInspector}
          title={t("inspector.closeTitle")}
          aria-label={t("inspector.closeAria")}
        >
          <X className="h-4 w-4" />
        </Button>
      </div>
      {canDelete && (
        <AlertDialog
          open={deleteDialogOpen}
          onOpenChange={setDeleteDialogOpen}
        >
          <AlertDialogContent onCloseAutoFocus={(event) => {
            event.preventDefault();
            moreButtonRef.current?.focus();
          }}>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {t("inspector.deleteDialogTitle")}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {t("inspector.deleteDialogDesc", { title: task.title })}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
              <AlertDialogAction
                disabled={busyAction === "delete"}
                onClick={() => void handleDelete()}
              >
                {busyAction === "delete" && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                )}
                {t("inspector.confirmDelete")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}

      <div ref={scrollRef} className={cn(
        "task-inspector-body min-h-0 flex-1 overflow-y-auto overscroll-contain",
        split && "grid grid-cols-[minmax(0,1fr)_20rem]",
      )}>
        <div hidden={!split && showProperties} className="min-w-0 space-y-5 px-4 py-5 sm:px-6 lg:px-8 lg:py-6">
          <textarea
            aria-label={t("inspector.taskTitleAria")}
            rows={1}
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value.replace(/[\r\n]+/g, " "))}
            onBlur={() => void commitTitle()}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === "Enter") {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }}
            className={cn(
              "block field-sizing-content max-h-[35dvh] w-full resize-none rounded-md bg-transparent text-lg leading-snug font-semibold tracking-tight text-pretty wrap-anywhere outline-none focus-visible:ring-2 focus-visible:ring-ring/50 md:text-[22px] md:font-bold",
              isDone ? "text-muted-foreground line-through" : "text-foreground",
            )}
          />
          {!split && (
            <div>
              <Button ref={summaryRef} type="button" variant="ghost" aria-label={t("inspector.properties")} aria-describedby="inspector-summary"
                className="h-auto min-h-11 w-full flex-wrap justify-start gap-2 bg-muted px-2 py-2 text-xs"
                onClick={() => {
                  previousScroll.current = scrollRef.current?.scrollTop ?? 0;
                  setShowProperties(true);
                }}>
                <span id="inspector-summary" className="flex flex-wrap items-center gap-2">
                  <span className="rounded-md bg-brand-soft px-2 py-1 text-primary">
                    {statusOptions.find(option => option.value === task.status)?.label}
                  </span>
                  {task.dueAt && <span className="inline-flex items-center gap-1 tabular-nums">
                    <Calendar className="size-3.5" />{formatDateTimeShort(task.dueAt, locale)}
                  </span>}
                </span>
                <span className="ml-auto flex items-center gap-1">
                  {t("inspector.properties")}<ChevronRight className="size-3.5" />
                </span>
              </Button>
              {feedback && <div className="mt-1 text-xs text-muted-foreground">{feedbackLabel}</div>}
            </div>
          )}
          <div>
            <div className="mb-2 flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
                <ListChecks className="size-4" />
                {t("inspector.subtasks")}
              </span>
              {sortedSubtasks.length > 0 && (
                <span className="tabular-nums text-xs text-muted-foreground">
                  {t("inspector.subtasksDone", {
                    completed: completedSubtaskCount,
                    total: sortedSubtasks.length,
                  })}
                </span>
              )}
              {sortedSubtasks.length > 0 && (
                <div role="progressbar" aria-label={t("inspector.subtasks")} aria-valuenow={completedSubtaskCount}
                  aria-valuemin={0} aria-valuemax={sortedSubtasks.length}
                  className="h-1.5 w-20 overflow-hidden rounded-full bg-muted-foreground/30">
                  <div
                    className={cn(
                      "h-full rounded-full motion-safe:transition-[width,background-color] motion-safe:duration-200",
                      completedSubtaskCount === sortedSubtasks.length ? "bg-success" : "bg-primary",
                    )}
                    style={{
                      width: `${Math.round((completedSubtaskCount / sortedSubtasks.length) * 100)}%`,
                    }}
                  />
                </div>
              )}
            </div>

            <DndContext
              sensors={subtaskSensors}
              collisionDetection={(args) =>
                args.pointerCoordinates
                  ? pointerWithin(args)
                  : closestCenter(args)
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
                        className="group/check grid size-6 shrink-0 place-items-center rounded outline-none focus-visible:ring-2 focus-visible:ring-ring/50 max-lg:size-11 pointer-coarse:size-11"
                      >
                        <span className={cn(
                          "grid size-4 place-items-center rounded border transition-colors max-md:size-5 pointer-coarse:size-5",
                          subtask.isCompleted
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-task-check group-hover/check:border-primary",
                        )}>
                          {subtask.isCompleted && <Check className="size-3 stroke-[3]" />}
                        </span>
                      </button>

                      {editingSubtaskId === subtask.id ? (
                        <input
                          ref={renameInputRef}
                          type="text"
                          autoFocus
                          value={editingSubtaskTitle}
                          onChange={(e) => setEditingSubtaskTitle(e.target.value)}
                          onBlur={() => void handleSaveSubtaskRename(subtask)}
                          onKeyDown={(e) => {
                            if (e.nativeEvent.isComposing || e.keyCode === 229) {
                              return;
                            }
                            if (e.key === "Enter") {
                              e.preventDefault();
                              void handleSaveSubtaskRename(subtask);
                            } else if (e.key === "Escape") {
                              e.preventDefault();
                              e.stopPropagation();
                              setEditingSubtaskId(null);
                            }
                          }}
                          className="min-w-0 flex-1 rounded bg-card px-1.5 py-0.5 text-xs text-foreground ring-1 ring-ring focus:outline-none"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingSubtaskId(subtask.id);
                            setEditingSubtaskTitle(subtask.title);
                          }}
                          className={cn(
                            "min-w-0 flex-1 wrap-anywhere text-left text-sm max-lg:min-h-11 pointer-coarse:min-h-11",
                            subtask.isCompleted
                              ? "text-muted-foreground line-through"
                              : "text-foreground",
                          )}
                        >
                          {subtask.title}
                        </button>
                      )}

                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={t("inspector.subtaskActions", { title: subtask.title })}
                            className="shrink-0 text-muted-foreground max-lg:size-11 pointer-coarse:size-11"
                          >
                            <Ellipsis className="size-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="max-md:[&_[role=menuitem]]:min-h-11 pointer-coarse:[&_[role=menuitem]]:min-h-11">
                          <DropdownMenuItem
                            disabled={isSavingSubtaskOrder || index === 0}
                            onSelect={() => void handleMoveSubtask(index, index - 1)}
                          >
                            <ArrowUp className="size-4" /> {t("inspector.moveSubtaskUpAria")}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            disabled={isSavingSubtaskOrder || index === subtaskIds.length - 1}
                            onSelect={() => void handleMoveSubtask(index, index + 1)}
                          >
                            <ArrowDown className="size-4" /> {t("inspector.moveSubtaskDownAria")}
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            variant="destructive"
                            aria-label={t("inspector.deleteSubtaskAria", { title: subtask.title })}
                            onSelect={() => void onDeleteSubtask(task.id, subtask.id)}
                          >
                            <Trash2 className="size-4" /> {t("common.delete")}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </SortableSubtaskRow>
                  ))}
                </div>
              </SortableContext>
            </DndContext>

            <form onSubmit={handleAddSubtask} className="group/add relative mt-1 flex items-center gap-1.5">
              {!newSubtaskTitle && <Plus className="pointer-events-none absolute left-1 size-4 text-primary group-focus-within/add:hidden" />}
              <Input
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
                aria-label={t("inspector.addSubtaskPlaceholder")}
                className="h-8 min-w-0 flex-1 px-2.5 text-[13px] placeholder-shown:not-focus:border-transparent placeholder-shown:not-focus:bg-transparent placeholder-shown:not-focus:pl-7 placeholder-shown:not-focus:shadow-none"
              />
              <Button
                type="submit"
                variant="outline"
                className={cn(!newSubtaskTitle && "hidden group-focus-within/add:inline-flex")}
                size="default"
                disabled={!newSubtaskTitle.trim() || busyAction === "add-subtask"}
              >
                <Plus className="h-3.5 w-3.5" />
                {t("common.add")}
              </Button>
            </form>
          </div>
          <TaskAttachments key={`${task.workspaceId}/${task.id}`} workspaceId={task.workspaceId} taskId={task.id} canManage={canDelete} />
          <section className="space-y-2 border-t border-border pt-4">
            {!isEditingNotes && !descDraft.trim() ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="-ml-2 justify-start text-muted-foreground"
                onClick={() => setIsEditingNotes(true)}
              >
                <Plus className="h-4 w-4" />
                {t("inspector.addNotes")}
              </Button>
            ) : (
              <>
                <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                  <FileText aria-hidden="true" className="size-4" />
                  {t("inspector.notesMarkdown")}
                </h3>
                {isEditingNotes ? (
                  <Textarea
                    ref={notesInputRef}
                    autoFocus
                    aria-label={t("inspector.taskNotesAria")}
                    rows={5}
                    value={descDraft}
                    onChange={(e) => setNotesDraft(e.target.value)}
                    onBlur={() => {
                      setIsEditingNotes(false);
                      if (!descDraft.trim()) setNotesExpanded(false);
                      void commitDescription();
                    }}
                    placeholder={t("inspector.notesPlaceholder")}
                    className="field-sizing-content max-h-[40dvh] resize-y rounded-xl py-2.5"
                  />
                ) : (
                  <NotesPreview
                    text={descDraft}
                    expanded={notesExpanded}
                    setExpanded={setNotesExpanded}
                    onEdit={() => setIsEditingNotes(true)}
                  />
                )}
              </>
            )}
            {!isEditingNotes && notesSaveState === "failed" && (
              <Button type="button" variant="outline" size="xs" onClick={() => void commitDescription()}>
                {t("common.retry")}
              </Button>
            )}
          </section>
          <TaskDiscussion key={task.id} task={task} members={members} />
        </div>

        <aside hidden={!split && !showProperties} data-glass-surface="inspector-well"
          className="min-w-0 flex-col bg-muted/60 px-4 py-5 [&:not([hidden])]:flex sm:px-5 lg:border-l lg:border-border lg:py-6">
          {!split && (
            <Button ref={backRef} variant="ghost" className="mb-3 self-start text-primary" onClick={returnToTask}>
              <ChevronLeft />{t("inspector.back")}
            </Button>
          )}
          <section aria-labelledby="inspector-properties">
            <h3 id="inspector-properties" className="mb-2 text-sm font-semibold">{t("inspector.properties")}</h3>
            <div className={propertyRow}>
              <Label
                htmlFor="inspector-status"
                className="gap-2 text-xs text-text-secondary"
              >
                <CircleDot className="size-4" />{t("inspector.status")}
              </Label>
              <Select
                value={task.status}
                onValueChange={(next) =>
                  void onPatchTask(task.id, { status: next as TaskStatus })
                }
              >
                <SelectTrigger id="inspector-status" className={cn(propertyControl, "[&_[data-slot=select-value]]:rounded-md [&_[data-slot=select-value]]:bg-brand-soft [&_[data-slot=select-value]]:px-2 [&_[data-slot=select-value]]:py-1")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {statusOptions.map((s) => (
                    <SelectItem key={s.value} value={s.value}>
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: s.dotColor }}
                        />
                        <span>{s.label}</span>
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className={propertyRow}>
              <Label
                htmlFor="inspector-priority"
                className="gap-2 text-xs text-text-secondary"
              >
                <Flag className="size-4" />{t("inspector.priority")}
              </Label>
              <Select
                value={task.priority}
                onValueChange={(next) =>
                  void onPatchTask(task.id, { priority: next as TaskPriority })
                }
              >
                <SelectTrigger id="inspector-priority" className={propertyControl}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {priorityOptions.map((p) => (
                    <SelectItem key={p.value} value={p.value}>
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: p.dotColor }}
                        />
                        <span>{p.label}</span>
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className={propertyRow}>
              <Label
                htmlFor="inspector-assignee"
                className="gap-2 text-xs text-text-secondary"
              >
                <UserRound className="size-4" />{t("inspector.assignee")}
              </Label>
              <Select
                value={task.assigneeId ?? UNASSIGNED_SENTINEL}
                onValueChange={(next) =>
                  void onPatchTask(task.id, {
                    assigneeId: next === UNASSIGNED_SENTINEL ? null : next,
                  })
                }
              >
                <SelectTrigger id="inspector-assignee" className={propertyControl}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={UNASSIGNED_SENTINEL}>
                    {t("header.unassigned")}
                  </SelectItem>
                  {task.assigneeId && !hasAssigneeInMembers && (
                    <SelectItem
                      value={task.assigneeId}
                      textValue={missingAssigneeLabel}
                    >
                      <span className="truncate text-muted-foreground">
                        {missingAssigneeLabel}
                      </span>
                    </SelectItem>
                  )}
                  {members.map((m) => (
                    <SelectItem
                      key={m.userId}
                      value={m.userId}
                      textValue={m.displayName}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Avatar
                          name={m.displayName}
                          color={m.avatarColor}
                          size="xs"
                          aria-hidden="true"
                          className="h-4 w-4 text-[9px]"
                        />
                        <span className="truncate">{m.displayName}</span>
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <PropertyEditor label={t("inspector.tags")} icon={<Hash />} side={side}
              summary={task.tags.length ? task.tags.map(tag => (
                <span key={tag.id} className="inline-flex max-w-full items-center gap-1.5 rounded-md px-2 py-1 text-xs"
                  style={{ backgroundColor: `color-mix(in srgb, ${tag.color} 12%, transparent)` }}>
                  <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: tag.color }} />
                  <span className="truncate">{tag.name}</span>
                </span>
              )) : t("inspector.selectTags")}>
              <h4 className="text-sm font-semibold">{t("inspector.tags")}</h4>
              {tags.length === 0 ? (
                <p className="text-xs text-muted-foreground">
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
                        aria-pressed={active}
                        onClick={() => void handleToggleTag(tag.id)}
                        className={cn(
                          "inline-flex min-h-6 max-w-full items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs wrap-anywhere transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50 max-lg:min-h-11 pointer-coarse:min-h-11",
                          active
                            ? "border-primary bg-brand-badge-bg font-medium text-primary"
                            : "border-border bg-background text-text-secondary hover:border-input",
                        )}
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
            </PropertyEditor>
          </section>

          <section aria-labelledby="inspector-schedule" className="mt-4 min-w-0 border-t border-border pt-5">
            <h3 id="inspector-schedule" className="mb-2 text-sm font-semibold">
              {t("inspector.schedule")}
            </h3>
            <div className={propertyRow}>
              <Label htmlFor="inspector-due" className="gap-2 text-xs text-text-secondary">
                <Calendar className="size-4" />{t("inspector.dueDate")}
              </Label>
              <DateTimePicker
                id="inspector-due"
                className={cn(propertyControl, "justify-start [&>svg]:hidden", task.dueAt && "font-medium text-primary")}
                value={task.dueAt}
                defaultTime="23:59"
                popoverAriaLabel={t("inspector.dueDate")}
                presets={[
                  { label: t("quickAdd.dueToday"), getValue: getTodayEndOfDayIso },
                  { label: t("quickAdd.dueTomorrow"), getValue: getTomorrowEndOfDayIso },
                  { label: t("quickAdd.dueNextWeek"), getValue: getNextWeekEndOfDayIso },
                ]}
                onCommit={(iso) => void onPatchTask(task.id, { dueAt: iso })}
              />
            </div>
            <PropertyEditor label={t("inspector.planned")} icon={<Clock />} side={side}
              summary={task.plannedStartAt && task.plannedEndAt
                ? [task.plannedStartAt, task.plannedEndAt].map(iso => formatDateTimeShort(iso, locale)).join(" – ")
                : t("inspector.setStart")}>
              <PlannedTime key={`${task.id}:${task.plannedStartAt}:${task.plannedEndAt}`}
                task={task} patch={onPatchTask} busy={saveState === "saving"} />
            </PropertyEditor>

            <PropertyEditor label={t("inspector.reminder")} icon={<Bell />} side={side} summary={reminderSummary}
              editorTitle={t("inspector.reminderSettings")}>
              <Label htmlFor="inspector-remind">{t("inspector.reminderSettings")}</Label>
              <DateTimePicker
                id="inspector-remind"
                value={task.remindAt}
                defaultTime="09:00"
                timeZone={TASK_REMINDER_TIME_ZONE}
                popoverAriaLabel={t("inspector.reminder")}
                onCommit={(iso) => void onPatchTask(task.id, { remindAt: iso })}
              />
              {task.remindAt ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                    <AlarmClock className="h-3 w-3" />
                    {t("inspector.snooze")}
                  </span>
                  <Button
                    variant="outline"
                    size="xs"
                    disabled={busyAction === "snooze-15"}
                    onClick={() => void handleSnooze(15, "snooze-15")}
                    className="font-normal text-text-secondary"
                  >
                    {t("inspector.snooze15m")}
                  </Button>
                  <Button
                    variant="outline"
                    size="xs"
                    disabled={busyAction === "snooze-60"}
                    onClick={() => void handleSnooze(60, "snooze-60")}
                    className="font-normal text-text-secondary"
                  >
                    {t("inspector.snooze1h")}
                  </Button>
                  <Button
                    variant="outline"
                    size="xs"
                    disabled={busyAction === "snooze-tmrw"}
                    onClick={() =>
                      void handleSnooze(getMinutesUntilTomorrow9am(), "snooze-tmrw")
                    }
                    className="font-normal text-text-secondary"
                  >
                    {t("inspector.snoozeTomorrow")}
                  </Button>
                </div>
              ) : (
                  <Button
                    variant="link"
                    size="xs"
                    onClick={() =>
                      void onPatchTask(task.id, {
                        remindAt: getReminderPresetIso("in1h"),
                      })
                    }
                    className="ml-auto px-1 text-[11px]"
                  >
                    {t("inspector.setReminder1h")}
                  </Button>
              )}
              <ReminderOptions key={task.id} task={task} userId={user.id} patch={onPatchTask} busy={saveState === "saving"} />
            </PropertyEditor>

            <PropertyEditor label={t("inspector.recurrence")} icon={<Repeat />} side={side}
              summary={formatRecurrenceSummary(task.recurrenceRule, task.recurrenceInterval, locale) ?? t("inspector.recurrenceNone")}>
              <h4 className="text-sm font-semibold">{t("inspector.recurrence")}</h4>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(8rem,1fr))] gap-2">
                <Select
                  value={task.recurrenceRule}
                  onValueChange={(next) => {
                    const rule = next as RecurrenceRule;
                    if (rule === "none") {
                      setRecurrenceIntervalDraft("1");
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
                            recurrenceTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                            recurrenceWeekdays: rule === "weekly_days" ? [new Date(task.dueAt ?? Date.now()).getDay()] : [],
                            recurrenceInterval: Math.max(
                              1,
                              Math.min(3650, task.recurrenceInterval || 1),
                            ),
                          },
                    );
                  }}
                >
                  <SelectTrigger
                    aria-label={t("inspector.recurrenceRuleAria")}
                    className="w-full"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">
                      {t("inspector.recurrenceNone")}
                    </SelectItem>
                    <SelectItem value="daily">
                      {t("inspector.recurrenceDaily")}
                    </SelectItem>
                    <SelectItem value="weekly">
                      {t("inspector.recurrenceWeekly")}
                    </SelectItem>
                    <SelectItem value="monthly">
                      {t("inspector.recurrenceMonthly")}
                    </SelectItem>
                    {(["yearly", "weekdays", "weekly_days", "month_end", "last_weekday", "first_monday"] as const).map(rule => (
                      <SelectItem key={rule} value={rule}>
                        {formatRecurrenceSummary(rule, 1, locale)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                {task.recurrenceRule !== "none" && (
                  <label className="flex h-8 items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 text-xs text-text-secondary shadow-[var(--shadow-sm)] focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/25">
                    <span className="shrink-0">
                      {t("inspector.recurrenceEvery")}
                    </span>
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
                      className="tabular-nums w-12 min-w-0 bg-transparent text-center font-medium text-foreground focus:outline-none"
                    />
                    {recurrenceUnit && (
                      <span className="shrink-0">{recurrenceUnit}</span>
                    )}
                  </label>
                )}
              </div>

              {task.recurrenceRule !== "none" && (
                <RepeatOptions key={task.id} task={task} patch={onPatchTask} busy={saveState === "saving"} />
              )}
              {task.recurrenceRule !== "none" && (
                <div className="flex items-center gap-2 pt-0.5">
                  <Label
                    htmlFor="inspector-recurrence-end"
                    className="shrink-0 text-[11px] text-muted-foreground"
                  >
                    {t("inspector.endsOn")}
                  </Label>
                  <DatePicker
                    id="inspector-recurrence-end"
                    value={task.recurrenceEndAt}
                    popoverAriaLabel={t("inspector.endsOn")}
                    onChange={(ymd) =>
                      void onPatchTask(task.id, {
                        recurrenceEndAt: ymd ? fromDateInputEndOfDay(ymd) : null,
                      })
                    }
                    className="flex-1"
                  />
                  {task.recurrenceEndAt && (
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() =>
                        void onPatchTask(task.id, { recurrenceEndAt: null })
                      }
                      className="shrink-0 px-1.5 text-[11px] text-muted-foreground hover:text-danger-text"
                    >
                      {t("common.clear")}
                    </Button>
                  )}
                </div>
              )}
            </PropertyEditor>
          </section>

          <div className="mt-auto flex flex-col gap-1 pt-6 text-xs text-muted-foreground">
            {feedbackLabel}
            {!canDelete && (
              <span
                data-testid="delete-restricted-note"
                className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"
              >
                <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                {t("inspector.deleteRestricted")}
              </span>
            )}
          </div>
        </aside>
      </div>
    </>
  );

  if (placement === "right") {
    return (
      <Sheet
        open
        onOpenChange={(nextOpen) => {
          if (!nextOpen) closeInspector();
        }}
      >
        <SheetContent
          side="right"
          aria-label={t("inspector.asideAria")}
          aria-describedby={undefined}
          data-placement="right"
          data-width={width}
          onOpenAutoFocus={handleOpenAutoFocus}
          onEscapeKeyDown={handleEscapeKeyDown}
          overlayClassName="bg-black/25 backdrop-blur-none"
          className={cn(
            "flex h-full min-h-0 w-full flex-col overflow-hidden p-0",
            TASK_DETAILS_MAX_WIDTH.right[width],
          )}
        >
          <VisuallyHidden.Root>
            <SheetTitle>{t("inspector.asideAria")}</SheetTitle>
          </VisuallyHidden.Root>
          {innerBody}
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Dialog
      open
      onOpenChange={(nextOpen) => {
        if (!nextOpen) closeInspector();
      }}
    >
      <DialogContent
        aria-label={t("inspector.asideAria")}
        aria-describedby={undefined}
        data-placement="center"
        data-width={width}
        onOpenAutoFocus={handleOpenAutoFocus}
        onEscapeKeyDown={handleEscapeKeyDown}
        className={cn(
          "flex max-h-[calc(100dvh-1rem)] min-h-0 flex-col gap-0 overflow-hidden p-0 max-sm:w-[calc(100%-1rem)] sm:max-h-[calc(100dvh-3rem)] lg:min-h-[min(780px,calc(100dvh-3rem))]",
          TASK_DETAILS_MAX_WIDTH.center[width],
        )}
      >
        <VisuallyHidden.Root>
          <DialogTitle>{t("inspector.asideAria")}</DialogTitle>
        </VisuallyHidden.Root>
        {innerBody}
      </DialogContent>
    </Dialog>
  );
}
