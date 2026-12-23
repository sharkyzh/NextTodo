import { useEffect, useMemo, useRef, useState } from "react";
import type {
  ProjectDto,
  SmartView,
  TaskDto,
} from "@contracts/api";
import {
  Archive,
  Bell,
  Bookmark,
  Calendar,
  CalendarClock,
  CalendarDays,
  ChartNoAxesColumn,
  CheckCircle2,
  Folder,
  Inbox,
  Kanban,
  Languages,
  Layers,
  List,
  Loader2,
  Moon,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { api } from "@/api/endpoints";
import { isAbortError } from "@/api/client";
import { formatDueDate } from "@/lib/dates";
import { useI18n } from "@/lib/i18n";
import { MY_TASKS_VIEW_ID, type SavedTaskView } from "@/lib/savedTaskViews";
import { getSmartViewMeta, getStatusMeta } from "@/lib/taskMeta";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandDialog,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@/components/ui/command";
import type { NavigationSelection } from "@/components/sidebar/Sidebar";
import type { DisplayMode } from "@/components/tasks/WorkspaceHeader";
import {
  isFocusableLiveElement,
  resolveFocusTarget,
  type FocusTargetResolver,
} from "@/lib/focusRestore";

type CommandPaletteLiquidGlassProps =
  | {
      liquidGlassEnabled: boolean;
      onToggleLiquidGlass: () => void;
    }
  | {
      liquidGlassEnabled?: undefined;
      onToggleLiquidGlass?: undefined;
    };

type CommandPaletteProps = {
  open: boolean;
  workspaceId: string;
  projects: ProjectDto[];
  displayMode: DisplayMode;
  archiveView?: boolean;
  calendarView?: boolean;
  dashboardView?: boolean;
  savedViews?: Pick<SavedTaskView, "id" | "name">[];
  onSelectPersonalView?: (id: string) => void;
  returnFocusTo?: FocusTargetResolver;
  onClose: () => void;
  onSelectTask: (task: TaskDto, readOrder?: number) => void;
  getNextReadOrder?: () => number;
  getSettledSeq?: () => number;
  onSearchResults?: (
    fetchedAtSettledSeq: number,
    items: TaskDto[],
    fetchReadOrder?: number,
  ) => TaskDto[];
  onSelectNavigation: (nav: NavigationSelection) => void;
  onQuickAdd: () => void;
  onQuickAddFocus?: () => void;
  onToggleDisplayMode: () => void;
  onCycleTheme: () => void;
  onToggleLanguage?: () => void;
  onOpenSettings?: () => void;
  onSettingsFocus?: () => void;
  onOpenTeamSettings: () => void;
  onOpenNotifications: () => void;
} & CommandPaletteLiquidGlassProps;

function highlightMatch(title: string, query: string) {
  if (!query) return title;
  const index = title.toLowerCase().indexOf(query.toLowerCase());
  if (index < 0) return title;
  return (
    <>
      {title.slice(0, index)}
      <mark className="rounded-sm bg-brand-badge-bg px-0.5 text-primary">{title.slice(index, index + query.length)}</mark>
      {title.slice(index + query.length)}
    </>
  );
}

type PaletteSection = "tasks" | "navigate" | "actions";

interface PaletteItem {
  id: string;
  section: PaletteSection;
  title: string;
  subtitle?: string;
  keywords?: string;
  dotColor?: string;
  completed?: boolean;
  icon: typeof Search;
  onRun: () => void;
}

interface TaskSearchState {
  query: string;
  workspaceId: string;
  items: TaskDto[];
  readOrder?: number;
}

const TASK_RESULT_LIMIT = 8;
const EMPTY_TASK_SEARCH_STATE: TaskSearchState = {
  query: "",
  workspaceId: "",
  items: [],
  readOrder: undefined,
};

const IME_GUARDED_KEYS = new Set([
  "ArrowDown",
  "ArrowUp",
  "Home",
  "End",
  "Enter",
  "Escape",
]);

const VIEW_ITEMS: { view: SmartView; icon: typeof Inbox }[] = [
  { view: "inbox", icon: Inbox },
  { view: "today", icon: Calendar },
  { view: "upcoming", icon: CalendarClock },
  { view: "all", icon: Layers },
  { view: "completed", icon: CheckCircle2 },
  { view: "archived", icon: Archive },
];

export function CommandPalette({
  open,
  workspaceId,
  projects,
  displayMode,
  archiveView = false,
  calendarView = false,
  dashboardView = false,
  savedViews,
  onSelectPersonalView,
  returnFocusTo,
  onClose,
  onSelectTask,
  getNextReadOrder,
  getSettledSeq,
  onSearchResults,
  onSelectNavigation,
  onQuickAdd,
  onQuickAddFocus,
  onToggleDisplayMode,
  onCycleTheme,
  liquidGlassEnabled,
  onToggleLiquidGlass,
  onToggleLanguage,
  onOpenSettings,
  onSettingsFocus,
  onOpenTeamSettings,
  onOpenNotifications,
}: CommandPaletteProps) {
  const { locale, toggleLocale, t } = useI18n();
  const [query, setQuery] = useState("");
  const [resultsState, setResultsState] = useState<TaskSearchState>(
    EMPTY_TASK_SEARCH_STATE,
  );
  const [searching, setSearching] = useState(false);
  const [selectedValue, setSelectedValue] = useState("");
  const isComposingRef = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const getNextReadOrderRef = useRef(getNextReadOrder);
  getNextReadOrderRef.current = getNextReadOrder;
  const getSettledSeqRef = useRef(getSettledSeq);
  getSettledSeqRef.current = getSettledSeq;
  const onSearchResultsRef = useRef(onSearchResults);
  onSearchResultsRef.current = onSearchResults;
  const openerRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const pendingFocusHandoffRef = useRef<
    "none" | "quickAdd" | "overlay" | "settings"
  >("none");

  if (open && !wasOpenRef.current) {
    const active =
      typeof document !== "undefined" ? document.activeElement : null;
    openerRef.current = isFocusableLiveElement(active) ? active : null;
  }
  wasOpenRef.current = open;

  useEffect(() => {
    if (open) {
      pendingFocusHandoffRef.current = "none";
      return;
    }
    setQuery("");
    setResultsState(EMPTY_TASK_SEARCH_STATE);
    setSearching(false);
    setSelectedValue("");
    isComposingRef.current = false;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setResultsState(EMPTY_TASK_SEARCH_STATE);
      setSearching(false);
      return;
    }

    const controller = new AbortController();
    setSearching(true);
    const timer = window.setTimeout(async () => {
      const fetchStartSettledSeq = getSettledSeqRef.current
        ? getSettledSeqRef.current()
        : 0;
      const fetchReadOrder = getNextReadOrderRef.current
        ? getNextReadOrderRef.current()
        : undefined;
      try {
        const res = await api.tasks.list(
          workspaceId,
          { q: trimmed, limit: TASK_RESULT_LIMIT, includeCompleted: true, includeArchived: true },
          controller.signal,
        );
        if (!controller.signal.aborted) {
          const items = onSearchResultsRef.current
            ? onSearchResultsRef.current(
                fetchStartSettledSeq,
                res.items,
                fetchReadOrder,
              )
            : res.items;
          setResultsState({
            query: trimmed,
            workspaceId,
            items,
            readOrder: fetchReadOrder,
          });
        }
      } catch (err) {
        if (!isAbortError(err) && !controller.signal.aborted) {
          setResultsState({
            query: trimmed,
            workspaceId,
            items: [],
            readOrder: undefined,
          });
        }
      } finally {
        if (!controller.signal.aborted) {
          setSearching(false);
        }
      }
    }, 220);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, query, workspaceId]);

  const trimmedQuery = query.trim();
  const hasFreshTaskResults =
    Boolean(trimmedQuery) &&
    resultsState.query === trimmedQuery &&
    resultsState.workspaceId === workspaceId;
  const freshTaskResults = hasFreshTaskResults ? resultsState.items : [];

  const items = useMemo<PaletteItem[]>(() => {
    const q = trimmedQuery.toLowerCase();
    const list: PaletteItem[] = [];

    for (const task of freshTaskResults.slice(0, TASK_RESULT_LIMIT)) {
      list.push({
        id: `task-${task.id}`,
        section: "tasks",
        title: task.title,
        subtitle: [
          getStatusMeta(task.status, locale).label,
          task.dueAt && t("palette.duePrefix", { date: formatDueDate(task.dueAt, undefined, locale) }),
          task.projectId ? projects.find((project) => project.id === task.projectId)?.name : getSmartViewMeta("inbox", locale).label,
        ].filter(Boolean).join(" · "),
        completed: task.status === "done",
        icon: CheckCircle2,
        onRun: () => {
          pendingFocusHandoffRef.current = "overlay";
          if (resultsState.readOrder !== undefined) {
            onSelectTask(task, resultsState.readOrder);
          } else {
            onSelectTask(task);
          }
          onClose();
        },
      });
    }

    const dashboardTitle = t("dashboard.open");
    const dashboardSearch = `${dashboardTitle} ${t("dashboard.title")} dashboard 工作台`.toLowerCase();
    if (!q || dashboardSearch.includes(q)) {
      list.push({
        id: "view-dashboard",
        section: "navigate",
        title: dashboardTitle,
        icon: ChartNoAxesColumn,
        onRun: () => {
          onSelectNavigation({ kind: "dashboard" });
          onClose();
        },
      });
    }

    for (const v of VIEW_ITEMS) {
      const viewLabel = getSmartViewMeta(v.view, locale).label;
      const title = t("palette.goToView", { view: viewLabel });
      if (!q || title.toLowerCase().includes(q)) {
        list.push({
          id: `view-${v.view}`,
          section: "navigate",
          title,
          icon: v.icon,
          onRun: () => {
            onSelectNavigation({ kind: "view", view: v.view });
            onClose();
          },
        });
      }
    }

    const calendarTitle = t("calendar.open");
    if (!q || calendarTitle.toLowerCase().includes(q)) {
      list.push({
        id: "view-calendar",
        section: "navigate",
        title: calendarTitle,
        icon: CalendarDays,
        onRun: () => {
          onSelectNavigation({ kind: "calendar" });
          onClose();
        },
      });
    }

    if (onSelectPersonalView) {
      const personalViews = [{ id: MY_TASKS_VIEW_ID, name: t("savedViews.mine") }, ...(savedViews ?? [])];
      for (const view of personalViews) {
        if (q && !view.name.toLowerCase().includes(q)) continue;
        list.push({
          id: `personal-view-${view.id}`,
          section: "navigate",
          title: view.name,
          icon: Bookmark,
          onRun: () => {
            onSelectPersonalView(view.id);
            onClose();
          },
        });
      }
    }

    for (const project of projects.filter((p) => !p.isArchived)) {
      if (!q || project.name.toLowerCase().includes(q)) {
        list.push({
          id: `project-${project.id}`,
          section: "navigate",
          title: t("palette.projectPrefix", { name: project.name }),
          dotColor: project.color,
          icon: Folder,
          onRun: () => {
            onSelectNavigation({ kind: "project", projectId: project.id });
            onClose();
          },
        });
      }
    }

    const actions: PaletteItem[] = [
      {
        id: "action-new-task",
        section: "actions",
        title: t("palette.newTask"),
        subtitle: t("palette.shortcutN"),
        icon: Plus,
        onRun: () => {
          pendingFocusHandoffRef.current = "quickAdd";
          onQuickAdd();
          onClose();
        },
      },
      {
        id: "action-toggle-view",
        section: "actions",
        title:
          displayMode === "list"
            ? t("palette.switchToBoard")
            : t("palette.switchToList"),
        subtitle: t("palette.shortcutV"),
        icon: displayMode === "list" ? Kanban : List,
        onRun: () => {
          onToggleDisplayMode();
          onClose();
        },
      },
      {
        id: "action-theme",
        section: "actions",
        title: t("palette.switchTheme"),
        keywords: "theme 主题",
        icon: Moon,
        onRun: () => {
          onCycleTheme();
          onClose();
        },
      },
      ...(onToggleLiquidGlass
        ? [
            {
              id: "action-liquid-glass",
              section: "actions" as const,
              title:
                liquidGlassEnabled
                  ? t("palette.disableLiquidGlass")
                  : t("palette.enableLiquidGlass"),
              keywords:
                "liquid glass apple theme palette frosted classic 液态玻璃 苹果 毛玻璃 主题 配色 经典",
              icon: Sparkles,
              onRun: () => {
                onToggleLiquidGlass();
                onClose();
              },
            },
          ]
        : []),
      {
        id: "action-language",
        section: "actions",
        title:
          locale === "zh-CN"
            ? t("palette.switchLanguageToEn")
            : t("palette.switchLanguageToZh"),
        keywords: "language english chinese 简体中文 中文 语言 切换语言",
        icon: Languages,
        onRun: () => {
          if (onToggleLanguage) {
            onToggleLanguage();
          } else {
            toggleLocale();
          }
          onClose();
        },
      },
      {
        id: "action-notifications",
        section: "actions",
        title: t("palette.openNotifications"),
        icon: Bell,
        onRun: () => {
          pendingFocusHandoffRef.current = "overlay";
          onClose();
          onOpenNotifications();
        },
      },
      ...(onOpenSettings
        ? [
            {
              id: "action-settings",
              section: "actions" as const,
              title: t("palette.openSettings"),
              keywords:
                "settings preferences profile theme shortcuts 设置 偏好 个人资料 主题 快捷键",
              icon: SlidersHorizontal,
              onRun: () => {
                pendingFocusHandoffRef.current = "settings";
                onClose();
                onOpenSettings();
              },
            },
          ]
        : []),
      {
        id: "action-team",
        section: "actions",
        title: t("palette.openTeamSettings"),
        icon: Settings,
        onRun: () => {
          pendingFocusHandoffRef.current = "settings";
          onClose();
          onOpenTeamSettings();
        },
      },
    ];

    for (const action of actions) {
      if (archiveView && (action.id === "action-new-task" || action.id === "action-toggle-view")) {
        continue;
      }
      if ((calendarView || dashboardView) && action.id === "action-toggle-view") continue;
      const searchable = `${action.title} ${action.keywords ?? ""}`.toLowerCase();
      if (!q || searchable.includes(q)) {
        list.push(action);
      }
    }

    return list;
  }, [
    trimmedQuery,
    freshTaskResults,
    projects,
    displayMode,
    archiveView,
    calendarView,
    dashboardView,
    savedViews,
    onSelectPersonalView,
    locale,
    t,
    toggleLocale,
    onClose,
    onSelectTask,
    onSelectNavigation,
    onQuickAdd,
    onToggleDisplayMode,
    onCycleTheme,
    liquidGlassEnabled,
    onToggleLiquidGlass,
    onToggleLanguage,
    onOpenSettings,
    onOpenNotifications,
    onOpenTeamSettings,
  ]);

  // Keep active command anchored to the top match whenever results or query update
  const firstItemId = items[0]?.id ?? "";
  useEffect(() => {
    if (!open) return;
    setSelectedValue(firstItemId);
  }, [open, trimmedQuery, firstItemId]);

  const effectiveSelectedValue = items.some((i) => i.id === selectedValue)
    ? selectedValue
    : firstItemId;

  const isSearchPending =
    Boolean(trimmedQuery) && (searching || !hasFreshTaskResults);

  const sections: { id: PaletteSection; label: string }[] = [
    { id: "tasks", label: t("palette.sectionTasks") },
    { id: "navigate", label: t("palette.sectionNavigate") },
    { id: "actions", label: t("palette.sectionActions") },
  ];

  const handleImeKeyGuard = (e: React.KeyboardEvent) => {
    const isComposing =
      isComposingRef.current ||
      e.nativeEvent.isComposing ||
      e.keyCode === 229 ||
      e.nativeEvent.keyCode === 229;
    if (isComposing && IME_GUARDED_KEYS.has(e.key)) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  return (
    <CommandDialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
      onEscapeKeyDown={(event) => {
        if (
          isComposingRef.current ||
          event.isComposing ||
          event.keyCode === 229
        ) {
          event.preventDefault();
        }
      }}
      onCloseAutoFocus={(event) => {
        const handoff = pendingFocusHandoffRef.current;
        pendingFocusHandoffRef.current = "none";
        if (handoff !== "none") {
          event.preventDefault();
          if (handoff === "quickAdd") {
            onQuickAddFocus?.();
          } else if (handoff === "settings") {
            onSettingsFocus?.();
          }
          return;
        }
        const target = resolveFocusTarget([returnFocusTo, openerRef.current]);
        if (target) {
          event.preventDefault();
          target.focus({ preventScroll: true });
        }
      }}
      title={t("palette.dialogAria")}
      description={t("palette.placeholder")}
    >
      <Command
        shouldFilter={false}
        loop
        value={effectiveSelectedValue}
        onValueChange={setSelectedValue}
        onKeyDownCapture={handleImeKeyGuard}
        label={t("palette.dialogAria")}
      >
        <CommandInput
          ref={inputRef}
          autoFocus
          value={query}
          onValueChange={setQuery}
          onCompositionStart={() => {
            isComposingRef.current = true;
          }}
          onCompositionEnd={() => {
            isComposingRef.current = false;
          }}
          onKeyDown={handleImeKeyGuard}
          placeholder={t("palette.placeholder")}
          trailing={
            <div className="flex items-center gap-1">
              {isSearchPending && (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />
              )}
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={onClose}
                aria-label={t("palette.closeAria")}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          }
        />

        <CommandList>
          {items.length === 0 ? (
            <div className="break-words px-4 py-8 text-center text-xs text-muted-foreground">
              {isSearchPending
                ? t("palette.searching")
                : t("palette.noMatches", { query })}
              {!isSearchPending && (
                <Button type="button" variant="outline" size="sm" className="mx-auto mt-3 flex max-md:h-11"
                  onClick={() => {
                    setQuery("");
                    inputRef.current?.focus();
                  }}>
                  {t("palette.clearSearch")}
                </Button>
              )}
            </div>
          ) : (
            sections.map((section) => {
              const sectionItems = items.filter(
                (i) => i.section === section.id,
              );
              if (sectionItems.length === 0) return null;

              return (
                <CommandGroup key={section.id} heading={section.label}>
                  {sectionItems.map((item) => {
                    const Icon = item.icon;
                    const isSelected = effectiveSelectedValue === item.id;
                    return (
                      <CommandItem
                        key={item.id}
                        value={item.id}
                        aria-label={item.title}
                        aria-description={item.subtitle}
                        className="max-md:min-h-11"
                        onSelect={item.onRun}
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          {item.dotColor ? (
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{ backgroundColor: item.dotColor }}
                            />
                          ) : (
                            <Icon
                              className={cn(
                                "h-3.5 w-3.5 shrink-0",
                                isSelected
                                  ? "text-primary"
                                  : "text-muted-foreground",
                              )}
                            />
                          )}
                          <span className="flex min-w-0 flex-col gap-0.5">
                            <span className={cn("truncate font-medium", item.completed && "text-muted-foreground line-through")}>
                              {highlightMatch(item.title, trimmedQuery)}
                            </span>
                            {item.section === "tasks" && (
                              <span className="truncate text-xs text-muted-foreground">{item.subtitle}</span>
                            )}
                          </span>
                        </span>
                        {item.section !== "tasks" && item.subtitle && (
                          <CommandShortcut>{item.subtitle}</CommandShortcut>
                        )}
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
              );
            })
          )}
        </CommandList>

        <div className="hidden items-center justify-between border-t border-border bg-sidebar px-4 py-2 text-[11px] text-muted-foreground md:flex">
          <span>{t("palette.footerNav")}</span>
          <span>{t("palette.footerEsc")}</span>
        </div>
      </Command>
    </CommandDialog>
  );
}
