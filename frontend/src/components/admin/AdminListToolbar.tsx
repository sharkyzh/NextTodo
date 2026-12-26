import { useRef, type ReactNode, type RefObject } from "react";
import { ArrowDownWideNarrow, CalendarDays, ChevronDown, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useI18n } from "@/lib/i18n";
import { useIsDesktop, useMediaQuery } from "@/lib/useMediaQuery";
import { cn } from "@/lib/utils";
import { filterChipClass, FilterToolbar, MobileFilters } from "@/components/FilterToolbar";
import { SearchField, useAdmin } from "./AdminControls";

const toolbarTrigger = "h-9 bg-card text-xs font-normal text-text-secondary shadow-none hover:bg-accent data-[state=open]:bg-accent";

type Option<T> = { value: T; label: string };

type FilterField<F> = {
  [K in keyof F]: {
    key: K;
    label: string;
    ariaLabel?: string;
    all: string;
    options: Option<F[K]>[];
    formatValue?: (label: string) => string;
  };
}[keyof F];

function ClearFilter({ label, trigger, clear }: {
  label: string;
  trigger: RefObject<HTMLButtonElement | null>;
  clear: () => void;
}) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      className="grid h-9 w-7 shrink-0 place-items-center rounded-r-lg border border-l-0 border-primary/50 bg-active-surface text-primary hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-ring"
      aria-label={t("admin.clearFilter", { filter: label })}
      onClick={() => {
        trigger.current?.focus();
        clear();
      }}
    >
      <X className="size-3.5" aria-hidden="true" />
    </button>
  );
}

