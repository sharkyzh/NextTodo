import { SiteNotice } from "@/components/admin/SiteAccess";
import {
  pushHistoryState,
  replaceHistoryState,
} from "@/components/admin/adminRoutes";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import type {
  AppLocale,
  ChangePasswordRequest,
  CreateTaskRequest,
  DefaultSmartView,
  ListDensity,
  NotificationDto,
  ProjectDto,
  ReorderTasksRequest,
  SmartView,
  TagDto,
  TaskDetailsPlacement,
  TaskDetailsWidth,
  TaskDto,
  TaskQueryParams,
  ThemeMode,
  ThemePalette,
  UpdateProfileRequest,
  UpdateTaskRequest,
  UpdateUserPreferencesRequest,
  UserDto,
  WorkspaceMemberDto,
  WorkspaceSummaryCountsDto,
  WorkspaceSummaryDto,
} from "@contracts/api";
import { AlertCircle, RefreshCw, Search } from "lucide-react";
import { api } from "@/api/endpoints";
import { ApiError, apiRequest, getErrorMessage, isAbortError } from "@/api/client";
import { filterTasks, hasRules } from "@/lib/taskRules";
import type { ViewStorage } from "@/components/tasks/SavedTaskViewDialog";
import { WorkspaceTools } from "@/components/tasks/WorkspaceTools";
import { fromDateInputEndOfDay, toDateInputValue } from "@/lib/dates";
import { formatNotificationContent, useI18n } from "@/lib/i18n";
import {
  isFocusableLiveElement,
  queryLiveSidebarTrigger,
  resolveFocusTarget,
  restoreFocusIfLost,
} from "@/lib/focusRestore";
import {
  getNextThemeMode,
  useTheme,
} from "@/lib/theme";
import {
  normalizeDefaultSmartView,
  normalizeListDensity,
  normalizeTaskDetailsPlacement,
  normalizeTaskDetailsWidth,
  readStoredDefaultView,
  readStoredListDensity,
  readStoredTaskDetailsPlacement,
  readStoredTaskDetailsWidth,
  writeStoredDefaultView,
  writeStoredListDensity,
  writeStoredTaskDetailsPlacement,
  writeStoredTaskDetailsWidth,
} from "@/lib/preferences";
import { isTypingTarget } from "@/lib/taskMeta";
import { getTaskCalendarRange, moveTaskDeadline, type TaskCalendarMode } from "@/lib/taskCalendar";
import {
  ALL_TASKS_SCOPE,
  MY_TASKS_VIEW_ID,
  isSavedTaskView,
  readSavedTaskViews,
  savedTaskViewsKey,
  type SavedTaskView,
  type SavedTaskViewPresentation,
} from "@/lib/savedTaskViews";
import { AppMain, AppShell } from "@/components/AppShell";
import { useIsDesktop } from "@/lib/useMediaQuery";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/ToastProvider";
import {
  Sidebar,
  type NavigationSelection,
} from "@/components/sidebar/Sidebar";
import {
  EMPTY_TASK_FILTERS,
  WorkspaceHeader,
  type DisplayMode,
  type TaskFilters,
} from "@/components/tasks/WorkspaceHeader";
import { QuickAddBar } from "@/components/tasks/QuickAddBar";
import { TaskListView } from "@/components/tasks/TaskListView";
import { TaskCalendarView } from "@/components/tasks/TaskCalendarView";
import { SavedTaskViewDialog } from "@/components/tasks/SavedTaskViewDialog";
import { KanbanBoardView } from "@/components/tasks/KanbanBoardView";
import { TaskInspector } from "@/components/tasks/TaskInspector";
import { SettingsPage } from "@/components/settings/SettingsPage";
import { readLiveDesktopNotificationPermission } from "@/components/settings/sections/NotificationsSection";
import {
  getSettingsHash,
  parseSettingsHash,
  type SettingsSectionId,
} from "@/components/settings/settingsNav";
import {
  TeamSettingsModal,
  type TeamModalTab,
} from "@/components/modals/TeamSettingsModal";
import { ProjectModal } from "@/components/modals/ProjectModal";
import { TagModal } from "@/components/modals/TagModal";
import { CommandPalette } from "@/components/overlays/CommandPalette";
import { NotificationCenter } from "@/components/overlays/NotificationCenter";

const DESKTOP_NOTIF_KEY = "nexttodo_desktop_notifications";
const COMPLETION_SOUND_KEY = "nexttodo_task_completion_sound";

let taskCompletionAudio: AudioContext | undefined;

function prepareTaskCompletionSound(
  enabled: RefObject<boolean>,
): (() => void) | undefined {
  if (!enabled.current || typeof AudioContext === "undefined") return;

  try {
    const audio = (taskCompletionAudio ??= new AudioContext());
    // Resume during the user interaction, before waiting for the task save.
    const ready =
      audio.state === "running"
        ? Promise.resolve(true)
        : audio.resume().then(() => true, () => false);

    return () => {
      void ready
        .then((canPlay) => {
          if (!enabled.current || !canPlay || audio.state !== "running") return;

          const start = audio.currentTime;
          const notes = [[660, 0], [880, 0.09]];
          for (const [frequency, offset] of notes) {
            const noteStart = start + offset;
            const noteEnd = noteStart + 0.16;
            const tone = audio.createOscillator();
            const volume = audio.createGain();
            tone.frequency.value = frequency;
            volume.gain.setValueAtTime(0, noteStart);
            volume.gain.linearRampToValueAtTime(0.08, noteStart + 0.015);
            volume.gain.linearRampToValueAtTime(0, noteEnd);
            tone.connect(volume).connect(audio.destination);
            tone.onended = () => {
              tone.disconnect();
              volume.disconnect();
            };
            tone.start(noteStart);
            tone.stop(noteEnd);
          }
        })
        .catch(() => {
          // Audio playback is optional and must not affect the saved task.
        });
    };
  } catch {
    return undefined;
  }
}

function readStoredDisplayMode(storageKey: string): DisplayMode {
  try {
    return window.localStorage.getItem(storageKey) === "board" ? "board" : "list";
  } catch {
    return "list";
  }
}

export function reconcileMembersWithCurrentUser(
  members: WorkspaceMemberDto[],
  currentUser: Pick<UserDto, "id" | "displayName" | "avatarColor">,
): WorkspaceMemberDto[] {
  let changed = false;
  const next = members.map((member) => {
    if (
      member.userId === currentUser.id &&
      (member.displayName !== currentUser.displayName ||
        member.avatarColor !== currentUser.avatarColor)
    ) {
      changed = true;
      return {
        ...member,
        displayName: currentUser.displayName,
        avatarColor: currentUser.avatarColor,
      };
    }
    return member;
  });
  return changed ? next : members;
}

export function reconcileTaskWithCurrentUser(
  task: TaskDto,
  currentUser: Pick<UserDto, "id" | "displayName" | "avatarColor">,
): TaskDto {
  if (
    !task.assignee ||
    task.assignee.userId !== currentUser.id ||
    (task.assignee.displayName === currentUser.displayName &&
      task.assignee.avatarColor === currentUser.avatarColor)
  ) {
    return task;
  }
  return {
    ...task,
    assignee: {
      ...task.assignee,
      displayName: currentUser.displayName,
      avatarColor: currentUser.avatarColor,
    },
  };
}

function isConnectedUnstyledVisible(el: HTMLElement): boolean {
  if (el === document.body || el === document.documentElement) return false;
  if (!el.isConnected) return false;
  if (
    el.hasAttribute("disabled") ||
    el.getAttribute("aria-disabled") === "true"
  ) {
    return false;
  }
  let cur: HTMLElement | null = el;
  while (cur && cur !== document.documentElement) {
    if (
      cur.hasAttribute("hidden") ||
      cur.hasAttribute("inert") ||
      (cur.getAttribute("aria-hidden") === "true" &&
        !cur.hasAttribute("data-aria-hidden"))
    ) {
      return false;
    }
    if (
      typeof window !== "undefined" &&
      typeof window.getComputedStyle === "function"
    ) {
      const style = window.getComputedStyle(cur);
      if (style.display === "none" || style.visibility === "hidden") {
        return false;
      }
    }
    cur = cur.parentElement;
  }
  return true;
}

interface WorkspaceShellProps {
  user: UserDto;
  workspaces: WorkspaceSummaryDto[];
  activeWorkspace: WorkspaceSummaryDto;
  onSelectWorkspace: (workspaceId: string) => void;
  onWorkspaceUpdated: (ws: WorkspaceSummaryDto) => void;
  onWorkspaceCreatedOrJoined: (ws: WorkspaceSummaryDto) => void;
  onLeftWorkspace: (leftWorkspaceId: string) => void;
  onRefreshWorkspaces?: () => Promise<void>;
  onChangeLocale?: (nextLocale: AppLocale) => void;
  onToggleLocale?: () => void;
  onUpdatePreferences?: (
    patch: UpdateUserPreferencesRequest,
  ) => boolean | void;
  onToggleLiquidGlass?: () => void;
  onCycleTheme?: () => void;
  onUpdateProfile?: (patch: UpdateProfileRequest) => Promise<UserDto>;
  onChangePassword?: (body: ChangePasswordRequest) => Promise<void>;
  onUserUpdated?: (updatedUser: UserDto) => void;
  onLogout: () => void;
}

