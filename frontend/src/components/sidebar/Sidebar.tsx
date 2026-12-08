import { useEffect, useRef, useState, type Ref } from "react";
import { VisuallyHidden } from "radix-ui";
import type {
  AppLocale,
  ProjectDto,
  SmartView,
  TagDto,
  UserDto,
  WorkspaceSummaryCountsDto,
  WorkspaceSummaryDto,
} from "@contracts/api";
import {
  Archive,
  Bell,
  Calendar,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  Hash,
  Inbox,
  Languages,
  Layers,
  LogOut,
  Monitor,
  Moon,
  MoreHorizontal,
  PanelLeftClose,
  Pencil,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  Sun,
  Trash2,
  UserPlus,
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
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useI18n } from "@/lib/i18n";
import {
  isFocusableLiveElement,
  resolveFocusTarget,
  type FocusTargetResolver,
} from "@/lib/focusRestore";
import { getSmartViewMeta, getWorkspaceRoleLabel } from "@/lib/taskMeta";
import { useTheme } from "@/lib/theme";
import { useIsDesktop } from "@/lib/useMediaQuery";
import { cn } from "@/lib/utils";
import type { TeamModalTab } from "@/components/modals/TeamSettingsModal";

export type NavigationSelection =
  | { kind: "view"; view: SmartView }
  | { kind: "project"; projectId: string };

interface SidebarProps {
  user: UserDto;
  workspaces: WorkspaceSummaryDto[];
  activeWorkspace: WorkspaceSummaryDto;
  summary: WorkspaceSummaryCountsDto | null;
  projects: ProjectDto[];
  tags: TagDto[];
  navigation: NavigationSelection;
  selectedTagFilterId: string | null;
  unreadNotifications: number;
  isCollapsedDesktop: boolean;
  isOpenMobile: boolean;
  settingsPageOpen?: boolean;
  notificationTriggerRef?: Ref<HTMLButtonElement>;
  mobileReturnFocusTo?: FocusTargetResolver;
  onToggleCollapseDesktop: () => void;
  onCloseMobile: () => void;
  onSelectWorkspace: (workspaceId: string) => void;
  onSelectNavigation: (nav: NavigationSelection) => void;
  onToggleTagFilter: (tagId: string) => void;
  onOpenCommandPalette: () => void;
  onOpenNotifications: () => void;
  onOpenSettings: () => void;
  onOpenTeamModal: (tab: TeamModalTab) => void;
  onCreateProject: () => void;
  onEditProject: (project: ProjectDto) => void;
  onToggleArchiveProject: (project: ProjectDto) => void;
  onDeleteProject: (project: ProjectDto) => void;
  onCreateTag: () => void;
  onEditTag: (tag: TagDto) => void;
  onDeleteTag: (tag: TagDto) => void;
  onChangeLocale?: (nextLocale: AppLocale) => void;
  onToggleLocale?: () => void;
  onLogout: () => void;
}

const SMART_VIEWS: {
  id: SmartView;
  shortcut: string;
  icon: typeof Inbox;
}[] = [
  { id: "inbox", shortcut: "1", icon: Inbox },
  { id: "today", shortcut: "2", icon: Calendar },
  { id: "upcoming", shortcut: "3", icon: CalendarClock },
  { id: "all", shortcut: "4", icon: Layers },
  { id: "completed", shortcut: "5", icon: CheckCircle2 },
];

