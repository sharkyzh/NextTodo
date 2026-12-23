import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type Ref,
} from "react";
import type {
  CreateTaskRequest,
  ProjectDto,
  TaskPriority,
  TaskStatus,
  WorkspaceMemberDto,
} from "@contracts/api";
import { Flag, Folder, Loader2, Plus, SlidersHorizontal, User } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/button";
import { DateTimePicker } from "@/components/ui/date-picker";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  getDefaultTaskDueAt,
  getNextWeekEndOfDayIso,
  getTodayEndOfDayIso,
  getTomorrowEndOfDayIso,
} from "@/lib/dates";
import { useI18n } from "@/lib/i18n";
import { parseQuickCapture, type CaptureField } from "@/lib/quickCapture";
import {
  getPriorityOptions,
  getSmartViewMeta,
  getStatusMeta,
  getStatusOptions,
} from "@/lib/taskMeta";
import { cn } from "@/lib/utils";
import type { NavigationSelection } from "@/components/sidebar/Sidebar";

const UNASSIGNED_SENTINEL = "__unassigned__";
const INBOX_SENTINEL = "__inbox__";

interface QuickAddBarProps {
  inputRef?: Ref<HTMLInputElement>;
  templateRef?: Ref<HTMLDivElement>;
  navigation: NavigationSelection;
  projects: ProjectDto[];
  members: WorkspaceMemberDto[];
  defaultStatus?: TaskStatus;
  defaultDueAt?: string | null;
  defaultAssigneeId?: string;
  defaultPriority?: TaskPriority;
  columnStatus?: TaskStatus;
  onCreateTask: (req: CreateTaskRequest) => Promise<void>;
  onCancel?: () => void;
}

