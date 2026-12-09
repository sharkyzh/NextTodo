import {
  DEFAULT_LOCALE,
  type AppLocale,
  type SmartView,
  type TaskDto,
} from "@contracts/api";
import { TZDate } from "react-day-picker";

export const TASK_REMINDER_TIME_ZONE = "Asia/Shanghai";

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function pad4(n: number): string {
  return String(n).padStart(4, "0");
}

export function toDateTimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${pad4(d.getFullYear())}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function fromDateTimeLocalValue(value: string): string | null {
  if (!value.trim()) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

export function toDateInputValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${pad4(d.getFullYear())}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function fromDateInputEndOfDay(value: string): string | null {
  if (!value.trim()) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const day = Number(match[3]);
  const d = new Date(0);
  d.setFullYear(y, m - 1, day);
  d.setHours(23, 59, 0, 0);
  if (
    Number.isNaN(d.getTime()) ||
    d.getFullYear() !== y ||
    d.getMonth() !== m - 1 ||
    d.getDate() !== day
  ) {
    return null;
  }
  return d.toISOString();
}

export function getEndOfDayIso(daysFromToday: number): string {
  const now = new Date();
  const target = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + daysFromToday,
    23,
    59,
    0,
    0,
  );
  return target.toISOString();
}

export function getTodayEndOfDayIso(): string {
  return getEndOfDayIso(0);
}

export function getTomorrowEndOfDayIso(): string {
  return getEndOfDayIso(1);
}

export function getNextWeekEndOfDayIso(): string {
  return getEndOfDayIso(7);
}

export function getDefaultTaskDueAt(view?: SmartView): string | null {
  if (view === "today") return getTodayEndOfDayIso();
  if (view === "upcoming") return getTomorrowEndOfDayIso();
  return null;
}

export function getReminderPresetIso(
  preset: "in15m" | "in1h" | "tomorrow9am" | "nextWeek9am",
): string {
  const now = new Date();
  if (preset === "in15m") {
    return new Date(now.getTime() + 15 * 60_000).toISOString();
  }
  if (preset === "in1h") {
    return new Date(now.getTime() + 60 * 60_000).toISOString();
  }
  if (preset === "tomorrow9am") {
    return new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + 1,
      9,
      0,
      0,
      0,
    ).toISOString();
  }
  return new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 7,
    9,
    0,
    0,
    0,
  ).toISOString();
}

/** Minutes until tomorrow at 09:00 in the task reminder time zone. */
export function getMinutesUntilTomorrow9am(): number {
  const now = new TZDate(Date.now(), TASK_REMINDER_TIME_ZONE);
  const target = new TZDate(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    9,
    TASK_REMINDER_TIME_ZONE,
  );
  const diffMin = Math.round((target.getTime() - now.getTime()) / 60_000);
  return Math.max(1, Math.min(43200, diffMin));
}

export function isTaskOverdue(
  task: Pick<TaskDto, "dueAt" | "status">,
  now: Date = new Date(),
): boolean {
  if (!task.dueAt || task.status === "done") return false;
  const due = new Date(task.dueAt);
  if (Number.isNaN(due.getTime())) return false;
  return due.getTime() < now.getTime();
}

export function formatDueDate(
  iso: string,
  now: Date = new Date(),
  locale: AppLocale = DEFAULT_LOCALE,
): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";

  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  );
  const startOfTarget = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dayDiff = Math.round(
    (startOfTarget.getTime() - startOfToday.getTime()) / 86_400_000,
  );

  const hasSpecificTime =
    !(d.getHours() === 23 && d.getMinutes() === 59) &&
    !(d.getHours() === 0 && d.getMinutes() === 0);

  const intlLocale = locale === "zh-CN" ? "zh-CN" : "en-US";
  const timeSuffix = hasSpecificTime
    ? ` ${d.toLocaleTimeString(intlLocale, {
        hour: "2-digit",
        minute: "2-digit",
        ...(locale === "zh-CN" ? { hour12: false } : {}),
      })}`
    : "";

  if (dayDiff === 0) {
    return `${locale === "zh-CN" ? "今天" : "Today"}${timeSuffix}`;
  }
  if (dayDiff === 1) {
    return `${locale === "zh-CN" ? "明天" : "Tomorrow"}${timeSuffix}`;
  }
  if (dayDiff === -1) {
    return `${locale === "zh-CN" ? "昨天" : "Yesterday"}${timeSuffix}`;
  }

  const sameYear = d.getFullYear() === now.getFullYear();
  const datePart = d.toLocaleDateString(intlLocale, {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  });

  return `${datePart}${timeSuffix}`;
}

export function formatDateTimeShort(
  iso: string,
  locale: AppLocale = DEFAULT_LOCALE,
): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const intlLocale = locale === "zh-CN" ? "zh-CN" : "en-US";
  return d.toLocaleString(intlLocale, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    ...(locale === "zh-CN" ? { hour12: false } : {}),
  });
}

export function formatRelativeTime(
  iso: string,
  now: Date = new Date(),
  locale: AppLocale = DEFAULT_LOCALE,
): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const diffSec = Math.floor((now.getTime() - d.getTime()) / 1000);
  if (diffSec < 60) return locale === "zh-CN" ? "刚刚" : "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return locale === "zh-CN" ? `${diffMin} 分钟前` : `${diffMin}m ago`;
  }
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) {
    return locale === "zh-CN" ? `${diffHr} 小时前` : `${diffHr}h ago`;
  }
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) {
    return locale === "zh-CN" ? `${diffDay} 天前` : `${diffDay}d ago`;
  }
  const intlLocale = locale === "zh-CN" ? "zh-CN" : "en-US";
  return d.toLocaleDateString(intlLocale, { month: "short", day: "numeric" });
}
