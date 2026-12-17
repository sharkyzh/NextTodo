import {
  DEFAULT_LOCALE,
  type AppLocale,
  type RecurrenceRule,
  type SmartView,
  type TaskDto,
  type TaskPriority,
  type TaskStatus,
  type WorkspaceRole,
} from "@contracts/api";

export function canArchiveTask(task: Pick<TaskDto, "status" | "isArchived">): boolean {
  return task.status === "done" && task.isArchived === false;
}

export interface PriorityOption {
  value: TaskPriority;
  label: string;
  shortLabel: string;
  dotColor: string;
  badgeClass: string;
}

export interface StatusOption {
  value: TaskStatus;
  label: string;
  dotColor: string;
}

export interface SmartViewMetaItem {
  label: string;
  sidebarLabel: string;
  description: string;
  shortcut: string;
}

const PRIORITY_STYLES: Record<
  TaskPriority,
  { dotColor: string; badgeClass: string }
> = {
  none: {
    dotColor: "#94A3B8",
    badgeClass: "text-[var(--text-muted)] bg-transparent",
  },
  low: {
    dotColor: "#64748B",
    badgeClass: "text-slate-600 dark:text-slate-300 bg-slate-500/10",
  },
  medium: {
    dotColor: "#2563EB",
    badgeClass: "text-blue-600 dark:text-blue-400 bg-blue-500/10",
  },
  high: {
    dotColor: "#D97706",
    badgeClass: "text-amber-800 dark:text-amber-300 bg-amber-500/12",
  },
  urgent: {
    dotColor: "#DC2626",
    badgeClass: "text-red-700 dark:text-red-300 bg-red-500/12",
  },
};

const PRIORITY_LABELS: Record<
  AppLocale,
  Record<TaskPriority, { label: string; shortLabel: string }>
> = {
  "zh-CN": {
    none: { label: "无优先级", shortLabel: "无" },
    low: { label: "低", shortLabel: "低" },
    medium: { label: "中", shortLabel: "中" },
    high: { label: "高", shortLabel: "高" },
    urgent: { label: "紧急", shortLabel: "紧急" },
  },
  en: {
    none: { label: "No priority", shortLabel: "None" },
    low: { label: "Low", shortLabel: "Low" },
    medium: { label: "Medium", shortLabel: "Medium" },
    high: { label: "High", shortLabel: "High" },
    urgent: { label: "Urgent", shortLabel: "Urgent" },
  },
};

const PRIORITY_ORDER: readonly TaskPriority[] = [
  "none",
  "low",
  "medium",
  "high",
  "urgent",
];

export function getPriorityOptions(
  locale: AppLocale = DEFAULT_LOCALE,
): PriorityOption[] {
  const labels = PRIORITY_LABELS[locale] ?? PRIORITY_LABELS[DEFAULT_LOCALE];
  return PRIORITY_ORDER.map((value) => ({
    value,
    label: labels[value].label,
    shortLabel: labels[value].shortLabel,
    ...PRIORITY_STYLES[value],
  }));
}

export function getPriorityMeta(
  priority: TaskPriority,
  locale: AppLocale = DEFAULT_LOCALE,
): PriorityOption {
  const labels = PRIORITY_LABELS[locale] ?? PRIORITY_LABELS[DEFAULT_LOCALE];
  return {
    value: priority,
    label: labels[priority].label,
    shortLabel: labels[priority].shortLabel,
    ...PRIORITY_STYLES[priority],
  };
}

export const PRIORITY_OPTIONS: PriorityOption[] =
  getPriorityOptions(DEFAULT_LOCALE);

export const PRIORITY_MAP: Record<TaskPriority, PriorityOption> =
  PRIORITY_OPTIONS.reduce(
    (acc, item) => {
      acc[item.value] = item;
      return acc;
    },
    {} as Record<TaskPriority, PriorityOption>,
  );

const STATUS_DOT_COLORS: Record<TaskStatus, string> = {
  todo: "#94A3B8",
  in_progress: "var(--primary)",
  done: "#16A34A",
};

