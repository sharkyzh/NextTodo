export type FocusTargetResolver =
  | HTMLElement
  | null
  | undefined
  | (() => HTMLElement | null | undefined);

const DESKTOP_BREAKPOINT_QUERY = "(min-width: 1024px)";

function matchesDesktopViewport(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) {
    return false;
  }
  return window.matchMedia(DESKTOP_BREAKPOINT_QUERY).matches;
}

function isHiddenByResponsiveOrStyle(el: HTMLElement): boolean {
  const isDesktop = matchesDesktopViewport();
  let cur: HTMLElement | null = el;
  while (cur && cur !== document.documentElement) {
    if (
      cur.hasAttribute("hidden") ||
      cur.hasAttribute("inert") ||
      (cur.getAttribute("aria-hidden") === "true" &&
        !cur.hasAttribute("data-aria-hidden"))
    ) {
      return true;
    }

    const viewportOnly = cur.dataset.viewportOnly;
    if (viewportOnly === "desktop" && !isDesktop) {
      return true;
    }
    if (viewportOnly === "mobile" && isDesktop) {
      return true;
    }

    if (
      typeof window !== "undefined" &&
      typeof window.getComputedStyle === "function"
    ) {
      const style = window.getComputedStyle(cur);
      if (style.display === "none" || style.visibility === "hidden") {
        return true;
      }
    }

    cur = cur.parentElement;
  }
  return false;
}

export function isFocusableLiveElement(el: unknown): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  if (el === document.body || el === document.documentElement) return false;
  if (!el.isConnected) return false;
  if (
    el.hasAttribute("disabled") ||
    el.getAttribute("aria-disabled") === "true"
  ) {
    return false;
  }
  if (isHiddenByResponsiveOrStyle(el)) {
    return false;
  }
  return true;
}

export function resolveFocusTarget(
  candidates: FocusTargetResolver[],
): HTMLElement | null {
  for (const candidate of candidates) {
    const resolved =
      typeof candidate === "function" ? candidate() : candidate;
    if (isFocusableLiveElement(resolved)) {
      return resolved;
    }
  }
  return null;
}

export function restoreFocusIfLost(
  candidates: FocusTargetResolver[],
): HTMLElement | null {
  if (typeof document === "undefined") return null;
  const active = document.activeElement;
  if (active !== document.body && active !== document.documentElement) {
    return null;
  }
  if (document.querySelector('[role="dialog"], [role="alertdialog"]')) {
    return null;
  }
  const target = resolveFocusTarget(candidates);
  target?.focus({ preventScroll: true });
  return target;
}

export function queryLiveSidebarTrigger(
  selector: string,
  matchAttr?: { name: string; value: string },
): HTMLElement | null {
  if (typeof document === "undefined") return null;
  const nodes = Array.from(document.querySelectorAll<HTMLElement>(selector));
  for (const node of nodes) {
    if (matchAttr && node.getAttribute(matchAttr.name) !== matchAttr.value) {
      continue;
    }
    if (isFocusableLiveElement(node)) {
      return node;
    }
  }
  return null;
}
