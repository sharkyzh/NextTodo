/*!
 * Local TypeScript port of Glasswork's rim lens (https://github.com/kubai087/glasswork/blob/main/lens.js).
 *
 * MIT License
 *
 * Copyright (c) 2026 Kubai087
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

/*
 * The backdrop behind a surface's rim bends inward like the edge of a thick
 * glass slab and splits slightly into RGB channels there. An SVG displacement
 * map drives the bend through `backdrop-filter: url(#...)`, which only
 * Chromium renders; other engines gracefully keep pure CSS Glasswork material.
 */

export interface LiquidGlassOptions {
  /** Maximum rim width in CSS pixels (clamped to min(w, h) / 3.5). */
  rim?: number;
  /** How far inward the very edge samples the scene, in rim widths. */
  edge?: number;
  /** Falloff exponent across the rim: (1 - d / rim) ^ power. */
  power?: number;
  /** RGB chromatic dispersion split; 0 disables multi-channel splitting. */
  dispersion?: number;
  /** Explicit corner radius in CSS pixels, or null to read computed border-radius. */
  radius?: number | null;
  /** Explicit superellipse exponent, or null to read computed corner-shape. */
  corner?: number | null;
  /** Enables or disables the lens without destroying the handle. */
  enabled?: boolean;
  /** CSS custom property receiving `url(#...)`. */
  property?: string;
}

export interface ResolvedLiquidGlassOptions {
  rim: number;
  edge: number;
  power: number;
  dispersion: number;
  radius: number | null;
  corner: number | null;
  enabled: boolean;
  property: string;
}

export interface RimDisplacementGeometry {
  bezel: number;
  radius: number;
  corner?: number;
  power?: number;
}

export interface LiquidGlassHandle {
  readonly supported: boolean;
  bezel: number;
  update: (next?: LiquidGlassOptions) => void;
  refresh: () => void;
  destroy: () => void;
}

interface TileBitmap {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

type EncodedTile =
  | { kind: "blob"; blob: Blob }
  | { kind: "dataUrl"; url: string };

interface EncodedTileSet {
  size: number;
  tiles: EncodedTile[];
}

interface MaterializedTiles {
  size: number;
  urls: string[];
  objectUrls: string[];
}

interface BuiltFilter {
  id: string;
  host: SVGSVGElement;
  filter: SVGFilterElement;
  pieces: SVGFEImageElement[];
  passes: { el: SVGFEDisplacementMapElement }[];
  tileSize: number;
  objectUrls: string[];
}

interface ActiveLensState {
  key: string;
  lens: BuiltFilter;
  width: number;
  height: number;
  property: string;
}

export const LENS_DEFAULTS: Readonly<ResolvedLiquidGlassOptions> = {
  rim: 40,
  edge: 1.1,
  power: 2.6,
  dispersion: 0.15,
  radius: null,
  corner: null,
  enabled: true,
  property: "--glass-lens",
};

/** Circular corner exponent (`corner-shape: round`). */
export const ROUND_CORNER = 2;

const LENS_MIN_PX = 32;
const SETTLE_MS = 140;
const SVG_NS = "http://www.w3.org/2000/svg";
const TILE_CACHE_MAX = 48;

/**
 * Only Chromium renders `url(#...)` in `backdrop-filter`.
 * Firefox parses it and draws nothing; Safari and iOS browsers ignore it.
 */
export function isLensSupported(ua?: string): boolean {
  if (
    typeof CSS === "undefined" ||
    typeof CSS.supports !== "function" ||
    !CSS.supports("backdrop-filter", "url(#a)")
  ) {
    return false;
  }
  const agent =
    ua ?? (typeof navigator !== "undefined" ? navigator.userAgent : "");
  return /Chrome\//.test(agent) && !/Firefox\//.test(agent);
}

/**
 * Computes the superellipse exponent for a CSS `corner-shape` value.
 * `round` is 2, `squircle` is 4 (`superellipse(2)`), anything else falls back to 2.
 */
export function cornerExponent(shape: string | null | undefined): number {
  const value = String(shape || "").trim();
  if (value === "squircle") return 4;
  const match = /^superellipse\(\s*([^)\s]+)\s*\)$/.exec(value);
  const k = match ? Number(match[1]) : Number.NaN;
  return Number.isFinite(k) && k >= 0 ? 2 ** k : ROUND_CORNER;
}

// ---------- Displacement Map Math ----------

function rimStrength(depth: number, power: number): number {
  return depth >= 1 ? 0 : (1 - Math.max(0, depth)) ** power;
}

