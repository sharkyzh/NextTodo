import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import indexHtml from "../../index.html?raw";
import rawLiquidGlassCss from "@/styles/liquid-glass.css?raw";
import {
  GLASSWORK_LENS_OPTIONS,
  GLASSWORK_LENS_TARGETS,
  LENS_DEFAULTS,
  ROUND_CORNER,
  cornerExponent,
  createGlassworkLensManager,
  isLensSupported,
  isWebKitEngine,
  liquidGlass,
  rimDisplacement,
  syncWebKitEngineAttribute,
  type LiquidGlassHandle,
  type LiquidGlassOptions,
} from "@/lib/glasswork";
import { LIQUID_GLASS_STORAGE_KEY, ThemeProvider } from "@/lib/theme";

const CHROME_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36";
const FIREFOX_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:137.0) Gecko/20100101 Firefox/137.0";
const SAFARI_MAC_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Safari/605.1.15";
const SAFARI_IOS_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1";
const CHROME_IOS_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/136.0.0.0 Mobile/15E148 Safari/604.1";
const ANDROID_CHROME_UA =
  "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Mobile Safari/537.36";

const REDUCED_TRANSPARENCY_QUERY = "(prefers-reduced-transparency: reduce)";
const FORCED_COLORS_QUERY = "(forced-colors: active)";

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function createMockMediaQuery(query: string, initialMatches: boolean) {
  let matches = initialMatches;
  const listeners = new Set<(event: MediaQueryListEvent) => void>();

  const mediaQuery = {
    get matches() {
      return matches;
    },
    media: query,
    onchange: null,
    addListener: (cb: (event: MediaQueryListEvent) => void) => {
      listeners.add(cb);
    },
    removeListener: (cb: (event: MediaQueryListEvent) => void) => {
      listeners.delete(cb);
    },
    addEventListener: (
      type: string,
      cb: EventListenerOrEventListenerObject,
    ) => {
      if (type === "change" && typeof cb === "function") {
        listeners.add(cb as (event: MediaQueryListEvent) => void);
      }
    },
    removeEventListener: (
      type: string,
      cb: EventListenerOrEventListenerObject,
    ) => {
      if (type === "change" && typeof cb === "function") {
        listeners.delete(cb as (event: MediaQueryListEvent) => void);
      }
    },
    dispatchEvent: () => false,
  } as unknown as MediaQueryList;

  return {
    mediaQuery,
    setMatches(next: boolean) {
      matches = next;
      const event = {
        matches: next,
        media: query,
      } as MediaQueryListEvent;
      for (const listener of Array.from(listeners)) {
        listener(event);
      }
    },
    listenerCount: () => listeners.size,
  };
}

function mockLensMediaQueries(initial: {
  reducedTransparency?: boolean;
  forcedColors?: boolean;
} = {}) {
  const reducedTransparency = createMockMediaQuery(
    REDUCED_TRANSPARENCY_QUERY,
    Boolean(initial.reducedTransparency),
  );
  const forcedColors = createMockMediaQuery(
    FORCED_COLORS_QUERY,
    Boolean(initial.forcedColors),
  );

  const originalMatchMedia = window.matchMedia;
  window.matchMedia = vi.fn((query: string) => {
    if (query === REDUCED_TRANSPARENCY_QUERY) {
      return reducedTransparency.mediaQuery;
    }
    if (query === FORCED_COLORS_QUERY) {
      return forcedColors.mediaQuery;
    }
    return originalMatchMedia(query);
  });

  return {
    setReducedTransparency: reducedTransparency.setMatches,
    setForcedColors: forcedColors.setMatches,
    reducedTransparencyListenerCount: reducedTransparency.listenerCount,
    forcedColorsListenerCount: forcedColors.listenerCount,
    restore() {
      window.matchMedia = originalMatchMedia;
    },
  };
}

function createFrameQueue() {
  let nextId = 1;
  const pending = new Map<number, FrameRequestCallback>();

  const rafSpy = vi
    .spyOn(window, "requestAnimationFrame")
    .mockImplementation((cb: FrameRequestCallback) => {
      const id = nextId++;
      pending.set(id, cb);
      return id;
    });

  const cafSpy = vi
    .spyOn(window, "cancelAnimationFrame")
    .mockImplementation((id: number) => {
      pending.delete(id);
    });

  return {
    rafSpy,
    cafSpy,
    pendingCount: () => pending.size,
    flushNext(timestamp = 16) {
      const batch = Array.from(pending.entries());
      pending.clear();
      for (const [, cb] of batch) {
        cb(timestamp);
      }
    },
    flushAll(maxSteps = 10) {
      for (let i = 0; i < maxSteps && pending.size > 0; i += 1) {
        this.flushNext(16 * (i + 1));
      }
    },
  };
}

function createMockCanvas2dContext(): CanvasRenderingContext2D {
  return {
    createImageData: (width: number, height: number) => ({
      width,
      height,
      data: new Uint8ClampedArray(width * height * 4),
    }),
    putImageData: vi.fn(),
  } as unknown as CanvasRenderingContext2D;
}

function setElementBox(el: HTMLElement, width: number, height: number): void {
  Object.defineProperty(el, "offsetWidth", { value: width, configurable: true });
  Object.defineProperty(el, "offsetHeight", { value: height, configurable: true });
}

