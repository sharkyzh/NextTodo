import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type RefObject,
} from "react";
import type {
  CreateTaskRequest,
  ProjectDto,
  TaskPriority,
  WorkspaceMemberDto,
} from "@contracts/api";
import { Calendar, Flag, Folder, Loader2, Plus, User } from "lucide-react";
import {
  getNextWeekEndOfDayIso,
  getTodayEndOfDayIso,
  getTomorrowEndOfDayIso,
} from "@/lib/dates";
import { useI18n } from "@/lib/i18n";
import { getPriorityOptions, getSmartViewMeta } from "@/lib/taskMeta";
import type { NavigationSelection } from "@/components/sidebar/Sidebar";

type DuePreset = "none" | "today" | "tomorrow" | "next_week";

interface QuickAddBarProps {
  inputRef: RefObject<HTMLInputElement | null>;
  navigation: NavigationSelection;
  projects: ProjectDto[];
  members: WorkspaceMemberDto[];
  onCreateTask: (req: CreateTaskRequest) => Promise<void>;
}

function getDefaultDuePreset(navigation: NavigationSelection): DuePreset {
  if (navigation.kind === "view" && navigation.view === "today") {
    return "today";
  }
  if (navigation.kind === "view" && navigation.view === "upcoming") {
    return "tomorrow";
  }
  return "none";
}

export function QuickAddBar({
  inputRef,
  navigation,
  projects,
  members,
  onCreateTask,
}: QuickAddBarProps) {
  const { locale, t } = useI18n();
  const priorityOptions = getPriorityOptions(locale);
  const defaultProjectId =
    navigation.kind === "project" ? navigation.projectId : "";
  const defaultDuePreset = getDefaultDuePreset(navigation);

  const [title, setTitle] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("none");
  const [duePreset, setDuePreset] = useState<DuePreset>(defaultDuePreset);
  const [assigneeId, setAssigneeId] = useState<string>("");
  const [projectId, setProjectId] = useState<string>(defaultProjectId);
  const [expanded, setExpanded] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const isComposingRef = useRef(false);

  const selectableProjects = projects.filter(
    (p) => !p.isArchived || p.id === projectId,
  );

  useEffect(() => {
    setProjectId(navigation.kind === "project" ? navigation.projectId : "");
    setDuePreset(getDefaultDuePreset(navigation));
  }, [navigation]);

  const resolveDueAt = (preset: DuePreset): string | null => {
    if (preset === "today") return getTodayEndOfDayIso();
    if (preset === "tomorrow") return getTomorrowEndOfDayIso();
    if (preset === "next_week") return getNextWeekEndOfDayIso();
    return null;
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isComposingRef.current) return;
    const trimmed = title.trim();
    if (!trimmed || submitting) return;

    setSubmitting(true);
    try {
      await onCreateTask({
        title: trimmed,
        priority,
        projectId: projectId || null,
        assigneeId: assigneeId || null,
        dueAt: resolveDueAt(duePreset),
      });
      setTitle("");
      setPriority("none");
      setAssigneeId("");
      setDuePreset(defaultDuePreset);
      setProjectId(defaultProjectId);
    } catch {
      // Error toast is already handled by WorkspaceShell; preserve user's draft text
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="mb-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-sm)] transition-colors focus-within:border-[var(--accent)]"
    >
      <div className="flex items-center gap-2.5 px-3.5 py-2.5">
        <Plus className="h-4 w-4 shrink-0 text-[var(--accent)]" />
        <input
          ref={inputRef}
          type="text"
          value={title}
          onFocus={() => setExpanded(true)}
          onChange={(e) => setTitle(e.target.value)}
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
          }}
          placeholder={
            navigation.kind === "view" && navigation.view === "today"
              ? t("quickAdd.placeholderToday")
              : navigation.kind === "view" && navigation.view === "upcoming"
                ? t("quickAdd.placeholderUpcoming")
                : t("quickAdd.placeholderDefault")
          }
          className="min-w-0 flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
        />
        <button
          type="submit"
          disabled={!title.trim() || submitting}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[var(--accent)] px-2.5 py-1 text-xs font-medium text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-45"
        >
          {submitting && <Loader2 className="h-3 w-3 animate-spin" />}
          {t("common.add")}
        </button>
      </div>

      {(expanded || title.length > 0) && (
        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 px-3.5 py-2 text-xs">
          <label className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[var(--text-secondary)]">
            <Flag className="h-3 w-3 text-[var(--text-muted)]" />
            <select
              aria-label={t("quickAdd.priorityAria")}
              value={priority}
              onChange={(e) => setPriority(e.target.value as TaskPriority)}
              className="bg-transparent text-xs focus:outline-none"
            >
              {priorityOptions.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.shortLabel}
                </option>
              ))}
            </select>
          </label>

          <label className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[var(--text-secondary)]">
            <Calendar className="h-3 w-3 text-[var(--text-muted)]" />
            <select
              aria-label={t("quickAdd.dueAria")}
              value={duePreset}
              onChange={(e) => setDuePreset(e.target.value as DuePreset)}
              className="bg-transparent text-xs focus:outline-none"
            >
              <option value="none">{t("quickAdd.dueNone")}</option>
              <option value="today">{t("quickAdd.dueToday")}</option>
              <option value="tomorrow">{t("quickAdd.dueTomorrow")}</option>
              <option value="next_week">{t("quickAdd.dueNextWeek")}</option>
            </select>
          </label>

          <label className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[var(--text-secondary)]">
            <User className="h-3 w-3 text-[var(--text-muted)]" />
            <select
              aria-label={t("quickAdd.assigneeAria")}
              value={assigneeId}
              onChange={(e) => setAssigneeId(e.target.value)}
              className="max-w-[130px] bg-transparent text-xs focus:outline-none"
            >
              <option value="">{t("header.unassigned")}</option>
              {members.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.displayName}
                </option>
              ))}
            </select>
          </label>

          <label className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[var(--text-secondary)]">
            <Folder className="h-3 w-3 text-[var(--text-muted)]" />
            <select
              aria-label={t("quickAdd.projectAria")}
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
              className="max-w-[140px] bg-transparent text-xs focus:outline-none"
            >
              <option value="">{getSmartViewMeta("inbox", locale).label}</option>
              {selectableProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.isArchived
                    ? t("quickAdd.archivedSuffix", { name: p.name })
                    : p.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
    </form>
  );
}
