import {
  DEFAULT_LIST_DENSITY,
  DEFAULT_LOCALE,
  DEFAULT_SMART_VIEW,
  DEFAULT_SMART_VIEWS,
  DEFAULT_TASK_DETAILS_PLACEMENT,
  DEFAULT_TASK_DETAILS_WIDTH,
  DEFAULT_THEME_MODE,
  DEFAULT_THEME_PALETTE,
  LIST_DENSITIES,
  TASK_DETAILS_PLACEMENTS,
  TASK_DETAILS_WIDTHS,
  type AppLocale,
  type DefaultSmartView,
  type ListDensity,
  type TaskDetailsPlacement,
  type TaskDetailsWidth,
  type ThemeMode,
  type ThemePalette,
  type UpdateUserPreferencesRequest,
  type UserDto,
} from "@contracts/api";
import { isAppLocale } from "@/lib/i18n";
import { isThemeMode, isThemePalette } from "@/lib/theme";

export const TASK_DETAILS_PLACEMENT_KEY = "nexttodo_task_details_placement";
export const TASK_DETAILS_WIDTH_KEY = "nexttodo_task_details_width";
export const LIST_DENSITY_KEY = "nexttodo_list_density";
export const DEFAULT_VIEW_KEY = "nexttodo_default_view";

export interface SyncedUserPreferences {
  locale: AppLocale;
  themeMode: ThemeMode;
  themePalette: ThemePalette;
  liquidGlassEnabled: boolean;
  taskDetailsPlacement: TaskDetailsPlacement;
  taskDetailsWidth: TaskDetailsWidth;
  listDensity: ListDensity;
  defaultView: DefaultSmartView;
}

export function isTaskDetailsPlacement(
  value: unknown,
): value is TaskDetailsPlacement {
  return (
    typeof value === "string" &&
    (TASK_DETAILS_PLACEMENTS as readonly string[]).includes(value)
  );
}

export function isTaskDetailsWidth(value: unknown): value is TaskDetailsWidth {
  return (
    typeof value === "string" &&
    (TASK_DETAILS_WIDTHS as readonly string[]).includes(value)
  );
}

export function isListDensity(value: unknown): value is ListDensity {
  return (
    typeof value === "string" &&
    (LIST_DENSITIES as readonly string[]).includes(value)
  );
}

export function isDefaultSmartView(value: unknown): value is DefaultSmartView {
  return (
    typeof value === "string" &&
    (DEFAULT_SMART_VIEWS as readonly string[]).includes(value)
  );
}

export function normalizeTaskDetailsPlacement(
  value: unknown,
): TaskDetailsPlacement {
  return isTaskDetailsPlacement(value) ? value : DEFAULT_TASK_DETAILS_PLACEMENT;
}

export function normalizeTaskDetailsWidth(value: unknown): TaskDetailsWidth {
  return isTaskDetailsWidth(value) ? value : DEFAULT_TASK_DETAILS_WIDTH;
}

export function normalizeListDensity(value: unknown): ListDensity {
  return isListDensity(value) ? value : DEFAULT_LIST_DENSITY;
}

export function normalizeDefaultSmartView(value: unknown): DefaultSmartView {
  return isDefaultSmartView(value) ? value : DEFAULT_SMART_VIEW;
}

export function extractUserPreferences(
  user: Partial<UserDto>,
): SyncedUserPreferences {
  return {
    locale: isAppLocale(user.locale) ? user.locale : DEFAULT_LOCALE,
    themeMode: isThemeMode(user.themeMode)
      ? user.themeMode
      : DEFAULT_THEME_MODE,
    themePalette: isThemePalette(user.themePalette)
      ? user.themePalette
      : DEFAULT_THEME_PALETTE,
    liquidGlassEnabled: user.liquidGlassEnabled === true,
    taskDetailsPlacement: normalizeTaskDetailsPlacement(
      user.taskDetailsPlacement,
    ),
    taskDetailsWidth: normalizeTaskDetailsWidth(user.taskDetailsWidth),
    listDensity: normalizeListDensity(user.listDensity),
    defaultView: normalizeDefaultSmartView(user.defaultView),
  };
}

