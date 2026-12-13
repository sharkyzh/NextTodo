import { useId, useState, type Ref } from "react";
import type {
  ProjectDto,
  TagDto,
  TaskPriority,
  TaskStatus,
  WorkspaceMemberDto,
} from "@contracts/api";
import {
  Bookmark,
  CalendarDays,
  Kanban,
  List,
  Menu,
  PanelLeftOpen,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useI18n } from "@/lib/i18n";
import type { SavedTaskViewPresentation } from "@/lib/savedTaskViews";
import {
  getPriorityMeta,
  getPriorityOptions,
  getSmartViewMeta,
  getStatusMeta,
} from "@/lib/taskMeta";
import { cn } from "@/lib/utils";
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

const ALL_SENTINEL = "__all__";

interface WorkspaceHeaderProps {
  navigation: NavigationSelection;
  activeProject: ProjectDto | null;
  displayMode: DisplayMode;
  personalView?: {
    title: string;
    mine: boolean;
    presentation: SavedTaskViewPresentation;
    includeCompleted: boolean;
    onChangePresentation: (presentation: SavedTaskViewPresentation) => void;
  };
  onSaveView?: () => void;
  editingSavedView?: boolean;
  filters: TaskFilters;
  members: WorkspaceMemberDto[];
  tags: TagDto[];
  taskCount: number | null;
  completedTaskCount?: number;
  sidebarCollapsedDesktop: boolean;
  onExpandDesktopSidebar: () => void;
  onChangeDisplayMode: (mode: DisplayMode) => void;
  onChangeFilters: (next: TaskFilters) => void;
  onNewTaskClick: () => void;
  onOpenMobileSidebar: () => void;
  mobileMenuTriggerRef?: Ref<HTMLButtonElement>;
  expandSidebarTriggerRef?: Ref<HTMLButtonElement>;
}

