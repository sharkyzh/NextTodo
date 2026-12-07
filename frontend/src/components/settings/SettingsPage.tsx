import { useEffect, useRef } from "react";
import { ArrowLeft, Menu, PanelLeftOpen } from "lucide-react";
import { type AppLocale, SUPPORTED_LOCALES } from "@contracts/api";
import type { TaskDetailsPlacement, TaskDetailsWidth } from "@/components/tasks/TaskInspector";
import { useI18n } from "@/lib/i18n";
import { THEME_PALETTES, type ThemePalette, useTheme } from "@/lib/theme";

interface SettingsPageProps {
  taskDetailsPlacement: TaskDetailsPlacement;
  taskDetailsWidth: TaskDetailsWidth;
  sidebarCollapsedDesktop: boolean;
  onChangeTaskDetailsPlacement: (placement: TaskDetailsPlacement) => void;
  onChangeTaskDetailsWidth: (width: TaskDetailsWidth) => void;
  onChangeLocale: (locale: AppLocale) => void;
  onBack: () => void;
  onOpenMobileSidebar: () => void;
  onExpandDesktopSidebar: () => void;
}

const THEME_OPTIONS = ["system", "light", "dark"] as const;
const WIDTH_OPTIONS = ["standard", "wide"] as const;
const preferenceOptionClass =
  "flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--border-subtle)] px-3 py-2 text-sm text-[var(--text-primary)] hover:bg-[var(--bg-hover)] has-checked:border-[var(--accent)] has-checked:bg-[var(--accent-soft)]";
const navigationButtonClass =
  "inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]";

function ThemePalettePreview({ palette }: { palette: ThemePalette }) {
  return (
    <span
      aria-hidden="true"
      data-theme-palette={palette}
      className="flex h-14 overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
    >
      <span className="flex w-1/3 shrink-0 flex-col gap-1.5 border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-2">
        <span className="h-1.5 w-1/2 rounded-full bg-[var(--accent)]" />
        <span className="h-1 w-full rounded-full bg-[var(--border-strong)]" />
        <span className="h-1 w-3/4 rounded-full bg-[var(--border-strong)]" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1.5 p-2">
        <span className="flex items-center justify-between gap-2">
          <span className="h-1 w-2/5 rounded-full bg-[var(--text-muted)]/55" />
          <span className="h-1.5 w-4 rounded-full bg-[var(--accent)]" />
        </span>
        <span className="h-2.5 rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-surface)]" />
        <span className="h-2.5 rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-surface)]" />
      </span>
    </span>
  );
}

function TaskDetailsPreview({ placement }: { placement: TaskDetailsPlacement }) {
  return (
    <div aria-hidden="true" className="relative h-20 overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] sm:h-28">
      <div className="absolute inset-y-0 left-0 w-1/4 space-y-2 border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-2 sm:p-3">
        <div className="h-1.5 w-full rounded-full bg-[var(--border-strong)]" />
        <div className="h-1 w-4/5 rounded-full bg-[var(--border-strong)]" />
        <div className="h-1 w-3/5 rounded-full bg-[var(--border-strong)]" />
      </div>
      <div className="absolute inset-y-0 right-0 left-1/4 space-y-1.5 p-2 sm:space-y-2 sm:p-3">
        <div className="mb-2 h-1.5 w-2/5 rounded-full bg-[var(--border-strong)]" />
        <div className="h-3 rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-surface)]" />
        <div className="h-3 rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-surface)]" />
      </div>
      <div className="absolute inset-0 bg-black/15" />
      <div
        className={`absolute space-y-1.5 overflow-hidden border border-[var(--accent)] bg-[var(--bg-surface)] p-2 shadow-[var(--shadow-sm)] sm:p-3 ${
          placement === "right"
            ? "inset-y-0 right-0 w-5/12 rounded-l-md"
            : "inset-x-1/4 inset-y-1/5 rounded-md"
        }`}
      >
        <div className="h-1.5 w-2/3 rounded-full bg-[var(--accent)]/55" />
        <div className="h-1 w-4/5 rounded-full bg-[var(--border-strong)]" />
        <div className="h-1 w-3/5 rounded-full bg-[var(--border-strong)]" />
      </div>
    </div>
  );
}

