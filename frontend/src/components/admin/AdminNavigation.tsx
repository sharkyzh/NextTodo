import { useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowLeft,
  Building2,
  ChevronDown,
  ClipboardCheck,
  Download,
  History,
  LayoutDashboard,
  LogOut,
  Monitor,
  Moon,
  Search,
  Settings2,
  ShieldCheck,
  Sun,
  Users,
  X,
} from "lucide-react";
import type {
  AdminSnapshot,
  AdminUser,
  UpdateUserPreferencesRequest,
  UserDto,
  WorkspaceSummaryDto,
} from "@contracts/api";
import { AppSidebar, SidebarToggle, sidebarItemClass } from "@/components/AppShell";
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
import { Input } from "@/components/ui/input";
import { isFocusableLiveElement } from "@/lib/focusRestore";
import { useI18n } from "@/lib/i18n";
import { isTypingTarget } from "@/lib/taskMeta";
import { getNextThemeMode, useOptionalTheme } from "@/lib/theme";
import { useIsDesktop } from "@/lib/useMediaQuery";
import { cn } from "@/lib/utils";
import { ConfirmDialog, type AdminNavigateOptions } from "./AdminControls";
import { isUnmodifiedPrimaryClick, type Section } from "./adminRoutes";

export type { Section };

const CORE_SECTIONS: readonly { key: Section; icon: typeof LayoutDashboard }[] = [
  { key: "overview", icon: LayoutDashboard },
  { key: "review", icon: ClipboardCheck },
  { key: "users", icon: Users },
  { key: "teams", icon: Building2 },
];

const SYSTEM_SECTIONS: readonly { key: Section; icon: typeof Settings2 }[] = [
  { key: "settings", icon: Settings2 },
  { key: "diagnostics", icon: Activity },
  { key: "updates", icon: Download },
  { key: "logs", icon: History },
];

const QUICK_SEARCH_LIMIT = 6;

export interface AdminAccount {
  user: UserDto;
  workspaces: WorkspaceSummaryDto[];
  onSelectWorkspace: (id: string) => void;
  onLogout: () => void;
}

interface AdminNavigationProps extends AdminAccount {
  section: Section;
  current?: AdminUser;
  canViewSettings: boolean;
  data?: AdminSnapshot;
  pending: number;
  busy: boolean;
  isDirty?: boolean;
  collapsed: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onCollapse: () => void;
  onNavigate: (
    section: Section,
    id?: string,
    options?: AdminNavigateOptions,
    onExecuted?: () => void,
  ) => void;
  onExitAdmin: () => void;
  onGuardAction: (action: () => void) => void;
  onUpdatePreferences?: (patch: UpdateUserPreferencesRequest) => void;
}