function contourRadius(depth: number, radius: number, bezel: number): number {
  if (radius >= bezel) return radius - depth * bezel;
  return (1 - depth) * (radius + (bezel - radius) * depth * (2 - depth));
}

function isWithinContour(
  x: number,
  y: number,
  depth: number,
  radius: number,
  bezel: number,
  corner: number,
): boolean {
  const inset = depth * bezel;
  if (x < inset || y < inset) return false;
  const curve = contourRadius(depth, radius, bezel);
  const center = inset + curve;
  if (x >= center || y >= center) return true;
  return (
    ((center - x) / curve) ** corner + ((center - y) / curve) ** corner <= 1
  );
}

function bendNearCorner(
  x: number,
  y: number,
  radius: number,
  bezel: number,
  corner: number,
  power: number,
): [number, number] {
  if (isWithinContour(x, y, 1, radius, bezel, corner)) return [0, 0];
  let depth = 0;
  if (isWithinContour(x, y, 0, radius, bezel, corner)) {
    let low = 0;
    let high = 1;
    for (let step = 0; step < 14; step += 1) {
      const middle = (low + high) / 2;
      if (isWithinContour(x, y, middle, radius, bezel, corner)) low = middle;
      else high = middle;
    }
    depth = low;
  }
  const strength = rimStrength(depth, power);
  const curve = contourRadius(depth, radius, bezel);
  const center = depth * bezel + curve;
  if (x < center && y < center && curve > 0) {
    const nx = Math.max(0, (center - x) / curve) ** (corner - 1);
    const ny = Math.max(0, (center - y) / curve) ** (corner - 1);
    const length = Math.hypot(nx, ny) || 1;
    return [(nx / length) * strength, (ny / length) * strength];
  }
  return x < y ? [strength, 0] : [0, strength];
}

/**
 * Inward offset at `(x, y)` on a `(width x height)` surface: unit normal
 * times strength (`1` at the outer edge, `0` across the flat interior).
 */
export function rimDisplacement(
  x: number,
  y: number,
  width: number,
  height: number,
  {
    bezel,
    radius,
    corner = ROUND_CORNER,
    power = LENS_DEFAULTS.power,
  }: RimDisplacementGeometry,
): [number, number] {
  const rim = Math.min(bezel, height / 2, width / 2);
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  const [inwardX, inwardY] = bendNearCorner(
    Math.min(x, width - x),
    Math.min(y, height - y),
    r,
    rim,
    corner,
    power,
  );
  if (inwardX === 0 && inwardY === 0) return [0, 0];
  return [
    inwardX === 0 ? 0 : x < width / 2 ? inwardX : -inwardX,
    inwardY === 0 ? 0 : y < height / 2 ? inwardY : -inwardY,
  ];
}

type RectTuple = [number, number, number, number];

function lensLayout(width: number, height: number, size: number): RectTuple[] {
  const across = Math.max(1, width - size * 2);
  const down = Math.max(1, height - size * 2);
  return [
    [0, 0, size, size],
    [width - size, 0, size, size],
    [0, height - size, size, size],
    [width - size, height - size, size, size],
    [size, 0, across, size],
    [size, height - size, across, size],
    [0, size, size, down],
    [width - size, size, size, down],
  ];
}

function tilePixels(
  radius: number,
  bezel: number,
  corner: number,
  power: number,
): { size: number; tiles: TileBitmap[] } {
  const size = Math.max(1, Math.ceil(Math.max(radius, bezel)));
  const probe = size * 2 + 1;
  const geometry: RimDisplacementGeometry = { bezel, radius, corner, power };
  return {
    size,
    tiles: lensLayout(probe, probe, size).map(([left, top, w, h]) => {
      const data = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
          const [dx, dy] = rimDisplacement(
            left + x + 0.5,
            top + y + 0.5,
            probe,
            probe,
            geometry,
          );
          const i = (y * w + x) * 4;
          data[i] = Math.round(128 + dx * 127);
          data[i + 1] = Math.round(128 + dy * 127);
          data[i + 2] = 128;
          data[i + 3] = 255;
        }
      }
      return { width: w, height: h, data };
    }),
  };
}

// Bounded LRU cache of encoded nine-slice PNG Blobs / data URLs (max 48, matching upstream).
// Object URLs are NOT cached here; each live SVG filter owns and revokes its own object URLs.
const tileCache = new Map<string, Promise<EncodedTileSet | null>>();

