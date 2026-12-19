import {
  SUPPORTED_LOCALES,
  THEME_MODES,
  THEME_PALETTES,
  type AppLocale,
  type ThemeMode,
  type ThemePalette,
} from "@contracts/api";
import { Check, Cloud, Monitor, Moon, Sun } from "lucide-react";
import { useSiteAccess } from "@/components/admin/SiteAccess";
import type { SidebarPreferences } from "@/lib/useDesktopSidebar";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { useI18n } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { SettingsCard } from "../SettingsCard";

interface AppearanceSectionProps {
  grouped?: boolean;
  sidebarPreferences?: SidebarPreferences;
  onChangeLocale: (locale: AppLocale) => void;
  onChangeThemeMode?: (mode: ThemeMode) => void;
  onChangeThemePalette?: (palette: ThemePalette) => void;
  onChangeLiquidGlass?: (enabled: boolean) => void;
}

function ThemePalettePreview({ palette }: { palette: ThemePalette }) {
  return (
    <span
      aria-hidden="true"
      data-theme-palette={palette}
      className="theme-palette-preview flex h-14 overflow-hidden rounded-lg border border-border bg-background shadow-[var(--shadow-sm)]"
    >
      <span className="flex w-[34%] shrink-0 flex-col gap-1.5 border-r border-border bg-sidebar p-1.5">
        <span className="flex items-center gap-1 rounded bg-active-surface px-1 py-0.5">
          <span className="size-1.5 shrink-0 rounded-full bg-primary" />
          <span className="h-1 flex-1 rounded-full bg-primary/70" />
        </span>
        <span className="mx-0.5 h-1 w-4/5 rounded-full bg-input" />
        <span className="mx-0.5 h-1 w-3/5 rounded-full bg-input" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1.5 p-2">
        <span className="flex items-center justify-between gap-2">
          <span className="h-1.5 w-2/5 rounded-full bg-muted-foreground/65" />
          <span className="h-1.5 w-4 rounded-full bg-primary" />
        </span>
        <span className="flex h-2.5 items-center gap-1 rounded-sm border border-border bg-card px-1">
          <span className="size-1 rounded-full bg-primary/80" />
          <span className="h-1 w-3/5 rounded-full bg-muted-foreground/45" />
        </span>
        <span className="flex h-2.5 items-center gap-1 rounded-sm border border-border bg-card px-1">
          <span className="size-1 rounded-full bg-input" />
          <span className="h-1 w-1/2 rounded-full bg-muted-foreground/35" />
        </span>
      </span>
    </span>
  );
}

const THEME_MODE_ICONS: Record<ThemeMode, typeof Monitor> = {
  system: Monitor,
  light: Sun,
  dark: Moon,
};

