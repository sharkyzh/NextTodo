import { SiteNotice } from "@/components/admin/SiteAccess";
import {
  pushHistoryState,
  replaceHistoryState,
} from "@/components/admin/adminRoutes";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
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
  TaskSortRule,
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
import type { NewBoardOptions, ViewStorage } from "@/components/tasks/SavedTaskViewDialog";
import { useCustomBoard } from "@/lib/useCustomBoard";
import type { BoardGrouping } from "@contracts/api";
import { WorkspaceTools } from "@/components/tasks/WorkspaceTools";
import { TrashPanel } from "@/components/tasks/TrashPanel";
import {
  WorkDashboard,
  type DashboardTaskSync,
  type DashboardTaskSyncEntry,
} from "@/components/tasks/WorkDashboard";
import { fromDateInputEndOfDay, toDateInputValue } from "@/lib/dates";
import { formatNotificationContent, useI18n } from "@/lib/i18n";
import { sortTasks } from "@/lib/taskSort";
import { useTaskSorts } from "@/lib/useTaskSorts";
import { TaskSortMenu } from "@/components/tasks/TaskSortMenu";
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
import { useDesktopSidebar } from "@/lib/useDesktopSidebar";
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
  getTeamHash,
  parseSettingsHash,
  type TeamDestination,
} from "@/components/settings/settingsNav";
import { TeamSettingsPage } from "@/components/settings/TeamSettingsPage";
import { TeamSettingsModal } from "@/components/modals/TeamSettingsModal";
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