export function Sidebar({
  user,
  workspaces,
  activeWorkspace,
  summary,
  projects,
  tags,
  navigation,
  selectedTagFilterId,
  unreadNotifications,
  isCollapsedDesktop,
  isOpenMobile,
  settingsPageOpen = false,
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
  onOpenTeamModal,
  onCreateProject,
  onEditProject,
  onToggleArchiveProject,
  onDeleteProject,
  onCreateTag,
  onEditTag,
  onDeleteTag,
  onChangeLocale,
  onToggleLocale,
  onLogout,
}: SidebarProps) {
  const { locale, toggleLocale, t } = useI18n();
  const { theme, cycleTheme } = useTheme();
  const isDesktopViewport = useIsDesktop();
  const [showArchived, setShowArchived] = useState(false);
  const suppressMenuCloseFocusRef = useRef(false);
  const suppressMobileCloseFocusRef = useRef(false);
  const mobileOpenerRef = useRef<HTMLElement | null>(null);
  const wasMobileOpenRef = useRef(false);
  const mobileDrawerOpen = isOpenMobile && !isDesktopViewport;

  if (mobileDrawerOpen && !wasMobileOpenRef.current) {
    const active =
      typeof document !== "undefined" ? document.activeElement : null;
    mobileOpenerRef.current = isFocusableLiveElement(active) ? active : null;
  }
  wasMobileOpenRef.current = mobileDrawerOpen;

  useEffect(() => {
    if (isDesktopViewport && isOpenMobile) {
      onCloseMobile();
    }
  }, [isDesktopViewport, isOpenMobile, onCloseMobile]);

  useEffect(() => {
    if (isOpenMobile) {
      suppressMobileCloseFocusRef.current = false;
    }
  }, [isOpenMobile]);

  const isAdmin = activeWorkspace.role === "admin";
  const activeProjects = projects.filter((p) => !p.isArchived);
  const archivedProjects = projects.filter((p) => p.isArchived);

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
    }
  };

  const ThemeIcon =
    theme === "dark" ? Moon : theme === "light" ? Sun : Monitor;
  const themeLabel = t(`theme.${theme}`);
  const nextLocale: AppLocale = locale === "zh-CN" ? "en" : "zh-CN";
  const switchLocaleLabel =
    locale === "zh-CN" ? t("language.switchToEn") : t("language.switchToZh");

  const handleToggleLocale = () => {
    if (onToggleLocale) {
      onToggleLocale();
    } else if (onChangeLocale) {
      onChangeLocale(nextLocale);
    } else {
      toggleLocale();
    }
  };

  const renderSidebarContent = (isDesktop: boolean) => (
    <aside
      data-sidebar-surface={isDesktop ? "desktop" : "mobile"}
      className="flex h-full w-64 flex-col border-r border-border bg-sidebar select-none"
    >
      {/* Workspace switcher header */}
      <div className="px-3 pt-3 pb-2">
        <div className="flex items-center gap-1">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                data-sidebar-trigger="workspace-switcher"
                className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50"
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

              <DropdownMenuItem
                onSelect={() => {
                  suppressMenuCloseFocusRef.current = true;
                  onOpenTeamModal("create");
                }}
                className="text-text-secondary"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{t("sidebar.createTeam")}</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => {
                  suppressMenuCloseFocusRef.current = true;
                  onOpenTeamModal("join");
                }}
                className="text-text-secondary"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>{t("sidebar.joinByInviteCode")}</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => {
                  suppressMenuCloseFocusRef.current = true;
                  onOpenTeamModal("members");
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
                onClick={() => onOpenTeamModal("general")}
                aria-label={t("sidebar.teamSettings")}
              >
                <Settings className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("sidebar.teamSettings")}</TooltipContent>
          </Tooltip>

          {isDesktop ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={onToggleCollapseDesktop}
                  aria-label={t("sidebar.collapse")}
                  className="hidden lg:inline-flex"
                >
                  <PanelLeftClose className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("sidebar.collapse")}</TooltipContent>
            </Tooltip>
          ) : (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onCloseMobile}
              aria-label={t("sidebar.close")}
              className="lg:hidden"
            >
              <X className="h-4 w-4" />
            </Button>
          )}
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
          className="h-8 w-full justify-between px-2.5 text-xs font-normal text-muted-foreground hover:text-text-secondary"
        >
          <span className="flex items-center gap-2">
            <Search className="h-3.5 w-3.5" />
            <span>{t("sidebar.searchTasks")}</span>
          </span>
          <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-sans text-[10px] font-medium text-muted-foreground">
            ⌘K
          </kbd>
        </Button>
      </div>

      {/* Scrollable navigation area */}
      <div className="flex-1 overflow-y-auto px-3 py-1">
        {/* Smart Views */}
        <nav aria-label={t("sidebar.smartViewsAria")} className="space-y-0.5">
          {SMART_VIEWS.map((item) => {
            const Icon = item.icon;
            const meta = getSmartViewMeta(item.id, locale);
            const isSelected =
              !settingsPageOpen &&
              navigation.kind === "view" &&
              navigation.view === item.id;
            const count = getCountForView(item.id);
            const overdueCount =
              item.id === "today" ? (summary?.overdueCount ?? 0) : 0;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectNavigation({ kind: "view", view: item.id });
                  onCloseMobile();
                }}
                className={cn(
                  "group flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-[13px] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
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
                      className="px-1.5 py-0 text-[10px] font-semibold"
                    >
                      {overdueCount}
                    </Badge>
                  )}
                  {count !== null && count > 0 && (
                    <span className="text-xs text-muted-foreground">
                      {count}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Projects */}
        <div className="mt-5">
          <div className="mb-1.5 flex items-center justify-between px-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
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
              {activeProjects.map((project) => {
                const isSelected =
                  !settingsPageOpen &&
                  navigation.kind === "project" &&
                  navigation.projectId === project.id;

                return (
                  <div
                    key={project.id}
                    className="group relative flex items-center"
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
                      className={cn(
                        "flex min-w-0 flex-1 items-center justify-between rounded-lg px-2.5 py-1.5 text-[13px] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                        isSelected
                          ? "bg-active-surface font-medium text-foreground"
                          : "text-text-secondary hover:bg-accent hover:text-foreground",
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: project.color }}
                        />
                        <span className="truncate">{project.name}</span>
                      </span>
                      <span className="ml-2 flex items-center gap-1 tabular-nums">
                        {project.openTaskCount > 0 && (
                          <span
                            className={cn(
                              "text-xs text-muted-foreground",
                              isAdmin && "group-hover:opacity-0",
                            )}
                          >
                            {project.openTaskCount}
                          </span>
                        )}
                      </span>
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
                            className="absolute right-1.5 rounded-md p-1 text-muted-foreground opacity-0 transition-opacity outline-none hover:bg-card hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/50 group-hover:opacity-100 group-focus-within:opacity-100 data-[state=open]:opacity-100 max-lg:opacity-100"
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
                  </div>
                );
              })}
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
                <div className="mt-0.5 space-y-0.5 opacity-75">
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
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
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
                      "group gap-0 p-0 text-[11px] font-normal",
                      active
                        ? "border-primary font-medium"
                        : "hover:border-input",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onToggleTagFilter(tag.id);
                        onCloseMobile();
                      }}
                      className={cn(
                        "inline-flex items-center gap-1 py-0.5 pl-2 outline-none",
                        isAdmin ? "pr-1" : "pr-2",
                      )}
                    >
                      <Hash
                        className="h-2.5 w-2.5"
                        style={{ color: tag.color }}
                      />
                      <span>{tag.name}</span>
                    </button>
                    {isAdmin && (
                      <span className="inline-flex items-center pr-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 max-lg:opacity-100">
                        <button
                          type="button"
                          data-tag-edit-trigger={tag.id}
                          aria-label={t("sidebar.editTagAria", {
                            name: tag.name,
                          })}
                          onClick={() => onEditTag(tag)}
                          className="rounded p-0.5 text-muted-foreground hover:text-foreground"
                        >
                          <Pencil className="h-2.5 w-2.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={t("sidebar.deleteTagAria", {
                            name: tag.name,
                          })}
                          onClick={() => onDeleteTag(tag)}
                          className="rounded p-0.5 text-muted-foreground hover:text-destructive"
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

      {/* Bottom utility bar */}
      <div className="border-t border-border px-3 py-2.5">
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-center gap-2">
            <Avatar
              name={user.displayName}
              color={user.avatarColor}
              size="sm"
            />
            <div className="min-w-0">
              <div className="truncate text-xs font-medium text-foreground">
                {user.displayName}
              </div>
              <div className="truncate text-[10px] text-muted-foreground">
                {getWorkspaceRoleLabel(activeWorkspace.role, locale)}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-0.5">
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
                  className="relative"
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

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleToggleLocale}
                  aria-label={switchLocaleLabel}
                  className="h-7 gap-0.5 px-1.5 text-[11px]"
                >
                  <Languages className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {locale === "zh-CN"
                      ? t("language.compactZh")
                      : t("language.compactEn")}
                  </span>
                </Button>
              </TooltipTrigger>
              <TooltipContent>{switchLocaleLabel}</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={cycleTheme}
                  aria-label={t("theme.switchAria", { theme: themeLabel })}
                >
                  <ThemeIcon className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                {t("theme.clickToSwitch", { theme: themeLabel })}
              </TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={onOpenSettings}
                  aria-label={t("settings.title")}
                  aria-current={settingsPageOpen ? "page" : undefined}
                  className={cn(
                    settingsPageOpen &&
                      "bg-active-surface text-primary hover:bg-active-surface hover:text-primary",
                  )}
                >
                  <SlidersHorizontal className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("settings.title")}</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={onLogout}
                  aria-label={t("app.signOut")}
                  className="hover:text-destructive"
                >
                  <LogOut className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("app.signOut")}</TooltipContent>
            </Tooltip>
          </div>
        </div>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop collapsible sidebar */}
      {!isCollapsedDesktop && (
        <div
          data-viewport-only="desktop"
          className="hidden h-full shrink-0 lg:block"
        >
          {renderSidebarContent(true)}
        </div>
      )}

      {/* Mobile off-canvas drawer */}
      <Sheet
        open={mobileDrawerOpen}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) onCloseMobile();
        }}
      >
        <SheetContent
          side="left"
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            if (suppressMobileCloseFocusRef.current) {
              suppressMobileCloseFocusRef.current = false;
              event.preventDefault();
              return;
            }
            const target = resolveFocusTarget([
              mobileOpenerRef.current,
              mobileReturnFocusTo,
            ]);
            if (target) {
              event.preventDefault();
              target.focus({ preventScroll: true });
            }
          }}
          className="w-64 p-0 lg:hidden"
        >
          <VisuallyHidden.Root>
            <SheetTitle>{t("sidebar.workspaces")}</SheetTitle>
          </VisuallyHidden.Root>
          {renderSidebarContent(false)}
        </SheetContent>
      </Sheet>
    </>
  );
}
