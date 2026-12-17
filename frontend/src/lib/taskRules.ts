import type { TaskDto } from "@contracts/api";

export const ruleLabels = {
  overdue: ["已逾期", "Overdue"],
  today: ["今天到期", "Due today"],
  week: ["本周到期", "Due this week"],
  next7: ["未来七天", "Next 7 days"],
  undated: ["未设截止时间", "No deadline"],
  unplanned: ["尚未排期", "Unscheduled"],
  mine: ["由我负责", "Assigned to me"],
  created: ["我创建的", "Created by me"],
  delegated: ["我委派的", "Delegated by me"],
  unassigned: ["未分配", "Unassigned"],
  high: ["高优先级或紧急", "High or urgent"],
  open: ["未完成", "Open"],
  stale: ["14 天未更新", "Inactive for 14 days"],
  recent: ["近七天完成", "Completed in 7 days"],
} as const;

export type Rule = keyof typeof ruleLabels;
export interface TaskRules {
  match: "all" | "any";
  rules: Rule[];
  exclude: Rule[];
  projects: string[];
  tags: string[];
  people: string[];
}

export const emptyRules: TaskRules = { match: "all", rules: [], exclude: [], projects: [], tags: [], people: [] };
export const hasRules = (r?: TaskRules) => !!r && !!(r.rules.length || r.exclude.length || r.projects.length || r.tags.length || r.people.length);

export function validRules(value: unknown): value is TaskRules {
  if (value == null || typeof value !== "object") return false;
  const r = value as TaskRules;
  return (r.match === "all" || r.match === "any") &&
    [r.rules, r.exclude].every(a => Array.isArray(a) && a.every(k => typeof k === "string" && Object.hasOwn(ruleLabels, k))) &&
    [r.projects, r.tags, r.people].every(a => Array.isArray(a) && a.every(k => typeof k === "string"));
}

export function filterTasks(tasks: TaskDto[], criteria: TaskRules | undefined, me: string, now = new Date()) {
  if (!criteria || !hasRules(criteria)) return tasks;
  const r = criteria;
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = (offset: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset).getTime();
  const monday = -(midnight.getDay() + 6) % 7;
  return tasks.filter(task => {
    const due = Date.parse(task.dueAt ?? "");
    const match = (key: Rule): boolean => {
      switch (key) {
        case "open": return task.status !== "done";
        case "overdue": return task.status !== "done" && due < now.getTime();
        case "today": return due >= midnight.getTime() && due < day(1);
        case "week": return due >= day(monday) && due < day(monday + 7);
        case "next7": return due >= midnight.getTime() && due < day(7);
        case "undated": return !task.dueAt;
        case "unplanned": return !task.plannedStartAt;
        case "created": return task.createdByUserId === me;
        case "mine": return task.assigneeId === me;
        case "delegated": return task.createdByUserId === me && !!task.assigneeId && task.assigneeId !== me;
        case "unassigned": return !task.assigneeId;
        case "high": return task.priority === "high" || task.priority === "urgent";
        case "stale": return Date.parse(task.updatedAt) < day(-14);
        case "recent": return task.status === "done" && Date.parse(task.completedAt ?? "") >= day(-6);
      }
    };
    if (r.exclude.some(match)) return false;
    const checks = r.rules.map(match);
    if (r.projects.length) checks.push(r.projects.includes(task.projectId ?? ""));
    if (r.people.length) checks.push(r.people.includes(task.assigneeId ?? ""));
    if (r.tags.length) checks.push(task.tags.some(t => r.tags.includes(t.id)));
    return !checks.length || (r.match === "all" ? checks.every(Boolean) : checks.some(Boolean));
  });
}
