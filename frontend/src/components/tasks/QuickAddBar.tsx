import { useEffect, useState, type FormEvent, type RefObject } from "react";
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
import { PRIORITY_OPTIONS } from "@/lib/taskMeta";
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
          placeholder={
            navigation.kind === "view" && navigation.view === "today"
              ? "Add a task for Today... (press Enter)"
              : navigation.kind === "view" && navigation.view === "upcoming"
                ? "Add an upcoming task (due Tomorrow)... (press Enter)"
                : "Add a task... (press N anytime, Enter to save)"
          }
          className="min-w-0 flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
        />
        <button
          type="submit"
          disabled={!title.trim() || submitting}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[var(--accent)] px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-45"
        >
          {submitting && <Loader2 className="h-3 w-3 animate-spin" />}
          Add
        </button>
      </div>

      {(expanded || title.length > 0) && (
        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 px-3.5 py-2 text-xs">
          <label className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[var(--text-secondary)]">
            <Flag className="h-3 w-3 text-[var(--text-muted)]" />
            <select
              aria-label="Quick add priority"
              value={priority}
              onChange={(e) => setPriority(e.target.value as TaskPriority)}
              className="bg-transparent text-xs focus:outline-none"
            >
              {PRIORITY_OPTIONS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.shortLabel}
                </option>
              ))}
            </select>
          </label>

          <label className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[var(--text-secondary)]">
            <Calendar className="h-3 w-3 text-[var(--text-muted)]" />
            <select
              aria-label="Quick add due date"
              value={duePreset}
              onChange={(e) => setDuePreset(e.target.value as DuePreset)}
              className="bg-transparent text-xs focus:outline-none"
            >
              <option value="none">No due date</option>
              <option value="today">Today</option>
              <option value="tomorrow">Tomorrow</option>
              <option value="next_week">Next week</option>
            </select>
          </label>

          <label className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[var(--text-secondary)]">
            <User className="h-3 w-3 text-[var(--text-muted)]" />
            <select
              aria-label="Quick add assignee"
              value={assigneeId}
              onChange={(e) => setAssigneeId(e.target.value)}
              className="max-w-[130px] bg-transparent text-xs focus:outline-none"
            >
              <option value="">Unassigned</option>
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
              aria-label="Quick add project"
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
              className="max-w-[140px] bg-transparent text-xs focus:outline-none"
            >
              <option value="">Inbox</option>
              {selectableProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.isArchived ? `${p.name} (Archived)` : p.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
    </form>
  );
}