function FilterSelect<F extends Record<string, string>>({
  field, filters, empty, onChange, desktop,
}: {
  field: FilterField<F>;
  filters: F;
  empty: F;
  onChange: (filters: F) => void;
  desktop: boolean;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const { key, label, options, formatValue } = field;
  const selected = options.find((item) => item.value === filters[key]);
  const clear = () => onChange({ ...filters, [key]: empty[key] });

  return (
    <div className="flex items-center justify-between gap-2 text-xs text-text-secondary">
      {!desktop && <span>{label}</span>}
      <div className={cn("flex items-center rounded-lg", selected && "bg-brand-soft text-primary")}>
        <Select
          value={selected?.value ?? "all"}
          onValueChange={(value) => {
            const option = options.find((item) => item.value === value);
            if (option) onChange({ ...filters, [key]: option.value });
            else if (value === "all") clear();
          }}
        >
          <SelectTrigger
            ref={trigger}
            aria-label={field.ariaLabel ?? label}
            data-filter-active={selected ? true : undefined}
            className={cn(
              desktop ? [toolbarTrigger, "max-w-48"] : "h-11 w-36 shadow-none",
              desktop && selected && "rounded-r-none border-r-0 pr-1 [&_svg]:hidden",
            )}
          >
            <SelectValue>
              {desktop && selected && formatValue ? formatValue(selected.label) : undefined}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{field.all}</SelectItem>
            {options.map((item) => (
              <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {desktop && selected && (
          <ClearFilter label={label} trigger={trigger} clear={clear} />
        )}
      </div>
    </div>
  );
}

type AdminFilterProps<F> = {
  filters: F;
  empty: F;
  fields: FilterField<F>[];
  onChange: (filters: F) => void;
  dateFilter?: {
    label: string;
    value: string;
    clear: () => void;
    render: (filters: F, update: (filters: F) => void) => ReactNode;
  };
};

export function AdminFilters<F extends Record<string, string>>({
  filters, empty, fields, onChange, dateFilter,
}: AdminFilterProps<F>) {
  const { t } = useI18n();
  const desktop = useIsDesktop();
  const trigger = useRef<HTMLButtonElement>(null);

  const renderSelects = (value: F, update: (next: F) => void) => fields.map((field) => (
    <FilterSelect
      key={String(field.key)}
      field={field}
      desktop={desktop}
      filters={value}
      empty={empty}
      onChange={update}
    />
  ));
  const chips = fields.flatMap(({ key, label, options, formatValue }) => {
    const selected = options.find((item) => item.value === filters[key]);
    return selected ? [{
      label,
      value: formatValue ? formatValue(selected.label) : selected.label,
      clear: () => onChange({ ...filters, [key]: empty[key] }),
    }] : [];
  });
  if (dateFilter?.value) chips.push(dateFilter);
  const range = dateFilter?.value;

  return (
    <>
      {desktop ? renderSelects(filters, onChange) : (
        <MobileFilters filters={filters} empty={empty} count={chips.length} onApply={onChange} triggerRef={trigger}>
          {(draft, update) => (
            <>
              {renderSelects(draft, update)}
              {dateFilter?.render(draft, update)}
            </>
          )}
        </MobileFilters>
      )}
      {desktop && dateFilter && (
        <div className="flex items-center">
          <Popover>
            <PopoverTrigger asChild>
              <Button
                ref={trigger}
                variant="outline"
                aria-label={dateFilter.label}
                aria-description={range || undefined}
                className={cn(toolbarTrigger, "gap-1.5 px-2.5", range && "rounded-r-none border-r-0 border-primary/50 bg-active-surface pr-1 text-primary")}
              >
                <CalendarDays className="size-4" aria-hidden="true" />
                <span className="tabular-nums">{range || dateFilter.label}</span>
                {!range && <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden="true" />}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" aria-label={dateFilter.label} className="max-h-[var(--radix-popover-content-available-height)] space-y-3 overflow-auto">
              <p className="text-sm font-medium">{dateFilter.label}</p>
              {dateFilter.render(filters, onChange)}
            </PopoverContent>
          </Popover>
          {range && <ClearFilter label={dateFilter.label} trigger={trigger} clear={dateFilter.clear} />}
        </div>
      )}
      {!desktop && chips.length > 0 && (
        <div className="order-last flex w-full flex-wrap gap-2">
          {chips.map((item) => (
            <button
              key={item.label}
              type="button"
              className={filterChipClass}
              aria-label={t("admin.clearFilter", { filter: item.label }) + " " + item.value}
              onClick={() => {
                trigger.current?.focus();
                item.clear();
              }}
            >
              <span className="truncate">{item.value}</span>
              <X className="size-3.5" aria-hidden="true" />
            </button>
          ))}
        </div>
      )}
    </>
  );
}

export function AdminListToolbar<F extends Record<string, string>, S extends string>({
  query, searchLabel, shortSearchLabel, onQueryChange,
  filters, empty, fields, onChange, dateFilter,
  sort, sortOptions, onSortChange, onReset,
}: AdminFilterProps<F> & {
  query: string;
  searchLabel: string;
  shortSearchLabel: string;
  onQueryChange: (value: string) => void;
  sort: S;
  sortOptions: Option<S>[];
  onSortChange: (value: S) => void;
  onReset?: () => void;
}) {
  const { t } = useAdmin();
  const compactSearch = useMediaQuery("(max-width: 420px), (min-width: 1024px) and (max-width: 1151px)");
  const compactSort = dateFilter?.value || sort !== "newest";

  return (
    <FilterToolbar className="flex flex-wrap items-center gap-1.5 space-y-0">
      <SearchField
        value={query}
        ariaLabel={searchLabel}
        placeholder={compactSearch ? shortSearchLabel : searchLabel}
        onChange={onQueryChange}
        className="min-w-24 lg:mr-1"
      />
      <AdminFilters filters={filters} empty={empty} fields={fields} onChange={onChange} dateFilter={dateFilter} />
      <div className="border-l border-border pl-1.5">
        <Select
          value={sort}
          onValueChange={(value) => {
            const option = sortOptions.find((item) => item.value === value);
            if (option) onSortChange(option.value);
          }}
        >
          <SelectTrigger
            aria-label={t("admin.sortBy")}
            className={cn(
              toolbarTrigger,
              "max-lg:h-11 max-lg:min-w-11 max-lg:[&>svg]:hidden",
              compactSort && "max-xl:[&>svg]:hidden",
              sort !== "newest" && "text-primary",
            )}
          >
            <ArrowDownWideNarrow className="size-4" aria-hidden="true" />
            <span className={cn("max-lg:sr-only", compactSort && "max-xl:sr-only")}>
              <SelectValue />
            </span>
          </SelectTrigger>
          <SelectContent>
            {sortOptions.map((item) => (
              <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {onReset && (
        <Button
          variant="ghost"
          size="icon"
          onClick={onReset}
          className="size-9 max-lg:size-11"
          aria-label={t("common.resetFilters")}
          title={t("common.resetFilters")}
        >
          <RotateCcw className="size-4" aria-hidden="true" />
        </Button>
      )}
    </FilterToolbar>
  );
}
