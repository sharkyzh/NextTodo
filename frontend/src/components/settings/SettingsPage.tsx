import { lazy, Suspense, useEffect, useRef, useState, type Ref } from "react";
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
  ArrowLeftRight,
  BookOpen,
  KeyRound,
  Bell,
  Building2,
  Info,
  Keyboard,
  Palette,
  SlidersHorizontal,
  User,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { AppHeader } from "@/components/AppShell";
import { useI18n } from "@/lib/i18n";
import { SettingsCard } from "./SettingsCard";
import { SettingsPane, settingsGridClass, settingsNavClass, settingsNavItemClass } from "./SettingsLayout";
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
import type { SettingsSectionId, TeamDestination } from "./settingsNav";
import { ProfileSection } from "./sections/ProfileSection";
import { AppearanceSection } from "./sections/AppearanceSection";
import type { SidebarPreferences } from "@/lib/useDesktopSidebar";
import { WorkspacePrefsSection } from "./sections/WorkspacePrefsSection";
import {
  NotificationsSection,
  type DesktopNotificationPermission,
} from "./sections/NotificationsSection";
import { ShortcutsSection } from "./sections/ShortcutsSection";
import { NotificationTabs } from "./sections/PushNotifications";
import { TeamsSection } from "./sections/TeamsSection";
import { McpSection } from "./sections/McpSection";
import { TaskTransferSection } from "./sections/TaskTransferSection";

export type { SettingsSectionId };

const Changelog = lazy(() => import("./sections/Changelog"));

interface SettingsPageProps {
  taskDetailsPlacement?: TaskDetailsPlacement;
  taskDetailsWidth?: TaskDetailsWidth;
  sidebarCollapsedDesktop: boolean;
  sidebarPreferences?: SidebarPreferences;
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
  onTasksImported?: () => void;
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
  onOpenTeam?: (destination: TeamDestination) => void;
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
  { id: "mcp", icon: KeyRound, group: "account" },
  { id: "shortcuts", icon: Keyboard, group: "workspace" },
  { id: "workspaces", icon: Building2, group: "workspace" },
  { id: "transfer", icon: ArrowLeftRight, group: "workspace" },
  { id: "about", icon: Info, group: "workspace" },
];

export function SettingsPage({
  taskDetailsPlacement,
  taskDetailsWidth,
  sidebarCollapsedDesktop,
  sidebarPreferences,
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
  onTasksImported,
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
  onOpenTeam,
}: SettingsPageProps) {
  const { t } = useI18n();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const activeNavRef = useRef<HTMLButtonElement>(null);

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

  const visibleNavItems = NAV_ITEMS.filter(({ id }) => {
    if (id === "transfer") return !!user && !!activeWorkspace;
    return !!user || (id !== "profile" && id !== "mcp");
  });

  const resolvedSection: SettingsSectionId = (() => {
    const candidate = activeSection ?? uncontrolledSection;
    if (!visibleNavItems.some(({ id }) => id === candidate)) {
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
        className={settingsNavItemClass(isActive)}
      >
        <Icon aria-hidden="true" className={cn("hidden size-4 shrink-0 md:block", isActive && "text-primary")} />
        <span>{t(`settings.nav.${item.id}`)}</span>
      </button>
    );
  };

  return (
    <main
      aria-label={t("settings.title")}
      data-glass-canvas="root"
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background"
    >
      <AppHeader
        title={t("settings.title")}
        description={t("settings.description")}
        headingRef={headingRef}
        sidebarCollapsedDesktop={sidebarCollapsedDesktop}
        onExpandDesktopSidebar={onExpandDesktopSidebar}
        onOpenMobileSidebar={onOpenMobileSidebar}
        mobileMenuTriggerRef={mobileMenuTriggerRef}
        expandSidebarTriggerRef={expandSidebarTriggerRef}
        actions={
          <Button
            variant="ghost"
            size="sm"
            onClick={onBack}
            aria-label={t("settings.backToTasks")}
            title={t("settings.backToTasks")}
            className="h-9 text-[13px] max-md:size-11 max-md:p-0"
          >
            <ArrowLeft className="size-3.5" />
            <span className="hidden md:inline">{t("settings.backToTasks")}</span>
          </Button>
        }
      />

      <div className={settingsGridClass}>
        <nav
          aria-label={t("settings.navAria")}
          data-glass-surface="settings-nav"
          className={settingsNavClass}
        >
          <span className="hidden px-3 pt-1 pb-1 text-xs font-medium text-text-secondary md:block">
            {t("settings.group.account")}
          </span>
          {accountItems.map(renderNavButton)}

          <span className="mt-2 hidden border-t border-border px-3 pt-4 pb-1 text-xs font-medium text-text-secondary md:block">
            {t("settings.group.workspace")}
          </span>
          {workspaceItems.map(renderNavButton)}
        </nav>

        <SettingsPane section={resolvedSection} label={t(`settings.nav.${resolvedSection}`)}>
          {resolvedSection === "profile" && user && (
            <ProfileSection
              key={user.id}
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
              grouped
              sidebarPreferences={sidebarPreferences}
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
            <NotificationTabs key={`${user?.id}:${activeWorkspace?.id}:${activeWorkspace?.role}`} workspace={activeWorkspace}>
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
            </NotificationTabs>
          )}

          {resolvedSection === "mcp" && user && <McpSection key={user.id} workspaces={workspaces} />}
          {resolvedSection === "shortcuts" && <ShortcutsSection />}
          {resolvedSection === "transfer" && user && activeWorkspace && (
            <TaskTransferSection key={`${user.id}:${activeWorkspace.id}`}
              workspace={activeWorkspace} onImported={onTasksImported} />
          )}

          {resolvedSection === "about" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold">{t("settings.nav.about")}</h2>
                <Button asChild variant="outline" size="md" className="max-lg:h-11 pointer-coarse:h-11">
                  <a href="/help/" target="_blank" rel="noopener noreferrer"><BookOpen />{t("help.title")}</a>
                </Button>
              </div>
              <SettingsCard className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-sm text-text-secondary">{t("admin.version")}</span>
                <span className="font-medium tabular-nums">v{import.meta.env.VITE_APP_VERSION}</span>
              </SettingsCard>
              <Suspense fallback={null}>
                <Changelog />
              </Suspense>
            </div>
          )}

          {resolvedSection === "workspaces" && (
            <TeamsSection
              workspaces={workspaces}
              activeWorkspace={activeWorkspace}
              onSelectWorkspace={onSelectWorkspace}
              onOpenTeam={onOpenTeam}
            />
          )}
        </SettingsPane>
      </div>
    </main>
  );
}