export function WorkspaceHeader({
  navigation,
  activeProject,
  displayMode,
  personalView,
  onSaveView,
  editingSavedView = false,
  filters,
  members,
  tags,
  taskCount,
  completedTaskCount = 0,
  sidebarCollapsedDesktop,
  onExpandDesktopSidebar,
  onChangeDisplayMode,
  onChangeFilters,
  onNewTaskClick,
  onOpenMobileSidebar,
  mobileMenuTriggerRef,
  expandSidebarTriggerRef,
}: WorkspaceHeaderProps) {
  const { locale, t } = useI18n();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtersId = useId();
  const priorityOptions = getPriorityOptions(locale);
  const isCalendar = navigation.kind === "calendar" || personalView?.presentation === "calendar";
  const isBoard = !isCalendar && displayMode === "board";
  const isMine = personalView?.mine ?? false;
  const includeCompleted = personalView?.includeCompleted ?? isCalendar;
  const saveViewLabel = t(editingSavedView ? "savedViews.edit" : "savedViews.save");

  const smartViewMeta =
    navigation.kind === "view"
      ? getSmartViewMeta(navigation.view, locale)
      : null;

  const scopeTitle =
    navigation.kind === "project"
      ? (activeProject?.name ?? t("header.projectFallback"))
      : isCalendar ? t("calendar.title") : (smartViewMeta?.label ?? "");

  const scopeDescription =
    navigation.kind === "project"
      ? (activeProject?.description ?? t("header.projectDefaultDesc"))
      : isCalendar ? t("calendar.description") : (smartViewMeta?.description ?? "");

  const title = personalView?.title ?? scopeTitle;
  const description = personalView
    ? isMine ? t("savedViews.mineDescription") : scopeTitle
    : scopeDescription;

  const isArchivedView =
    navigation.kind === "view" && navigation.view === "archived";
  const isCompletedView =
    navigation.kind === "view" && navigation.view === "completed";
  const showStatusFilter =
    (isCalendar || displayMode === "list") && !isArchivedView && !isCompletedView;

  const activeFilters: { key: keyof TaskFilters; label: string }[] = [];
  if (!isMine && filters.assigneeId) {
    const label = filters.assigneeId === "me" ? t("header.assignedToMe")
      : filters.assigneeId === "unassigned" ? t("header.unassigned")
        : members.find((member) => member.userId === filters.assigneeId)?.displayName ?? t("inspector.assignee");
    activeFilters.push({ key: "assigneeId", label });
  }
  if (filters.priority) {
    const priority = getPriorityMeta(filters.priority, locale);
    activeFilters.push({
      key: "priority",
      label: filters.priority === "none" ? priority.label : t("header.priorityChip", { priority: priority.label }),
    });
  }
  if (showStatusFilter && filters.status) {
    activeFilters.push({ key: "status", label: getStatusMeta(filters.status, locale).label });
  }
  if (filters.tagId) {
    const tag = tags.find((item) => item.id === filters.tagId);
    activeFilters.push({ key: "tagId", label: tag ? `#${tag.name}` : t("inspector.tags") });
  }
  const activeFilterCount = activeFilters.length;
  const hasActiveFilters = activeFilterCount > 0;
  const count = taskCount === null
    ? "—"
    : isBoard && !isCompletedView
      ? t("header.boardCount", { open: taskCount - completedTaskCount, done: completedTaskCount })
      : String(taskCount);
  const countLabel = hasActiveFilters ? t("header.filteredCount", { count }) : count;

  const todoMeta = getStatusMeta("todo", locale);
  const inProgressMeta = getStatusMeta("in_progress", locale);
  const doneMeta = getStatusMeta("done", locale);

  return (
    <header
      data-glass-surface="header"
      data-calendar-header={isCalendar || undefined}
      className="max-h-[60dvh] shrink-0 overflow-y-auto border-b border-border bg-background/95 px-4 py-1.5 backdrop-blur-sm [scrollbar-gutter:stable] sm:px-6 md:py-3"
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 md:grid-cols-[minmax(0,1fr)_auto_auto] md:items-start">
        <div className="flex min-w-0 items-center gap-2.5 md:items-start">
          <Button
            ref={mobileMenuTriggerRef}
            variant="outline"
            size="icon-sm"
            data-viewport-only="mobile"
            onClick={onOpenMobileSidebar}
            aria-label={t("header.openNavAria")}
            className="size-11 lg:hidden"
          >
            <Menu className="h-4 w-4" />
          </Button>

          {sidebarCollapsedDesktop && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  ref={expandSidebarTriggerRef}
                  variant="outline"
                  size="icon-sm"
                  data-viewport-only="desktop"
                  onClick={onExpandDesktopSidebar}
                  aria-label={t("header.expandSidebar")}
                  className="mt-0.5 hidden lg:inline-flex"
                >
                  <PanelLeftOpen className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("header.expandSidebar")}</TooltipContent>
            </Tooltip>
          )}

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <h1 title={title} className="truncate text-xl font-semibold tracking-tight text-foreground md:text-[22px]">
                {navigation.kind === "project" && activeProject && (
                  <span className="mr-2 inline-block size-3 rounded-full align-middle" style={{ backgroundColor: activeProject.color }} />
                )}
                {title}
              </h1>
              <Badge variant="muted" className="min-w-6 max-w-full justify-center bg-brand-soft text-xs whitespace-normal text-primary tabular-nums">
                {countLabel}
              </Badge>
            </div>
            <p
              className={cn(
                "mt-0.5 truncate text-xs text-muted-foreground",
                navigation.kind !== "project" && "max-md:sr-only",
              )}
            >
              {description}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 max-md:col-span-2 max-md:row-start-2">
          {personalView && (
            <div role="group" aria-label={t("header.viewModeAria")} data-glass-surface="segmented" className="inline-flex rounded-lg border border-border bg-sidebar p-0.5">
              <Button type="button" size="sm" variant={isCalendar ? "ghost" : "secondary"} aria-label={t("header.list")} aria-pressed={!isCalendar} onClick={() => personalView.onChangePresentation("list")} className="max-md:size-9 max-md:p-0">
                <List className="size-3.5" aria-hidden="true" />
                <span className="hidden md:inline">{t("header.list")}</span>
              </Button>
              <Button type="button" size="sm" variant={isCalendar ? "secondary" : "ghost"} aria-label={t("calendar.title")} aria-pressed={isCalendar} onClick={() => personalView.onChangePresentation("calendar")} className="max-md:size-9 max-md:p-0">
                <CalendarDays className="size-3.5" aria-hidden="true" />
                <span className="hidden md:inline">{t("calendar.title")}</span>
              </Button>
            </div>
          )}
          {!isArchivedView && !isCalendar && !personalView && (
            <div
              role="group"
              data-glass-surface="segmented"
              aria-label={t("header.viewModeAria")}
              className="inline-flex rounded-lg border border-border bg-sidebar p-0.5"
            >
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => onChangeDisplayMode("list")}
                    aria-label={t("header.list")}
                    aria-pressed={displayMode === "list"}
                    className={cn(
                      "inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring/50 max-md:size-10",
                      displayMode === "list"
                        ? "bg-card text-foreground shadow-[var(--shadow-sm)]"
                        : "text-text-secondary hover:text-foreground",
                    )}
                  >
                    <List className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden md:inline">{t("header.list")}</span>
                  </button>
                </TooltipTrigger>
                <TooltipContent>{t("header.listViewTitle")}</TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => onChangeDisplayMode("board")}
                    aria-label={t("header.board")}
                    aria-pressed={displayMode === "board"}
                    className={cn(
                      "inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring/50 max-md:size-10",
                      displayMode === "board"
                        ? "bg-card text-foreground shadow-[var(--shadow-sm)]"
                        : "text-text-secondary hover:text-foreground",
                    )}
                  >
                    <Kanban className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden md:inline">{t("header.board")}</span>
                  </button>
                </TooltipTrigger>
                <TooltipContent>{t("header.boardViewTitle")}</TooltipContent>
              </Tooltip>
            </div>
          )}

          <Button
            type="button"
            variant={hasActiveFilters ? "secondary" : "outline"}
            data-filter-active={hasActiveFilters || undefined}
            aria-expanded={filtersOpen}
            aria-controls={filtersId}
            onClick={() => setFiltersOpen(!filtersOpen)}
            className="ml-auto h-11 gap-1.5 px-2.5 shadow-none md:hidden"
          >
            <SlidersHorizontal className="size-3.5" aria-hidden="true" />
            {t("header.filters")}
            {hasActiveFilters && (
              <Badge variant="muted" className="px-1.5 tabular-nums">
                {activeFilterCount}
              </Badge>
            )}
          </Button>

          {onSaveView && (
            <Button type="button" variant="ghost" aria-label={saveViewLabel} title={saveViewLabel} onClick={onSaveView} className="text-text-secondary max-md:size-11 max-md:p-0">
              <Bookmark className="size-3.5" aria-hidden="true" />
              <span className="hidden md:inline">{saveViewLabel}</span>
            </Button>
          )}
        </div>

        {!isArchivedView && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                onClick={onNewTaskClick}
                aria-label={t("header.newTask")}
                className="col-start-2 row-start-1 text-[13px] max-md:size-11 max-md:p-0 md:col-start-3"
              >
                <Plus className="size-4 stroke-[2.5]" aria-hidden="true" />
                <span className="hidden md:inline">{t("header.newTask")}</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("header.newTaskTitle")}</TooltipContent>
          </Tooltip>
        )}
      </div>

      {/* Facet filters bar */}
      <div
        id={filtersId}
        className={cn(
          "mt-3 grid-cols-2 flex-wrap items-center gap-2 max-md:[&_[data-slot=select-trigger]]:h-11 max-md:[&_[data-slot=select-trigger]]:w-full max-md:[&_[data-slot=select-trigger]]:min-w-0 max-md:[&_[data-slot=select-trigger]]:max-w-none md:flex",
          filtersOpen ? "grid" : "hidden",
        )}
      >
        <Select
          value={filters.assigneeId || ALL_SENTINEL}
          disabled={isMine}
          onValueChange={(next) =>
            onChangeFilters({
              ...filters,
              assigneeId: next === ALL_SENTINEL ? "" : next,
            })
          }
        >
          <SelectTrigger
            size="sm"
            aria-label={t("header.filterAssigneeAria")}
            data-filter-active={(!isMine && filters.assigneeId) || undefined}
            className="max-w-[180px] text-text-secondary"
          >
            <SelectValue>{filters.assigneeId ? undefined : t("inspector.assignee")}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_SENTINEL}>
              {t("header.assigneeAll")}
            </SelectItem>
            <SelectItem value="me">{t("header.assignedToMe")}</SelectItem>
            <SelectItem value="unassigned">{t("header.unassigned")}</SelectItem>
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
          value={filters.priority || ALL_SENTINEL}
          onValueChange={(next) =>
            onChangeFilters({
              ...filters,
              priority: (next === ALL_SENTINEL ? "" : next) as
                | TaskPriority
                | "",
            })
          }
        >
          <SelectTrigger
            size="sm"
            aria-label={t("header.filterPriorityAria")}
            data-filter-active={filters.priority || undefined}
            className="text-text-secondary"
          >
            <SelectValue>{filters.priority ? undefined : t("inspector.priority")}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_SENTINEL}>
              {t("header.priorityAll")}
            </SelectItem>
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

        {showStatusFilter && (
          <Select
            value={filters.status || ALL_SENTINEL}
            onValueChange={(next) =>
              onChangeFilters({
                ...filters,
                status: (next === ALL_SENTINEL ? "" : next) as TaskStatus | "",
              })
            }
          >
            <SelectTrigger
              size="sm"
              aria-label={t("header.filterStatusAria")}
              data-filter-active={filters.status || undefined}
              className="text-text-secondary"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_SENTINEL}>
                {t(includeCompleted ? "calendar.statusAll" : "header.statusOpen")}
              </SelectItem>
              <SelectItem value="todo">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: todoMeta.dotColor }}
                  />
                  <span>{todoMeta.label}</span>
                </span>
              </SelectItem>
              <SelectItem value="in_progress">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: inProgressMeta.dotColor }}
                  />
                  <span>{inProgressMeta.label}</span>
                </span>
              </SelectItem>
              {!isMine && <SelectItem value="done">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: doneMeta.dotColor }}
                  />
                  <span>{doneMeta.label}</span>
                </span>
              </SelectItem>}
            </SelectContent>
          </Select>
        )}

        <Select
          value={filters.tagId || ALL_SENTINEL}
          onValueChange={(next) =>
            onChangeFilters({
              ...filters,
              tagId: next === ALL_SENTINEL ? "" : next,
            })
          }
        >
          <SelectTrigger
            size="sm"
            aria-label={t("header.filterTagAria")}
            data-filter-active={filters.tagId || undefined}
            className="max-w-[170px] text-text-secondary"
          >
            <SelectValue>{filters.tagId ? undefined : t("inspector.tags")}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_SENTINEL}>{t("header.tagAll")}</SelectItem>
            {tags.map((tag) => (
              <SelectItem key={tag.id} value={tag.id}>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: tag.color }}
                  />
                  <span className="truncate">#{tag.name}</span>
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {hasActiveFilters && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              onChangeFilters({
                ...EMPTY_TASK_FILTERS,
                assigneeId: isMine ? "me" : "",
                status: isBoard ? filters.status : "",
              })
            }
            className="text-primary hover:bg-brand-soft hover:text-primary max-md:col-span-2 max-md:h-11"
          >
            <RotateCcw className="h-3 w-3" />
            <span>{t("header.clearFilters", { count: activeFilterCount })}</span>
          </Button>
        )}
      </div>
      {!filtersOpen && hasActiveFilters && (
        <div className="mt-1 flex flex-wrap gap-1.5 md:hidden">
          {activeFilters.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              aria-label={t("header.removeFilter", { label })}
              className="inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-full bg-active-surface px-3 text-xs text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => onChangeFilters({ ...filters, [key]: "" })}
            >
              <span className="truncate">{label}</span>
              <X className="size-3.5 shrink-0" aria-hidden="true" />
            </button>
          ))}
        </div>
      )}
    </header>
  );
}
