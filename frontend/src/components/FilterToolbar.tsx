import { useState, type ReactNode, type Ref } from "react";
import { SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export function FilterToolbar({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      data-glass-surface="filter-toolbar"
      className={cn("space-y-2.5 rounded-xl border border-border bg-card/85 p-2", className)}
    >
      {children}
    </div>
  );
}

export const filterChipClass = "inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-lg bg-active-surface px-3 text-xs text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function MobileFilters<T extends object>({
  filters, empty, count, onApply, triggerRef, children,
}: {
  filters: T;
  empty: T;
  count: number;
  onApply: (value: T) => void;
  triggerRef?: Ref<HTMLButtonElement>;
  children: (value: T, update: (next: T) => void) => ReactNode;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<T | null>(null);

  return (
    <Sheet open={draft !== null} onOpenChange={(open) => setDraft(open ? filters : null)}>
      <SheetTrigger asChild>
        <Button
          ref={triggerRef}
          type="button"
          variant="outline"
          aria-label={t("header.filters")}
          aria-description={count > 0 ? t("header.activeFilterCount", { count }) : undefined}
          data-filter-active={count > 0 || undefined}
          className="h-11 min-w-11 gap-1.5 px-2.5 shadow-none"
        >
          <SlidersHorizontal className="size-4" aria-hidden="true" />
          <span className="max-sm:sr-only">{t("header.filters")}</span>
          {count > 0 && <span>{count}</span>}
        </Button>
      </SheetTrigger>
      <SheetContent side="bottom" showCloseButton closeLabel={t("common.close")} aria-describedby={undefined}>
        <SheetTitle className="px-5 py-4">{t("header.filters")}</SheetTitle>
        <div className="min-h-0 space-y-3 overflow-y-auto px-5 pb-4">
          {draft && children(draft, setDraft)}
        </div>
        <div className="flex shrink-0 justify-between border-t border-border px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <Button type="button" variant="ghost" className="h-11" onClick={() => setDraft(empty)}>
            {t("common.resetFilters")}
          </Button>
          <Button type="button" className="h-11" onClick={() => {
            if (draft) onApply(draft);
            setDraft(null);
          }}>
            {t("common.applyFilters")}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
