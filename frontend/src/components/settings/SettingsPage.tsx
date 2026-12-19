import { useEffect, useRef, useState, type Ref } from "react";
import {
  DEFAULT_LIST_DENSITY,
  DEFAULT_SMART_VIEW,
  DEFAULT_TASK_DETAILS_PLACEMENT,
  DEFAULT_TASK_DETAILS_WIDTH,
  type AppLocale,
  type ChangePasswordRequest,
  type DefaultSmartView,
  type ListDensity,
  type TaskDetailsPlacement,
  type TaskDetailsWidth,
  type ThemeMode,
  type ThemePalette,
  type UpdateProfileRequest,
  type UserDto,
  type WorkspaceSummaryDto,
} from "@contracts/api";
import {
  ArrowLeft,
  Bell,
  Building2,
  Info,
  Keyboard,
  Menu,
  Palette,
  PanelLeftOpen,
  SlidersHorizontal,
  User,
} from "lucide-react";
import type { TeamModalTab } from "@/components/modals/TeamSettingsModal";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import {
  readStoredDefaultView,
  readStoredDefaultViewOrNull,
  readStoredListDensity,
  readStoredListDensityOrNull,
  readStoredTaskDetailsPlacement,
  readStoredTaskDetailsPlacementOrNull,
  readStoredTaskDetailsWidth,
  readStoredTaskDetailsWidthOrNull,
  writeStoredDefaultView,
  writeStoredListDensity,
  writeStoredTaskDetailsPlacement,
  writeStoredTaskDetailsWidth,
} from "@/lib/preferences";
import { cn } from "@/lib/utils";
import type { SettingsSectionId } from "./settingsNav";
import { ProfileSection } from "./sections/ProfileSection";
import { AppearanceSection } from "./sections/AppearanceSection";
import { WorkspacePrefsSection } from "./sections/WorkspacePrefsSection";
import {
  NotificationsSection,
  type DesktopNotificationPermission,
} from "./sections/NotificationsSection";
import { ShortcutsSection } from "./sections/ShortcutsSection";
import { TeamsSection } from "./sections/TeamsSection";

export type { SettingsSectionId };

interface SettingsPageProps {
  taskDetailsPlacement?: TaskDetailsPlacement;
  taskDetailsWidth?: TaskDetailsWidth;
  sidebarCollapsedDesktop: boolean;
  onChangeTaskDetailsPlacement?: (placement: TaskDetailsPlacement) => void;
  onChangeTaskDetailsWidth?: (width: TaskDetailsWidth) => void;
  onChangeLocale: (locale: AppLocale) => void;
  onBack: () => void;
  onOpenMobileSidebar: () => void;
  onExpandDesktopSidebar: () => void;
  mobileMenuTriggerRef?: Ref<HTMLButtonElement>;
  expandSidebarTriggerRef?: Ref<HTMLButtonElement>;
  focusHeadingSeq?: number;
  restoreFocusOnUnmount?: boolean;
  // Enhanced Settings Center props (optional for graceful C6 standalone fallback)
  activeSection?: SettingsSectionId;
  onSelectSection?: (section: SettingsSectionId) => void;
  user?: UserDto;
  workspaces?: WorkspaceSummaryDto[];
  activeWorkspace?: WorkspaceSummaryDto;
  listDensity?: ListDensity;
  defaultView?: DefaultSmartView;
  desktopNotifEnabled?: boolean;
  desktopNotifSupported?: boolean;
  desktopNotifPermission?: DesktopNotificationPermission;
  completionSoundEnabled?: boolean;
  unreadNotifications?: number;
  onChangeThemeMode?: (mode: ThemeMode) => void;
  onChangeThemePalette?: (palette: ThemePalette) => void;
  onChangeLiquidGlass?: (enabled: boolean) => void;
  onChangeListDensity?: (density: ListDensity) => void;
  onChangeDefaultView?: (view: DefaultSmartView) => void;
  onUpdateProfile?: (patch: UpdateProfileRequest) => Promise<UserDto>;
  onChangePassword?: (body: ChangePasswordRequest) => Promise<void>;
  onUserUpdated?: (updatedUser: UserDto) => void;
  onLogout?: () => void;
  onToggleDesktopNotifications?: () => Promise<void>;
  onChangeCompletionSound?: (enabled: boolean) => void;
  onDesktopPermissionChange?: (permission: DesktopNotificationPermission) => void;
  onOpenNotifications?: () => void;
  onSelectWorkspace?: (workspaceId: string) => void;
  onOpenTeamModal?: (tab: TeamModalTab) => void;
}

