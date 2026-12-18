import type { MouseEvent } from "react";

export const HISTORY_INDEX_KEY = "__ntHistoryIdx";
export const SHEET_FROM_LIST_KEY = "__ntSheetFromList";
export const SHEET_LIST_PATH_KEY = "__ntSheetListPath";

let trackedHistoryIndex: number | null = null;

function getCurrentBrowserUrl(): string {
  return `${window.location.pathname}${window.location.search}${window.location.hash}`;
}

export function getHistoryIndex(state: unknown = window.history.state): number | null {
  if (state && typeof state === "object" && HISTORY_INDEX_KEY in state) {
    const value = (state as Record<string, unknown>)[HISTORY_INDEX_KEY];
    if (typeof value === "number" && Number.isFinite(value)) {
      return value;
    }
  }
  return null;
}

export const readHistoryIndex = getHistoryIndex;

export function syncHistoryIndex(idx: number): void {
  if (Number.isFinite(idx)) {
    trackedHistoryIndex = idx;
  }
}

export function withHistoryIndex(state: unknown, idx: number): Record<string, unknown> {
  if (state && typeof state === "object" && !Array.isArray(state)) {
    return { ...(state as Record<string, unknown>), [HISTORY_INDEX_KEY]: idx };
  }
  return { [HISTORY_INDEX_KEY]: idx };
}

export function ensureHistoryIndex(): number {
  const existing = getHistoryIndex(window.history.state);
  if (existing !== null) {
    trackedHistoryIndex = existing;
    return existing;
  }
  const nextIdx = trackedHistoryIndex === null ? 0 : trackedHistoryIndex + 1;
  trackedHistoryIndex = nextIdx;
  window.history.replaceState(
    withHistoryIndex(window.history.state, nextIdx),
    "",
    getCurrentBrowserUrl(),
  );
  return nextIdx;
}

export function pushHistoryState(state: unknown, url: string): number {
  const baseIdx = ensureHistoryIndex();
  const nextIdx = baseIdx + 1;
  trackedHistoryIndex = nextIdx;
  window.history.pushState(withHistoryIndex(state, nextIdx), "", url);
  return nextIdx;
}

export function replaceHistoryState(state: unknown, url: string): number {
  const existing = getHistoryIndex(window.history.state);
  const idx = existing ?? (trackedHistoryIndex === null ? 0 : trackedHistoryIndex + 1);
  trackedHistoryIndex = idx;
  window.history.replaceState(withHistoryIndex(state, idx), "", url);
  return idx;
}

export function isSheetOpenedFromList(state: unknown, listPath: string): boolean {
  if (!state || typeof state !== "object") return false;
  const record = state as Record<string, unknown>;
  return record[SHEET_FROM_LIST_KEY] === true && record[SHEET_LIST_PATH_KEY] === listPath;
}

export const ADMIN_SECTIONS = [
  "overview",
  "review",
  "users",
  "teams",
  "settings",
  "diagnostics",
  "updates",
  "logs",
] as const;

export type Section = (typeof ADMIN_SECTIONS)[number];

const SECTION_SET = new Set<string>(ADMIN_SECTIONS);

export function isAdminPath(pathname: string): boolean {
  return /^\/admin(?:\/|$)/.test(pathname);
}

export function buildAdminPath(section: Section, selectedId = ""): string {
  const base = section === "overview" ? "/admin" : `/admin/${section}`;
  if ((section === "users" || section === "teams") && selectedId) {
    return `${base}?id=${encodeURIComponent(selectedId)}`;
  }
  return base;
}

export function parseAdminLocation(
  pathname: string,
  search: string,
): {
  section: Section;
  selectedId: string;
  canonicalPath: string;
} {
  const trimmed = pathname.replace(/\/+$/, "");
  const suffix = trimmed.startsWith("/admin") ? trimmed.slice("/admin".length) : "";
  let section: Section = "overview";

  if (suffix.startsWith("/")) {
    const rest = suffix.slice(1);
    if (rest && !rest.includes("/") && SECTION_SET.has(rest)) {
      section = rest as Section;
    }
  }

  let selectedId = "";
  if (section === "users" || section === "teams") {
    const params = new URLSearchParams(search);
    selectedId = params.get("id")?.trim() ?? "";
  }

  return {
    section,
    selectedId,
    canonicalPath: buildAdminPath(section, selectedId),
  };
}

export function isUnmodifiedPrimaryClick(event: MouseEvent): boolean {
  return (
    !event.defaultPrevented &&
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}
