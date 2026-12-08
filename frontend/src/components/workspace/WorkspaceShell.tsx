import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  AppLocale,
  CreateTaskRequest,
  NotificationDto,
  ProjectDto,
  ReorderTasksRequest,
  SmartView,
  TagDto,
  TaskDto,
  TaskQueryParams,
  UpdateTaskRequest,
  UserDto,
  WorkspaceMemberDto,
  WorkspaceSummaryCountsDto,
  WorkspaceSummaryDto,
} from "@contracts/api";
import { AlertCircle, RefreshCw } from "lucide-react";
import { api } from "@/api/endpoints";
import { getErrorMessage, isAbortError } from "@/api/client";
import { formatNotificationContent, useI18n } from "@/lib/i18n";
import {
  isFocusableLiveElement,
  queryLiveSidebarTrigger,
  resolveFocusTarget,
  restoreFocusIfLost,
} from "@/lib/focusRestore";
import { useTheme } from "@/lib/theme";
import { isTypingTarget } from "@/lib/taskMeta";
import { useIsDesktop } from "@/lib/useMediaQuery";
import { Button } from "@/components/ui/button";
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
import { KanbanBoardView } from "@/components/tasks/KanbanBoardView";
import {
  TaskInspector,
  type TaskDetailsPlacement,
  type TaskDetailsWidth,
} from "@/components/tasks/TaskInspector";
import { SettingsPage } from "@/components/settings/SettingsPage";
import {
  TeamSettingsModal,
  type TeamModalTab,
} from "@/components/modals/TeamSettingsModal";
import { ProjectModal } from "@/components/modals/ProjectModal";
import { TagModal } from "@/components/modals/TagModal";
import { CommandPalette } from "@/components/overlays/CommandPalette";
import { NotificationCenter } from "@/components/overlays/NotificationCenter";

const DESKTOP_NOTIF_KEY = "nexttodo_desktop_notifications";
const TASK_DETAILS_PLACEMENT_KEY = "nexttodo_task_details_placement";
const TASK_DETAILS_WIDTH_KEY = "nexttodo_task_details_width";
const SETTINGS_PAGE_HASH = "#/settings";

function readStoredDisplayMode(storageKey: string): DisplayMode {
  try {
    return window.localStorage.getItem(storageKey) === "board" ? "board" : "list";
  } catch {
    return "list";
  }
}

