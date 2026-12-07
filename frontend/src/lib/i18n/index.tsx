import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  DEFAULT_LOCALE,
  SUPPORTED_LOCALES,
  type AppLocale,
  type NotificationDto,
} from "@contracts/api";
import { setRequestLocale } from "@/api/client";
import { en } from "./locales/en";
import { zhCN } from "./locales/zh-CN";
import type {
  TranslateFn,
  TranslationDictionary,
  TranslationKey,
  TranslationParams,
} from "./types";

export { DEFAULT_LOCALE, SUPPORTED_LOCALES };
export type {
  AppLocale,
  TranslateFn,
  TranslationDictionary,
  TranslationKey,
  TranslationParams,
};

export const LOCALE_STORAGE_KEY = "nexttodo_locale";

const DICTIONARIES: Record<AppLocale, TranslationDictionary> = {
  "zh-CN": zhCN,
  en,
};

export function isAppLocale(value: unknown): value is AppLocale {
  return (
    typeof value === "string" &&
    (SUPPORTED_LOCALES as readonly string[]).includes(value)
  );
}

/**
 * Default resolution rule: read `nexttodo_locale` from localStorage.
 * If missing or unsupported, ALWAYS default to `"zh-CN"` (never auto-detect navigator.language).
 */
export function readStoredLocale(): AppLocale {
  try {
    const raw = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (isAppLocale(raw)) {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_LOCALE;
}

export function translate(
  locale: AppLocale,
  key: TranslationKey,
  params?: TranslationParams,
): string {
  const dict = DICTIONARIES[locale] ?? DICTIONARIES[DEFAULT_LOCALE];
  const template = dict[key] ?? DICTIONARIES[DEFAULT_LOCALE][key] ?? key;
  if (!params) return template;

  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    if (Object.prototype.hasOwnProperty.call(params, name)) {
      return String(params[name]);
    }
    return match;
  });
}

export function formatNotificationContent(
  notification: NotificationDto,
  t: TranslateFn,
): { title: string; message: string } {
  if (notification.type === "task_assigned" && notification.taskTitle !== null) {
    return {
      title: t("notifications.assignedTitle", {
        actor:
          notification.actorDisplayName || t("notifications.teammateFallback"),
      }),
      message: notification.taskTitle,
    };
  }

  if (
    notification.type === "reminder_due" &&
    notification.taskTitle !== null &&
    notification.hasDueAt !== null
  ) {
    return {
      title: t("notifications.reminderTitle", {
        title: notification.taskTitle,
      }),
      message: notification.hasDueAt
        ? t("notifications.reminderDueMessage", {
            title: notification.taskTitle,
          })
        : t("notifications.reminderCheckMessage", {
            title: notification.taskTitle,
          }),
    };
  }

  return {
    title: notification.title,
    message: notification.message,
  };
}

export interface I18nContextValue {
  locale: AppLocale;
  setLocale: (next: AppLocale) => void;
  toggleLocale: () => void;
  t: TranslateFn;
}

const I18nContext = createContext<I18nContextValue | null>(null);

const FALLBACK_I18N: I18nContextValue = {
  locale: DEFAULT_LOCALE,
  setLocale: () => {},
  toggleLocale: () => {},
  t: (key, params) => translate(DEFAULT_LOCALE, key, params),
};

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<AppLocale>(() => {
    const initial = readStoredLocale();
    setRequestLocale(initial);
    return initial;
  });
  const localeRef = useRef<AppLocale>(locale);
  localeRef.current = locale;

  useEffect(() => {
    setRequestLocale(locale);
    if (typeof document !== "undefined") {
      document.documentElement.lang = locale;
      document.title = translate(locale, "app.pageTitle");
    }
  }, [locale]);

  const setLocale = useCallback((next: AppLocale) => {
    const normalized = isAppLocale(next) ? next : DEFAULT_LOCALE;
    localeRef.current = normalized;
    setRequestLocale(normalized);
    setLocaleState(normalized);
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, normalized);
    } catch {
      // ignore storage errors
    }
  }, []);

  const toggleLocale = useCallback(() => {
    const next: AppLocale = localeRef.current === "zh-CN" ? "en" : "zh-CN";
    setLocale(next);
  }, [setLocale]);

  const t = useCallback<TranslateFn>(
    (key, params) => translate(locale, key, params),
    [locale],
  );

  const value = useMemo<I18nContextValue>(
    () => ({ locale, setLocale, toggleLocale, t }),
    [locale, setLocale, toggleLocale, t],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext) ?? FALLBACK_I18N;
}
