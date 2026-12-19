import { memo, useMemo, type ComponentProps } from "react";
import { enUS, zhCN } from "date-fns/locale";
import {
  DayPicker,
  getDefaultClassNames,
  type ChevronProps,
  type CustomComponents,
  type Formatters,
  type Labels,
} from "react-day-picker";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from "lucide-react";
import { useI18n, type AppLocale } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";

export type CalendarProps = ComponentProps<typeof DayPicker>;

const ZH_WEEKDAYS_SHORT = ["日", "一", "二", "三", "四", "五", "六"] as const;
const EN_WEEKDAYS_SHORT = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"] as const;
const ZH_WEEKDAYS_LONG = [
  "星期日",
  "星期一",
  "星期二",
  "星期三",
  "星期四",
  "星期五",
  "星期六",
] as const;
const EN_WEEKDAYS_LONG = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;
const EN_MONTHS_LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

function pad4(n: number): string {
  return String(n).padStart(4, "0");
}

function formatDayBaseFast(date: Date, appLocale: AppLocale): string {
  const year = pad4(date.getFullYear());
  const month = date.getMonth();
  const day = date.getDate();
  const weekday = date.getDay();
  if (appLocale === "zh-CN") {
    return `${year}年${month + 1}月${day}日 ${ZH_WEEKDAYS_LONG[weekday]}`;
  }
  return `${EN_WEEKDAYS_LONG[weekday]}, ${EN_MONTHS_LONG[month]} ${day}, ${year}`;
}

function formatMonthCaptionFast(date: Date, appLocale: AppLocale): string {
  const year = pad4(date.getFullYear());
  const month = date.getMonth();
  if (appLocale === "zh-CN") {
    return `${year}年${month + 1}月`;
  }
  return `${EN_MONTHS_LONG[month]} ${year}`;
}

function formatWeekdayLongFast(date: Date, appLocale: AppLocale): string {
  const weekday = date.getDay();
  return appLocale === "zh-CN"
    ? ZH_WEEKDAYS_LONG[weekday]
    : EN_WEEKDAYS_LONG[weekday];
}

function formatWeekdayShortFast(date: Date, appLocale: AppLocale): string {
  const weekday = date.getDay();
  return appLocale === "zh-CN"
    ? ZH_WEEKDAYS_SHORT[weekday]
    : EN_WEEKDAYS_SHORT[weekday];
}

function formatDayNumberFast(date: Date): string {
  return String(date.getDate());
}

function CalendarChevron({
  orientation,
  className: chevronClassName,
  ...iconProps
}: ChevronProps) {
  if (orientation === "left") {
    return (
      <ChevronLeft className={cn("h-4 w-4", chevronClassName)} {...iconProps} />
    );
  }
  if (orientation === "up") {
    return (
      <ChevronUp className={cn("h-4 w-4", chevronClassName)} {...iconProps} />
    );
  }
  if (orientation === "down") {
    return (
      <ChevronDown className={cn("h-4 w-4", chevronClassName)} {...iconProps} />
    );
  }
  return (
    <ChevronRight className={cn("h-4 w-4", chevronClassName)} {...iconProps} />
  );
}

const DEFAULT_CALENDAR_COMPONENTS: Partial<CustomComponents> = {
  Chevron: CalendarChevron,
};

const DEFAULT_RDP_CLASS_NAMES = getDefaultClassNames();
const BASE_CALENDAR_CLASS_NAMES: CalendarProps["classNames"] = {
  root: cn("w-fit", DEFAULT_RDP_CLASS_NAMES.root),
  months: cn("relative flex flex-col gap-3", DEFAULT_RDP_CLASS_NAMES.months),
  month: cn("flex w-full flex-col gap-2.5", DEFAULT_RDP_CLASS_NAMES.month),
  nav: cn(
    "absolute inset-x-0 top-0 flex w-full items-center justify-between gap-1",
    DEFAULT_RDP_CLASS_NAMES.nav,
  ),
  button_previous: cn(
    buttonVariants({ variant: "ghost", size: "icon-sm" }),
    "z-10 h-7 w-7 p-0 text-text-secondary hover:text-foreground",
    DEFAULT_RDP_CLASS_NAMES.button_previous,
  ),
  button_next: cn(
    buttonVariants({ variant: "ghost", size: "icon-sm" }),
    "z-10 h-7 w-7 p-0 text-text-secondary hover:text-foreground",
    DEFAULT_RDP_CLASS_NAMES.button_next,
  ),
  month_caption: cn(
    "flex h-7 w-full items-center justify-center px-8",
    DEFAULT_RDP_CLASS_NAMES.month_caption,
  ),
  caption_label: cn(
    "text-xs font-semibold text-foreground",
    DEFAULT_RDP_CLASS_NAMES.caption_label,
  ),
  month_grid: cn("w-full border-collapse", DEFAULT_RDP_CLASS_NAMES.month_grid),
  weekdays: cn("flex", DEFAULT_RDP_CLASS_NAMES.weekdays),
  weekday: cn(
    "w-8 rounded-md text-center text-[11px] font-medium text-muted-foreground",
    DEFAULT_RDP_CLASS_NAMES.weekday,
  ),
  week: cn("mt-1 flex w-full", DEFAULT_RDP_CLASS_NAMES.week),
  day: cn(
    "relative h-8 w-8 p-0 text-center text-xs focus-within:relative focus-within:z-20",
    DEFAULT_RDP_CLASS_NAMES.day,
  ),
  day_button: cn(
    "inline-flex h-8 w-8 items-center justify-center rounded-lg text-xs font-normal text-foreground outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring/50",
    DEFAULT_RDP_CLASS_NAMES.day_button,
  ),
  today: cn(
    "[&>button]:bg-brand-badge-bg [&>button]:font-semibold [&>button]:text-primary",
    DEFAULT_RDP_CLASS_NAMES.today,
  ),
  selected: cn(
    "[&>button]:bg-primary [&>button]:font-semibold [&>button]:text-primary-foreground [&>button]:hover:bg-primary-hover [&>button]:hover:text-primary-foreground",
    DEFAULT_RDP_CLASS_NAMES.selected,
  ),
  outside: cn(
    "[&>button]:text-muted-foreground",
    DEFAULT_RDP_CLASS_NAMES.outside,
  ),
  disabled: cn(
    "[&>button]:pointer-events-none [&>button]:opacity-35",
    DEFAULT_RDP_CLASS_NAMES.disabled,
  ),
  hidden: cn("invisible", DEFAULT_RDP_CLASS_NAMES.hidden),
};

