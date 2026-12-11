import {
  isLensSupported,
  liquidGlass,
  type LiquidGlassHandle,
  type LiquidGlassOptions,
} from "./lens";

/**
 * Identifies WebKit browsers (macOS Safari and all iOS browsers, which use
 * WebKit under the hood) while excluding Chromium and Android WebView.
 */
export function isWebKitEngine(ua?: string): boolean {
  const agent =
    ua ?? (typeof navigator !== "undefined" ? navigator.userAgent : "");
  return (
    /AppleWebKit\//.test(agent) && !/Chrome\/|Chromium\/|Android/.test(agent)
  );
}

/**
 * Synchronizes `data-engine="webkit"` on the document root so CSS can apply
 * `corner-shape: round` to all `backdrop-filter` surfaces on Safari / iOS.
 */
export function syncWebKitEngineAttribute(
  root?: HTMLElement | null,
  ua?: string,
): boolean {
  const webkit = isWebKitEngine(ua);
  const target =
    root ??
    (typeof document !== "undefined" ? document.documentElement : null);
  if (!target) return webkit;
  if (webkit) {
    target.dataset.engine = "webkit";
  } else if (target.dataset.engine === "webkit") {
    delete target.dataset.engine;
  }
  return webkit;
}

export const GLASSWORK_LENS_OPTIONS = {
  rim: 40,
  edge: 1.1,
  power: 2.6,
  dispersion: 0.15,
} as const;

/**
 * Floating surfaces that receive SVG rim refraction and dispersion on
 * Chromium. Docked navigation, toolbars, content, and small controls use CSS.
 */
export const GLASSWORK_LENS_TARGETS = [
  '[data-glass-surface="auth-card"]',
  '[data-glass-surface="notification-panel"]',
  '[data-slot="dialog-content"]',
  '[data-slot="alert-dialog-content"]',
  '[data-slot="sheet-content"]',
  '[data-slot="popover-content"]',
  '[data-slot="dropdown-menu-content"]',
  '[data-slot="select-content"]',
  '[data-sonner-toast][data-styled="true"]',
  '[data-glass-surface="kanban-card"][data-drag-overlay="true"]',
] as const;

export const GLASSWORK_LENS_SELECTOR = GLASSWORK_LENS_TARGETS.join(", ");

const OBSERVED_ATTRIBUTES = [
  "data-glass-surface",
  "data-sidebar-surface",
  "data-slot",
  "data-sonner-toast",
  "data-styled",
  "data-drag-overlay",
];

export interface GlassworkLensManagerOptions {
  root?: ParentNode | null;
  selector?: string;
  lensOptions?: LiquidGlassOptions;
  createLens?: (
    el: HTMLElement,
    options?: LiquidGlassOptions,
  ) => LiquidGlassHandle;
}

export interface GlassworkLensManager {
  readonly activeCount: number;
  readonly paused: boolean;
  sync: () => void;
  destroy: () => void;
}

function isLensHostNode(node: Node): boolean {
  return (
    node.nodeType === 1 &&
    (node as Element).hasAttribute("data-glasswork-lens")
  );
}

/**
 * Observes `document.body` (or a custom root) for floating
 * glass surfaces—including dynamically portaled Radix overlays, Sonner toasts,
 * and dnd-kit drag overlays—and manages their Glasswork SVG rim lenses.
 * Automatically pauses, disconnects observation, and cleans up all lenses when
 * `prefers-reduced-transparency: reduce` or `forced-colors: active` is active
 * or toggled on.
 */