export function WorkspaceShell({
  user,
  workspaces,
  activeWorkspace,
  onSelectWorkspace,
  onWorkspaceUpdated,
  onWorkspaceCreatedOrJoined,
  onLeftWorkspace,
  onRefreshWorkspaces,
  onChangeLocale,
  onToggleLocale,
  onUpdatePreferences,
  onToggleLiquidGlass,
  onCycleTheme,
  onUpdateProfile,
  onChangePassword,
  onUserUpdated,
  onLogout,
}: WorkspaceShellProps) {
  const { locale, setLocale, toggleLocale, t } = useI18n();
  const { theme, liquidGlassEnabled, setTheme, cycleTheme, setPalette, setLiquidGlass } =
    useTheme();
  const { pushToast } = useToast();
  const isDesktopViewport = useIsDesktop();
  const isDesktopViewportRef = useRef(isDesktopViewport);
  isDesktopViewportRef.current = isDesktopViewport;

  const [standaloneUser, setStandaloneUser] = useState<UserDto>(user);
  const standaloneProfileFieldSeqRef = useRef({
    displayName: 0,
    avatarColor: 0,
  });
  const standaloneProfileConfirmedSeqRef = useRef({
    displayName: 0,
    avatarColor: 0,
  });
  useEffect(() => {
    setStandaloneUser(user);
  }, [user]);
  useEffect(() => {
    standaloneProfileFieldSeqRef.current = { displayName: 0, avatarColor: 0 };
    standaloneProfileConfirmedSeqRef.current = {
      displayName: 0,
      avatarColor: 0,
    };
  }, [user.id]);
  const effectiveUser =
    onUserUpdated || onUpdateProfile ? user : standaloneUser;
  const userRef = useRef<UserDto>(effectiveUser);
  userRef.current = effectiveUser;

  const tRef = useRef(t);
  tRef.current = t;

  const handleLocaleChange = useCallback(
    (nextLocale: AppLocale) => {
      if (onChangeLocale) {
        onChangeLocale(nextLocale);
      } else if (onUpdatePreferences) {
        onUpdatePreferences({ locale: nextLocale });
      } else {
        setLocale(nextLocale);
      }
    },
    [onChangeLocale, onUpdatePreferences, setLocale],
  );

  const handleLocaleToggle = useCallback(() => {
    if (onToggleLocale) {
      onToggleLocale();
    } else if (onChangeLocale) {
      onChangeLocale(locale === "zh-CN" ? "en" : "zh-CN");
    } else if (onUpdatePreferences) {
      onUpdatePreferences({ locale: locale === "zh-CN" ? "en" : "zh-CN" });
    } else {
      toggleLocale();
    }
  }, [onToggleLocale, onChangeLocale, onUpdatePreferences, locale, toggleLocale]);

  const handleThemeModeChange = useCallback(
    (nextMode: ThemeMode) => {
      if (onUpdatePreferences) {
        onUpdatePreferences({ themeMode: nextMode });
      } else {
        setTheme(nextMode);
      }
    },
    [onUpdatePreferences, setTheme],
  );

  const handleThemePaletteChange = useCallback(
    (nextPalette: ThemePalette) => {
      if (onUpdatePreferences) {
        onUpdatePreferences({ themePalette: nextPalette });
      } else {
        setPalette(nextPalette);
      }
    },
    [onUpdatePreferences, setPalette],
  );

  const handleLiquidGlassChange = useCallback(
    (enabled: boolean) => {
      if (onUpdatePreferences) {
        onUpdatePreferences({ liquidGlassEnabled: enabled });
      } else {
        setLiquidGlass(enabled);
      }
    },
    [onUpdatePreferences, setLiquidGlass],
  );

  const handleToggleLiquidGlass = useCallback(() => {
    if (onToggleLiquidGlass) {
      onToggleLiquidGlass();
    } else {
      handleLiquidGlassChange(!liquidGlassEnabled);
    }
  }, [onToggleLiquidGlass, handleLiquidGlassChange, liquidGlassEnabled]);

  const handleCycleTheme = useCallback(() => {
    if (onCycleTheme) {
      onCycleTheme();
    } else if (onUpdatePreferences) {
      onUpdatePreferences({ themeMode: getNextThemeMode(theme) });
    } else {
      cycleTheme();
    }
  }, [onCycleTheme, onUpdatePreferences, theme, cycleTheme]);

  const workspaceId = activeWorkspace.id;
  const displayModeStorageKey = `nexttodo_display_mode_${workspaceId}`;

  const [defaultView, setDefaultView] = useState<DefaultSmartView>(() =>
    onUpdatePreferences
      ? normalizeDefaultSmartView(user.defaultView)
      : readStoredDefaultView(),
  );
  const defaultViewRef = useRef<DefaultSmartView>(defaultView);
  defaultViewRef.current = defaultView;

  // Navigation & View state
  const [workspaceNavigation, setNavigation] = useState<NavigationSelection>(() => ({
    kind: "view",
    view: onUpdatePreferences
      ? normalizeDefaultSmartView(user.defaultView)
      : readStoredDefaultView(),
  }));
  const savedViewsKey = savedTaskViewsKey(user.id, workspaceId);
  const [savedViewState, setSavedViewState] = useState(() => ({
    key: savedViewsKey,
    views: readSavedTaskViews(savedViewsKey),
  }));
  const [personalViewId, setPersonalViewId] = useState<string | null>(null);
  const [personalPresentation, setPersonalPresentation] = useState<SavedTaskViewPresentation>("list");
  const [savedViewDialogOpen, setSavedViewDialogOpen] = useState(false);
  const savedViewTriggerRef = useRef<HTMLElement | null>(null);
  const [synced, setSynced] = useState<{ key: string; views: SavedTaskView[] }>();
  const viewsPath = `/workspaces/${workspaceId}/library/views`;
  const localViews = savedViewState.key === savedViewsKey ? savedViewState.views : [];
  const remoteViews = synced?.key === savedViewsKey ? synced.views : [];
  const savedViews = [...localViews, ...remoteViews];
  useEffect(() => {
    const controller = new AbortController();
    apiRequest<{items: (Pick<SavedTaskView, "id" | "ownerId" | "name" | "shared"> & { data: SavedTaskView })[]}>(
      viewsPath, { signal: controller.signal },
    ).then(({ items }) => {
      if (controller.signal.aborted) return;
      const views = items.map(({ data, id, ownerId, name, shared }) =>
        ({ ...data, id, ownerId, name, shared })).filter(isSavedTaskView);
      setSynced({ key: savedViewsKey, views });
    }).catch(err => {
      if (!controller.signal.aborted && !isAbortError(err)) {
        pushToast({ title: tRef.current("savedViews.syncError"), tone: "error" });
      }
    });
    return () => controller.abort();
  }, [viewsPath, savedViewsKey, pushToast]);
  const isMyTasks = savedViewState.key === savedViewsKey && personalViewId === MY_TASKS_VIEW_ID;
  const selectedSavedView = savedViews.find((view) => view.id === personalViewId);
  const editableView = selectedSavedView?.ownerId && selectedSavedView.ownerId !== user.id ? undefined : selectedSavedView;
  const isPersonalView = isMyTasks || Boolean(selectedSavedView);
  const navigation = isMyTasks ? ALL_TASKS_SCOPE : selectedSavedView?.scope ?? workspaceNavigation;

  useEffect(() => {
    if (savedViewState.key === savedViewsKey) return;
    setSavedViewState({ key: savedViewsKey, views: readSavedTaskViews(savedViewsKey) });
    setPersonalViewId(null);
    setSavedViewDialogOpen(false);
  }, [savedViewsKey, savedViewState.key]);
  const [calendarDate, setCalendarDate] = useState(() => new Date());
  const [calendarMode, setCalendarMode] = useState<TaskCalendarMode>("month");
  const [calendarComposerDay, setCalendarComposerDay] = useState<Date | null>(null);
  const calendarComposerTriggerRef = useRef<HTMLElement | null>(null);
  const [settingsPageOpen, setSettingsPageOpen] = useState(
    () => parseSettingsHash(window.location.hash).open,
  );
  const [settingsSection, setSettingsSection] = useState<SettingsSectionId>(
    () => parseSettingsHash(window.location.hash).section,
  );
  const [displayMode, setDisplayMode] = useState(() =>
    readStoredDisplayMode(displayModeStorageKey),
  );
  const [taskDetailsPlacement, setTaskDetailsPlacement] =
    useState<TaskDetailsPlacement>(() =>
      onUpdatePreferences
        ? normalizeTaskDetailsPlacement(user.taskDetailsPlacement)
        : readStoredTaskDetailsPlacement(),
    );
  const [taskDetailsWidth, setTaskDetailsWidth] = useState<TaskDetailsWidth>(
    () =>
      onUpdatePreferences
        ? normalizeTaskDetailsWidth(user.taskDetailsWidth)
        : readStoredTaskDetailsWidth(),
  );
  const [listDensity, setListDensity] = useState<ListDensity>(() =>
    onUpdatePreferences
      ? normalizeListDensity(user.listDensity)
      : readStoredListDensity(),
  );

  // Keep synced preference state aligned when App updates or rolls back user preferences
  useEffect(() => {
    if (!onUpdatePreferences) return;
    setTaskDetailsPlacement(
      normalizeTaskDetailsPlacement(user.taskDetailsPlacement),
    );
  }, [onUpdatePreferences, user.taskDetailsPlacement]);

  useEffect(() => {
    if (!onUpdatePreferences) return;
    setTaskDetailsWidth(normalizeTaskDetailsWidth(user.taskDetailsWidth));
  }, [onUpdatePreferences, user.taskDetailsWidth]);

  useEffect(() => {
    if (!onUpdatePreferences) return;
    setListDensity(normalizeListDensity(user.listDensity));
  }, [onUpdatePreferences, user.listDensity]);

  useEffect(() => {
    if (!onUpdatePreferences) return;
    setDefaultView(normalizeDefaultSmartView(user.defaultView));
  }, [onUpdatePreferences, user.defaultView]);
  const [workspaceFilters, setWorkspaceFilters] = useState<TaskFilters>(EMPTY_TASK_FILTERS);
  const [personalFilters, setPersonalFilters] = useState<TaskFilters>(EMPTY_TASK_FILTERS);
  const filters = isPersonalView ? personalFilters : workspaceFilters;
  const setFilters = isPersonalView ? setPersonalFilters : setWorkspaceFilters;
  const [archiveSearch, setArchiveSearch] = useState("");
  const [archiveSearchTerm, setArchiveSearchTerm] = useState("");

  useEffect(() => {
    const term = archiveSearch.trim();
    if (!term) {
      setArchiveSearchTerm("");
      return;
    }
    const timeout = window.setTimeout(() => setArchiveSearchTerm(term), 250);
    return () => window.clearTimeout(timeout);
  }, [archiveSearch]);

  // Core workspace entities
  const [summary, setSummary] = useState<WorkspaceSummaryCountsDto | null>(null);
  const [projects, setProjects] = useState<ProjectDto[]>([]);
  const [tags, setTags] = useState<TagDto[]>([]);
  const [members, setMembers] = useState<WorkspaceMemberDto[]>([]);
  const [tasks, setTasks] = useState<TaskDto[]>([]);
  const visibleTasks = filterTasks(tasks, filters.advanced, user.id);
  const [tasksLoading, setTasksLoading] = useState(true);
  const [tasksError, setTasksError] = useState<string | null>(null);

  // Selected task for inspector (can come from tasks list or jumped from search/notifications)
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [detachedSelectedTask, setDetachedSelectedTask] =
    useState<TaskDto | null>(null);

  // Notifications state
  const [notifications, setNotifications] = useState<NotificationDto[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [desktopPermission, setDesktopPermission] = useState(
    readLiveDesktopNotificationPermission,
  );
  const [desktopNotifEnabled, setDesktopNotifEnabled] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(DESKTOP_NOTIF_KEY) === "true";
    } catch {
      return false;
    }
  });
  const [completionSoundEnabled, setCompletionSoundEnabled] = useState(() => {
    try {
      return window.localStorage.getItem(COMPLETION_SOUND_KEY) !== "false";
    } catch {
      return true;
    }
  });
  const completionSoundEnabledRef = useRef(completionSoundEnabled);
  const seenReminderIdsRef = useRef<Set<string>>(new Set());
  const notificationsInitializedRef = useRef(false);

  // Overlays & modals
  const [desktopSidebarCollapsed, setDesktopSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [notificationTriggerEl, setNotificationTriggerEl] =
    useState<HTMLButtonElement | null>(null);
  const [workspaceContainer, setWorkspaceContainer] =
    useState<HTMLDivElement | null>(null);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [teamModal, setTeamModal] = useState<{
    open: boolean;
    tab: TeamModalTab;
  }>({ open: false, tab: "general" });
  const [projectModal, setProjectModal] = useState<{
    open: boolean;
    editing: ProjectDto | null;
  }>({ open: false, editing: null });
  const [tagModal, setTagModal] = useState<{
    open: boolean;
    editing: TagDto | null;
  }>({ open: false, editing: null });

  const quickAddRef = useRef<HTMLInputElement | null>(null);
  const pendingQuickAddFocusRef = useRef(false);
  const [quickAddFocusSeq, setQuickAddFocusSeq] = useState(0);
  const [boardAddRequested, setBoardAddRequested] = useState(false);
  const headerMobileMenuRef = useRef<HTMLButtonElement | null>(null);
  const settingsMobileMenuRef = useRef<HTMLButtonElement | null>(null);
  const headerExpandSidebarRef = useRef<HTMLButtonElement | null>(null);
  const settingsExpandSidebarRef = useRef<HTMLButtonElement | null>(null);
  const commandPaletteOpenerRef = useRef<HTMLElement | null>(null);
  const settingsReturnFocusRef = useRef<{
    element: HTMLElement | null;
    wasDesktop: boolean;
  } | null>(null);
  const [settingsFocusSeq, setSettingsFocusSeq] = useState(0);
  const wasSettingsOpenRef = useRef(settingsPageOpen);
  const notificationReturnFocusRef = useRef<HTMLElement | null>(null);
  const teamModalReturnFocusRef = useRef<HTMLElement | null>(null);
  const projectModalReturnFocusRef = useRef<HTMLElement | null>(null);
  const tagModalReturnFocusRef = useRef<HTMLElement | null>(null);

  // Lifecycle, cancellation, and concurrency refs
  const isMountedRef = useRef(true);
  const prevWorkspaceIdRef = useRef(workspaceId);
  const tasksAbortRef = useRef<AbortController | null>(null);
  const tasksReqIdRef = useRef(0);
  const metadataAbortRef = useRef<AbortController | null>(null);
  const metadataReqIdRef = useRef(0);
  const countsAbortRef = useRef<AbortController | null>(null);
  const countsReqIdRef = useRef(0);
  const notificationsAbortRef = useRef<AbortController | null>(null);
  const notificationsReqIdRef = useRef(0);
  const mutationSeqRef = useRef(0);
  const archiveCompletedInFlightRef = useRef(false);
  const markingReadIdsRef = useRef<Set<string>>(new Set());

  const tasksRef = useRef(tasks);
  tasksRef.current = tasks;
  const detachedSelectedTaskRef = useRef(detachedSelectedTask);
  detachedSelectedTaskRef.current = detachedSelectedTask;
  const selectedTaskIdRef = useRef(selectedTaskId);
  selectedTaskIdRef.current = selectedTaskId;
  const notificationsRef = useRef(notifications);
  notificationsRef.current = notifications;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      tasksAbortRef.current?.abort();
      metadataAbortRef.current?.abort();
      countsAbortRef.current?.abort();
      notificationsAbortRef.current?.abort();
    };
  }, []);

  const projectsById = useMemo(
    () => new Map(projects.map((p) => [p.id, p])),
    [projects],
  );

  const activeProject =
    navigation.kind === "project"
      ? (projectsById.get(navigation.projectId) ?? null)
      : null;

  const selectedTask = useMemo(() => {
    if (!selectedTaskId) return null;
    const fromList = tasks.find((t) => t.id === selectedTaskId);
    if (fromList) return fromList;
    if (detachedSelectedTask && detachedSelectedTask.id === selectedTaskId) {
      return detachedSelectedTask;
    }
    return null;
  }, [selectedTaskId, tasks, detachedSelectedTask]);
  const taskDetailsOpen = !settingsPageOpen && selectedTask !== null;

  const isArchivedView =
    navigation.kind === "view" && navigation.view === "archived";
  const isCalendarView = navigation.kind === "calendar" || (isPersonalView && personalPresentation === "calendar");
  const calendarRange = useMemo(() => getTaskCalendarRange(calendarDate, calendarMode), [calendarDate, calendarMode]);
  const dueFrom = isCalendarView ? calendarRange.start.toISOString() : undefined;
  const dueBefore = isCalendarView ? calendarRange.end.toISOString() : undefined;
  const isDoneView =
    isArchivedView ||
    (navigation.kind === "view" && navigation.view === "completed");
  const effectiveDisplayMode = isArchivedView || isPersonalView ? "list" : displayMode;
  const activeArchiveSearch = isArchivedView ? archiveSearchTerm : "";
  const includeCompleted = isPersonalView
    ? Boolean(selectedSavedView?.includeCompleted)
    : effectiveDisplayMode === "board" || isCalendarView;

  const hasActiveFilters = Boolean(
    (!isMyTasks && filters.assigneeId) ||
      filters.priority ||
    (!isDoneView && filters.status) ||
    filters.tagId ||
    activeArchiveSearch || hasRules(filters.advanced),
  );

  const handleSelectNavigation = useCallback((nextNav: NavigationSelection) => {
    setBoardAddRequested(false);
    setCalendarComposerDay(null);
    setPersonalViewId(null);
    if (nextNav.kind === "calendar") {
      setCalendarDate(new Date());
      setCalendarMode("month");
    }
    setNavigation(nextNav);
    if (
      nextNav.kind === "view" &&
      (nextNav.view === "completed" || nextNav.view === "archived")
    ) {
      setWorkspaceFilters((prev) => (prev.status ? { ...prev, status: "" } : prev));
    }
  }, []);

  useEffect(() => {
    const syncPage = () => {
      const parsed = parseSettingsHash(window.location.hash);
      setSettingsPageOpen(parsed.open);
      setSettingsSection(parsed.section);
      setMobileSidebarOpen(false);
    };
    window.addEventListener("popstate", syncPage);
    window.addEventListener("hashchange", syncPage);
    return () => {
      window.removeEventListener("popstate", syncPage);
      window.removeEventListener("hashchange", syncPage);
    };
  }, []);

  const showTaskPage = useCallback(() => {
    if (!parseSettingsHash(window.location.hash).open) {
      setSettingsPageOpen(false);
      return;
    }
    const { pathname, search } = window.location;
    replaceHistoryState(null, `${pathname}${search}`);
    setSettingsPageOpen(false);
    setMobileSidebarOpen(false);
  }, []);

  const openSettingsPage = useCallback(
    (
      section?: SettingsSectionId,
      explicitReturnFocus?: HTMLElement | null,
    ) => {
      const current = parseSettingsHash(window.location.hash);
      const nextSection = section ?? "profile";
      const targetHash = getSettingsHash(section);
      if (!current.open) {
        const active =
          typeof document !== "undefined" ? document.activeElement : null;
        const capturedOpener =
          explicitReturnFocus !== undefined
            ? explicitReturnFocus
            : active instanceof HTMLElement &&
                active !== document.body &&
                active !== document.documentElement
              ? active
              : null;
        settingsReturnFocusRef.current = {
          element: capturedOpener,
          wasDesktop: isDesktopViewportRef.current,
        };
        pushHistoryState({ nexttodoFromTasks: true }, targetHash);
        setSettingsPageOpen(true);
        setSettingsSection(nextSection);
      } else if (section && window.location.hash !== targetHash) {
        replaceHistoryState(window.history.state, targetHash);
        setSettingsSection(section);
      }
      setSettingsFocusSeq((seq) => seq + 1);
      if (nextSection === "notifications") {
        setDesktopPermission(readLiveDesktopNotificationPermission());
      }
      setMobileSidebarOpen(false);
    },
    [],
  );

  const handleSelectSettingsSection = useCallback(
    (section: SettingsSectionId) => {
      const targetHash = getSettingsHash(section);
      if (window.location.hash !== targetHash) {
        replaceHistoryState(window.history.state, targetHash);
      }
      setSettingsSection(section);
      if (section === "notifications") {
        setDesktopPermission(readLiveDesktopNotificationPermission());
      }
    },
    [],
  );

  const returnToTasks = () => {
    if (window.history.state?.nexttodoFromTasks === true) {
      window.history.back();
    } else {
      showTaskPage();
    }
  };

  const navigateToTasks = (nextNav: NavigationSelection) => {
    showTaskPage();
    handleSelectNavigation(nextNav);
  };

  const selectPersonalView = (id: string) => {
    const saved = savedViews.find((view) => view.id === id);
    if (!saved && id !== MY_TASKS_VIEW_ID) return;
    showTaskPage();
    setBoardAddRequested(false);
    setCalendarComposerDay(null);
    setPersonalFilters(saved?.filters ?? { ...EMPTY_TASK_FILTERS, assigneeId: "me" });
    setPersonalPresentation(saved?.presentation ?? "list");
    setPersonalViewId(id);
    setCalendarDate(new Date());
    setCalendarMode("month");
  };

  const openSavedViewDialog = () => {
    const active = document.activeElement;
    savedViewTriggerRef.current = isFocusableLiveElement(active) ? active : null;
    setSavedViewDialogOpen(true);
  };

  const persistSavedViews = (views: SavedTaskView[]) => {
    try {
      window.localStorage.setItem(savedViewsKey, JSON.stringify(views));
      setSavedViewState({ key: savedViewsKey, views });
      return null;
    } catch {
      return "savedViews.storageError" as const;
    }
  };

  const saveCurrentView = async (name: string, storage: ViewStorage) => {
    const normalized = name.toLowerCase();
    if (normalized === t("savedViews.mine").toLowerCase() || savedViews.some((view) => (
      view.id !== editableView?.id && view.name.toLowerCase() === normalized
    ))) {
      return "savedViews.duplicate" as const;
    }
    const saved: SavedTaskView = {
      id: editableView?.id ?? crypto.getRandomValues(new Uint32Array(2)).join("-"),
      name,
      scope: navigation.kind === "calendar" ? ALL_TASKS_SCOPE : navigation,
      filters: effectiveDisplayMode === "board" && !isCalendarView ? { ...filters, status: "" } : filters,
      presentation: isCalendarView ? "calendar" : "list",
      includeCompleted,
    };
    let error = null;
    if (storage === "browser") {
      error = persistSavedViews(editableView
        ? localViews.map((view) => view.id === saved.id ? saved : view)
        : [...localViews, saved]);
    } else {
      const path = editableView?.ownerId ? viewsPath + "/" + editableView.id : viewsPath;
      const result = await apiRequest<{ id: string }>(path, {
        method: "POST", body: { name, shared: storage === "team", view: {
          scope: saved.scope, filters: saved.filters, presentation: saved.presentation, includeCompleted: saved.includeCompleted,
        } },
      });
      saved.id = result.id;
      saved.ownerId = user.id;
      saved.shared = storage === "team";
      setSynced({ key: savedViewsKey, views: [...remoteViews.filter(v => v.id !== saved.id), saved] });
      if (editableView && !editableView.ownerId && persistSavedViews(localViews.filter(v => v.id !== editableView.id))) {
        pushToast({ title: t("savedViews.storageError"), tone: "error" });
      }
    }
    if (!error) {
      setPersonalFilters(saved.filters);
      setPersonalPresentation(saved.presentation);
      setPersonalViewId(saved.id);
      setSavedViewDialogOpen(false);
    }
    return error;
  };

  const deleteCurrentSavedView = async () => {
    let error = null;
    if (editableView?.ownerId) {
      await apiRequest(viewsPath + "/" + editableView.id, { method: "DELETE" });
      setSynced({ key: savedViewsKey, views: remoteViews.filter(v => v.id !== editableView.id) });
    } else {
      error = persistSavedViews(localViews.filter(view => view.id !== editableView?.id));
    }
    if (!error) {
      setPersonalViewId(null);
      setSavedViewDialogOpen(false);
    }
    return error;
  };

  const handleChangeDisplayMode = useCallback(
    (mode: DisplayMode) => {
      if (isArchivedView) return;
      setDisplayMode(mode);
      try {
        window.localStorage.setItem(displayModeStorageKey, mode);
      } catch {
        // ignore storage errors
      }
      if (mode === "list") setBoardAddRequested(false);
    },
    [displayModeStorageKey, isArchivedView],
  );

  const handleTaskDetailsPlacementChange = useCallback(
    (placement: TaskDetailsPlacement) => {
      if (onUpdatePreferences) {
        const accepted = onUpdatePreferences({
          taskDetailsPlacement: placement,
        });
        if (accepted === false) return;
      }
      setTaskDetailsPlacement(placement);
      writeStoredTaskDetailsPlacement(placement);
    },
    [onUpdatePreferences],
  );

  const handleTaskDetailsWidthChange = useCallback(
    (width: TaskDetailsWidth) => {
      if (onUpdatePreferences) {
        const accepted = onUpdatePreferences({ taskDetailsWidth: width });
        if (accepted === false) return;
      }
      setTaskDetailsWidth(width);
      writeStoredTaskDetailsWidth(width);
    },
    [onUpdatePreferences],
  );

  const handleListDensityChange = useCallback(
    (density: ListDensity) => {
      if (onUpdatePreferences) {
        const accepted = onUpdatePreferences({ listDensity: density });
        if (accepted === false) return;
      }
      setListDensity(density);
      writeStoredListDensity(density);
    },
    [onUpdatePreferences],
  );

  const handleDefaultViewChange = useCallback(
    (view: DefaultSmartView) => {
      if (onUpdatePreferences) {
        const accepted = onUpdatePreferences({ defaultView: view });
        if (accepted === false) return;
      }
      setDefaultView(view);
      writeStoredDefaultView(view);
    },
    [onUpdatePreferences],
  );

  const syncCurrentUserProfileLocally = useCallback(
    (updatedUser: Pick<UserDto, "id" | "displayName" | "avatarColor">) => {
      if (userRef.current.id === updatedUser.id) {
        userRef.current = {
          ...userRef.current,
          displayName: updatedUser.displayName,
          avatarColor: updatedUser.avatarColor,
        };
      }
      setMembers((prev) =>
        reconcileMembersWithCurrentUser(prev, updatedUser),
      );
      setTasks((prev) => {
        let changed = false;
        const next = prev.map((task) => {
          const reconciled = reconcileTaskWithCurrentUser(task, updatedUser);
          if (reconciled !== task) changed = true;
          return reconciled;
        });
        return changed ? next : prev;
      });
      setDetachedSelectedTask((prev) =>
        prev ? reconcileTaskWithCurrentUser(prev, updatedUser) : prev,
      );
    },
    [],
  );

  useEffect(() => {
    syncCurrentUserProfileLocally(effectiveUser);
  }, [
    effectiveUser.id,
    effectiveUser.displayName,
    effectiveUser.avatarColor,
    syncCurrentUserProfileLocally,
  ]);

  const handleUserUpdated = useCallback(
    (updatedUser: UserDto) => {
      onUserUpdated?.(updatedUser);
      if (!onUserUpdated && !onUpdateProfile) {
        setStandaloneUser((prev) =>
          prev.id === updatedUser.id
            ? {
                ...prev,
                displayName: updatedUser.displayName,
                avatarColor: updatedUser.avatarColor,
              }
            : prev,
        );
      }
      syncCurrentUserProfileLocally(updatedUser);
    },
    [onUserUpdated, onUpdateProfile, syncCurrentUserProfileLocally],
  );

  const handleUpdateProfile = useCallback(
    async (patch: UpdateProfileRequest): Promise<UserDto> => {
      if (onUpdateProfile) {
        const updated = await onUpdateProfile(patch);
        if (isMountedRef.current) {
          syncCurrentUserProfileLocally(updated);
        }
        return updated;
      }

      const expectedUserId = userRef.current.id;
      const sentDisplayNameSeq =
        patch.displayName !== undefined
          ? ++standaloneProfileFieldSeqRef.current.displayName
          : null;
      const sentAvatarColorSeq =
        patch.avatarColor !== undefined
          ? ++standaloneProfileFieldSeqRef.current.avatarColor
          : null;

      const updated = await api.auth.updateProfile(patch);
      if (!isMountedRef.current || userRef.current.id !== expectedUserId) {
        return updated;
      }

      const profilePatch: Partial<Pick<UserDto, "displayName" | "avatarColor">> =
        {};
      if (
        sentDisplayNameSeq !== null &&
        sentDisplayNameSeq > standaloneProfileConfirmedSeqRef.current.displayName
      ) {
        standaloneProfileConfirmedSeqRef.current.displayName =
          sentDisplayNameSeq;
        profilePatch.displayName = updated.displayName;
      }
      if (
        sentAvatarColorSeq !== null &&
        sentAvatarColorSeq > standaloneProfileConfirmedSeqRef.current.avatarColor
      ) {
        standaloneProfileConfirmedSeqRef.current.avatarColor =
          sentAvatarColorSeq;
        profilePatch.avatarColor = updated.avatarColor;
      }

      const nextUser: UserDto = {
        ...userRef.current,
        ...profilePatch,
      };
      userRef.current = nextUser;
      handleUserUpdated(nextUser);
      return nextUser;
    },
    [onUpdateProfile, syncCurrentUserProfileLocally, handleUserUpdated],
  );

  // Reset per-workspace state if workspaceId ever changes without remounting
  useEffect(() => {
    if (prevWorkspaceIdRef.current === workspaceId) return;
    prevWorkspaceIdRef.current = workspaceId;
    tasksAbortRef.current?.abort();
    metadataAbortRef.current?.abort();
    countsAbortRef.current?.abort();
    notificationsAbortRef.current?.abort();
    setNavigation({ kind: "view", view: defaultViewRef.current });
    setDisplayMode(readStoredDisplayMode(displayModeStorageKey));
    setBoardAddRequested(false);
    setWorkspaceFilters(EMPTY_TASK_FILTERS);
    setPersonalViewId(null);
    setArchiveSearch("");
    setArchiveSearchTerm("");
    setSelectedTaskId(null);
    setDetachedSelectedTask(null);
    seenReminderIdsRef.current = new Set();
    notificationsInitializedRef.current = false;
    markingReadIdsRef.current.clear();
  }, [workspaceId, displayModeStorageKey]);

  const refreshMetadata = useCallback(async () => {
    metadataAbortRef.current?.abort();
    countsAbortRef.current?.abort();
    const controller = new AbortController();
    metadataAbortRef.current = controller;
    const reqId = ++metadataReqIdRef.current;
    countsReqIdRef.current++;

    try {
      const [summaryRes, projectsRes, tagsRes, membersRes] = await Promise.all([
        api.summary.get(workspaceId, undefined, controller.signal),
        api.projects.list(workspaceId, controller.signal),
        api.tags.list(workspaceId, controller.signal),
        api.members.list(workspaceId, controller.signal),
      ]);
      if (
        !isMountedRef.current ||
        reqId !== metadataReqIdRef.current ||
        controller.signal.aborted
      ) {
        return;
      }
      setSummary(summaryRes);
      setProjects(projectsRes.items);
      setTags(tagsRes.items);
      setMembers(
        reconcileMembersWithCurrentUser(membersRes.items, userRef.current),
      );
      setUnreadCount(summaryRes.unreadNotificationCount);
    } catch (err) {
      if (
        !isMountedRef.current ||
        reqId !== metadataReqIdRef.current ||
        controller.signal.aborted ||
        isAbortError(err)
      ) {
        return;
      }
      pushToast({
        title: tRef.current("workspace.refreshError"),
        description: getErrorMessage(err),
        tone: "error",
      });
    }
  }, [workspaceId, pushToast]);

  const refreshCountsAndProjects = useCallback(async () => {
    countsAbortRef.current?.abort();
    const controller = new AbortController();
    countsAbortRef.current = controller;
    const reqId = ++countsReqIdRef.current;

    try {
      const [summaryRes, projectsRes] = await Promise.all([
        api.summary.get(workspaceId, undefined, controller.signal),
        api.projects.list(workspaceId, controller.signal),
      ]);
      if (
        !isMountedRef.current ||
        reqId !== countsReqIdRef.current ||
        controller.signal.aborted
      ) {
        return;
      }
      setSummary(summaryRes);
      setProjects(projectsRes.items);
      setUnreadCount(summaryRes.unreadNotificationCount);
    } catch {
      // silent background refresh failure
    }
  }, [workspaceId]);

  const taskQuery = useMemo((): TaskQueryParams => {
    const isBoard = !isCalendarView && effectiveDisplayMode === "board";
    const query: TaskQueryParams = {
      assigneeId: filters.assigneeId || undefined,
      priority: filters.priority || undefined,
      status: isDoneView || isBoard ? undefined : filters.status || undefined,
      includeCompleted: (includeCompleted || filters.advanced?.rules.includes("recent")) && !isDoneView ? true : undefined,
      includeArchived: filters.advanced?.rules.includes("recent") || undefined,
      tagId: filters.tagId || undefined,
      ...(activeArchiveSearch ? { q: activeArchiveSearch } : {}),
    };
    if (navigation.kind === "project") {
      query.projectId = navigation.projectId;
    } else if (navigation.kind === "view") {
      query.view = navigation.view;
    }
    if (isCalendarView && calendarMode !== "day" && calendarMode !== "agenda") {
      query.dueFrom = dueFrom;
      query.dueBefore = dueBefore;
    }
    return query;
  }, [activeArchiveSearch, calendarMode, dueBefore, dueFrom, effectiveDisplayMode, filters, includeCompleted, isCalendarView, isDoneView, navigation]);
  const taskQueryRef = useRef(taskQuery);
  taskQueryRef.current = taskQuery;
  const [loadedTaskQuery, setLoadedTaskQuery] = useState<TaskQueryParams | null>(null);
  const [archivingCompleted, setArchivingCompleted] = useState(false);
  const archiveAllDisabled = tasksLoading || loadedTaskQuery !== taskQuery;

  const refreshTasks = useCallback(
    async (opts?: { silent?: boolean }) => {
      tasksAbortRef.current?.abort();
      const controller = new AbortController();
      tasksAbortRef.current = controller;
      const reqId = ++tasksReqIdRef.current;
      const query = taskQueryRef.current;

      if (!opts?.silent) {
        setTasksLoading(true);
      }
      setTasksError(null);
      try {
        const res = await api.tasks.list(
          workspaceId,
          query,
          controller.signal,
        );
        if (
          !isMountedRef.current ||
          query !== taskQueryRef.current ||
          reqId !== tasksReqIdRef.current ||
          controller.signal.aborted
        ) {
          return;
        }
        setTasks(
          res.items.map((item) =>
            reconcileTaskWithCurrentUser(item, userRef.current),
          ),
        );
        setLoadedTaskQuery(query);
      } catch (err) {
        if (
          !isMountedRef.current ||
          query !== taskQueryRef.current ||
          reqId !== tasksReqIdRef.current ||
          controller.signal.aborted ||
          isAbortError(err)
        ) {
          return;
        }
        setTasksError(
          getErrorMessage(err, tRef.current("workspace.loadTasksError")),
        );
      } finally {
        if (isMountedRef.current && reqId === tasksReqIdRef.current) {
          setTasksLoading(false);
        }
      }
    },
    [workspaceId],
  );

  const pollNotifications = useCallback(async () => {
    setDesktopPermission(readLiveDesktopNotificationPermission());
    notificationsAbortRef.current?.abort();
    const controller = new AbortController();
    notificationsAbortRef.current = controller;
    const reqId = ++notificationsReqIdRef.current;

    try {
      const res = await api.notifications.list(
        workspaceId,
        undefined,
        controller.signal,
      );
      if (
        !isMountedRef.current ||
        reqId !== notificationsReqIdRef.current ||
        controller.signal.aborted
      ) {
        return;
      }
      setNotifications(res.items);
      setUnreadCount(res.unreadCount);

      const canFireDesktop =
        desktopNotifEnabled &&
        readLiveDesktopNotificationPermission() === "granted";

      if (!notificationsInitializedRef.current) {
        // Seed initial seen IDs so page load does not spam old unread reminders
        for (const item of res.items) {
          if (item.type === "reminder_due") {
            seenReminderIdsRef.current.add(item.id);
          }
        }
        notificationsInitializedRef.current = true;
      } else {
        for (const item of res.items) {
          if (
            !item.isRead &&
            item.type === "reminder_due" &&
            !seenReminderIdsRef.current.has(item.id)
          ) {
            seenReminderIdsRef.current.add(item.id);
            if (canFireDesktop) {
              try {
                const content = formatNotificationContent(item, tRef.current);
                new window.Notification(content.title, {
                  body: content.message,
                });
              } catch {
                // ignore notification constructor errors
              }
            }
          }
        }
      }
    } catch {
      // silent background polling error
    }
  }, [workspaceId, desktopNotifEnabled]);

  useEffect(() => {
    void refreshMetadata();
    return () => {
      metadataAbortRef.current?.abort();
    };
  }, [refreshMetadata]);

  useEffect(() => {
    mutationSeqRef.current++;
    void refreshTasks();
    return () => {
      tasksAbortRef.current?.abort();
    };
  }, [refreshTasks, taskQuery]);

  useEffect(() => {
    if (isDoneView) void refreshCountsAndProjects();
  }, [isDoneView, navigation, refreshCountsAndProjects]);

  useEffect(() => {
    void pollNotifications();
    const interval = window.setInterval(() => {
      void pollNotifications();
    }, 20_000);
    const onFocus = () => {
      void pollNotifications();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      notificationsAbortRef.current?.abort();
    };
  }, [pollNotifications]);

  // Subscribe to browser Permissions API changes + tab visibility for immediate notification permission reactivity
  useEffect(() => {
    const syncPermission = () => {
      if (isMountedRef.current) {
        setDesktopPermission(readLiveDesktopNotificationPermission());
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        syncPermission();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);

    let cancelled = false;
    let permissionStatus: PermissionStatus | null = null;
    const handlePermissionChange = () => {
      if (!cancelled) {
        syncPermission();
      }
    };

    const permissionsApi =
      typeof navigator !== "undefined" ? navigator.permissions : undefined;
    if (typeof permissionsApi?.query === "function") {
      void Promise.resolve(
        permissionsApi.query({ name: "notifications" as PermissionName }),
      )
        .then((status) => {
          if (cancelled || !status) return;
          permissionStatus = status;
          syncPermission();
          if (typeof status.addEventListener === "function") {
            status.addEventListener("change", handlePermissionChange);
          }
          try {
            status.onchange = handlePermissionChange;
          } catch {
            // some mocked PermissionStatus objects may have a read-only onchange property
          }
        })
        .catch(() => {
          // Permissions API unsupported or rejected for "notifications"
        });
    }

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (permissionStatus) {
        if (typeof permissionStatus.removeEventListener === "function") {
          permissionStatus.removeEventListener(
            "change",
            handlePermissionChange,
          );
        }
        try {
          if (permissionStatus.onchange === handlePermissionChange) {
            permissionStatus.onchange = null;
          }
        } catch {
          // ignore read-only onchange
        }
      }
    };
  }, []);

  const focusQuickAddInput = useCallback(() => {
    if (quickAddRef.current && quickAddRef.current.isConnected) {
      quickAddRef.current.focus();
      pendingQuickAddFocusRef.current = false;
    }
  }, []);

  const openCalendarComposer = useCallback((date: Date) => {
    const active = document.activeElement;
    calendarComposerTriggerRef.current = isFocusableLiveElement(active) ? active : null;
    setCalendarComposerDay(date);
  }, []);

  const focusNewTask = useCallback(() => {
    if (isArchivedView) return;
    if (settingsPageOpen) {
      showTaskPage();
    }
    if (isCalendarView) {
      openCalendarComposer(calendarDate);
      return;
    }
    if (isDoneView) {
      handleSelectNavigation({ kind: "view", view: "inbox" });
    }
    if (effectiveDisplayMode === "board") {
      setBoardAddRequested(true);
      return;
    }
    pendingQuickAddFocusRef.current = true;
    setQuickAddFocusSeq((seq) => seq + 1);
  }, [
    settingsPageOpen,
    showTaskPage,
    isArchivedView,
    isDoneView,
    isCalendarView,
    calendarDate,
    openCalendarComposer,
    handleSelectNavigation,
    effectiveDisplayMode,
  ]);

  const handleBoardAddRequestHandled = useCallback(() => {
    setBoardAddRequested(false);
  }, []);

  useEffect(() => {
    if (!pendingQuickAddFocusRef.current) return;
    if (
      commandPaletteOpen ||
      settingsPageOpen ||
      effectiveDisplayMode !== "list" ||
      isDoneView
    ) {
      return;
    }
    focusQuickAddInput();
    const rafId = window.requestAnimationFrame(focusQuickAddInput);
    return () => window.cancelAnimationFrame(rafId);
  }, [
    quickAddFocusSeq,
    commandPaletteOpen,
    settingsPageOpen,
    effectiveDisplayMode,
    isDoneView,
    focusQuickAddInput,
  ]);

  const openCommandPalette = useCallback(() => {
    const active = document.activeElement;
    commandPaletteOpenerRef.current = isFocusableLiveElement(active)
      ? active
      : null;
    setCommandPaletteOpen(true);
  }, []);

  // Global keyboard shortcuts (Escape is handled cleanly in LIFO order by Radix overlays)
  useEffect(() => {
    const hasOpenOverlayLayer = () =>
      document.querySelector(
        [
          '[role="dialog"]',
          '[role="alertdialog"]',
          '[role="menu"]',
          '[role="listbox"]',
          '[data-slot="select-content"][data-state="open"]',
          '[data-slot="dropdown-menu-content"][data-state="open"]',
          '[data-slot="popover-content"][data-state="open"]',
          '[data-slot="dialog-content"][data-state="open"]',
          '[data-slot="sheet-content"][data-state="open"]',
          '[data-slot="alert-dialog-content"][data-state="open"]',
        ].join(", "),
      ) !== null;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) {
        return;
      }
      const mod = e.metaKey || e.ctrlKey;

      if (mod && e.key.toLowerCase() === "k") {
        const otherOverlayOpen =
          taskDetailsOpen ||
          notificationsOpen ||
          mobileSidebarOpen ||
          teamModal.open ||
          projectModal.open ||
          tagModal.open;

        if (otherOverlayOpen) {
          return;
        }

        if (commandPaletteOpen) {
          const hasExternalListbox = Array.from(
            document.querySelectorAll('[role="listbox"]'),
          ).some((node) => !node.closest('[data-slot="command"]'));
          const extraBlockingLayer =
            hasExternalListbox ||
            document.querySelector(
              [
                '[role="alertdialog"]',
                '[role="menu"]',
                '[data-slot="select-content"][data-state="open"]',
                '[data-slot="dropdown-menu-content"][data-state="open"]',
                '[data-slot="popover-content"][data-state="open"]',
                '[data-slot="sheet-content"][data-state="open"]',
                '[data-slot="alert-dialog-content"][data-state="open"]',
              ].join(", "),
            ) !== null ||
            document.querySelectorAll('[role="dialog"]').length > 1;
          if (extraBlockingLayer) {
            return;
          }
          e.preventDefault();
          setCommandPaletteOpen(false);
          return;
        }

        if (settingsPageOpen && isTypingTarget(e.target)) {
          return;
        }

        if (hasOpenOverlayLayer()) {
          return;
        }
        e.preventDefault();
        openCommandPalette();
        return;
      }

      if (mod || e.altKey || isTypingTarget(e.target)) {
        return;
      }

      // Ignore single-key shortcuts when any modal, drawer, menu, popover, or overlay is open
      if (
        taskDetailsOpen ||
        settingsPageOpen ||
        commandPaletteOpen ||
        notificationsOpen ||
        mobileSidebarOpen ||
        teamModal.open ||
        projectModal.open ||
        tagModal.open ||
        hasOpenOverlayLayer()
      ) {
        return;
      }

      const key = e.key.toLowerCase();
      if (key === "n") {
        e.preventDefault();
        focusNewTask();
        return;
      }

      if (key === "v" && !isCalendarView && !isPersonalView) {
        e.preventDefault();
        handleChangeDisplayMode(displayMode === "list" ? "board" : "list");
        return;
      }

      const viewMap: Record<string, SmartView> = {
        "1": "inbox",
        "2": "today",
        "3": "upcoming",
        "4": "all",
        "5": "completed",
        "6": "archived",
      };
      if (viewMap[key]) {
        e.preventDefault();
        handleSelectNavigation({ kind: "view", view: viewMap[key] });
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    commandPaletteOpen,
    settingsPageOpen,
    notificationsOpen,
    mobileSidebarOpen,
    teamModal.open,
    projectModal.open,
    tagModal.open,
    taskDetailsOpen,
    isCalendarView,
    isPersonalView,
    displayMode,
    focusNewTask,
    handleChangeDisplayMode,
    handleSelectNavigation,
    openCommandPalette,
  ]);

  const notifyRecurringSpawn = useCallback(
    (spawned: TaskDto | null) => {
      if (!spawned) return;
      pushToast({
        title: tRef.current("workspace.recurringSpawnTitle"),
        description: spawned.dueAt
          ? tRef.current("workspace.recurringSpawnScheduled", {
              title: spawned.title,
            })
          : tRef.current("workspace.recurringSpawnReady", {
              title: spawned.title,
            }),
        tone: "success",
        action: {
          label: tRef.current("workspace.viewNext"),
          onClick: () => {
            showTaskPage();
            setDetachedSelectedTask(
              reconcileTaskWithCurrentUser(spawned, userRef.current),
            );
            setSelectedTaskId(spawned.id);
          },
        },
      });
    },
    [pushToast, showTaskPage],
  );

  const syncUpdatedTaskLocally = useCallback((updated: TaskDto) => {
    const reconciled = reconcileTaskWithCurrentUser(updated, userRef.current);
    setTasks((prev) =>
      prev.map((t) => (t.id === reconciled.id ? reconciled : t)),
    );
    setDetachedSelectedTask((prev) =>
      prev && prev.id === reconciled.id ? reconciled : prev,
    );
  }, []);

  const refreshDetachedTask = useCallback(
    async (taskId: string) => {
      try {
        const fresh = reconcileTaskWithCurrentUser(
          await api.tasks.get(workspaceId, taskId),
          userRef.current,
        );
        if (!isMountedRef.current) return;
        setDetachedSelectedTask((prev) =>
          prev && prev.id === taskId ? fresh : prev,
        );
        setTasks((prev) => prev.map((t) => (t.id === taskId ? fresh : t)));
      } catch {
        // ignore if task no longer exists or network failed
      }
    },
    [workspaceId],
  );

  const rollbackOrRefetch = useCallback(
    (
      mutationSeq: number,
      previousTasks: TaskDto[],
      previousDetached: TaskDto | null,
      restoreSelection?: { selectedTaskId: string | null },
    ) => {
      if (!isMountedRef.current) return;
      if (mutationSeqRef.current === mutationSeq) {
        const currentUser = userRef.current;
        setTasks(
          previousTasks.map((t) =>
            reconcileTaskWithCurrentUser(t, currentUser),
          ),
        );
        setDetachedSelectedTask(
          previousDetached
            ? reconcileTaskWithCurrentUser(previousDetached, currentUser)
            : null,
        );
        if (restoreSelection) {
          setSelectedTaskId(restoreSelection.selectedTaskId);
        }
      } else {
        // Concurrent/newer mutations happened: reconcile cleanly from server instead of clobbering
        void refreshTasks({ silent: true });
        void refreshCountsAndProjects();
        const currentDetached = detachedSelectedTaskRef.current;
        if (currentDetached) {
          void refreshDetachedTask(currentDetached.id);
        }
      }
    },
    [refreshTasks, refreshCountsAndProjects, refreshDetachedTask],
  );

  const handleCreateTask = useCallback(
    async (req: CreateTaskRequest) => {
      mutationSeqRef.current++;
      try {
        const created = reconcileTaskWithCurrentUser(
          await api.tasks.create(workspaceId, req),
          userRef.current,
        );
        if (!isMountedRef.current) return;
        setTasks((prev) => [...prev, created]);
        void refreshCountsAndProjects();
        void refreshTasks({ silent: true });
      } catch (err) {
        if (isMountedRef.current) {
          pushToast({
            title: tRef.current("workspace.createTaskError"),
            description: getErrorMessage(err),
            tone: "error",
          });
        }
        throw err;
      }
    },
    [workspaceId, refreshCountsAndProjects, refreshTasks, pushToast],
  );

  const notifyCompletion = useCallback((previous: TaskDto, undo: () => void) => {
    pushToast({
      title: tRef.current("workspace.taskCompleted"),
      description: previous.title,
      tone: "success",
      action: {
        label: tRef.current("workspace.undo"),
        onClick: () => {
          if (!isMountedRef.current) return;
          const current = tasksRef.current.find((task) => task.id === previous.id);
          if (current && (current.status !== "done" || current.isArchived)) return;
          undo();
        },
      },
    });
  }, [pushToast]);

  const handlePatchTask = useCallback(
    async (taskId: string, patch: UpdateTaskRequest, onSaved?: () => void): Promise<boolean> => {
      const mutationSeq = ++mutationSeqRef.current;
      const previousTasks = tasksRef.current;
      const previousDetached = detachedSelectedTaskRef.current;
      const previousTask =
        previousTasks.find((task) => task.id === taskId) ??
        (previousDetached?.id === taskId ? previousDetached : null);
      const playCompletionSound =
        patch.status === "done" && previousTask && previousTask.status !== "done"
          ? prepareTaskCompletionSound(completionSoundEnabledRef)
          : undefined;

      // Optimistic patch for common immediate fields
      const applyOptimistic = (item: TaskDto): TaskDto => {
        if (item.id !== taskId) return item;
        return {
          ...item,
          ...(patch.title !== undefined ? { title: patch.title } : {}),
          ...(patch.description !== undefined
            ? { description: patch.description }
            : {}),
          ...(patch.status !== undefined
            ? {
                status: patch.status,
                completedAt:
                  patch.status === "done" ? new Date().toISOString() : null,
              }
            : {}),
          ...(patch.priority !== undefined ? { priority: patch.priority } : {}),
          ...(patch.projectId !== undefined
            ? { projectId: patch.projectId }
            : {}),
          ...(patch.dueAt !== undefined ? { dueAt: patch.dueAt } : {}),
          ...(patch.remindAt !== undefined ? { remindAt: patch.remindAt } : {}),
          ...(patch.recurrenceRule !== undefined
            ? { recurrenceRule: patch.recurrenceRule }
            : {}),
          ...(patch.recurrenceInterval !== undefined
            ? { recurrenceInterval: patch.recurrenceInterval }
            : {}),
          ...(patch.recurrenceEndAt !== undefined
            ? { recurrenceEndAt: patch.recurrenceEndAt }
            : {}),
          ...(patch.assigneeId !== undefined
            ? {
                assigneeId: patch.assigneeId,
                assignee: patch.assigneeId
                  ? (() => {
                      const m = members.find(
                        (mem) => mem.userId === patch.assigneeId,
                      );
                      return m
                        ? {
                            userId: m.userId,
                            displayName: m.displayName,
                            avatarColor: m.avatarColor,
                            email: m.email,
                          }
                        : item.assignee;
                    })()
                  : null,
              }
            : {}),
          ...(patch.tagIds !== undefined
            ? {
                tags: tags.filter((tg) => patch.tagIds?.includes(tg.id)),
              }
            : {}),
        };
      };

      setTasks((prev) => prev.map(applyOptimistic));
      setDetachedSelectedTask((prev) =>
        prev && prev.id === taskId ? applyOptimistic(prev) : prev,
      );

      try {
        const result = await api.tasks.update(workspaceId, taskId, patch);
        if (!isMountedRef.current) return false;
        syncUpdatedTaskLocally(result.task);
        if (result.task.status === "done") playCompletionSound?.();
        if (result.spawnedRecurringTask) {
          notifyRecurringSpawn(result.spawnedRecurringTask);
        } else if (patch.status === "done" && result.task.status === "done" && previousTask && previousTask.status !== "done") {
          notifyCompletion(previousTask, () => void handlePatchTask(taskId, { status: previousTask.status }));
        }
        onSaved?.();
        void refreshCountsAndProjects();
        void refreshTasks({ silent: true });
        return true;
      } catch (err) {
        rollbackOrRefetch(mutationSeq, previousTasks, previousDetached);
        if (isMountedRef.current) {
          pushToast({
            title: tRef.current("workspace.updateTaskError"),
            description: getErrorMessage(err),
            tone: "error",
          });
        }
        return false;
      }
    },
    [
      members,
      tags,
      workspaceId,
      syncUpdatedTaskLocally,
      notifyRecurringSpawn,
      notifyCompletion,
      refreshCountsAndProjects,
      refreshTasks,
      rollbackOrRefetch,
      pushToast,
    ],
  );

  const handleToggleComplete = useCallback(
    (task: TaskDto) => {
      const nextStatus = task.status === "done" ? "todo" : "done";
      void handlePatchTask(task.id, { status: nextStatus });
    },
    [handlePatchTask],
  );

  const handleMoveCalendarTask = useCallback(async (task: TaskDto, day: Date) => {
    if (!task.dueAt) return;
    const dueAt = moveTaskDeadline(task.dueAt, day);
    if (!dueAt) {
      pushToast({ title: tRef.current("calendar.unavailableTime"), tone: "error" });
      return;
    }
    await handlePatchTask(task.id, { dueAt }, () => {
      if (!isDesktopViewportRef.current) {
        setCalendarDate((selected) => (
          toDateInputValue(selected.toISOString()) === toDateInputValue(task.dueAt) ? day : selected
        ));
      }
    });
  }, [handlePatchTask, pushToast]);

  const handleReorderTasks = useCallback(
    async (req: ReorderTasksRequest, optimisticTasks: TaskDto[]) => {
      const mutationSeq = ++mutationSeqRef.current;
      const previousTasks = tasksRef.current;
      const previousDetached = detachedSelectedTaskRef.current;
      const completing = req.status === "done"
        ? previousTasks.find((task) => task.id === req.movedTaskId && task.status !== "done")
        : undefined;
      const playCompletionSound = completing
        ? prepareTaskCompletionSound(completionSoundEnabledRef)
        : undefined;
      const shown = new Set(optimisticTasks.map(item => item.id));
      setTasks([...optimisticTasks, ...previousTasks.filter(item => !shown.has(item.id))]);
      try {
        const res = await api.tasks.reorder(workspaceId, req);
        if (!isMountedRef.current) return;
        if (
          completing &&
          res.items.some(
            (task) => task.id === req.movedTaskId && task.status === "done",
          )
        ) {
          playCompletionSound?.();
          if (!res.spawnedRecurringTask) {
            notifyCompletion(completing, () => void handlePatchTask(completing.id, { status: completing.status }));
          }
        }
        notifyRecurringSpawn(res.spawnedRecurringTask);
        void refreshCountsAndProjects();
        void refreshTasks({ silent: true });
      } catch (err) {
        rollbackOrRefetch(mutationSeq, previousTasks, previousDetached);
        if (isMountedRef.current) {
          if (
            err instanceof ApiError &&
            err.code === "TASK_ORDER_CONFLICT" &&
            mutationSeqRef.current === mutationSeq
          ) {
            void refreshTasks({ silent: true });
            void refreshCountsAndProjects();
          }
          pushToast({
            title: tRef.current("workspace.reorderTasksError"),
            description: getErrorMessage(err),
            tone: "error",
          });
        }
      }
    },
    [
      workspaceId,
      notifyRecurringSpawn,
      notifyCompletion,
      handlePatchTask,
      refreshCountsAndProjects,
      refreshTasks,
      rollbackOrRefetch,
      pushToast,
    ],
  );

  const refreshTasksRef = useRef(refreshTasks);
  refreshTasksRef.current = refreshTasks;

  const handleArchiveTask = useCallback(
    async (taskId: string) => {
      mutationSeqRef.current++;
      try {
        const updated = await api.tasks.archive(workspaceId, taskId);
        if (!isMountedRef.current || prevWorkspaceIdRef.current !== workspaceId) return;
        syncUpdatedTaskLocally(updated);
        if (selectedTaskIdRef.current === taskId) {
          setDetachedSelectedTask(reconcileTaskWithCurrentUser(updated, userRef.current));
        }
        void refreshTasksRef.current({ silent: true });
        void refreshCountsAndProjects();
        pushToast({ title: tRef.current("workspace.taskArchived"), tone: "success" });
      } catch (err) {
        if (isMountedRef.current && prevWorkspaceIdRef.current === workspaceId) {
          pushToast({
            title: tRef.current("workspace.archiveTaskError"),
            description: getErrorMessage(err),
            tone: "error",
          });
        }
      }
    },
    [workspaceId, syncUpdatedTaskLocally, refreshCountsAndProjects, pushToast],
  );

  const handleArchiveCompleted = async (taskIds: string[]) => {
    if (
      archiveCompletedInFlightRef.current ||
      archiveAllDisabled ||
      loadedTaskQuery !== taskQueryRef.current ||
      prevWorkspaceIdRef.current !== workspaceId
    ) return;

    archiveCompletedInFlightRef.current = true;
    setArchivingCompleted(true);
    mutationSeqRef.current++;
    try {
      const archivedTasks = new Map<string, TaskDto>();
      for (const taskId of taskIds) {
        try {
          const updated = await api.tasks.archive(workspaceId, taskId);
          archivedTasks.set(taskId, updated);
        } catch {
          // Keep processing the remaining tasks in this batch.
        }
      }

      if (!isMountedRef.current || prevWorkspaceIdRef.current !== workspaceId) return;

      if (taskQueryRef.current.view !== "archived") {
        setTasks((previous) => previous.filter((task) => !archivedTasks.has(task.id)));
      }
      const selectedId = selectedTaskIdRef.current;
      const selectedArchived = selectedId ? archivedTasks.get(selectedId) : undefined;
      if (selectedArchived) {
        setDetachedSelectedTask(reconcileTaskWithCurrentUser(selectedArchived, userRef.current));
      }

      void refreshTasksRef.current({ silent: true });
      void refreshCountsAndProjects();
      const count = archivedTasks.size;
      const failed = taskIds.length - count;
      pushToast({
        title: failed
          ? tRef.current("workspace.archiveCompletedWithFailures", { count, failed })
          : tRef.current("workspace.archiveCompletedSuccess", { count }),
        tone: failed ? "error" : "success",
      });
    } finally {
      archiveCompletedInFlightRef.current = false;
      if (isMountedRef.current) setArchivingCompleted(false);
    }
  };

  const handleSnoozeTask = useCallback(
    async (taskId: string, minutes: number) => {
      mutationSeqRef.current++;
      try {
        const updated = await api.tasks.snooze(workspaceId, taskId, {
          minutes,
        });
        if (!isMountedRef.current) return;
        syncUpdatedTaskLocally(updated);
        pushToast({
          title: tRef.current("workspace.snoozeTitle"),
          description:
            minutes < 60
              ? tRef.current("workspace.snoozeMinutes", { minutes })
              : minutes === 60
                ? tRef.current("workspace.snoozeOneHour")
                : tRef.current("workspace.snoozeTomorrow"),
          tone: "success",
        });
        void pollNotifications();
      } catch (err) {
        if (isMountedRef.current) {
          pushToast({
            title: tRef.current("workspace.snoozeError"),
            description: getErrorMessage(err),
            tone: "error",
          });
        }
      }
    },
    [workspaceId, syncUpdatedTaskLocally, pushToast, pollNotifications],
  );

  const handleDeleteTask = useCallback(
    async (taskId: string) => {
      const mutationSeq = ++mutationSeqRef.current;
      const previousTasks = tasksRef.current;
      const previousDetached = detachedSelectedTaskRef.current;
      const previousSelectedTaskId = selectedTaskIdRef.current;

      setTasks((prev) => prev.filter((t) => t.id !== taskId));
      if (previousSelectedTaskId === taskId) {
        setSelectedTaskId(null);
        setDetachedSelectedTask(null);
      } else if (previousDetached?.id === taskId) {
        setDetachedSelectedTask(null);
      }

      try {
        await api.tasks.delete(workspaceId, taskId);
        if (!isMountedRef.current) return;
        pushToast({
          title: tRef.current("workspace.taskDeleted"), tone: "info",
          action: {
            label: tRef.current("workspace.undo"),
            onClick: async () => {
              if (!isMountedRef.current || prevWorkspaceIdRef.current !== workspaceId) return;
              try {
                await apiRequest(`/workspaces/${workspaceId}/tasks/${taskId}/restore`, { method: "POST" });
                if (isMountedRef.current && prevWorkspaceIdRef.current === workspaceId) {
                  void refreshTasks({ silent: true });
                  void refreshCountsAndProjects();
                }
              } catch (err) { pushToast({ title: getErrorMessage(err), tone: "error" }); }
            },
          },
        });
        void refreshCountsAndProjects();
      } catch (err) {
        rollbackOrRefetch(mutationSeq, previousTasks, previousDetached, {
          selectedTaskId: previousSelectedTaskId,
        });
        if (isMountedRef.current) {
          pushToast({
            title: tRef.current("workspace.deleteTaskError"),
            description: getErrorMessage(err),
            tone: "error",
          });
        }
      }
    },
    [workspaceId, pushToast, refreshCountsAndProjects, refreshTasks, rollbackOrRefetch],
  );

  // Subtask mutations
  const updateTaskSubtasksLocally = useCallback(
    (
      taskId: string,
      updater: (subtasks: TaskDto["subtasks"]) => TaskDto["subtasks"],
    ) => {
      setTasks((prev) =>
        prev.map((t) =>
          t.id === taskId ? { ...t, subtasks: updater(t.subtasks) } : t,
        ),
      );
      setDetachedSelectedTask((prev) =>
        prev && prev.id === taskId
          ? { ...prev, subtasks: updater(prev.subtasks) }
          : prev,
      );
    },
    [],
  );

  const handleCreateSubtask = useCallback(
    async (taskId: string, title: string) => {
      mutationSeqRef.current++;
      try {
        const created = await api.subtasks.create(workspaceId, taskId, {
          title,
        });
        if (!isMountedRef.current) return;
        updateTaskSubtasksLocally(taskId, (list) => [...list, created]);
      } catch (err) {
        if (isMountedRef.current) {
          pushToast({
            title: tRef.current("workspace.createSubtaskError"),
            description: getErrorMessage(err),
            tone: "error",
          });
        }
      }
    },
    [workspaceId, updateTaskSubtasksLocally, pushToast],
  );

  const handleUpdateSubtask = useCallback(
    async (
      taskId: string,
      subtaskId: string,
      patch: { title?: string; isCompleted?: boolean },
    ) => {
      const mutationSeq = ++mutationSeqRef.current;
      const prevTasks = tasksRef.current;
      const prevDetached = detachedSelectedTaskRef.current;
      updateTaskSubtasksLocally(taskId, (list) =>
        list.map((s) => (s.id === subtaskId ? { ...s, ...patch } : s)),
      );
      try {
        const updated = await api.subtasks.update(
          workspaceId,
          taskId,
          subtaskId,
          patch,
        );
        if (!isMountedRef.current) return;
        updateTaskSubtasksLocally(taskId, (list) =>
          list.map((s) => (s.id === subtaskId ? updated : s)),
        );
      } catch (err) {
        rollbackOrRefetch(mutationSeq, prevTasks, prevDetached);
        if (isMountedRef.current) {
          pushToast({
            title: tRef.current("workspace.updateSubtaskError"),
            description: getErrorMessage(err),
            tone: "error",
          });
        }
      }
    },
    [workspaceId, updateTaskSubtasksLocally, rollbackOrRefetch, pushToast],
  );

  const handleReorderSubtasks = useCallback(
    async (taskId: string, orderedSubtaskIds: string[]) => {
      const mutationSeq = ++mutationSeqRef.current;
      const prevTasks = tasksRef.current;
      const prevDetached = detachedSelectedTaskRef.current;
      updateTaskSubtasksLocally(taskId, (list) => {
        const byId = new Map(list.map((s) => [s.id, s]));
        return orderedSubtaskIds
          .map((id, idx) => {
            const found = byId.get(id);
            return found ? { ...found, position: idx } : null;
          })
          .filter((s): s is NonNullable<typeof s> => s !== null);
      });
      try {
        const res = await api.subtasks.reorder(workspaceId, taskId, {
          orderedSubtaskIds,
        });
        if (!isMountedRef.current) return;
        updateTaskSubtasksLocally(taskId, () => res.items);
      } catch (err) {
        rollbackOrRefetch(mutationSeq, prevTasks, prevDetached);
        if (isMountedRef.current) {
          pushToast({
            title: tRef.current("workspace.reorderSubtasksError"),
            description: getErrorMessage(err),
            tone: "error",
          });
        }
      }
    },
    [workspaceId, updateTaskSubtasksLocally, rollbackOrRefetch, pushToast],
  );

  const handleDeleteSubtask = useCallback(
    async (taskId: string, subtaskId: string) => {
      const mutationSeq = ++mutationSeqRef.current;
      const prevTasks = tasksRef.current;
      const prevDetached = detachedSelectedTaskRef.current;
      updateTaskSubtasksLocally(taskId, (list) =>
        list.filter((s) => s.id !== subtaskId),
      );
      try {
        await api.subtasks.delete(workspaceId, taskId, subtaskId);
      } catch (err) {
        rollbackOrRefetch(mutationSeq, prevTasks, prevDetached);
        if (isMountedRef.current) {
          pushToast({
            title: tRef.current("workspace.deleteSubtaskError"),
            description: getErrorMessage(err),
            tone: "error",
          });
        }
      }
    },
    [workspaceId, updateTaskSubtasksLocally, rollbackOrRefetch, pushToast],
  );

  // Member role change / removal sync
  const handleMembersChanged = useCallback(
    async (removedUserId?: string) => {
      await refreshMetadata();
      if (!isMountedRef.current) return;
      if (removedUserId) {
        mutationSeqRef.current++;
        setTasks((prev) =>
          prev.map((t) =>
            t.assigneeId === removedUserId
              ? { ...t, assigneeId: null, assignee: null }
              : t,
          ),
        );
        setDetachedSelectedTask((prev) =>
          prev && prev.assigneeId === removedUserId
            ? { ...prev, assigneeId: null, assignee: null }
            : prev,
        );
        setFilters((prev) =>
          prev.assigneeId === removedUserId ? { ...prev, assigneeId: "" } : prev,
        );
        void refreshTasks({ silent: true });
      }
    },
    [refreshMetadata, refreshTasks, setFilters],
  );

  // Project & Tag sidebar mutations (Admin only)
  const handleToggleArchiveProject = useCallback(
    async (project: ProjectDto) => {
      try {
        const updated = await api.projects.update(workspaceId, project.id, {
          isArchived: !project.isArchived,
        });
        if (!isMountedRef.current) return;
        setProjects((prev) =>
          prev.map((p) => (p.id === updated.id ? updated : p)),
        );
        pushToast({
          title: updated.isArchived
            ? tRef.current("workspace.projectArchived")
            : tRef.current("workspace.projectRestored"),
          tone: "info",
        });
      } catch (err) {
        if (isMountedRef.current) {
          pushToast({
            title: tRef.current("workspace.projectUpdateError"),
            description: getErrorMessage(err),
            tone: "error",
          });
        }
      }
    },
    [workspaceId, pushToast],
  );

  const handleDeleteProject = useCallback(
    async (project: ProjectDto) => {
      try {
        await api.projects.delete(workspaceId, project.id);
        if (!isMountedRef.current) return;
        mutationSeqRef.current++;
        setProjects((prev) => prev.filter((p) => p.id !== project.id));
        const clearProject = (task: TaskDto): TaskDto =>
          task.projectId === project.id ? { ...task, projectId: null } : task;
        setTasks((prev) => prev.map(clearProject));
        setDetachedSelectedTask((prev) => (prev ? clearProject(prev) : prev));
        if (
          navigation.kind === "project" &&
          navigation.projectId === project.id
        ) {
          handleSelectNavigation({ kind: "view", view: "inbox" });
        }
        void refreshCountsAndProjects();
        void refreshTasks({ silent: true });
        pushToast({
          title: tRef.current("workspace.projectDeleted", {
            name: project.name,
          }),
          description: tRef.current("workspace.projectDeletedDesc"),
          tone: "info",
        });
      } catch (err) {
        if (isMountedRef.current) {
          pushToast({
            title: tRef.current("workspace.projectDeleteError"),
            description: getErrorMessage(err),
            tone: "error",
          });
        }
      }
    },
    [
      workspaceId,
      navigation,
      handleSelectNavigation,
      refreshCountsAndProjects,
      refreshTasks,
      pushToast,
    ],
  );

  const handleDeleteTag = useCallback(
    async (tag: TagDto) => {
      try {
        await api.tags.delete(workspaceId, tag.id);
        if (!isMountedRef.current) return;
        mutationSeqRef.current++;
        setTags((prev) => prev.filter((t) => t.id !== tag.id));
        const removeTag = (task: TaskDto): TaskDto =>
          task.tags.some((tg) => tg.id === tag.id)
            ? { ...task, tags: task.tags.filter((tg) => tg.id !== tag.id) }
            : task;
        setTasks((prev) => prev.map(removeTag));
        setDetachedSelectedTask((prev) => (prev ? removeTag(prev) : prev));
        if (filters.tagId === tag.id) {
          setFilters((prev) => ({ ...prev, tagId: "" }));
        }
        void refreshTasks({ silent: true });
        pushToast({
          title: tRef.current("workspace.tagDeleted", { name: tag.name }),
          tone: "info",
        });
      } catch (err) {
        if (isMountedRef.current) {
          pushToast({
            title: tRef.current("workspace.tagDeleteError"),
            description: getErrorMessage(err),
            tone: "error",
          });
        }
      }
    },
    [workspaceId, filters.tagId, refreshTasks, pushToast, setFilters],
  );

  // Notification center handlers
  const handleCompletionSoundChange = (enabled: boolean) => {
    completionSoundEnabledRef.current = enabled;
    setCompletionSoundEnabled(enabled);
    try {
      window.localStorage.setItem(COMPLETION_SOUND_KEY, String(enabled));
    } catch {
      // Ignore storage errors while applying the preference for this session.
    }
  };

  const handleToggleDesktopNotifications = useCallback(async () => {
    const enable = !desktopNotifEnabled || desktopPermission !== "granted";
    if (enable) {
      let permission = readLiveDesktopNotificationPermission();
      if (permission === "default") {
        try {
          permission = await window.Notification.requestPermission();
        } catch {
          permission = readLiveDesktopNotificationPermission();
        }
        if (!isMountedRef.current) return;
      }
      setDesktopPermission(permission);
      if (permission === "default") {
        pushToast({
          title: tRef.current("workspace.desktopPermissionNeeded"),
          description: tRef.current("workspace.desktopPermissionHelp"),
          tone: "info",
        });
      }
      if (permission !== "granted") return;
    }

    setDesktopNotifEnabled(enable);
    try {
      window.localStorage.setItem(DESKTOP_NOTIF_KEY, String(enable));
    } catch {
      // ignore
    }
    if (enable) {
      pushToast({
        title: tRef.current("workspace.desktopEnabled"),
        tone: "success",
      });
    }
  }, [desktopNotifEnabled, desktopPermission, pushToast]);

  const handleMarkNotificationRead = useCallback(
    async (notificationId: string) => {
      const existing = notificationsRef.current.find(
        (n) => n.id === notificationId,
      );
      if (existing?.isRead || markingReadIdsRef.current.has(notificationId)) {
        return;
      }
      markingReadIdsRef.current.add(notificationId);
      try {
        const updated = await api.notifications.markRead(
          workspaceId,
          notificationId,
        );
        if (!isMountedRef.current) return;
        const current = notificationsRef.current.find(
          (n) => n.id === updated.id,
        );
        const wasUnread = current ? !current.isRead : !existing?.isRead;
        setNotifications((prev) =>
          prev.map((n) => (n.id === updated.id ? updated : n)),
        );
        if (wasUnread && updated.isRead) {
          setUnreadCount((prev) => Math.max(0, prev - 1));
        }
      } catch (err) {
        if (isMountedRef.current) {
          pushToast({
            title: tRef.current("workspace.markReadError"),
            description: getErrorMessage(err),
            tone: "error",
          });
        }
      } finally {
        markingReadIdsRef.current.delete(notificationId);
      }
    },
    [workspaceId, pushToast],
  );

  const handleMarkAllNotificationsRead = useCallback(async () => {
    try {
      await api.notifications.markAllRead(workspaceId);
      if (!isMountedRef.current) return;
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch (err) {
      if (isMountedRef.current) {
        pushToast({
          title: tRef.current("workspace.markAllReadError"),
          description: getErrorMessage(err),
          tone: "error",
        });
      }
    }
  }, [workspaceId, pushToast]);

  const handleClearReadNotifications = useCallback(async () => {
    try {
      await api.notifications.clearRead(workspaceId);
      if (!isMountedRef.current || prevWorkspaceIdRef.current !== workspaceId) return;
      setNotifications((prev) => prev.filter((notification) => !notification.isRead));
      void pollNotifications();
      pushToast({ title: tRef.current("workspace.clearReadSuccess"), tone: "success" });
    } catch (err) {
      if (isMountedRef.current && prevWorkspaceIdRef.current === workspaceId) {
        pushToast({
          title: tRef.current("workspace.clearReadError"),
          description: getErrorMessage(err),
          tone: "error",
        });
      }
    }
  }, [workspaceId, pollNotifications, pushToast]);

  const getLiveMobileMenuTrigger = useCallback(
    () =>
      settingsPageOpen
        ? settingsMobileMenuRef.current
        : headerMobileMenuRef.current,
    [settingsPageOpen],
  );

  const getLiveExpandSidebarTrigger = useCallback(
    () =>
      settingsPageOpen
        ? settingsExpandSidebarRef.current
        : headerExpandSidebarRef.current,
    [settingsPageOpen],
  );

  const resolveNotificationReturnFocus = useCallback(
    () =>
      resolveFocusTarget([
        notificationReturnFocusRef.current,
        isDesktopViewport && !desktopSidebarCollapsed
          ? notificationTriggerEl
          : null,
        isDesktopViewport && desktopSidebarCollapsed
          ? getLiveExpandSidebarTrigger()
          : null,
        !isDesktopViewport ? getLiveMobileMenuTrigger() : null,
        getLiveExpandSidebarTrigger(),
        getLiveMobileMenuTrigger(),
      ]),
    [
      isDesktopViewport,
      desktopSidebarCollapsed,
      notificationTriggerEl,
      getLiveExpandSidebarTrigger,
      getLiveMobileMenuTrigger,
    ],
  );

  const handleJumpToNotificationTask = useCallback(
    async (notification: NotificationDto) => {
      if (!notification.isRead) {
        void handleMarkNotificationRead(notification.id);
      }
      if (!notification.taskId) return;
      setNotificationsOpen(false);

      const inCurrentList = tasksRef.current.find(
        (t) => t.id === notification.taskId,
      );
      if (inCurrentList) {
        showTaskPage();
        setSelectedTaskId(inCurrentList.id);
        return;
      }

      try {
        const fullTask = reconcileTaskWithCurrentUser(
          await api.tasks.get(workspaceId, notification.taskId),
          userRef.current,
        );
        if (!isMountedRef.current) return;
        showTaskPage();
        setDetachedSelectedTask(fullTask);
        setSelectedTaskId(fullTask.id);
      } catch (err) {
        if (isMountedRef.current) {
          pushToast({
            title: tRef.current("workspace.taskUnavailable"),
            description: getErrorMessage(err),
            tone: "error",
          });
          restoreFocusIfLost([resolveNotificationReturnFocus]);
        }
      }
    },
    [
      workspaceId,
      handleMarkNotificationRead,
      pushToast,
      showTaskPage,
      resolveNotificationReturnFocus,
    ],
  );

  function showTask(task: TaskDto) {
    if (task.workspaceId !== prevWorkspaceIdRef.current) return;
    setDetachedSelectedTask(task);
    setSelectedTaskId(task.id);
  }

  function reloadWorkspaceTasks() {
    if (!isMountedRef.current || prevWorkspaceIdRef.current !== workspaceId) return;
    mutationSeqRef.current++;
    void refreshCountsAndProjects();
    void refreshTasks({ silent: true });
  }

  useEffect(() => {
    let disposed = false;
    async function openLink() {
      const hash = window.location.hash;
      const link = /^#task\/([\da-f-]{36})\/([\da-f-]{36})$/i.exec(hash);
      if (!link) return;
      const [, wid, id] = link;
      if (wid !== workspaceId && workspaces.some(w => w.id === wid)) {
        onSelectWorkspace(wid);
        return;
      }
      try {
        if (wid !== workspaceId) throw new Error(tRef.current("workspace.taskUnavailable"));
        const task = await api.tasks.get(wid, id);
        if (disposed || window.location.hash !== hash) return;
        showTaskPage();
        showTask(task);
      } catch (err) {
        if (!disposed) pushToast({ title: getErrorMessage(err), tone: "error" });
      } finally {
        if (!disposed && window.location.hash === hash) {
          replaceHistoryState(window.history.state, window.location.pathname + window.location.search);
        }
      }
    }
    void openLink();
    window.addEventListener("hashchange", openLink);
    return () => { disposed = true; window.removeEventListener("hashchange", openLink); };
  }, [workspaceId, workspaces, onSelectWorkspace, pushToast, showTaskPage]);

  const getActiveSidebarTrigger = useCallback(
    (
      selector: string,
      matchAttr?: { name: string; value: string },
    ): HTMLElement | null => {
      const surface = mobileSidebarOpen
        ? '[data-sidebar-surface="mobile"]'
        : isDesktopViewport
          ? '[data-sidebar-surface="desktop"]'
          : null;
      if (surface) {
        const scoped = queryLiveSidebarTrigger(
          `${surface} ${selector}`,
          matchAttr,
        );
        if (scoped) return scoped;
      }
      return isDesktopViewport
        ? queryLiveSidebarTrigger(selector, matchAttr)
        : null;
    },
    [mobileSidebarOpen, isDesktopViewport],
  );

  // Restore focus cleanly to a live task-view control when leaving Settings (including CommandPalette -> Settings -> Back)
  useEffect(() => {
    const wasOpen = wasSettingsOpenRef.current;
    wasSettingsOpenRef.current = settingsPageOpen;
    if (!wasOpen || settingsPageOpen || pendingQuickAddFocusRef.current) {
      return;
    }

    const saved = settingsReturnFocusRef.current;
    settingsReturnFocusRef.current = null;

    if (typeof document === "undefined") return;
    const active = document.activeElement;
    if (active !== document.body && active !== document.documentElement) {
      return;
    }
    if (document.querySelector('[role="dialog"], [role="alertdialog"]')) {
      return;
    }

    const savedEl = saved?.element ?? null;
    if (
      savedEl &&
      (isFocusableLiveElement(savedEl) ||
        (saved?.wasDesktop === isDesktopViewport &&
          isConnectedUnstyledVisible(savedEl)))
    ) {
      savedEl.focus({ preventScroll: true });
      return;
    }

    const fallback = resolveFocusTarget([
      () => getActiveSidebarTrigger('[data-sidebar-trigger="account-menu"]'),
      () => headerExpandSidebarRef.current,
      () => headerMobileMenuRef.current,
    ]);
    fallback?.focus({ preventScroll: true });
  }, [settingsPageOpen, isDesktopViewport, getActiveSidebarTrigger]);

  return (
    <AppShell>
      <Sidebar
        user={effectiveUser}
        workspaces={workspaces}
        activeWorkspace={activeWorkspace}
        summary={summary}
        projects={projects}
        tags={tags}
        navigation={navigation}
        savedViews={savedViews}
        activePersonalViewId={isPersonalView ? personalViewId : null}
        onSelectPersonalView={selectPersonalView}
        selectedTagFilterId={filters.tagId || null}
        unreadNotifications={unreadCount}
        isCollapsedDesktop={desktopSidebarCollapsed}
        isOpenMobile={mobileSidebarOpen}
        settingsPageOpen={settingsPageOpen}
        notificationTriggerRef={setNotificationTriggerEl}
        mobileReturnFocusTo={getLiveMobileMenuTrigger}
        onToggleCollapseDesktop={() =>
          setDesktopSidebarCollapsed((prev) => !prev)
        }
        onCloseMobile={() => setMobileSidebarOpen(false)}
        onSelectWorkspace={(id) => {
          showTaskPage();
          onSelectWorkspace(id);
        }}
        onSelectNavigation={navigateToTasks}
        onToggleTagFilter={(tagId) => {
          showTaskPage();
          setFilters((prev) => ({
            ...prev,
            tagId: prev.tagId === tagId ? "" : tagId,
          }));
        }}
        onOpenCommandPalette={openCommandPalette}
        onOpenNotifications={() => {
          const fromMobile = mobileSidebarOpen || !isDesktopViewport;
          notificationReturnFocusRef.current = fromMobile
            ? getLiveMobileMenuTrigger()
            : notificationTriggerEl;
          setMobileSidebarOpen(false);
          setNotificationsOpen(true);
          void pollNotifications();
        }}
        onOpenSettings={(returnFocusTo) =>
          openSettingsPage(undefined, returnFocusTo)
        }
        onOpenTeamModal={(tab) => {
          teamModalReturnFocusRef.current =
            tab === "general"
              ? getActiveSidebarTrigger('[data-sidebar-trigger="team-settings"]')
              : getActiveSidebarTrigger(
                  '[data-sidebar-trigger="workspace-switcher"]',
                );
          setTeamModal({ open: true, tab });
        }}
        onCreateProject={() => {
          projectModalReturnFocusRef.current = getActiveSidebarTrigger(
            '[data-sidebar-trigger="new-project"]',
          );
          setProjectModal({ open: true, editing: null });
        }}
        onEditProject={(project) => {
          projectModalReturnFocusRef.current = getActiveSidebarTrigger(
            "[data-project-options-trigger]",
            { name: "data-project-options-trigger", value: project.id },
          );
          setProjectModal({ open: true, editing: project });
        }}
        onToggleArchiveProject={(p) => void handleToggleArchiveProject(p)}
        onDeleteProject={(p) => void handleDeleteProject(p)}
        onCreateTag={() => {
          tagModalReturnFocusRef.current = getActiveSidebarTrigger(
            '[data-sidebar-trigger="new-tag"]',
          );
          setTagModal({ open: true, editing: null });
        }}
        onEditTag={(tag) => {
          tagModalReturnFocusRef.current = getActiveSidebarTrigger(
            "[data-tag-edit-trigger]",
            { name: "data-tag-edit-trigger", value: tag.id },
          );
          setTagModal({ open: true, editing: tag });
        }}
        onDeleteTag={(t) => void handleDeleteTag(t)}
        onLogout={onLogout}
      />

      {/* Main Content Pane */}
      <div ref={setWorkspaceContainer} className="relative flex min-w-0 flex-1">
        <AppMain hidden={settingsPageOpen}>
          <SiteNotice userId={user.id} />
          <WorkspaceHeader
            navigation={navigation}
            activeProject={activeProject}
            displayMode={effectiveDisplayMode}
            personalView={isPersonalView ? {
              title: selectedSavedView?.name ?? t("savedViews.mine"),
              mine: isMyTasks,
              presentation: personalPresentation,
              includeCompleted,
              onChangePresentation: setPersonalPresentation,
            } : undefined}
            onSaveView={isDoneView ? undefined : openSavedViewDialog}
            editingSavedView={Boolean(editableView)}
            filters={filters}
            members={members}
            tags={tags}
            taskCount={loadedTaskQuery === taskQuery ? visibleTasks.length : null}
            completedTaskCount={loadedTaskQuery === taskQuery && !isCalendarView && effectiveDisplayMode === "board"
              ? visibleTasks.filter((task) => task.status === "done").length
              : undefined}
            sidebarCollapsedDesktop={desktopSidebarCollapsed}
            onExpandDesktopSidebar={() => setDesktopSidebarCollapsed(false)}
            onChangeDisplayMode={handleChangeDisplayMode}
            onChangeFilters={setFilters}
            onNewTaskClick={focusNewTask}
            onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
            mobileMenuTriggerRef={headerMobileMenuRef}
            expandSidebarTriggerRef={headerExpandSidebarRef}
          />

          <div className="flex-1 overflow-y-auto px-4 pt-2 [scrollbar-gutter:stable] sm:px-6 md:pt-4">
            <WorkspaceTools
              key={workspaceId}
              workspaceId={workspaceId}
              userId={user.id}
              members={members}
              projects={projects}
              tags={tags}
              tasks={loadedTaskQuery === taskQuery && !tasksError ? visibleTasks : []}
              rules={filters.advanced}
              onApply={advanced => setFilters({ ...filters, advanced })}
              onChanged={reloadWorkspaceTasks}
              onSelect={showTask}
            />
            {tasksError && (
              <div
                role="alert"
                className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-destructive/25 bg-destructive-soft px-4 py-3 text-xs text-destructive"
              >
                <span className="flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  {tasksError}
                </span>
                <Button
                  variant="outline"
                  size="xs"
                  onClick={() => void refreshTasks()}
                  className="h-7 px-2.5 text-xs"
                >
                  <RefreshCw className="h-3 w-3" />
                  {t("common.retry")}
                </Button>
              </div>
            )}

            {isCalendarView ? (
              <TaskCalendarView
                date={calendarDate}
                mode={calendarMode}
                tasks={loadedTaskQuery === taskQuery ? visibleTasks : []}
                onPatchTask={handlePatchTask}
                loading={tasksLoading || (loadedTaskQuery !== taskQuery && !tasksError)}
                onChangeDate={setCalendarDate}
                onChangeMode={setCalendarMode}
                onAddTask={openCalendarComposer}
                onSelectTask={(task) => {
                  setDetachedSelectedTask(task);
                  setSelectedTaskId(task.id);
                }}
                onMoveTask={handleMoveCalendarTask}
              />
            ) : effectiveDisplayMode === "list" ? (
              <div className="task-list-width">
                {isArchivedView && (
                  <div className="relative mb-4 sm:max-w-sm">
                    <Search
                      className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <Input
                      type="search"
                      value={archiveSearch}
                      onChange={(event) => setArchiveSearch(event.target.value)}
                      aria-label={t("taskList.archiveSearch")}
                      placeholder={t("taskList.archiveSearch")}
                      className="pl-9 max-md:h-11"
                    />
                  </div>
                )}
                {!isDoneView && (
                  <QuickAddBar
                    inputRef={quickAddRef}
                    navigation={navigation}
                    projects={projects}
                    members={members}
                    defaultStatus={filters.status || "todo"}
                    defaultAssigneeId={isMyTasks ? user.id : undefined}
                    onCreateTask={handleCreateTask}
                  />
                )}

                <TaskListView
                  onAddTask={focusNewTask}
                  tasks={isPersonalView && loadedTaskQuery !== taskQuery ? [] : visibleTasks}
                  projectsById={projectsById}
                  navigation={navigation}
                  selectedTaskId={selectedTaskId}
                  hasActiveFilters={hasActiveFilters}
                  loading={tasksLoading || (isPersonalView && loadedTaskQuery !== taskQuery && !tasksError)}
                  density={listDensity}
                  onSelectTask={(id) => setSelectedTaskId(id)}
                  onChangeTaskStatus={(id, status) =>
                    void handlePatchTask(id, { status })
                  }
                  onArchiveTask={handleArchiveTask}
                  onReorderTasks={(req, optimistic) =>
                    void handleReorderTasks(req, optimistic)
                  }
                  onResetFilters={() => {
                    setFilters({ ...EMPTY_TASK_FILTERS, assigneeId: isMyTasks ? "me" : "" });
                    if (isArchivedView) setArchiveSearch("");
                  }}
                />
              </div>
            ) : (
              <KanbanBoardView
                tasks={visibleTasks}
                onPatchTask={handlePatchTask}
                projectsById={projectsById}
                members={members}
                navigation={navigation}
                selectedTaskId={selectedTaskId}
                loading={tasksLoading}
                addRequested={boardAddRequested && !commandPaletteOpen && !settingsPageOpen}
                onAddRequestHandled={handleBoardAddRequestHandled}
                onSelectTask={(id) => setSelectedTaskId(id)}
                onToggleComplete={handleToggleComplete}
                onArchiveTask={handleArchiveTask}
                onArchiveAll={handleArchiveCompleted}
                archiveAllDisabled={archiveAllDisabled}
                archivingCompleted={archivingCompleted}
                onCreateTask={handleCreateTask}
                onReorderTasks={(req, optimistic) =>
                  void handleReorderTasks(req, optimistic)
                }
              />
            )}
          </div>
        </AppMain>

        {settingsPageOpen && (
          <SettingsPage
            activeSection={settingsSection}
            onSelectSection={handleSelectSettingsSection}
            focusHeadingSeq={settingsFocusSeq}
            restoreFocusOnUnmount={false}
            user={effectiveUser}
            workspaces={workspaces}
            activeWorkspace={activeWorkspace}
            taskDetailsPlacement={taskDetailsPlacement}
            taskDetailsWidth={taskDetailsWidth}
            listDensity={listDensity}
            defaultView={defaultView}
            desktopNotifEnabled={desktopNotifEnabled}
            desktopNotifSupported={
              desktopPermission !== "unsupported" &&
              desktopPermission !== "insecure"
            }
            desktopNotifPermission={desktopPermission}
            completionSoundEnabled={completionSoundEnabled}
            unreadNotifications={unreadCount}
            sidebarCollapsedDesktop={desktopSidebarCollapsed}
            onChangeThemeMode={handleThemeModeChange}
            onChangeThemePalette={handleThemePaletteChange}
            onChangeLiquidGlass={handleLiquidGlassChange}
            onChangeTaskDetailsPlacement={handleTaskDetailsPlacementChange}
            onChangeTaskDetailsWidth={handleTaskDetailsWidthChange}
            onChangeListDensity={handleListDensityChange}
            onChangeDefaultView={handleDefaultViewChange}
            onChangeLocale={handleLocaleChange}
            onUpdateProfile={handleUpdateProfile}
            onChangePassword={onChangePassword}
            onUserUpdated={handleUserUpdated}
            onLogout={onLogout}
            onToggleDesktopNotifications={handleToggleDesktopNotifications}
            onChangeCompletionSound={handleCompletionSoundChange}
            onDesktopPermissionChange={setDesktopPermission}
            onOpenNotifications={() => {
              const active = document.activeElement;
              notificationReturnFocusRef.current = isFocusableLiveElement(active)
                ? active
                : null;
              setNotificationsOpen(true);
              void pollNotifications();
            }}
            onSelectWorkspace={(id) => {
              showTaskPage();
              onSelectWorkspace(id);
            }}
            onOpenTeamModal={(tab) => {
              const active = document.activeElement;
              teamModalReturnFocusRef.current = isFocusableLiveElement(active)
                ? active
                : null;
              setTeamModal({ open: true, tab });
            }}
            onBack={returnToTasks}
            onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
            onExpandDesktopSidebar={() => setDesktopSidebarCollapsed(false)}
            mobileMenuTriggerRef={settingsMobileMenuRef}
            expandSidebarTriggerRef={settingsExpandSidebarRef}
          />
        )}
      </div>

      {/* Task Detail Modal */}
      {!settingsPageOpen && selectedTask && (
        <TaskInspector
          key={selectedTask.id}
          task={selectedTask}
          placement={taskDetailsPlacement}
          width={taskDetailsWidth}
          user={effectiveUser}
          workspaceRole={activeWorkspace.role}
          projects={projects}
          tags={tags}
          members={members}
          onClose={() => setSelectedTaskId(null)}
          onPatchTask={handlePatchTask}
          onArchiveTask={handleArchiveTask}
          onSnoozeTask={handleSnoozeTask}
          onDeleteTask={handleDeleteTask}
          onCopied={task => { reloadWorkspaceTasks(); showTask(task); }}
          onCreateSubtask={handleCreateSubtask}
          onUpdateSubtask={handleUpdateSubtask}
          onReorderSubtasks={handleReorderSubtasks}
          onDeleteSubtask={handleDeleteSubtask}
        />
      )}

      <Dialog open={Boolean(calendarComposerDay && isCalendarView && !settingsPageOpen)} onOpenChange={(open) => {
        if (!open) setCalendarComposerDay(null);
      }}>
        {calendarComposerDay && (
          <DialogContent
            aria-describedby={undefined}
            className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl"
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              focusQuickAddInput();
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              restoreFocusIfLost([calendarComposerTriggerRef.current, getLiveMobileMenuTrigger]);
            }}
          >
            <DialogTitle>{t("header.newTask")}</DialogTitle>
            <QuickAddBar
              inputRef={quickAddRef}
              navigation={navigation}
              projects={projects}
              members={members}
              defaultDueAt={fromDateInputEndOfDay(toDateInputValue(calendarComposerDay.toISOString()))}
              defaultStatus={filters.status || "todo"}
              defaultAssigneeId={isMyTasks ? user.id : undefined}
              onCancel={() => setCalendarComposerDay(null)}
              onCreateTask={async (request) => {
                await handleCreateTask(request);
                setCalendarComposerDay(null);
              }}
            />
          </DialogContent>
        )}
      </Dialog>

      {savedViewDialogOpen && !settingsPageOpen && (
        <SavedTaskViewDialog
          initialName={editableView?.name ?? ""}
          initialStorage={editableView?.ownerId ? editableView.shared ? "team" : "account" : "browser"}
          onSave={saveCurrentView}
          onDelete={editableView ? deleteCurrentSavedView : undefined}
          onClose={() => setSavedViewDialogOpen(false)}
          onRestoreFocus={() => restoreFocusIfLost([savedViewTriggerRef.current, getLiveMobileMenuTrigger])}
        />
      )}

      {/* Modals & Overlays */}
      <CommandPalette
        open={commandPaletteOpen}
        workspaceId={workspaceId}
        projects={projects}
        displayMode={effectiveDisplayMode}
        archiveView={isArchivedView}
        calendarView={isCalendarView || isPersonalView}
        savedViews={savedViews}
        onSelectPersonalView={selectPersonalView}
        returnFocusTo={() =>
          resolveFocusTarget([
            commandPaletteOpenerRef.current,
            getActiveSidebarTrigger('[data-sidebar-trigger="command-palette"]'),
            getLiveExpandSidebarTrigger(),
            getLiveMobileMenuTrigger(),
          ])
        }
        onClose={() => setCommandPaletteOpen(false)}
        onSelectTask={(task) => {
          showTaskPage();
          setDetachedSelectedTask(
            reconcileTaskWithCurrentUser(task, userRef.current),
          );
          setSelectedTaskId(task.id);
        }}
        onSelectNavigation={navigateToTasks}
        onQuickAdd={focusNewTask}
        onQuickAddFocus={focusQuickAddInput}
        onToggleDisplayMode={() => {
          showTaskPage();
          handleChangeDisplayMode(displayMode === "list" ? "board" : "list");
        }}
        onCycleTheme={handleCycleTheme}
        liquidGlassEnabled={liquidGlassEnabled}
        onToggleLiquidGlass={handleToggleLiquidGlass}
        onToggleLanguage={handleLocaleToggle}
        onOpenSettings={() =>
          openSettingsPage(undefined, commandPaletteOpenerRef.current)
        }
        onSettingsFocus={() => setSettingsFocusSeq((seq) => seq + 1)}
        onOpenTeamSettings={() => {
          teamModalReturnFocusRef.current = commandPaletteOpenerRef.current;
          setTeamModal({ open: true, tab: "general" });
        }}
        onOpenNotifications={() => {
          notificationReturnFocusRef.current = commandPaletteOpenerRef.current;
          setNotificationsOpen(true);
          void pollNotifications();
        }}
      />

      <NotificationCenter
        open={notificationsOpen}
        notifications={notifications}
        unreadCount={unreadCount}
        desktopEnabled={desktopNotifEnabled}
        desktopSupported={
          desktopPermission !== "unsupported" && desktopPermission !== "insecure"
        }
        desktopPermission={desktopPermission}
        workspaceContainer={workspaceContainer}
        returnFocusTo={resolveNotificationReturnFocus}
        onClose={() => setNotificationsOpen(false)}
        onToggleDesktop={handleToggleDesktopNotifications}
        onMarkRead={handleMarkNotificationRead}
        onMarkAllRead={handleMarkAllNotificationsRead}
        onClearRead={handleClearReadNotifications}
        onJumpToTask={handleJumpToNotificationTask}
        onSnoozeNotificationTask={handleSnoozeTask}
      />

      <TeamSettingsModal
        open={teamModal.open}
        initialTab={teamModal.tab}
        user={effectiveUser}
        workspace={activeWorkspace}
        members={members}
        returnFocusTo={() =>
          resolveFocusTarget([
            teamModalReturnFocusRef.current,
            getActiveSidebarTrigger(
              '[data-sidebar-trigger="workspace-switcher"]',
            ),
            getLiveExpandSidebarTrigger(),
            getLiveMobileMenuTrigger(),
          ])
        }
        onClose={() => setTeamModal((prev) => ({ ...prev, open: false }))}
        onWorkspaceUpdated={onWorkspaceUpdated}
        onWorkspaceCreatedOrJoined={(ws) => {
          showTaskPage();
          onWorkspaceCreatedOrJoined(ws);
        }}
        onLeftWorkspace={onLeftWorkspace}
        onRefreshWorkspaces={onRefreshWorkspaces}
        onMembersChanged={handleMembersChanged}
        onOpenSettings={(section) =>
          openSettingsPage(section, teamModalReturnFocusRef.current)
        }
        onSettingsFocus={() => setSettingsFocusSeq((seq) => seq + 1)}
      />

      <ProjectModal
        open={projectModal.open}
        workspaceId={workspaceId}
        editingProject={projectModal.editing}
        returnFocusTo={() =>
          resolveFocusTarget([
            projectModalReturnFocusRef.current,
            projectModal.editing
              ? getActiveSidebarTrigger("[data-project-options-trigger]", {
                  name: "data-project-options-trigger",
                  value: projectModal.editing.id,
                })
              : getActiveSidebarTrigger('[data-sidebar-trigger="new-project"]'),
            getActiveSidebarTrigger(
              '[data-sidebar-trigger="workspace-switcher"]',
            ),
            getLiveExpandSidebarTrigger(),
            getLiveMobileMenuTrigger(),
          ])
        }
        onClose={() => setProjectModal({ open: false, editing: null })}
        onSaved={(project, isNew) => {
          setProjects((prev) =>
            isNew
              ? [...prev, project]
              : prev.map((p) => (p.id === project.id ? project : p)),
          );
          if (isNew) {
            navigateToTasks({ kind: "project", projectId: project.id });
          }
          pushToast({
            title: isNew
              ? t("workspace.projectCreated", { name: project.name })
              : t("workspace.projectUpdated", { name: project.name }),
            tone: "success",
          });
        }}
      />

      <TagModal
        open={tagModal.open}
        workspaceId={workspaceId}
        editingTag={tagModal.editing}
        returnFocusTo={() =>
          resolveFocusTarget([
            tagModalReturnFocusRef.current,
            tagModal.editing
              ? getActiveSidebarTrigger("[data-tag-edit-trigger]", {
                  name: "data-tag-edit-trigger",
                  value: tagModal.editing.id,
                })
              : getActiveSidebarTrigger('[data-sidebar-trigger="new-tag"]'),
            getActiveSidebarTrigger(
              '[data-sidebar-trigger="workspace-switcher"]',
            ),
            getLiveExpandSidebarTrigger(),
            getLiveMobileMenuTrigger(),
          ])
        }
        onClose={() => setTagModal({ open: false, editing: null })}
        onSaved={(tag, isNew) => {
          mutationSeqRef.current++;
          setTags((prev) =>
            isNew
              ? [...prev, tag]
              : prev.map((t) => (t.id === tag.id ? tag : t)),
          );
          if (!isNew) {
            const syncTagOnTask = (task: TaskDto): TaskDto =>
              task.tags.some((tg) => tg.id === tag.id)
                ? {
                    ...task,
                    tags: task.tags.map((tg) => (tg.id === tag.id ? tag : tg)),
                  }
                : task;
            setTasks((prev) => prev.map(syncTagOnTask));
            setDetachedSelectedTask((prev) =>
              prev ? syncTagOnTask(prev) : prev,
            );
          }
          pushToast({
            title: isNew
              ? t("workspace.tagCreated", { name: tag.name })
              : t("workspace.tagUpdated", { name: tag.name }),
            tone: "success",
          });
        }}
      />
    </AppShell>
  );
}
