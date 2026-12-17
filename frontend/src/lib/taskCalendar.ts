import { addDays, addMonths, addWeeks, endOfMonth, startOfDay, startOfMonth, startOfWeek } from "date-fns";

export type TaskCalendarMode = "month" | "week" | "day" | "agenda";

export function getTaskCalendarRange(date: Date, mode: TaskCalendarMode) {
  if (mode === "day") return { start: startOfDay(date), end: startOfDay(addDays(date, 1)) };
  const first = mode === "month" ? startOfMonth(date) : date;
  const last = mode === "month" ? endOfMonth(date) : date;
  return {
    start: startOfWeek(first, { weekStartsOn: 1 }),
    end: startOfDay(addWeeks(startOfWeek(last, { weekStartsOn: 1 }), 1)),
  };
}

export function getTaskCalendarDays(date: Date, mode: TaskCalendarMode): Date[] {
  const { start, end } = getTaskCalendarRange(date, mode);
  const days: Date[] = [];
  for (let day = start; day < end; day = startOfDay(addDays(day, 1))) {
    days.push(day);
  }
  return days;
}

export function stepTaskCalendar(date: Date, mode: TaskCalendarMode, step: -1 | 1) {
  if (mode === "day") return addDays(date, step);
  return mode === "month" ? addMonths(date, step) : addWeeks(date, step);
}

export function moveTaskDeadline(dueAt: string, day: Date): string | null {
  const original = new Date(dueAt);
  const next = new Date(day);
  next.setHours(
    original.getHours(), original.getMinutes(), original.getSeconds(), original.getMilliseconds(),
  );
  if (
    next.getDate() !== day.getDate() ||
    next.getHours() !== original.getHours() ||
    next.getMinutes() !== original.getMinutes()
  ) {
    return null;
  }
  return next.toISOString();
}
