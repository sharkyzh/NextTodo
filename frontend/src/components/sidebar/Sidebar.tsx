import { useEffect, useRef, useState, type RefObject } from "react";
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
import { useI18n } from "@/lib/i18n";
import { getSmartViewMeta, getWorkspaceRoleLabel } from "@/lib/taskMeta";
import { useTheme } from "@/lib/theme";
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
  const [wsDropdownOpen, setWsDropdownOpen] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [openProjectMenuId, setOpenProjectMenuId] = useState<string | null>(
    null,
  );
  const desktopDropdownRef = useRef<HTMLDivElement>(null);
  const mobileDropdownRef = useRef<HTMLDivElement>(null);

  const isAdmin = activeWorkspace.role === "admin";
  const activeProjects = projects.filter((p) => !p.isArchived);
  const archivedProjects = projects.filter((p) => p.isArchived);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      const inDesktop = desktopDropdownRef.current?.contains(target) ?? false;
      const inMobile = mobileDropdownRef.current?.contains(target) ?? false;
      if (!inDesktop && !inMobile) {
        setWsDropdownOpen(false);
      }
      setOpenProjectMenuId(null);
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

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

  const renderSidebarContent = (
    wsDropdownRef: RefObject<HTMLDivElement | null>,
  ) => (
    <aside className="flex h-full w-64 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] select-none">
      {/* Workspace switcher header */}
      <div className="relative px-3 pt-3 pb-2" ref={wsDropdownRef}>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setWsDropdownOpen((v) => !v)}
            className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
          >
            <div className="flex min-w-0 items-center gap-2">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[var(--accent)] text-xs font-semibold text-[var(--on-accent)]">
                {(Array.from(activeWorkspace.name.trim())[0] ?? "?").toUpperCase()}
              </span>
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-[var(--text-primary)]">
                  {activeWorkspace.name}
                </div>
              </div>
            </div>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
          </button>

          <button
            type="button"
            onClick={() => onOpenTeamModal("general")}
            title={t("sidebar.teamSettings")}
            aria-label={t("sidebar.teamSettings")}
            className="rounded-lg p-1.5 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <Settings className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onToggleCollapseDesktop}
            title={t("sidebar.collapse")}
            aria-label={t("sidebar.collapse")}
            className="hidden rounded-lg p-1.5 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] lg:inline-flex"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onCloseMobile}
            aria-label={t("sidebar.close")}
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {wsDropdownOpen && (
          <div className="animate-scale-in absolute left-3 right-3 top-12 z-40 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1.5 shadow-[var(--shadow-lg)]">
            <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {t("sidebar.workspaces")}
            </div>
            <div className="max-h-48 overflow-y-auto">
              {workspaces.map((ws) => {
                const selected = ws.id === activeWorkspace.id;
                const roleLabel = getWorkspaceRoleLabel(ws.role, locale);
                const memberCountLabel =
                  ws.memberCount === 1
                    ? t("sidebar.memberCountSingular", {
                        count: ws.memberCount,
                      })
                    : t("sidebar.memberCountPlural", { count: ws.memberCount });

                return (
                  <button
                    key={ws.id}
                    type="button"
                    onClick={() => {
                      onSelectWorkspace(ws.id);
                      setWsDropdownOpen(false);
                      onCloseMobile();
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors ${
                      selected
                        ? "bg-[var(--bg-active)] font-medium text-[var(--text-primary)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate">{ws.name}</div>
                      <div className="text-[10px] text-[var(--text-muted)]">
                        {roleLabel} · {memberCountLabel}
                      </div>
                    </div>
                    {selected && (
                      <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="my-1 border-t border-[var(--border-subtle)]" />

            <button
              type="button"
              onClick={() => {
                setWsDropdownOpen(false);
                onOpenTeamModal("create");
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t("sidebar.createTeam")}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setWsDropdownOpen(false);
                onOpenTeamModal("join");
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>{t("sidebar.joinByInviteCode")}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setWsDropdownOpen(false);
                onOpenTeamModal("members");
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <Users className="h-3.5 w-3.5" />
              <span>{t("sidebar.teamAndMembers")}</span>
            </button>
          </div>
        )}
      </div>

      {/* Global search trigger */}
      <div className="px-3 pb-2">
        <button
          type="button"
          onClick={onOpenCommandPalette}
          className="flex w-full items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-secondary)]"
        >
          <span className="flex items-center gap-2">
            <Search className="h-3.5 w-3.5" />
            <span>{t("sidebar.searchTasks")}</span>
          </span>
          <kbd className="rounded border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-1.5 py-0.5 font-sans text-[10px] font-medium text-[var(--text-muted)]">
            ⌘K
          </kbd>
        </button>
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
                className={`group flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-[13px] transition-colors ${
                  isSelected
                    ? "bg-[var(--bg-active)] font-medium text-[var(--text-primary)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon
                    className={`h-4 w-4 ${
                      isSelected
                        ? "text-[var(--accent)]"
                        : "text-[var(--text-muted)] group-hover:text-[var(--text-secondary)]"
                    }`}
                  />
                  <span>{meta.sidebarLabel}</span>
                </span>
                <span className="flex items-center gap-1.5 tabular-nums">
                  {overdueCount > 0 && (
                    <span
                      title={t("sidebar.overdueCount", { count: overdueCount })}
                      className="rounded-full bg-[var(--danger-soft)] px-1.5 py-0.25 text-[10px] font-semibold text-[var(--danger)]"
                    >
                      {overdueCount}
                    </span>
                  )}
                  {count !== null && count > 0 && (
                    <span className="text-xs text-[var(--text-muted)]">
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
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {t("sidebar.projects")}
            </span>
            {isAdmin && (
              <button
                type="button"
                onClick={onCreateProject}
                title={t("sidebar.newProject")}
                aria-label={t("sidebar.newProject")}
                className="rounded p-0.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {activeProjects.length === 0 ? (
            <p className="px-2.5 py-1 text-xs text-[var(--text-muted)]">
              {t("sidebar.noProjects")}
            </p>
          ) : (
            <div className="space-y-0.5">
              {activeProjects.map((project) => {
                const isSelected =
                  !settingsPageOpen &&
                  navigation.kind === "project" &&
                  navigation.projectId === project.id;
                const menuOpen = openProjectMenuId === project.id;

                return (
                  <div key={project.id} className="group relative flex items-center">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectNavigation({
                          kind: "project",
                          projectId: project.id,
                        });
                        onCloseMobile();
                      }}
                      className={`flex min-w-0 flex-1 items-center justify-between rounded-lg px-2.5 py-1.5 text-[13px] transition-colors ${
                        isSelected
                          ? "bg-[var(--bg-active)] font-medium text-[var(--text-primary)]"
                          : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                      }`}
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
                            className={`text-xs text-[var(--text-muted)] ${
                              isAdmin ? "group-hover:opacity-0" : ""
                            }`}
                          >
                            {project.openTaskCount}
                          </span>
                        )}
                      </span>
                    </button>

                    {isAdmin && (
                      <button
                        type="button"
                        aria-label={t("sidebar.projectOptionsAria", {
                          name: project.name,
                        })}
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpenProjectMenuId(menuOpen ? null : project.id);
                        }}
                        className={`absolute right-1.5 rounded p-1 text-[var(--text-muted)] transition-opacity hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] ${
                          menuOpen
                            ? "opacity-100"
                            : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus:opacity-100 max-lg:opacity-100"
                        }`}
                      >
                        <MoreHorizontal className="h-3.5 w-3.5" />
                      </button>
                    )}

                    {isAdmin && menuOpen && (
                      <div
                        onMouseDown={(e) => e.stopPropagation()}
                        className="animate-scale-in absolute right-1 top-8 z-40 w-36 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1 shadow-[var(--shadow-md)]"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setOpenProjectMenuId(null);
                            onEditProject(project);
                          }}
                          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                        >
                          <Pencil className="h-3 w-3" />
                          {t("common.edit")}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenProjectMenuId(null);
                            onToggleArchiveProject(project);
                          }}
                          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                        >
                          <Archive className="h-3 w-3" />
                          {t("sidebar.archive")}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenProjectMenuId(null);
                            onDeleteProject(project);
                          }}
                          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                        >
                          <Trash2 className="h-3 w-3" />
                          {t("common.delete")}
                        </button>
                      </div>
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
                className="flex w-full items-center gap-1.5 px-2.5 py-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-secondary)]"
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
                      className="flex items-center justify-between rounded-lg px-2.5 py-1 text-xs text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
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
                          className="ml-1 text-[10px] text-[var(--accent)] hover:underline"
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
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {t("sidebar.tags")}
            </span>
            {isAdmin && (
              <button
                type="button"
                onClick={onCreateTag}
                title={t("sidebar.newTag")}
                aria-label={t("sidebar.newTag")}
                className="rounded p-0.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {tags.length === 0 ? (
            <p className="px-2.5 py-1 text-xs text-[var(--text-muted)]">
              {t("sidebar.noTags")}
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5 px-2">
              {tags.map((tag) => {
                const active = selectedTagFilterId === tag.id;
                return (
                  <div
                    key={tag.id}
                    className={`group inline-flex items-center rounded-full border text-[11px] transition-colors ${
                      active
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onToggleTagFilter(tag.id);
                        onCloseMobile();
                      }}
                      className={`inline-flex items-center gap-1 py-0.5 pl-2 ${
                        isAdmin ? "pr-1" : "pr-2"
                      }`}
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
                          aria-label={t("sidebar.editTagAria", {
                            name: tag.name,
                          })}
                          onClick={() => onEditTag(tag)}
                          className="rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        >
                          <Pencil className="h-2.5 w-2.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={t("sidebar.deleteTagAria", {
                            name: tag.name,
                          })}
                          onClick={() => onDeleteTag(tag)}
                          className="rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--danger)]"
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Bottom utility bar */}
      <div className="border-t border-[var(--border-subtle)] px-3 py-2.5">
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-center gap-2">
            <Avatar
              name={user.displayName}
              color={user.avatarColor}
              size="sm"
            />
            <div className="min-w-0">
              <div className="truncate text-xs font-medium text-[var(--text-primary)]">
                {user.displayName}
              </div>
              <div className="truncate text-[10px] text-[var(--text-muted)]">
                {getWorkspaceRoleLabel(activeWorkspace.role, locale)}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onClick={onOpenNotifications}
              title={t("sidebar.notifications")}
              aria-label={t("sidebar.openNotificationsAria")}
              className="relative rounded-lg p-1.5 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <Bell className="h-4 w-4" />
              {unreadNotifications > 0 && (
                <span className="tabular-nums absolute right-0.5 top-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-[var(--danger)] px-1 text-[9px] font-semibold text-white">
                  {unreadNotifications > 9 ? "9+" : unreadNotifications}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={handleToggleLocale}
              title={switchLocaleLabel}
              aria-label={switchLocaleLabel}
              className="inline-flex items-center gap-0.5 rounded-lg px-1.5 py-1.5 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <Languages className="h-3.5 w-3.5 shrink-0" />
              <span>
                {locale === "zh-CN"
                  ? t("language.compactZh")
                  : t("language.compactEn")}
              </span>
            </button>

            <button
              type="button"
              onClick={cycleTheme}
              title={t("theme.clickToSwitch", { theme: themeLabel })}
              aria-label={t("theme.switchAria", { theme: themeLabel })}
              className="rounded-lg p-1.5 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <ThemeIcon className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              title={t("settings.title")}
              aria-label={t("settings.title")}
              aria-current={settingsPageOpen ? "page" : undefined}
              className={`rounded-lg p-1.5 transition-colors ${
                settingsPageOpen
                  ? "bg-[var(--bg-active)] text-[var(--accent)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              }`}
            >
              <SlidersHorizontal className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onLogout}
              title={t("app.signOut")}
              aria-label={t("app.signOut")}
              className="rounded-lg p-1.5 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--danger)]"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop collapsible sidebar */}
      {!isCollapsedDesktop && (
        <div className="hidden h-full shrink-0 lg:block">
          {renderSidebarContent(desktopDropdownRef)}
        </div>
      )}

      {/* Mobile off-canvas drawer */}
      {isOpenMobile && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-[1px]"
            onClick={onCloseMobile}
          />
          <div className="relative z-10 h-full">
            {renderSidebarContent(mobileDropdownRef)}
          </div>
        </div>
      )}
    </>
  );
}
