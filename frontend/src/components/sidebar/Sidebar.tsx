import { arrayMove } from "@dnd-kit/sortable";
import { ProjectOrder, ProjectRow } from "./ProjectOrder";
import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { AppSidebar, SidebarIcon, SidebarRail, SidebarToggle, sidebarItemClass as PINNED_VIEW_CLASS, sidebarStyles } from "@/components/AppShell";
import type { CollapseMode } from "@/lib/useDesktopSidebar";
import type {
  ProjectDto,
  SmartView,
  TagDto,
  UserDto,
  WorkspaceSummaryCountsDto,
  WorkspaceSummaryDto,
} from "@contracts/api";
import { useSiteAccess } from "@/components/admin/SiteAccess";
import { isUnmodifiedPrimaryClick } from "@/components/admin/adminRoutes";
import {
  Archive,
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  Bell,
  Bookmark,
  Calendar,
  CalendarClock,
  CalendarDays,
  ChartNoAxesColumn,
  Check,
  CheckCircle2,
  ChevronDown,
  Folder,
  Hash,
  Inbox,
  Kanban,
  Layers,
  BookOpen,
  LogOut,
  Monitor,
  Moon,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Trash2,
  UserPlus,
  UserRoundCheck,
  Users,
  X,
} from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useI18n } from "@/lib/i18n";
import type { FocusTargetResolver } from "@/lib/focusRestore";
import { getSmartViewMeta, getWorkspaceRoleLabel } from "@/lib/taskMeta";
import { MY_TASKS_VIEW_ID, type SavedTaskView } from "@/lib/savedTaskViews";
import { useOptionalTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import type { TeamDestination } from "@/components/settings/settingsNav";

export type NavigationSelection =
  | { kind: "dashboard" }
  | { kind: "trash" }
  | { kind: "view"; view: SmartView }
  | { kind: "calendar" }
  | { kind: "project"; projectId: string };

interface SidebarProps {
  user: UserDto;
  workspaces: WorkspaceSummaryDto[];
  activeWorkspace: WorkspaceSummaryDto;
  summary: WorkspaceSummaryCountsDto | null;
  projects: ProjectDto[];
  tags: TagDto[];
  navigation: NavigationSelection;
  savedViews?: Pick<SavedTaskView, "id" | "name" | "shared" | "presentation">[];
  onCreateBoard?: () => void;
  activePersonalViewId?: string | null;
  onSelectPersonalView?: (id: string) => void;
  selectedTagFilterId: string | null;
  unreadNotifications: number;
  isCollapsedDesktop: boolean;
  collapseMode?: CollapseMode;
  expandRef?: Ref<HTMLButtonElement>;
  isOpenMobile: boolean;
  settingsPageOpen?: boolean;
  teamPageOpen?: boolean;
  notificationTriggerRef?: Ref<HTMLButtonElement>;
  mobileReturnFocusTo?: FocusTargetResolver;
  onToggleCollapseDesktop: () => void;
  onCloseMobile: () => void;
  onSelectWorkspace: (workspaceId: string) => void;
  onSelectNavigation: (nav: NavigationSelection) => void;
  onToggleTagFilter: (tagId: string) => void;
  onOpenCommandPalette: () => void;
  onOpenNotifications: () => void;
  onOpenSettings: (returnFocusTo: HTMLElement | null) => void;
  onOpenTeam: (destination: TeamDestination) => void;
  onCreateProject: () => void;
  onEditProject: (project: ProjectDto) => void;
  onReorderProjects?: (ids: string[]) => void;
  reorderingProjects?: boolean;
  onToggleArchiveProject: (project: ProjectDto) => void;
  onDeleteProject: (project: ProjectDto) => void;
  onCreateTag: () => void;
  onEditTag: (tag: TagDto) => void;
  onDeleteTag: (tag: TagDto) => void;
  onCycleTheme?: () => void;
  onLogout: () => void;
}

const PRIMARY_SMART_VIEWS: {
  id: SmartView;
  shortcut: string;
  icon: typeof Inbox;
}[] = [
  { id: "inbox", shortcut: "1", icon: Inbox },
  { id: "today", shortcut: "2", icon: Calendar },
  { id: "upcoming", shortcut: "3", icon: CalendarClock },
  { id: "all", shortcut: "4", icon: Layers },
];

const HISTORY_SMART_VIEWS: {
  id: SmartView;
  shortcut: string;
  icon: typeof Inbox;
}[] = [
  { id: "completed", shortcut: "5", icon: CheckCircle2 },
  { id: "archived", shortcut: "6", icon: Archive },
];

function RailMenu({ label, icon, current, pressed, children }: {
  label: string;
  icon: ReactNode;
  current?: boolean;
  pressed?: boolean;
  children: ReactNode;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <SidebarIcon label={label} aria-current={current ? "page" : undefined} aria-pressed={pressed}>
          {icon}
        </SidebarIcon>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="right" sideOffset={14} align="start" className="w-56 [&_svg]:size-4">
        <DropdownMenuLabel>{label}</DropdownMenuLabel>
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function Sidebar({
  user,
  workspaces,
  activeWorkspace,
  summary,
  projects,
  tags,
  navigation,
  savedViews = [],
  onCreateBoard,
  activePersonalViewId,
  onSelectPersonalView,
  selectedTagFilterId,
  unreadNotifications,
  isCollapsedDesktop,
  collapseMode = "icons",
  expandRef,
  isOpenMobile,
  settingsPageOpen = false,
  teamPageOpen = false,
  notificationTriggerRef,
  mobileReturnFocusTo,
  onToggleCollapseDesktop,
  onCloseMobile,
  onSelectWorkspace,
  onSelectNavigation,
  onToggleTagFilter,
  onOpenCommandPalette,
  onOpenNotifications,
  onOpenSettings,
  onOpenTeam,
  onCreateProject,
  onEditProject,
  onReorderProjects,
  reorderingProjects,
  onToggleArchiveProject,
  onDeleteProject,
  onCreateTag,
  onEditTag,
  onDeleteTag,
  onCycleTheme,
  onLogout,
}: SidebarProps) {
  const { admin, navigatePath } = useSiteAccess();
  const { locale, t } = useI18n();
  const themeCtx = useOptionalTheme();
  const ThemeModeIcon =
    themeCtx?.theme === "dark"
      ? Moon
      : themeCtx?.theme === "light"
        ? Sun
        : Monitor;
  const [showArchived, setShowArchived] = useState(false);
  const desktopAccountTriggerRef = useRef<HTMLButtonElement>(null);
  const pendingAccountSettingsRef = useRef(false);
  const suppressMenuCloseFocusRef = useRef(false);
  const suppressMobileCloseFocusRef = useRef(false);
  useEffect(() => {
    if (isOpenMobile) {
      suppressMobileCloseFocusRef.current = false;
    }
  }, [isOpenMobile]);

  const isAdmin = activeWorkspace.role === "admin";
  const activeProjects = projects.filter((p) => !p.isArchived);
  const archivedProjects = projects.filter((p) => p.isArchived);
  const sortable = isAdmin && !!onReorderProjects && activeProjects.length > 1;
  function moveProject(from: number, to: number) {
    if (!sortable || reorderingProjects || from < 0 || to < 0 || from === to || to >= activeProjects.length) return;
    onReorderProjects?.(arrayMove(activeProjects, from, to).map(project => project.id));
  }

  const getCountForView = (view: SmartView): number | null => {
    if (!summary) return null;
    switch (view) {
      case "inbox":
        return summary.inboxCount;
      case "today":
        return summary.todayCount;
      case "upcoming":
        return summary.upcomingCount;
      case "all":
        return summary.allOpenCount;
      case "completed":
        return summary.completedCount;
      case "archived":
        return null;
    }
  };

  const renderRail = () => {
    const primary = !settingsPageOpen && !activePersonalViewId;
    const active = (selected: boolean) => primary && selected ? "page" : undefined;
    const shortcut = /Mac|iPhone|iPad|iPod/.test(navigator.platform) ? "⌘ K" : "Ctrl K";
    return (
      <SidebarRail title={t("sidebar.smartViewsAria")} onExpand={onToggleCollapseDesktop} expandRef={expandRef}>
        <SidebarIcon
          data-sidebar-trigger="command-palette"
          label={t("sidebar.searchTasks")}
          hint={`${t("sidebar.searchTasks")} · ${shortcut}`}
          onClick={onOpenCommandPalette}
        >
          <Search />
        </SidebarIcon>
        <SidebarIcon
          ref={notificationTriggerRef}
          label={t("sidebar.openNotificationsAria")}
          hint={unreadNotifications ? `${t("sidebar.notifications")} · ${unreadNotifications}` : t("sidebar.notifications")}
          dot={unreadNotifications ? "danger" : undefined}
          onClick={onOpenNotifications}
        >
          <Bell />
        </SidebarIcon>
        <hr className="my-1 w-7 border-border" />
        <SidebarIcon
          label={t("dashboard.title")}
          aria-current={active(navigation.kind === "dashboard")}
          onClick={() => onSelectNavigation({ kind: "dashboard" })}
        >
          <ChartNoAxesColumn />
        </SidebarIcon>
        {PRIMARY_SMART_VIEWS.map(({ id, icon: Icon, shortcut }) => {
          const label = getSmartViewMeta(id, locale).sidebarLabel;
          const count = getCountForView(id);
          const overdue = id === "today" ? summary?.overdueCount : 0;
          return (
            <SidebarIcon
              key={id}
              label={label}
              hint={
                <>
                  {label}{count !== null && ` · ${count}`}
                  {!!overdue && ` · ${t("sidebar.overdueCount", { count: overdue })}`}
                  {!settingsPageOpen && <kbd className={cn(sidebarStyles.shortcut, "ml-1")}>{shortcut}</kbd>}
                </>
              }
              aria-current={active(navigation.kind === "view" && navigation.view === id)}
              onClick={() => onSelectNavigation({ kind: "view", view: id })}
            >
              <Icon />
            </SidebarIcon>
          );
        })}
        <SidebarIcon
          label={t("calendar.title")}
          aria-current={active(navigation.kind === "calendar")}
          onClick={() => onSelectNavigation({ kind: "calendar" })}
        >
          <CalendarDays />
        </SidebarIcon>
        <RailMenu
          label={t("sidebar.historyGroup")}
          icon={<Archive />}
          current={primary && navigation.kind === "view" && HISTORY_SMART_VIEWS.some(item => item.id === navigation.view)}
        >
          {HISTORY_SMART_VIEWS.map(({ id, icon: Icon }) => (
            <DropdownMenuItem key={id} onSelect={() => onSelectNavigation({ kind: "view", view: id })}>
              <Icon />{getSmartViewMeta(id, locale).sidebarLabel}
              {navigation.kind === "view" && navigation.view === id && primary && <Check className="ml-auto" />}
            </DropdownMenuItem>
          ))}
        </RailMenu>
        <SidebarIcon
          label={t("tools.trash")}
          aria-current={active(navigation.kind === "trash")}
          onClick={() => onSelectNavigation({ kind: "trash" })}
        >
          <Trash2 />
        </SidebarIcon>
        {onSelectPersonalView && (
          <RailMenu label={t("savedViews.section")} icon={<Bookmark />} current={!settingsPageOpen && !!activePersonalViewId}>
            <DropdownMenuItem onSelect={() => onSelectPersonalView(MY_TASKS_VIEW_ID)}>
              <UserRoundCheck />{t("savedViews.mine")}
              {activePersonalViewId === MY_TASKS_VIEW_ID && <Check className="ml-auto" />}
            </DropdownMenuItem>
            {onCreateBoard && <DropdownMenuItem onSelect={onCreateBoard}><Plus />{t("boards.create")}</DropdownMenuItem>}
            {savedViews.map(view => (
              <DropdownMenuItem key={view.id} onSelect={() => onSelectPersonalView(view.id)}>
                {view.shared ? <Users aria-label={t("sidebar.sharedViewAria")} /> : view.presentation === "board" ? <Kanban /> : <Bookmark />}
                <span className="truncate">{view.name}</span>
                {activePersonalViewId === view.id && <Check className="ml-auto" />}
              </DropdownMenuItem>
            ))}
          </RailMenu>
        )}
        <hr className="my-1 w-7 border-border" />
        <RailMenu label={t("sidebar.projects")} icon={<Folder />} current={primary && navigation.kind === "project"}>
          {!projects.length && <DropdownMenuItem disabled>{t("sidebar.noProjects")}</DropdownMenuItem>}
          {[...activeProjects, ...archivedProjects].map(project => (
            <DropdownMenuItem key={project.id} onSelect={() => onSelectNavigation({ kind: "project", projectId: project.id })}>
              <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: project.color }} />
              <span className="truncate">{project.name}</span>
              {project.isArchived && <Archive aria-label={t("sidebar.archive")} />}
              {primary && navigation.kind === "project" && navigation.projectId === project.id && <Check className="ml-auto" />}
            </DropdownMenuItem>
          ))}
        </RailMenu>
        <RailMenu label={t("sidebar.tags")} icon={<Hash />} pressed={!settingsPageOpen && !!selectedTagFilterId}>
          {!tags.length && <DropdownMenuItem disabled>{t("sidebar.noTags")}</DropdownMenuItem>}
          {tags.map(tag => (
            <DropdownMenuItem key={tag.id} onSelect={() => onToggleTagFilter(tag.id)}>
              <Hash style={{ color: tag.color }} />
              <span className="truncate">{tag.name}</span>
              {selectedTagFilterId === tag.id && <Check className="ml-auto" />}
            </DropdownMenuItem>
          ))}
        </RailMenu>
      </SidebarRail>
    );
  };

  const renderFullNavigation = (isDesktop: boolean) => (
    <>
      {/* Workspace switcher header */}
      <div className="px-3 pt-3 pb-2">
        <div className="flex items-center gap-0.5">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                data-sidebar-trigger="workspace-switcher"
                title={activeWorkspace.name}
                className={sidebarStyles.switcher}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-primary text-xs font-semibold text-primary-foreground">
                    {(
                      Array.from(activeWorkspace.name.trim())[0] ?? "?"
                    ).toUpperCase()}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-foreground">
                      {activeWorkspace.name}
                    </div>
                  </div>
                </div>
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              onCloseAutoFocus={(event) => {
                if (suppressMenuCloseFocusRef.current) {
                  suppressMenuCloseFocusRef.current = false;
                  event.preventDefault();
                }
              }}
              className="w-[232px]"
            >
              <DropdownMenuLabel>{t("sidebar.workspaces")}</DropdownMenuLabel>
              <div className="max-h-48 overflow-y-auto">
                {workspaces.map((ws) => {
                  const selected = ws.id === activeWorkspace.id;
                  const roleLabel = getWorkspaceRoleLabel(ws.role, locale);
                  const memberCountLabel =
                    ws.memberCount === 1
                      ? t("sidebar.memberCountSingular", {
                          count: ws.memberCount,
                        })
                      : t("sidebar.memberCountPlural", {
                          count: ws.memberCount,
                        });

                  return (
                    <DropdownMenuItem
                      key={ws.id}
                      onSelect={() => {
                        onSelectWorkspace(ws.id);
                        onCloseMobile();
                      }}
                      className={cn(
                        "justify-between py-1.5",
                        selected && "bg-active-surface font-medium text-foreground",
                      )}
                    >
                      <div className="min-w-0">
                        <div className="truncate">{ws.name}</div>
                        <div className="text-[10px] font-normal text-muted-foreground">
                          {roleLabel} · {memberCountLabel}
                        </div>
                      </div>
                      {selected && (
                        <Check className="h-3.5 w-3.5 shrink-0 text-primary" />
                      )}
                    </DropdownMenuItem>
                  );
                })}
              </div>
              <DropdownMenuSeparator />
              {admin && (
                <DropdownMenuItem asChild>
                  <a
                    href="/admin"
                    onClick={(event) => {
                      if (navigatePath && isUnmodifiedPrimaryClick(event)) {
                        event.preventDefault();
                        onCloseMobile();
                        navigatePath("/admin");
                      }
                    }}
                  >
                    <ShieldCheck className="size-3.5 text-primary" />
                    {t("admin.title")}
                  </a>
                </DropdownMenuItem>
              )}

              <DropdownMenuItem
                onSelect={() => {
                  suppressMenuCloseFocusRef.current = true;
                  onOpenTeam("create");
                }}
                className="text-text-secondary"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{t("sidebar.createTeam")}</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => {
                  suppressMenuCloseFocusRef.current = true;
                  onOpenTeam("join");
                }}
                className="text-text-secondary"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>{t("sidebar.joinByInviteCode")}</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => {
                  suppressMenuCloseFocusRef.current = true;
                  onOpenTeam("members");
                }}
                className="text-text-secondary"
              >
                <Users className="h-3.5 w-3.5" />
                <span>{t("sidebar.teamAndMembers")}</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                data-sidebar-trigger="team-settings"
                aria-current={teamPageOpen ? "page" : undefined}
                className="aria-[current=page]:bg-active-surface aria-[current=page]:text-primary"
                onClick={() => onOpenTeam("general")}
                aria-label={t("sidebar.teamSettings")}
              >
                <Settings className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("sidebar.teamSettings")}</TooltipContent>
          </Tooltip>

          <SidebarToggle
            isDesktop={isDesktop}
            onToggleCollapseDesktop={onToggleCollapseDesktop}
            onCloseMobile={onCloseMobile}
          />
        </div>
      </div>

      {/* Global search trigger */}
      <div className="px-3 pb-2">
        <Button
          type="button"
          variant="outline"
          data-sidebar-trigger="command-palette"
          onClick={() => {
            if (!isDesktop) {
              suppressMobileCloseFocusRef.current = true;
              onCloseMobile();
            }
            onOpenCommandPalette();
          }}
          className={cn(sidebarStyles.search, "w-full justify-between px-2.5 text-muted-foreground hover:text-text-secondary")}
        >
          <span className="flex items-center gap-2">
            <Search className="h-3.5 w-3.5" />
            <span>{t("sidebar.searchTasks")}</span>
          </span>
          <kbd className={sidebarStyles.shortcut}>
            {/Mac|iPhone|iPad|iPod/.test(navigator.platform) ? "⌘ K" : "Ctrl K"}
          </kbd>
        </Button>
      </div>

      {/* Scrollable navigation area */}
      <div data-sidebar-nav="" className={sidebarStyles.navigation}>
        {/* Smart Views */}
        <nav aria-label={t("sidebar.smartViewsAria")} className="space-y-0.5">
          <button
            type="button"
            aria-current={
              !settingsPageOpen &&
              !activePersonalViewId &&
              navigation.kind === "dashboard"
                ? "page"
                : undefined
            }
            onClick={() => {
              onSelectNavigation({ kind: "dashboard" });
              onCloseMobile();
            }}
            className={PINNED_VIEW_CLASS}
          >
            <ChartNoAxesColumn
              className="size-4 text-muted-foreground group-aria-[current=page]:text-primary"
              aria-hidden="true"
            />
            {t("dashboard.title")}
          </button>
          {PRIMARY_SMART_VIEWS.map((item) => {
            const Icon = item.icon;
            const meta = getSmartViewMeta(item.id, locale);
            const isSelected =
              !settingsPageOpen &&
              !activePersonalViewId &&
              navigation.kind === "view" &&
              navigation.view === item.id;
            const count = getCountForView(item.id);
            const overdueCount =
              item.id === "today" ? (summary?.overdueCount ?? 0) : 0;

            return (
              <button
                key={item.id}
                type="button"
                aria-current={isSelected ? "page" : undefined}
                onClick={() => {
                  onSelectNavigation({ kind: "view", view: item.id });
                  onCloseMobile();
                }}
                className={cn(
                  "group flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                  isSelected
                    ? "bg-active-surface font-medium text-foreground"
                    : "text-text-secondary hover:bg-accent hover:text-foreground",
                )}
              >
                <span className="flex items-center gap-2.5">
                  <Icon
                    className={cn(
                      "h-4 w-4",
                      isSelected
                        ? "text-primary"
                        : "text-muted-foreground group-hover:text-text-secondary",
                    )}
                  />
                  <span>{meta.sidebarLabel}</span>
                </span>
                <span className="flex items-center gap-1.5 tabular-nums">
                  {overdueCount > 0 && (
                    <Badge
                      variant="destructive"
                      title={t("sidebar.overdueCount", { count: overdueCount })}
                      className="px-1.5 py-0 text-[11px] font-medium"
                    >
                      {t("sidebar.overdueCount", { count: overdueCount })}
                    </Badge>
                  )}
                  {count !== null && count > 0 && (
                    <span
                      className={cn(
                        "text-xs",
                        isSelected ? "text-text-secondary" : "text-muted-foreground",
                      )}
                    >
                      {count}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
          <button
            type="button"
            aria-current={!settingsPageOpen && !activePersonalViewId && navigation.kind === "calendar" ? "page" : undefined}
            onClick={() => {
              onSelectNavigation({ kind: "calendar" });
              onCloseMobile();
            }}
            className={PINNED_VIEW_CLASS}
          >
            <CalendarDays className="size-4 text-muted-foreground group-aria-[current=page]:text-primary" aria-hidden="true" />
            {t("calendar.title")}
          </button>
          {onSelectPersonalView && (
            <button
              type="button"
              aria-current={!settingsPageOpen && activePersonalViewId === MY_TASKS_VIEW_ID ? "page" : undefined}
              onClick={() => {
                onSelectPersonalView(MY_TASKS_VIEW_ID);
                onCloseMobile();
              }}
              className={PINNED_VIEW_CLASS}
            >
              <UserRoundCheck className="size-4 text-muted-foreground group-aria-[current=page]:text-primary" aria-hidden="true" />
              {t("savedViews.mine")}
            </button>
          )}
          <div className={sidebarStyles.group}>
            <div className={sidebarStyles.heading}>
              {t("sidebar.historyGroup")}
            </div>
            {HISTORY_SMART_VIEWS.map((item) => {
              const Icon = item.icon;
              const meta = getSmartViewMeta(item.id, locale);
              const isSelected =
                !settingsPageOpen &&
                !activePersonalViewId &&
                navigation.kind === "view" &&
                navigation.view === item.id;
              const count = getCountForView(item.id);

              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={isSelected ? "page" : undefined}
                  onClick={() => {
                    onSelectNavigation({ kind: "view", view: item.id });
                    onCloseMobile();
                  }}
                  className={cn(
                    "group flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                    isSelected
                      ? "bg-active-surface font-medium text-foreground"
                      : "text-text-secondary hover:bg-accent hover:text-foreground",
                  )}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon
                      className={cn(
                        "h-4 w-4",
                        isSelected
                          ? "text-primary"
                          : "text-muted-foreground group-hover:text-text-secondary",
                      )}
                    />
                    <span>{meta.sidebarLabel}</span>
                  </span>
                  {count !== null && count > 0 && (
                    <span
                      className={cn(
                        "text-xs tabular-nums",
                        isSelected ? "text-text-secondary" : "text-muted-foreground",
                      )}
                    >
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
            <button
              type="button"
              aria-current={!settingsPageOpen && !activePersonalViewId && navigation.kind === "trash" ? "page" : undefined}
              className={PINNED_VIEW_CLASS}
              onClick={() => {
                onSelectNavigation({ kind: "trash" });
                onCloseMobile();
              }}
            >
              <Trash2 className="size-4" aria-hidden="true" />
              {t("tools.trash")}
            </button>
          </div>
        </nav>

        {onSelectPersonalView && (["boards", "views"] as const).map(section => {
          const boards = section === "boards";
          const items = savedViews.filter(view => (view.presentation === "board") === boards);
          if (!items.length && !(boards && onCreateBoard)) return null;
          const label = t(boards ? "boards.section" : "savedViews.section");
          return (
          <nav key={section} aria-label={label} className="mt-5 space-y-0.5">
            <div className="mb-1 flex items-center justify-between px-2 text-xs font-semibold tracking-wide text-muted-foreground">
              {label}
              {boards && onCreateBoard && <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="icon-xs" aria-label={t("boards.create")} className="max-lg:size-11 pointer-coarse:size-11"
                    onClick={() => { onCloseMobile(); onCreateBoard(); }}>
                    <Plus className="size-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t("boards.create")}</TooltipContent>
              </Tooltip>}
            </div>
            {items.map(({ id, name, shared }) => (
              <button
                key={id}
                type="button"
                aria-current={!settingsPageOpen && activePersonalViewId === id ? "page" : undefined}
                onClick={() => {
                  onSelectPersonalView(id);
                  onCloseMobile();
                }}
                className={PINNED_VIEW_CLASS}
              >
                {shared ? <Users className="size-4 shrink-0 text-muted-foreground group-aria-[current=page]:text-primary" aria-label={t("sidebar.sharedViewAria")} />
                  : boards ? <Kanban className="size-4 shrink-0 text-muted-foreground group-aria-[current=page]:text-primary" aria-hidden="true" />
                  : <Bookmark className="size-4 shrink-0 text-muted-foreground group-aria-[current=page]:text-primary" aria-hidden="true" />}
                <span className="min-w-0 truncate" title={name}>{name}</span>
              </button>
            ))}
          </nav>
          );
        })}

        {/* Projects */}
        <div className="mt-5">
          <div className="mb-1.5 flex items-center justify-between px-2">
            <span className="text-xs font-medium tracking-wide text-muted-foreground">
              {t("sidebar.projects")}
            </span>
            {isAdmin && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    data-sidebar-trigger="new-project"
                    onClick={onCreateProject}
                    aria-label={t("sidebar.newProject")}
                    className="h-5 w-5 text-muted-foreground hover:text-foreground"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t("sidebar.newProject")}</TooltipContent>
              </Tooltip>
            )}
          </div>

          {activeProjects.length === 0 ? (
            <p className="px-2.5 py-1 text-xs text-muted-foreground">
              {t("sidebar.noProjects")}
            </p>
          ) : (
            <div className="space-y-0.5">
              <ProjectOrder projects={activeProjects} onMove={moveProject}>
              {activeProjects.map((project, index) => {
                const isSelected =
                  !settingsPageOpen &&
                  !activePersonalViewId && navigation.kind === "project" &&
                  navigation.projectId === project.id;

                return (
                  <ProjectRow key={project.id} project={project} sortable={sortable} busy={reorderingProjects}>
                    <button
                      type="button"
                      data-sidebar-nav-item="project"
                      aria-current={isSelected ? "page" : undefined}
                      onClick={() => {
                        onSelectNavigation({
                          kind: "project",
                          projectId: project.id,
                        });
                        onCloseMobile();
                      }}
                      className={cn(
                        "flex min-w-0 flex-1 items-center justify-between rounded-lg px-2.5 py-2 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                        isAdmin && "pr-10 max-lg:pr-14 pointer-coarse:pr-14",
                        "max-lg:min-h-11 pointer-coarse:min-h-11",
                        isSelected
                          ? "bg-active-surface font-medium text-foreground"
                          : "text-text-secondary group-hover:bg-accent group-hover:text-foreground",
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: project.color }}
                        />
                        <span className="truncate" title={project.name}>{project.name}</span>
                      </span>
                      {project.openTaskCount > 0 && (
                        <span
                          className={cn(
                            "ml-2 shrink-0 text-xs tabular-nums",
                            isSelected ? "text-text-secondary" : "text-muted-foreground",
                          )}
                        >
                          {project.openTaskCount}
                        </span>
                      )}
                    </button>

                    {isAdmin && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            data-project-options-trigger={project.id}
                            aria-label={t("sidebar.projectOptionsAria", {
                              name: project.name,
                            })}
                            className={cn(
                              "absolute right-1 flex size-7 items-center justify-center rounded-md text-muted-foreground outline-none max-lg:size-11 pointer-coarse:size-11",
                              "motion-safe:transition-[opacity,color,background-color] motion-safe:duration-150 lg:pointer-fine:opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100",
                              "hover:bg-primary/10 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 data-[state=open]:bg-primary/10 data-[state=open]:text-foreground",
                            )}
                          >
                            <MoreHorizontal className="h-3.5 w-3.5" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                          align="end"
                          onCloseAutoFocus={(event) => {
                            if (suppressMenuCloseFocusRef.current) {
                              suppressMenuCloseFocusRef.current = false;
                              event.preventDefault();
                            }
                          }}
                          className="w-36"
                        >
                          <DropdownMenuItem
                            onSelect={() => {
                              suppressMenuCloseFocusRef.current = true;
                              onEditProject(project);
                            }}
                          >
                            <Pencil className="h-3 w-3" />
                            {t("common.edit")}
                          </DropdownMenuItem>
                          {sortable && <>
                            <DropdownMenuSeparator />
                            {([
                              ["sidebar.toTop", ArrowUpToLine, 0],
                              ["sidebar.moveUp", ArrowUp, index - 1],
                              ["sidebar.moveDown", ArrowDown, index + 1],
                              ["sidebar.toBottom", ArrowDownToLine, activeProjects.length - 1],
                            ] as const).map(([key, Icon, to]) => (
                              <DropdownMenuItem key={key}
                                disabled={reorderingProjects || index === to || to < 0 || to >= activeProjects.length}
                                onSelect={() => moveProject(index, to)}>
                                <Icon className="size-3" />{t(key)}
                              </DropdownMenuItem>
                            ))}
                            <DropdownMenuSeparator />
                          </>}
                          <DropdownMenuItem
                            onSelect={() => onToggleArchiveProject(project)}
                          >
                            <Archive className="h-3 w-3" />
                            {t("sidebar.archive")}
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            variant="destructive"
                            onSelect={() => onDeleteProject(project)}
                          >
                            <Trash2 className="h-3 w-3" />
                            {t("common.delete")}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </ProjectRow>
                );
              })}
              </ProjectOrder>
            </div>
          )}

          {archivedProjects.length > 0 && (
            <div className="mt-1.5">
              <button
                type="button"
                onClick={() => setShowArchived((v) => !v)}
                className="flex w-full items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] text-muted-foreground hover:text-text-secondary"
              >
                <Archive className="h-3 w-3" />
                <span>
                  {showArchived
                    ? t("sidebar.hideArchived", {
                        count: archivedProjects.length,
                      })
                    : t("sidebar.showArchived", {
                        count: archivedProjects.length,
                      })}
                </span>
              </button>
              {showArchived && (
                <div className="mt-0.5 space-y-0.5">
                  {archivedProjects.map((project) => (
                    <div
                      key={project.id}
                      className="flex items-center justify-between rounded-lg px-2.5 py-1 text-xs text-muted-foreground hover:bg-accent"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectNavigation({
                            kind: "project",
                            projectId: project.id,
                          });
                          onCloseMobile();
                        }}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      >
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: project.color }}
                        />
                        <span className="truncate">{project.name}</span>
                      </button>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => onToggleArchiveProject(project)}
                          className="ml-1 text-[10px] font-medium text-primary hover:underline"
                        >
                          {t("sidebar.restore")}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Tags */}
        <div className="mt-5 pb-3">
          <div className="mb-1.5 flex items-center justify-between px-2">
            <span className="text-xs font-medium tracking-wide text-muted-foreground">
              {t("sidebar.tags")}
            </span>
            {isAdmin && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    data-sidebar-trigger="new-tag"
                    onClick={onCreateTag}
                    aria-label={t("sidebar.newTag")}
                    className="h-5 w-5 text-muted-foreground hover:text-foreground"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t("sidebar.newTag")}</TooltipContent>
              </Tooltip>
            )}
          </div>

          {tags.length === 0 ? (
            <p className="px-2.5 py-1 text-xs text-muted-foreground">
              {t("sidebar.noTags")}
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5 px-2">
              {tags.map((tag) => {
                const active = selectedTagFilterId === tag.id;
                return (
                  <Badge
                    key={tag.id}
                    variant={active ? "brand" : "outline"}
                    className={cn(
                      "group max-w-full gap-0 p-0 text-[11px] font-normal",
                      active
                        ? "border-primary font-medium"
                        : "border-transparent bg-card/40 hover:border-input hover:bg-card",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onToggleTagFilter(tag.id);
                        onCloseMobile();
                      }}
                      className={cn(
                        "inline-flex min-w-0 items-center gap-1 rounded-full py-0.5 pl-2 outline-none focus-visible:ring-2 focus-visible:ring-ring/60 max-lg:min-h-9 pointer-coarse:min-h-9",
                        isAdmin ? "pr-1" : "pr-2",
                      )}
                    >
                      <Hash
                        className="h-2.5 w-2.5"
                        style={{ color: tag.color }}
                      />
                      <span className="truncate">{tag.name}</span>
                    </button>
                    {isAdmin && (
                      <span className="pointer-events-none inline-flex shrink-0 items-center pr-1 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 max-lg:pointer-events-auto max-lg:opacity-100 pointer-coarse:pointer-events-auto pointer-coarse:opacity-100">
                        <button
                          type="button"
                          data-tag-edit-trigger={tag.id}
                          aria-label={t("sidebar.editTagAria", {
                            name: tag.name,
                          })}
                          onClick={() => onEditTag(tag)}
                          className="grid place-items-center rounded p-0.5 text-muted-foreground hover:text-foreground max-lg:size-9 pointer-coarse:size-9"
                        >
                          <Pencil className="h-2.5 w-2.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={t("sidebar.deleteTagAria", {
                            name: tag.name,
                          })}
                          onClick={() => onDeleteTag(tag)}
                          className="grid place-items-center rounded p-0.5 text-muted-foreground hover:text-danger-text max-lg:size-9 pointer-coarse:size-9"
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      </span>
                    )}
                  </Badge>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </>
  );

  const renderSidebarContent = (isDesktop: boolean, icons: boolean) => (
    <>
      {icons ? renderRail() : renderFullNavigation(isDesktop)}
      <div className={icons ? "border-t border-border py-2" : sidebarStyles.footer}>
        <div className={cn("flex items-center justify-between gap-2", icons && "flex-col")}>
          {icons && (
            <SidebarIcon
              label={t("settings.title")}
              aria-current={settingsPageOpen && !teamPageOpen ? "page" : undefined}
              onClick={event => onOpenSettings(event.currentTarget)}
            >
              <Settings />
            </SidebarIcon>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                ref={isDesktop ? desktopAccountTriggerRef : undefined}
                type="button"
                data-sidebar-trigger="account-menu"
                aria-label={t("sidebar.openAccountMenuAria", {
                  name: user.displayName,
                })}
                title={icons ? user.displayName : undefined}
                className={icons ? "grid size-9 place-items-center rounded-lg hover:bg-accent" : sidebarStyles.account}
              >
                <Avatar
                  name={user.displayName}
                  color={user.avatarColor || "var(--primary)"}
                  className={user.avatarColor ? undefined : "text-primary-foreground"}
                  size="sm"
                  singleInitial
                  aria-hidden="true"
                />
                <span
                  className={icons ? "sr-only" : "min-w-0 truncate font-medium"}
                  title={user.displayName}
                >
                  {user.displayName}
                </span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              side="top"
              className="w-56"
              onCloseAutoFocus={(event) => {
                if (!pendingAccountSettingsRef.current) return;
                event.preventDefault();
                if (isDesktop) {
                  pendingAccountSettingsRef.current = false;
                  onOpenSettings(desktopAccountTriggerRef.current);
                }
              }}
            >
              <DropdownMenuLabel className="truncate" title={user.email}>{user.email}</DropdownMenuLabel>
              <DropdownMenuItem
                aria-current={settingsPageOpen && !teamPageOpen ? "page" : undefined}
                onSelect={() => {
                  pendingAccountSettingsRef.current = true;
                  if (!isDesktop) onCloseMobile();
                }}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                {t("settings.title")}
              </DropdownMenuItem>
              {admin && (
                <DropdownMenuItem asChild>
                  <a
                    href="/admin"
                    onClick={(event) => {
                      if (navigatePath && isUnmodifiedPrimaryClick(event)) {
                        event.preventDefault();
                        onCloseMobile();
                        navigatePath("/admin");
                      }
                    }}
                  >
                    <ShieldCheck className="h-3.5 w-3.5 text-primary" />
                    {t("admin.title")}
                  </a>
                </DropdownMenuItem>
              )}
              <DropdownMenuItem asChild>
                <a href="/help/" target="_blank" rel="noopener noreferrer">
                  <BookOpen className="size-3.5" />{t("help.title")}
                </a>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={onLogout}>
                <LogOut className="h-3.5 w-3.5" />
                {t("app.signOut")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {!icons && <div className="flex shrink-0 items-center gap-0.5">
            {themeCtx && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => (onCycleTheme ? onCycleTheme() : themeCtx.cycleTheme())}
                    aria-label={t("theme.switchAria", { theme: t(`theme.${themeCtx.theme}`) })}
                    className="shrink-0 text-text-secondary hover:text-foreground max-lg:size-11"
                  >
                    <ThemeModeIcon className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  {t("theme.clickToSwitch", { theme: t(`theme.${themeCtx.theme}`) })}
                </TooltipContent>
              </Tooltip>
            )}

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  ref={isDesktop ? notificationTriggerRef : undefined}
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => {
                    if (!isDesktop) {
                      suppressMobileCloseFocusRef.current = true;
                      onCloseMobile();
                    }
                    onOpenNotifications();
                  }}
                  aria-label={t("sidebar.openNotificationsAria")}
                  className="relative shrink-0 max-lg:size-11"
                >
                  <Bell className="h-4 w-4" />
                  {unreadNotifications > 0 && (
                    <span className="tabular-nums absolute top-0.5 right-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-destructive px-1 text-[9px] font-semibold text-destructive-foreground">
                      {unreadNotifications > 9 ? "9+" : unreadNotifications}
                    </span>
                  )}
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("sidebar.notifications")}</TooltipContent>
            </Tooltip>
          </div>}
        </div>
      </div>
    </>
  );

  return (
    <AppSidebar
      title={t("sidebar.workspaces")}
      desktopMode={isCollapsedDesktop ? collapseMode : "expanded"}
      isOpenMobile={isOpenMobile}
      onCloseMobile={onCloseMobile}
      mobileReturnFocusTo={mobileReturnFocusTo}
      onBeforeRestoreFocus={() => {
        if (pendingAccountSettingsRef.current) {
          pendingAccountSettingsRef.current = false;
          onOpenSettings(null);
          return true;
        }
        if (suppressMobileCloseFocusRef.current) {
          suppressMobileCloseFocusRef.current = false;
          return true;
        }
        return false;
      }}
    >
      {renderSidebarContent}
    </AppSidebar>
  );
}
