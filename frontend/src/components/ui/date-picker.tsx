import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { constructFrom, getWeek, startOfDay } from "date-fns";
import { enUS, zhCN } from "date-fns/locale";
import { Calendar as CalendarIcon, Clock } from "lucide-react";
import { TZDate, type DateLib } from "react-day-picker";
import { cn } from "@/lib/utils";
import { useI18n, type AppLocale } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

const PURE_YMD_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const STRICT_TIME_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

interface LocalDateTimeSnapshot {
  year: number;
  month: number;
  day: number;
  time: string;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function pad4(n: number): string {
  return String(n).padStart(4, "0");
}

function buildLocalDate(year: number, monthIndex: number, day: number): Date {
  const d = new Date(year, monthIndex, day);
  if (year >= 0 && year < 100) {
    d.setFullYear(year, monthIndex, day);
    d.setHours(0, 0, 0, 0);
  }
  return d;
}

function parseIsoToDate(
  iso: string | null | undefined,
  timeZone?: string,
): Date | undefined {
  if (!iso) return undefined;
  const timestamp = Date.parse(iso);
  if (Number.isNaN(timestamp)) return undefined;
  return timeZone ? new TZDate(timestamp, timeZone) : new Date(timestamp);
}

function parseYmdToDate(value: string | null | undefined): Date | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  const match = PURE_YMD_REGEX.exec(trimmed);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const d = buildLocalDate(year, month - 1, day);
    if (
      Number.isNaN(d.getTime()) ||
      d.getFullYear() !== year ||
      d.getMonth() !== month - 1 ||
      d.getDate() !== day
    ) {
      return undefined;
    }
    return d;
  }

  const parsed = parseIsoToDate(trimmed);
  if (!parsed) return undefined;
  return buildLocalDate(
    parsed.getFullYear(),
    parsed.getMonth(),
    parsed.getDate(),
  );
}

function formatYmd(date: Date): string {
  return `${pad4(date.getFullYear())}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function extractTimeString(
  date: Date | undefined,
  fallback: string,
): string {
  if (!date) return fallback;
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function parseStrictTime(
  raw: string,
): { hours: number; minutes: number } | null {
  const match = STRICT_TIME_REGEX.exec(raw.trim());
  if (!match) return null;
  return {
    hours: Number(match[1]),
    minutes: Number(match[2]),
  };
}

function buildExactLocalDateTime(
  date: Date,
  hours: number,
  minutes: number,
): Date | null {
  const year = date.getFullYear();
  const month = date.getMonth();
  const day = date.getDate();
  const combined = constructFrom(date, date.getTime());
  combined.setHours(hours, minutes, 0, 0);
  if (
    Number.isNaN(combined.getTime()) ||
    combined.getFullYear() !== year ||
    combined.getMonth() !== month ||
    combined.getDate() !== day ||
    combined.getHours() !== hours ||
    combined.getMinutes() !== minutes
  ) {
    return null;
  }
  return combined;
}

const EMPTY_PRESETS: readonly { label: string; getValue: () => string }[] = [];
const EN_MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

function formatTriggerDate(date: Date, locale: AppLocale): string {
  const year = pad4(date.getFullYear());
  const month = date.getMonth();
  const day = date.getDate();
  if (locale === "zh-CN") {
    return `${year}年${month + 1}月${day}日`;
  }
  return `${EN_MONTHS_SHORT[month]} ${day}, ${year}`;
}

function formatTriggerDateTime(date: Date, locale: AppLocale): string {
  return `${formatTriggerDate(date, locale)} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function useInstantTriggerHandlers(
  open: boolean,
  disabled: boolean,
  onOpenChange: (nextOpen: boolean) => void,
) {
  const skipNextClickRef = useRef(false);
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      cleanupRef.current?.();
      cleanupRef.current = null;
    };
  }, []);

  const onPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>) => {
      if (
        disabled ||
        event.button !== 0 ||
        event.ctrlKey ||
        (event.pointerType && event.pointerType !== "mouse")
      ) {
        return;
      }
      // Open immediately on mouse pointerdown to match adjacent Select triggers.
      event.preventDefault();
      skipNextClickRef.current = true;
      cleanupRef.current?.();

      let timerId: number | undefined;
      const clearListeners = () => {
        window.removeEventListener("pointerup", scheduleReset);
        window.removeEventListener("pointercancel", scheduleReset);
      };
      const scheduleReset = () => {
        clearListeners();
        timerId = window.setTimeout(() => {
          skipNextClickRef.current = false;
        }, 0);
      };
      cleanupRef.current = () => {
        clearListeners();
        if (timerId !== undefined) {
          window.clearTimeout(timerId);
        }
      };

      window.addEventListener("pointerup", scheduleReset, { once: true });
      window.addEventListener("pointercancel", scheduleReset, { once: true });
      onOpenChange(!open);
    },
    [disabled, onOpenChange, open],
  );

  const onClick = useCallback((event: ReactMouseEvent<HTMLButtonElement>) => {
    if (skipNextClickRef.current) {
      skipNextClickRef.current = false;
      cleanupRef.current?.();
      cleanupRef.current = null;
      event.preventDefault();
    }
  }, []);

  return { onPointerDown, onClick };
}