export function AppearanceSection({
  grouped = false,
  sidebarPreferences,
  onChangeLocale,
  onChangeThemeMode,
  onChangeThemePalette,
  onChangeLiquidGlass,
}: AppearanceSectionProps) {
  const { locale, t } = useI18n();
  const { admin } = useSiteAccess();
  const Group = grouped ? SettingsCard : "div";
  const { theme, setTheme, palette, setPalette, liquidGlassEnabled, setLiquidGlass } =
    useTheme();

  const handleSelectThemeMode = (next: ThemeMode) => {
    if (onChangeThemeMode) {
      onChangeThemeMode(next);
    } else {
      setTheme(next);
    }
  };

  const handleSelectThemePalette = (next: ThemePalette) => {
    if (onChangeThemePalette) {
      onChangeThemePalette(next);
    } else {
      setPalette(next);
    }
  };

  return (
    <div className={grouped ? "space-y-5" : "space-y-8"}>
      {/* Section Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className={cn("font-semibold tracking-tight text-foreground", grouped ? "text-lg" : "text-base")}>
            {t("settings.appearance.title")}
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {t("settings.appearance.description")}
          </p>
        </div>
        <Badge
          variant="brand"
          className="gap-1 px-2.5 py-0.5 text-[11px] font-medium"
        >
          <Cloud className="h-3 w-3" />
          {t("settings.scope.account")}
        </Badge>
      </div>

      {/* Display Mode */}
      <Group>
        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-foreground">
            {t("settings.theme")}
          </legend>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {THEME_MODES.map((option) => {
              const Icon = THEME_MODE_ICONS[option];
              const selected = theme === option;
              const label = t(`theme.${option}`);
              const descId = `settings-theme-desc-${option}`;

              return (
                <label
                  key={option}
                  className={cn(
                    "relative flex cursor-pointer flex-col gap-2 rounded-xl border p-3.5 transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring/50",
                    selected
                      ? "border-primary bg-brand-soft/75"
                      : "border-border bg-card hover:border-input hover:bg-accent/50",
                  )}
                >
                  <input
                    type="radio"
                    name="settings-theme"
                    value={option}
                    checked={selected}
                    aria-label={label}
                    aria-describedby={descId}
                    onChange={() => handleSelectThemeMode(option)}
                    className="sr-only"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <span
                      aria-hidden="true"
                      className={cn(
                        "flex h-8 w-8 items-center justify-center rounded-lg border transition-colors",
                        selected
                          ? "border-primary/30 bg-brand-badge-bg text-primary"
                          : "border-border bg-sidebar text-text-secondary",
                      )}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <span
                      aria-hidden="true"
                      className={cn(
                        "flex h-4 w-4 items-center justify-center rounded-full border transition-colors",
                        selected
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-input bg-background",
                      )}
                    >
                      {selected && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                    </span>
                  </div>
                  <div>
                    <span className="block text-sm font-medium text-foreground">
                      {label}
                    </span>
                    <span
                      id={descId}
                      aria-hidden="true"
                      className="mt-0.5 block text-[11px] leading-snug text-muted-foreground"
                    >
                      {t(`settings.themeDesc.${option}`)}
                    </span>
                  </div>
                </label>
              );
            })}
          </div>
        </fieldset>
      </Group>

      {!grouped && <Separator />}

      {/* Color Theme Palette */}
      <Group className="@container space-y-3">
        <fieldset
          aria-describedby="settings-palette-scope"
          className="min-w-0 space-y-3"
        >
          <legend className="text-sm font-semibold text-foreground">
            {t("settings.palette")}
          </legend>
          <div className="grid grid-cols-2 gap-3 @sm:grid-cols-3 @xl:grid-cols-5">
            {THEME_PALETTES.map((option) => {
              const selected = palette === option;
              const label = t(`settings.palette.${option}`);

              return (
                <label
                  key={option}
                  className={cn(
                    "group relative min-w-0 cursor-pointer rounded-xl border p-2 text-sm font-medium text-foreground has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring motion-safe:transition-colors",
                    selected
                      ? "border-primary bg-brand-soft/80"
                      : "border-border bg-card hover:border-input hover:bg-accent/50",
                  )}
                >
                  <input
                    type="radio"
                    name="settings-theme-palette"
                    value={option}
                    checked={selected}
                    aria-label={label}
                    onChange={() => handleSelectThemePalette(option)}
                    className="sr-only"
                  />
                  <span className="relative block">
                    <ThemePalettePreview palette={option} />
                    {selected && (
                      <span
                        aria-hidden="true"
                        className="absolute top-1.5 right-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-[var(--shadow-sm)]"
                      >
                        <Check className="h-2.5 w-2.5 stroke-[3]" />
                      </span>
                    )}
                  </span>
                  <span className="mt-2 flex items-center justify-between gap-1.5 px-1">
                    <span className="truncate text-xs font-medium text-foreground">
                      {label}
                    </span>
                    <span
                      aria-hidden="true"
                      data-theme-palette={option}
                      className="h-2.5 w-2.5 shrink-0 rounded-full bg-primary ring-1 ring-black/10 dark:ring-white/15"
                    />
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
        <p id="settings-palette-scope" className="text-xs text-muted-foreground">
          {t("settings.paletteScope")}
        </p>
      </Group>

      {!grouped && <Separator />}

      <Group className="flex items-center justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <Label
            htmlFor="settings-liquid-glass"
            className="cursor-pointer font-semibold"
          >
            {t("settings.liquidGlass")}
          </Label>
          <p
            id="settings-liquid-glass-description"
            className="text-xs text-muted-foreground"
          >
            {t("settings.liquidGlassDescription")}
            {liquidGlassEnabled && (
              <span className="glass-transparency-notice">
                {t("settings.liquidGlassRestricted")}
              </span>
            )}
          </p>
        </div>
        <Switch
          id="settings-liquid-glass"
          aria-describedby="settings-liquid-glass-description"
          checked={liquidGlassEnabled}
          onCheckedChange={onChangeLiquidGlass ?? setLiquidGlass}
        />
      </Group>

      {!grouped && <Separator />}

      {/* Interface Language */}
      <Group className="space-y-3">
        <fieldset
          aria-describedby="settings-language-scope"
          className="space-y-3"
        >
          <legend className="text-sm font-semibold text-foreground">
            {t("language.label")}
          </legend>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {SUPPORTED_LOCALES.map((option) => {
              const selected = locale === option;
              const label = t(
                option === "zh-CN" ? "language.zhCN" : "language.en",
              );
              const desc = t(
                option === "zh-CN"
                  ? "settings.languageDesc.zhCN"
                  : "settings.languageDesc.en",
              );
              const descId = `settings-language-desc-${option}`;

              return (
                <label
                  key={option}
                  className={cn(
                    "flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-3 transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring/50",
                    selected
                      ? "border-primary bg-brand-soft/75"
                      : "border-border bg-card hover:border-input hover:bg-accent/50",
                  )}
                >
                  <input
                    type="radio"
                    name="settings-language"
                    value={option}
                    checked={selected}
                    aria-label={label}
                    aria-describedby={descId}
                    onChange={() => onChangeLocale(option)}
                    className="sr-only"
                  />
                  <span className="flex min-w-0 items-center gap-3">
                    <span
                      aria-hidden="true"
                      className={cn(
                        "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border text-xs font-semibold",
                        selected
                          ? "border-primary/30 bg-brand-badge-bg text-primary"
                          : "border-border bg-sidebar text-text-secondary",
                      )}
                    >
                      {option === "zh-CN"
                        ? t("language.compactZh")
                        : t("language.compactEn")}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-foreground">
                        {label}
                      </span>
                      <span
                        id={descId}
                        aria-hidden="true"
                        className="block text-[11px] text-muted-foreground"
                      >
                        {desc}
                      </span>
                    </span>
                  </span>
                  <span
                    aria-hidden="true"
                    className={cn(
                      "flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors",
                      selected
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-input bg-background",
                    )}
                  >
                    {selected && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
        <p
          id="settings-language-scope"
          className="text-xs text-muted-foreground"
        >
          {t("language.syncHint")}
        </p>
      </Group>

      {sidebarPreferences && (
        <>
          {!grouped && <Separator />}
          <Group className="space-y-4">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">{t("sidebar.collapseMode")}</h3>
                <Badge variant="outline" className="gap-1 text-[11px]">
                  <Monitor className="size-3" />{t("settings.scope.browser")}
                </Badge>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{t("sidebar.collapseHint")}</p>
            </div>
            {(["workspace", "admin"] as const).map(area => {
              if (area === "admin" && sidebarPreferences.area !== "admin" && !admin) return null;
              return (
                <fieldset key={area} className="min-w-0 space-y-2">
                  <legend className="text-sm font-medium">
                    {t(area === "workspace" ? "sidebar.workspaces" : "admin.title")}
                  </legend>
                  <div className="grid grid-cols-2 gap-3">
                    {(["icons", "hidden"] as const).map(mode => {
                      const selected = sidebarPreferences.modes[area] === mode;
                      return (
                        <label
                          key={mode}
                          className={cn(
                            "flex cursor-pointer flex-col items-center gap-2 rounded-xl border p-2 has-focus-visible:ring-2 has-focus-visible:ring-ring/50",
                            selected ? "border-primary bg-brand-soft/75 text-primary" : "border-border bg-card text-text-secondary hover:bg-accent",
                          )}
                        >
                          <span aria-hidden="true" className="flex h-14 w-full max-w-36 overflow-hidden rounded-md border border-border bg-background">
                            {mode === "icons" && (
                              <span className="flex w-5 flex-col items-center justify-evenly border-r border-border bg-sidebar">
                                <span className="size-1.5 rounded-sm bg-current/40" />
                                <span className="size-1.5 rounded-sm bg-current" />
                                <span className="size-1.5 rounded-sm bg-current/40" />
                              </span>
                            )}
                            <span className="flex flex-1 flex-col justify-evenly px-2">
                              <span className="h-1.5 w-2/5 rounded bg-current/70" />
                              <span className="h-1 rounded bg-current/20" />
                              <span className="h-1 w-4/5 rounded bg-current/20" />
                            </span>
                          </span>
                          <span className="flex items-center gap-1.5 text-xs font-medium">
                            <input
                              type="radio"
                              name={`sidebar-${area}`}
                              value={mode}
                              checked={selected}
                              className="accent-primary"
                              onChange={() => sidebarPreferences.setMode(area, mode)}
                            />
                            {t(`sidebar.${mode}`)}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
              );
            })}
          </Group>
        </>
      )}
    </div>
  );
}
