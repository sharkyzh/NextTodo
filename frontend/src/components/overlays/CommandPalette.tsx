import { useEffect, useMemo, useState } from "react";
import type { ProjectDto, SmartView, TaskDto } from "@contracts/api";
import {
  Bell,
  Calendar,
  CalendarClock,
  CheckCircle2,
  Folder,
  Inbox,
  Kanban,
  Layers,
  List,
  Loader2,
  Moon,
  Plus,
  Search,
  Settings,
  X,
} from "lucide-react";
import { api } from "@/api/endpoints";
import { isAbortError } from "@/api/client";
import { formatDueDate } from "@/lib/dates";
import type { NavigationSelection } from "@/components/sidebar/Sidebar";
import type { DisplayMode } from "@/components/tasks/WorkspaceHeader";

interface CommandPaletteProps {
  open: boolean;
  workspaceId: string;
  projects: ProjectDto[];
  displayMode: DisplayMode;
  onClose: () => void;
  onSelectTask: (task: TaskDto) => void;
  onSelectNavigation: (nav: NavigationSelection) => void;
  onQuickAdd: () => void;
  onToggleDisplayMode: () => void;
  onCycleTheme: () => void;
  onOpenTeamSettings: () => void;
  onOpenNotifications: () => void;
}

interface PaletteItem {
  id: string;
  section: "Tasks" | "Navigate" | "Actions";
  title: string;
  subtitle?: string;
  dotColor?: string;
  completed?: boolean;
  icon: typeof Search;
  onRun: () => void;
}

const VIEW_ITEMS: { view: SmartView; label: string; icon: typeof Inbox }[] = [
  { view: "inbox", label: "Go to Inbox", icon: Inbox },
  { view: "today", label: "Go to Today", icon: Calendar },
  { view: "upcoming", label: "Go to Upcoming", icon: CalendarClock },
  { view: "all", label: "Go to All Tasks", icon: Layers },
  { view: "completed", label: "Go to Completed", icon: CheckCircle2 },
];