const STATUS_LABELS: Record<AppLocale, Record<TaskStatus, string>> = {
  "zh-CN": {
    todo: "待办",
    in_progress: "进行中",
    done: "已完成",
  },
  en: {
    todo: "Todo",
    in_progress: "In Progress",
    done: "Done",
  },
};

const STATUS_ORDER: readonly TaskStatus[] = ["todo", "in_progress", "done"];

export function getStatusOptions(
  locale: AppLocale = DEFAULT_LOCALE,
): StatusOption[] {
  const labels = STATUS_LABELS[locale] ?? STATUS_LABELS[DEFAULT_LOCALE];
  return STATUS_ORDER.map((value) => ({
    value,
    label: labels[value],
    dotColor: STATUS_DOT_COLORS[value],
  }));
}

export function getStatusMeta(
  status: TaskStatus,
  locale: AppLocale = DEFAULT_LOCALE,
): StatusOption {
  const labels = STATUS_LABELS[locale] ?? STATUS_LABELS[DEFAULT_LOCALE];
  return {
    value: status,
    label: labels[status],
    dotColor: STATUS_DOT_COLORS[status],
  };
}

export const STATUS_OPTIONS: StatusOption[] = getStatusOptions(DEFAULT_LOCALE);

export const STATUS_MAP: Record<TaskStatus, StatusOption> =
  STATUS_OPTIONS.reduce(
    (acc, item) => {
      acc[item.value] = item;
      return acc;
    },
    {} as Record<TaskStatus, StatusOption>,
  );

const SMART_VIEW_LOCALIZED: Record<
  AppLocale,
  Record<SmartView, SmartViewMetaItem>
> = {
  "zh-CN": {
    inbox: {
      label: "收件箱",
      sidebarLabel: "收件箱",
      description: "尚未归类到项目的任务，可随时整理安排。",
      shortcut: "1",
    },
    today: {
      label: "今天",
      sidebarLabel: "今天",
      description: "今天到期及需要优先处理的逾期任务。",
      shortcut: "2",
    },
    upcoming: {
      label: "即将到来",
      sidebarLabel: "即将到来",
      description: "今天之后已安排截止日期的任务。",
      shortcut: "3",
    },
    all: {
      label: "全部任务",
      sidebarLabel: "全部任务",
      description: "当前工作区中的所有未完成任务。",
      shortcut: "4",
    },
    completed: {
      label: "已完成",
      sidebarLabel: "已完成",
      description: "任务完成满 30 天后会自动归档。",
      shortcut: "5",
    },
    archived: {
      label: "已归档",
      sidebarLabel: "已归档",
      description: "查找手动归档及完成满 30 天后自动归档的任务。",
      shortcut: "6",
    },
  },
  en: {
    inbox: {
      label: "Inbox",
      sidebarLabel: "Inbox",
      description: "Unassigned tasks waiting to be organized into a project.",
      shortcut: "1",
    },
    today: {
      label: "Today",
      sidebarLabel: "Today",
      description: "Tasks due today and anything overdue requiring attention.",
      shortcut: "2",
    },
    upcoming: {
      label: "Upcoming",
      sidebarLabel: "Upcoming",
      description: "Scheduled tasks coming up after today.",
      shortcut: "3",
    },
    all: {
      label: "All Tasks",
      sidebarLabel: "All",
      description: "Every open task across your workspace.",
      shortcut: "4",
    },
    completed: {
      label: "Completed",
      sidebarLabel: "Completed",
      description: "Tasks are automatically archived 30 days after completion.",
      shortcut: "5",
    },
    archived: {
      label: "Archived",
      sidebarLabel: "Archived",
      description: "Find manually and automatically archived tasks.",
      shortcut: "6",
    },
  },
};

export function getSmartViewMeta(
  view: SmartView,
  locale: AppLocale = DEFAULT_LOCALE,
): SmartViewMetaItem {
  const map = SMART_VIEW_LOCALIZED[locale] ?? SMART_VIEW_LOCALIZED[DEFAULT_LOCALE];
  return map[view];
}