export function AdminNavigation({
  user,
  workspaces,
  onSelectWorkspace,
  onLogout,
  section,
  current,
  canViewSettings,
  data,
  pending,
  busy,
  isDirty = false,
  collapsed,
  mobileOpen,
  onCloseMobile,
  onCollapse,
  onNavigate,
  onExitAdmin,
  onGuardAction,
  onUpdatePreferences,
}: AdminNavigationProps) {
  const { t } = useI18n();
  const isDesktop = useIsDesktop();
  const themeCtx = useOptionalTheme();
  const ThemeModeIcon =
    themeCtx?.theme === "dark"
      ? Moon
      : themeCtx?.theme === "light"
        ? Sun
        : Monitor;
  const [query, setQuery] = useState("");
  const [signOutConfirmOpen, setSignOutConfirmOpen] = useState(false);
  const desktopSearchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        !isDesktop ||
        !data ||
        collapsed ||
        event.isComposing ||
        event.keyCode === 229 ||
        event.key !== "/" ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        isTypingTarget(event.target)
      ) {
        return;
      }
      if (
        document.querySelector(
          [
            '[role="dialog"]',
            '[role="alertdialog"]',
            '[role="menu"]',
            '[role="listbox"]',
            '[data-slot="popover-content"][data-state="open"]',
            '[data-slot="select-content"][data-state="open"]',
            '[data-slot="dropdown-menu-content"][data-state="open"]',
            '[data-slot="sheet-content"][data-state="open"]',
          ].join(", "),
        )
      ) {
        return;
      }
      const input = desktopSearchRef.current;
      if (!isFocusableLiveElement(input)) return;
      event.preventDefault();
      input.focus();
      input.select();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [data, collapsed, isDesktop]);
  const term = query.trim().toLowerCase();
  const matchedUsers = term
    ? data?.users.filter((item) =>
        `${item.displayName} ${item.email}`.toLowerCase().includes(term),
      ) ?? []
    : [];
  const matchedTeams = term
    ? data?.teams.filter((item) => item.name.toLowerCase().includes(term)) ?? []
    : [];

  const usedBytes = data ? data.teams.reduce((sum, item) => sum + item.bytes, 0) : 0;
  const storageWarning = data
    ? data.settings.totalMb === 0
      ? usedBytes > 0
      : data.settings.totalMb > 0 &&
        (100 * usedBytes) / (data.settings.totalMb * 1_000_000) >= data.settings.warningPercent
    : false;
  const diagnosticsUnhealthy = Boolean(data && !data.diagnostics.healthy);
  const diagnosticsAttention = Boolean(
    data && (!data.diagnostics.healthy || data.settings.maintenance || storageWarning),
  );

  function handleNavigate(key: Section, id?: string, options?: AdminNavigateOptions) {
    if (busy) return;
    onCloseMobile();
    onNavigate(key, id, options, () => setQuery(""));
  }

  function renderNavButton(key: Section, Icon: typeof LayoutDashboard) {
    if (key === "settings" && !canViewSettings) return null;
    if (key === "updates" && current?.role !== "root") return null;
    return (
      <button
        key={key}
        type="button"
        aria-current={key === section ? "page" : undefined}
        disabled={busy}
        className={sidebarItemClass + " max-lg:min-h-11"}
        onClick={() => handleNavigate(key)}
      >
        <Icon
          className="size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-text-secondary group-aria-[current=page]:text-primary"
          aria-hidden="true"
        />
        <span className="truncate">{t(`admin.${key}`)}</span>
        {key === "review" && pending > 0 && (
          <Badge variant="brand" className="ml-auto text-xs tabular-nums">
            {pending}
          </Badge>
        )}
        {key === "diagnostics" && diagnosticsAttention && (
          <span
            aria-hidden="true"
            className={cn(
              "ml-auto size-2 shrink-0 rounded-full",
              diagnosticsUnhealthy ? "bg-destructive" : "bg-warning",
            )}
          />
        )}
      </button>
    );
  }

  return (
    <>
    <AppSidebar
      title={t("admin.title")}
      isCollapsedDesktop={collapsed}
      isOpenMobile={mobileOpen}
      onCloseMobile={onCloseMobile}
    >
      {(isDesktop) => (
        <>
          <div className="flex items-center gap-1 px-3 pt-3 pb-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-2 rounded-lg py-1.5 pr-1 pl-2 text-sm font-semibold hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  <span className="grid size-6 place-items-center rounded-md bg-primary text-primary-foreground">
                    <ShieldCheck className="size-4" aria-hidden="true" />
                  </span>
                  <span className="truncate">{t("admin.title")}</span>
                  <ChevronDown className="ml-auto size-3.5 text-muted-foreground" aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-56">
                {workspaces.length > 0 && (
                  <>
                    <DropdownMenuLabel>{t("sidebar.workspaces")}</DropdownMenuLabel>
                    <div className="max-h-56 overflow-auto">
                      {workspaces.map((item) => (
                        <DropdownMenuItem asChild key={item.id}>
                          <a
                            href="/"
                            onClick={(event) => {
                              if (!isUnmodifiedPrimaryClick(event)) return;
                              event.preventDefault();
                              onCloseMobile();
                              onGuardAction(() => {
                                onSelectWorkspace(item.id);
                                onExitAdmin();
                              });
                            }}
                          >
                            <Building2 className="size-4" aria-hidden="true" />
                            <span className="truncate">{item.name}</span>
                          </a>
                        </DropdownMenuItem>
                      ))}
                    </div>
                    <DropdownMenuSeparator />
                  </>
                )}
                <DropdownMenuItem asChild>
                  <a
                    href="/"
                    onClick={(event) => {
                      if (!isUnmodifiedPrimaryClick(event)) return;
                      event.preventDefault();
                      onCloseMobile();
                      onGuardAction(onExitAdmin);
                    }}
                  >
                    <ArrowLeft className="size-4" aria-hidden="true" />
                    {t("admin.back")}
                  </a>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <SidebarToggle
              isDesktop={isDesktop}
              onToggleCollapseDesktop={onCollapse}
              onCloseMobile={onCloseMobile}
            />
          </div>

          <div hidden={!data} className="relative mx-3 mb-3">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              ref={isDesktop ? desktopSearchRef : undefined}
              type="search"
              className={cn("h-8 bg-card/80 pl-8 text-xs max-lg:h-11", query ? "pr-8" : "lg:pr-8")}
              placeholder={t("admin.quickSearch")}
              aria-label={t("admin.quickSearch")}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            {query ? (
              <button
                type="button"
                aria-label={t("common.clear")}
                onClick={() => setQuery("")}
                className="absolute top-1/2 right-1.5 grid size-6 -translate-y-1/2 place-items-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            ) : (
              isDesktop && (
                <kbd
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 right-2 hidden -translate-y-1/2 rounded border border-border bg-muted px-1.5 py-0.5 font-sans text-[10px] font-medium text-muted-foreground lg:inline-block"
                >
                  /
                </kbd>
              )
            )}
          </div>

          <nav
            data-sidebar-nav={term ? undefined : ""}
            aria-label={t("admin.title")}
            className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-3 pb-3"
          >
            {!data ? null : term ? (
              <div className="space-y-3">
                {matchedUsers.length > 0 && (
                  <div className="space-y-0.5">
                    <p className="px-2.5 py-1 text-[11px] font-semibold tracking-wide text-muted-foreground">
                      {t("admin.users")}
                    </p>
                    {matchedUsers.slice(0, QUICK_SEARCH_LIMIT).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        disabled={busy}
                        className={sidebarItemClass}
                        onClick={() => handleNavigate("users", item.id)}
                      >
                        <Avatar
                          name={item.displayName}
                          color={item.avatarColor || "var(--primary)"}
                          className={item.avatarColor ? undefined : "text-primary-foreground"}
                          size="xs"
                          singleInitial
                          aria-hidden="true"
                        />
                        <span className="min-w-0 truncate">
                          {item.displayName}
                          <small className="block truncate text-[11px] text-muted-foreground">
                            {item.email}
                          </small>
                        </span>
                      </button>
                    ))}
                    {matchedUsers.length > QUICK_SEARCH_LIMIT && (
                      <button
                        type="button"
                        disabled={busy}
                        className="w-full rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-primary hover:bg-accent"
                        onClick={() => handleNavigate("users", "", { query: query.trim() })}
                      >
                        {t("admin.moreResults", {
                          count: matchedUsers.length - QUICK_SEARCH_LIMIT,
                        })}
                      </button>
                    )}
                  </div>
                )}

                {matchedTeams.length > 0 && (
                  <div className="space-y-0.5">
                    <p className="px-2.5 py-1 text-[11px] font-semibold tracking-wide text-muted-foreground">
                      {t("admin.teams")}
                    </p>
                    {matchedTeams.slice(0, QUICK_SEARCH_LIMIT).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        disabled={busy}
                        className={sidebarItemClass}
                        onClick={() => handleNavigate("teams", item.id)}
                      >
                        <Building2 className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <span className="truncate">{item.name}</span>
                      </button>
                    ))}
                    {matchedTeams.length > QUICK_SEARCH_LIMIT && (
                      <button
                        type="button"
                        disabled={busy}
                        className="w-full rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-primary hover:bg-accent"
                        onClick={() => handleNavigate("teams", "", { query: query.trim() })}
                      >
                        {t("admin.moreResults", {
                          count: matchedTeams.length - QUICK_SEARCH_LIMIT,
                        })}
                      </button>
                    )}
                  </div>
                )}

                {!matchedUsers.length && !matchedTeams.length && (
                  <p role="status" className="p-3 text-xs text-muted-foreground">
                    {t("admin.none")}
                  </p>
                )}
              </div>
            ) : (
              <>
                <div className="space-y-0.5">
                  <p className="px-2.5 pt-1 pb-1 text-[11px] font-semibold tracking-wide text-muted-foreground">
                    {t("admin.navGroupCore")}
                  </p>
                  {CORE_SECTIONS.map(({ key, icon }) => renderNavButton(key, icon))}
                </div>
                <div className="mt-3 space-y-0.5 border-t border-border pt-3">
                  <p className="px-2.5 pt-0.5 pb-1 text-[11px] font-semibold tracking-wide text-muted-foreground">
                    {t("admin.navGroupSystem")}
                  </p>
                  {SYSTEM_SECTIONS.map(({ key, icon }) => renderNavButton(key, icon))}
                </div>
              </>
            )}
          </nav>

          <div className="flex items-center gap-2.5 border-t border-border px-4 py-3">
            <Avatar
              name={user.displayName}
              color={user.avatarColor || "var(--primary)"}
              className={user.avatarColor ? undefined : "text-primary-foreground"}
              size="md"
              singleInitial
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{user.displayName}</p>
              {current && (
                <p className="truncate text-xs text-muted-foreground">
                  {t(`admin.role.${current.role}`)}
                </p>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              {themeCtx && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="text-text-secondary hover:text-foreground max-lg:size-11"
                  aria-label={t("theme.switchAria", { theme: t(`theme.${themeCtx.theme}`) })}
                  title={t("theme.clickToSwitch", { theme: t(`theme.${themeCtx.theme}`) })}
                  onClick={() => {
                    const nextMode = getNextThemeMode(themeCtx.theme);
                    if (onUpdatePreferences) {
                      onUpdatePreferences({ themeMode: nextMode });
                    } else {
                      themeCtx.cycleTheme();
                    }
                  }}
                >
                  <ThemeModeIcon className="size-4" aria-hidden="true" />
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-text-secondary hover:text-foreground max-lg:size-11"
                aria-label={t("app.signOut")}
                title={t("app.signOut")}
                onClick={() => {
                  if (isDirty) {
                    onGuardAction(onLogout);
                  } else {
                    setSignOutConfirmOpen(true);
                  }
                }}
              >
                <LogOut className="size-4" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </>
      )}
    </AppSidebar>
    <ConfirmDialog
      open={signOutConfirmOpen}
      onOpenChange={setSignOutConfirmOpen}
      title={t("app.signOut")}
      description={t("admin.signOutConfirmDesc")}
      confirmLabel={t("app.signOut")}
      danger
      onConfirm={() => {
        onLogout();
      }}
    />
    </>
  );
}