export const Calendar = memo(function Calendar({
  className,
  classNames,
  components,
  formatters,
  labels,
  locale: localeProp,
  showOutsideDays = true,
  ...props
}: CalendarProps) {
  const { locale: appLocale, t } = useI18n();
  const dfLocale = localeProp ?? (appLocale === "zh-CN" ? zhCN : enUS);

  const mergedLabels = useMemo<Partial<Labels>>(() => {
    const todaySuffixText = t("datePicker.todaySuffix");
    const selectedSuffixText = t("datePicker.selectedSuffix");
    const navLabel = t("datePicker.calendarNav");
    const previousLabel = t("datePicker.previousMonth");
    const nextLabel = t("datePicker.nextMonth");
    const selectMonthLabel = t("datePicker.selectMonth");
    const selectYearLabel = t("datePicker.selectYear");
    const weekNumberHeaderLabel = t("datePicker.weekNumberHeader");

    const formatDayAriaLabel = (
      date: Date,
      modifiers?: { today?: boolean; selected?: boolean },
    ) => {
      const base = formatDayBaseFast(date, appLocale);
      const todaySuffix = modifiers?.today ? todaySuffixText : "";
      const selectedSuffix = modifiers?.selected ? selectedSuffixText : "";
      return `${base}${todaySuffix}${selectedSuffix}`;
    };

    const localizedLabels: Partial<Labels> = {
      labelNav: () => navLabel,
      labelPrevious: () => previousLabel,
      labelNext: () => nextLabel,
      labelMonthDropdown: () => selectMonthLabel,
      labelYearDropdown: () => selectYearLabel,
      labelGrid: (date) => formatMonthCaptionFast(date, appLocale),
      labelGridcell: formatDayAriaLabel,
      labelDayButton: formatDayAriaLabel,
      labelWeekday: (date) => formatWeekdayLongFast(date, appLocale),
      labelWeekNumberHeader: () => weekNumberHeaderLabel,
      labelWeekNumber: (weekNumber) =>
        t("datePicker.weekNumber", { week: weekNumber }),
    };

    return labels ? { ...localizedLabels, ...labels } : localizedLabels;
  }, [appLocale, labels, t]);

  const mergedFormatters = useMemo<Partial<Formatters>>(() => {
    const baseFormatters: Partial<Formatters> = {
      formatCaption: (date) => formatMonthCaptionFast(date, appLocale),
      formatDay: formatDayNumberFast,
      formatWeekdayName: (date) => formatWeekdayShortFast(date, appLocale),
    };
    return formatters ? { ...baseFormatters, ...formatters } : baseFormatters;
  }, [appLocale, formatters]);

  const mergedClassNames = useMemo(
    () =>
      classNames
        ? { ...BASE_CALENDAR_CLASS_NAMES, ...classNames }
        : BASE_CALENDAR_CLASS_NAMES,
    [classNames],
  );

  const mergedComponents = useMemo(
    () =>
      components
        ? { ...DEFAULT_CALENDAR_COMPONENTS, ...components }
        : DEFAULT_CALENDAR_COMPONENTS,
    [components],
  );

  const rootClassName = useMemo(
    () => (className ? cn("p-1.5 select-none", className) : "p-1.5 select-none"),
    [className],
  );

  return (
    <DayPicker
      formatters={mergedFormatters}
      showOutsideDays={showOutsideDays}
      locale={dfLocale}
      labels={mergedLabels}
      className={rootClassName}
      classNames={mergedClassNames}
      components={mergedComponents}
      {...props}
    />
  );
});