export function QuickAddBar({
  inputRef,
  templateRef,
  navigation,
  projects,
  members,
  defaultStatus = "todo",
  defaultDueAt,
  defaultAssigneeId = "",
  defaultPriority = "none",
  columnStatus,
  onCreateTask,
  onCancel,
}: QuickAddBarProps) {
  const { locale, t } = useI18n();
  const priorityOptions = getPriorityOptions(locale);
  const columnLabel = columnStatus ? getStatusMeta(columnStatus, locale).label : undefined;
  const defaultProjectId =
    navigation.kind === "project" ? navigation.projectId : "";
  const view = navigation.kind === "view" ? navigation.view : undefined;

  const [title, setTitle] = useState("");
  const [pendingLines, setPendingLines] = useState<string[]>([]);
  const [ignored, setIgnored] = useState<CaptureField[]>([]);
  const capture = useMemo(() => parseQuickCapture(title, projects, members, ignored), [title, projects, members, ignored]);
  const ignore = (field: CaptureField) => setIgnored(prev => [...prev, field]);
  const [draftStatus, setDraftStatus] = useState<TaskStatus>();
  const [priority, setPriority] = useState<TaskPriority>(defaultPriority);
  const [draftDueAt, setDraftDueAt] = useState<string | null>();
  const [assigneeId, setAssigneeId] = useState(defaultAssigneeId);
  const [projectId, setProjectId] = useState<string>(defaultProjectId);
  const [expanded, setExpanded] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const isComposingRef = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (!expanded || title || onCancel) return;
    let startedOutside = false;
    const trackPointer = (event: PointerEvent) => {
      const target = event.target;
      // A select may move focus and retarget the click after pointerdown.
      startedOutside = target instanceof Element && !formRef.current?.contains(target) &&
        !target.closest('[data-slot="popover-content"], [data-slot="select-content"]');
    };
    const collapseOutside = (event: MouseEvent) => {
      if (startedOutside && event.detail > 0) setExpanded(false);
    };
    document.addEventListener("pointerdown", trackPointer, true);
    document.addEventListener("click", collapseOutside, true);
    return () => {
      document.removeEventListener("pointerdown", trackPointer, true);
      document.removeEventListener("click", collapseOutside, true);
    };
  }, [expanded, title, onCancel]);

  const duePresets = useMemo(
    () => [
      { label: t("quickAdd.dueToday"), getValue: getTodayEndOfDayIso },
      { label: t("quickAdd.dueTomorrow"), getValue: getTomorrowEndOfDayIso },
      { label: t("quickAdd.dueNextWeek"), getValue: getNextWeekEndOfDayIso },
    ],
    [t],
  );

  const initialDueAt = defaultDueAt === undefined ? getDefaultTaskDueAt(view) : defaultDueAt;
  const dueAt = draftDueAt === undefined ? initialDueAt : draftDueAt;
  const status = columnStatus ?? draftStatus ?? defaultStatus;
  const effectiveProjectId =
    projectId && projects.some((p) => p.id === projectId) ? projectId : "";
  const effectiveAssigneeId =
    assigneeId && (assigneeId === defaultAssigneeId || members.some((m) => m.userId === assigneeId))
      ? assigneeId
      : "";

  const selectableProjects = projects.filter(
    (p) => !p.isArchived || p.id === effectiveProjectId,
  );

  useEffect(() => {
    setProjectId(navigation.kind === "project" ? navigation.projectId : "");
    setDraftDueAt(undefined);
    setDraftStatus(undefined);
  }, [navigation]);

  useEffect(() => {
    if (projectId && !projects.some((p) => p.id === projectId)) {
      setProjectId("");
    }
  }, [projectId, projects]);

  useEffect(() => {
    setAssigneeId(defaultAssigneeId);
  }, [defaultAssigneeId]);

  useEffect(() => {
    if (assigneeId && assigneeId !== defaultAssigneeId && !members.some((m) => m.userId === assigneeId)) {
      setAssigneeId(defaultAssigneeId);
    }
  }, [assigneeId, defaultAssigneeId, members]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isComposingRef.current) return;
    const trimmed = title.trim();
    if (!trimmed || submitting) return;

    const lines = [trimmed, ...pendingLines.map(line => line.trim()).filter(Boolean)];
    let saved = 0;
    setSubmitting(true);
    try {
      for (const line of lines) {
        const parsed = saved === 0 ? capture : parseQuickCapture(line, projects, members);
        await onCreateTask({
          title: parsed.title,
          ...(columnStatus || status !== "todo" ? { status } : {}),
          priority,
          projectId: effectiveProjectId || null,
          assigneeId: effectiveAssigneeId || null,
          dueAt,
          ...parsed.patch,
        });
        saved++;
      }
      setTitle("");
      setIgnored([]);
      setPendingLines([]);
      setMoreOpen(false);
      setDraftStatus(undefined);
      setPriority(defaultPriority);
      setAssigneeId(defaultAssigneeId);
      setDraftDueAt(undefined);
      setProjectId(
        defaultProjectId && projects.some((p) => p.id === defaultProjectId)
          ? defaultProjectId
          : "",
      );
    } catch {
      // Keep only unsaved lines so retrying never creates duplicate tasks.
      if (saved > 0) {
        setTitle(lines[saved]);
        setIgnored([]);
        setPendingLines(lines.slice(saved + 1));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      ref={formRef}
      data-glass-surface="composer"
      onSubmit={handleSubmit}
      className={cn(
        "rounded-xl border border-border bg-card shadow-[var(--shadow-sm)] transition-colors focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/20",
        columnStatus ? "mb-3" : "mb-2 md:mb-4",
      )}
    >
      <div className={cn("flex min-h-12 items-center gap-2.5 px-3.5 max-md:py-0.5", templateRef ? "py-1" : "py-2.5")}>
        <Plus className="h-4 w-4 shrink-0 text-primary" />
        <input
          ref={inputRef}
          type="text"
          aria-label={
            columnLabel
              ? t("kanban.addTaskToColumnAria", { label: columnLabel })
              : t("inspector.taskTitleAria")
          }
          autoFocus={Boolean(columnStatus || onCancel)}
          disabled={submitting}
          value={title}
          onFocus={() => setExpanded(true)}
          onChange={(e) => {
            setTitle(e.target.value);
            if (!e.target.value) setIgnored([]);
          }}
          onPaste={(event) => {
            if (columnStatus || onCancel || title || pendingLines.length) return;
            const lines = event.clipboardData.getData("text/plain").split(/\r?\n/).map(line => line.trim()).filter(Boolean);
            if (lines.length < 2) return;
            event.preventDefault();
            setTitle(lines[0]);
            setPendingLines(lines.slice(1));
          }}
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
              if (onCancel) onCancel();
              else {
                setExpanded(false);
                e.currentTarget.blur();
              }
              return;
            }
          }}
          placeholder={
            columnLabel
              ? t("kanban.newColumnTaskPlaceholder", {
                  label: locale === "en" ? columnLabel.toLowerCase() : columnLabel,
                })
              : view === "today"
                ? t("quickAdd.placeholderToday")
                : view === "upcoming"
                  ? t("quickAdd.placeholderUpcoming")
                  : t("quickAdd.placeholderDefault")
          }
          className="min-w-0 flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none max-md:min-h-11 max-md:text-base"
        />
        {!expanded && !columnStatus && !onCancel && !title && (
          <kbd aria-hidden="true" className="hidden rounded border border-border bg-muted/60 px-1.5 py-0.5 font-sans text-[11px] text-muted-foreground md:pointer-fine:inline-block">
            N
          </kbd>
        )}
        {templateRef && <div ref={templateRef} className="flex shrink-0 items-center" />}
        <Button
          type="submit"
          size="sm"
          disabled={!title.trim() || submitting}
          className={cn("shrink-0 max-md:h-11", !title.trim() && !submitting && "hidden")}
        >
          {submitting && <Loader2 className="h-3 w-3 animate-spin" />}
          {t("common.add")}{pendingLines.length > 0 && ` (${pendingLines.length + 1})`}
        </Button>
      </div>

      {pendingLines.length > 0 && (
        <div className="px-3.5 pb-2 text-xs text-muted-foreground">
          <label>
            {t("quickAdd.moreTasksLabel")}
            <textarea className="mt-1 block max-h-40 min-h-20 w-full rounded-md border border-border bg-background p-2"
              disabled={submitting} value={pendingLines.join("\n")}
              onChange={e => setPendingLines(e.target.value.split("\n"))}
              onBlur={e => setPendingLines(e.target.value.split("\n").map(line => line.trim()).filter(Boolean))} />
          </label>
          <button type="button" disabled={submitting} className="mt-1 text-primary" onClick={() => setPendingLines([])}>
            {t("quickAdd.keepFirstOnly")}
          </button>
        </div>
      )}
      {Object.keys(capture.tokens).length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 px-3.5 pb-2 text-xs">
          <span className="truncate text-text-secondary">{capture.title}</span>
          {Object.entries(capture.tokens).map(([field, token]) => (
            <button key={field} type="button" disabled={submitting} onClick={() => ignore(field as CaptureField)}
              aria-label={t("quickAdd.keepLiteralAria", { token })}
              className="rounded-md bg-active-surface px-2 py-1 text-primary hover:bg-accent">{token} ×</button>
          ))}
        </div>
      )}
      {(columnStatus || expanded) && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border bg-background/60 px-3.5 py-2 text-xs max-md:gap-1 max-md:px-1.5">
          {!title && <p className="w-full text-[11px] text-muted-foreground">
            {t("quickAdd.captureHint")}
          </p>}
          {!columnStatus && (
            <Select value={status} onValueChange={(next) => setDraftStatus(next as TaskStatus)}>
              <SelectTrigger
                size="sm"
                aria-label={t("quickAdd.statusAria")}
                className={cn("h-7 text-text-secondary max-md:order-1 max-md:h-11", !moreOpen && "max-md:hidden")}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {getStatusOptions(locale).map(({ value, label }) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <Select
            value={capture.patch.priority ?? priority}
            onValueChange={(next) => { ignore("priority"); setPriority(next as TaskPriority); }}
          >
            <SelectTrigger
              size="sm"
              aria-label={t("quickAdd.priorityAria")}
              className="h-7 gap-1.5 text-text-secondary max-md:h-11 max-md:px-2 max-[360px]:[&_svg]:hidden"
            >
              <Flag className="h-3 w-3 shrink-0 text-muted-foreground max-md:hidden" />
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
                    <span>{p.shortLabel}</span>
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <DateTimePicker
            value={capture.patch.dueAt ?? dueAt}
            onCommit={next => { ignore("dueAt"); setDraftDueAt(next); }}
            placeholder={t("quickAdd.dueNone")}
            ariaLabel={t(columnStatus ? "inspector.dueDate" : "quickAdd.dueAria")}
            disabled={submitting}
            className="h-7 w-auto max-w-full max-md:h-11 max-md:px-2 max-[360px]:[&_svg]:hidden"
            presets={duePresets}
          />
          <Button type="button" variant={moreOpen ? "secondary" : "ghost"} size="icon"
            aria-label={t("quickAdd.more")} aria-expanded={moreOpen}
            onClick={() => setMoreOpen(!moreOpen)} className="size-11 md:hidden">
            <SlidersHorizontal className="size-4" />
          </Button>

          <Select
            value={capture.patch.assigneeId || effectiveAssigneeId || UNASSIGNED_SENTINEL}
            onValueChange={(next) => {
              ignore("assigneeId");
              setAssigneeId(next === UNASSIGNED_SENTINEL ? "" : next);
            }}
          >
            <SelectTrigger
              size="sm"
              aria-label={t("quickAdd.assigneeAria")}
              className={cn("h-7 max-w-[160px] gap-1.5 text-text-secondary max-md:order-1 max-md:h-11", !moreOpen && "max-md:hidden")}
            >
              <User className="h-3 w-3 shrink-0 text-muted-foreground" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={UNASSIGNED_SENTINEL}>
                {t("header.unassigned")}
              </SelectItem>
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

          <Select
            value={capture.patch.projectId || effectiveProjectId || INBOX_SENTINEL}
            onValueChange={(next) => {
              ignore("projectId");
              setProjectId(next === INBOX_SENTINEL ? "" : next);
            }}
          >
            <SelectTrigger
              size="sm"
              aria-label={t("quickAdd.projectAria")}
              className={cn("h-7 max-w-[180px] gap-1.5 text-text-secondary max-md:order-1 max-md:h-11", !moreOpen && "max-md:hidden")}
            >
              <Folder className="h-3 w-3 shrink-0 text-muted-foreground" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={INBOX_SENTINEL}>
                {getSmartViewMeta("inbox", locale).label}
              </SelectItem>
              {selectableProjects.map((p) => {
                const label = p.isArchived
                  ? t("quickAdd.archivedSuffix", { name: p.name })
                  : p.name;
                return (
                  <SelectItem key={p.id} value={p.id} textValue={label}>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: p.color }}
                      />
                      <span className="truncate">{label}</span>
                    </span>
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
          {onCancel && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onCancel}
              className="ml-auto text-muted-foreground max-md:order-2 max-md:h-11"
            >
              {t("common.cancel")}
            </Button>
          )}
        </div>
      )}
    </form>
  );
}
