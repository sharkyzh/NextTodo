import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";
import { DEFAULT_LOCALE } from "@contracts/api";
import { setRequestLocale } from "@/api/client";

afterEach(() => {
  cleanup();
  try {
    window.localStorage.clear();
  } catch {
    // ignore storage errors
  }
  setRequestLocale(DEFAULT_LOCALE);
  if (typeof document !== "undefined") {
    document.documentElement.lang = DEFAULT_LOCALE;
    document.documentElement.classList.remove("dark");
    delete document.documentElement.dataset.themePalette;
  }
});

if (typeof window !== "undefined" && !window.matchMedia) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string): MediaQueryList =>
      ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }) as MediaQueryList,
  });
}
