import type { TaskDto, TaskPriority, TaskSortField, TaskSortRule } from "@contracts/api";

export const sortFields: TaskSortField[] = ["priority", "dueAt", "createdAt", "updatedAt", "title"];
const priority: Record<TaskPriority, number> = { none: 0, low: 1, medium: 2, high: 3, urgent: 4 };

export function validSort(value: unknown): value is TaskSortRule[] {
  if (!Array.isArray(value) || value.length > sortFields.length) return false;
  const seen = new Set<string>();
  for (const rule of value) {
    if (!rule || !sortFields.includes(rule.field) || seen.has(rule.field) ||
        (rule.direction !== "asc" && rule.direction !== "desc") || Object.keys(rule).length !== 2) return false;
    seen.add(rule.field);
  }
  return true;
}

export function sortTasks(tasks: TaskDto[], rules: TaskSortRule[], locale: string): TaskDto[] {
  if (!rules.length) return tasks;
  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
  return [...tasks].sort((a, b) => {
    for (const { field, direction } of rules) {
      let delta: number;
      if (field === "priority") delta = priority[a.priority] - priority[b.priority];
      else if (field === "title") delta = collator.compare(a.title, b.title);
      else {
        const left = a[field], right = b[field];
        if (!left && !right) continue;
        if (!left || !right) return left ? -1 : 1;
        delta = Date.parse(left) - Date.parse(right);
      }
      if (delta) return direction === "asc" ? delta : -delta;
    }
    return a.position - b.position || a.id.localeCompare(b.id);
  });
}