function getCanvas2dContext(
  canvas: HTMLCanvasElement,
): CanvasRenderingContext2D | null {
  try {
    return typeof canvas.getContext === "function"
      ? canvas.getContext("2d")
      : null;
  } catch {
    return null;
  }
}

function revokeObjectUrls(urls: readonly string[]): void {
  if (typeof URL === "undefined" || typeof URL.revokeObjectURL !== "function") {
    return;
  }
  for (const url of urls) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // Ignore revocation errors on already-released or mock URLs.
    }
  }
}

function lensTiles(
  radius: number,
  bezel: number,
  corner: number,
  power: number,
): Promise<EncodedTileSet | null> {
  if (typeof document === "undefined") {
    return Promise.resolve(null);
  }
  const key = `${radius}:${bezel}:${corner.toFixed(3)}:${power.toFixed(3)}`;
  const cached = tileCache.get(key);
  if (cached) {
    tileCache.delete(key);
    tileCache.set(key, cached);
    return cached;
  }

  const probeCanvas = document.createElement("canvas");
  if (!getCanvas2dContext(probeCanvas)) {
    return Promise.resolve(null);
  }

  const { size, tiles } = tilePixels(radius, bezel, corner, power);
  let entry: Promise<EncodedTileSet | null>;
  entry = Promise.all(
    tiles.map((tile) => {
      return new Promise<EncodedTile | null>((resolve, reject) => {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = tile.width;
          canvas.height = tile.height;
          const context = getCanvas2dContext(canvas);
          if (!context) {
            resolve(null);
            return;
          }
          const image = context.createImageData(tile.width, tile.height);
          image.data.set(tile.data);
          context.putImageData(image, 0, 0);

          const fallbackToDataUrl = () => {
            const dataUrl =
              typeof canvas.toDataURL === "function"
                ? canvas.toDataURL("image/png")
                : "";
            const isValidPngDataUrl =
              dataUrl.startsWith("data:image/png;base64,") &&
              dataUrl.length > "data:image/png;base64,".length;
            resolve(isValidPngDataUrl ? { kind: "dataUrl", url: dataUrl } : null);
          };

          const canUseBlob =
            typeof canvas.toBlob === "function" &&
            typeof URL !== "undefined" &&
            typeof URL.createObjectURL === "function";

          if (canUseBlob) {
            canvas.toBlob((blob) => {
              try {
                if (blob) {
                  resolve({ kind: "blob", blob });
                } else {
                  fallbackToDataUrl();
                }
              } catch (err) {
                reject(err);
              }
            }, "image/png");
          } else {
            fallbackToDataUrl();
          }
        } catch (err) {
          reject(err);
        }
      });
    }),
  )
    .then((encoded): EncodedTileSet | null => {
      if (encoded.some((item) => !item)) {
        if (tileCache.get(key) === entry) {
          tileCache.delete(key);
        }
        return null;
      }
      return { size, tiles: encoded as EncodedTile[] };
    })
    .catch(() => {
      if (tileCache.get(key) === entry) {
        tileCache.delete(key);
      }
      return null;
    });

  tileCache.set(key, entry);
  while (tileCache.size > TILE_CACHE_MAX) {
    const oldest = tileCache.keys().next().value;
    if (oldest === undefined) break;
    tileCache.delete(oldest);
  }
  return entry;
}

async function materializeTiles(
  encoded: EncodedTileSet,
  onObjectUrlsCreated?: (urls: string[]) => boolean,
): Promise<MaterializedTiles | null> {
  const urls: string[] = [];
  const objectUrls: string[] = [];

  try {
    for (const tile of encoded.tiles) {
      if (tile.kind === "blob") {
        if (
          typeof URL === "undefined" ||
          typeof URL.createObjectURL !== "function"
        ) {
          revokeObjectUrls(objectUrls);
          objectUrls.length = 0;
          return null;
        }
        const url = URL.createObjectURL(tile.blob);
        if (!url) {
          revokeObjectUrls(objectUrls);
          objectUrls.length = 0;
          return null;
        }
        objectUrls.push(url);
        urls.push(url);
      } else {
        urls.push(tile.url);
      }
    }

    if (onObjectUrlsCreated && !onObjectUrlsCreated(objectUrls)) {
      revokeObjectUrls(objectUrls);
      objectUrls.length = 0;
      return null;
    }

    if (typeof Image !== "undefined") {
      await Promise.all(
        urls.map((url) => {
          const decoded = new Image();
          decoded.src = url;
          if (typeof decoded.decode === "function") {
            return decoded.decode();
          }
          return Promise.resolve();
        }),
      );
    }

    return { size: encoded.size, urls, objectUrls };
  } catch (err) {
    revokeObjectUrls(objectUrls);
    objectUrls.length = 0;
    throw err;
  }
}