export function CommandPalette({
  open,
  workspaceId,
  projects,
  displayMode,
  onClose,
  onSelectTask,
  onSelectNavigation,
  onQuickAdd,
  onToggleDisplayMode,
  onCycleTheme,
  onOpenTeamSettings,
  onOpenNotifications,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<TaskDto[]>([]);
  const [searching, setSearching] = useState(false);
  const [settledQuery, setSettledQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setResults([]);
      setSearching(false);
      setSettledQuery("");
      setActiveIndex(0);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setSearching(false);
      setSettledQuery("");
      return;
    }

    const controller = new AbortController();
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await api.tasks.list(
          workspaceId,
          { q: trimmed, includeCompleted: true },
          controller.signal,
        );
        if (!controller.signal.aborted) {
          setResults(res.items);
          setSettledQuery(trimmed);
        }
      } catch (err) {
        if (!isAbortError(err) && !controller.signal.aborted) {
          setResults([]);
          setSettledQuery(trimmed);
        }
      } finally {
        if (!controller.signal.aborted) {
          setSearching(false);
        }
      }
    }, 220);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, query, workspaceId]);

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();
    const list: PaletteItem[] = [];

    for (const task of results.slice(0, 8)) {
      list.push({
        id: `task-${task.id}`,
        section: "Tasks",
        title: task.title,
        subtitle: task.dueAt
          ? `Due ${formatDueDate(task.dueAt)}`
          : task.status === "done"
            ? "Completed"
            : task.status === "in_progress"
              ? "In Progress"
              : "Todo",
        completed: task.status === "done",
        icon: CheckCircle2,
        onRun: () => {
          onSelectTask(task);
          onClose();
        },
      });
    }

    for (const v of VIEW_ITEMS) {
      if (!q || v.label.toLowerCase().includes(q)) {
        list.push({
          id: `view-${v.view}`,
          section: "Navigate",
          title: v.label,
          icon: v.icon,
          onRun: () => {
            onSelectNavigation({ kind: "view", view: v.view });
            onClose();
          },
        });
      }
    }

    for (const project of projects.filter((p) => !p.isArchived)) {
      if (!q || project.name.toLowerCase().includes(q)) {
        list.push({
          id: `project-${project.id}`,
          section: "Navigate",
          title: `Project: ${project.name}`,
          dotColor: project.color,
          icon: Folder,
          onRun: () => {
            onSelectNavigation({ kind: "project", projectId: project.id });
            onClose();
          },
        });
      }
    }

    const actions: PaletteItem[] = [
      {
        id: "action-new-task",
        section: "Actions",
        title: "New Task",
        subtitle: "Shortcut: N",
        icon: Plus,
        onRun: () => {
          onClose();
          onQuickAdd();
        },
      },
      {
        id: "action-toggle-view",
        section: "Actions",
        title:
          displayMode === "list"
            ? "Switch to Board View"
            : "Switch to List View",
        subtitle: "Shortcut: V",
        icon: displayMode === "list" ? Kanban : List,
        onRun: () => {
          onToggleDisplayMode();
          onClose();
        },
      },
      {
        id: "action-theme",
        section: "Actions",
        title: "Switch Theme (Light / Dark / System)",
        icon: Moon,
        onRun: () => {
          onCycleTheme();
          onClose();
        },
      },
      {
        id: "action-notifications",
        section: "Actions",
        title: "Open Notifications",
        icon: Bell,
        onRun: () => {
          onClose();
          onOpenNotifications();
        },
      },
      {
        id: "action-team",
        section: "Actions",
        title: "Open Team & Workspace Settings",
        icon: Settings,
        onRun: () => {
          onClose();
          onOpenTeamSettings();
        },
      },
    ];

    for (const action of actions) {
      if (!q || action.title.toLowerCase().includes(q)) {
        list.push(action);
      }
    }

    return list;
  }, [
    query,
    results,
    projects,
    displayMode,
    onClose,
    onSelectTask,
    onSelectNavigation,
    onQuickAdd,
    onToggleDisplayMode,
    onCycleTheme,
    onOpenNotifications,
    onOpenTeamSettings,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [items.length, query]);

  if (!open) return null;

  const trimmedQuery = query.trim();
  const isSearchPending =
    Boolean(trimmedQuery) && (searching || settledQuery !== trimmedQuery);

  const sections: ("Tasks" | "Navigate" | "Actions")[] = [
    "Tasks",
    "Navigate",
    "Actions",
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 px-4 pt-[12vh] backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="animate-scale-in w-full max-w-lg overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-lg)]">
        <div className="flex items-center gap-2.5 border-b border-[var(--border-subtle)] px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActiveIndex((prev) =>
                  items.length === 0 ? 0 : (prev + 1) % items.length,
                );
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActiveIndex((prev) =>
                  items.length === 0
                    ? 0
                    : (prev - 1 + items.length) % items.length,
                );
              } else if (e.key === "Enter" && items[activeIndex]) {
                e.preventDefault();
                items[activeIndex].onRun();
              } else if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                onClose();
              }
            }}
            placeholder="Search tasks, jump to projects, or run an action..."
            className="min-w-0 flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          {isSearchPending && (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--text-muted)]" />
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[55vh] overflow-y-auto p-2">
          {items.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-[var(--text-muted)]">
              {isSearchPending ? (
                "Searching..."
              ) : (
                <>No matching tasks or commands for &ldquo;{query}&rdquo;.</>
              )}
            </div>
          ) : (
            sections.map((section) => {
              const sectionItems = items.filter((i) => i.section === section);
              if (sectionItems.length === 0) return null;

              return (
                <div key={section} className="mb-2 last:mb-0">
                  <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    {section}
                  </div>
                  {sectionItems.map((item) => {
                    const globalIdx = items.indexOf(item);
                    const isActive = globalIdx === activeIndex;
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onMouseEnter={() => setActiveIndex(globalIdx)}
                        onClick={item.onRun}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                          isActive
                            ? "bg-[var(--bg-active)] text-[var(--text-primary)]"
                            : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          {item.dotColor ? (
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{ backgroundColor: item.dotColor }}
                            />
                          ) : (
                            <Icon
                              className={`h-3.5 w-3.5 shrink-0 ${
                                isActive
                                  ? "text-[var(--accent)]"
                                  : "text-[var(--text-muted)]"
                              }`}
                            />
                          )}
                          <span
                            className={`truncate font-medium ${
                              item.completed
                                ? "text-[var(--text-muted)] line-through"
                                : ""
                            }`}
                          >
                            {item.title}
                          </span>
                        </span>
                        {item.subtitle && (
                          <span className="shrink-0 text-[11px] text-[var(--text-muted)]">
                            {item.subtitle}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-4 py-2 text-[10px] text-[var(--text-muted)]">
          <span>↑↓ to navigate · Enter to select</span>
          <span>Esc to close</span>
        </div>
      </div>
    </div>
  );
}