// Keep the mounted header and body together until the destination is ready.
const PageSection = memo(
  function PageSection({ children }: { hold: boolean; children: ReactNode }) {
    return <>{children}</>;
  },
  (_, next) => next.hold,
);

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
    username: 0,
    displayName: 0,
    avatarColor: 0,
  });
  const standaloneProfileConfirmedSeqRef = useRef({
    username: 0,
    displayName: 0,
    avatarColor: 0,
  });
  useEffect(() => {
    setStandaloneUser(user);
  }, [user]);
  useEffect(() => {
    standaloneProfileFieldSeqRef.current = { username: 0, displayName: 0, avatarColor: 0 };
    standaloneProfileConfirmedSeqRef.current = {
      username: 0,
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
  const [creatingBoard, setCreatingBoard] = useState(false);
  const [boardGrouping, setBoardGrouping] = useState<Exclude<BoardGrouping, "custom">>("status");
  const viewWrite = useRef(0);
  const savedViewTriggerRef = useRef<HTMLElement | null>(null);
  const [trashRefreshSeq, setTrashRefreshSeq] = useState(0);
  const [synced, setSynced] = useState<{ key: string; views: SavedTaskView[] }>();
  const viewsPath = `/workspaces/${workspaceId}/library/views`;
  const { sorts, changeSort, receiveSorts } = useTaskSorts(user.id, workspaceId);
  const [savedSort, setSavedSort] = useState<TaskSortRule[]>([]);
  const localViews = savedViewState.key === savedViewsKey ? savedViewState.views : [];
  const remoteViews = synced?.key === savedViewsKey ? synced.views : [];
  const savedViews = [...localViews, ...remoteViews];
  useEffect(() => {
    const controller = new AbortController();
    const revision = viewWrite.current;
    apiRequest<{taskSorts?: Record<string, TaskSortRule[]>; items: (Pick<SavedTaskView, "id" | "ownerId" | "name" | "shared"> & { data: SavedTaskView })[]}>(
      viewsPath, { signal: controller.signal },
    ).then(({ items, taskSorts }) => {
      if (controller.signal.aborted) return;
      receiveSorts(taskSorts);
      const views = items.map(({ data, id, ownerId, name, shared }) =>
        ({ ...data, id, ownerId, name, shared })).filter(isSavedTaskView);
      setSynced(prev => {
        if (prev?.key === savedViewsKey && revision !== viewWrite.current) {
          const ids = new Set(prev.views.map(v => v.id));
          return { key: savedViewsKey, views: [...views.filter(v => !ids.has(v.id)), ...prev.views] };
        }
        return { key: savedViewsKey, views };
      });
    }).catch(err => {
      if (!controller.signal.aborted && !isAbortError(err)) {
        pushToast({ title: tRef.current("savedViews.syncError"), tone: "error" });
      }
    });
    return () => controller.abort();
  }, [viewsPath, savedViewsKey, pushToast, receiveSorts]);
  const isMyTasks = savedViewState.key === savedViewsKey && personalViewId === MY_TASKS_VIEW_ID;
  const selectedSavedView = savedViews.find((view) => view.id === personalViewId);
  const customBoard = useCustomBoard(workspaceId, user.id, selectedSavedView);
  const editableView = selectedSavedView?.ownerId && selectedSavedView.ownerId !== user.id ? undefined : selectedSavedView;
  const editingView = creatingBoard ? undefined : editableView;
  const isPersonalView = isMyTasks || Boolean(selectedSavedView);
  const navigation = isMyTasks ? ALL_TASKS_SCOPE : selectedSavedView?.scope ?? workspaceNavigation;
  const sortScope = isMyTasks ? MY_TASKS_VIEW_ID : navigation.kind === "project" ? navigation.projectId
    : navigation.kind === "view" ? navigation.view : "";
  const taskSort = selectedSavedView ? savedSort : sorts[sortScope] ?? [];

  useEffect(() => {
    if (savedViewState.key === savedViewsKey) return;
    viewWrite.current++;
    setCreatingBoard(false);
    setSavedViewState({ key: savedViewsKey, views: readSavedTaskViews(savedViewsKey) });
    setPersonalViewId(null);
    setSavedViewDialogOpen(false);
  }, [savedViewsKey, savedViewState.key]);
  const [calendarDate, setCalendarDate] = useState(() => new Date());
  const [calendarMode, setCalendarMode] = useState<TaskCalendarMode>("month");
  const [calendarComposerDay, setCalendarComposerDay] = useState<Date | null>(null);
  const calendarComposerTriggerRef = useRef<HTMLElement | null>(null);
  const [settingsRoute, setSettingsRoute] = useState(() => parseSettingsHash(window.location.hash));
  const { open: settingsPageOpen, section: settingsSection, teamSection } = settingsRoute;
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
  const [pendingProjectOrder, setPendingProjectOrder] = useState<string[] | null>(null);
  const projectOrderVersion = useRef(0);
  const [tags, setTags] = useState<TagDto[]>([]);
  const [members, setMembers] = useState<WorkspaceMemberDto[]>([]);
  const [tasks, setTasks] = useState<TaskDto[]>([]);
  const [tasksLoading, setTasksLoading] = useState(true);
  const [tasksError, setTasksError] = useState<string | null>(null);

  // Selected task for inspector (can come from tasks list or jumped from search/notifications)
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [detachedSelectedTask, setDetachedSelectedTask] =
    useState<TaskDto | null>(null);
  const [dashboardRefreshSeq, setDashboardRefreshSeq] = useState(0);
  const [dashboardRefreshTarget, setDashboardRefreshTarget] = useState<HTMLDivElement | null>(null);
  const [boardGroupTarget, setBoardGroupTarget] = useState<HTMLDivElement | null>(null);
  const [templateTarget, setTemplateTarget] = useState<HTMLDivElement | null>(null);
  const bumpDashboardRefresh = useCallback(
    () => setDashboardRefreshSeq((v) => v + 1),
    [],
  );
  const selectionSeqRef = useRef(0);
  const taskInFlightSeqsRef = useRef<
    Map<string, Map<number, "full" | "subtask">>
  >(new Map());
  const taskConfirmedSeqRef = useRef<Map<string, number>>(new Map());
  const taskConfirmedSettledAtRef = useRef<Map<string, number>>(new Map());
  const taskVersionRef = useRef<Map<string, number>>(new Map());
  const taskDeletedSeqRef = useRef<Map<string, number>>(new Map());
  const taskDeletedClockRef = useRef<
    Map<string, { settledAt: number; readOrder: number }>
  >(new Map());
  const subtaskConfirmedSeqRef = useRef<Map<string, number>>(new Map());
  const subtaskConfirmedSettledAtRef = useRef<Map<string, number>>(new Map());
  const subtaskCreatedSettledAtRef = useRef<Map<string, number>>(new Map());
  const subtaskConfirmedFieldsRef = useRef<
    Map<string, { title?: string; isCompleted?: boolean }>
  >(new Map());
  const subtaskDeletedSeqRef = useRef<Map<string, number>>(new Map());
  const subtaskRemoteDeletedRef = useRef<Set<string>>(new Set());
  const subtaskPendingRemoteDeletesRef = useRef<Set<string>>(new Set());
  const readOrderRef = useRef(0);
  const tasksListReadOrderRef = useRef<number | undefined>(undefined);
  const getNextReadOrder = useCallback(() => ++readOrderRef.current, []);
  const taskLatestReadRef = useRef<
    Map<string, { task: TaskDto; readOrder: number }>
  >(new Map());
  const subtaskObservedReadOrderRef = useRef<Map<string, number>>(new Map());
  const subtaskRemoteFieldReadOrderRef = useRef<Map<string, number>>(new Map());
  const subtaskFieldSupersededOrderRef = useRef<Map<string, number>>(new Map());
  const taskReorderSupersededOrderRef = useRef<Map<string, number>>(new Map());
  const taskMutationStartClockRef = useRef<
    Map<string, { readOrder: number; settledSeq: number }>
  >(new Map());
  const subtaskPendingPatchesRef = useRef<
    Map<string, Map<number, { title?: string; isCompleted?: boolean }>>
  >(new Map());
  const subtaskPendingDeletesRef = useRef<Map<string, Set<number>>>(new Map());
  const taskPendingReordersRef = useRef<Map<string, Map<number, string[]>>>(
    new Map(),
  );
  const taskReorderConfirmedSeqRef = useRef<Map<string, number>>(new Map());
  const taskReorderConfirmedSettledAtRef = useRef<Map<string, number>>(
    new Map(),
  );
  const taskNeedsListRefreshRef = useRef<Set<string>>(new Set());
  const taskSubtaskDeltasRef = useRef<
    Map<
      string,
      Array<{
        confirmedOrder: number;
        apply: (subtasks: TaskDto["subtasks"]) => TaskDto["subtasks"];
      }>
    >
  >(new Map());
  const detachedRefreshReqIdRef = useRef<Map<string, number>>(new Map());
  const taskBaselineRef = useRef<
    Map<string, { task: TaskDto | null; settledEntry?: DashboardTaskSyncEntry }>
  >(new Map());
  const settledSeqRef = useRef(0);
  const getSettledSeq = useCallback(() => settledSeqRef.current, []);
  const [taskSync, setTaskSync] = useState<DashboardTaskSync>(() => ({
    updated: new Map(),
    deleted: new Map(),
    settledSeq: 0,
  }));
  const taskSyncRef = useRef<DashboardTaskSync>(taskSync);
  taskSyncRef.current = taskSync;

  const bumpTaskVersion = useCallback((taskId: string) => {
    taskVersionRef.current.set(
      taskId,
      (taskVersionRef.current.get(taskId) ?? 0) + 1,
    );
  }, []);

  const recordAuthoritativeReadObservation = useCallback(
    (task: TaskDto, fetchReadOrder: number) => {
      const prevTaskRead = taskLatestReadRef.current.get(task.id);
      if (prevTaskRead && fetchReadOrder > prevTaskRead.readOrder) {
        const nextIds = new Set(task.subtasks.map((s) => s.id));
        for (const prevSub of prevTaskRead.task.subtasks) {
          if (nextIds.has(prevSub.id)) continue;
          const subKey = `${task.id}:${prevSub.id}`;
          const hasPendingPatch =
            (subtaskPendingPatchesRef.current.get(subKey)?.size ?? 0) > 0;
          const observedAfter =
            (subtaskObservedReadOrderRef.current.get(subKey) ?? 0) >
            fetchReadOrder;
          if (!hasPendingPatch && !observedAfter) {
            subtaskRemoteDeletedRef.current.add(subKey);
            subtaskPendingRemoteDeletesRef.current.delete(subKey);
            subtaskConfirmedFieldsRef.current.delete(subKey);
          }
        }
      }
      if (!prevTaskRead || fetchReadOrder >= prevTaskRead.readOrder) {
        taskLatestReadRef.current.set(task.id, {
          task: reconcileTaskWithCurrentUser(task, userRef.current),
          readOrder: fetchReadOrder,
        });
      }
      for (const sub of task.subtasks) {
        const subKey = `${task.id}:${sub.id}`;
        const prevSubRead = subtaskObservedReadOrderRef.current.get(subKey) ?? 0;
        if (fetchReadOrder > prevSubRead) {
          subtaskObservedReadOrderRef.current.set(subKey, fetchReadOrder);
        }
      }
    },
    [],
  );

  const isStaleAgainstTaskDeletion = useCallback(
    (
      taskId: string,
      opts?: { fetchedAtSettledSeq?: number; fetchReadOrder?: number },
    ) => {
      const delSync = taskSyncRef.current.deleted.get(taskId);
      if (
        delSync &&
        (delSync.settledAt === null ||
          opts?.fetchedAtSettledSeq === undefined ||
          delSync.settledAt > opts.fetchedAtSettledSeq)
      ) {
        return true;
      }
      const delClock = taskDeletedClockRef.current.get(taskId);
      if (!delClock) return false;
      if (
        opts?.fetchedAtSettledSeq !== undefined &&
        delClock.settledAt > opts.fetchedAtSettledSeq
      ) {
        return true;
      }
      if (
        opts?.fetchReadOrder !== undefined &&
        delClock.readOrder > opts.fetchReadOrder
      ) {
        return true;
      }
      if (
        opts?.fetchedAtSettledSeq === undefined &&
        opts?.fetchReadOrder === undefined
      ) {
        return true;
      }
      return false;
    },
    [],
  );

  const reconcileFetchedDashboardItems = useCallback(
    (fetchedItems: TaskDto[], fetchReadOrder?: number): TaskDto[] => {
      if (fetchReadOrder === undefined) return fetchedItems;
      let changed = false;
      const next: TaskDto[] = [];
      for (const item of fetchedItems) {
        if (isStaleAgainstTaskDeletion(item.id, { fetchReadOrder })) {
          changed = true;
          continue;
        }
        const latest = taskLatestReadRef.current.get(item.id);
        if (latest && fetchReadOrder < latest.readOrder) {
          changed = true;
          next.push(reconcileTaskWithCurrentUser(latest.task, userRef.current));
        } else {
          next.push(item);
        }
      }
      return changed ? next : fetchedItems;
    },
    [isStaleAgainstTaskDeletion],
  );

  const mergePendingSubtaskDeltas = useCallback(
    (task: TaskDto, startedOrder: number): TaskDto => {
      const deltas = taskSubtaskDeltasRef.current.get(task.id);
      const filteredSubtasks = task.subtasks.filter((sub) => {
        const subKey = `${task.id}:${sub.id}`;
        return (
          !subtaskDeletedSeqRef.current.has(subKey) &&
          !subtaskRemoteDeletedRef.current.has(subKey)
        );
      });
      let subtasks = filteredSubtasks;
      let changed = filteredSubtasks.length !== task.subtasks.length;
      if (deltas && deltas.length > 0) {
        for (const delta of deltas) {
          if (delta.confirmedOrder > startedOrder) {
            subtasks = delta.apply(subtasks);
            changed = true;
          }
        }
      }
      return changed ? { ...task, subtasks } : task;
    },
    [],
  );

  const applyPendingSubtaskOptimism = useCallback(
    (taskId: string, list: TaskDto["subtasks"]) => {
      let changed = false;
      const next: TaskDto["subtasks"] = [];
      for (const item of list) {
        const subKey = `${taskId}:${item.id}`;
        if (
          subtaskDeletedSeqRef.current.has(subKey) ||
          subtaskRemoteDeletedRef.current.has(subKey)
        ) {
          changed = true;
          continue;
        }
        const deletedSeq = subtaskDeletedSeqRef.current.get(subKey) ?? 0;
        const baseConfirmedSeq = subtaskConfirmedSeqRef.current.get(subKey) ?? 0;
        const titleConfirmedSeq = Math.max(
          deletedSeq,
          baseConfirmedSeq,
          subtaskConfirmedSeqRef.current.get(`${subKey}:title`) ?? 0,
        );
        const completedConfirmedSeq = Math.max(
          deletedSeq,
          baseConfirmedSeq,
          subtaskConfirmedSeqRef.current.get(`${subKey}:isCompleted`) ?? 0,
        );
        const minDeleteSeq = Math.max(
          deletedSeq,
          baseConfirmedSeq,
          titleConfirmedSeq,
          completedConfirmedSeq,
        );
        const pendingDeletes = subtaskPendingDeletesRef.current.get(subKey);
        let deletedOptimistically = false;
        if (pendingDeletes) {
          for (const delSeq of pendingDeletes) {
            if (delSeq > minDeleteSeq) {
              deletedOptimistically = true;
              break;
            }
          }
        }
        if (deletedOptimistically) {
          changed = true;
          continue;
        }
        const pendingPatches = subtaskPendingPatchesRef.current.get(subKey);
        if (pendingPatches && pendingPatches.size > 0) {
          const sortedPatches = Array.from(pendingPatches.entries()).sort(
            (a, b) => a[0] - b[0],
          );
          let patchedItem = item;
          let itemChanged = false;
          for (const [patchSeq, patch] of sortedPatches) {
            if (patch.title !== undefined && patchSeq > titleConfirmedSeq) {
              patchedItem = { ...patchedItem, title: patch.title };
              itemChanged = true;
            }
            if (
              patch.isCompleted !== undefined &&
              patchSeq > completedConfirmedSeq
            ) {
              patchedItem = { ...patchedItem, isCompleted: patch.isCompleted };
              itemChanged = true;
            }
          }
          if (itemChanged) {
            next.push(patchedItem);
            changed = true;
            continue;
          }
        }
        next.push(item);
      }
      const pendingReorders = taskPendingReordersRef.current.get(taskId);
      if (pendingReorders && pendingReorders.size > 0) {
        const confirmedReorderSeq =
          taskReorderConfirmedSeqRef.current.get(taskId) ?? 0;
        let latestReorderSeq = confirmedReorderSeq;
        let latestOrderedIds: string[] | null = null;
        for (const [reorderSeq, orderedIds] of pendingReorders) {
          if (reorderSeq > latestReorderSeq) {
            latestReorderSeq = reorderSeq;
            latestOrderedIds = orderedIds;
          }
        }
        if (latestOrderedIds) {
          const byId = new Map(next.map((s) => [s.id, s]));
          const reordered: TaskDto["subtasks"] = [];
          const seen = new Set<string>();
          for (const id of latestOrderedIds) {
            const found = byId.get(id);
            if (found) {
              seen.add(id);
              reordered.push({ ...found, position: reordered.length });
            }
          }
          const maxOrderedPos = reordered.length - 1;
          const usedPositions = new Set(reordered.map((s) => s.position));
          const unseen: TaskDto["subtasks"] = [];
          for (const item of next) {
            if (!seen.has(item.id)) {
              let nextPos = item.position;
              if (nextPos <= maxOrderedPos || usedPositions.has(nextPos)) {
                let maxPos = maxOrderedPos;
                for (const p of usedPositions) {
                  if (p > maxPos) maxPos = p;
                }
                nextPos = maxPos + 1;
              }
              usedPositions.add(nextPos);
              unseen.push({ ...item, position: nextPos });
            }
          }
          unseen.sort((a, b) => a.position - b.position);
          return [...reordered, ...unseen];
        }
      }
      return changed ? next : list;
    },
    [],
  );

  const updateTaskSync = useCallback(
    (updater: (current: DashboardTaskSync) => DashboardTaskSync) => {
      const next = updater(taskSyncRef.current);
      if (next === taskSyncRef.current) return;
      taskSyncRef.current = next;
      setTaskSync(next);
    },
    [],
  );

  const absorbDiscoveredSubtasksIntoBaseline = useCallback(
    (
      taskId: string,
      sources: Array<TaskDto | null | undefined>,
      opts?: { authoritativeFetchSettledSeq?: number; fetchReadOrder?: number },
    ) => {
      const existingBaseline = taskBaselineRef.current.get(taskId);
      if (!existingBaseline?.task) return;
      const fetchSeq = opts?.authoritativeFetchSettledSeq;
      const fetchReadOrder = opts?.fetchReadOrder;
      if (
        fetchSeq !== undefined &&
        fetchReadOrder !== undefined &&
        fetchReadOrder <
          (taskLatestReadRef.current.get(taskId)?.readOrder ?? 0)
      ) {
        return;
      }
      const inFlight = taskInFlightSeqsRef.current.get(taskId);
      let hasFullInFlight = false;
      if (inFlight) {
        for (const kind of inFlight.values()) {
          if (kind === "full") {
            hasFullInFlight = true;
            break;
          }
        }
      }
      // A fresh GET can advance the rollback baseline without replacing a pending edit.
      const canUpdateBaselineParent =
        fetchSeq !== undefined &&
        (taskConfirmedSettledAtRef.current.get(taskId) ?? 0) <= fetchSeq;
      const canUpdateParent = canUpdateBaselineParent && !hasFullInFlight;

      const mergedById = new Map(
        existingBaseline.task.subtasks.map((s) => [s.id, s]),
      );
      let changed = false;
      let removedRemoteSubtask = false;
      let parentSource: TaskDto = existingBaseline.task;

      for (const src of sources) {
        if (!src || src.id !== taskId) continue;

        if (canUpdateBaselineParent) {
          parentSource = src;
          changed = true;
        }

        if (fetchSeq !== undefined) {
          const srcIds = new Set(src.subtasks.map((s) => s.id));
          for (const existingId of Array.from(mergedById.keys())) {
            const subKey = `${taskId}:${existingId}`;
            if (srcIds.has(existingId)) {
              subtaskPendingRemoteDeletesRef.current.delete(subKey);
              continue;
            }
            const createdAfterFetch =
              (subtaskCreatedSettledAtRef.current.get(subKey) ?? 0) > fetchSeq;
            const observedAfterFetch =
              fetchReadOrder !== undefined &&
              (subtaskObservedReadOrderRef.current.get(subKey) ?? 0) >
                fetchReadOrder;
            const hasPendingPatch =
              (subtaskPendingPatchesRef.current.get(subKey)?.size ?? 0) > 0;
            const confirmedAfterFetch =
              (subtaskConfirmedSettledAtRef.current.get(`${subKey}:title`) ?? 0) >
                fetchSeq ||
              (subtaskConfirmedSettledAtRef.current.get(
                `${subKey}:isCompleted`,
              ) ?? 0) > fetchSeq;
            if (
              !createdAfterFetch &&
              !observedAfterFetch &&
              !hasPendingPatch &&
              !confirmedAfterFetch
            ) {
              mergedById.delete(existingId);
              subtaskConfirmedFieldsRef.current.delete(subKey);
              subtaskPendingRemoteDeletesRef.current.delete(subKey);
              subtaskRemoteDeletedRef.current.add(subKey);
              removedRemoteSubtask = true;
              changed = true;
            } else if (
              hasPendingPatch &&
              !createdAfterFetch &&
              !observedAfterFetch
            ) {
              subtaskPendingRemoteDeletesRef.current.add(subKey);
            }
          }
        }

        const canUpdatePos =
          fetchSeq !== undefined &&
          (taskPendingReordersRef.current.get(taskId)?.size ?? 0) === 0 &&
          (taskReorderConfirmedSettledAtRef.current.get(taskId) ?? 0) <= fetchSeq;
        if (canUpdatePos) {
          const prevSup =
            taskReorderSupersededOrderRef.current.get(taskId) ?? 0;
          if (mutationSeqRef.current > prevSup) {
            taskReorderSupersededOrderRef.current.set(
              taskId,
              mutationSeqRef.current,
            );
          }
          if (fetchReadOrder !== undefined) {
            const prevOrd =
              subtaskRemoteFieldReadOrderRef.current.get(`${taskId}:reorder`) ??
              0;
            if (fetchReadOrder > prevOrd) {
              subtaskRemoteFieldReadOrderRef.current.set(
                `${taskId}:reorder`,
                fetchReadOrder,
              );
            }
          }
        }

        for (const sub of src.subtasks) {
          const subKey = `${taskId}:${sub.id}`;
          if (
            subtaskDeletedSeqRef.current.has(subKey) ||
            subtaskRemoteDeletedRef.current.has(subKey)
          ) {
            continue;
          }
          if (fetchSeq !== undefined && fetchReadOrder !== undefined) {
            const prevSubRead =
              subtaskObservedReadOrderRef.current.get(subKey) ?? 0;
            if (fetchReadOrder > prevSubRead) {
              subtaskObservedReadOrderRef.current.set(subKey, fetchReadOrder);
            }
          }
          const existing = mergedById.get(sub.id);
          if (!existing) {
            if (fetchSeq !== undefined && fetchReadOrder !== undefined) {
              const prevTitleOrd =
                subtaskRemoteFieldReadOrderRef.current.get(`${subKey}:title`) ??
                0;
              if (fetchReadOrder > prevTitleOrd) {
                subtaskRemoteFieldReadOrderRef.current.set(
                  `${subKey}:title`,
                  fetchReadOrder,
                );
              }
              const prevCompletedOrd =
                subtaskRemoteFieldReadOrderRef.current.get(
                  `${subKey}:isCompleted`,
                ) ?? 0;
              if (fetchReadOrder > prevCompletedOrd) {
                subtaskRemoteFieldReadOrderRef.current.set(
                  `${subKey}:isCompleted`,
                  fetchReadOrder,
                );
              }
            }
            mergedById.set(sub.id, sub);
            changed = true;
            continue;
          }
          if (fetchSeq !== undefined) {
            const hasPendingDelete =
              (subtaskPendingDeletesRef.current.get(subKey)?.size ?? 0) > 0;
            if (hasPendingDelete) continue;
            let hasPendingTitle = false;
            let hasPendingCompleted = false;
            const pendingPatches = subtaskPendingPatchesRef.current.get(subKey);
            if (pendingPatches) {
              for (const patch of pendingPatches.values()) {
                if (patch.title !== undefined) hasPendingTitle = true;
                if (patch.isCompleted !== undefined) hasPendingCompleted = true;
              }
            }
            const canUpdateTitle =
              !hasPendingTitle &&
              (subtaskConfirmedSettledAtRef.current.get(`${subKey}:title`) ??
                0) <= fetchSeq;
            const canUpdateCompleted =
              !hasPendingCompleted &&
              (subtaskConfirmedSettledAtRef.current.get(
                `${subKey}:isCompleted`,
              ) ?? 0) <= fetchSeq;
            if (canUpdateTitle) {
              const prevSup =
                subtaskFieldSupersededOrderRef.current.get(`${subKey}:title`) ??
                0;
              if (mutationSeqRef.current > prevSup) {
                subtaskFieldSupersededOrderRef.current.set(
                  `${subKey}:title`,
                  mutationSeqRef.current,
                );
              }
              if (fetchReadOrder !== undefined) {
                const prevOrd =
                  subtaskRemoteFieldReadOrderRef.current.get(
                    `${subKey}:title`,
                  ) ?? 0;
                if (fetchReadOrder > prevOrd) {
                  subtaskRemoteFieldReadOrderRef.current.set(
                    `${subKey}:title`,
                    fetchReadOrder,
                  );
                }
              }
            }
            if (canUpdateCompleted) {
              const prevSup =
                subtaskFieldSupersededOrderRef.current.get(
                  `${subKey}:isCompleted`,
                ) ?? 0;
              if (mutationSeqRef.current > prevSup) {
                subtaskFieldSupersededOrderRef.current.set(
                  `${subKey}:isCompleted`,
                  mutationSeqRef.current,
                );
              }
              if (fetchReadOrder !== undefined) {
                const prevOrd =
                  subtaskRemoteFieldReadOrderRef.current.get(
                    `${subKey}:isCompleted`,
                  ) ?? 0;
                if (fetchReadOrder > prevOrd) {
                  subtaskRemoteFieldReadOrderRef.current.set(
                    `${subKey}:isCompleted`,
                    fetchReadOrder,
                  );
                }
              }
            }
            const nextTitle = canUpdateTitle ? sub.title : existing.title;
            const nextCompleted = canUpdateCompleted
              ? sub.isCompleted
              : existing.isCompleted;
            const nextPosition = canUpdatePos
              ? sub.position
              : existing.position;
            if (
              nextTitle !== existing.title ||
              nextCompleted !== existing.isCompleted ||
              nextPosition !== existing.position
            ) {
              mergedById.set(sub.id, {
                ...existing,
                title: nextTitle,
                isCompleted: nextCompleted,
                position: nextPosition,
              });
              const prevConfirmedFields =
                subtaskConfirmedFieldsRef.current.get(subKey);
              if (prevConfirmedFields) {
                subtaskConfirmedFieldsRef.current.set(subKey, {
                  ...prevConfirmedFields,
                  ...(canUpdateTitle ? { title: nextTitle } : {}),
                  ...(canUpdateCompleted ? { isCompleted: nextCompleted } : {}),
                });
              }
              changed = true;
            }
          }
        }
      }
      if (removedRemoteSubtask) {
        bumpTaskVersion(taskId);
      }
      if (!changed) return;
      const mergedSubtasks = Array.from(mergedById.values()).sort(
        (a, b) => a.position - b.position,
      );
      const nextTask = reconcileTaskWithCurrentUser(
        { ...parentSource, subtasks: mergedSubtasks },
        userRef.current,
      );
      taskBaselineRef.current.set(taskId, {
        task: nextTask,
        settledEntry: existingBaseline.settledEntry
          ? { ...existingBaseline.settledEntry, task: nextTask }
          : undefined,
      });
      if (fetchSeq !== undefined && !taskSyncRef.current.deleted.has(taskId)) {
        const liveSubtasks = applyPendingSubtaskOptimism(taskId, mergedSubtasks);
        const liveOverlay = taskSyncRef.current.updated.get(taskId);
        if (liveOverlay && liveOverlay.settledAt === null) {
          const updatedLive = reconcileTaskWithCurrentUser(
            {
              ...(canUpdateParent ? parentSource : liveOverlay.task),
              subtasks: liveSubtasks,
            },
            userRef.current,
          );
          updateTaskSync((current) => {
            const entry = current.updated.get(taskId);
            if (!entry || entry.settledAt !== null) return current;
            const updated = new Map(current.updated);
            updated.set(taskId, { ...entry, task: updatedLive });
            return { ...current, updated };
          });
        }
        if (detachedSelectedTaskRef.current?.id === taskId) {
          setDetachedSelectedTask((prev) =>
            prev && prev.id === taskId
              ? reconcileTaskWithCurrentUser(
                  {
                    ...(canUpdateParent ? parentSource : prev),
                    subtasks: liveSubtasks,
                  },
                  userRef.current,
                )
              : prev,
          );
        }
        if (tasksRef.current.some((t) => t.id === taskId)) {
          setTasks((prev) =>
            prev.map((t) =>
              t.id === taskId
                ? reconcileTaskWithCurrentUser(
                    {
                      ...(canUpdateParent ? parentSource : t),
                      subtasks: liveSubtasks,
                    },
                    userRef.current,
                  )
                : t,
            ),
          );
        }
      }
    },
    [applyPendingSubtaskOptimism, bumpTaskVersion, updateTaskSync],
  );

  const beginTaskMutation = useCallback(
    (
      taskId: string,
      seq: number,
      baselineTask: TaskDto | null,
      kind: "full" | "subtask" = "full",
    ) => {
      const inFlight =
        taskInFlightSeqsRef.current.get(taskId) ??
        new Map<number, "full" | "subtask">();
      if (inFlight.size === 0) {
        const currentOverlay = taskSyncRef.current.updated.get(taskId);
        const settledEntry =
          currentOverlay && currentOverlay.settledAt !== null
            ? currentOverlay
            : undefined;
        taskBaselineRef.current.set(taskId, {
          task: settledEntry?.task ?? baselineTask,
          settledEntry,
        });
      } else {
        absorbDiscoveredSubtasksIntoBaseline(taskId, [
          baselineTask,
          detachedSelectedTaskRef.current,
          tasksRef.current.find((t) => t.id === taskId),
        ]);
      }
      if (kind === "full") {
        taskMutationStartClockRef.current.set(`${taskId}:${seq}`, {
          readOrder: readOrderRef.current,
          settledSeq: settledSeqRef.current,
        });
      }
      inFlight.set(seq, kind);
      taskInFlightSeqsRef.current.set(taskId, inFlight);
    },
    [absorbDiscoveredSubtasksIntoBaseline],
  );

  const completeTaskMutationSuccess = useCallback(
    (taskId: string, seq: number, confirmedTask?: TaskDto) => {
      const inFlight = taskInFlightSeqsRef.current.get(taskId);
      inFlight?.delete(seq);
      const remainingInFlight = inFlight?.size ?? 0;

      const prevBaseline = taskBaselineRef.current.get(taskId);
      const mutKey = `${taskId}:${seq}`;
      const parentStartClock = taskMutationStartClockRef.current.get(mutKey) ?? {
        readOrder: 0,
        settledSeq: 0,
      };
      taskMutationStartClockRef.current.delete(mutKey);
      const parentStartReadOrder = parentStartClock.readOrder;
      const parentStartSettledSeq = parentStartClock.settledSeq;

      const prevConfirmed = taskConfirmedSeqRef.current.get(taskId) ?? 0;
      const isNewerThanConfirmed = seq > prevConfirmed;

      let reconciledConfirmed = confirmedTask;
      if (confirmedTask && prevBaseline?.task && isNewerThanConfirmed) {
        const baseById = new Map(
          prevBaseline.task.subtasks.map((s) => [s.id, s]),
        );
        const confirmedIds = new Set(confirmedTask.subtasks.map((s) => s.id));
        let changed = false;
        const nextSubtasks: TaskDto["subtasks"] = [];
        for (const sub of confirmedTask.subtasks) {
          const subKey = `${taskId}:${sub.id}`;
          if (
            subtaskDeletedSeqRef.current.has(subKey) ||
            subtaskRemoteDeletedRef.current.has(subKey)
          ) {
            changed = true;
            continue;
          }
          const baseSub = baseById.get(sub.id);
          if (baseSub) {
            const titleReadOrder =
              subtaskRemoteFieldReadOrderRef.current.get(`${subKey}:title`) ??
              0;
            const completedReadOrder =
              subtaskRemoteFieldReadOrderRef.current.get(
                `${subKey}:isCompleted`,
              ) ?? 0;
            const posReadOrder =
              subtaskRemoteFieldReadOrderRef.current.get(`${taskId}:reorder`) ??
              0;
            const nextTitle =
              titleReadOrder > parentStartReadOrder ? baseSub.title : sub.title;
            const nextCompleted =
              completedReadOrder > parentStartReadOrder
                ? baseSub.isCompleted
                : sub.isCompleted;
            const nextPosition =
              posReadOrder > parentStartReadOrder
                ? baseSub.position
                : sub.position;
            if (
              nextTitle !== sub.title ||
              nextCompleted !== sub.isCompleted ||
              nextPosition !== sub.position
            ) {
              nextSubtasks.push({
                ...sub,
                title: nextTitle,
                isCompleted: nextCompleted,
                position: nextPosition,
              });
              changed = true;
              continue;
            }
          }
          nextSubtasks.push(sub);
        }
        for (const baseSub of prevBaseline.task.subtasks) {
          if (confirmedIds.has(baseSub.id)) continue;
          const subKey = `${taskId}:${baseSub.id}`;
          if (
            subtaskDeletedSeqRef.current.has(subKey) ||
            subtaskRemoteDeletedRef.current.has(subKey)
          ) {
            continue;
          }
          const observedOrder =
            subtaskObservedReadOrderRef.current.get(subKey) ?? 0;
          const createdSettledAt =
            subtaskCreatedSettledAtRef.current.get(subKey) ?? 0;
          if (
            observedOrder > parentStartReadOrder ||
            createdSettledAt > parentStartSettledSeq
          ) {
            nextSubtasks.push(baseSub);
            changed = true;
          } else if (observedOrder > 0 || createdSettledAt > 0) {
            if ((subtaskPendingPatchesRef.current.get(subKey)?.size ?? 0) === 0) {
              subtaskRemoteDeletedRef.current.add(subKey);
              subtaskPendingRemoteDeletesRef.current.delete(subKey);
              subtaskConfirmedFieldsRef.current.delete(subKey);
            } else {
              subtaskPendingRemoteDeletesRef.current.add(subKey);
            }
          }
        }
        if (changed) {
          nextSubtasks.sort((a, b) => a.position - b.position);
          reconciledConfirmed = { ...confirmedTask, subtasks: nextSubtasks };
        }
      }

      const mergedConfirmed = reconciledConfirmed
        ? mergePendingSubtaskDeltas(reconciledConfirmed, seq)
        : undefined;

      if (remainingInFlight === 0) {
        taskInFlightSeqsRef.current.delete(taskId);
        taskBaselineRef.current.delete(taskId);
        taskSubtaskDeltasRef.current.delete(taskId);
      }

      let hasNewerFullInFlight = false;
      if (inFlight) {
        for (const [pendingSeq, pendingKind] of inFlight) {
          if (pendingKind === "full" && pendingSeq > seq) {
            hasNewerFullInFlight = true;
            break;
          }
        }
      }

      if (isNewerThanConfirmed) {
        taskConfirmedSeqRef.current.set(taskId, seq);
        taskConfirmedSettledAtRef.current.set(taskId, settledSeqRef.current + 1);
        bumpTaskVersion(taskId);
        if (mergedConfirmed && remainingInFlight > 0) {
          const reconciled = reconcileTaskWithCurrentUser(
            mergedConfirmed,
            userRef.current,
          );
          const settledAt = ++settledSeqRef.current;
          taskBaselineRef.current.set(taskId, {
            task: reconciled,
            settledEntry: { task: reconciled, seq, settledAt },
          });
        }
      }

      return {
        shouldApply: isNewerThanConfirmed && !hasNewerFullInFlight,
        remainingInFlight,
        mergedTask: mergedConfirmed,
        baseline: prevBaseline,
      };
    },
    [bumpTaskVersion, mergePendingSubtaskDeltas],
  );

  const completeTaskMutationFailure = useCallback(
    (taskId: string, seq: number, kind: "full" | "subtask" = "full") => {
      taskMutationStartClockRef.current.delete(`${taskId}:${seq}`);
      const inFlight = taskInFlightSeqsRef.current.get(taskId);
      inFlight?.delete(seq);
      const remainingInFlight = inFlight?.size ?? 0;
      const baseline = taskBaselineRef.current.get(taskId);
      let hasFullInFlight = false;
      let hasNewerFullInFlight = false;
      if (inFlight) {
        for (const [pendingSeq, pendingKind] of inFlight) {
          if (pendingKind === "full") {
            hasFullInFlight = true;
            if (pendingSeq > seq) {
              hasNewerFullInFlight = true;
            }
          }
        }
      }
      if (remainingInFlight === 0) {
        taskInFlightSeqsRef.current.delete(taskId);
        taskBaselineRef.current.delete(taskId);
        taskSubtaskDeltasRef.current.delete(taskId);
      }

      if (kind === "subtask") {
        return {
          baseline,
          shouldRevertToBaseline: true,
          remainingInFlight,
          hasFullInFlight,
        };
      }

      const confirmedSeq = taskConfirmedSeqRef.current.get(taskId) ?? 0;
      if (seq < confirmedSeq) {
        return {
          baseline,
          shouldRevertToBaseline: false,
          remainingInFlight,
          hasFullInFlight,
        };
      }

      return {
        baseline,
        shouldRevertToBaseline: !hasNewerFullInFlight,
        remainingInFlight,
        hasFullInFlight,
      };
    },
    [],
  );

  const restoreTaskBaseline = useCallback(
    (
      taskId: string,
      baseline?: { task: TaskDto | null; settledEntry?: DashboardTaskSyncEntry },
      opts?: { remainingInFlight?: number; preserveLiveParentFields?: boolean },
    ): TaskDto | null => {
      if (taskSyncRef.current.deleted.has(taskId)) return null;
      const currentUser = userRef.current;
      const remainingInFlight = opts?.remainingInFlight ?? 0;
      let restoredTask = baseline?.task
        ? reconcileTaskWithCurrentUser(baseline.task, currentUser)
        : null;
      if (restoredTask && opts?.preserveLiveParentFields) {
        const liveParent =
          taskSyncRef.current.updated.get(taskId)?.task ??
          (detachedSelectedTaskRef.current?.id === taskId
            ? detachedSelectedTaskRef.current
            : null) ??
          tasksRef.current.find((t) => t.id === taskId) ??
          null;
        if (liveParent) {
          restoredTask = reconcileTaskWithCurrentUser(
            { ...liveParent, subtasks: restoredTask.subtasks },
            currentUser,
          );
        }
      }
      if (restoredTask && remainingInFlight > 0) {
        restoredTask = reconcileTaskWithCurrentUser(
          {
            ...restoredTask,
            subtasks: applyPendingSubtaskOptimism(taskId, restoredTask.subtasks),
          },
          currentUser,
        );
      }
      updateTaskSync((current) => {
        const updated = new Map(current.updated);
        if (remainingInFlight > 0 && restoredTask) {
          const prevEntry = updated.get(taskId);
          updated.set(taskId, {
            task: restoredTask,
            seq: prevEntry?.seq ?? baseline?.settledEntry?.seq ?? mutationSeqRef.current,
            settledAt: null,
            created: prevEntry?.created ?? baseline?.settledEntry?.created,
          });
          return { ...current, updated };
        }
        if (baseline?.settledEntry) {
          updated.set(taskId, {
            ...baseline.settledEntry,
            task: reconcileTaskWithCurrentUser(
              baseline.settledEntry.task,
              currentUser,
            ),
          });
        } else {
          updated.delete(taskId);
        }
        const nextSettledSeq = Math.max(
          current.settledSeq,
          settledSeqRef.current,
          baseline?.settledEntry?.settledAt ?? 0,
        );
        return { ...current, updated, settledSeq: nextSettledSeq };
      });
      if (restoredTask) {
        setTasks((prev) =>
          prev.map((t) => (t.id === taskId ? restoredTask : t)),
        );
        setDetachedSelectedTask((prev) =>
          prev && prev.id === taskId ? restoredTask : prev,
        );
      }
      return restoredTask;
    },
    [applyPendingSubtaskOptimism, updateTaskSync],
  );

  const recordOptimisticTaskUpdate = useCallback(
    (task: TaskDto, seq: number) => {
      const reconciled = reconcileTaskWithCurrentUser(task, userRef.current);
      updateTaskSync((current) => {
        const updated = new Map(current.updated);
        const prevEntry = updated.get(reconciled.id);
        updated.set(reconciled.id, {
          task: reconciled,
          seq,
          settledAt: null,
          created: prevEntry?.created,
        });
        const deleted = current.deleted.has(reconciled.id)
          ? (() => {
              const next = new Map(current.deleted);
              next.delete(reconciled.id);
              return next;
            })()
          : current.deleted;
        return { ...current, updated, deleted };
      });
    },
    [updateTaskSync],
  );

  const recordSettledTaskUpdates = useCallback(
    (items: TaskDto[], opts?: { seq?: number; created?: boolean }) => {
      if (items.length === 0) return;
      const settledAt = ++settledSeqRef.current;
      const settledReadOrder = ++readOrderRef.current;
      updateTaskSync((current) => {
        const updated = new Map(current.updated);
        let nextDeleted: Map<string, { seq: number; settledAt: number | null }> | null = null;
        for (const item of items) {
          const reconciled = reconcileTaskWithCurrentUser(item, userRef.current);
          const prevEntry = updated.get(reconciled.id);
          updated.set(reconciled.id, {
            task: reconciled,
            seq: opts?.seq ?? prevEntry?.seq ?? mutationSeqRef.current,
            settledAt,
            readOrder: settledReadOrder,
            created: opts?.created ?? prevEntry?.created,
          });
          taskLatestReadRef.current.set(reconciled.id, {
            task: reconciled,
            readOrder: settledReadOrder,
          });
          if (current.deleted.has(reconciled.id)) {
            if (!nextDeleted) nextDeleted = new Map(current.deleted);
            nextDeleted.delete(reconciled.id);
          }
        }
        return { updated, deleted: nextDeleted ?? current.deleted, settledSeq: settledAt };
      });
    },
    [updateTaskSync],
  );

  const recordTaskDeletion = useCallback(
    (taskId: string, seq: number, settled: boolean) => {
      const settledAt = settled ? ++settledSeqRef.current : null;
      updateTaskSync((current) => {
        const deleted = new Map(current.deleted);
        deleted.set(taskId, { seq, settledAt });
        const updated = current.updated.has(taskId)
          ? (() => {
              const next = new Map(current.updated);
              next.delete(taskId);
              return next;
            })()
          : current.updated;
        return {
          updated,
          deleted,
          settledSeq: settledAt ?? current.settledSeq,
        };
      });
    },
    [updateTaskSync],
  );

  const clearTaskDeletion = useCallback(
    (taskId: string, onlyIfSeq?: number) => {
      updateTaskSync((current) => {
        const entry = current.deleted.get(taskId);
        if (!entry) return current;
        if (onlyIfSeq !== undefined && entry.seq !== onlyIfSeq) return current;
        const deleted = new Map(current.deleted);
        deleted.delete(taskId);
        return { ...current, deleted };
      });
    },
    [updateTaskSync],
  );

  const pruneSettledTaskSync = useCallback(
    (
      fetchedAtSettledSeq: number,
      fetchedItems?: TaskDto[],
      fetchReadOrder?: number,
    ) => {
      if (fetchedItems) {
        for (const item of fetchedItems) {
          if (
            isStaleAgainstTaskDeletion(item.id, {
              fetchedAtSettledSeq,
              fetchReadOrder,
            })
          ) {
            continue;
          }
          const isStaleRead =
            fetchReadOrder !== undefined &&
            fetchReadOrder <
              (taskLatestReadRef.current.get(item.id)?.readOrder ?? 0);
          if (isStaleRead) continue;
          if (taskBaselineRef.current.has(item.id)) {
            absorbDiscoveredSubtasksIntoBaseline(item.id, [item], {
              authoritativeFetchSettledSeq: fetchedAtSettledSeq,
              fetchReadOrder,
            });
          }
          if (fetchReadOrder !== undefined) {
            const activeSync = taskSyncRef.current;
            const upd = activeSync.updated.get(item.id);
            const observedTask =
              upd && upd.settledAt !== null && upd.settledAt > fetchedAtSettledSeq
                ? upd.task
                : taskBaselineRef.current.get(item.id)?.task ?? item;
            recordAuthoritativeReadObservation(observedTask, fetchReadOrder);
          }
        }
      }
      updateTaskSync((current) => {
        let nextUpdated: Map<string, DashboardTaskSyncEntry> | null = null;
        let nextDeleted: Map<string, { seq: number; settledAt: number | null }> | null = null;
        for (const [id, entry] of current.updated) {
          if (entry.settledAt !== null && entry.settledAt <= fetchedAtSettledSeq) {
            if (!nextUpdated) nextUpdated = new Map(current.updated);
            nextUpdated.delete(id);
          }
        }
        for (const [id, entry] of current.deleted) {
          if (entry.settledAt !== null && entry.settledAt <= fetchedAtSettledSeq) {
            if (!nextDeleted) nextDeleted = new Map(current.deleted);
            nextDeleted.delete(id);
          }
        }
        if (!nextUpdated && !nextDeleted) {
          return current;
        }
        return {
          ...current,
          updated: nextUpdated ?? current.updated,
          deleted: nextDeleted ?? current.deleted,
        };
      });
    },
    [
      absorbDiscoveredSubtasksIntoBaseline,
      isStaleAgainstTaskDeletion,
      recordAuthoritativeReadObservation,
      updateTaskSync,
    ],
  );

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
  const sidebar = useDesktopSidebar(user.id, "workspace");
  const desktopSidebarCollapsed = sidebar.collapsed;
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [notificationTriggerEl, setNotificationTriggerEl] =
    useState<HTMLButtonElement | null>(null);
  const [workspaceContainer, setWorkspaceContainer] =
    useState<HTMLDivElement | null>(null);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [teamAction, setTeamAction] = useState<"create" | "join" | null>(null);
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
  const railExpandSidebarRef = useRef<HTMLButtonElement | null>(null);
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

  const isDashboardView = !isPersonalView && navigation.kind === "dashboard";
  const isTrashView = navigation.kind === "trash";
  const hasTaskList = !isDashboardView && !isTrashView;
  const hasTaskListRef = useRef(hasTaskList);
  hasTaskListRef.current = hasTaskList;

  const selectedTask = useMemo(() => {
    if (!selectedTaskId) return null;
    if (
      !hasTaskList &&
      detachedSelectedTask &&
      detachedSelectedTask.id === selectedTaskId
    ) {
      return detachedSelectedTask;
    }
    const fromList = tasks.find((t) => t.id === selectedTaskId);
    if (fromList) return fromList;
    if (detachedSelectedTask && detachedSelectedTask.id === selectedTaskId) {
      return detachedSelectedTask;
    }
    return null;
  }, [hasTaskList, selectedTaskId, tasks, detachedSelectedTask]);
  const taskDetailsOpen = !settingsPageOpen && selectedTask !== null;
  const isArchivedView =
    navigation.kind === "view" && navigation.view === "archived";
  const readOnlyView = isArchivedView || isTrashView;
  const isCalendarView = navigation.kind === "calendar" || (isPersonalView && personalPresentation === "calendar");
  const calendarRange = useMemo(() => getTaskCalendarRange(calendarDate, calendarMode), [calendarDate, calendarMode]);
  const dueFrom = isCalendarView ? calendarRange.start.toISOString() : undefined;
  const dueBefore = isCalendarView ? calendarRange.end.toISOString() : undefined;
  const isDoneView =
    isArchivedView ||
    (navigation.kind === "view" && navigation.view === "completed");
  const effectiveDisplayMode = readOnlyView ? "list" : isPersonalView
    ? personalPresentation === "board" ? "board" : "list" : displayMode;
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
    selectionSeqRef.current++;
    setBoardGrouping("status");
    setBoardAddRequested(false);
    setCalendarComposerDay(null);
    setPersonalViewId(null);
    if (nextNav.kind === "trash") {
      setSelectedTaskId(null);
      setDetachedSelectedTask(null);
      setLoadedView(null);
    }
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
      setSettingsRoute(parseSettingsHash(window.location.hash));
      setTeamAction(null);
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
      setSettingsRoute(parseSettingsHash(""));
      return;
    }
    const { pathname, search } = window.location;
    replaceHistoryState(null, `${pathname}${search}`);
    setSettingsRoute(parseSettingsHash(""));
    setMobileSidebarOpen(false);
  }, []);

  const openSettingsPage = useCallback(
    (
      targetHash: string,
      explicitReturnFocus?: HTMLElement | null,
    ) => {
      const current = parseSettingsHash(window.location.hash);
      const next = parseSettingsHash(targetHash);
      if (!current.open) {
        selectionSeqRef.current++;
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
      } else if (window.location.hash !== targetHash) {
        replaceHistoryState(window.history.state, targetHash);
      }
      setSettingsRoute(next);
      setSettingsFocusSeq((seq) => seq + 1);
      if (next.section === "notifications") {
        setDesktopPermission(readLiveDesktopNotificationPermission());
      }
      setMobileSidebarOpen(false);
    },
    [],
  );

  const openTeam = (destination: TeamDestination, opener?: HTMLElement | null) => {
    if (destination === "create" || destination === "join") {
      const active = document.activeElement;
      teamModalReturnFocusRef.current = opener ?? (isFocusableLiveElement(active) ? active : null);
      setTeamAction(destination);
      return;
    }
    openSettingsPage(getTeamHash(destination), opener);
  };

  const selectSettingsHash = useCallback((hash: string) => {
    if (window.location.hash !== hash) {
      replaceHistoryState(window.history.state, hash);
    }
    const next = parseSettingsHash(hash);
    setSettingsRoute(next);
    if (next.section === "notifications") {
      setDesktopPermission(readLiveDesktopNotificationPermission());
    }
  }, []);

  useEffect(() => {
    if (teamSection === "push" && activeWorkspace.role !== "admin") {
      selectSettingsHash(getTeamHash("general"));
    }
  }, [teamSection, activeWorkspace.role, selectSettingsHash]);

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
    selectionSeqRef.current++;
    showTaskPage();
    setBoardAddRequested(false);
    setCalendarComposerDay(null);
    setPersonalFilters(saved?.filters ?? { ...EMPTY_TASK_FILTERS, assigneeId: "me" });
    setSavedSort(saved?.sort ?? []);
    setPersonalPresentation(saved?.presentation ?? "list");
    setBoardGrouping(saved?.groupBy && saved.groupBy !== "custom" ? saved.groupBy : "status");
    setPersonalViewId(id);
    setCalendarDate(new Date());
    setCalendarMode("month");
  };

  const openSavedViewDialog = (newBoard = false) => {
    setCreatingBoard(newBoard);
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

  const saveCurrentView = async (name: string, storage: ViewStorage, board?: NewBoardOptions) => {
    const normalized = name.toLowerCase();
    if (normalized === t("savedViews.mine").toLowerCase() || savedViews.some((view) => (
      view.id !== editingView?.id && view.name.toLowerCase() === normalized
    ))) {
      return "savedViews.duplicate" as const;
    }
    const useCurrent = !board || board.source === "current";
    const presentation = board ? "board" : isCalendarView ? "calendar" : effectiveDisplayMode;
    const groupBy = board?.groupBy ?? (customBoard ? "custom" : boardGrouping);
    const saved: SavedTaskView = {
      id: editingView?.id ?? crypto.getRandomValues(new Uint32Array(2)).join("-"),
      name,
      scope: useCurrent ? navigation.kind === "view" || navigation.kind === "project" ? navigation : ALL_TASKS_SCOPE
        : board.source === "all" || board.source === "manual" ? ALL_TASKS_SCOPE : { kind: "project", projectId: board.source },
      filters: !useCurrent ? EMPTY_TASK_FILTERS : presentation === "board" ? { ...filters, status: "" } : filters,
      presentation,
      groupBy: presentation === "board" ? groupBy : undefined,
      manual: board ? board.source === "manual" : selectedSavedView?.manual,
      sort: !useCurrent || groupBy === "custom" ? [] : taskSort,
      includeCompleted: presentation === "board" || includeCompleted,
    };
    let error = null;
    if (storage === "browser") {
      error = persistSavedViews(editingView
        ? localViews.map((view) => view.id === saved.id ? saved : view)
        : [...localViews, saved]);
    } else {
      const path = editingView?.ownerId ? viewsPath + "/" + editingView.id : viewsPath;
      const revision = ++viewWrite.current;
      const selection = selectionSeqRef.current;
      const result = await apiRequest<{ id: string }>(path, {
        method: "POST", body: { name, shared: storage === "team", view: {
          scope: saved.scope, filters: saved.filters, presentation: saved.presentation, includeCompleted: saved.includeCompleted,
          sort: saved.sort,
          groupBy: saved.groupBy, manual: saved.manual,
        } },
      });
      if (!isMountedRef.current || revision !== viewWrite.current || prevWorkspaceIdRef.current !== workspaceId) return null;
      saved.id = result.id;
      saved.ownerId = user.id;
      saved.shared = storage === "team";
      setSynced(prev => ({ key: savedViewsKey, views: [...(prev?.key === savedViewsKey ? prev.views : []).filter(v => v.id !== saved.id), saved] }));
      if (selection !== selectionSeqRef.current) {
        setCreatingBoard(false);
        setSavedViewDialogOpen(false);
        return null;
      }
      if (editingView && !editingView.ownerId && persistSavedViews(localViews.filter(v => v.id !== editingView.id))) {
        pushToast({ title: t("savedViews.storageError"), tone: "error" });
      }
    }
    if (!error) {
      if (board) showTaskPage();
      setCreatingBoard(false);
      setBoardGrouping(groupBy === "custom" ? "status" : groupBy);
      setPersonalFilters(saved.filters);
      setSavedSort(saved.sort ?? []);
      setPersonalPresentation(saved.presentation);
      setPersonalViewId(saved.id);
      setSavedViewDialogOpen(false);
    }
    return error;
  };

  const deleteCurrentSavedView = async () => {
    let error = null;
    if (editableView?.ownerId) {
      const revision = ++viewWrite.current;
      await apiRequest(viewsPath + "/" + editableView.id, { method: "DELETE" });
      if (!isMountedRef.current || revision !== viewWrite.current || prevWorkspaceIdRef.current !== workspaceId) return null;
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
      if (readOnlyView) return;
      setDisplayMode(mode);
      try {
        window.localStorage.setItem(displayModeStorageKey, mode);
      } catch {
        // ignore storage errors
      }
      if (mode === "list") setBoardAddRequested(false);
    },
    [displayModeStorageKey, readOnlyView],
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
      for (const [id, entry] of taskLatestReadRef.current) {
        const reconciled = reconcileTaskWithCurrentUser(entry.task, updatedUser);
        if (reconciled !== entry.task) {
          taskLatestReadRef.current.set(id, { ...entry, task: reconciled });
        }
      }
      updateTaskSync((current) => {
        if (current.updated.size === 0) return current;
        let changed = false;
        const updated = new Map(current.updated);
        for (const [id, entry] of current.updated) {
          const reconciled = reconcileTaskWithCurrentUser(entry.task, updatedUser);
          if (reconciled !== entry.task) {
            changed = true;
            updated.set(id, { ...entry, task: reconciled });
          }
        }
        return changed ? { ...current, updated } : current;
      });
    },
    [updateTaskSync],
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
                username: updatedUser.username,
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
      const sentUsernameSeq =
        patch.username !== undefined
          ? ++standaloneProfileFieldSeqRef.current.username
          : null;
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

      const profilePatch: Partial<Pick<UserDto, keyof UpdateProfileRequest>> =
        {};
      if (
        sentUsernameSeq !== null &&
        sentUsernameSeq > standaloneProfileConfirmedSeqRef.current.username
      ) {
        standaloneProfileConfirmedSeqRef.current.username = sentUsernameSeq;
        profilePatch.username = updated.username;
      }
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
    projectOrderVersion.current++;
    setPendingProjectOrder(null);
    tasksAbortRef.current?.abort();
    metadataAbortRef.current?.abort();
    countsAbortRef.current?.abort();
    notificationsAbortRef.current?.abort();
    setNavigation({ kind: "view", view: defaultViewRef.current });
    setDisplayMode(readStoredDisplayMode(displayModeStorageKey));
    setBoardGrouping("status");
    setBoardAddRequested(false);
    setWorkspaceFilters(EMPTY_TASK_FILTERS);
    setPersonalViewId(null);
    setArchiveSearch("");
    setArchiveSearchTerm("");
    selectionSeqRef.current++;
    taskInFlightSeqsRef.current.clear();
    taskConfirmedSeqRef.current.clear();
    taskConfirmedSettledAtRef.current.clear();
    taskVersionRef.current.clear();
    taskDeletedSeqRef.current.clear();
    taskDeletedClockRef.current.clear();
    subtaskConfirmedSeqRef.current.clear();
    subtaskConfirmedSettledAtRef.current.clear();
    subtaskCreatedSettledAtRef.current.clear();
    subtaskConfirmedFieldsRef.current.clear();
    subtaskDeletedSeqRef.current.clear();
    subtaskRemoteDeletedRef.current.clear();
    subtaskPendingRemoteDeletesRef.current.clear();
    readOrderRef.current = 0;
    tasksListReadOrderRef.current = undefined;
    taskLatestReadRef.current.clear();
    subtaskObservedReadOrderRef.current.clear();
    subtaskRemoteFieldReadOrderRef.current.clear();
    subtaskFieldSupersededOrderRef.current.clear();
    taskReorderSupersededOrderRef.current.clear();
    taskMutationStartClockRef.current.clear();
    subtaskPendingPatchesRef.current.clear();
    subtaskPendingDeletesRef.current.clear();
    taskPendingReordersRef.current.clear();
    taskReorderConfirmedSeqRef.current.clear();
    taskReorderConfirmedSettledAtRef.current.clear();
    taskNeedsListRefreshRef.current.clear();
    taskSubtaskDeltasRef.current.clear();
    detachedRefreshReqIdRef.current.clear();
    taskBaselineRef.current.clear();
    settledSeqRef.current = 0;
    const emptySync: DashboardTaskSync = {
      updated: new Map(),
      deleted: new Map(),
      settledSeq: 0,
    };
    taskSyncRef.current = emptySync;
    setTaskSync(emptySync);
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
    const orderVersion = projectOrderVersion.current;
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
      if (orderVersion === projectOrderVersion.current) setProjects(projectsRes.items);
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
    const orderVersion = projectOrderVersion.current;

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
      if (orderVersion === projectOrderVersion.current) setProjects(projectsRes.items);
      setUnreadCount(summaryRes.unreadNotificationCount);
    } catch {
      // silent background refresh failure
    }
  }, [workspaceId]);

  const taskView = useMemo(() => {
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
    return { query, navigation, filters, workspaceId, isCalendarView, personalViewId, effectiveDisplayMode };
  }, [activeArchiveSearch, calendarMode, dueBefore, dueFrom, effectiveDisplayMode, filters, includeCompleted, isCalendarView, isDoneView, navigation, personalViewId, workspaceId]);
  const taskQuery = taskView.query;
  const taskViewRef = useRef(taskView);
  taskViewRef.current = taskView;
  const [loadedView, setLoadedView] = useState<typeof taskView | null>(null);
  const loadedTaskQuery = loadedView?.query;
  const [dashboardReadyFor, setDashboardReadyFor] = useState<string | null>(null);
  const dashboardReady = dashboardReadyFor === workspaceId;
  const handleDashboardLoad = useCallback(() => {
    setDashboardReadyFor(workspaceId);
    setLoadedView(null);
  }, [workspaceId]);
  const pending = isDashboardView
    ? !dashboardReady
    : hasTaskList && !tasksError && (tasksLoading || loadedTaskQuery !== taskQuery);
  const canHoldResults = pending && (dashboardReady || loadedView?.workspaceId === workspaceId);
  const [delayElapsed, setDelayElapsed] = useState(false);
  useEffect(() => {
    if (!canHoldResults) {
      setDelayElapsed(false);
      return;
    }
    const timer = window.setTimeout(() => setDelayElapsed(true), 150);
    return () => window.clearTimeout(timer);
  }, [canHoldResults]);

  const holdResults = canHoldResults && !delayElapsed;
  // Same-page list filters keep their controls live, including the archive search input.
  const holdPage = holdResults && (dashboardReady || isDashboardView || isCalendarView ||
    loadedView?.isCalendarView || loadedView?.navigation !== navigation ||
    loadedView.personalViewId !== personalViewId || loadedView.effectiveDisplayMode !== effectiveDisplayMode);
  const renderDashboard = isDashboardView || (holdPage && dashboardReady);
  useLayoutEffect(() => {
    if (!renderDashboard) setDashboardReadyFor(null);
  }, [renderDashboard]);

  const renderPageSection = (content: ReactNode) => (
    <div className="contents" inert={holdPage} aria-busy={holdPage}>
      <PageSection hold={holdPage}>{content}</PageSection>
    </div>
  );
  const displayedView = holdResults && loadedView ? loadedView : taskView;
  const filteredTasks = loadedTaskQuery === displayedView.query
    ? filterTasks(tasks, displayedView.filters.advanced, user.id)
    : [];
  const visibleTasks = useMemo(() => {
    if (customBoard) return customBoard.manual
      ? filteredTasks.filter(task => customBoard.positions.has(task.id)) : filteredTasks;
    return isCalendarView ? filteredTasks : sortTasks(filteredTasks, taskSort, locale);
  }, [filteredTasks, isCalendarView, taskSort, locale, customBoard]);
  const resultsRef = useRef<HTMLDivElement>(null);
  const resultsProps = {
    ref: resultsRef,
    inert: holdResults,
    "aria-busy": pending,
    hidden: !!tasksError && loadedTaskQuery !== taskQuery,
  };
  const createdTaskId = useRef<string | null>(null);
  useLayoutEffect(() => {
    const id = createdTaskId.current;
    createdTaskId.current = null;
    if (!id || pending || !resultsRef.current ||
      !window.matchMedia("(prefers-reduced-motion: no-preference)").matches) return;
    for (const row of resultsRef.current.querySelectorAll<HTMLElement>("[data-task-id]")) {
      if (row.dataset.taskId !== id) continue;
      row.animate?.([{ opacity: 0, translate: "0 6px" }, { opacity: 1, translate: "0 0" }],
        { duration: 180, easing: "ease-out" });
      break;
    }
  }, [tasks, pending]);
  const [archivingCompleted, setArchivingCompleted] = useState(false);
  const archiveAllDisabled = tasksLoading || loadedTaskQuery !== taskQuery;

  const refreshTasks = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!hasTaskListRef.current) return;
      tasksAbortRef.current?.abort();
      const controller = new AbortController();
      tasksAbortRef.current = controller;
      const reqId = ++tasksReqIdRef.current;
      const view = taskViewRef.current;
      const query = view.query;
      const fetchStartSettledSeq = settledSeqRef.current;
      const fetchReadOrder = ++readOrderRef.current;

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
          query !== taskViewRef.current.query ||
          reqId !== tasksReqIdRef.current ||
          controller.signal.aborted
        ) {
          return;
        }
        const nextItems: TaskDto[] = [];
        for (const item of res.items) {
          if (
            isStaleAgainstTaskDeletion(item.id, {
              fetchedAtSettledSeq: fetchStartSettledSeq,
              fetchReadOrder,
            })
          ) {
            continue;
          }
          const latestRead = taskLatestReadRef.current.get(item.id);
          const isStaleRead = Boolean(
            latestRead && fetchReadOrder < latestRead.readOrder,
          );
          if (!isStaleRead) {
            if (taskBaselineRef.current.has(item.id)) {
              absorbDiscoveredSubtasksIntoBaseline(item.id, [item], {
                authoritativeFetchSettledSeq: fetchStartSettledSeq,
                fetchReadOrder,
              });
            }
            const syncNow = taskSyncRef.current;
            const updNow = syncNow.updated.get(item.id);
            const observedTask =
              updNow &&
              updNow.settledAt !== null &&
              updNow.settledAt > fetchStartSettledSeq
                ? updNow.task
                : taskBaselineRef.current.get(item.id)?.task ?? item;
            recordAuthoritativeReadObservation(observedTask, fetchReadOrder);
          }
          const activeSync = taskSyncRef.current;
          const upd = activeSync.updated.get(item.id);
          const authoritativeItem =
            isStaleRead && latestRead ? latestRead.task : item;
          const resolved =
            upd && (upd.settledAt === null || upd.settledAt > fetchStartSettledSeq)
              ? upd.task
              : authoritativeItem;
          nextItems.push(reconcileTaskWithCurrentUser(resolved, userRef.current));
        }
        tasksListReadOrderRef.current = fetchReadOrder;
        setTasks(nextItems);
        setLoadedView(view);
        pruneSettledTaskSync(fetchStartSettledSeq);
      } catch (err) {
        if (
          !isMountedRef.current ||
          query !== taskViewRef.current.query ||
          reqId !== tasksReqIdRef.current ||
          controller.signal.aborted ||
          isAbortError(err)
        ) {
          return;
        }
        setLoadedView(previous => previous?.query === query ? previous : null);
        setTasksError(
          getErrorMessage(err, tRef.current("workspace.loadTasksError")),
        );
      } finally {
        if (isMountedRef.current && reqId === tasksReqIdRef.current) {
          setTasksLoading(false);
        }
      }
    },
    [
      workspaceId,
      absorbDiscoveredSubtasksIntoBaseline,
      isStaleAgainstTaskDeletion,
      pruneSettledTaskSync,
      recordAuthoritativeReadObservation,
    ],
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
    if (!hasTaskList) {
      tasksAbortRef.current?.abort();
      return;
    }
    mutationSeqRef.current++;
    void refreshTasks();
    return () => {
      tasksAbortRef.current?.abort();
    };
  }, [refreshTasks, taskQuery, hasTaskList]);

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
    if (readOnlyView) return;
    if (settingsPageOpen) {
      showTaskPage();
    }
    if (isCalendarView) {
      openCalendarComposer(calendarDate);
      return;
    }
    if (isDoneView || isDashboardView) {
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
    readOnlyView,
    isDoneView,
    isDashboardView,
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
      isDoneView ||
      isDashboardView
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
    isDashboardView,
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
          teamAction !== null ||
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
        teamAction !== null ||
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

      if (key === "v" && !isCalendarView && !isPersonalView && !isDashboardView) {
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
    teamAction,
    projectModal.open,
    tagModal.open,
    taskDetailsOpen,
    isCalendarView,
    isPersonalView,
    isDashboardView,
    displayMode,
    focusNewTask,
    handleChangeDisplayMode,
    handleSelectNavigation,
    openCommandPalette,
  ]);

  const updateSelectedListRow = useCallback(
    (task: TaskDto) => {
      const previous = tasksRef.current.find((item) => item.id === task.id);
      if (!previous) return false;
      setTasks((prev) => prev.map((item) => item.id === task.id ? task : item));
      if (!hasTaskListRef.current) return false;

      const query = taskViewRef.current.query;
      const membershipMayChange =
        previous.projectId !== task.projectId ||
        previous.status !== task.status ||
        Boolean(previous.isArchived) !== Boolean(task.isArchived) ||
        previous.dueAt !== task.dueAt ||
        (query.assigneeId && previous.assigneeId !== task.assigneeId) ||
        (query.priority && previous.priority !== task.priority) ||
        (query.tagId && !task.tags.some((tag) => tag.id === query.tagId)) ||
        (query.q && (previous.title !== task.title || previous.description !== task.description));
      if (!membershipMayChange) return false;

      // Let the server re-evaluate the active view while the inspector stays open.
      void refreshTasks({ silent: true });
      void refreshCountsAndProjects();
      return true;
    },
    [refreshTasks, refreshCountsAndProjects],
  );

  const handleSelectListTask = useCallback(
    (id: string) => {
      if (
        isStaleAgainstTaskDeletion(id, {
          fetchReadOrder: tasksListReadOrderRef.current,
        })
      ) {
        return;
      }
      const latestRead = taskLatestReadRef.current.get(id);
      const listReadOrder = tasksListReadOrderRef.current;
      let detached: TaskDto | null = null;
      if (
        latestRead &&
        (listReadOrder === undefined || listReadOrder < latestRead.readOrder)
      ) {
        const syncedEntry = taskSyncRef.current.updated.get(id);
        const shouldUseSynced =
          Boolean(syncedEntry) &&
          (syncedEntry?.settledAt === null ||
            syncedEntry?.readOrder === undefined ||
            syncedEntry.readOrder >= latestRead.readOrder);
        const baselineTask = taskBaselineRef.current.get(id)?.task;
        const fresher =
          shouldUseSynced && syncedEntry
            ? syncedEntry.task
            : baselineTask
              ? {
                  ...baselineTask,
                  subtasks: applyPendingSubtaskOptimism(
                    id,
                    baselineTask.subtasks,
                  ),
                }
              : latestRead.task;
        const reconciled = reconcileTaskWithCurrentUser(
          fresher,
          userRef.current,
        );
        if (updateSelectedListRow(reconciled)) detached = reconciled;
      }
      selectionSeqRef.current++;
      setDetachedSelectedTask(detached);
      setSelectedTaskId(id);
    },
    [applyPendingSubtaskOptimism, isStaleAgainstTaskDeletion, updateSelectedListRow],
  );

  const handleCloseTaskInspector = useCallback(() => {
    selectionSeqRef.current++;
    setSelectedTaskId(null);
    setDetachedSelectedTask(null);
  }, []);

  const showTask = useCallback(
    (
      task: TaskDto,
      opts?: { authoritative?: boolean; readOrder?: number },
    ) => {
      if (task.workspaceId !== prevWorkspaceIdRef.current) return;
      if (
        isStaleAgainstTaskDeletion(task.id, { fetchReadOrder: opts?.readOrder })
      ) {
        return;
      }
      const latestRead = taskLatestReadRef.current.get(task.id);
      const isCachedOrStaleIncoming = Boolean(
        latestRead &&
          opts?.readOrder !== undefined &&
          opts.readOrder <= latestRead.readOrder,
      );
      const syncedEntry = taskSyncRef.current.updated.get(task.id);
      const isSettledSuperseded = Boolean(
        syncedEntry &&
          syncedEntry.settledAt !== null &&
          latestRead &&
          syncedEntry.readOrder !== undefined &&
          latestRead.readOrder > syncedEntry.readOrder,
      );
      const shouldUseSynced =
        Boolean(syncedEntry) &&
        !isSettledSuperseded &&
        (!opts?.authoritative || syncedEntry?.settledAt === null);
      const baselineTask = !opts?.authoritative
        ? taskBaselineRef.current.get(task.id)?.task
        : undefined;
      const trustedIncoming =
        isCachedOrStaleIncoming && latestRead ? latestRead.task : task;
      const candidate =
        shouldUseSynced && syncedEntry
          ? syncedEntry.task
          : baselineTask
            ? {
                ...baselineTask,
                subtasks: applyPendingSubtaskOptimism(
                  task.id,
                  baselineTask.subtasks,
                ),
              }
            : trustedIncoming;
      const reconciled = reconcileTaskWithCurrentUser(candidate, userRef.current);
      selectionSeqRef.current++;
      setDetachedSelectedTask(reconciled);
      updateSelectedListRow(reconciled);
      setSelectedTaskId(reconciled.id);
    },
    [applyPendingSubtaskOptimism, isStaleAgainstTaskDeletion, updateSelectedListRow],
  );

  const handleSelectCachedTask = useCallback(
    (task: TaskDto, readOrder?: number) => {
      showTask(task, { readOrder });
    },
    [showTask],
  );

  const handleSelectListSourceTask = useCallback(
    (task: TaskDto) => {
      showTask(task, { readOrder: tasksListReadOrderRef.current });
    },
    [showTask],
  );

  const handleCommandPaletteSearchResults = useCallback(
    (
      fetchedAtSettledSeq: number,
      fetchedItems: TaskDto[],
      fetchReadOrder?: number,
    ): TaskDto[] => {
      const reconciled: TaskDto[] = [];
      const settledIds: string[] = [];
      for (const item of fetchedItems) {
        if (
          isStaleAgainstTaskDeletion(item.id, {
            fetchedAtSettledSeq,
            fetchReadOrder,
          })
        ) {
          continue;
        }
        const latestRead = taskLatestReadRef.current.get(item.id);
        const isStaleRead = Boolean(
          fetchReadOrder !== undefined &&
            latestRead &&
            fetchReadOrder < latestRead.readOrder,
        );
        if (!isStaleRead) {
          if (taskBaselineRef.current.has(item.id)) {
            absorbDiscoveredSubtasksIntoBaseline(item.id, [item], {
              authoritativeFetchSettledSeq: fetchedAtSettledSeq,
              fetchReadOrder,
            });
          }
          const syncNow = taskSyncRef.current;
          const updNow = syncNow.updated.get(item.id);
          if (
            updNow &&
            updNow.settledAt !== null &&
            updNow.settledAt <= fetchedAtSettledSeq
          ) {
            settledIds.push(item.id);
          }
          if (fetchReadOrder !== undefined) {
            const observedTask =
              updNow &&
              updNow.settledAt !== null &&
              updNow.settledAt > fetchedAtSettledSeq
                ? updNow.task
                : taskBaselineRef.current.get(item.id)?.task ?? item;
            recordAuthoritativeReadObservation(observedTask, fetchReadOrder);
          }
        }
        const activeSync = taskSyncRef.current;
        const upd = activeSync.updated.get(item.id);
        const authoritativeItem =
          isStaleRead && latestRead ? latestRead.task : item;
        const resolved =
          upd && (upd.settledAt === null || upd.settledAt > fetchedAtSettledSeq)
            ? upd.task
            : authoritativeItem;
        reconciled.push(reconcileTaskWithCurrentUser(resolved, userRef.current));
      }
      if (settledIds.length > 0) {
        updateTaskSync((current) => {
          let nextUpdated: Map<string, DashboardTaskSyncEntry> | null = null;
          for (const id of settledIds) {
            const entry = current.updated.get(id);
            if (
              entry &&
              entry.settledAt !== null &&
              entry.settledAt <= fetchedAtSettledSeq
            ) {
              if (!nextUpdated) nextUpdated = new Map(current.updated);
              // Search does not replace the active page's own snapshot. Keep the
              // newest confirmed card until its full refresh can retire the entry.
              if (!hasTaskListRef.current) {
                const latest = taskLatestReadRef.current.get(id);
                if (latest) nextUpdated.set(id, { ...entry, ...latest });
              } else {
                nextUpdated.delete(id);
              }
            }
          }
          return nextUpdated ? { ...current, updated: nextUpdated } : current;
        });
      }
      return reconciled;
    },
    [
      absorbDiscoveredSubtasksIntoBaseline,
      isStaleAgainstTaskDeletion,
      recordAuthoritativeReadObservation,
      updateTaskSync,
    ],
  );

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
            showTask(spawned);
          },
        },
      });
    },
    [pushToast, showTaskPage, showTask],
  );

  const syncUpdatedTaskLocally = useCallback(
    (updated: TaskDto, seq?: number, opts?: { settled?: boolean }) => {
      const settled = opts?.settled ?? true;
      const effectiveTask = !settled
        ? {
            ...updated,
            subtasks: applyPendingSubtaskOptimism(updated.id, updated.subtasks),
          }
        : updated;
      const reconciled = reconcileTaskWithCurrentUser(
        effectiveTask,
        userRef.current,
      );
      setTasks((prev) =>
        prev.map((t) => (t.id === reconciled.id ? reconciled : t)),
      );
      setDetachedSelectedTask((prev) =>
        prev && prev.id === reconciled.id ? reconciled : prev,
      );
      if (settled) {
        recordSettledTaskUpdates([reconciled], { seq });
      } else {
        recordOptimisticTaskUpdate(reconciled, seq ?? mutationSeqRef.current);
      }
    },
    [
      applyPendingSubtaskOptimism,
      recordOptimisticTaskUpdate,
      recordSettledTaskUpdates,
    ],
  );

  const flushDeferredTaskRefresh = useCallback(
    (taskId: string) => {
      if (!taskNeedsListRefreshRef.current.delete(taskId)) return;
      bumpDashboardRefresh();
      void refreshTasks({ silent: true });
      void refreshCountsAndProjects();
    },
    [bumpDashboardRefresh, refreshTasks, refreshCountsAndProjects],
  );

  const settleRemainingTaskOverlay = useCallback(
    (
      taskId: string,
      baseline?: { task: TaskDto | null; settledEntry?: DashboardTaskSyncEntry },
    ) => {
      if (taskSyncRef.current.deleted.has(taskId)) return;
      const currentOverlay = taskSyncRef.current.updated.get(taskId);
      if (baseline?.settledEntry) {
        syncUpdatedTaskLocally(
          baseline.settledEntry.task,
          baseline.settledEntry.seq,
        );
        bumpDashboardRefresh();
      } else if (currentOverlay && currentOverlay.settledAt === null) {
        syncUpdatedTaskLocally(currentOverlay.task, currentOverlay.seq);
        bumpDashboardRefresh();
      }
      flushDeferredTaskRefresh(taskId);
    },
    [syncUpdatedTaskLocally, bumpDashboardRefresh, flushDeferredTaskRefresh],
  );

  const refreshDetachedTask = useCallback(
    async (taskId: string) => {
      const expectedWorkspaceId = workspaceId;
      const reqId = (detachedRefreshReqIdRef.current.get(taskId) ?? 0) + 1;
      detachedRefreshReqIdRef.current.set(taskId, reqId);
      const startedConfirmedSeq = taskConfirmedSeqRef.current.get(taskId) ?? 0;
      const startedVersion = taskVersionRef.current.get(taskId) ?? 0;
      const startedSettledSeq = settledSeqRef.current;
      const fetchReadOrder = ++readOrderRef.current;
      try {
        const fresh = reconcileTaskWithCurrentUser(
          await api.tasks.get(expectedWorkspaceId, taskId),
          userRef.current,
        );
        if (
          !isMountedRef.current ||
          prevWorkspaceIdRef.current !== expectedWorkspaceId ||
          detachedRefreshReqIdRef.current.get(taskId) !== reqId
        ) {
          return;
        }
        if (
          (taskInFlightSeqsRef.current.get(taskId)?.size ?? 0) > 0 ||
          (taskConfirmedSeqRef.current.get(taskId) ?? 0) > startedConfirmedSeq ||
          (taskVersionRef.current.get(taskId) ?? 0) !== startedVersion ||
          taskSyncRef.current.deleted.has(taskId) ||
          fetchReadOrder <
            (taskLatestReadRef.current.get(taskId)?.readOrder ?? 0)
        ) {
          return;
        }
        const activeEntry = taskSyncRef.current.updated.get(taskId);
        if (
          activeEntry &&
          (activeEntry.settledAt === null || activeEntry.settledAt > startedSettledSeq)
        ) {
          return;
        }
        recordAuthoritativeReadObservation(fresh, fetchReadOrder);
        setDetachedSelectedTask((prev) =>
          prev && prev.id === taskId ? fresh : prev,
        );
        setTasks((prev) => prev.map((t) => (t.id === taskId ? fresh : t)));
      } catch {
        // ignore if task no longer exists or network failed
      }
    },
    [workspaceId, recordAuthoritativeReadObservation],
  );

  const handleTaskMutationFailureRollback = useCallback(
    (taskId: string, seq: number, kind: "full" | "subtask" = "full") => {
      absorbDiscoveredSubtasksIntoBaseline(taskId, [
        detachedSelectedTaskRef.current,
        tasksRef.current.find((t) => t.id === taskId),
      ]);
      const {
        baseline,
        shouldRevertToBaseline,
        remainingInFlight,
        hasFullInFlight,
      } = completeTaskMutationFailure(taskId, seq, kind);
      if (!shouldRevertToBaseline) {
        if (remainingInFlight === 0) {
          settleRemainingTaskOverlay(taskId, baseline);
        }
        return;
      }
      restoreTaskBaseline(taskId, baseline, {
        remainingInFlight,
        preserveLiveParentFields: kind === "subtask" && hasFullInFlight,
      });
      if (remainingInFlight > 0 && (!baseline?.task || baseline.settledEntry)) {
        taskNeedsListRefreshRef.current.add(taskId);
      }
      if (remainingInFlight === 0) {
        const hadDeferredRefresh = taskNeedsListRefreshRef.current.delete(taskId);
        if (hadDeferredRefresh || !baseline?.task || baseline.settledEntry) {
          bumpDashboardRefresh();
          void refreshTasks({ silent: true });
          void refreshCountsAndProjects();
          if (detachedSelectedTaskRef.current?.id === taskId) {
            void refreshDetachedTask(taskId);
          }
        }
      }
    },
    [
      absorbDiscoveredSubtasksIntoBaseline,
      completeTaskMutationFailure,
      restoreTaskBaseline,
      settleRemainingTaskOverlay,
      bumpDashboardRefresh,
      refreshTasks,
      refreshCountsAndProjects,
      refreshDetachedTask,
    ],
  );

  const rollbackOrRefetch = useCallback(
    (
      mutationSeq: number,
      previousTasks: TaskDto[],
      previousDetached: TaskDto | null,
      options?: {
        affectedTaskId?: string;
        restoreSelection?: {
          taskId: string;
          selectionSeq: number;
          detached: TaskDto | null;
        };
      },
    ) => {
      if (!isMountedRef.current) return;
      const affectedTaskId = options?.affectedTaskId;
      const restoreSelection = options?.restoreSelection;
      const isLatestOverall = mutationSeqRef.current === mutationSeq;
      const isLatestForTask = affectedTaskId
        ? (taskInFlightSeqsRef.current.get(affectedTaskId)?.size ?? 0) === 0 &&
          (taskConfirmedSeqRef.current.get(affectedTaskId) ?? 0) <= mutationSeq
        : isLatestOverall;

      if (isLatestOverall) {
        const currentUser = userRef.current;
        setTasks(
          previousTasks.map((t) =>
            reconcileTaskWithCurrentUser(t, currentUser),
          ),
        );
        if (restoreSelection) {
          if (
            selectionSeqRef.current === restoreSelection.selectionSeq &&
            selectedTaskIdRef.current === null
          ) {
            selectionSeqRef.current++;
            setDetachedSelectedTask(
              restoreSelection.detached
                ? reconcileTaskWithCurrentUser(
                    restoreSelection.detached,
                    currentUser,
                  )
                : null,
            );
            setSelectedTaskId(restoreSelection.taskId);
          }
        } else {
          setDetachedSelectedTask((prev) => {
            if (!prev) return null;
            if (affectedTaskId && prev.id !== affectedTaskId) return prev;
            if (previousDetached && prev.id === previousDetached.id) {
              return reconcileTaskWithCurrentUser(previousDetached, currentUser);
            }
            return prev;
          });
        }
      } else {
        // Concurrent/newer mutations happened: reconcile cleanly from server without clobbering user's selection
        void refreshTasks({ silent: true });
        void refreshCountsAndProjects();
        bumpDashboardRefresh();
        const currentDetached = detachedSelectedTaskRef.current;
        if (
          currentDetached &&
          (!affectedTaskId || currentDetached.id === affectedTaskId) &&
          (!affectedTaskId || isLatestForTask)
        ) {
          void refreshDetachedTask(currentDetached.id);
        }
      }
    },
    [
      refreshTasks,
      refreshCountsAndProjects,
      bumpDashboardRefresh,
      refreshDetachedTask,
    ],
  );

  const handleCreateTask = useCallback(
    async (req: CreateTaskRequest, afterCreate?: (id: string) => Promise<void>) => {
      const seq = ++mutationSeqRef.current;
      try {
        const created = reconcileTaskWithCurrentUser(
          await api.tasks.create(workspaceId, req),
          userRef.current,
        );
        if (!isMountedRef.current || prevWorkspaceIdRef.current !== workspaceId) return;
        taskConfirmedSeqRef.current.set(created.id, seq);
        bumpTaskVersion(created.id);
        createdTaskId.current = created.id;
        const newestFirst = created.status === "todo" && taskViewRef.current.query.view !== "upcoming";
        setTasks((prev) => newestFirst ? [created, ...prev] : [...prev, created]);
        recordSettledTaskUpdates([created], { seq, created: true });
        bumpDashboardRefresh();
        void refreshCountsAndProjects();
        void refreshTasks({ silent: true });
        await afterCreate?.(created.id);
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
    [
      workspaceId,
      bumpTaskVersion,
      recordSettledTaskUpdates,
      bumpDashboardRefresh,
      refreshCountsAndProjects,
      refreshTasks,
      pushToast,
    ],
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
      const previousOverlay = taskSyncRef.current.updated.get(taskId);
      const previousTask =
        previousOverlay?.task ??
        (!hasTaskListRef.current && previousDetached?.id === taskId
          ? previousDetached
          : null) ??
        previousTasks.find((task) => task.id === taskId) ??
        (previousDetached?.id === taskId ? previousDetached : null);
      beginTaskMutation(taskId, mutationSeq, previousTask);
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
      if (previousTask) {
        recordOptimisticTaskUpdate(applyOptimistic(previousTask), mutationSeq);
      }

      try {
        const result = await api.tasks.update(workspaceId, taskId, patch);
        if (!isMountedRef.current || prevWorkspaceIdRef.current !== workspaceId) return false;
        const { shouldApply, remainingInFlight, mergedTask, baseline } =
          completeTaskMutationSuccess(taskId, mutationSeq, result.task);
        const appliedTask = mergedTask ?? result.task;
        if (shouldApply) {
          syncUpdatedTaskLocally(appliedTask, mutationSeq, {
            settled: remainingInFlight === 0,
          });
          if (appliedTask.status === "done") playCompletionSound?.();
          if (result.spawnedRecurringTask) {
            notifyRecurringSpawn(result.spawnedRecurringTask);
          } else if (patch.status === "done" && appliedTask.status === "done" && previousTask && previousTask.status !== "done") {
            notifyCompletion(previousTask, () => void handlePatchTask(taskId, { status: previousTask.status }));
          }
        } else {
          if (remainingInFlight === 0) {
            settleRemainingTaskOverlay(taskId, baseline);
          }
          if (result.spawnedRecurringTask) {
            notifyRecurringSpawn(result.spawnedRecurringTask);
          }
        }
        onSaved?.();
        if (shouldApply) {
          if (remainingInFlight === 0) {
            taskNeedsListRefreshRef.current.delete(taskId);
          }
          bumpDashboardRefresh();
          void refreshCountsAndProjects();
          void refreshTasks({ silent: true });
        }
        return true;
      } catch (err) {
        if (isMountedRef.current && prevWorkspaceIdRef.current === workspaceId) {
          handleTaskMutationFailureRollback(taskId, mutationSeq, "full");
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
      beginTaskMutation,
      completeTaskMutationSuccess,
      handleTaskMutationFailureRollback,
      recordOptimisticTaskUpdate,
      syncUpdatedTaskLocally,
      settleRemainingTaskOverlay,
      notifyRecurringSpawn,
      notifyCompletion,
      bumpDashboardRefresh,
      refreshCountsAndProjects,
      refreshTasks,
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
        recordSettledTaskUpdates(res.items, { seq: mutationSeq });
        bumpDashboardRefresh();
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
      recordSettledTaskUpdates,
      bumpDashboardRefresh,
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
      const seq = ++mutationSeqRef.current;
      const baselineTask =
        taskSyncRef.current.updated.get(taskId)?.task ??
        (detachedSelectedTaskRef.current?.id === taskId
          ? detachedSelectedTaskRef.current
          : null) ??
        tasksRef.current.find((t) => t.id === taskId) ??
        null;
      beginTaskMutation(taskId, seq, baselineTask);
      try {
        const updated = await api.tasks.archive(workspaceId, taskId);
        if (!isMountedRef.current || prevWorkspaceIdRef.current !== workspaceId) return;
        const { shouldApply, remainingInFlight, mergedTask, baseline } =
          completeTaskMutationSuccess(taskId, seq, updated);
        const appliedTask = mergedTask ?? updated;
        if (shouldApply) {
          const effectiveTask =
            remainingInFlight > 0
              ? {
                  ...appliedTask,
                  subtasks: applyPendingSubtaskOptimism(
                    taskId,
                    appliedTask.subtasks,
                  ),
                }
              : appliedTask;
          syncUpdatedTaskLocally(appliedTask, seq, {
            settled: remainingInFlight === 0,
          });
          if (selectedTaskIdRef.current === taskId) {
            setDetachedSelectedTask(
              reconcileTaskWithCurrentUser(effectiveTask, userRef.current),
            );
          }
          if (remainingInFlight === 0) {
            taskNeedsListRefreshRef.current.delete(taskId);
          }
          bumpDashboardRefresh();
          void refreshTasksRef.current({ silent: true });
          void refreshCountsAndProjects();
        } else if (remainingInFlight === 0) {
          settleRemainingTaskOverlay(taskId, baseline);
        }
        pushToast({ title: tRef.current("workspace.taskArchived"), tone: "success" });
      } catch (err) {
        if (isMountedRef.current && prevWorkspaceIdRef.current === workspaceId) {
          handleTaskMutationFailureRollback(taskId, seq, "full");
          pushToast({
            title: tRef.current("workspace.archiveTaskError"),
            description: getErrorMessage(err),
            tone: "error",
          });
        }
      }
    },
    [
      workspaceId,
      beginTaskMutation,
      completeTaskMutationSuccess,
      handleTaskMutationFailureRollback,
      applyPendingSubtaskOptimism,
      syncUpdatedTaskLocally,
      settleRemainingTaskOverlay,
      bumpDashboardRefresh,
      refreshCountsAndProjects,
      pushToast,
    ],
  );

  const handleArchiveCompleted = async (taskIds: string[]) => {
    if (
      archiveCompletedInFlightRef.current ||
      archiveAllDisabled ||
      loadedTaskQuery !== taskViewRef.current.query ||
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

      if (taskViewRef.current.query.view !== "archived") {
        setTasks((previous) => previous.filter((task) => !archivedTasks.has(task.id)));
      }
      const selectedId = selectedTaskIdRef.current;
      const selectedArchived = selectedId ? archivedTasks.get(selectedId) : undefined;
      if (selectedArchived) {
        setDetachedSelectedTask(reconcileTaskWithCurrentUser(selectedArchived, userRef.current));
      }

      if (archivedTasks.size > 0) {
        recordSettledTaskUpdates(Array.from(archivedTasks.values()));
        bumpDashboardRefresh();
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
      const seq = ++mutationSeqRef.current;
      const baselineTask =
        taskSyncRef.current.updated.get(taskId)?.task ??
        (detachedSelectedTaskRef.current?.id === taskId
          ? detachedSelectedTaskRef.current
          : null) ??
        tasksRef.current.find((t) => t.id === taskId) ??
        null;
      beginTaskMutation(taskId, seq, baselineTask);
      try {
        const updated = await api.tasks.snooze(workspaceId, taskId, {
          minutes,
        });
        if (!isMountedRef.current || prevWorkspaceIdRef.current !== workspaceId) return;
        const { shouldApply, remainingInFlight, mergedTask, baseline } =
          completeTaskMutationSuccess(taskId, seq, updated);
        if (shouldApply) {
          syncUpdatedTaskLocally(mergedTask ?? updated, seq, {
            settled: remainingInFlight === 0,
          });
          bumpDashboardRefresh();
          if (remainingInFlight === 0) {
            flushDeferredTaskRefresh(taskId);
          }
        } else if (remainingInFlight === 0) {
          settleRemainingTaskOverlay(taskId, baseline);
        }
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
          if (prevWorkspaceIdRef.current === workspaceId) {
            handleTaskMutationFailureRollback(taskId, seq, "full");
          }
          pushToast({
            title: tRef.current("workspace.snoozeError"),
            description: getErrorMessage(err),
            tone: "error",
          });
        }
      }
    },
    [
      workspaceId,
      beginTaskMutation,
      completeTaskMutationSuccess,
      handleTaskMutationFailureRollback,
      syncUpdatedTaskLocally,
      settleRemainingTaskOverlay,
      flushDeferredTaskRefresh,
      bumpDashboardRefresh,
      pushToast,
      pollNotifications,
    ],
  );

  const handleTaskRestored = useCallback((taskId: string, refreshTrash = true) => {
    if (!isMountedRef.current || prevWorkspaceIdRef.current !== workspaceId || userRef.current.id !== user.id) return;
    taskConfirmedSeqRef.current.set(taskId, ++mutationSeqRef.current);
    taskDeletedSeqRef.current.delete(taskId);
    taskDeletedClockRef.current.delete(taskId);
    const prefix = `${taskId}:`;
    for (const deleted of [subtaskRemoteDeletedRef.current, subtaskPendingRemoteDeletesRef.current]) {
      for (const key of deleted) {
        if (key.startsWith(prefix)) deleted.delete(key);
      }
    }
    bumpTaskVersion(taskId);
    clearTaskDeletion(taskId);
    if (refreshTrash) setTrashRefreshSeq(seq => seq + 1);
    bumpDashboardRefresh();
    void refreshTasks({ silent: true });
    void refreshCountsAndProjects();
  }, [workspaceId, user.id, bumpTaskVersion, clearTaskDeletion, bumpDashboardRefresh, refreshTasks, refreshCountsAndProjects]);

  const handleDeleteTask = useCallback(
    async (taskId: string) => {
      const mutationSeq = ++mutationSeqRef.current;
      const previousTasks = tasksRef.current;
      const previousIndex = previousTasks.findIndex((t) => t.id === taskId);
      const previousDetached = detachedSelectedTaskRef.current;
      const previousSelectedTaskId = selectedTaskIdRef.current;
      const deleteTaskQuery = taskViewRef.current.query;
      const hadTaskListAtDelete = hasTaskListRef.current;
      const baselineTask =
        taskSyncRef.current.updated.get(taskId)?.task ??
        (previousDetached?.id === taskId ? previousDetached : null) ??
        (previousIndex >= 0 ? previousTasks[previousIndex] : null);
      beginTaskMutation(taskId, mutationSeq, baselineTask, "full");
      const wasSelected = previousSelectedTaskId === taskId;
      const wasDetached = previousDetached?.id === taskId;

      recordTaskDeletion(taskId, mutationSeq, false);
      setTasks((prev) => prev.filter((t) => t.id !== taskId));
      let selectionSeqAfterDelete = selectionSeqRef.current;
      if (wasSelected) {
        selectionSeqAfterDelete = ++selectionSeqRef.current;
        setSelectedTaskId(null);
        setDetachedSelectedTask(null);
      } else if (wasDetached) {
        setDetachedSelectedTask(null);
      }

      try {
        await api.tasks.delete(workspaceId, taskId);
        if (!isMountedRef.current || prevWorkspaceIdRef.current !== workspaceId) return;
        const { shouldApply, remainingInFlight } = completeTaskMutationSuccess(
          taskId,
          mutationSeq,
        );
        if (shouldApply) {
          if (remainingInFlight === 0) {
            taskNeedsListRefreshRef.current.delete(taskId);
          }
          taskDeletedSeqRef.current.set(taskId, mutationSeq);
          taskLatestReadRef.current.delete(taskId);
          recordTaskDeletion(taskId, mutationSeq, true);
          taskDeletedClockRef.current.set(taskId, {
            settledAt: settledSeqRef.current,
            readOrder: ++readOrderRef.current,
          });
          setTrashRefreshSeq(seq => seq + 1);
          bumpDashboardRefresh();
        }
        pushToast({
          title: tRef.current("workspace.taskDeleted"), tone: "info",
          action: {
            label: tRef.current("workspace.undo"),
            onClick: async () => {
              if (!isMountedRef.current || prevWorkspaceIdRef.current !== workspaceId) return;
              try {
                await apiRequest(`/workspaces/${workspaceId}/tasks/${taskId}/restore`, { method: "POST" });
                handleTaskRestored(taskId);
              } catch (err) { pushToast({ title: getErrorMessage(err), tone: "error" }); }
            },
          },
        });
        void refreshCountsAndProjects();
      } catch (err) {
        if (isMountedRef.current && prevWorkspaceIdRef.current === workspaceId) {
          clearTaskDeletion(taskId, mutationSeq);
          const { baseline, shouldRevertToBaseline, remainingInFlight } =
            completeTaskMutationFailure(taskId, mutationSeq, "full");
          if (shouldRevertToBaseline) {
            const restoredTask = restoreTaskBaseline(taskId, baseline, {
              remainingInFlight,
            });
            const sameListContext =
              hadTaskListAtDelete &&
              hasTaskListRef.current &&
              taskViewRef.current.query === deleteTaskQuery;
            if (sameListContext && previousIndex >= 0 && restoredTask) {
              setTasks((prev) => {
                if (prev.some((t) => t.id === taskId)) {
                  return prev.map((t) => (t.id === taskId ? restoredTask : t));
                }
                const next = prev.slice();
                next.splice(Math.min(previousIndex, next.length), 0, restoredTask);
                return next;
              });
            }
            if (
              wasSelected &&
              selectionSeqRef.current === selectionSeqAfterDelete &&
              selectedTaskIdRef.current === null
            ) {
              selectionSeqRef.current++;
              setDetachedSelectedTask(
                wasDetached && restoredTask ? restoredTask : null,
              );
              setSelectedTaskId(taskId);
            }
            const needsRefresh =
              !restoredTask ||
              !sameListContext ||
              Boolean(baseline?.settledEntry) ||
              mutationSeqRef.current !== mutationSeq;
            if (remainingInFlight === 0) {
              const hadDeferredRefresh = taskNeedsListRefreshRef.current.delete(taskId);
              if (hadDeferredRefresh || needsRefresh) {
                bumpDashboardRefresh();
                void refreshTasks({ silent: true });
                void refreshCountsAndProjects();
              }
            } else if (needsRefresh) {
              taskNeedsListRefreshRef.current.add(taskId);
              if (!sameListContext) {
                bumpDashboardRefresh();
                void refreshTasks({ silent: true });
                void refreshCountsAndProjects();
              }
            }
          } else if (remainingInFlight === 0) {
            settleRemainingTaskOverlay(taskId, baseline);
          }
          pushToast({
            title: tRef.current("workspace.deleteTaskError"),
            description: getErrorMessage(err),
            tone: "error",
          });
        }
      }
    },
    [
      workspaceId,
      beginTaskMutation,
      completeTaskMutationSuccess,
      completeTaskMutationFailure,
      handleTaskRestored,
      restoreTaskBaseline,
      settleRemainingTaskOverlay,
      recordTaskDeletion,
      clearTaskDeletion,
      bumpDashboardRefresh,
      pushToast,
      refreshCountsAndProjects,
      refreshTasks,
    ],
  );

  // Subtask mutations
  const updateTaskSubtasksLocally = useCallback(
    (
      taskId: string,
      updater: (subtasks: TaskDto["subtasks"]) => TaskDto["subtasks"],
      syncOpts?: { seq: number; settled: boolean },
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
      if (syncOpts) {
        const base =
          taskSyncRef.current.updated.get(taskId)?.task ??
          (detachedSelectedTaskRef.current?.id === taskId
            ? detachedSelectedTaskRef.current
            : null) ??
          tasksRef.current.find((t) => t.id === taskId) ??
          null;
        if (base) {
          const nextTask = { ...base, subtasks: updater(base.subtasks) };
          if (syncOpts.settled) {
            recordSettledTaskUpdates([nextTask], { seq: syncOpts.seq });
          } else {
            recordOptimisticTaskUpdate(nextTask, syncOpts.seq);
          }
        }
      } else {
        const existingOverlay = taskSyncRef.current.updated.get(taskId);
        if (existingOverlay) {
          const nextTask = {
            ...existingOverlay.task,
            subtasks: updater(existingOverlay.task.subtasks),
          };
          updateTaskSync((current) => {
            const entry = current.updated.get(taskId);
            if (!entry) return current;
            const updated = new Map(current.updated);
            updated.set(taskId, { ...entry, task: nextTask });
            return { ...current, updated };
          });
        }
      }
    },
    [recordOptimisticTaskUpdate, recordSettledTaskUpdates, updateTaskSync],
  );

  const dropStaleSubtaskMutation = useCallback(
    (taskId: string, seq: number) => {
      const inFlight = taskInFlightSeqsRef.current.get(taskId);
      inFlight?.delete(seq);
      if ((inFlight?.size ?? 0) === 0) {
        const baseline = taskBaselineRef.current.get(taskId);
        taskInFlightSeqsRef.current.delete(taskId);
        taskBaselineRef.current.delete(taskId);
        taskSubtaskDeltasRef.current.delete(taskId);
        settleRemainingTaskOverlay(taskId, baseline);
      }
    },
    [settleRemainingTaskOverlay],
  );

  const completeSubtaskMutationSuccess = useCallback(
    (
      taskId: string,
      seq: number,
      updater: (subtasks: TaskDto["subtasks"]) => TaskDto["subtasks"],
    ) => {
      const inFlight = taskInFlightSeqsRef.current.get(taskId);
      inFlight?.delete(seq);
      const remainingInFlight = inFlight?.size ?? 0;

      const deletedSeq = taskDeletedSeqRef.current.get(taskId) ?? 0;
      const deleteEntry = taskSyncRef.current.deleted.get(taskId);
      const isConfirmedDeleted =
        seq < deletedSeq || Boolean(deleteEntry && deleteEntry.settledAt !== null);
      if (isConfirmedDeleted) {
        if (remainingInFlight === 0) {
          taskInFlightSeqsRef.current.delete(taskId);
          taskBaselineRef.current.delete(taskId);
          taskSubtaskDeltasRef.current.delete(taskId);
        }
        return;
      }

      bumpTaskVersion(taskId);
      const confirmedOrder = ++mutationSeqRef.current;
      absorbDiscoveredSubtasksIntoBaseline(taskId, [
        detachedSelectedTaskRef.current,
        tasksRef.current.find((t) => t.id === taskId),
      ]);
      const baseline = taskBaselineRef.current.get(taskId);
      const currentUser = userRef.current;

      const baseTask =
        baseline?.task ??
        (detachedSelectedTaskRef.current?.id === taskId
          ? detachedSelectedTaskRef.current
          : null) ??
        tasksRef.current.find((t) => t.id === taskId) ??
        null;
      const nextConfirmed = baseTask
        ? reconcileTaskWithCurrentUser(
            { ...baseTask, subtasks: updater(baseTask.subtasks) },
            currentUser,
          )
        : null;

      // Optimistic (unconfirmed) delete is still in flight: keep parent hidden while updating rollback baseline
      if (deleteEntry && deleteEntry.settledAt === null) {
        const deltas = taskSubtaskDeltasRef.current.get(taskId) ?? [];
        deltas.push({ confirmedOrder, apply: updater });
        taskSubtaskDeltasRef.current.set(taskId, deltas);
        if (nextConfirmed) {
          const settledAt = ++settledSeqRef.current;
          taskBaselineRef.current.set(taskId, {
            task: nextConfirmed,
            settledEntry: { task: nextConfirmed, seq, settledAt },
          });
        }
        if (remainingInFlight === 0) {
          taskInFlightSeqsRef.current.delete(taskId);
          taskBaselineRef.current.delete(taskId);
          taskSubtaskDeltasRef.current.delete(taskId);
        }
        return;
      }

      if (remainingInFlight === 0) {
        taskInFlightSeqsRef.current.delete(taskId);
        taskBaselineRef.current.delete(taskId);
        taskSubtaskDeltasRef.current.delete(taskId);
        if (nextConfirmed) {
          syncUpdatedTaskLocally(nextConfirmed, seq);
        } else {
          updateTaskSubtasksLocally(taskId, updater, { seq, settled: true });
        }
        bumpDashboardRefresh();
        flushDeferredTaskRefresh(taskId);
        return;
      }

      const deltas = taskSubtaskDeltasRef.current.get(taskId) ?? [];
      deltas.push({ confirmedOrder, apply: updater });
      taskSubtaskDeltasRef.current.set(taskId, deltas);

      if (nextConfirmed) {
        const settledAt = ++settledSeqRef.current;
        taskBaselineRef.current.set(taskId, {
          task: nextConfirmed,
          settledEntry: { task: nextConfirmed, seq, settledAt },
        });
        const nextDisplaySubtasks = applyPendingSubtaskOptimism(
          taskId,
          nextConfirmed.subtasks,
        );
        updateTaskSubtasksLocally(taskId, () => nextDisplaySubtasks);
        const existingOverlay = taskSyncRef.current.updated.get(taskId);
        if (!existingOverlay || existingOverlay.settledAt !== null) {
          recordOptimisticTaskUpdate(
            { ...nextConfirmed, subtasks: nextDisplaySubtasks },
            seq,
          );
        }
      } else {
        updateTaskSubtasksLocally(taskId, (list) =>
          applyPendingSubtaskOptimism(taskId, updater(list)),
        );
      }
    },
    [
      bumpTaskVersion,
      absorbDiscoveredSubtasksIntoBaseline,
      applyPendingSubtaskOptimism,
      recordOptimisticTaskUpdate,
      syncUpdatedTaskLocally,
      updateTaskSubtasksLocally,
      bumpDashboardRefresh,
      flushDeferredTaskRefresh,
    ],
  );

  const handleCreateSubtask = useCallback(
    async (taskId: string, title: string) => {
      const seq = ++mutationSeqRef.current;
      const baselineTask =
        taskSyncRef.current.updated.get(taskId)?.task ??
        (detachedSelectedTaskRef.current?.id === taskId
          ? detachedSelectedTaskRef.current
          : null) ??
        tasksRef.current.find((t) => t.id === taskId) ??
        null;
      beginTaskMutation(taskId, seq, baselineTask, "subtask");
      try {
        const created = await api.subtasks.create(workspaceId, taskId, {
          title,
        });
        if (!isMountedRef.current || prevWorkspaceIdRef.current !== workspaceId) return;
        const subKey = `${taskId}:${created.id}`;
        if (
          subtaskDeletedSeqRef.current.has(subKey) ||
          subtaskRemoteDeletedRef.current.has(subKey)
        ) {
          dropStaleSubtaskMutation(taskId, seq);
          return;
        }
        if ((subtaskObservedReadOrderRef.current.get(subKey) ?? 0) === 0) {
          subtaskCreatedSettledAtRef.current.set(
            subKey,
            settledSeqRef.current + 1,
          );
        }
        completeSubtaskMutationSuccess(taskId, seq, (list) => {
          if (
            subtaskDeletedSeqRef.current.has(subKey) ||
            subtaskRemoteDeletedRef.current.has(subKey)
          ) {
            return list;
          }
          if (list.some((s) => s.id === created.id)) {
            return list;
          }
          const confirmed = subtaskConfirmedFieldsRef.current.get(subKey);
          const hasPositionCollision = list.some(
            (item) => item.position === created.position,
          );
          const nextPosition = hasPositionCollision
            ? list.reduce((max, item) => Math.max(max, item.position), -1) + 1
            : created.position;
          const inserted = {
            ...created,
            ...(confirmed?.title !== undefined ? { title: confirmed.title } : {}),
            ...(confirmed?.isCompleted !== undefined
              ? { isCompleted: confirmed.isCompleted }
              : {}),
            position: nextPosition,
          };
          return [...list, inserted].sort((a, b) => a.position - b.position);
        });
      } catch (err) {
        if (isMountedRef.current) {
          if (prevWorkspaceIdRef.current === workspaceId) {
            handleTaskMutationFailureRollback(taskId, seq, "subtask");
          }
          pushToast({
            title: tRef.current("workspace.createSubtaskError"),
            description: getErrorMessage(err),
            tone: "error",
          });
        }
      }
    },
    [
      workspaceId,
      beginTaskMutation,
      dropStaleSubtaskMutation,
      completeSubtaskMutationSuccess,
      handleTaskMutationFailureRollback,
      pushToast,
    ],
  );

  const handleUpdateSubtask = useCallback(
    async (
      taskId: string,
      subtaskId: string,
      patch: { title?: string; isCompleted?: boolean },
    ) => {
      const mutationSeq = ++mutationSeqRef.current;
      const baselineTask =
        taskSyncRef.current.updated.get(taskId)?.task ??
        (detachedSelectedTaskRef.current?.id === taskId
          ? detachedSelectedTaskRef.current
          : null) ??
        tasksRef.current.find((t) => t.id === taskId) ??
        null;
      beginTaskMutation(taskId, mutationSeq, baselineTask, "subtask");
      const subKey = `${taskId}:${subtaskId}`;
      const pendingPatches =
        subtaskPendingPatchesRef.current.get(subKey) ??
        new Map<number, { title?: string; isCompleted?: boolean }>();
      pendingPatches.set(mutationSeq, patch);
      subtaskPendingPatchesRef.current.set(subKey, pendingPatches);
      const clearPendingPatch = () => {
        const map = subtaskPendingPatchesRef.current.get(subKey);
        map?.delete(mutationSeq);
        if (map && map.size === 0) {
          subtaskPendingPatchesRef.current.delete(subKey);
        }
      };
      updateTaskSubtasksLocally(
        taskId,
        (list) => list.map((s) => (s.id === subtaskId ? { ...s, ...patch } : s)),
        { seq: mutationSeq, settled: false },
      );
      try {
        const updated = await api.subtasks.update(
          workspaceId,
          taskId,
          subtaskId,
          patch,
        );
        clearPendingPatch();
        if (!isMountedRef.current || prevWorkspaceIdRef.current !== workspaceId) return;
        const hasMorePendingPatches =
          (subtaskPendingPatchesRef.current.get(subKey)?.size ?? 0) > 0;
        const observedAbsent =
          !hasMorePendingPatches &&
          subtaskPendingRemoteDeletesRef.current.has(subKey);
        if (
          subtaskDeletedSeqRef.current.has(subKey) ||
          subtaskRemoteDeletedRef.current.has(subKey) ||
          observedAbsent
        ) {
          if (observedAbsent) {
            subtaskRemoteDeletedRef.current.add(subKey);
            subtaskPendingRemoteDeletesRef.current.delete(subKey);
            subtaskConfirmedFieldsRef.current.delete(subKey);
            bumpTaskVersion(taskId);
            const existingBaseline = taskBaselineRef.current.get(taskId);
            if (existingBaseline?.task) {
              const cleanedTask = reconcileTaskWithCurrentUser(
                {
                  ...existingBaseline.task,
                  subtasks: existingBaseline.task.subtasks.filter(
                    (s) => s.id !== subtaskId,
                  ),
                },
                userRef.current,
              );
              const settledAt = ++settledSeqRef.current;
              taskBaselineRef.current.set(taskId, {
                task: cleanedTask,
                settledEntry: {
                  task: cleanedTask,
                  seq: mutationSeq,
                  settledAt,
                },
              });
              const nextDisplaySubtasks = applyPendingSubtaskOptimism(
                taskId,
                cleanedTask.subtasks,
              );
              updateTaskSubtasksLocally(taskId, () => nextDisplaySubtasks);
            }
          }
          dropStaleSubtaskMutation(taskId, mutationSeq);
          return;
        }
        const applyTitle =
          patch.title !== undefined &&
          mutationSeq > (subtaskConfirmedSeqRef.current.get(`${subKey}:title`) ?? 0);
        const applyCompleted =
          patch.isCompleted !== undefined &&
          mutationSeq >
            (subtaskConfirmedSeqRef.current.get(`${subKey}:isCompleted`) ?? 0);
        if (!applyTitle && !applyCompleted) {
          dropStaleSubtaskMutation(taskId, mutationSeq);
          return;
        }
        const confirmedSettledAt = settledSeqRef.current + 1;
        if (applyTitle) {
          subtaskConfirmedSeqRef.current.set(`${subKey}:title`, mutationSeq);
          subtaskConfirmedSettledAtRef.current.set(
            `${subKey}:title`,
            confirmedSettledAt,
          );
        }
        if (applyCompleted) {
          subtaskConfirmedSeqRef.current.set(`${subKey}:isCompleted`, mutationSeq);
          subtaskConfirmedSettledAtRef.current.set(
            `${subKey}:isCompleted`,
            confirmedSettledAt,
          );
        }
        const prevFields = subtaskConfirmedFieldsRef.current.get(subKey);
        subtaskConfirmedFieldsRef.current.set(subKey, {
          ...prevFields,
          ...(applyTitle ? { title: updated.title } : {}),
          ...(applyCompleted ? { isCompleted: updated.isCompleted } : {}),
        });
        completeSubtaskMutationSuccess(taskId, mutationSeq, (list) => {
          if (
            subtaskDeletedSeqRef.current.has(subKey) ||
            subtaskRemoteDeletedRef.current.has(subKey)
          ) {
            return list;
          }
          const effectiveApplyTitle =
            applyTitle &&
            (subtaskFieldSupersededOrderRef.current.get(`${subKey}:title`) ??
              0) < mutationSeq;
          const effectiveApplyCompleted =
            applyCompleted &&
            (subtaskFieldSupersededOrderRef.current.get(
              `${subKey}:isCompleted`,
            ) ?? 0) < mutationSeq;
          if (!effectiveApplyTitle && !effectiveApplyCompleted) {
            return list;
          }
          if (list.some((s) => s.id === subtaskId)) {
            return list.map((s) =>
              s.id === subtaskId
                ? {
                    ...s,
                    ...(effectiveApplyTitle ? { title: updated.title } : {}),
                    ...(effectiveApplyCompleted
                      ? { isCompleted: updated.isCompleted }
                      : {}),
                  }
                : s,
            );
          }
          const confirmed = subtaskConfirmedFieldsRef.current.get(subKey);
          const inserted: TaskDto["subtasks"][number] = {
            ...updated,
            ...(confirmed?.title !== undefined ? { title: confirmed.title } : {}),
            ...(confirmed?.isCompleted !== undefined
              ? { isCompleted: confirmed.isCompleted }
              : {}),
          };
          return [...list, inserted].sort((a, b) => a.position - b.position);
        });
      } catch (err) {
        clearPendingPatch();
        if (isMountedRef.current && prevWorkspaceIdRef.current === workspaceId) {
          const isNotFound =
            err instanceof ApiError && err.code === "SUBTASK_NOT_FOUND";
          const hasMorePendingPatches =
            (subtaskPendingPatchesRef.current.get(subKey)?.size ?? 0) > 0;
          if (
            isNotFound ||
            (!hasMorePendingPatches &&
              subtaskPendingRemoteDeletesRef.current.has(subKey))
          ) {
            subtaskRemoteDeletedRef.current.add(subKey);
            subtaskPendingRemoteDeletesRef.current.delete(subKey);
            subtaskConfirmedFieldsRef.current.delete(subKey);
            bumpTaskVersion(taskId);
            const existingBaseline = taskBaselineRef.current.get(taskId);
            if (existingBaseline?.task) {
              const cleanedTask = reconcileTaskWithCurrentUser(
                {
                  ...existingBaseline.task,
                  subtasks: existingBaseline.task.subtasks.filter(
                    (s) => s.id !== subtaskId,
                  ),
                },
                userRef.current,
              );
              const settledAt = ++settledSeqRef.current;
              taskBaselineRef.current.set(taskId, {
                task: cleanedTask,
                settledEntry: {
                  task: cleanedTask,
                  seq: mutationSeq,
                  settledAt,
                },
              });
            }
          }
          handleTaskMutationFailureRollback(taskId, mutationSeq, "subtask");
          pushToast({
            title: tRef.current("workspace.updateSubtaskError"),
            description: getErrorMessage(err),
            tone: "error",
          });
        }
      }
    },
    [
      workspaceId,
      beginTaskMutation,
      applyPendingSubtaskOptimism,
      bumpTaskVersion,
      dropStaleSubtaskMutation,
      completeSubtaskMutationSuccess,
      handleTaskMutationFailureRollback,
      updateTaskSubtasksLocally,
      pushToast,
    ],
  );

  const handleReorderSubtasks = useCallback(
    async (taskId: string, orderedSubtaskIds: string[]) => {
      const mutationSeq = ++mutationSeqRef.current;
      const baselineTask =
        taskSyncRef.current.updated.get(taskId)?.task ??
        (detachedSelectedTaskRef.current?.id === taskId
          ? detachedSelectedTaskRef.current
          : null) ??
        tasksRef.current.find((t) => t.id === taskId) ??
        null;
      beginTaskMutation(taskId, mutationSeq, baselineTask, "subtask");
      const pendingReorders =
        taskPendingReordersRef.current.get(taskId) ?? new Map<number, string[]>();
      pendingReorders.set(mutationSeq, orderedSubtaskIds);
      taskPendingReordersRef.current.set(taskId, pendingReorders);
      const clearPendingReorder = () => {
        const map = taskPendingReordersRef.current.get(taskId);
        map?.delete(mutationSeq);
        if (map && map.size === 0) {
          taskPendingReordersRef.current.delete(taskId);
        }
      };
      updateTaskSubtasksLocally(
        taskId,
        (list) => {
          const byId = new Map(list.map((s) => [s.id, s]));
          return orderedSubtaskIds
            .map((id, idx) => {
              const found = byId.get(id);
              return found ? { ...found, position: idx } : null;
            })
            .filter((s): s is NonNullable<typeof s> => s !== null);
        },
        { seq: mutationSeq, settled: false },
      );
      try {
        const res = await api.subtasks.reorder(workspaceId, taskId, {
          orderedSubtaskIds,
        });
        clearPendingReorder();
        if (!isMountedRef.current || prevWorkspaceIdRef.current !== workspaceId) return;
        if (mutationSeq <= (taskReorderConfirmedSeqRef.current.get(taskId) ?? 0)) {
          dropStaleSubtaskMutation(taskId, mutationSeq);
          return;
        }
        taskReorderConfirmedSeqRef.current.set(taskId, mutationSeq);
        taskReorderConfirmedSettledAtRef.current.set(
          taskId,
          settledSeqRef.current + 1,
        );
        completeSubtaskMutationSuccess(taskId, mutationSeq, (list) => {
          if (
            (taskReorderSupersededOrderRef.current.get(taskId) ?? 0) >=
            mutationSeq
          ) {
            return list;
          }
          const byId = new Map(list.map((s) => [s.id, s]));
          const ordered: TaskDto["subtasks"] = [];
          const seen = new Set<string>();
          for (const serverItem of res.items) {
            const subKey = `${taskId}:${serverItem.id}`;
            if (
              subtaskDeletedSeqRef.current.has(subKey) ||
              subtaskRemoteDeletedRef.current.has(subKey)
            ) {
              continue;
            }
            seen.add(serverItem.id);
            const existing = byId.get(serverItem.id);
            ordered.push(
              existing
                ? { ...existing, position: ordered.length }
                : { ...serverItem, position: ordered.length },
            );
          }
          const maxOrderedPos = ordered.length - 1;
          const usedPositions = new Set(ordered.map((s) => s.position));
          const unseen: TaskDto["subtasks"] = [];
          for (const item of list) {
            if (!seen.has(item.id)) {
              const subKey = `${taskId}:${item.id}`;
              if (
                subtaskDeletedSeqRef.current.has(subKey) ||
                subtaskRemoteDeletedRef.current.has(subKey)
              ) {
                continue;
              }
              let nextPos = item.position;
              if (nextPos <= maxOrderedPos || usedPositions.has(nextPos)) {
                let maxPos = maxOrderedPos;
                for (const p of usedPositions) {
                  if (p > maxPos) maxPos = p;
                }
                nextPos = maxPos + 1;
              }
              usedPositions.add(nextPos);
              unseen.push({ ...item, position: nextPos });
            }
          }
          unseen.sort((a, b) => a.position - b.position);
          return [...ordered, ...unseen];
        });
      } catch (err) {
        clearPendingReorder();
        if (isMountedRef.current && prevWorkspaceIdRef.current === workspaceId) {
          handleTaskMutationFailureRollback(taskId, mutationSeq, "subtask");
          pushToast({
            title: tRef.current("workspace.reorderSubtasksError"),
            description: getErrorMessage(err),
            tone: "error",
          });
        }
      }
    },
    [
      workspaceId,
      beginTaskMutation,
      dropStaleSubtaskMutation,
      completeSubtaskMutationSuccess,
      handleTaskMutationFailureRollback,
      updateTaskSubtasksLocally,
      pushToast,
    ],
  );

  const handleDeleteSubtask = useCallback(
    async (taskId: string, subtaskId: string) => {
      const mutationSeq = ++mutationSeqRef.current;
      const baselineTask =
        taskSyncRef.current.updated.get(taskId)?.task ??
        (detachedSelectedTaskRef.current?.id === taskId
          ? detachedSelectedTaskRef.current
          : null) ??
        tasksRef.current.find((t) => t.id === taskId) ??
        null;
      beginTaskMutation(taskId, mutationSeq, baselineTask, "subtask");
      const subKey = `${taskId}:${subtaskId}`;
      const pendingDeletes =
        subtaskPendingDeletesRef.current.get(subKey) ?? new Set<number>();
      pendingDeletes.add(mutationSeq);
      subtaskPendingDeletesRef.current.set(subKey, pendingDeletes);
      const clearPendingDelete = () => {
        const set = subtaskPendingDeletesRef.current.get(subKey);
        set?.delete(mutationSeq);
        if (set && set.size === 0) {
          subtaskPendingDeletesRef.current.delete(subKey);
        }
      };
      updateTaskSubtasksLocally(
        taskId,
        (list) => list.filter((s) => s.id !== subtaskId),
        { seq: mutationSeq, settled: false },
      );
      try {
        await api.subtasks.delete(workspaceId, taskId, subtaskId);
        clearPendingDelete();
        if (!isMountedRef.current || prevWorkspaceIdRef.current !== workspaceId) return;
        subtaskConfirmedSeqRef.current.set(subKey, mutationSeq);
        subtaskDeletedSeqRef.current.set(subKey, mutationSeq);
        completeSubtaskMutationSuccess(taskId, mutationSeq, (list) =>
          list.filter((s) => s.id !== subtaskId),
        );
      } catch (err) {
        clearPendingDelete();
        if (isMountedRef.current && prevWorkspaceIdRef.current === workspaceId) {
          if (err instanceof ApiError && err.code === "SUBTASK_NOT_FOUND") {
            subtaskRemoteDeletedRef.current.add(subKey);
            subtaskPendingRemoteDeletesRef.current.delete(subKey);
            subtaskConfirmedFieldsRef.current.delete(subKey);
            completeSubtaskMutationSuccess(taskId, mutationSeq, (list) =>
              list.filter((s) => s.id !== subtaskId),
            );
            return;
          }
          handleTaskMutationFailureRollback(taskId, mutationSeq, "subtask");
          pushToast({
            title: tRef.current("workspace.deleteSubtaskError"),
            description: getErrorMessage(err),
            tone: "error",
          });
        }
      }
    },
    [
      workspaceId,
      beginTaskMutation,
      completeSubtaskMutationSuccess,
      handleTaskMutationFailureRollback,
      updateTaskSubtasksLocally,
      pushToast,
    ],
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
        updateTaskSync((current) => {
          if (current.updated.size === 0) return current;
          let changed = false;
          const updated = new Map(current.updated);
          for (const [id, entry] of current.updated) {
            if (entry.task.assigneeId === removedUserId) {
              changed = true;
              updated.set(id, {
                ...entry,
                task: { ...entry.task, assigneeId: null, assignee: null },
              });
            }
          }
          return changed ? { ...current, updated } : current;
        });
        setFilters((prev) =>
          prev.assigneeId === removedUserId ? { ...prev, assigneeId: "" } : prev,
        );
        bumpDashboardRefresh();
        void refreshTasks({ silent: true });
      }
    },
    [refreshMetadata, updateTaskSync, bumpDashboardRefresh, refreshTasks, setFilters],
  );

  // Project & Tag sidebar mutations (Admin only)
  const sidebarProjects = useMemo(() => {
    if (!pendingProjectOrder) return projects;
    const order = new Map(pendingProjectOrder.map((id, index) => [id, index]));
    return [...projects].sort((a, b) => (order.get(a.id) ?? order.size) - (order.get(b.id) ?? order.size));
  }, [pendingProjectOrder, projects]);

  async function reorderProjects(orderedProjectIds: string[]) {
    if (pendingProjectOrder || activeWorkspace.role !== "admin") return;
    const version = ++projectOrderVersion.current;
    const current = () => isMountedRef.current && userRef.current.id === user.id &&
      prevWorkspaceIdRef.current === workspaceId && version === projectOrderVersion.current;
    setPendingProjectOrder(orderedProjectIds);
    try {
      const { items } = await api.projects.reorder(workspaceId, { orderedProjectIds });
      if (!current()) return;
      // Only merge order, preserving later edits, archiving and task counts.
      const order = new Map(items.map(p => [p.id, p.sortOrder]));
      setProjects(prev => prev.map(p => ({ ...p, sortOrder: order.get(p.id) ?? p.sortOrder }))
        .sort((a, b) => a.sortOrder - b.sortOrder));
    } catch (err) {
      if (current()) pushToast({ title: tRef.current("sidebar.sortError"), description: getErrorMessage(err), tone: "error" });
    } finally {
      if (current()) {
        projectOrderVersion.current++;
        setPendingProjectOrder(null);
        void refreshCountsAndProjects();
      }
    }
  }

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
        bumpDashboardRefresh();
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
      bumpDashboardRefresh,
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
        bumpDashboardRefresh();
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
    [workspaceId, filters.tagId, bumpDashboardRefresh, refreshTasks, pushToast, setFilters],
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
      railExpandSidebarRef.current ?? (settingsPageOpen
        ? settingsExpandSidebarRef.current
        : headerExpandSidebarRef.current),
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

  const fetchFreshTaskForJump = useCallback(
    async (
      expectedWorkspaceId: string,
      targetTaskId: string,
      jumpSelectionSeq: number,
      shouldAbort?: () => boolean,
    ): Promise<{ task: TaskDto; authoritative: boolean } | null> => {
      const startedDeletedSeq = taskDeletedSeqRef.current.get(targetTaskId) ?? 0;
      for (let attempt = 0; attempt < 3; attempt++) {
        const attemptVersion = taskVersionRef.current.get(targetTaskId) ?? 0;
        const attemptSettledSeq = settledSeqRef.current;
        const fetchReadOrder = ++readOrderRef.current;
        const fullTask = await api.tasks.get(expectedWorkspaceId, targetTaskId);
        if (
          !isMountedRef.current ||
          prevWorkspaceIdRef.current !== expectedWorkspaceId ||
          shouldAbort?.()
        ) {
          return null;
        }
        if (
          taskSyncRef.current.deleted.has(targetTaskId) ||
          (taskDeletedSeqRef.current.get(targetTaskId) ?? 0) > startedDeletedSeq ||
          selectionSeqRef.current !== jumpSelectionSeq
        ) {
          return null;
        }
        const hasInFlight =
          (taskInFlightSeqsRef.current.get(targetTaskId)?.size ?? 0) > 0;
        const versionChanged =
          (taskVersionRef.current.get(targetTaskId) ?? 0) !== attemptVersion;
        const latestRead = taskLatestReadRef.current.get(targetTaskId);
        const isStaleRead = Boolean(
          latestRead && fetchReadOrder < latestRead.readOrder,
        );
        if (!versionChanged && !hasInFlight) {
          if (isStaleRead) {
            if (attempt < 2) {
              continue;
            }
            if (latestRead) {
              return { task: latestRead.task, authoritative: false };
            }
            return null;
          }
          recordAuthoritativeReadObservation(fullTask, fetchReadOrder);
          return { task: fullTask, authoritative: true };
        }
        if (!versionChanged && !isStaleRead) {
          if (taskBaselineRef.current.has(targetTaskId)) {
            absorbDiscoveredSubtasksIntoBaseline(targetTaskId, [fullTask], {
              authoritativeFetchSettledSeq: attemptSettledSeq,
              fetchReadOrder,
            });
          }
          recordAuthoritativeReadObservation(fullTask, fetchReadOrder);
        }
        const activeLocal =
          taskSyncRef.current.updated.get(targetTaskId)?.task ??
          (detachedSelectedTaskRef.current?.id === targetTaskId
            ? detachedSelectedTaskRef.current
            : null);
        if (activeLocal) {
          return { task: activeLocal, authoritative: false };
        }
        if (!versionChanged) {
          if (isStaleRead) {
            if (attempt < 2) {
              continue;
            }
            if (latestRead) {
              return { task: latestRead.task, authoritative: false };
            }
            return null;
          }
          return { task: fullTask, authoritative: false };
        }
        // A mutation confirmed while GET was in flight and its overlay was already
        // pruned (e.g. after a Dashboard refresh). Re-fetch instead of showing stale GET data.
      }
      return null;
    },
    [absorbDiscoveredSubtasksIntoBaseline, recordAuthoritativeReadObservation],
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
      if (inCurrentList && hasTaskListRef.current) {
        showTaskPage();
        handleSelectListTask(inCurrentList.id);
        return;
      }

      const targetTaskId = notification.taskId;
      const expectedWorkspaceId = workspaceId;
      const jumpSelectionSeq = ++selectionSeqRef.current;

      try {
        const resolved = await fetchFreshTaskForJump(
          expectedWorkspaceId,
          targetTaskId,
          jumpSelectionSeq,
        );
        if (!resolved) return;
        showTaskPage();
        showTask(resolved.task, { authoritative: resolved.authoritative });
      } catch (err) {
        if (isMountedRef.current && selectionSeqRef.current === jumpSelectionSeq) {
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
      handleSelectListTask,
      fetchFreshTaskForJump,
      pushToast,
      showTaskPage,
      showTask,
      resolveNotificationReturnFocus,
    ],
  );

  function reloadWorkspaceTasks() {
    if (!isMountedRef.current || prevWorkspaceIdRef.current !== workspaceId) return;
    mutationSeqRef.current++;
    bumpDashboardRefresh();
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
      const jumpSelectionSeq = ++selectionSeqRef.current;
      try {
        if (wid !== workspaceId) throw new Error(tRef.current("workspace.taskUnavailable"));
        const resolved = await fetchFreshTaskForJump(
          wid,
          id,
          jumpSelectionSeq,
          () => disposed || window.location.hash !== hash,
        );
        if (!resolved) return;
        showTaskPage();
        showTask(resolved.task, { authoritative: resolved.authoritative });
      } catch (err) {
        if (!disposed && selectionSeqRef.current === jumpSelectionSeq) {
          pushToast({ title: getErrorMessage(err), tone: "error" });
        }
      } finally {
        if (!disposed && window.location.hash === hash) {
          replaceHistoryState(window.history.state, window.location.pathname + window.location.search);
        }
      }
    }
    void openLink();
    window.addEventListener("hashchange", openLink);
    return () => { disposed = true; window.removeEventListener("hashchange", openLink); };
  }, [workspaceId, workspaces, onSelectWorkspace, fetchFreshTaskForJump, pushToast, showTaskPage, showTask]);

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

  const sidebarControls = {
    sidebarCollapsedDesktop: sidebar.hidden,
    onExpandDesktopSidebar: () => sidebar.setCollapsed(false),
    onOpenMobileSidebar: () => setMobileSidebarOpen(true),
    mobileMenuTriggerRef: headerMobileMenuRef,
    expandSidebarTriggerRef: headerExpandSidebarRef,
  };

  return (
    <AppShell>
      <Sidebar
        user={effectiveUser}
        workspaces={workspaces}
        activeWorkspace={activeWorkspace}
        summary={summary}
        projects={sidebarProjects}
        onReorderProjects={reorderProjects}
        reorderingProjects={pendingProjectOrder !== null}
        tags={tags}
        navigation={navigation}
        savedViews={savedViews}
        onCreateBoard={() => { showTaskPage(); openSavedViewDialog(true); }}
        activePersonalViewId={isPersonalView ? personalViewId : null}
        onSelectPersonalView={selectPersonalView}
        selectedTagFilterId={filters.tagId || null}
        unreadNotifications={unreadCount}
        isCollapsedDesktop={desktopSidebarCollapsed}
        collapseMode={sidebar.preferences.modes.workspace}
        expandRef={railExpandSidebarRef}
        isOpenMobile={mobileSidebarOpen}
        settingsPageOpen={settingsPageOpen}
        teamPageOpen={!!teamSection}
        notificationTriggerRef={setNotificationTriggerEl}
        mobileReturnFocusTo={getLiveMobileMenuTrigger}
        onToggleCollapseDesktop={() => sidebar.setCollapsed(!desktopSidebarCollapsed)}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        onSelectWorkspace={(id) => {
          if (!teamSection) showTaskPage();
          onSelectWorkspace(id);
        }}
        onSelectNavigation={navigateToTasks}
        onToggleTagFilter={(tagId) => {
          showTaskPage();
          if (!hasTaskList) {
            handleSelectNavigation({ kind: "view", view: "all" });
          }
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
          openSettingsPage(getSettingsHash(), returnFocusTo)
        }
        onOpenTeam={(destination) => openTeam(destination, getActiveSidebarTrigger(
          destination === "general" ? '[data-sidebar-trigger="team-settings"]' : '[data-sidebar-trigger="workspace-switcher"]',
        ))}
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
        onCycleTheme={handleCycleTheme}
        onLogout={onLogout}
      />

      {/* Main Content Pane */}
      <div ref={setWorkspaceContainer} className="relative flex min-w-0 flex-1">
        <AppMain hidden={settingsPageOpen}>
          <SiteNotice userId={user.id} />
          {renderPageSection(isTrashView ? (
            <TrashPanel
              key={savedViewsKey}
              workspaceId={workspaceId}
              density={listDensity}
              sidebarControls={sidebarControls}
              refreshSeq={trashRefreshSeq}
              onRestored={handleTaskRestored}
            />
          ) : <WorkspaceHeader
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
            dashboardRefreshRef={setDashboardRefreshTarget}
            boardGroupRef={setBoardGroupTarget}
            renderTools={controls => (
              <WorkspaceTools
                key={savedViewsKey}
                workspaceId={workspaceId}
                userId={user.id}
                members={members}
                projects={projects}
                tags={tags}
                tasks={loadedTaskQuery === taskQuery && !tasksError ? visibleTasks : []}
                rules={filters.advanced}
                onApply={advanced => setFilters({ ...filters, advanced })}
                onChanged={reloadWorkspaceTasks}
                onSelect={handleSelectListSourceTask}
                templateTarget={templateTarget}
              >
                {!isCalendarView && !customBoard && sortScope && <TaskSortMenu
                  key={personalViewId ?? sortScope}
                  savedView={Boolean(selectedSavedView)}
                  chronological={isDoneView || (navigation.kind === "view" && navigation.view === "upcoming")}
                  rules={taskSort}
                  onApply={rules => {
                    if (selectedSavedView) setSavedSort(rules);
                    else changeSort(sortScope, rules, () => pushToast({ title: tRef.current("sort.syncError"), tone: "error" }));
                  }}
                />}
                {controls}
              </WorkspaceTools>
            )}
            onSaveView={isDoneView || isDashboardView || (customBoard && !customBoard.owner) ? undefined : () => openSavedViewDialog()}
            editingSavedView={Boolean(editableView)}
            filters={filters}
            members={members}
            tags={tags}
            taskCount={isDashboardView ? null : loadedTaskQuery === taskQuery ? visibleTasks.length : null}
            completedTaskCount={loadedTaskQuery === taskQuery && !isCalendarView && effectiveDisplayMode === "board"
              ? visibleTasks.filter((task) => task.status === "done").length
              : undefined}
            {...sidebarControls}
            onChangeDisplayMode={handleChangeDisplayMode}
            onChangeFilters={setFilters}
            onNewTaskClick={focusNewTask}
          />)}

          {!isTrashView && <div className="flex-1 overflow-y-auto px-4 pt-2 [scrollbar-gutter:stable] sm:px-6 md:pt-4">
            {renderDashboard && (
              <div className="mx-auto max-w-6xl pb-8" hidden={holdPage && !dashboardReady} inert={holdPage}>
                <WorkDashboard
                  workspaceId={workspaceId}
                  userId={user.id}
                  members={members}
                  projects={projects}
                  refreshSeq={dashboardRefreshSeq}
                  refreshTarget={dashboardRefreshTarget}
                  active={isDashboardView}
                  onInitialLoad={handleDashboardLoad}
                  taskSync={taskSync}
                  getSettledSeq={getSettledSeq}
                  getNextReadOrder={getNextReadOrder}
                  reconcileFetchedItems={reconcileFetchedDashboardItems}
                  onSettledSync={pruneSettledTaskSync}
                  onSelect={handleSelectCachedTask}
                />
              </div>
            )}
            {renderPageSection(isDashboardView ? null : isCalendarView ? (
              <div className="mx-auto max-w-screen-2xl">
                {tasksError && (
                  <div
                    role="alert"
                    className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-destructive/25 bg-destructive-soft px-4 py-3 text-xs text-danger-text"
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
                <TaskCalendarView
                  date={calendarDate}
                  mode={calendarMode}
                  tasks={loadedTaskQuery === taskQuery ? visibleTasks : []}
                  projectsById={projectsById}
                  onPatchTask={handlePatchTask}
                  loading={tasksLoading || (loadedTaskQuery !== taskQuery && !tasksError)}
                  onChangeDate={setCalendarDate}
                  onChangeMode={setCalendarMode}
                  onAddTask={openCalendarComposer}
                  onSelectTask={handleSelectListSourceTask}
                  onMoveTask={handleMoveCalendarTask}
                />
              </div>
            ) : effectiveDisplayMode === "list" ? (
              <div className="task-list-width">
                {tasksError && (
                  <div
                    role="alert"
                    className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-destructive/25 bg-destructive-soft px-4 py-3 text-xs text-danger-text"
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
                    templateRef={setTemplateTarget}
                    navigation={navigation}
                    projects={projects}
                    members={members}
                    defaultStatus={filters.status || "todo"}
                    defaultAssigneeId={isMyTasks ? user.id : undefined}
                    onCreateTask={handleCreateTask}
                  />
                )}

                <div {...resultsProps}>
                  <TaskListView
                    automaticSort={taskSort.length > 0}
                    onAddTask={focusNewTask}
                    tasks={visibleTasks}
                    projectsById={projectsById}
                    navigation={displayedView.navigation}
                    selectedTaskId={selectedTaskId}
                    hasActiveFilters={hasActiveFilters}
                    loading={pending && !holdResults}
                    density={listDensity}
                    onSelectTask={handleSelectListTask}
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
              </div>
            ) : (
              <div className="lg:flex lg:h-full lg:flex-col">
                {tasksError && (
                  <div
                    role="alert"
                    className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-destructive/25 bg-destructive-soft px-4 py-3 text-xs text-danger-text"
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
                <div {...resultsProps} className="lg:flex lg:min-h-0 lg:flex-1 lg:flex-col">
                  <KanbanBoardView
                    key={personalViewId ?? sortScope}
                    customBoard={customBoard}
                    onRefresh={reloadWorkspaceTasks}
                    availableTasks={customBoard?.manual ? filteredTasks.filter(task => !customBoard.positions.has(task.id)) : undefined}
                    groupBy={boardGrouping}
                    onGroupChange={setBoardGrouping}
                    automaticSort={taskSort.length > 0}
                    groupTarget={boardGroupTarget}
                    tasks={visibleTasks}
                    onPatchTask={handlePatchTask}
                    projectsById={projectsById}
                    members={members}
                    navigation={displayedView.navigation}
                    selectedTaskId={selectedTaskId}
                    loading={pending && !holdResults}
                    addRequested={boardAddRequested && !pending && !commandPaletteOpen && !settingsPageOpen}
                    onAddRequestHandled={handleBoardAddRequestHandled}
                    onSelectTask={handleSelectListTask}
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
                </div>
              </div>
            ))}
          </div>}
        </AppMain>

        {teamSection && (
          <TeamSettingsPage
            {...sidebarControls}
            mobileMenuTriggerRef={settingsMobileMenuRef}
            expandSidebarTriggerRef={settingsExpandSidebarRef}
            focusHeadingSeq={settingsFocusSeq}
            section={teamSection}
            onSelectSection={(section) => selectSettingsHash(getTeamHash(section))}
            user={effectiveUser}
            workspace={activeWorkspace}
            workspaces={workspaces}
            members={members}
            onOpenAction={openTeam}
            onSelectWorkspace={onSelectWorkspace}
            onWorkspaceUpdated={(updated) => {
              if (isMountedRef.current) onWorkspaceUpdated(updated);
            }}
            onLeftWorkspace={(id) => {
              if (!isMountedRef.current) return;
              showTaskPage();
              onLeftWorkspace(id);
            }}
            onRefreshWorkspaces={onRefreshWorkspaces}
            onMembersChanged={handleMembersChanged}
            onBack={returnToTasks}
          />
        )}
        {settingsPageOpen && !teamSection && (
          <SettingsPage
            activeSection={settingsSection}
            onTasksImported={() => {
              if (!isMountedRef.current) return;
              bumpDashboardRefresh();
              void refreshTasks({ silent: true });
              void refreshCountsAndProjects();
            }}
            onSelectSection={(section) => selectSettingsHash(getSettingsHash(section))}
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
            sidebarCollapsedDesktop={sidebar.hidden}
            sidebarPreferences={sidebar.preferences}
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
            onOpenTeam={openTeam}
            onBack={returnToTasks}
            onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
            onExpandDesktopSidebar={() => sidebar.setCollapsed(false)}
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
          onClose={handleCloseTaskInspector}
          onPatchTask={handlePatchTask}
          onArchiveTask={handleArchiveTask}
          onSnoozeTask={handleSnoozeTask}
          onDeleteTask={handleDeleteTask}
          onCopied={task => { reloadWorkspaceTasks(); showTask(task, { authoritative: true }); }}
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
          key={savedViewsKey}
          boardProjects={creatingBoard ? projects : undefined}
          allowCurrent={!isDashboardView && !isDoneView && !isTrashView && !isCalendarView && !customBoard?.manual}
          custom={Boolean(customBoard && !creatingBoard)}
          initialName={editingView?.name ?? ""}
          initialStorage={creatingBoard ? "account" : editingView?.ownerId ? editingView.shared ? "team" : "account" : "browser"}
          onSave={saveCurrentView}
          onDelete={editingView ? deleteCurrentSavedView : undefined}
          onClose={() => { setSavedViewDialogOpen(false); setCreatingBoard(false); }}
          onRestoreFocus={() => restoreFocusIfLost([savedViewTriggerRef.current, getLiveMobileMenuTrigger])}
        />
      )}

      {/* Modals & Overlays */}
      <CommandPalette
        open={commandPaletteOpen}
        workspaceId={workspaceId}
        projects={projects}
        displayMode={effectiveDisplayMode}
        archiveView={readOnlyView}
        calendarView={isCalendarView || isPersonalView}
        dashboardView={isDashboardView}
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
        getNextReadOrder={getNextReadOrder}
        getSettledSeq={getSettledSeq}
        onSearchResults={handleCommandPaletteSearchResults}
        onSelectTask={(task, readOrder) => {
          showTaskPage();
          showTask(task, { readOrder });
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
          openSettingsPage(getSettingsHash(), commandPaletteOpenerRef.current)
        }
        onSettingsFocus={() => setSettingsFocusSeq((seq) => seq + 1)}
        onOpenTeamSettings={() => openTeam("general", commandPaletteOpenerRef.current)}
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

      {teamAction && (
        <TeamSettingsModal
          action={teamAction}
          returnFocusTo={() => resolveFocusTarget([
            teamModalReturnFocusRef.current,
            getActiveSidebarTrigger('[data-sidebar-trigger="workspace-switcher"]'),
            getLiveExpandSidebarTrigger(),
            getLiveMobileMenuTrigger(),
          ])}
          onClose={() => setTeamAction(null)}
          onWorkspaceCreatedOrJoined={(ws) => {
            showTaskPage();
            onWorkspaceCreatedOrJoined(ws);
          }}
        />
      )}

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