// ---------- SVG Filter Construction ----------

function createSvgNode<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
  parent?: SVGElement,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) {
    el.setAttribute(name, String(value));
  }
  parent?.append(el);
  return el;
}

let filterCount = 0;

function buildFilter(
  width: number,
  height: number,
  tiles: MaterializedTiles,
  split: boolean,
): BuiltFilter {
  const id = `liquid-glass-lens-${++filterCount}`;
  const host = createSvgNode("svg", {
    "aria-hidden": "true",
    "data-glasswork-lens": "true",
    width: 0,
    height: 0,
    style:
      "position:absolute;width:0;height:0;overflow:hidden;pointer-events:none",
  });
  const filter = createSvgNode(
    "filter",
    {
      id,
      filterUnits: "userSpaceOnUse",
      "color-interpolation-filters": "sRGB",
      x: 0,
      y: 0,
      width,
      height,
    },
    host,
  );
  createSvgNode(
    "feFlood",
    { "flood-color": "rgb(128,128,128)", result: "flat" },
    filter,
  );
  const rects = lensLayout(width, height, tiles.size);
  const pieces = rects.map(([x, y, w, h], index) =>
    createSvgNode(
      "feImage",
      {
        href: tiles.urls[index],
        preserveAspectRatio: "none",
        x,
        y,
        width: w,
        height: h,
        result: `t${index}`,
      },
      filter,
    ),
  );
  const merge = createSvgNode("feMerge", { result: "map" }, filter);
  createSvgNode("feMergeNode", { in: "flat" }, merge);
  rects.forEach((_, index) =>
    createSvgNode("feMergeNode", { in: `t${index}` }, merge),
  );

  const passes: { el: SVGFEDisplacementMapElement }[] = [];
  const addPass = () => {
    passes.push({
      el: createSvgNode(
        "feDisplacementMap",
        {
          in: "SourceGraphic",
          in2: "map",
          xChannelSelector: "R",
          yChannelSelector: "G",
          scale: 0,
        },
        filter,
      ),
    });
  };

  if (split) {
    (["r", "g", "b"] as const).forEach((name, channel) => {
      addPass();
      const keep = Array.from({ length: 20 }, (_, cell) =>
        Number(cell === channel * 6 || cell === 18),
      ).join(" ");
      createSvgNode(
        "feColorMatrix",
        { type: "matrix", values: keep, result: name },
        filter,
      );
    });
    createSvgNode("feBlend", { in: "r", in2: "g", mode: "screen" }, filter);
    createSvgNode("feBlend", { in2: "b", mode: "screen" }, filter);
  } else {
    addPass();
  }

  document.body?.append(host);
  return {
    id,
    host,
    filter,
    pieces,
    passes,
    tileSize: tiles.size,
    objectUrls: tiles.objectUrls,
  };
}

function disposeFilter(lens: BuiltFilter): void {
  lens.host.remove();
  if (lens.objectUrls.length > 0) {
    revokeObjectUrls(lens.objectUrls);
    lens.objectUrls.length = 0;
  }
}

function placeFilter(lens: BuiltFilter, width: number, height: number): void {
  lens.filter.setAttribute("width", String(width));
  lens.filter.setAttribute("height", String(height));
  lensLayout(width, height, lens.tileSize).forEach(([x, y, w, h], index) => {
    const piece = lens.pieces[index];
    piece.setAttribute("x", String(x));
    piece.setAttribute("y", String(y));
    piece.setAttribute("width", String(w));
    piece.setAttribute("height", String(h));
  });
}

// ---------- Surface Controller ----------

/**
 * Attaches a Glasswork rim lens to `el` via its `--glass-lens` custom property
 * and keeps it sized via `ResizeObserver`. Safe no-op on non-Chromium engines,
 * SSR, and environments without 2D canvas or ResizeObserver.
 */