export function createGlassworkLensManager(
  options: GlassworkLensManagerOptions = {},
): GlassworkLensManager {
  const container =
    options.root ?? (typeof document !== "undefined" ? document.body : null);
  const selector = options.selector ?? GLASSWORK_LENS_SELECTOR;
  const mergedLensOptions: LiquidGlassOptions = {
    ...GLASSWORK_LENS_OPTIONS,
    ...options.lensOptions,
  };
  const useDefaultLens = !options.createLens;
  const createLens = options.createLens ?? liquidGlass;

  if (
    !container ||
    typeof MutationObserver === "undefined" ||
    (useDefaultLens && !isLensSupported())
  ) {
    return {
      get activeCount() {
        return 0;
      },
      get paused() {
        return false;
      },
      sync: () => {},
      destroy: () => {},
    };
  }

  const rootNode: ParentNode = container;
  const handles = new Map<HTMLElement, LiquidGlassHandle>();
  let destroyed = false;

  const reducedTransparencyQuery: MediaQueryList | null =
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-transparency: reduce)")
      : null;

  const forcedColorsQuery: MediaQueryList | null =
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(forced-colors: active)")
      : null;

  const isPausedByMedia = (): boolean =>
    Boolean(reducedTransparencyQuery?.matches || forcedColorsQuery?.matches);

  let paused = isPausedByMedia();
  let observing = false;

  const observeOptions: MutationObserverInit = {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: OBSERVED_ATTRIBUTES,
  };

  function detach(el: HTMLElement): void {
    const handle = handles.get(el);
    if (!handle) return;
    handles.delete(el);
    handle.destroy();
  }

  function detachAll(): void {
    for (const [el, handle] of Array.from(handles.entries())) {
      handles.delete(el);
      handle.destroy();
    }
  }

  function attach(el: HTMLElement): void {
    if (destroyed || paused || handles.has(el) || !el.isConnected) return;
    const handle = createLens(el, mergedLensOptions);
    handles.set(el, handle);
  }

  function sync(): void {
    if (destroyed) return;
    if (paused) {
      detachAll();
      return;
    }

    const matched = new Set<HTMLElement>();
    if (rootNode instanceof HTMLElement && rootNode.matches(selector)) {
      matched.add(rootNode);
    }
    const found = rootNode.querySelectorAll(selector);
    for (const node of found) {
      if (node instanceof HTMLElement) {
        matched.add(node);
      }
    }

    for (const el of Array.from(handles.keys())) {
      if (!matched.has(el) || !el.isConnected) {
        detach(el);
      }
    }

    for (const el of matched) {
      attach(el);
    }
  }

  const observer = new MutationObserver((records) => {
    if (destroyed || paused) return;

    let checkDetached = false;

    for (const record of records) {
      if (record.type === "attributes") {
        const target = record.target;
        if (target instanceof HTMLElement) {
          if (target.matches(selector) && target.isConnected) {
            attach(target);
          } else {
            detach(target);
          }
        }
        continue;
      }

      if (record.type === "childList") {
        for (const node of record.removedNodes) {
          if (isLensHostNode(node)) continue;
          if (node instanceof Element) {
            checkDetached = true;
          }
        }

        for (const node of record.addedNodes) {
          if (isLensHostNode(node)) continue;
          if (node instanceof HTMLElement && node.matches(selector)) {
            attach(node);
          }
          if (node instanceof Element) {
            const descendants = node.querySelectorAll(selector);
            for (const el of descendants) {
              if (el instanceof HTMLElement) {
                attach(el);
              }
            }
          }
        }
      }
    }

    if (checkDetached) {
      for (const el of Array.from(handles.keys())) {
        if (!el.isConnected || !rootNode.contains(el)) {
          detach(el);
        }
      }
    }
  });

  function startObserving(): void {
    if (destroyed || paused || observing) return;
    observer.observe(rootNode, observeOptions);
    observing = true;
  }

  function stopObserving(): void {
    if (!observing) return;
    observer.disconnect();
    observing = false;
  }

  const handleMediaChange = () => {
    if (destroyed) return;
    const nextPaused = isPausedByMedia();
    if (nextPaused === paused) return;
    paused = nextPaused;
    if (paused) {
      stopObserving();
      detachAll();
    } else {
      startObserving();
      sync();
    }
  };

  const mediaQueries = [reducedTransparencyQuery, forcedColorsQuery].filter(
    (mq): mq is MediaQueryList => mq !== null,
  );

  for (const mq of mediaQueries) {
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", handleMediaChange);
    } else if (typeof mq.addListener === "function") {
      mq.addListener(handleMediaChange);
    }
  }

  if (!paused) {
    startObserving();
    sync();
  }

  function destroy(): void {
    if (destroyed) return;
    destroyed = true;
    stopObserving();
    for (const mq of mediaQueries) {
      if (typeof mq.removeEventListener === "function") {
        mq.removeEventListener("change", handleMediaChange);
      } else if (typeof mq.removeListener === "function") {
        mq.removeListener(handleMediaChange);
      }
    }
    detachAll();
  }

  return {
    get activeCount() {
      return handles.size;
    },
    get paused() {
      return paused;
    },
    sync,
    destroy,
  };
}
