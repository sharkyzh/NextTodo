import { useRef, type Ref } from "react";
import { useIsDesktop } from "@/lib/useMediaQuery";
import { filterChipClass, FilterToolbar, MobileFilters } from "@/components/FilterToolbar";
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
  Plus,
  RotateCcw,
  X,
} from "lucide-react";
import { AppHeader } from "@/components/AppShell";
import { Avatar } from "@/components/ui/Avatar";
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
  advanced?: import("@/lib/taskRules").TaskRules;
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
  dashboardRefreshRef?: Ref<HTMLDivElement>;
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
  dashboardRefreshRef,
}: WorkspaceHeaderProps) {
  const { locale, t } = useI18n();
  const desktop = useIsDesktop();
  const filterTrigger = useRef<HTMLButtonElement>(null);
  const priorityOptions = getPriorityOptions(locale);
  const isDashboard = !personalView && navigation.kind === "dashboard";
  const isCalendar = navigation.kind === "calendar" || personalView?.presentation === "calendar";
  const isBoard = !isCalendar && !isDashboard && displayMode === "board";
  const isMine = personalView?.mine ?? false;
  const includeCompleted = personalView?.includeCompleted ?? isCalendar;
  const saveViewLabel = t(editingSavedView ? "savedViews.edit" : "savedViews.save");

  const smartViewMeta =
    navigation.kind === "view"
      ? getSmartViewMeta(navigation.view, locale)
      : null;

  const scopeTitle =
    navigation.kind === "dashboard"
      ? t("dashboard.title")
      : navigation.kind === "project"
        ? (activeProject?.name ?? t("header.projectFallback"))
        : isCalendar ? t("calendar.title") : (smartViewMeta?.label ?? "");

  const scopeDescription =
    navigation.kind === "dashboard"
      ? t("dashboard.description")
      : navigation.kind === "project"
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

  const emptyFilters: TaskFilters = {
    ...EMPTY_TASK_FILTERS,
    assigneeId: isMine ? "me" : "",
    status: isBoard ? filters.status : "",
  };
  const renderFilters = (valueSet: TaskFilters, update: (next: TaskFilters) => void, mobile = false) => (
    <>
      {mobile && <span>{t("inspector.assignee")}</span>}
      <Select
        value={valueSet.assigneeId || ALL_SENTINEL}
        disabled={isMine}
        onValueChange={(next) =>
          update({
            ...valueSet,
            assigneeId: next === ALL_SENTINEL ? "" : next,
          })
        }
      >
        <SelectTrigger
          size="default"
          aria-label={t("header.filterAssigneeAria")}
          data-filter-active={(!isMine && valueSet.assigneeId) || undefined}
          className="h-9 max-w-[180px] text-text-secondary shadow-none"
        >
          <SelectValue>{valueSet.assigneeId ? undefined : t(mobile ? "header.anyFilter" : "inspector.assignee")}</SelectValue>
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

      {mobile && <span>{t("inspector.priority")}</span>}
      <Select
        value={valueSet.priority || ALL_SENTINEL}
        onValueChange={(next) =>
          update({
            ...valueSet,
            priority: priorityOptions.find((p) => p.value === next)?.value ?? "",
          })
        }
      >
        <SelectTrigger
          size="default"
          aria-label={t("header.filterPriorityAria")}
          data-filter-active={valueSet.priority || undefined}
          className="h-9 text-text-secondary shadow-none"
        >
          <SelectValue>{valueSet.priority ? undefined : t(mobile ? "header.anyFilter" : "inspector.priority")}</SelectValue>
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

      {mobile && showStatusFilter && <span>{t("inspector.status")}</span>}
      {showStatusFilter && (
        <Select
          value={valueSet.status || ALL_SENTINEL}
          onValueChange={(next) =>
            update({
              ...valueSet,
              status: next === "todo" || next === "in_progress" || next === "done" ? next : "",
            })
          }
        >
          <SelectTrigger
            size="default"
            aria-label={t("header.filterStatusAria")}
            data-filter-active={valueSet.status || undefined}
            className="h-9 text-text-secondary shadow-none"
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

      {mobile && <span>{t("inspector.tags")}</span>}
      <Select
        value={valueSet.tagId || ALL_SENTINEL}
        onValueChange={(next) =>
          update({
            ...valueSet,
            tagId: next === ALL_SENTINEL ? "" : next,
          })
        }
      >
        <SelectTrigger
          size="default"
          aria-label={t("header.filterTagAria")}
          data-filter-active={valueSet.tagId || undefined}
          className="h-9 max-w-[170px] text-text-secondary shadow-none"
        >
          <SelectValue>{valueSet.tagId ? undefined : t(mobile ? "header.anyFilter" : "inspector.tags")}</SelectValue>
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
    </>
  );

  return (
    <AppHeader
      title={title}
      description={description}
      count={isDashboard ? null : countLabel}
      projectColor={navigation.kind === "project" ? activeProject?.color : undefined}
      showMobileDescription={navigation.kind === "project"}
      withFilters={!isDashboard}
      isCalendar={isCalendar}
      sidebarCollapsedDesktop={sidebarCollapsedDesktop}
      onExpandDesktopSidebar={onExpandDesktopSidebar}
      onOpenMobileSidebar={onOpenMobileSidebar}
      mobileMenuTriggerRef={mobileMenuTriggerRef}
      expandSidebarTriggerRef={expandSidebarTriggerRef}
      actions={
        <>
          {!isDashboard && (
          <div className="flex flex-wrap items-center gap-2 max-md:col-span-2 max-md:row-start-2">
            {personalView && (
              <div role="group" aria-label={t("header.viewModeAria")} data-glass-surface="segmented" className="inline-grid grid-cols-2">
                <Button type="button" size="sm" variant="ghost" aria-label={t("header.list")} aria-pressed={!isCalendar} onClick={() => personalView.onChangePresentation("list")} className="rounded-md max-md:size-11 max-md:p-0">
                  <List className="size-3.5" aria-hidden="true" />
                  <span className="hidden md:inline">{t("header.list")}</span>
                </Button>
                <Button type="button" size="sm" variant="ghost" aria-label={t("calendar.title")} aria-pressed={isCalendar} onClick={() => personalView.onChangePresentation("calendar")} className="rounded-md max-md:size-11 max-md:p-0">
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
                className="inline-grid grid-cols-2"
              >
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => onChangeDisplayMode("list")}
                      aria-label={t("header.list")}
                      aria-pressed={displayMode === "list"}
                      className="inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 text-xs max-md:size-11"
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
                      className="inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 text-xs max-md:size-11"
                    >
                      <Kanban className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className="hidden md:inline">{t("header.board")}</span>
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>{t("header.boardViewTitle")}</TooltipContent>
                </Tooltip>
              </div>
            )}

            {!desktop && (
              <div className="ml-auto">
                <MobileFilters
                  key={JSON.stringify([navigation, displayMode, personalView?.presentation])}
                  filters={filters}
                  empty={emptyFilters}
                  count={activeFilterCount}
                  onApply={onChangeFilters}
                  triggerRef={filterTrigger}
                >
                  {(draft, update) => (
                    <div className="grid grid-cols-[minmax(0,1fr)_9rem] items-center gap-3 text-xs text-text-secondary [&_[data-slot=select-trigger]]:h-11 [&_[data-slot=select-trigger]]:w-full">
                      {renderFilters(draft, update, true)}
                    </div>
                  )}
                </MobileFilters>
              </div>
            )}

            {onSaveView && (
              <Button type="button" variant="ghost" aria-label={saveViewLabel} title={saveViewLabel} onClick={onSaveView} className="h-9 text-text-secondary max-md:size-11 max-md:p-0">
                <Bookmark className="size-3.5" aria-hidden="true" />
                <span className="hidden md:inline">{saveViewLabel}</span>
              </Button>
            )}
          </div>
          )}

          {isDashboard && <div ref={dashboardRefreshRef} className="col-start-2 row-start-1 flex" />}
          {!isArchivedView && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  onClick={onNewTaskClick}
                  aria-label={t("header.newTask")}
                  className={cn(
                    "col-start-2 row-start-1 h-9 text-[13px] font-semibold",
                    isDashboard ? "col-start-3 px-4 max-md:h-11 max-md:px-3 max-[420px]:size-11 max-[420px]:p-0" : "max-md:size-11 max-md:p-0 md:col-start-3",
                  )}
                >
                  <Plus className="size-4 stroke-[2.5]" aria-hidden="true" />
                  <span className={isDashboard ? "max-[420px]:hidden" : "hidden md:inline"}>{t("header.newTask")}</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("header.newTaskTitle")}</TooltipContent>
            </Tooltip>
          )}
        </>
      }
    >

      {!isDashboard && (
        <FilterToolbar className="mx-auto mt-5 hidden w-[calc(100%-3rem)] max-w-6xl flex-wrap items-center gap-2 space-y-0 lg:flex">
          {renderFilters(filters, onChangeFilters)}
          {hasActiveFilters && (
            <Button
              variant="ghost"
              onClick={() => onChangeFilters(emptyFilters)}
              className="h-9 text-primary hover:bg-brand-badge-bg hover:text-primary"
            >
              <RotateCcw className="size-3.5" />
              <span>{t("header.clearFilters", { count: activeFilterCount })}</span>
            </Button>
          )}
        </FilterToolbar>
      )}
      {!isDashboard && hasActiveFilters && (
        <div className="mt-2 flex flex-wrap gap-1.5 px-4 sm:px-6 lg:hidden">
          {activeFilters.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              aria-label={t("header.removeFilter", { label })}
              className={filterChipClass}
              onClick={() => {
                filterTrigger.current?.focus();
                onChangeFilters({ ...filters, [key]: "" });
              }}
            >
              <span className="truncate">{label}</span>
              <X className="size-3.5 shrink-0" aria-hidden="true" />
            </button>
          ))}
        </div>
      )}
    </AppHeader>
  );
}