interface NavItemDef {
  id: SettingsSectionId;
  icon: typeof User;
  group: "account" | "workspace";
}

const NAV_ITEMS: readonly NavItemDef[] = [
  { id: "profile", icon: User, group: "account" },
  { id: "appearance", icon: Palette, group: "account" },
  { id: "preferences", icon: SlidersHorizontal, group: "account" },
  { id: "notifications", icon: Bell, group: "account" },
  { id: "shortcuts", icon: Keyboard, group: "workspace" },
  { id: "workspaces", icon: Building2, group: "workspace" },
  { id: "about", icon: Info, group: "workspace" },
];

export function SettingsPage({
  taskDetailsPlacement,
  taskDetailsWidth,
  sidebarCollapsedDesktop,
  onChangeTaskDetailsPlacement,
  onChangeTaskDetailsWidth,
  onChangeLocale,
  onBack,
  onOpenMobileSidebar,
  onExpandDesktopSidebar,
  mobileMenuTriggerRef,
  expandSidebarTriggerRef,
  focusHeadingSeq = 0,
  restoreFocusOnUnmount = true,
  activeSection,
  onSelectSection,
  user,
  workspaces = [],
  activeWorkspace,
  listDensity,
  defaultView,
  desktopNotifEnabled = false,
  desktopNotifSupported = false,
  desktopNotifPermission = "unsupported",
  completionSoundEnabled,
  unreadNotifications = 0,
  onChangeThemeMode,
  onChangeThemePalette,
  onChangeLiquidGlass,
  onChangeListDensity,
  onChangeDefaultView,
  onUpdateProfile,
  onChangePassword,
  onUserUpdated,
  onLogout,
  onToggleDesktopNotifications,
  onChangeCompletionSound,
  onDesktopPermissionChange,
  onOpenNotifications,
  onSelectWorkspace,
  onOpenTeamModal,
}: SettingsPageProps) {
  const { t } = useI18n();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const activeNavRef = useRef<HTMLButtonElement>(null);
  const scrollTimer = useRef<number>(undefined);

  const [uncontrolledSection, setUncontrolledSection] =
    useState<SettingsSectionId>(() => (user ? "profile" : "appearance"));
  const [localPlacement, setLocalPlacement] = useState<TaskDetailsPlacement>(
    () =>
      onChangeTaskDetailsPlacement
        ? (taskDetailsPlacement ?? readStoredTaskDetailsPlacement())
        : (readStoredTaskDetailsPlacementOrNull() ??
          taskDetailsPlacement ??
          DEFAULT_TASK_DETAILS_PLACEMENT),
  );
  const [localWidth, setLocalWidth] = useState<TaskDetailsWidth>(() =>
    onChangeTaskDetailsWidth
      ? (taskDetailsWidth ?? readStoredTaskDetailsWidth())
      : (readStoredTaskDetailsWidthOrNull() ??
        taskDetailsWidth ??
        DEFAULT_TASK_DETAILS_WIDTH),
  );
  const [localDensity, setLocalDensity] = useState<ListDensity>(() =>
    onChangeListDensity
      ? (listDensity ?? readStoredListDensity())
      : (readStoredListDensityOrNull() ?? listDensity ?? DEFAULT_LIST_DENSITY),
  );
  const [localDefaultView, setLocalDefaultView] = useState<DefaultSmartView>(
    () =>
      onChangeDefaultView
        ? (defaultView ?? readStoredDefaultView())
        : (readStoredDefaultViewOrNull() ?? defaultView ?? DEFAULT_SMART_VIEW),
  );

  const effectivePlacement = onChangeTaskDetailsPlacement
    ? (taskDetailsPlacement ?? localPlacement)
    : localPlacement;
  const effectiveWidth = onChangeTaskDetailsWidth
    ? (taskDetailsWidth ?? localWidth)
    : localWidth;
  const effectiveDensity = onChangeListDensity
    ? (listDensity ?? localDensity)
    : localDensity;
  const effectiveDefaultView = onChangeDefaultView
    ? (defaultView ?? localDefaultView)
    : localDefaultView;

  const visibleNavItems = user
    ? NAV_ITEMS
    : NAV_ITEMS.filter((item) => item.id !== "profile");

  const resolvedSection: SettingsSectionId = (() => {
    const candidate = activeSection ?? uncontrolledSection;
    if (candidate === "profile" && !user) {
      return "appearance";
    }
    return candidate;
  })();

  const handleSelectSection = (section: SettingsSectionId) => {
    if (onSelectSection) {
      onSelectSection(section);
    } else {
      setUncontrolledSection(section);
    }
  };

  useEffect(() => {
    if (!restoreFocusOnUnmount) return;
    const opener = document.activeElement;
    return () => {
      if (
        opener instanceof HTMLElement &&
        opener.isConnected &&
        document.activeElement === document.body
      ) {
        opener.focus({ preventScroll: true });
      }
    };
  }, [restoreFocusOnUnmount]);

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, [focusHeadingSeq]);

  useEffect(() => {
    activeNavRef.current?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [resolvedSection, t]);

  useEffect(() => {
    return () => window.clearTimeout(scrollTimer.current);
  }, [resolvedSection]);

  const accountItems = visibleNavItems.filter((i) => i.group === "account");
  const workspaceItems = visibleNavItems.filter((i) => i.group === "workspace");

  const renderNavButton = (item: NavItemDef) => {
    const Icon = item.icon;
    const isActive = resolvedSection === item.id;
    return (
      <button
        key={item.id}
        ref={isActive ? activeNavRef : undefined}
        type="button"
        data-settings-nav={item.id}
        aria-current={isActive ? "page" : undefined}
        onClick={() => handleSelectSection(item.id)}
        className={cn(
          "flex shrink-0 items-center gap-2 rounded-lg px-3 py-1.5 text-[13px] whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50 max-md:min-h-11 md:w-full md:px-2.5",
          isActive
            ? "bg-active-surface font-medium text-foreground"
            : "text-text-secondary hover:bg-accent hover:text-foreground",
        )}
      >
        <Icon
          className={cn(
            "h-4 w-4 shrink-0",
            isActive ? "text-primary" : "text-muted-foreground",
          )}
        />
        <span>{t(`settings.nav.${item.id}`)}</span>
      </button>
    );
  };

  return (
    <main
      aria-labelledby="settings-heading"
      data-glass-canvas="root"
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background"
    >
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[auto_auto_minmax(0,1fr)] gap-3 px-4 pt-3 sm:px-8 md:ml-[max(0px,50%_-_36rem)] md:grid-cols-[13rem_minmax(0,1fr)] md:grid-rows-[auto_minmax(0,1fr)] md:gap-x-10 md:pt-6">
        <div className="flex min-w-0 items-center gap-2 md:col-span-2 lg:col-span-1 lg:block">
          <div className="flex min-w-0 flex-1 items-center gap-2 lg:px-2.5">
            <Button
              ref={mobileMenuTriggerRef}
              variant="ghost"
              size="icon"
              data-viewport-only="mobile"
              onClick={onOpenMobileSidebar}
              aria-label={t("header.openNavAria")}
              className="size-11 lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </Button>
            {sidebarCollapsedDesktop && (
              <Button
                ref={expandSidebarTriggerRef}
                variant="ghost"
                size="icon-sm"
                data-viewport-only="desktop"
                onClick={onExpandDesktopSidebar}
                aria-label={t("header.expandSidebar")}
                className="max-lg:hidden"
              >
                <PanelLeftOpen className="h-4 w-4" />
              </Button>
            )}
            <h1
              id="settings-heading"
              ref={headingRef}
              tabIndex={-1}
              className="text-lg leading-tight font-semibold tracking-tight text-foreground focus:outline-none"
            >
              {t("settings.title")}
            </h1>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={onBack}
            className="h-11 px-2 lg:mt-1 lg:h-7"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {t("settings.backToTasks")}
          </Button>
        </div>

        <nav
          aria-label={t("settings.navAria")}
          data-glass-surface="settings-nav"
          className="flex min-h-0 min-w-0 items-center gap-1 overflow-x-auto border-b border-border px-0.5 pt-0.5 pb-2 max-md:-mx-4 max-md:scroll-px-4 max-md:px-4 max-md:[mask-image:linear-gradient(to_right,transparent,black_1rem,black_calc(100%_-_1rem),transparent)] md:col-start-1 md:row-start-2 md:flex-col md:items-stretch md:gap-0.5 md:overflow-x-hidden md:overflow-y-auto md:border-b-0"
        >
          <span className="hidden px-2.5 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground md:block">
            {t("settings.group.account")}
          </span>
          {accountItems.map(renderNavButton)}

          <span className="hidden px-2.5 pt-5 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground md:block">
            {t("settings.group.workspace")}
          </span>
          {workspaceItems.map(renderNavButton)}
        </nav>

        <section
          key={resolvedSection}
          aria-label={t(`settings.nav.${resolvedSection}`)}
          tabIndex={0}
          data-settings-section={resolvedSection}
          data-glass-surface="settings-pane"
          onScroll={({ currentTarget }) => {
            currentTarget.dataset.scrolling = "true";
            window.clearTimeout(scrollTimer.current);
            scrollTimer.current = window.setTimeout(() => {
              delete currentTarget.dataset.scrolling;
            }, 800);
          }}
          className="-mr-4 -ml-1 min-h-0 min-w-0 overflow-y-auto pr-3 pb-12 pl-1.5 [scrollbar-gutter:stable] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring/50 *:max-w-3xl sm:-mr-8 sm:pr-5 md:col-start-2 md:row-start-2 lg:row-start-1 lg:row-end-3"
        >
          {resolvedSection === "profile" && user && (
            <ProfileSection
              user={user}
              activeWorkspace={activeWorkspace}
              onUpdateProfile={onUpdateProfile}
              onChangePassword={onChangePassword}
              onUserUpdated={onUserUpdated}
              onLogout={onLogout}
            />
          )}

          {resolvedSection === "appearance" && (
            <AppearanceSection
              onChangeLocale={onChangeLocale}
              onChangeThemeMode={onChangeThemeMode}
              onChangeThemePalette={onChangeThemePalette}
              onChangeLiquidGlass={onChangeLiquidGlass}
            />
          )}

          {resolvedSection === "preferences" && (
            <WorkspacePrefsSection
              taskDetailsPlacement={effectivePlacement}
              taskDetailsWidth={effectiveWidth}
              listDensity={effectiveDensity}
              defaultView={effectiveDefaultView}
              onChangeTaskDetailsPlacement={(next) => {
                if (onChangeTaskDetailsPlacement) {
                  onChangeTaskDetailsPlacement(next);
                } else {
                  setLocalPlacement(next);
                  writeStoredTaskDetailsPlacement(next);
                }
              }}
              onChangeTaskDetailsWidth={(next) => {
                if (onChangeTaskDetailsWidth) {
                  onChangeTaskDetailsWidth(next);
                } else {
                  setLocalWidth(next);
                  writeStoredTaskDetailsWidth(next);
                }
              }}
              onChangeListDensity={(next) => {
                if (onChangeListDensity) {
                  onChangeListDensity(next);
                } else {
                  setLocalDensity(next);
                  writeStoredListDensity(next);
                }
              }}
              onChangeDefaultView={(next) => {
                if (onChangeDefaultView) {
                  onChangeDefaultView(next);
                } else {
                  setLocalDefaultView(next);
                  writeStoredDefaultView(next);
                }
              }}
            />
          )}

          {resolvedSection === "notifications" && (
            <NotificationsSection
              desktopEnabled={desktopNotifEnabled}
              desktopSupported={desktopNotifSupported}
              desktopPermission={desktopNotifPermission}
              completionSoundEnabled={completionSoundEnabled}
              unreadNotifications={unreadNotifications}
              onToggleDesktop={onToggleDesktopNotifications}
              onChangeCompletionSound={onChangeCompletionSound}
              onDesktopPermissionChange={onDesktopPermissionChange}
              onOpenNotifications={onOpenNotifications}
            />
          )}

          {resolvedSection === "shortcuts" && <ShortcutsSection />}

          {resolvedSection === "about" && (
            <div className="space-y-5">
              <h2 className="text-lg font-semibold">{t("settings.nav.about")}</h2>
              <div className="flex flex-wrap items-center justify-between gap-3 border-y py-4">
                <span className="text-sm text-text-secondary">{t("admin.version")}</span>
                <span className="font-medium tabular-nums">v{import.meta.env.VITE_APP_VERSION}</span>
              </div>
            </div>
          )}

          {resolvedSection === "workspaces" && (
            <TeamsSection
              workspaces={workspaces}
              activeWorkspace={activeWorkspace}
              onSelectWorkspace={onSelectWorkspace}
              onOpenTeamModal={onOpenTeamModal}
            />
          )}
        </section>
      </div>
    </main>
  );
}
