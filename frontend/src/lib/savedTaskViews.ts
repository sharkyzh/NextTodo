import type { BoardGrouping, TaskSortRule } from "@contracts/api";
import { validSort } from "./taskSort";
import type { NavigationSelection } from "@/components/sidebar/Sidebar";
import type { TaskFilters } from "@/components/tasks/WorkspaceHeader";
import { validRules } from "./taskRules";

export const MY_TASKS_VIEW_ID = "my-tasks";
export const SAVED_VIEW_NAME_LIMIT = 60;

export type SavedTaskViewPresentation = "list" | "calendar" | "board";
export type SavedTaskViewScope = Extract<
  NavigationSelection,
  { kind: "view" } | { kind: "project" }
>;

export interface SavedTaskView {
  ownerId?: string;
  shared?: boolean;
  id: string;
  name: string;
  scope: SavedTaskViewScope;
  filters: TaskFilters;
  sort?: TaskSortRule[];
  presentation: SavedTaskViewPresentation;
  groupBy?: BoardGrouping;
  manual?: boolean;
  includeCompleted: boolean;
}

export const ALL_TASKS_SCOPE: SavedTaskViewScope = { kind: "view", view: "all" };

export function savedTaskViewsKey(userId: string, workspaceId: string) {
  return `nexttodo_saved_views_${userId}_${workspaceId}`;
}

export function isSavedTaskView(value: unknown): value is SavedTaskView {
  if (!value || typeof value !== "object") return false;
  const view = value as Partial<SavedTaskView>;
  const { scope, filters } = view;
  const validScope = scope?.kind === "project"
    ? typeof scope.projectId === "string" && scope.projectId.length > 0
    : scope?.kind === "view" && ["inbox", "today", "upcoming", "all"].includes(scope.view);
  return typeof view.id === "string" && view.id.length > 0 && view.id !== MY_TASKS_VIEW_ID &&
    typeof view.name === "string" && view.name.trim().length > 0 && view.name.length <= SAVED_VIEW_NAME_LIMIT &&
    validScope && (view.sort === undefined || validSort(view.sort)) &&
    (view.presentation === "board"
      ? (view.groupBy === "status" || view.groupBy === "assignee" || view.groupBy === "priority" ||
          (view.groupBy === "custom" && typeof view.ownerId === "string")) &&
        (view.manual === undefined || view.manual === false ||
          (view.manual === true && view.groupBy === "custom" && scope?.kind === "view" && scope.view === "all"))
      : (view.presentation === "list" || view.presentation === "calendar") && view.groupBy === undefined) &&
    typeof view.includeCompleted === "boolean" && Boolean(filters &&
      (filters.advanced === undefined || validRules(filters.advanced)) &&
      typeof filters.assigneeId === "string" && typeof filters.tagId === "string" &&
      ["", "todo", "in_progress", "done"].includes(filters.status) &&
      ["", "none", "low", "medium", "high", "urgent"].includes(filters.priority));
}

export function readSavedTaskViews(key: string): SavedTaskView[] {
  try {
    const data: unknown = JSON.parse(window.localStorage.getItem(key) ?? "[]");
    return Array.isArray(data) ? data.filter(isSavedTaskView) : [];
  } catch {
    return [];
  }
}