function getDesktopPermission():
  | NotificationPermission
  | "insecure"
  | "unsupported" {
  if (typeof window === "undefined") return "unsupported";
  if (window.isSecureContext === false) return "insecure";
  return typeof window.Notification?.requestPermission === "function"
    ? window.Notification.permission
    : "unsupported";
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
  onLogout,
}: WorkspaceShellProps) {
  const { locale, setLocale, toggleLocale, t } = useI18n();
  const { cycleTheme } = useTheme();
  const { pushToast } = useToast();
  const isDesktopViewport = useIsDesktop();

  const tRef = useRef(t);
  tRef.current = t;

  const handleLocaleChange = useCallback(
    (nextLocale: AppLocale) => {
      if (onChangeLocale) {
        onChangeLocale(nextLocale);
      } else {
        setLocale(nextLocale);
      }
    },
    [onChangeLocale, setLocale],
  );

  const handleLocaleToggle = useCallback(() => {
    if (onToggleLocale) {
      onToggleLocale();
    } else if (onChangeLocale) {
      onChangeLocale(locale === "zh-CN" ? "en" : "zh-CN");
    } else {
      toggleLocale();
    }
  }, [onToggleLocale, onChangeLocale, locale, toggleLocale]);

  const workspaceId = activeWorkspace.id;
  const displayModeStorageKey = `nexttodo_display_mode_${workspaceId}`;

  // Navigation & View state
  const [navigation, setNavigation] = useState<NavigationSelection>({
    kind: "view",
    view: "today",
  });
  const [settingsPageOpen, setSettingsPageOpen] = useState(
    () => window.location.hash === SETTINGS_PAGE_HASH,
  );
  const [displayMode, setDisplayMode] = useState(() =>
    readStoredDisplayMode(displayModeStorageKey),
  );
  const [taskDetailsPlacement, setTaskDetailsPlacement] =
    useState<TaskDetailsPlacement>(() => {
      try {
        const stored = window.localStorage.getItem(TASK_DETAILS_PLACEMENT_KEY);
        return stored === "right" ? "right" : "center";
      } catch {
        return "center";
      }
    });
  const [taskDetailsWidth, setTaskDetailsWidth] = useState<TaskDetailsWidth>(() => {
    try {
      const stored = window.localStorage.getItem(TASK_DETAILS_WIDTH_KEY);
      return stored === "standard" ? "standard" : "wide";
    } catch {
      return "wide";
    }
  });
  const [filters, setFilters] = useState<TaskFilters>({
    ...EMPTY_TASK_FILTERS,
  });

  // Core workspace entities
  const [summary, setSummary] = useState<WorkspaceSummaryCountsDto | null>(null);
  const [projects, setProjects] = useState<ProjectDto[]>([]);
  const [tags, setTags] = useState<TagDto[]>([]);
  const [members, setMembers] = useState<WorkspaceMemberDto[]>([]);
  const [tasks, setTasks] = useState<TaskDto[]>([]);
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
  const [desktopPermission, setDesktopPermission] =
    useState(getDesktopPermission);
  const [desktopNotifEnabled, setDesktopNotifEnabled] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(DESKTOP_NOTIF_KEY) === "true";
    } catch {
      return false;
    }
  });
  const seenReminderIdsRef = useRef<Set<string>>(new Set());
  const notificationsInitializedRef = useRef(false);

  // Overlays & modals
  const [desktopSidebarCollapsed, setDesktopSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [notificationAnchorEl, setNotificationAnchorEl] =
    useState<HTMLButtonElement | null>(null);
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
  const headerMobileMenuRef = useRef<HTMLButtonElement | null>(null);
  const settingsMobileMenuRef = useRef<HTMLButtonElement | null>(null);
  const headerExpandSidebarRef = useRef<HTMLButtonElement | null>(null);
  const settingsExpandSidebarRef = useRef<HTMLButtonElement | null>(null);
  const commandPaletteOpenerRef = useRef<HTMLElement | null>(null);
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

  const isCompletedView =
    navigation.kind === "view" && navigation.view === "completed";

  const hasActiveFilters = Boolean(
    filters.assigneeId ||
      filters.priority ||
      (!isCompletedView && filters.status) ||
      filters.tagId,
  );

  const handleSelectNavigation = useCallback(
    (nextNav: NavigationSelection) => {
      setNavigation(nextNav);
      if (nextNav.kind === "view") {
        setFilters((prev) =>
          prev.status &&
          (nextNav.view === "completed" ||
            (displayMode === "list" && prev.status === "done"))
            ? { ...prev, status: "" }
            : prev,
        );
      }
    },
    [displayMode],
  );

  useEffect(() => {
    const syncPage = () => {
      setSettingsPageOpen(window.location.hash === SETTINGS_PAGE_HASH);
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
    if (window.location.hash !== SETTINGS_PAGE_HASH) return;
    const { pathname, search } = window.location;
    window.history.replaceState(null, "", `${pathname}${search}`);
    setSettingsPageOpen(false);
    setMobileSidebarOpen(false);
  }, []);

  const openSettingsPage = () => {
    if (window.location.hash !== SETTINGS_PAGE_HASH) {
      window.history.pushState({ nexttodoFromTasks: true }, "", SETTINGS_PAGE_HASH);
      setSettingsPageOpen(true);
    }
    setMobileSidebarOpen(false);
  };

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

  const handleChangeDisplayMode = useCallback(
    (mode: DisplayMode) => {
      setDisplayMode(mode);
      try {
        window.localStorage.setItem(displayModeStorageKey, mode);
      } catch {
        // ignore storage errors
      }
      if (mode === "list" && navigation.kind === "view") {
        setFilters((prev) =>
          prev.status === "done" ? { ...prev, status: "" } : prev,
        );
      }
    },
    [displayModeStorageKey, navigation.kind],
  );

  const handleTaskDetailsPlacementChange = (placement: TaskDetailsPlacement) => {
    setTaskDetailsPlacement(placement);
    try {
      window.localStorage.setItem(TASK_DETAILS_PLACEMENT_KEY, placement);
    } catch {
      // ignore storage errors
    }
  };

  const handleTaskDetailsWidthChange = (width: TaskDetailsWidth) => {
    setTaskDetailsWidth(width);
    try {
      window.localStorage.setItem(TASK_DETAILS_WIDTH_KEY, width);
    } catch {
      // ignore storage errors
    }
  };

  // Reset per-workspace state if workspaceId ever changes without remounting
  useEffect(() => {
    if (prevWorkspaceIdRef.current === workspaceId) return;
    prevWorkspaceIdRef.current = workspaceId;
    tasksAbortRef.current?.abort();
    metadataAbortRef.current?.abort();
    countsAbortRef.current?.abort();
    notificationsAbortRef.current?.abort();
    setNavigation({ kind: "view", view: "today" });
    setDisplayMode(readStoredDisplayMode(displayModeStorageKey));
    setFilters({ ...EMPTY_TASK_FILTERS });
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
      setMembers(membersRes.items);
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

  const buildTaskQuery = useCallback((): TaskQueryParams => {
    const query: TaskQueryParams = {
      includeCompleted: displayMode === "board" ? true : undefined,
      assigneeId: filters.assigneeId || undefined,
      priority: filters.priority || undefined,
      status: isCompletedView ? undefined : filters.status || undefined,
      tagId: filters.tagId || undefined,
    };
    if (navigation.kind === "project") {
      query.projectId = navigation.projectId;
    } else {
      query.view = navigation.view;
    }
    return query;
  }, [displayMode, filters, isCompletedView, navigation]);

  const refreshTasks = useCallback(
    async (opts?: { silent?: boolean }) => {
      tasksAbortRef.current?.abort();
      const controller = new AbortController();
      tasksAbortRef.current = controller;
      const reqId = ++tasksReqIdRef.current;

      if (!opts?.silent) {
        setTasksLoading(true);
      }
      setTasksError(null);
      try {
        const res = await api.tasks.list(
          workspaceId,
          buildTaskQuery(),
          controller.signal,
        );
        if (
          !isMountedRef.current ||
          reqId !== tasksReqIdRef.current ||
          controller.signal.aborted
        ) {
          return;
        }
        setTasks(res.items);
      } catch (err) {
        if (
          !isMountedRef.current ||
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
    [workspaceId, buildTaskQuery],
  );

  const pollNotifications = useCallback(async () => {
    setDesktopPermission(getDesktopPermission());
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
        desktopNotifEnabled && getDesktopPermission() === "granted";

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
    void refreshTasks();
    return () => {
      tasksAbortRef.current?.abort();
    };
  }, [refreshTasks]);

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

  const focusQuickAddInput = useCallback(() => {
    if (quickAddRef.current && quickAddRef.current.isConnected) {
      quickAddRef.current.focus();
      pendingQuickAddFocusRef.current = false;
    }
  }, []);

  const focusNewTask = useCallback(() => {
    if (settingsPageOpen) {
      showTaskPage();
    }
    if (isCompletedView) {
      handleSelectNavigation({ kind: "view", view: "inbox" });
    }
    if (displayMode !== "list") {
      handleChangeDisplayMode("list");
    }
    pendingQuickAddFocusRef.current = true;
    setQuickAddFocusSeq((seq) => seq + 1);
  }, [
    settingsPageOpen,
    showTaskPage,
    isCompletedView,
    handleSelectNavigation,
    displayMode,
    handleChangeDisplayMode,
  ]);

  useEffect(() => {
    if (!pendingQuickAddFocusRef.current) return;
    if (
      commandPaletteOpen ||
      settingsPageOpen ||
      displayMode !== "list" ||
      isCompletedView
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
    displayMode,
    isCompletedView,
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

      if (key === "v") {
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
            setDetachedSelectedTask(spawned);
            setSelectedTaskId(spawned.id);
          },
        },
      });
    },
    [pushToast, showTaskPage],
  );

  const syncUpdatedTaskLocally = useCallback((updated: TaskDto) => {
    setTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
    setDetachedSelectedTask((prev) =>
      prev && prev.id === updated.id ? updated : prev,
    );
  }, []);

  const refreshDetachedTask = useCallback(
    async (taskId: string) => {
      try {
        const fresh = await api.tasks.get(workspaceId, taskId);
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
        setTasks(previousTasks);
        setDetachedSelectedTask(previousDetached);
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
        const created = await api.tasks.create(workspaceId, req);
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

  const handlePatchTask = useCallback(
    async (taskId: string, patch: UpdateTaskRequest) => {
      const mutationSeq = ++mutationSeqRef.current;
      const previousTasks = tasksRef.current;
      const previousDetached = detachedSelectedTaskRef.current;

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
        if (!isMountedRef.current) return;
        syncUpdatedTaskLocally(result.task);
        notifyRecurringSpawn(result.spawnedRecurringTask);
        void refreshCountsAndProjects();
        void refreshTasks({ silent: true });
      } catch (err) {
        rollbackOrRefetch(mutationSeq, previousTasks, previousDetached);
        if (isMountedRef.current) {
          pushToast({
            title: tRef.current("workspace.updateTaskError"),
            description: getErrorMessage(err),
            tone: "error",
          });
        }
      }
    },
    [
      members,
      tags,
      workspaceId,
      syncUpdatedTaskLocally,
      notifyRecurringSpawn,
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

  const handleReorderTasks = useCallback(
    async (req: ReorderTasksRequest, optimisticTasks: TaskDto[]) => {
      const mutationSeq = ++mutationSeqRef.current;
      const previousTasks = tasksRef.current;
      const previousDetached = detachedSelectedTaskRef.current;
      setTasks(optimisticTasks);
      try {
        const res = await api.tasks.reorder(workspaceId, req);
        if (!isMountedRef.current) return;
        notifyRecurringSpawn(res.spawnedRecurringTask);
        void refreshCountsAndProjects();
        void refreshTasks({ silent: true });
      } catch (err) {
        rollbackOrRefetch(mutationSeq, previousTasks, previousDetached);
        if (isMountedRef.current) {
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
      refreshCountsAndProjects,
      refreshTasks,
      rollbackOrRefetch,
      pushToast,
    ],
  );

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
        pushToast({ title: tRef.current("workspace.taskDeleted"), tone: "info" });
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
    [workspaceId, pushToast, refreshCountsAndProjects, rollbackOrRefetch],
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
    [refreshMetadata, refreshTasks],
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
    [workspaceId, filters.tagId, refreshTasks, pushToast],
  );

  // Notification center handlers
  const handleToggleDesktopNotifications = useCallback(async () => {
    const enable = !desktopNotifEnabled || desktopPermission !== "granted";
    if (enable) {
      let permission = getDesktopPermission();
      if (permission === "default") {
        try {
          permission = await window.Notification.requestPermission();
        } catch {
          permission = getDesktopPermission();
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
          ? notificationAnchorEl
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
      notificationAnchorEl,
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
        const fullTask = await api.tasks.get(workspaceId, notification.taskId);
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

  const getActiveSidebarTrigger = (
    selector: string,
    matchAttr?: { name: string; value: string },
  ): HTMLElement | null => {
    const surface = mobileSidebarOpen
      ? '[data-sidebar-surface="mobile"]'
      : isDesktopViewport
        ? '[data-sidebar-surface="desktop"]'
        : null;
    if (surface) {
      const scoped = queryLiveSidebarTrigger(`${surface} ${selector}`, matchAttr);
      if (scoped) return scoped;
    }
    return isDesktopViewport
      ? queryLiveSidebarTrigger(selector, matchAttr)
      : null;
  };

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background text-foreground">
      <Sidebar
        user={user}
        workspaces={workspaces}
        activeWorkspace={activeWorkspace}
        summary={summary}
        projects={projects}
        tags={tags}
        navigation={navigation}
        selectedTagFilterId={filters.tagId || null}
        unreadNotifications={unreadCount}
        isCollapsedDesktop={desktopSidebarCollapsed}
        isOpenMobile={mobileSidebarOpen}
        settingsPageOpen={settingsPageOpen}
        notificationTriggerRef={setNotificationAnchorEl}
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
            : notificationAnchorEl;
          setMobileSidebarOpen(false);
          setNotificationsOpen(true);
          void pollNotifications();
        }}
        onOpenSettings={openSettingsPage}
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
        onChangeLocale={handleLocaleChange}
        onToggleLocale={handleLocaleToggle}
        onLogout={onLogout}
      />

      {/* Main Content Pane */}
      <main
        hidden={settingsPageOpen}
        className={
          settingsPageOpen ? undefined : "flex min-w-0 flex-1 flex-col overflow-hidden"
        }
      >
        <WorkspaceHeader
          navigation={navigation}
          activeProject={activeProject}
          displayMode={displayMode}
          filters={filters}
          members={members}
          tags={tags}
          taskCount={tasks.length}
          sidebarCollapsedDesktop={desktopSidebarCollapsed}
          onExpandDesktopSidebar={() => setDesktopSidebarCollapsed(false)}
          onChangeDisplayMode={handleChangeDisplayMode}
          onChangeFilters={setFilters}
          onNewTaskClick={focusNewTask}
          onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
          mobileMenuTriggerRef={headerMobileMenuRef}
          expandSidebarTriggerRef={headerExpandSidebarRef}
        />

        <div className="flex-1 overflow-y-auto px-4 pt-4 sm:px-6">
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

          {displayMode === "list" ? (
            <div className="mx-auto max-w-3xl">
              {!(
                navigation.kind === "view" && navigation.view === "completed"
              ) && (
                <QuickAddBar
                  inputRef={quickAddRef}
                  navigation={navigation}
                  projects={projects}
                  members={members}
                  onCreateTask={handleCreateTask}
                />
              )}

              <TaskListView
                tasks={tasks}
                projectsById={projectsById}
                navigation={navigation}
                selectedTaskId={selectedTaskId}
                hasActiveFilters={hasActiveFilters}
                loading={tasksLoading}
                onSelectTask={(id) => setSelectedTaskId(id)}
                onChangeTaskStatus={(id, status) =>
                  void handlePatchTask(id, { status })
                }
                onReorderTasks={(req, optimistic) =>
                  void handleReorderTasks(req, optimistic)
                }
                onResetFilters={() => setFilters({ ...EMPTY_TASK_FILTERS })}
              />
            </div>
          ) : (
            <KanbanBoardView
              tasks={tasks}
              projectsById={projectsById}
              navigation={navigation}
              selectedTaskId={selectedTaskId}
              loading={tasksLoading}
              onSelectTask={(id) => setSelectedTaskId(id)}
              onToggleComplete={handleToggleComplete}
              onCreateTask={handleCreateTask}
              onReorderTasks={(req, optimistic) =>
                void handleReorderTasks(req, optimistic)
              }
            />
          )}
        </div>
      </main>

      {settingsPageOpen && (
        <SettingsPage
          taskDetailsPlacement={taskDetailsPlacement}
          taskDetailsWidth={taskDetailsWidth}
          sidebarCollapsedDesktop={desktopSidebarCollapsed}
          onChangeTaskDetailsPlacement={handleTaskDetailsPlacementChange}
          onChangeTaskDetailsWidth={handleTaskDetailsWidthChange}
          onChangeLocale={handleLocaleChange}
          onBack={returnToTasks}
          onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
          onExpandDesktopSidebar={() => setDesktopSidebarCollapsed(false)}
          mobileMenuTriggerRef={settingsMobileMenuRef}
          expandSidebarTriggerRef={settingsExpandSidebarRef}
        />
      )}

      {/* Task Detail Modal */}
      {!settingsPageOpen && selectedTask && (
        <TaskInspector
          key={selectedTask.id}
          task={selectedTask}
          placement={taskDetailsPlacement}
          width={taskDetailsWidth}
          user={user}
          workspaceRole={activeWorkspace.role}
          projects={projects}
          tags={tags}
          members={members}
          onClose={() => setSelectedTaskId(null)}
          onPatchTask={handlePatchTask}
          onSnoozeTask={handleSnoozeTask}
          onDeleteTask={handleDeleteTask}
          onCreateSubtask={handleCreateSubtask}
          onUpdateSubtask={handleUpdateSubtask}
          onReorderSubtasks={handleReorderSubtasks}
          onDeleteSubtask={handleDeleteSubtask}
        />
      )}

      {/* Modals & Overlays */}
      <CommandPalette
        open={commandPaletteOpen}
        workspaceId={workspaceId}
        projects={projects}
        displayMode={displayMode}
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
          setDetachedSelectedTask(task);
          setSelectedTaskId(task.id);
        }}
        onSelectNavigation={navigateToTasks}
        onQuickAdd={focusNewTask}
        onQuickAddFocus={focusQuickAddInput}
        onToggleDisplayMode={() => {
          showTaskPage();
          handleChangeDisplayMode(displayMode === "list" ? "board" : "list");
        }}
        onCycleTheme={cycleTheme}
        onToggleLanguage={handleLocaleToggle}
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
        anchorEl={notificationAnchorEl}
        sidebarCollapsedDesktop={desktopSidebarCollapsed}
        returnFocusTo={resolveNotificationReturnFocus}
        onClose={() => setNotificationsOpen(false)}
        onToggleDesktop={handleToggleDesktopNotifications}
        onMarkRead={handleMarkNotificationRead}
        onMarkAllRead={handleMarkAllNotificationsRead}
        onJumpToTask={handleJumpToNotificationTask}
        onSnoozeNotificationTask={handleSnoozeTask}
      />

      <TeamSettingsModal
        open={teamModal.open}
        initialTab={teamModal.tab}
        user={user}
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
        onWorkspaceCreatedOrJoined={onWorkspaceCreatedOrJoined}
        onLeftWorkspace={onLeftWorkspace}
        onRefreshWorkspaces={onRefreshWorkspaces}
        onMembersChanged={handleMembersChanged}
        onChangeLocale={handleLocaleChange}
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
    </div>
  );
}
