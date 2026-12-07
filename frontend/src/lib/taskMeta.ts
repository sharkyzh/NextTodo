import type {
  RecurrenceRule,
  SmartView,
  TaskPriority,
  TaskStatus,
} from "@contracts/api";

export const PRIORITY_OPTIONS: {
  value: TaskPriority;
  label: string;
  shortLabel: string;
  dotColor: string;
  badgeClass: string;
}[] = [
  {
    value: "none",
    label: "No priority",
    shortLabel: "None",
    dotColor: "#94A3B8",
    badgeClass: "text-[var(--text-muted)] bg-transparent",
  },
  {
    value: "low",
    label: "Low",
    shortLabel: "Low",
    dotColor: "#64748B",
    badgeClass: "text-slate-600 dark:text-slate-300 bg-slate-500/10",
  },
  {
    value: "medium",
    label: "Medium",
    shortLabel: "Medium",
    dotColor: "#2563EB",
    badgeClass: "text-blue-600 dark:text-blue-400 bg-blue-500/10",
  },
  {
    value: "high",
    label: "High",
    shortLabel: "High",
    dotColor: "#D97706",
    badgeClass: "text-amber-600 dark:text-amber-400 bg-amber-500/12",
  },
  {
    value: "urgent",
    label: "Urgent",
    shortLabel: "Urgent",
    dotColor: "#DC2626",
    badgeClass: "text-red-600 dark:text-red-400 bg-red-500/12",
  },
];

export const PRIORITY_MAP: Record<TaskPriority, (typeof PRIORITY_OPTIONS)[number]> =
  PRIORITY_OPTIONS.reduce(
    (acc, item) => {
      acc[item.value] = item;
      return acc;
    },
    {} as Record<TaskPriority, (typeof PRIORITY_OPTIONS)[number]>,
  );

export const STATUS_OPTIONS: {
  value: TaskStatus;
  label: string;
  dotColor: string;
}[] = [
  { value: "todo", label: "Todo", dotColor: "#94A3B8" },
  { value: "in_progress", label: "In Progress", dotColor: "#4F46E5" },
  { value: "done", label: "Done", dotColor: "#16A34A" },
];

export const STATUS_MAP: Record<TaskStatus, (typeof STATUS_OPTIONS)[number]> =
  STATUS_OPTIONS.reduce(
    (acc, item) => {
      acc[item.value] = item;
      return acc;
    },
    {} as Record<TaskStatus, (typeof STATUS_OPTIONS)[number]>,
  );

export const SMART_VIEW_META: Record<
  SmartView,
  { label: string; description: string; shortcut: string }
> = {
  inbox: {
    label: "Inbox",
    description: "Unassigned tasks waiting to be organized into a project.",
    shortcut: "1",
  },
  today: {
    label: "Today",
    description: "Tasks due today and anything overdue requiring attention.",
    shortcut: "2",
  },
  upcoming: {
    label: "Upcoming",
    description: "Scheduled tasks coming up after today.",
    shortcut: "3",
  },
  all: {
    label: "All Tasks",
    description: "Every open task across your workspace.",
    shortcut: "4",
  },
  completed: {
    label: "Completed",
    description: "Finished work preserved for review and history.",
    shortcut: "5",
  },
};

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
): string | null {
  if (rule === "none") return null;
  const safeInterval = Math.max(1, interval || 1);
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
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
    return true;
  }
  return target.isContentEditable || target.closest("[contenteditable='true']") !== null;
}
