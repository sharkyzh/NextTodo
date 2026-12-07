import type {
  ProjectDto,
  TagDto,
  TaskPriority,
  TaskStatus,
  WorkspaceMemberDto,
} from "@contracts/api";
import {
  Kanban,
  List,
  Menu,
  PanelLeftOpen,
  Plus,
  RotateCcw,
} from "lucide-react";
import { useI18n } from "@/lib/i18n";
import {
  getPriorityOptions,
  getSmartViewMeta,
  getStatusMeta,
} from "@/lib/taskMeta";
import type { NavigationSelection } from "@/components/sidebar/Sidebar";

export type DisplayMode = "list" | "board";

export interface TaskFilters {
  assigneeId: string; // "" | "me" | "unassigned" | userId
  priority: TaskPriority | "";
  status: TaskStatus | "";
  tagId: string;
}

export const EMPTY_TASK_FILTERS: TaskFilters = {
  assigneeId: "",
  priority: "",
  status: "",
  tagId: "",
};

interface WorkspaceHeaderProps {
  navigation: NavigationSelection;
  activeProject: ProjectDto | null;
  displayMode: DisplayMode;
  filters: TaskFilters;
  members: WorkspaceMemberDto[];
  tags: TagDto[];
  taskCount: number;
  sidebarCollapsedDesktop: boolean;
  onExpandDesktopSidebar: () => void;
  onChangeDisplayMode: (mode: DisplayMode) => void;
  onChangeFilters: (next: TaskFilters) => void;
  onNewTaskClick: () => void;
  onOpenMobileSidebar: () => void;
}

export function WorkspaceHeader({
  navigation,
  activeProject,
  displayMode,
  filters,
  members,
  tags,
  taskCount,
  sidebarCollapsedDesktop,
  onExpandDesktopSidebar,
  onChangeDisplayMode,
  onChangeFilters,
  onNewTaskClick,
  onOpenMobileSidebar,
}: WorkspaceHeaderProps) {
  const { locale, t } = useI18n();
  const priorityOptions = getPriorityOptions(locale);

  const smartViewMeta =
    navigation.kind === "view"
      ? getSmartViewMeta(navigation.view, locale)
      : null;

  const title =
    navigation.kind === "project"
      ? (activeProject?.name ?? t("header.projectFallback"))
      : (smartViewMeta?.label ?? "");

  const description =
    navigation.kind === "project"
      ? (activeProject?.description ?? t("header.projectDefaultDesc"))
      : (smartViewMeta?.description ?? "");

  const isCompletedView =
    navigation.kind === "view" && navigation.view === "completed";

  const activeFilterCount = [
    filters.assigneeId,
    filters.priority,
    isCompletedView ? "" : filters.status,
    filters.tagId,
  ].filter(Boolean).length;
  const hasActiveFilters = activeFilterCount > 0;

  return (
    <header className="shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/95 px-4 pt-3.5 pb-3 backdrop-blur-sm sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <button
            type="button"
            onClick={onOpenMobileSidebar}
            aria-label={t("header.openNavAria")}
            className="mt-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] lg:hidden"
          >
            <Menu className="h-4 w-4" />
          </button>

          {sidebarCollapsedDesktop && (
            <button
              type="button"
              onClick={onExpandDesktopSidebar}
              title={t("header.expandSidebar")}
              aria-label={t("header.expandSidebar")}
              className="mt-0.5 hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] lg:inline-flex"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          )}

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {navigation.kind === "project" && activeProject && (
                <span
                  className="h-3 w-3 shrink-0 rounded-full"
                  style={{ backgroundColor: activeProject.color }}
                />
              )}
              <h1 className="truncate text-lg font-semibold tracking-tight text-[var(--text-primary)]">
                {title}
              </h1>
              <span className="tabular-nums rounded-full bg-[var(--bg-hover)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                {taskCount}
              </span>
            </div>
            <p className="mt-0.5 truncate text-xs text-[var(--text-muted)]">
              {description}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* List / Board segmented switcher */}
          <div
            role="group"
            aria-label={t("header.viewModeAria")}
            className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-0.5"
          >
            <button
              type="button"
              onClick={() => onChangeDisplayMode("list")}
              title={t("header.listViewTitle")}
              aria-pressed={displayMode === "list"}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-all ${
                displayMode === "list"
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-sm)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <List className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t("header.list")}</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeDisplayMode("board")}
              title={t("header.boardViewTitle")}
              aria-pressed={displayMode === "board"}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-all ${
                displayMode === "board"
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-sm)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Kanban className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t("header.board")}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onNewTaskClick}
            title={t("header.newTaskTitle")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-[var(--on-accent)] shadow-[var(--shadow-sm)] transition-colors hover:bg-[var(--accent-hover)]"
          >
            <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
            <span>{t("header.newTask")}</span>
          </button>
        </div>
      </div>

      {/* Facet filters bar */}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <select
          aria-label={t("header.filterAssigneeAria")}
          value={filters.assigneeId}
          onChange={(e) =>
            onChangeFilters({ ...filters, assigneeId: e.target.value })
          }
          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] focus:border-[var(--accent)] focus:outline-none"
        >
          <option value="">{t("header.assigneeAll")}</option>
          <option value="me">{t("header.assignedToMe")}</option>
          <option value="unassigned">{t("header.unassigned")}</option>
          {members.map((m) => (
            <option key={m.userId} value={m.userId}>
              {m.displayName}
            </option>
          ))}
        </select>

        <select
          aria-label={t("header.filterPriorityAria")}
          value={filters.priority}
          onChange={(e) =>
            onChangeFilters({
              ...filters,
              priority: e.target.value as TaskPriority | "",
            })
          }
          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] focus:border-[var(--accent)] focus:outline-none"
        >
          <option value="">{t("header.priorityAll")}</option>
          {priorityOptions.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>

        {!isCompletedView && (
          <select
            aria-label={t("header.filterStatusAria")}
            value={filters.status}
            onChange={(e) =>
              onChangeFilters({
                ...filters,
                status: e.target.value as TaskStatus | "",
              })
            }
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] focus:border-[var(--accent)] focus:outline-none"
          >
            <option value="">{t("header.statusAll")}</option>
            <option value="todo">{getStatusMeta("todo", locale).label}</option>
            <option value="in_progress">
              {getStatusMeta("in_progress", locale).label}
            </option>
            {displayMode === "board" && (
              <option value="done">{getStatusMeta("done", locale).label}</option>
            )}
          </select>
        )}

        <select
          aria-label={t("header.filterTagAria")}
          value={filters.tagId}
          onChange={(e) =>
            onChangeFilters({ ...filters, tagId: e.target.value })
          }
          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] focus:border-[var(--accent)] focus:outline-none"
        >
          <option value="">{t("header.tagAll")}</option>
          {tags.map((t) => (
            <option key={t.id} value={t.id}>
              #{t.name}
            </option>
          ))}
        </select>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={() => onChangeFilters({ ...EMPTY_TASK_FILTERS })}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[var(--accent)] transition-colors hover:bg-[var(--accent-soft)]"
          >
            <RotateCcw className="h-3 w-3" />
            <span>{t("header.clearFilters", { count: activeFilterCount })}</span>
          </button>
        )}
      </div>
    </header>
  );
}
