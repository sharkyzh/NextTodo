import {
  DEFAULT_SMART_VIEWS,
  LIST_DENSITIES,
  TASK_DETAILS_PLACEMENTS,
  TASK_DETAILS_WIDTHS,
  type DefaultSmartView,
  type ListDensity,
  type TaskDetailsPlacement,
  type TaskDetailsWidth,
} from "@contracts/api";
import {
  Calendar,
  CalendarClock,
  Check,
  Cloud,
  Inbox,
  Layers,
  Maximize2,
  PanelRight,
  Square,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { useI18n } from "@/lib/i18n";
import { getSmartViewMeta } from "@/lib/taskMeta";
import { cn } from "@/lib/utils";

interface WorkspacePrefsSectionProps {
  taskDetailsPlacement: TaskDetailsPlacement;
  taskDetailsWidth: TaskDetailsWidth;
  listDensity: ListDensity;
  defaultView: DefaultSmartView;
  onChangeTaskDetailsPlacement: (placement: TaskDetailsPlacement) => void;
  onChangeTaskDetailsWidth: (width: TaskDetailsWidth) => void;
  onChangeListDensity: (density: ListDensity) => void;
  onChangeDefaultView: (view: DefaultSmartView) => void;
}

const DEFAULT_VIEW_ICONS: Record<DefaultSmartView, typeof Calendar> = {
  today: Calendar,
  inbox: Inbox,
  upcoming: CalendarClock,
  all: Layers,
};

function TaskDetailsPreview({
  placement,
  width,
}: {
  placement: TaskDetailsPlacement;
  width: TaskDetailsWidth;
}) {
  const panelPositionClass =
    placement === "right"
      ? width === "wide"
        ? "inset-y-0 right-0 w-7/12 rounded-l-md"
        : "inset-y-0 right-0 w-5/12 rounded-l-md"
      : width === "wide"
        ? "inset-x-[14%] inset-y-[12%] rounded-md"
        : "inset-x-[26%] inset-y-[16%] rounded-md";

  return (
    <div
      aria-hidden="true"
      data-testid="task-details-preview"
      data-placement={placement}
      data-width={width}
      className="relative h-28 overflow-hidden rounded-xl border border-border bg-background sm:h-32"
    >
      {/* Mock sidebar */}
      <div className="absolute inset-y-0 left-0 w-1/4 space-y-2 border-r border-border bg-sidebar p-2.5 sm:p-3">
        <div className="h-1.5 w-3/4 rounded-full bg-primary/50" />
        <div className="h-1 w-full rounded-full bg-input" />
        <div className="h-1 w-4/5 rounded-full bg-input" />
        <div className="h-1 w-3/5 rounded-full bg-input" />
      </div>
      {/* Mock task rows */}
      <div className="absolute inset-y-0 right-0 left-1/4 space-y-2 p-2.5 sm:p-3">
        <div className="mb-2 h-1.5 w-2/5 rounded-full bg-input" />
        <div className="h-3.5 rounded-sm border border-border bg-card" />
        <div className="h-3.5 rounded-sm border border-border bg-card" />
        <div className="h-3.5 rounded-sm border border-border bg-card" />
      </div>
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/15 dark:bg-black/35" />
      {/* Active task details panel dynamically reacting to placement + width */}
      <div
        data-testid="task-details-preview-panel"
        data-placement={placement}
        data-width={width}
        className={cn(
          "absolute flex flex-col justify-between overflow-hidden border border-primary bg-card p-2.5 shadow-[var(--shadow-md)] transition-all duration-200 sm:p-3",
          panelPositionClass,
        )}
      >
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="h-1.5 w-1/2 rounded-full bg-primary/70" />
            <div className="h-1.5 w-3 rounded-full bg-input" />
          </div>
          <div className="h-1 w-4/5 rounded-full bg-input" />
          <div className="h-1 w-3/5 rounded-full bg-input" />
        </div>
        <div className="flex items-center gap-1.5">
          <div className="h-2 w-8 rounded-full bg-brand-soft" />
          <div className="h-2 w-10 rounded-full bg-sidebar" />
        </div>
      </div>
    </div>
  );
}

function DensityMiniPreview({ density }: { density: ListDensity }) {
  const isCompact = density === "compact";
  return (
    <div
      aria-hidden="true"
      className={cn(
        "rounded-lg border border-border bg-background p-2",
        isCompact ? "space-y-1" : "space-y-1.5",
      )}
    >
      {[0, 1, 2].map((idx) => (
        <div
          key={idx}
          className={cn(
            "flex items-center gap-2 rounded-md border border-border bg-card px-2",
            isCompact ? "py-1" : "py-1.5",
          )}
        >
          <span
            className={cn(
              "shrink-0 rounded-full border border-input",
              isCompact ? "h-2 w-2" : "h-2.5 w-2.5",
            )}
          />
          <span
            className={cn(
              "rounded-full bg-foreground/25",
              isCompact ? "h-1" : "h-1.5",
              idx === 0 ? "w-2/3" : idx === 1 ? "w-1/2" : "w-3/5",
            )}
          />
          <span className="ml-auto h-1.5 w-4 rounded-full bg-primary/35" />
        </div>
      ))}
    </div>
  );
}

export function WorkspacePrefsSection({
  taskDetailsPlacement,
  taskDetailsWidth,
  listDensity,
  defaultView,
  onChangeTaskDetailsPlacement,
  onChangeTaskDetailsWidth,
  onChangeListDensity,
  onChangeDefaultView,
}: WorkspacePrefsSectionProps) {
  const { locale, t } = useI18n();

  return (
    <div className="space-y-8">
      {/* Section Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-foreground">
            {t("settings.prefs.title")}
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {t("settings.prefs.description")}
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

      {/* Live Preview + Task Details Placement & Width */}
      <div className="space-y-5">
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground">
            <span>{t("settings.prefs.previewLabel")}</span>
            <span>
              {t(`settings.${taskDetailsPlacement}`)} ·{" "}
              {t(`settings.width.${taskDetailsWidth}`)}
            </span>
          </div>
          <TaskDetailsPreview
            placement={taskDetailsPlacement}
            width={taskDetailsWidth}
          />
        </div>

        {/* Placement */}
        <fieldset
          aria-describedby="settings-task-details-scope"
          className="space-y-2.5"
        >
          <legend className="text-sm font-semibold text-foreground">
            {t("settings.taskDetailsPlacement")}
          </legend>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {TASK_DETAILS_PLACEMENTS.map((option) => {
              const selected = taskDetailsPlacement === option;
              const label = t(`settings.${option}`);
              const descId = `settings-placement-desc-${option}`;
              const Icon = option === "center" ? Square : PanelRight;

              return (
                <label
                  key={option}
                  data-glass-surface="settings-card"
                  className={cn(
                    "flex cursor-pointer items-start justify-between gap-3 rounded-xl border p-3.5 transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring/50",
                    selected
                      ? "border-primary bg-brand-soft/75"
                      : "border-border bg-card hover:border-input hover:bg-accent/50",
                  )}
                >
                  <input
                    type="radio"
                    name="task-details-placement"
                    value={option}
                    checked={selected}
                    aria-label={label}
                    aria-describedby={descId}
                    onChange={() => onChangeTaskDetailsPlacement(option)}
                    className="sr-only"
                  />
                  <span className="flex min-w-0 items-start gap-2.5">
                    <span
                      aria-hidden="true"
                      className={cn(
                        "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border",
                        selected
                          ? "border-primary/30 bg-primary/15 text-primary"
                          : "border-border bg-sidebar text-text-secondary",
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-foreground">
                        {label}
                      </span>
                      <span
                        id={descId}
                        aria-hidden="true"
                        className="mt-0.5 block text-[11px] leading-snug text-muted-foreground"
                      >
                        {t(`settings.placementDesc.${option}`)}
                      </span>
                    </span>
                  </span>
                  <span
                    aria-hidden="true"
                    className={cn(
                      "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors",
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

        {/* Width */}
        <fieldset
          aria-describedby="settings-task-details-scope"
          className="space-y-2.5"
        >
          <legend className="text-sm font-semibold text-foreground">
            {t("settings.taskDetailsWidth")}
          </legend>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {TASK_DETAILS_WIDTHS.map((option) => {
              const selected = taskDetailsWidth === option;
              const label = t(`settings.width.${option}`);
              const descId = `settings-width-desc-${option}`;

              return (
                <label
                  key={option}
                  data-glass-surface="settings-card"
                  className={cn(
                    "flex cursor-pointer items-start justify-between gap-3 rounded-xl border p-3.5 transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring/50",
                    selected
                      ? "border-primary bg-brand-soft/75"
                      : "border-border bg-card hover:border-input hover:bg-accent/50",
                  )}
                >
                  <input
                    type="radio"
                    name="task-details-width"
                    value={option}
                    checked={selected}
                    aria-label={label}
                    aria-describedby={descId}
                    onChange={() => onChangeTaskDetailsWidth(option)}
                    className="sr-only"
                  />
                  <span className="flex min-w-0 items-start gap-2.5">
                    <span
                      aria-hidden="true"
                      className={cn(
                        "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border",
                        selected
                          ? "border-primary/30 bg-primary/15 text-primary"
                          : "border-border bg-sidebar text-text-secondary",
                      )}
                    >
                      <Maximize2
                        className={cn(
                          option === "wide" ? "h-3.5 w-3.5" : "h-3 w-3",
                        )}
                      />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-foreground">
                        {label}
                      </span>
                      <span
                        id={descId}
                        aria-hidden="true"
                        className="mt-0.5 block text-[11px] leading-snug text-muted-foreground"
                      >
                        {t(`settings.widthDesc.${option}`)}
                      </span>
                    </span>
                  </span>
                  <span
                    aria-hidden="true"
                    className={cn(
                      "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors",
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
          id="settings-task-details-scope"
          className="text-xs text-muted-foreground"
        >
          {t("settings.placementScope")}
        </p>
      </div>

      <Separator />

      {/* Task List Density */}
      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-foreground">
          {t("settings.listDensity")}
        </legend>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {LIST_DENSITIES.map((option) => {
            const selected = listDensity === option;
            const label = t(`settings.density.${option}`);
            const descId = `settings-density-desc-${option}`;

            return (
              <label
                key={option}
                data-glass-surface="settings-card"
                className={cn(
                  "flex cursor-pointer flex-col gap-2.5 rounded-xl border p-3 transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring/50",
                  selected
                    ? "border-primary bg-brand-soft/75"
                    : "border-border bg-card hover:border-input hover:bg-accent/50",
                )}
              >
                <input
                  type="radio"
                  name="task-list-density"
                  value={option}
                  checked={selected}
                  aria-label={label}
                  aria-describedby={descId}
                  onChange={() => onChangeListDensity(option)}
                  className="sr-only"
                />
                <DensityMiniPreview density={option} />
                <div className="flex items-start justify-between gap-2 px-0.5">
                  <div>
                    <span className="block text-sm font-medium text-foreground">
                      {label}
                    </span>
                    <span
                      id={descId}
                      aria-hidden="true"
                      className="mt-0.5 block text-[11px] leading-snug text-muted-foreground"
                    >
                      {t(`settings.densityDesc.${option}`)}
                    </span>
                  </div>
                  <span
                    aria-hidden="true"
                    className={cn(
                      "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors",
                      selected
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-input bg-background",
                    )}
                  >
                    {selected && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                  </span>
                </div>
              </label>
            );
          })}
        </div>
      </fieldset>

      <Separator />

      {/* Default Landing View */}
      <div className="space-y-3">
        <fieldset
          aria-describedby="settings-default-view-hint"
          className="space-y-3"
        >
          <legend className="text-sm font-semibold text-foreground">
            {t("settings.defaultView")}
          </legend>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {DEFAULT_SMART_VIEWS.map((view) => {
              const selected = defaultView === view;
              const Icon = DEFAULT_VIEW_ICONS[view];
              const meta = getSmartViewMeta(view, locale);

              return (
                <label
                  key={view}
                  data-glass-surface="settings-card"
                  className={cn(
                    "relative flex cursor-pointer flex-col gap-2 rounded-xl border p-3 transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring/50",
                    selected
                      ? "border-primary bg-brand-soft/75"
                      : "border-border bg-card hover:border-input hover:bg-accent/50",
                  )}
                >
                  <input
                    type="radio"
                    name="default-landing-view"
                    value={view}
                    checked={selected}
                    aria-label={meta.label}
                    onChange={() => onChangeDefaultView(view)}
                    className="sr-only"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <span
                      aria-hidden="true"
                      className={cn(
                        "flex h-7 w-7 items-center justify-center rounded-lg border",
                        selected
                          ? "border-primary/30 bg-primary/15 text-primary"
                          : "border-border bg-sidebar text-text-secondary",
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" />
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
                  <span className="truncate text-xs font-medium text-foreground">
                    {meta.label}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
        <p
          id="settings-default-view-hint"
          className="text-xs text-muted-foreground"
        >
          {t("settings.defaultViewHint")}
        </p>
      </div>
    </div>
  );
}
