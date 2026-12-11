import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  DEFAULT_THEME_MODE,
  DEFAULT_THEME_PALETTE,
  THEME_MODES,
  THEME_PALETTES,
  type ThemeMode,
  type ThemePalette,
} from "@contracts/api";
import {
  createGlassworkLensManager,
  syncWebKitEngineAttribute,
} from "@/lib/glasswork";

export {
  DEFAULT_THEME_MODE,
  DEFAULT_THEME_PALETTE,
  THEME_MODES,
  THEME_PALETTES,
};
export type { ThemeMode, ThemePalette };

export const THEME_MODE_STORAGE_KEY = "nexttodo_theme";
export const THEME_PALETTE_STORAGE_KEY = "nexttodo_theme_palette";
export const LIQUID_GLASS_STORAGE_KEY = "nexttodo_liquid_glass";

export function isThemeMode(value: unknown): value is ThemeMode {
  return (
    typeof value === "string" &&
    (THEME_MODES as readonly string[]).includes(value)
  );
}

export function isThemePalette(value: unknown): value is ThemePalette {
  return (
    typeof value === "string" &&
    (THEME_PALETTES as readonly string[]).includes(value)
  );
}

export function getNextThemeMode(current: ThemeMode): ThemeMode {
  return current === "light" ? "dark" : current === "dark" ? "system" : "light";
}

export function writeStoredTheme(mode: ThemeMode): void {
  try {
    window.localStorage.setItem(THEME_MODE_STORAGE_KEY, mode);
  } catch {
    // ignore storage errors
  }
}

export function readStoredTheme(): ThemeMode {
  try {
    const raw = window.localStorage.getItem(THEME_MODE_STORAGE_KEY);
    if (isThemeMode(raw)) {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_THEME_MODE;
}

export function readStoredPalette(): ThemePalette {
  try {
    const raw = window.localStorage.getItem(THEME_PALETTE_STORAGE_KEY);
    if (isThemePalette(raw)) {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_THEME_PALETTE;
}

function readStoredLiquidGlass(): boolean {
  try {
    const stored = window.localStorage.getItem(LIQUID_GLASS_STORAGE_KEY);
    if (stored === "true" || stored === "false") {
      return stored === "true";
    }
    return window.localStorage.getItem(THEME_PALETTE_STORAGE_KEY) === "liquid-glass";
  } catch {
    return false;
  }
}

interface ThemeContextValue {
  theme: ThemeMode;
  resolvedTheme: "light" | "dark";
  palette: ThemePalette;
  liquidGlassEnabled: boolean;
  setTheme: (next: ThemeMode) => void;
  cycleTheme: () => void;
  setPalette: (next: ThemePalette) => void;
  setLiquidGlass: (enabled: boolean) => void;
  hydrateTheme: (
    mode: ThemeMode,
    palette: ThemePalette,
    liquidGlassEnabled: boolean,
  ) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function getSystemDark(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>(readStoredTheme);
  const [palette, setPaletteState] = useState<ThemePalette>(readStoredPalette);
  const [liquidGlassEnabled, setLiquidGlass] = useState(readStoredLiquidGlass);
  const [systemDark, setSystemDark] = useState<boolean>(getSystemDark);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const listener = (event: MediaQueryListEvent) => {
      setSystemDark(event.matches);
    };
    media.addEventListener("change", listener);
    return () => media.removeEventListener("change", listener);
  }, []);

  const resolvedTheme: "light" | "dark" =
    theme === "system" ? (systemDark ? "dark" : "light") : theme;

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", resolvedTheme === "dark");
  }, [resolvedTheme]);

  useEffect(() => {
    syncWebKitEngineAttribute();
  }, []);

  useEffect(() => {
    if (!liquidGlassEnabled) return;
    const manager = createGlassworkLensManager();
    return () => {
      manager.destroy();
    };
  }, [liquidGlassEnabled]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.themePalette = palette;
    root.toggleAttribute("data-liquid-glass", liquidGlassEnabled);
    try {
      window.localStorage.setItem(
        LIQUID_GLASS_STORAGE_KEY,
        String(liquidGlassEnabled),
      );
      window.localStorage.setItem(THEME_PALETTE_STORAGE_KEY, palette);
    } catch {
      // ignore storage errors
    }
  }, [palette, liquidGlassEnabled]);

  const setTheme = useCallback((next: ThemeMode) => {
    const normalized = isThemeMode(next) ? next : DEFAULT_THEME_MODE;
    setThemeState(normalized);
    writeStoredTheme(normalized);
  }, []);

  const cycleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next = getNextThemeMode(prev);
      writeStoredTheme(next);
      return next;
    });
  }, []);

  const setPalette = useCallback((next: ThemePalette) => {
    setPaletteState(isThemePalette(next) ? next : DEFAULT_THEME_PALETTE);
  }, []);

  const hydrateTheme = useCallback(
    (
      nextMode: ThemeMode,
      nextPalette: ThemePalette,
      nextLiquidGlassEnabled: boolean,
    ) => {
      const normalizedMode = isThemeMode(nextMode)
        ? nextMode
        : DEFAULT_THEME_MODE;
      const normalizedPalette = isThemePalette(nextPalette)
        ? nextPalette
        : DEFAULT_THEME_PALETTE;
      setThemeState(normalizedMode);
      setPaletteState(normalizedPalette);
      setLiquidGlass(nextLiquidGlassEnabled);
      writeStoredTheme(normalizedMode);
    },
    [],
  );

  const value = useMemo(
    () => ({
      theme,
      resolvedTheme,
      palette,
      liquidGlassEnabled,
      setTheme,
      cycleTheme,
      setPalette,
      setLiquidGlass,
      hydrateTheme,
    }),
    [theme, resolvedTheme, palette, liquidGlassEnabled, setTheme, cycleTheme, setPalette, hydrateTheme],
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useTheme must be used within ThemeProvider");
  }
  return ctx;
}

export function useOptionalTheme(): ThemeContextValue | null {
  return useContext(ThemeContext);
}