describe("Glasswork lens math & engine utilities", () => {
  const originalCSS = globalThis.CSS;
  const originalCreateObjectURLDescriptor = Object.getOwnPropertyDescriptor(
    URL,
    "createObjectURL",
  );
  const originalRevokeObjectURLDescriptor = Object.getOwnPropertyDescriptor(
    URL,
    "revokeObjectURL",
  );
  const originalUserAgentDescriptor = Object.getOwnPropertyDescriptor(
    window.navigator,
    "userAgent",
  );
  const originalImageDecodeDescriptor = Object.getOwnPropertyDescriptor(
    Image.prototype,
    "decode",
  );

  function setupChromiumEnvironment(options?: {
    onToBlob?: (cb: BlobCallback) => void;
    onCreateObjectURL?: (blob: Blob | MediaSource, seq: number) => string;
  }) {
    Object.defineProperty(globalThis, "CSS", {
      value: { supports: vi.fn(() => true) },
      configurable: true,
      writable: true,
    });
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(CHROME_UA);

    const mockContext = createMockCanvas2dContext();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      mockContext,
    );

    const toBlobSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "toBlob")
      .mockImplementation((cb) => {
        if (options?.onToBlob) {
          options.onToBlob(cb);
          return;
        }
        cb(new Blob(["png"], { type: "image/png" }));
      });

    let urlSeq = 0;
    const createdUrls: string[] = [];
    const revokedUrls: string[] = [];

    const createObjectURLMock = vi.fn((blob: Blob | MediaSource) => {
      urlSeq += 1;
      const url = options?.onCreateObjectURL
        ? options.onCreateObjectURL(blob, urlSeq)
        : `blob:mock-lens-tile-${urlSeq}`;
      createdUrls.push(url);
      return url;
    });

    const revokeObjectURLMock = vi.fn((url: string) => {
      revokedUrls.push(url);
    });

    Object.defineProperty(URL, "createObjectURL", {
      value: createObjectURLMock,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      value: revokeObjectURLMock,
      configurable: true,
      writable: true,
    });

    return {
      toBlobSpy,
      createObjectURLMock,
      revokeObjectURLMock,
      createdUrls,
      revokedUrls,
    };
  }

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
    delete document.documentElement.dataset.engine;
    Object.defineProperty(globalThis, "CSS", {
      value: originalCSS,
      configurable: true,
      writable: true,
    });
    if (originalCreateObjectURLDescriptor) {
      Object.defineProperty(
        URL,
        "createObjectURL",
        originalCreateObjectURLDescriptor,
      );
    } else {
      delete (URL as unknown as Record<string, unknown>).createObjectURL;
    }
    if (originalRevokeObjectURLDescriptor) {
      Object.defineProperty(
        URL,
        "revokeObjectURL",
        originalRevokeObjectURLDescriptor,
      );
    } else {
      delete (URL as unknown as Record<string, unknown>).revokeObjectURL;
    }
    if (originalUserAgentDescriptor) {
      Object.defineProperty(
        window.navigator,
        "userAgent",
        originalUserAgentDescriptor,
      );
    } else {
      delete (window.navigator as unknown as Record<string, unknown>).userAgent;
    }
    if (originalImageDecodeDescriptor) {
      Object.defineProperty(
        Image.prototype,
        "decode",
        originalImageDecodeDescriptor,
      );
    } else {
      delete (Image.prototype as unknown as Record<string, unknown>).decode;
    }
  });

  it("parses CSS corner-shape into superellipse exponents via cornerExponent", () => {
    expect(cornerExponent("round")).toBe(ROUND_CORNER);
    expect(cornerExponent("")).toBe(ROUND_CORNER);
    expect(cornerExponent(null)).toBe(ROUND_CORNER);
    expect(cornerExponent(undefined)).toBe(ROUND_CORNER);
    expect(cornerExponent("squircle")).toBe(4);
    expect(cornerExponent("superellipse(1)")).toBe(2);
    expect(cornerExponent("superellipse(2)")).toBe(4);
    expect(cornerExponent("superellipse(0)")).toBe(1);
    expect(cornerExponent("superellipse( 1.5 )")).toBeCloseTo(2 ** 1.5, 6);
    expect(cornerExponent("superellipse(-1)")).toBe(ROUND_CORNER);
    expect(cornerExponent("bevel")).toBe(ROUND_CORNER);
  });

  it("computes inward rimDisplacement at edges and zero across the flat interior", () => {
    const geometry = { bezel: 40, radius: 16, corner: ROUND_CORNER, power: 2.6 };

    // Flat middle has zero displacement
    expect(rimDisplacement(100, 100, 200, 200, geometry)).toEqual([0, 0]);

    // Left and right outer edges bend inward with symmetric magnitude
    const [leftDx, leftDy] = rimDisplacement(0.5, 100, 200, 200, geometry);
    const [rightDx, rightDy] = rimDisplacement(199.5, 100, 200, 200, geometry);
    expect(leftDx).toBeGreaterThan(0.9);
    expect(leftDy).toBe(0);
    expect(rightDx).toBeCloseTo(-leftDx, 5);
    expect(rightDy).toBe(0);

    // Top and bottom outer edges bend vertically inward
    const [topDx, topDy] = rimDisplacement(100, 0.5, 200, 200, geometry);
    const [bottomDx, bottomDy] = rimDisplacement(100, 199.5, 200, 200, geometry);
    expect(topDx).toBe(0);
    expect(topDy).toBeGreaterThan(0.9);
    expect(bottomDx).toBe(0);
    expect(bottomDy).toBeCloseTo(-topDy, 5);

    // Opposite corners have symmetric opposite displacement vectors
    const [tlX, tlY] = rimDisplacement(6, 6, 200, 200, geometry);
    const [brX, brY] = rimDisplacement(194, 194, 200, 200, geometry);
    expect(tlX).toBeGreaterThan(0);
    expect(tlY).toBeGreaterThan(0);
    expect(brX).toBeCloseTo(-tlX, 5);
    expect(brY).toBeCloseTo(-tlY, 5);
  });

  it("detects Chromium backdrop-filter url() lens support accurately", () => {
    Object.defineProperty(globalThis, "CSS", {
      value: {
        supports: vi.fn(
          (prop: string, val: string) =>
            prop === "backdrop-filter" && val === "url(#a)",
        ),
      },
      configurable: true,
      writable: true,
    });

    expect(isLensSupported(CHROME_UA)).toBe(true);
    expect(isLensSupported(ANDROID_CHROME_UA)).toBe(true);
    expect(isLensSupported(FIREFOX_UA)).toBe(false);
    expect(isLensSupported(SAFARI_MAC_UA)).toBe(false);
    expect(isLensSupported(SAFARI_IOS_UA)).toBe(false);
    expect(isLensSupported(CHROME_IOS_UA)).toBe(false);

    Object.defineProperty(globalThis, "CSS", {
      value: { supports: vi.fn(() => false) },
      configurable: true,
      writable: true,
    });
    expect(isLensSupported(CHROME_UA)).toBe(false);
  });

  it("detects Safari & iOS WebKit browsers and syncs data-engine='webkit'", () => {
    expect(isWebKitEngine(SAFARI_MAC_UA)).toBe(true);
    expect(isWebKitEngine(SAFARI_IOS_UA)).toBe(true);
    expect(isWebKitEngine(CHROME_IOS_UA)).toBe(true);
    expect(isWebKitEngine(CHROME_UA)).toBe(false);
    expect(isWebKitEngine(ANDROID_CHROME_UA)).toBe(false);
    expect(isWebKitEngine(FIREFOX_UA)).toBe(false);

    const root = document.createElement("div");
    expect(syncWebKitEngineAttribute(root, SAFARI_IOS_UA)).toBe(true);
    expect(root.dataset.engine).toBe("webkit");

    expect(syncWebKitEngineAttribute(root, CHROME_UA)).toBe(false);
    expect(root.dataset.engine).toBeUndefined();
  });

  it("builds SVG filter hosts in Chromium and revokes every blob URL and SVG host on destroy()", async () => {
    const env = setupChromiumEnvironment();
    const frames = createFrameQueue();

    const el = document.createElement("div");
    setElementBox(el, 240, 120);
    document.body.append(el);

    const handle = liquidGlass(el, GLASSWORK_LENS_OPTIONS);
    expect(handle.supported).toBe(true);
    expect(LENS_DEFAULTS.property).toBe("--glass-lens");

    frames.flushNext();
    await flushMicrotasks();

    const lensProp = el.style.getPropertyValue("--glass-lens");
    expect(lensProp).toMatch(/^url\(#liquid-glass-lens-\d+\)$/);

    const hosts = document.body.querySelectorAll('svg[data-glasswork-lens="true"]');
    expect(hosts).toHaveLength(1);
    expect(hosts[0].querySelectorAll("feDisplacementMap")).toHaveLength(3);
    expect(env.createdUrls).toHaveLength(8);
    expect(env.revokedUrls).toHaveLength(0);

    handle.destroy();
    expect(el.style.getPropertyValue("--glass-lens")).toBe("");
    expect(
      document.body.querySelectorAll('svg[data-glasswork-lens="true"]'),
    ).toHaveLength(0);
    expect(frames.pendingCount()).toBe(0);
    expect(env.revokedUrls).toEqual(env.createdUrls);
  });

  it("revokes all 400 blob URLs across 50 distinct geometries, leaves 0 hosts/rAFs, and evicts LRU cache > 48 entries", async () => {
    const env = setupChromiumEnvironment();
    const frames = createFrameQueue();

    for (let i = 0; i < 50; i += 1) {
      const el = document.createElement("div");
      setElementBox(el, 64, 64);
      document.body.append(el);

      const handle = liquidGlass(el, {
        rim: 6,
        radius: 4,
        power: 1.5 + i * 0.05,
      });

      frames.flushNext();
      await flushMicrotasks();

      expect(el.style.getPropertyValue("--glass-lens")).toMatch(
        /^url\(#liquid-glass-lens-\d+\)$/,
      );
      expect(
        document.body.querySelectorAll('svg[data-glasswork-lens="true"]'),
      ).toHaveLength(1);

      handle.destroy();
      el.remove();
    }

    expect(
      document.body.querySelectorAll('svg[data-glasswork-lens="true"]'),
    ).toHaveLength(0);
    expect(frames.pendingCount()).toBe(0);
    expect(env.createdUrls).toHaveLength(400);
    expect(env.revokedUrls).toHaveLength(400);
    expect(new Set(env.revokedUrls)).toEqual(new Set(env.createdUrls));

    // Verify 48-entry LRU cache: geometry #49 hits cache (0 toBlob calls), geometry #0 was evicted (8 toBlob calls)
    env.toBlobSpy.mockClear();

    const cachedEl = document.createElement("div");
    setElementBox(cachedEl, 64, 64);
    document.body.append(cachedEl);
    const cachedHandle = liquidGlass(cachedEl, {
      rim: 6,
      radius: 4,
      power: 1.5 + 49 * 0.05,
    });
    frames.flushNext();
    await flushMicrotasks();
    expect(env.toBlobSpy).toHaveBeenCalledTimes(0);
    expect(env.createdUrls).toHaveLength(408);
    cachedHandle.destroy();
    cachedEl.remove();
    expect(env.revokedUrls).toHaveLength(408);

    const evictedEl = document.createElement("div");
    setElementBox(evictedEl, 64, 64);
    document.body.append(evictedEl);
    const evictedHandle = liquidGlass(evictedEl, {
      rim: 6,
      radius: 4,
      power: 1.5,
    });
    frames.flushNext();
    await flushMicrotasks();
    expect(env.toBlobSpy).toHaveBeenCalledTimes(8);
    expect(env.createdUrls).toHaveLength(416);
    evictedHandle.destroy();
    evictedEl.remove();

    expect(
      document.body.querySelectorAll('svg[data-glasswork-lens="true"]'),
    ).toHaveLength(0);
    expect(frames.pendingCount()).toBe(0);
    expect(env.revokedUrls).toHaveLength(env.createdUrls.length);
  });

  it("revokes created object URLs when destroyed mid-async decode or when decode rejects", async () => {
    const env = setupChromiumEnvironment();
    const frames = createFrameQueue();

    const pendingDecodes: Array<{
      resolve: () => void;
      reject: (err: Error) => void;
    }> = [];

    Object.defineProperty(Image.prototype, "decode", {
      value: vi.fn(
        () =>
          new Promise<void>((resolve, reject) => {
            pendingDecodes.push({ resolve, reject });
          }),
      ),
      configurable: true,
      writable: true,
    });

    // Case 1: destroy() called after URL.createObjectURL created 8 URLs while decode() is pending
    const el1 = document.createElement("div");
    setElementBox(el1, 180, 90);
    document.body.append(el1);
    const handle1 = liquidGlass(el1, { rim: 8, radius: 6, power: 2.11 });

    frames.flushNext();
    await flushMicrotasks();

    expect(env.createdUrls).toHaveLength(8);
    expect(pendingDecodes).toHaveLength(8);
    expect(el1.style.getPropertyValue("--glass-lens")).toBe("");

    // Case 1a: destroy() revokes all 8 URLs IMMEDIATELY while decode() is still pending
    handle1.destroy();
    expect(env.revokedUrls).toHaveLength(8);
    expect(new Set(env.revokedUrls)).toEqual(new Set(env.createdUrls));

    for (const d of pendingDecodes.splice(0)) {
      d.resolve();
    }
    await flushMicrotasks();

    expect(el1.style.getPropertyValue("--glass-lens")).toBe("");
    expect(
      document.body.querySelectorAll('svg[data-glasswork-lens="true"]'),
    ).toHaveLength(0);
    expect(env.revokedUrls).toHaveLength(8);

    // Case 1b: update({ enabled: false }) revokes all 8 URLs IMMEDIATELY while decode() is still pending
    const elDisable = document.createElement("div");
    setElementBox(elDisable, 180, 90);
    document.body.append(elDisable);
    const handleDisable = liquidGlass(elDisable, { rim: 8, radius: 6, power: 2.15 });

    frames.flushNext();
    await flushMicrotasks();

    expect(env.createdUrls).toHaveLength(16);
    expect(pendingDecodes).toHaveLength(8);

    handleDisable.update({ enabled: false });
    expect(env.revokedUrls).toHaveLength(16);
    expect(new Set(env.revokedUrls)).toEqual(new Set(env.createdUrls));

    for (const d of pendingDecodes.splice(0)) {
      d.resolve();
    }
    await flushMicrotasks();

    expect(elDisable.style.getPropertyValue("--glass-lens")).toBe("");
    expect(
      document.body.querySelectorAll('svg[data-glasswork-lens="true"]'),
    ).toHaveLength(0);
    expect(env.revokedUrls).toHaveLength(16);
    handleDisable.destroy();

    // Case 2: decode() rejects midway -> all 8 URLs created for this attempt are revoked immediately
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on("unhandledRejection", onUnhandled);
    try {
      const el2 = document.createElement("div");
      setElementBox(el2, 180, 90);
      document.body.append(el2);
      const handle2 = liquidGlass(el2, { rim: 8, radius: 6, power: 2.22 });

      frames.flushNext();
      await flushMicrotasks();

      expect(env.createdUrls).toHaveLength(24);
      expect(pendingDecodes).toHaveLength(8);
      pendingDecodes[0].reject(new Error("decode failed"));
      for (const d of pendingDecodes.splice(1)) {
        d.resolve();
      }
      pendingDecodes.length = 0;

      await flushMicrotasks();
      expect(unhandled).toHaveLength(0);
      expect(el2.style.getPropertyValue("--glass-lens")).toBe("");
      expect(
        document.body.querySelectorAll('svg[data-glasswork-lens="true"]'),
      ).toHaveLength(0);
      expect(env.revokedUrls).toHaveLength(24);
      handle2.destroy();
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });

  it("discards stale-geometry tiles when element height changes 140 -> 70px mid-decode before next fit()", async () => {
    const env = setupChromiumEnvironment();
    const frames = createFrameQueue();

    const pendingDecodes: Array<() => void> = [];
    Object.defineProperty(Image.prototype, "decode", {
      value: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            pendingDecodes.push(resolve);
          }),
      ),
      configurable: true,
      writable: true,
    });

    const el = document.createElement("div");
    setElementBox(el, 240, 140);
    document.body.append(el);

    const handle = liquidGlass(el, { rim: 40, radius: 12, power: 2.71 });
    frames.flushNext();
    await flushMicrotasks();

    expect(pendingDecodes).toHaveLength(8);
    expect(env.createdUrls).toHaveLength(8);

    // Shrink height 140 -> 70px while 40px-bezel tiles are still decoding, before any new fit() runs
    setElementBox(el, 240, 70);
    for (const resolve of pendingDecodes.splice(0)) {
      resolve();
    }
    await flushMicrotasks();

    // Must NOT install the stale 40px-bezel tiles into a 70px filter; revokes stale URLs and reschedules
    expect(el.style.getPropertyValue("--glass-lens")).toBe("");
    expect(
      document.body.querySelectorAll('svg[data-glasswork-lens="true"]'),
    ).toHaveLength(0);
    expect(env.revokedUrls).toHaveLength(8);

    // Flush the rescheduled fit() for the live 70px geometry (bezel = round(70 / 3.5) = 20)
    frames.flushNext();
    await flushMicrotasks();
    expect(pendingDecodes).toHaveLength(8);
    for (const resolve of pendingDecodes.splice(0)) {
      resolve();
    }
    await flushMicrotasks();

    const filter = document.body.querySelector(
      'svg[data-glasswork-lens="true"] filter',
    );
    expect(filter).not.toBeNull();
    expect(filter?.getAttribute("height")).toBe("70");
    // Top-left corner tile width equals max(radius=12, bezel=20) = 20 (NOT stale 40)
    const cornerTile = filter?.querySelector('feImage[result="t0"]');
    expect(cornerTile?.getAttribute("width")).toBe("20");
    expect(handle.bezel).toBe(20);

    handle.destroy();
    expect(env.revokedUrls).toHaveLength(env.createdUrls.length);
  });

  it("does not cache empty canvas toDataURL ('data:,') results and recovers on refresh()", async () => {
    const env = setupChromiumEnvironment();
    const frames = createFrameQueue();

    let emptyMode = true;
    const toBlobSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "toBlob")
      .mockImplementation((callback: BlobCallback) => {
        if (emptyMode) {
          callback(null);
          return;
        }
        callback(new Blob(["png-ok"], { type: "image/png" }));
      });
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockImplementation(() =>
      emptyMode ? "data:," : "data:image/png;base64,AAAA",
    );

    const el = document.createElement("div");
    setElementBox(el, 220, 120);
    document.body.append(el);

    const handle = liquidGlass(el, { rim: 18, radius: 10, power: 2.77 });
    frames.flushNext();
    await flushMicrotasks();

    const firstAttemptCalls = toBlobSpy.mock.calls.length;
    expect(firstAttemptCalls).toBe(8);
    expect(el.style.getPropertyValue("--glass-lens")).toBe("");
    expect(
      document.body.querySelectorAll('svg[data-glasswork-lens="true"]'),
    ).toHaveLength(0);

    // Encoder recovers -> refresh() must re-encode and mount the lens
    emptyMode = false;
    handle.refresh();
    frames.flushNext();
    await flushMicrotasks();

    expect(toBlobSpy.mock.calls.length).toBeGreaterThan(firstAttemptCalls);
    expect(el.style.getPropertyValue("--glass-lens")).toMatch(
      /^url\(#liquid-glass-lens-\d+\)$/,
    );
    expect(
      document.body.querySelectorAll('svg[data-glasswork-lens="true"]'),
    ).toHaveLength(1);

    handle.destroy();
    expect(env.revokedUrls).toHaveLength(env.createdUrls.length);
  });

  it("revokes replaced filter URLs after 2-rAF swap and immediately disposes pending old filters on destroy()", async () => {
    const env = setupChromiumEnvironment();
    const frames = createFrameQueue();
    let now = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => now);

    const el = document.createElement("div");
    setElementBox(el, 240, 140);
    document.body.append(el);

    const handle = liquidGlass(el, { rim: 40, radius: 12, power: 2.33 });
    frames.flushNext();
    await flushMicrotasks();

    const firstLens = el.style.getPropertyValue("--glass-lens");
    expect(firstLens).toMatch(/^url\(#liquid-glass-lens-\d+\)$/);
    expect(env.createdUrls).toHaveLength(8);
    expect(env.revokedUrls).toHaveLength(0);
    expect(
      document.body.querySelectorAll('svg[data-glasswork-lens="true"]'),
    ).toHaveLength(1);

    // Resize past settle window -> swaps to SVG #2 and schedules 2-rAF disposal of SVG #1
    now += 250;
    setElementBox(el, 240, 70);
    handle.refresh();
    frames.flushNext();
    await flushMicrotasks();

    const secondLens = el.style.getPropertyValue("--glass-lens");
    expect(secondLens).not.toBe(firstLens);
    expect(env.createdUrls).toHaveLength(16);
    expect(env.revokedUrls).toHaveLength(0);
    expect(
      document.body.querySelectorAll('svg[data-glasswork-lens="true"]'),
    ).toHaveLength(2);
    expect(frames.pendingCount()).toBe(1);

    // 1st rAF (outer) schedules 2nd rAF (inner) -> old SVG still alive
    frames.flushNext();
    expect(
      document.body.querySelectorAll('svg[data-glasswork-lens="true"]'),
    ).toHaveLength(2);
    expect(env.revokedUrls).toHaveLength(0);
    expect(frames.pendingCount()).toBe(1);

    // 2nd rAF (inner) removes old SVG #1 and revokes its 8 URLs
    frames.flushNext();
    expect(
      document.body.querySelectorAll('svg[data-glasswork-lens="true"]'),
    ).toHaveLength(1);
    expect(env.revokedUrls).toHaveLength(8);
    expect(frames.pendingCount()).toBe(0);

    // Swap again to SVG #3, then destroy() BEFORE the 2 rAFs fire
    now += 250;
    setElementBox(el, 240, 180);
    handle.refresh();
    frames.flushNext();
    await flushMicrotasks();

    expect(env.createdUrls).toHaveLength(24);
    expect(
      document.body.querySelectorAll('svg[data-glasswork-lens="true"]'),
    ).toHaveLength(2);
    expect(frames.pendingCount()).toBe(1);

    handle.destroy();
    expect(
      document.body.querySelectorAll('svg[data-glasswork-lens="true"]'),
    ).toHaveLength(0);
    expect(frames.pendingCount()).toBe(0);
    expect(env.revokedUrls).toHaveLength(24);
    expect(new Set(env.revokedUrls)).toEqual(new Set(env.createdUrls));
  });

  it("prevents 140->70->140px async race and synchronous update({ enabled: false }) race from applying stale lenses", async () => {
    let deferBlobs = false;
    const deferredBlobCallbacks: BlobCallback[] = [];

    const env = setupChromiumEnvironment({
      onToBlob: (cb) => {
        if (deferBlobs) {
          deferredBlobCallbacks.push(cb);
          return;
        }
        cb(new Blob(["png"], { type: "image/png" }));
      },
    });
    const frames = createFrameQueue();
    let now = 2000;
    vi.spyOn(performance, "now").mockImplementation(() => now);

    // Race A: 140 -> 70 (in-flight) -> 140px returns to current.key and invalidates the 70px build
    const el1 = document.createElement("div");
    setElementBox(el1, 240, 140);
    document.body.append(el1);

    const handle1 = liquidGlass(el1, { rim: 40, radius: 10, power: 2.44 });
    frames.flushNext();
    await flushMicrotasks();

    const lens140 = el1.style.getPropertyValue("--glass-lens");
    expect(lens140).toMatch(/^url\(#liquid-glass-lens-\d+\)$/);
    expect(
      document.body.querySelector("svg[data-glasswork-lens='true'] filter"),
    ).toHaveAttribute("height", "140");

    // Trigger 70px async build and pause it in toBlob
    now += 250;
    deferBlobs = true;
    setElementBox(el1, 240, 70);
    handle1.refresh();
    frames.flushNext();
    expect(deferredBlobCallbacks).toHaveLength(8);

    // Return to 140px while 70px build is still in-flight
    setElementBox(el1, 240, 140);
    handle1.refresh();
    frames.flushNext();
    expect(el1.style.getPropertyValue("--glass-lens")).toBe(lens140);
    expect(
      document.body.querySelector("svg[data-glasswork-lens='true'] filter"),
    ).toHaveAttribute("height", "140");

    // Now resolve the stale 70px build -> must NOT overwrite the 140px filter
    deferBlobs = false;
    for (const cb of deferredBlobCallbacks.splice(0)) {
      cb(new Blob(["png"], { type: "image/png" }));
    }
    await flushMicrotasks();
    frames.flushAll();

    expect(el1.style.getPropertyValue("--glass-lens")).toBe(lens140);
    const hostsAfterRaceA = document.body.querySelectorAll(
      'svg[data-glasswork-lens="true"]',
    );
    expect(hostsAfterRaceA).toHaveLength(1);
    expect(hostsAfterRaceA[0].querySelector("filter")).toHaveAttribute(
      "height",
      "140",
    );
    handle1.destroy();
    el1.remove();
    expect(env.revokedUrls).toHaveLength(env.createdUrls.length);

    // Race B: update({ enabled: false }) clears synchronously and cancels in-flight async decode
    const pendingDecodes: Array<() => void> = [];
    Object.defineProperty(Image.prototype, "decode", {
      value: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            pendingDecodes.push(resolve);
          }),
      ),
      configurable: true,
      writable: true,
    });

    const el2 = document.createElement("div");
    setElementBox(el2, 220, 110);
    document.body.append(el2);

    const handle2 = liquidGlass(el2, { rim: 24, radius: 10, power: 2.55 });
    frames.flushNext();
    await flushMicrotasks();
    expect(pendingDecodes).toHaveLength(8);

    // Synchronously disable without advancing any rAF
    handle2.update({ enabled: false });
    expect(el2.style.getPropertyValue("--glass-lens")).toBe("");
    expect(
      document.body.querySelectorAll('svg[data-glasswork-lens="true"]'),
    ).toHaveLength(0);
    expect(frames.pendingCount()).toBe(0);

    // Finish the in-flight decode -> must stay disabled and revoke the 8 created URLs
    for (const resolve of pendingDecodes.splice(0)) {
      resolve();
    }
    await flushMicrotasks();
    frames.flushAll();

    expect(el2.style.getPropertyValue("--glass-lens")).toBe("");
    expect(
      document.body.querySelectorAll('svg[data-glasswork-lens="true"]'),
    ).toHaveLength(0);
    expect(env.revokedUrls).toHaveLength(env.createdUrls.length);

    handle2.destroy();
  });

  it("does not poison tileCache or cause unhandled rejections when toBlob or createObjectURL throws, and recovers on refresh()", async () => {
    let failToBlob = true;
    let failCreateObjectUrlOnSeq = -1;

    const env = setupChromiumEnvironment({
      onToBlob: (cb) => {
        if (failToBlob) {
          throw new Error("simulated toBlob failure");
        }
        cb(new Blob(["png"], { type: "image/png" }));
      },
      onCreateObjectURL: (_blob, seq) => {
        if (seq === failCreateObjectUrlOnSeq) {
          throw new Error("simulated createObjectURL failure");
        }
        return `blob:retry-lens-tile-${seq}`;
      },
    });
    const frames = createFrameQueue();

    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on("unhandledRejection", onUnhandled);

    try {
      // Subcase A: toBlob throws on first attempt, cache is not poisoned, refresh() succeeds
      const elA = document.createElement("div");
      setElementBox(elA, 160, 80);
      document.body.append(elA);

      const handleA = liquidGlass(elA, { rim: 10, radius: 6, power: 3.123 });
      frames.flushNext();
      await flushMicrotasks();

      expect(unhandled).toHaveLength(0);
      expect(elA.style.getPropertyValue("--glass-lens")).toBe("");
      expect(
        document.body.querySelectorAll('svg[data-glasswork-lens="true"]'),
      ).toHaveLength(0);

      failToBlob = false;
      handleA.refresh();
      frames.flushNext();
      await flushMicrotasks();

      expect(unhandled).toHaveLength(0);
      expect(elA.style.getPropertyValue("--glass-lens")).toMatch(
        /^url\(#liquid-glass-lens-\d+\)$/,
      );
      expect(
        document.body.querySelectorAll('svg[data-glasswork-lens="true"]'),
      ).toHaveLength(1);
      handleA.destroy();
      elA.remove();
      expect(env.revokedUrls).toHaveLength(env.createdUrls.length);

      // Subcase B: createObjectURL throws on the 4th tile -> first 3 URLs revoked, refresh() succeeds
      const createdBeforeB = env.createdUrls.length;
      const revokedBeforeB = env.revokedUrls.length;
      failCreateObjectUrlOnSeq = createdBeforeB + 4;

      const elB = document.createElement("div");
      setElementBox(elB, 160, 80);
      document.body.append(elB);

      const handleB = liquidGlass(elB, { rim: 10, radius: 6, power: 3.456 });
      frames.flushNext();
      await flushMicrotasks();

      expect(unhandled).toHaveLength(0);
      expect(elB.style.getPropertyValue("--glass-lens")).toBe("");
      expect(
        document.body.querySelectorAll('svg[data-glasswork-lens="true"]'),
      ).toHaveLength(0);
      expect(env.createdUrls.length - createdBeforeB).toBe(3);
      expect(env.revokedUrls.length - revokedBeforeB).toBe(3);

      failCreateObjectUrlOnSeq = -1;
      handleB.refresh();
      frames.flushNext();
      await flushMicrotasks();

      expect(unhandled).toHaveLength(0);
      expect(elB.style.getPropertyValue("--glass-lens")).toMatch(
        /^url\(#liquid-glass-lens-\d+\)$/,
      );
      expect(
        document.body.querySelectorAll('svg[data-glasswork-lens="true"]'),
      ).toHaveLength(1);

      handleB.destroy();
      elB.remove();
      expect(env.revokedUrls).toHaveLength(env.createdUrls.length);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });

  it("attaches --glass-lens to Tier 2 dialog-content and blocks CSS inheritance onto a nested Tier 3 composer", async () => {
    const env = setupChromiumEnvironment();
    const frames = createFrameQueue();

    const normalizedCss = rawLiquidGlassCss.replace(/\r\n/g, "\n");
    const coreRuleStart = normalizedCss.indexOf(
      ':root[data-liquid-glass] aside[data-sidebar-surface="desktop"],',
    );
    expect(coreRuleStart).toBeGreaterThanOrEqual(0);
    const coreBraceStart = normalizedCss.indexOf("{", coreRuleStart);
    const coreBraceEnd = normalizedCss.indexOf("}", coreBraceStart);
    const coreSelector = normalizedCss.slice(coreRuleStart, coreBraceStart).trim();
    const coreBody = normalizedCss.slice(coreBraceStart + 1, coreBraceEnd);
    expect(coreBody).toContain("--glass-lens: initial;");

    const styleEl = document.createElement("style");
    styleEl.textContent = `${coreSelector} { --glass-lens: initial; }`;
    document.head.append(styleEl);
    document.documentElement.setAttribute("data-liquid-glass", "");

    const container = document.createElement("div");
    const dialog = document.createElement("div");
    dialog.setAttribute("data-slot", "dialog-content");
    setElementBox(dialog, 420, 260);

    const plainChild = document.createElement("div");
    const nestedComposer = document.createElement("form");
    nestedComposer.setAttribute("data-glass-surface", "composer");
    setElementBox(nestedComposer, 360, 64);

    dialog.append(plainChild, nestedComposer);
    container.append(dialog);
    document.body.append(container);

    try {
      const manager = createGlassworkLensManager({ root: container });
      frames.flushNext();
      await flushMicrotasks();

      const dialogLens = dialog.style.getPropertyValue("--glass-lens");
      expect(manager.activeCount).toBe(1);
      expect(dialogLens).toMatch(/^url\(#liquid-glass-lens-\d+\)$/);
      // Verify the actual selector list from liquid-glass.css matches nestedComposer (blocking
      // inherited --glass-lens from dialog-content via `--glass-lens: initial;`) and not plainChild.
      expect(dialog.matches(coreSelector)).toBe(true);
      expect(nestedComposer.matches(coreSelector)).toBe(true);
      expect(plainChild.matches(coreSelector)).toBe(false);
      expect(nestedComposer.style.getPropertyValue("--glass-lens")).toBe("");
      expect(
        getComputedStyle(nestedComposer).getPropertyValue("--glass-lens").trim(),
      ).toMatch(/^(|initial)$/);
      expect(
        document.body.querySelectorAll('svg[data-glasswork-lens="true"]'),
      ).toHaveLength(1);

      manager.destroy();
      expect(dialog.style.getPropertyValue("--glass-lens")).toBe("");
      expect(
        document.body.querySelectorAll('svg[data-glasswork-lens="true"]'),
      ).toHaveLength(0);
      expect(env.revokedUrls).toHaveLength(env.createdUrls.length);
    } finally {
      styleEl.remove();
      document.documentElement.removeAttribute("data-liquid-glass");
    }
  });

  it("reserves lenses for floating surfaces, tracks portals and drag overlays, and respects reduced transparency", async () => {
    const media = mockLensMediaQueries({
      reducedTransparency: false,
      forcedColors: false,
    });
    const attached = new Map<
      HTMLElement,
      { destroy: ReturnType<typeof vi.fn>; options?: LiquidGlassOptions }
    >();
    const createLens = vi.fn(
      (el: HTMLElement, options?: LiquidGlassOptions): LiquidGlassHandle => {
        const destroy = vi.fn(() => {
          el.style.removeProperty("--glass-lens");
        });
        el.style.setProperty("--glass-lens", "url(#mock-lens)");
        attached.set(el, { destroy, options });
        return {
          supported: true,
          bezel: 20,
          update: vi.fn(),
          refresh: vi.fn(),
          destroy,
        };
      },
    );

    const container = document.createElement("div");
    document.body.append(container);

    const menu = document.createElement("div");
    menu.setAttribute("data-slot", "dropdown-menu-content");
    const sidebar = document.createElement("aside");
    sidebar.setAttribute("data-sidebar-surface", "desktop");
    const header = document.createElement("header");
    header.setAttribute("data-glass-surface", "header");
    const settingsNav = document.createElement("nav");
    settingsNav.setAttribute("data-glass-surface", "settings-nav");
    const taskRow = document.createElement("div");
    taskRow.setAttribute("data-glass-surface", "task-row");
    const kanbanCard = document.createElement("div");
    kanbanCard.setAttribute("data-glass-surface", "kanban-card");
    const kanbanColumn = document.createElement("section");
    kanbanColumn.setAttribute("data-glass-surface", "kanban-column");
    const composer = document.createElement("form");
    composer.setAttribute("data-glass-surface", "composer");
    const tooltip = document.createElement("div");
    tooltip.setAttribute("data-slot", "tooltip-content");

    container.append(
      menu,
      sidebar,
      header,
      settingsNav,
      taskRow,
      kanbanCard,
      kanbanColumn,
      composer,
      tooltip,
    );

    expect(GLASSWORK_LENS_TARGETS).toHaveLength(10);

    const manager = createGlassworkLensManager({
      root: container,
      createLens,
    });

    expect(manager.activeCount).toBe(1);
    expect(attached.get(menu)?.options).toEqual(GLASSWORK_LENS_OPTIONS);
    expect(attached.has(sidebar)).toBe(false);
    expect(attached.has(header)).toBe(false);
    expect(attached.has(settingsNav)).toBe(false);
    expect(attached.has(taskRow)).toBe(false);
    expect(attached.has(kanbanCard)).toBe(false);
    expect(attached.has(kanbanColumn)).toBe(false);
    expect(attached.has(composer)).toBe(false);
    expect(attached.has(tooltip)).toBe(false);

    // Dynamically mount a portaled dialog and styled Sonner toast
    const portal = document.createElement("div");
    const dialog = document.createElement("div");
    dialog.setAttribute("data-slot", "dialog-content");
    const toast = document.createElement("li");
    toast.setAttribute("data-sonner-toast", "");
    toast.setAttribute("data-styled", "true");
    portal.append(dialog, toast);
    container.append(portal);

    await flushMicrotasks();
    expect(manager.activeCount).toBe(3);
    expect(attached.has(dialog)).toBe(true);
    expect(attached.has(toast)).toBe(true);

    // Toggle data-drag-overlay="true" on kanban-card -> attaches lens, then detaches on removal
    kanbanCard.setAttribute("data-drag-overlay", "true");
    await flushMicrotasks();
    expect(manager.activeCount).toBe(4);
    expect(attached.has(kanbanCard)).toBe(true);

    kanbanCard.removeAttribute("data-drag-overlay");
    await flushMicrotasks();
    expect(manager.activeCount).toBe(3);
    expect(attached.get(kanbanCard)?.destroy).toHaveBeenCalledTimes(1);

    // Unmount portal -> dialog and toast lenses are destroyed
    portal.remove();
    await flushMicrotasks();
    expect(manager.activeCount).toBe(1);
    expect(attached.get(dialog)?.destroy).toHaveBeenCalledTimes(1);
    expect(attached.get(toast)?.destroy).toHaveBeenCalledTimes(1);

    // Enabling prefers-reduced-transparency immediately destroys all active lenses
    media.setReducedTransparency(true);
    expect(manager.paused).toBe(true);
    expect(manager.activeCount).toBe(0);
    expect(menu.style.getPropertyValue("--glass-lens")).toBe("");

    // New portals while reduced-transparency is active do NOT attach lenses
    const pausedDialog = document.createElement("div");
    pausedDialog.setAttribute("data-slot", "popover-content");
    container.append(pausedDialog);
    await flushMicrotasks();
    expect(manager.activeCount).toBe(0);

    // Turning prefers-reduced-transparency off re-attaches to all current surfaces
    media.setReducedTransparency(false);
    expect(manager.paused).toBe(false);
    expect(manager.activeCount).toBe(2);

    // Destroying the manager cleans up every lens and unsubscribes both media listeners
    manager.destroy();
    expect(manager.activeCount).toBe(0);
    expect(media.reducedTransparencyListenerCount()).toBe(0);
    expect(media.forcedColorsListenerCount()).toBe(0);
    expect(menu.style.getPropertyValue("--glass-lens")).toBe("");
    expect(pausedDialog.style.getPropertyValue("--glass-lens")).toBe("");

    media.restore();
  });

  it("starts paused without attaching lenses when prefers-reduced-transparency is already active", () => {
    const media = mockLensMediaQueries({ reducedTransparency: true });
    const createLens = vi.fn();

    const container = document.createElement("div");
    const menu = document.createElement("div");
    menu.setAttribute("data-slot", "dropdown-menu-content");
    container.append(menu);
    document.body.append(container);

    const manager = createGlassworkLensManager({
      root: container,
      createLens,
    });

    expect(manager.paused).toBe(true);
    expect(manager.activeCount).toBe(0);
    expect(createLens).not.toHaveBeenCalled();

    manager.destroy();
    expect(media.reducedTransparencyListenerCount()).toBe(0);
    expect(media.forcedColorsListenerCount()).toBe(0);
    media.restore();
  });

  it("pauses and disconnects MutationObserver when forced-colors: active is set at startup or toggled dynamically", async () => {
    const media = mockLensMediaQueries({
      reducedTransparency: false,
      forcedColors: true,
    });
    const observeSpy = vi.spyOn(MutationObserver.prototype, "observe");
    const disconnectSpy = vi.spyOn(MutationObserver.prototype, "disconnect");

    const createLens = vi.fn(
      (el: HTMLElement): LiquidGlassHandle => {
        el.style.setProperty("--glass-lens", "url(#forced-colors-mock)");
        return {
          supported: true,
          bezel: 20,
          update: vi.fn(),
          refresh: vi.fn(),
          destroy: vi.fn(() => {
            el.style.removeProperty("--glass-lens");
          }),
        };
      },
    );

    const container = document.createElement("div");
    const menu = document.createElement("div");
    menu.setAttribute("data-slot", "dropdown-menu-content");
    container.append(menu);
    document.body.append(container);

    // 1. Startup with forced-colors: active -> paused, no lenses, MutationObserver not observing
    const manager = createGlassworkLensManager({
      root: container,
      createLens,
    });
    expect(manager.paused).toBe(true);
    expect(manager.activeCount).toBe(0);
    expect(createLens).not.toHaveBeenCalled();
    expect(observeSpy).not.toHaveBeenCalled();

    // 2. Turn forced-colors off -> starts observing and attaches lenses
    media.setForcedColors(false);
    expect(manager.paused).toBe(false);
    expect(observeSpy).toHaveBeenCalledTimes(1);
    expect(manager.activeCount).toBe(1);
    expect(menu.style.getPropertyValue("--glass-lens")).toBe(
      "url(#forced-colors-mock)",
    );

    // 3. Toggle forced-colors back on -> disconnects MutationObserver & destroys all lenses
    media.setForcedColors(true);
    expect(manager.paused).toBe(true);
    expect(disconnectSpy).toHaveBeenCalledTimes(1);
    expect(manager.activeCount).toBe(0);
    expect(menu.style.getPropertyValue("--glass-lens")).toBe("");

    // Portals added while paused do not attach
    const dialog = document.createElement("div");
    dialog.setAttribute("data-slot", "dialog-content");
    container.append(dialog);
    await flushMicrotasks();
    expect(manager.activeCount).toBe(0);

    // 4. Both forced-colors AND reduced-transparency active -> stays paused until BOTH are false
    media.setReducedTransparency(true);
    media.setForcedColors(false);
    expect(manager.paused).toBe(true);
    expect(manager.activeCount).toBe(0);
    expect(observeSpy).toHaveBeenCalledTimes(1);

    media.setReducedTransparency(false);
    expect(manager.paused).toBe(false);
    expect(observeSpy).toHaveBeenCalledTimes(2);
    expect(manager.activeCount).toBe(2);

    manager.destroy();
    expect(manager.activeCount).toBe(0);
    expect(disconnectSpy).toHaveBeenCalledTimes(2);
    expect(media.reducedTransparencyListenerCount()).toBe(0);
    expect(media.forcedColorsListenerCount()).toBe(0);
    media.restore();
  });

  it("includes anti-flash WebKit detection in index.html and cleans up lenses & blob URLs on ThemeProvider unmount", async () => {
    expect(indexHtml).toContain("AppleWebKit");
    expect(indexHtml).toContain('root.dataset.engine = "webkit"');

    const env = setupChromiumEnvironment();
    const frames = createFrameQueue();

    window.localStorage.setItem(LIQUID_GLASS_STORAGE_KEY, "true");
    const menu = document.createElement("div");
    menu.setAttribute("data-slot", "dropdown-menu-content");
    setElementBox(menu, 320, 64);
    document.body.append(menu);

    const { unmount } = render(
      <ThemeProvider>
        <div />
      </ThemeProvider>,
    );

    frames.flushNext();
    await flushMicrotasks();
    expect(document.documentElement.dataset.engine).toBeUndefined();
    expect(menu.style.getPropertyValue("--glass-lens")).toMatch(
      /^url\(#liquid-glass-lens-\d+\)$/,
    );
    expect(
      document.body.querySelectorAll('svg[data-glasswork-lens="true"]'),
    ).toHaveLength(1);
    expect(env.createdUrls).toHaveLength(8);

    unmount();
    expect(menu.style.getPropertyValue("--glass-lens")).toBe("");
    expect(
      document.body.querySelectorAll('svg[data-glasswork-lens="true"]'),
    ).toHaveLength(0);
    expect(frames.pendingCount()).toBe(0);
    expect(env.revokedUrls).toEqual(env.createdUrls);
  });

  it("does not leak an own navigator.userAgent property across tests", () => {
    expect(Object.prototype.hasOwnProperty.call(window.navigator, "userAgent")).toBe(
      Boolean(originalUserAgentDescriptor),
    );
  });
});