export const SMART_VIEW_META: Record<SmartView, SmartViewMetaItem> =
  SMART_VIEW_LOCALIZED[DEFAULT_LOCALE];

const ROLE_LABELS: Record<AppLocale, Record<WorkspaceRole, string>> = {
  "zh-CN": {
    admin: "管理员",
    member: "成员",
  },
  en: {
    admin: "Admin",
    member: "Member",
  },
};

export function getWorkspaceRoleLabel(
  role: WorkspaceRole,
  locale: AppLocale = DEFAULT_LOCALE,
): string {
  const labels = ROLE_LABELS[locale] ?? ROLE_LABELS[DEFAULT_LOCALE];
  return labels[role];
}

export const COLOR_SWATCHES = [
  "#4F46E5",
  "#2563EB",
  "#0891B2",
  "#059669",
  "#65A30D",
  "#D97706",
  "#EA580C",
  "#DC2626",
  "#DB2777",
  "#7C3AED",
  "#475569",
];

export function formatRecurrenceSummary(
  rule: RecurrenceRule,
  interval: number,
  locale: AppLocale = DEFAULT_LOCALE,
): string | null {
  if (rule === "none") return null;
  const safeInterval = Math.max(1, interval || 1);
  const zh = locale === "zh-CN";
  if (rule === "yearly") return safeInterval === 1 ? (zh ? "每年" : "Yearly")
    : zh ? `每 ${safeInterval} 年` : `Every ${safeInterval} years`;
  if (rule === "weekdays") return safeInterval === 1 ? (zh ? "周一至周五" : "Weekdays")
    : zh ? `每 ${safeInterval} 个工作日（周一至周五）` : `Every ${safeInterval} weekdays`;
  if (rule === "weekly_days") return safeInterval === 1 ? (zh ? "每周指定日" : "Selected weekdays")
    : zh ? `每 ${safeInterval} 周指定日` : `Selected days every ${safeInterval} weeks`;
  if (rule === "first_monday" || rule === "last_weekday" || rule === "month_end") {
    const name = rule === "first_monday" ? (zh ? "首个周一" : "First Monday")
      : rule === "last_weekday" ? (zh ? "最后一个周内工作日" : "Last weekday")
      : (zh ? "最后一天" : "Last day");
    if (safeInterval === 1) return zh ? `每月${name}` : `${name} of each month`;
    return zh ? `每 ${safeInterval} 个月的${name}` : `${name} every ${safeInterval} months`;
  }

  if (locale === "zh-CN") {
    if (safeInterval === 1) {
      if (rule === "daily") return "每天";
      if (rule === "weekly") return "每周";
      return "每月";
    }
    const unit =
      rule === "daily" ? "天" : rule === "weekly" ? "周" : "个月";
    return `每 ${safeInterval} ${unit}`;
  }

  if (safeInterval === 1) {
    if (rule === "daily") return "Daily";
    if (rule === "weekly") return "Weekly";
    return "Monthly";
  }
  const unit =
    rule === "daily" ? "days" : rule === "weekly" ? "weeks" : "months";
  return `Every ${safeInterval} ${unit}`;
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) {
    return Array.from(parts[0]).slice(0, 2).join("").toUpperCase();
  }
  const first = Array.from(parts[0])[0] ?? "";
  const last = Array.from(parts[parts.length - 1])[0] ?? "";
  return `${first}${last}`.toUpperCase();
}

/**
 * Truncate a string to at most `maxUnits` UTF-16 code units without splitting
 * surrogate pairs (matches backend UTF-16 length limits safely for emoji / CJK Ext B).
 */
export function truncateUtf16Safe(value: string, maxUnits: number): string {
  if (maxUnits <= 0) return "";
  if (value.length <= maxUnits) return value;
  let end = maxUnits;
  const lastCodeUnit = value.charCodeAt(end - 1);
  if (lastCodeUnit >= 0xd800 && lastCodeUnit <= 0xdbff) {
    end -= 1;
  }
  return value.slice(0, end).trimEnd();
}

export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
    return true;
  }
  return (
    target.isContentEditable ||
    target.closest("[contenteditable='true']") !== null
  );
}