export function computePreferencesDelta(
  confirmed: SyncedUserPreferences,
  desired: SyncedUserPreferences,
): UpdateUserPreferencesRequest {
  const delta: UpdateUserPreferencesRequest = {};
  if (desired.locale !== confirmed.locale) {
    delta.locale = desired.locale;
  }
  if (desired.themeMode !== confirmed.themeMode) {
    delta.themeMode = desired.themeMode;
  }
  if (desired.themePalette !== confirmed.themePalette) {
    delta.themePalette = desired.themePalette;
  }
  if (desired.liquidGlassEnabled !== confirmed.liquidGlassEnabled) {
    delta.liquidGlassEnabled = desired.liquidGlassEnabled;
  }
  if (desired.taskDetailsPlacement !== confirmed.taskDetailsPlacement) {
    delta.taskDetailsPlacement = desired.taskDetailsPlacement;
  }
  if (desired.taskDetailsWidth !== confirmed.taskDetailsWidth) {
    delta.taskDetailsWidth = desired.taskDetailsWidth;
  }
  if (desired.listDensity !== confirmed.listDensity) {
    delta.listDensity = desired.listDensity;
  }
  if (desired.defaultView !== confirmed.defaultView) {
    delta.defaultView = desired.defaultView;
  }
  return delta;
}

export function readStoredTaskDetailsPlacementOrNull(): TaskDetailsPlacement | null {
  try {
    const raw = window.localStorage.getItem(TASK_DETAILS_PLACEMENT_KEY);
    return isTaskDetailsPlacement(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function readStoredTaskDetailsPlacement(): TaskDetailsPlacement {
  return readStoredTaskDetailsPlacementOrNull() ?? DEFAULT_TASK_DETAILS_PLACEMENT;
}

export function writeStoredTaskDetailsPlacement(
  value: TaskDetailsPlacement,
): void {
  try {
    window.localStorage.setItem(TASK_DETAILS_PLACEMENT_KEY, value);
  } catch {
    // ignore storage errors
  }
}

export function readStoredTaskDetailsWidthOrNull(): TaskDetailsWidth | null {
  try {
    const raw = window.localStorage.getItem(TASK_DETAILS_WIDTH_KEY);
    return isTaskDetailsWidth(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function readStoredTaskDetailsWidth(): TaskDetailsWidth {
  return readStoredTaskDetailsWidthOrNull() ?? DEFAULT_TASK_DETAILS_WIDTH;
}

export function writeStoredTaskDetailsWidth(value: TaskDetailsWidth): void {
  try {
    window.localStorage.setItem(TASK_DETAILS_WIDTH_KEY, value);
  } catch {
    // ignore storage errors
  }
}

export function readStoredListDensityOrNull(): ListDensity | null {
  try {
    const raw = window.localStorage.getItem(LIST_DENSITY_KEY);
    return isListDensity(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function readStoredListDensity(): ListDensity {
  return readStoredListDensityOrNull() ?? DEFAULT_LIST_DENSITY;
}

export function writeStoredListDensity(value: ListDensity): void {
  try {
    window.localStorage.setItem(LIST_DENSITY_KEY, value);
  } catch {
    // ignore storage errors
  }
}

export function readStoredDefaultViewOrNull(): DefaultSmartView | null {
  try {
    const raw = window.localStorage.getItem(DEFAULT_VIEW_KEY);
    return isDefaultSmartView(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function readStoredDefaultView(): DefaultSmartView {
  return readStoredDefaultViewOrNull() ?? DEFAULT_SMART_VIEW;
}

export function writeStoredDefaultView(value: DefaultSmartView): void {
  try {
    window.localStorage.setItem(DEFAULT_VIEW_KEY, value);
  } catch {
    // ignore storage errors
  }
}

export function writeStoredWorkspacePreferences(
  prefs: Partial<
    Pick<
      SyncedUserPreferences,
      "taskDetailsPlacement" | "taskDetailsWidth" | "listDensity" | "defaultView"
    >
  >,
): void {
  if (prefs.taskDetailsPlacement !== undefined) {
    writeStoredTaskDetailsPlacement(prefs.taskDetailsPlacement);
  }
  if (prefs.taskDetailsWidth !== undefined) {
    writeStoredTaskDetailsWidth(prefs.taskDetailsWidth);
  }
  if (prefs.listDensity !== undefined) {
    writeStoredListDensity(prefs.listDensity);
  }
  if (prefs.defaultView !== undefined) {
    writeStoredDefaultView(prefs.defaultView);
  }
}