function isSameCalendarDay(
  a: Date | undefined,
  b: Date | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function createZonedCalendarDateLib(weekStartsOn: number): Partial<DateLib> {
  let cachedWeekStart = NaN;
  let cachedWeekNumber = 0;

  return {
    // DayPicker has already converted both dates to the calendar's time zone.
    isSameDay: isSameCalendarDay,
    isSameMonth: (a, b) =>
      a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth(),
    getWeek(date, options) {
      // Use the calendar date as the cache key and compute the zoned week once per row.
      const start = new Date(0);
      const dayOffset = (date.getDay() - weekStartsOn + 7) % 7;
      const weekStart = start.setUTCFullYear(
        date.getFullYear(),
        date.getMonth(),
        date.getDate() - dayOffset,
      );
      if (weekStart !== cachedWeekStart) {
        cachedWeekNumber = getWeek(date, options);
        cachedWeekStart = weekStart;
      }
      return cachedWeekNumber;
    },
  };
}

export interface DatePickerProps {
  id?: string;
  value: string | null; // ISO string or YYYY-MM-DD
  onChange: (ymd: string | null) => void;
  placeholder?: string;
  ariaLabel?: string;
  popoverAriaLabel?: string;
  disabled?: boolean;
  modal?: boolean;
  className?: string;
}

export const DatePicker = memo(function DatePicker({
  id,
  value,
  onChange,
  placeholder,
  ariaLabel,
  popoverAriaLabel,
  disabled = false,
  modal = false,
  className,
}: DatePickerProps) {
  const { locale, t } = useI18n();
  const [open, setOpen] = useState(false);
  const dfLocale = locale === "zh-CN" ? zhCN : enUS;
  const selectedDate = useMemo(() => parseYmdToDate(value), [value]);

  const triggerHandlers = useInstantTriggerHandlers(open, disabled, setOpen);

  const formattedLabel = selectedDate
    ? formatTriggerDate(selectedDate, locale)
    : (placeholder ?? t("datePicker.selectDate"));

  const resolvedPopoverAriaLabel =
    popoverAriaLabel ?? ariaLabel ?? t("datePicker.selectDate");

  return (
    <Popover open={open} onOpenChange={setOpen} modal={modal}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          aria-label={ariaLabel}
          onPointerDown={triggerHandlers.onPointerDown}
          onClick={triggerHandlers.onClick}
          className={cn(
            "tabular-nums h-8 w-full justify-start gap-2 px-2.5 text-left text-xs font-normal",
            !selectedDate && "text-muted-foreground",
            className,
          )}
        >
          <CalendarIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">{formattedLabel}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        animated={false}
        aria-label={resolvedPopoverAriaLabel}
        className="w-auto p-2.5 shadow-[var(--shadow-md)]"
      >
        <Calendar
          mode="single"
          locale={dfLocale}
          selected={selectedDate}
          defaultMonth={selectedDate}
          onSelect={(day) => {
            if (day) {
              onChange(formatYmd(day));
              setOpen(false);
            }
          }}
        />
        <div className="mt-2 flex items-center justify-between gap-2 border-t border-border pt-2">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => {
              onChange(formatYmd(new Date()));
              setOpen(false);
            }}
          >
            {t("datePicker.today")}
          </Button>
          {selectedDate && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="text-muted-foreground hover:text-destructive"
              onClick={() => {
                onChange(null);
                setOpen(false);
              }}
            >
              {t("common.clear")}
            </Button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
});

export interface DateTimePickerProps {
  id?: string;
  value: string | null; // ISO string
  onCommit: (iso: string | null) => void;
  defaultTime?: string; // e.g., "23:59" or "09:00"
  timeZone?: string;
  presets?: readonly { label: string; getValue: () => string }[];
  placeholder?: string;
  ariaLabel?: string;
  popoverAriaLabel?: string;
  disabled?: boolean;
  modal?: boolean;
  className?: string;
}

export const DateTimePicker = memo(function DateTimePicker({
  id,
  value,
  onCommit,
  defaultTime = "23:59",
  timeZone: configuredTimeZone,
  presets = EMPTY_PRESETS,
  placeholder,
  ariaLabel,
  popoverAriaLabel,
  disabled = false,
  modal = false,
  className,
}: DateTimePickerProps) {
  const { locale, t } = useI18n();
  const [open, setOpen] = useState(false);
  const dfLocale = locale === "zh-CN" ? zhCN : enUS;
  // In the browser's own time zone, native dates avoid conversions for every calendar day.
  const timeZone =
    configuredTimeZone &&
    configuredTimeZone !== Intl.DateTimeFormat().resolvedOptions().timeZone
      ? configuredTimeZone
      : undefined;
  const committedDate = useMemo(
    () => parseIsoToDate(value, timeZone),
    [value, timeZone],
  );
  const syncKey = `${value ?? ""}\0${defaultTime}\0${timeZone ?? ""}`;

  const [draftDate, setDraftDate] = useState<Date | undefined>(() =>
    committedDate ? startOfDay(committedDate) : undefined,
  );
  const [draftTime, setDraftTime] = useState<string>(() =>
    extractTimeString(committedDate, defaultTime),
  );
  const initialSnapshotRef = useRef<LocalDateTimeSnapshot | null>(
    committedDate
      ? {
          year: committedDate.getFullYear(),
          month: committedDate.getMonth(),
          day: committedDate.getDate(),
          time: extractTimeString(committedDate, defaultTime),
        }
      : null,
  );
  const lastSyncedKeyRef = useRef(syncKey);

  const syncDraftFromValue = useCallback(() => {
    const timeStr = extractTimeString(committedDate, defaultTime);
    setDraftDate(committedDate ? startOfDay(committedDate) : undefined);
    setDraftTime((prev) => (prev === timeStr ? prev : timeStr));
    initialSnapshotRef.current = committedDate
      ? {
          year: committedDate.getFullYear(),
          month: committedDate.getMonth(),
          day: committedDate.getDate(),
          time: timeStr,
        }
      : null;
    lastSyncedKeyRef.current = syncKey;
  }, [committedDate, defaultTime, syncKey]);

  // Only resync on external prop changes while open; opening syncs in handleOpenChange.
  useEffect(() => {
    if (!open) return;
    if (lastSyncedKeyRef.current !== syncKey) {
      syncDraftFromValue();
    }
  }, [open, syncKey, syncDraftFromValue]);

  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (nextOpen) {
        syncDraftFromValue();
      }
      setOpen(nextOpen);
    },
    [syncDraftFromValue],
  );

  const handleSelectDay = useCallback((day: Date | undefined) => {
    if (!day) return;
    const nextDate = startOfDay(day);
    setDraftDate((prev) =>
      isSameCalendarDay(prev, nextDate) ? prev : nextDate,
    );
  }, []);

  const triggerHandlers = useInstantTriggerHandlers(
    open,
    disabled,
    handleOpenChange,
  );

  const formattedLabel = committedDate
    ? formatTriggerDateTime(committedDate, locale)
    : (placeholder ?? t("datePicker.selectDateTime"));

  const calendarDateLib = useMemo(
    () =>
      timeZone
        ? createZonedCalendarDateLib(dfLocale.options?.weekStartsOn ?? 0)
        : undefined,
    [dfLocale, timeZone],
  );

  // Keep time edits from rendering the calendar grid again.
  const calendar = useMemo(
    () => (
      <Calendar
        mode="single"
        locale={dfLocale}
        timeZone={timeZone}
        dateLib={calendarDateLib}
        selected={draftDate}
        defaultMonth={draftDate ?? committedDate}
        onSelect={handleSelectDay}
      />
    ),
    [calendarDateLib, committedDate, dfLocale, draftDate, handleSelectDay, timeZone],
  );

  const snap = initialSnapshotRef.current;
  const isUnchangedFromInitial = Boolean(
    snap &&
      draftDate &&
      draftDate.getFullYear() === snap.year &&
      draftDate.getMonth() === snap.month &&
      draftDate.getDate() === snap.day &&
      draftTime.trim() === snap.time,
  );

  const parsedTime = parseStrictTime(draftTime);
  const validatedCombined =
    draftDate && parsedTime
      ? buildExactLocalDateTime(draftDate, parsedTime.hours, parsedTime.minutes)
      : null;

  let validationError: string | null = null;
  if (draftDate) {
    if (!parsedTime) {
      validationError = t("datePicker.invalidTime");
    } else if (!isUnchangedFromInitial && !validatedCombined) {
      validationError = t("datePicker.nonexistentDstTime");
    }
  } else if (draftTime.trim() !== "" && !parsedTime) {
    validationError = t("datePicker.invalidTime");
  }

  const handleApply = () => {
    if (!draftDate) {
      if (value !== null) {
        onCommit(null);
      }
      setOpen(false);
      return;
    }

    if (isUnchangedFromInitial) {
      // Preserve exact original ISO string (including seconds, ms, and DST offset)
      setOpen(false);
      return;
    }

    if (!parsedTime || !validatedCombined) {
      return;
    }

    const nextIso = new Date(validatedCombined.getTime()).toISOString();
    setOpen(false);
    if (nextIso !== value) {
      onCommit(nextIso);
    }
  };

  const handleClear = () => {
    setDraftDate(undefined);
    setDraftTime(defaultTime);
    initialSnapshotRef.current = null;
    setOpen(false);
    if (value !== null) {
      onCommit(null);
    }
  };

  const timeInputId = id ? `${id}-time` : undefined;
  const resolvedPopoverAriaLabel =
    popoverAriaLabel ?? ariaLabel ?? t("datePicker.selectDateTime");

  return (
    <Popover open={open} onOpenChange={handleOpenChange} modal={modal}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          aria-label={ariaLabel}
          aria-description={
            ariaLabel && committedDate ? formattedLabel : undefined
          }
          onPointerDown={triggerHandlers.onPointerDown}
          onClick={triggerHandlers.onClick}
          className={cn(
            "tabular-nums h-8 w-full justify-start gap-2 px-2.5 text-left text-xs font-normal",
            !committedDate && "text-muted-foreground",
            className,
          )}
        >
          <CalendarIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">{formattedLabel}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        animated={false}
        aria-label={resolvedPopoverAriaLabel}
        className="w-auto p-2.5 shadow-[var(--shadow-md)]"
      >
        {presets.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1 border-b border-border pb-2">
            {presets.map(({ label, getValue }) => (
              <Button
                key={label}
                type="button"
                variant="outline"
                size="xs"
                onClick={() => {
                  setOpen(false);
                  onCommit(getValue());
                }}
              >
                {label}
              </Button>
            ))}
          </div>
        )}
        {calendar}
        <div className="mt-2 space-y-2.5 border-t border-border pt-2.5">
          <div className="flex items-center justify-between gap-2">
            <Label
              htmlFor={timeInputId}
              className="text-[11px] text-muted-foreground"
            >
              <Clock className="h-3.5 w-3.5" />
              {t("datePicker.timeLabel")}
            </Label>
            <Input
              id={timeInputId}
              type="time"
              aria-label={t("datePicker.timeLabel")}
              aria-invalid={Boolean(validationError) || undefined}
              value={draftTime}
              onChange={(e) => {
                const nextValue = e.target.value;
                setDraftTime(nextValue);
                if (!draftDate && nextValue.trim() !== "") {
                  const now = timeZone
                    ? new TZDate(Date.now(), timeZone)
                    : new Date();
                  setDraftDate(startOfDay(now));
                }
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleApply();
                }
              }}
              className="tabular-nums h-7 w-28 px-2 py-1 text-xs"
            />
          </div>

          {validationError && (
            <p
              role="alert"
              className="max-w-[232px] text-[11px] leading-snug text-destructive"
            >
              {validationError}
            </p>
          )}

          <div className="flex items-center justify-between gap-2">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="text-muted-foreground hover:text-destructive"
              onClick={handleClear}
              disabled={!draftDate && !committedDate}
            >
              {t("common.clear")}
            </Button>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => setOpen(false)}
              >
                {t("common.cancel")}
              </Button>
              <Button
                type="button"
                variant="default"
                size="xs"
                onClick={handleApply}
                disabled={(!draftDate && !committedDate) || Boolean(validationError)}
              >
                {t("common.apply")}
              </Button>
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
});