export function SettingsPage({
  taskDetailsPlacement,
  taskDetailsWidth,
  sidebarCollapsedDesktop,
  onChangeTaskDetailsPlacement,
  onChangeTaskDetailsWidth,
  onChangeLocale,
  onBack,
  onOpenMobileSidebar,
  onExpandDesktopSidebar,
}: SettingsPageProps) {
  const { locale, t } = useI18n();
  const { theme, setTheme, palette, setPalette } = useTheme();
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const opener = document.activeElement;
    headingRef.current?.focus({ preventScroll: true });
    return () => {
      if (
        opener instanceof HTMLElement &&
        opener.isConnected &&
        document.activeElement === document.body
      ) {
        opener.focus({ preventScroll: true });
      }
    };
  }, []);

  const placements = [
    { value: "center", label: t("settings.center") },
    { value: "right", label: t("settings.right") },
  ] as const;

  return (
    <main
      aria-labelledby="settings-heading"
      className="min-w-0 flex-1 overflow-y-auto"
    >
      <header className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="mx-auto max-w-4xl px-4 pt-4 pb-5 sm:px-8 sm:pt-6">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onOpenMobileSidebar}
              aria-label={t("header.openNavAria")}
              className={`${navigationButtonClass} lg:hidden`}
            >
              <Menu className="h-4 w-4" />
            </button>
            {sidebarCollapsedDesktop && (
              <button
                type="button"
                onClick={onExpandDesktopSidebar}
                aria-label={t("header.expandSidebar")}
                className={`${navigationButtonClass} max-lg:hidden`}
              >
                <PanelLeftOpen className="h-4 w-4" />
              </button>
            )}
            <button type="button" onClick={onBack} className={navigationButtonClass}>
              <ArrowLeft className="h-3.5 w-3.5" />
              {t("settings.backToTasks")}
            </button>
          </div>
          <h1
            id="settings-heading"
            ref={headingRef}
            tabIndex={-1}
            className="mt-2 text-2xl font-semibold tracking-tight text-[var(--text-primary)] focus:outline-none"
          >
            {t("settings.title")}
          </h1>
        </div>
      </header>

      <div className="mx-auto grid max-w-4xl gap-4 px-4 py-5 sm:px-8 sm:py-6 xl:grid-cols-3">
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5 xl:col-span-3">
          <fieldset>
            <legend className="mb-3 text-sm font-semibold text-[var(--text-primary)]">
              {t("settings.theme")}
            </legend>
            <div className="flex flex-wrap gap-2">
              {THEME_OPTIONS.map((option) => (
                <label key={option} className={preferenceOptionClass}>
                  <input
                    type="radio"
                    name="settings-theme"
                    value={option}
                    checked={theme === option}
                    onChange={() => setTheme(option)}
                    className="shrink-0 accent-[var(--accent)]"
                  />
                  {t(`theme.${option}`)}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="mt-4 border-t border-[var(--border-subtle)] pt-4">
            <fieldset aria-describedby="settings-palette-scope" className="min-w-0">
              <legend className="mb-3 text-sm font-semibold text-[var(--text-primary)]">
                {t("settings.palette")}
              </legend>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
                {THEME_PALETTES.map((option) => (
                  <label
                    key={option}
                    className="min-w-0 cursor-pointer rounded-xl border border-[var(--border-strong)] p-2 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] has-checked:border-[var(--accent)] has-checked:bg-[var(--accent-soft)] has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-[var(--accent)] motion-safe:transition-colors"
                  >
                    <ThemePalettePreview palette={option} />
                    <span className="mt-2 flex items-center justify-between gap-2 px-1">
                      {t(`settings.palette.${option}`)}
                      <input
                        type="radio"
                        name="settings-theme-palette"
                        value={option}
                        checked={palette === option}
                        onChange={() => setPalette(option)}
                        className="shrink-0 accent-[var(--accent)]"
                      />
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <p id="settings-palette-scope" className="mt-3 text-xs text-[var(--text-secondary)]">
              {t("settings.paletteScope")}
            </p>
          </div>
        </div>

        <div className="self-start rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5">
          <fieldset aria-describedby="settings-language-scope">
            <legend className="mb-3 text-sm font-semibold text-[var(--text-primary)]">
              {t("language.label")}
            </legend>
            <div className="flex flex-wrap gap-2">
              {SUPPORTED_LOCALES.map((option) => (
                <label key={option} className={preferenceOptionClass}>
                  <input
                    type="radio"
                    name="settings-language"
                    value={option}
                    checked={locale === option}
                    onChange={() => onChangeLocale(option)}
                    className="shrink-0 accent-[var(--accent)]"
                  />
                  {t(option === "zh-CN" ? "language.zhCN" : "language.en")}
                </label>
              ))}
            </div>
          </fieldset>
          <p id="settings-language-scope" className="mt-3 text-xs text-[var(--text-secondary)]">
            {t("language.syncHint")}
          </p>
        </div>

        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5 xl:col-span-2">
          <fieldset aria-describedby="settings-task-details-scope">
            <legend className="mb-3 text-sm font-semibold text-[var(--text-primary)]">
              {t("settings.taskDetailsPlacement")}
            </legend>
            <div className="grid max-w-2xl grid-cols-2 gap-2 sm:gap-3">
              {placements.map(({ value, label }) => (
                <label
                  key={value}
                  className="min-w-0 cursor-pointer rounded-xl border border-[var(--border-subtle)] p-2 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)] has-checked:border-[var(--accent)] has-checked:bg-[var(--accent-soft)] sm:p-3 sm:text-sm"
                >
                  <TaskDetailsPreview placement={value} />
                  <span className="mt-2 flex items-center gap-1.5 font-medium sm:gap-2">
                    <input
                      type="radio"
                      name="task-details-placement"
                      value={value}
                      checked={value === taskDetailsPlacement}
                      onChange={() => onChangeTaskDetailsPlacement(value)}
                      className="shrink-0 accent-[var(--accent)]"
                    />
                    {label}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset aria-describedby="settings-task-details-scope" className="mt-4">
            <legend className="mb-3 text-sm font-semibold text-[var(--text-primary)]">
              {t("settings.taskDetailsWidth")}
            </legend>
            <div className="flex flex-wrap gap-2">
              {WIDTH_OPTIONS.map((option) => (
                <label key={option} className={preferenceOptionClass}>
                  <input
                    type="radio"
                    name="task-details-width"
                    value={option}
                    checked={taskDetailsWidth === option}
                    onChange={() => onChangeTaskDetailsWidth(option)}
                    className="shrink-0 accent-[var(--accent)]"
                  />
                  {t(`settings.width.${option}`)}
                </label>
              ))}
            </div>
          </fieldset>
          <p id="settings-task-details-scope" className="mt-3 text-xs text-[var(--text-secondary)]">
            {t("settings.placementScope")}
          </p>
        </div>
      </div>
    </main>
  );
}