export function liquidGlass(
  el: HTMLElement,
  options: LiquidGlassOptions = {},
): LiquidGlassHandle {
  let opts: ResolvedLiquidGlassOptions = { ...LENS_DEFAULTS, ...options };
  const supported =
    typeof document !== "undefined" &&
    typeof window !== "undefined" &&
    typeof ResizeObserver !== "undefined" &&
    isLensSupported();

  if (!supported) {
    return {
      supported: false,
      bezel: 0,
      update: () => {},
      refresh: () => {},
      destroy: () => {},
    };
  }

  let current: ActiveLensState | null = null;
  let token = 0;
  let frame = 0;
  let lastChange = 0;
  let settle: ReturnType<typeof setTimeout> | null = null;
  let destroyed = false;
  const pendingRemovals = new Set<BuiltFilter>();
  const pendingFrames = new Set<number>();
  const inFlightUrlBatches = new Set<string[]>();

  function revokeInFlightUrls(): void {
    for (const batch of inFlightUrlBatches) {
      if (batch.length > 0) {
        revokeObjectUrls(batch);
        batch.length = 0;
      }
    }
    inFlightUrlBatches.clear();
  }

  function cancelPendingRemovals(): void {
    for (const id of pendingFrames) {
      cancelAnimationFrame(id);
    }
    pendingFrames.clear();
    for (const lens of pendingRemovals) {
      disposeFilter(lens);
    }
    pendingRemovals.clear();
  }

  function clear(): void {
    token += 1;
    revokeInFlightUrls();
    if (frame) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
    if (settle !== null) {
      clearTimeout(settle);
      settle = null;
    }
    el.style.removeProperty(opts.property);
    if (current) {
      if (current.property !== opts.property) {
        el.style.removeProperty(current.property);
      }
      disposeFilter(current.lens);
      current = null;
    }
    cancelPendingRemovals();
  }

  function setScale(lens: BuiltFilter, bezel: number): void {
    const scale = 2 * opts.edge * bezel;
    const split = lens.passes.length > 1;
    lens.passes.forEach((p, channel) => {
      const share = split ? 1 + (1 - channel) * opts.dispersion : 1;
      p.el.setAttribute("scale", (scale * share).toFixed(1));
    });
  }

  const api: LiquidGlassHandle = {
    supported: true,
    bezel: 0,
    update(next: LiquidGlassOptions = {}) {
      if (destroyed) return;
      const prevProperty = opts.property;
      opts = { ...opts, ...next };
      if (prevProperty !== opts.property) {
        el.style.removeProperty(prevProperty);
      }
      if (!opts.enabled) {
        clear();
        return;
      }
      schedule();
    },
    refresh: () => {
      if (!destroyed) schedule();
    },
    destroy,
  };

  interface MeasuredGeometry {
    width: number;
    height: number;
    radius: number;
    corner: number;
    bezel: number;
    split: boolean;
    key: string;
  }

  function measureGeometry(): MeasuredGeometry | null {
    const width = Math.round(el.offsetWidth);
    const height = Math.round(el.offsetHeight);
    if (!opts.enabled || width < LENS_MIN_PX || height < LENS_MIN_PX) {
      return null;
    }
    const style = getComputedStyle(el);
    const cssRadius = Number.parseFloat(style.borderTopLeftRadius) || 0;
    const radius = Math.round(
      Math.min(opts.radius ?? cssRadius, width / 2, height / 2),
    );
    const corner =
      opts.corner ??
      cornerExponent(style.getPropertyValue("corner-top-left-shape"));
    const bezel = Math.round(
      Math.max(4, Math.min(opts.rim, Math.min(width, height) / 3.5)),
    );
    const split = opts.dispersion > 0;
    const key = `${radius}:${bezel}:${corner.toFixed(3)}:${opts.power.toFixed(3)}:${split}`;
    return { width, height, radius, corner, bezel, split, key };
  }

  async function fit(): Promise<void> {
    frame = 0;
    if (destroyed || !el.isConnected) {
      clear();
      return;
    }
    const measured = measureGeometry();
    if (!measured) {
      clear();
      return;
    }

    const { width, height, radius, corner, bezel, key } = measured;
    api.bezel = bezel;

    if (current?.key === key) {
      token += 1;
      revokeInFlightUrls();
      if (settle !== null) {
        clearTimeout(settle);
        settle = null;
      }
      if (current.width !== width || current.height !== height) {
        placeFilter(current.lens, width, height);
        current.width = width;
        current.height = height;
      }
      if (current.property !== opts.property) {
        el.style.removeProperty(current.property);
        current.property = opts.property;
        el.style.setProperty(opts.property, `url(#${current.lens.id})`);
      }
      setScale(current.lens, bezel);
      return;
    }

    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    const settling = Boolean(current && now - lastChange < SETTLE_MS);
    lastChange = now;
    if (settling && current) {
      token += 1;
      revokeInFlightUrls();
      if (current.width !== width || current.height !== height) {
        placeFilter(current.lens, width, height);
        current.width = width;
        current.height = height;
      }
      if (current.property !== opts.property) {
        el.style.removeProperty(current.property);
        current.property = opts.property;
        el.style.setProperty(opts.property, `url(#${current.lens.id})`);
      }
      setScale(current.lens, bezel);
      if (settle !== null) clearTimeout(settle);
      settle = setTimeout(() => {
        settle = null;
        schedule();
      }, SETTLE_MS);
      return;
    }

    if (current && (current.width !== width || current.height !== height)) {
      placeFilter(current.lens, width, height);
      current.width = width;
      current.height = height;
      setScale(current.lens, bezel);
    }

    const mine = ++token;
    revokeInFlightUrls();
    let materialized: MaterializedTiles | null = null;
    const tracked: { batch: string[] | null } = { batch: null };
    try {
      const encoded = await lensTiles(radius, bezel, corner, opts.power);
      if (
        destroyed ||
        mine !== token ||
        !opts.enabled ||
        !el.isConnected ||
        !encoded
      ) {
        return;
      }

      materialized = await materializeTiles(encoded, (createdUrls) => {
        if (destroyed || mine !== token || !opts.enabled || !el.isConnected) {
          return false;
        }
        tracked.batch = createdUrls;
        inFlightUrlBatches.add(createdUrls);
        return true;
      });
      if (tracked.batch) {
        inFlightUrlBatches.delete(tracked.batch);
        tracked.batch = null;
      }
      if (!materialized) {
        return;
      }

      if (destroyed || mine !== token || !opts.enabled || !el.isConnected) {
        if (materialized.objectUrls.length > 0) {
          revokeObjectUrls(materialized.objectUrls);
          materialized.objectUrls.length = 0;
        }
        materialized = null;
        return;
      }

      const live = measureGeometry();
      if (!live) {
        if (materialized.objectUrls.length > 0) {
          revokeObjectUrls(materialized.objectUrls);
          materialized.objectUrls.length = 0;
        }
        materialized = null;
        clear();
        return;
      }

      if (live.key !== key) {
        if (materialized.objectUrls.length > 0) {
          revokeObjectUrls(materialized.objectUrls);
          materialized.objectUrls.length = 0;
        }
        materialized = null;
        schedule();
        return;
      }

      const lens = buildFilter(live.width, live.height, materialized, live.split);
      materialized = null;

      api.bezel = live.bezel;
      setScale(lens, live.bezel);
      const previous = current;
      current = {
        key: live.key,
        lens,
        width: live.width,
        height: live.height,
        property: opts.property,
      };
      el.style.setProperty(opts.property, `url(#${lens.id})`);

      if (previous) {
        const oldLens = previous.lens;
        pendingRemovals.add(oldLens);
        let outerDone = false;
        let outerFrame = 0;
        outerFrame = requestAnimationFrame(() => {
          outerDone = true;
          pendingFrames.delete(outerFrame);
          if (destroyed || !pendingRemovals.has(oldLens)) return;
          let innerDone = false;
          let innerFrame = 0;
          innerFrame = requestAnimationFrame(() => {
            innerDone = true;
            pendingFrames.delete(innerFrame);
            if (!pendingRemovals.delete(oldLens)) return;
            disposeFilter(oldLens);
          });
          if (!innerDone) {
            pendingFrames.add(innerFrame);
          }
        });
        if (!outerDone) {
          pendingFrames.add(outerFrame);
        }
      }
    } catch {
      if (tracked.batch) {
        inFlightUrlBatches.delete(tracked.batch);
        if (tracked.batch.length > 0) {
          revokeObjectUrls(tracked.batch);
          tracked.batch.length = 0;
        }
        tracked.batch = null;
      }
      if (materialized && materialized.objectUrls.length > 0) {
        revokeObjectUrls(materialized.objectUrls);
        materialized.objectUrls.length = 0;
        materialized = null;
      }
    }
  }

  function schedule(): void {
    if (destroyed) return;
    if (!frame) {
      let ran = false;
      const id = requestAnimationFrame(() => {
        ran = true;
        frame = 0;
        void fit();
      });
      if (!ran) {
        frame = id;
      }
    }
  }

  const observer = new ResizeObserver(schedule);
  observer.observe(el);

  function destroy(): void {
    if (destroyed) return;
    destroyed = true;
    observer.disconnect();
    clear();
  }

  schedule();
  return api;
}
