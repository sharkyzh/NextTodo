import { useState } from "react";
import { ArrowDown, ArrowDownUp, ArrowUp, Plus, RotateCcw, X } from "lucide-react";
import type { TaskSortRule } from "@contracts/api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n";
import { sortFields } from "@/lib/taskSort";

interface Props {
  rules: TaskSortRule[];
  savedView: boolean;
  chronological: boolean;
  onApply: (rules: TaskSortRule[]) => void;
}

export function TaskSortMenu({ rules, savedView, chronological, onApply }: Props) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(rules);
  const available = sortFields.filter(field => !draft.some(rule => rule.field === field));
  const resetLabel = t(chronological ? "sort.default" : "sort.manual");
  const summary = rules.map(rule => t(`sort.${rule.field}`) + " " + t(`sort.${rule.direction}`)).join(" · ");
  return <Dialog open={open} onOpenChange={next => {
    if (next) setDraft(rules);
    setOpen(next);
  }}>
    <DialogTrigger asChild>
      <Button type="button" variant="ghost" data-filter-active={rules.length || undefined}
        aria-label={t("sort.label")} aria-description={summary || resetLabel} title={summary || t("sort.label")}
        className="h-9 shrink-0 gap-1.5 px-2 text-xs text-text-secondary data-[filter-active]:border max-lg:min-h-11 pointer-coarse:min-h-11">
        <ArrowDownUp className="size-3.5" />
        <span className="max-[380px]:sr-only">{t("sort.label")}</span>
        {rules.length > 0 && <span className="font-semibold tabular-nums">{rules.length}</span>}
      </Button>
    </DialogTrigger>
    <DialogContent aria-describedby={undefined} className="max-h-[88dvh] gap-4 overflow-y-auto sm:max-w-md">
      <DialogTitle>{t("sort.label")}</DialogTitle>
      <p className="text-xs leading-5 text-muted-foreground">{t(savedView ? "sort.savedHint" : "sort.hint")}</p>
      {draft.length > 0 ? <ol className="space-y-1.5">
        {draft.map(({ field, direction }, index) => (
          <li key={field} className="flex items-center gap-1 rounded-lg border border-border bg-surface pl-2 text-xs">
            <span className="w-4 text-center tabular-nums text-muted-foreground">{index + 1}</span>
            <span className="min-w-0 flex-1 font-medium">{t(`sort.${field}`)}</span>
            <Button type="button" variant="ghost" className="gap-1 px-2 text-xs max-lg:min-h-11 pointer-coarse:min-h-11"
              onClick={() => setDraft(draft.map(rule => rule.field === field
                ? { field, direction: direction === "asc" ? "desc" : "asc" } : rule))}>
              {direction === "asc" ? <ArrowUp /> : <ArrowDown />}{t(`sort.${direction}`)}
            </Button>
            <Button type="button" variant="ghost" size="icon" className="max-lg:size-11 pointer-coarse:size-11"
              aria-label={t("sort.remove", { field: t(`sort.${field}`) })}
              onClick={() => setDraft(draft.filter(rule => rule.field !== field))}><X /></Button>
          </li>
        ))}
      </ol> : <p className="rounded-lg bg-muted px-3 py-2 text-sm font-medium">{resetLabel}</p>}
      {available.length > 0 && <div className="flex flex-wrap gap-2">
        {available.map(field => <Button key={field} type="button" variant="outline"
          className="gap-1 text-xs max-lg:min-h-11 pointer-coarse:min-h-11"
          onClick={() => setDraft([...draft, { field, direction: field === "dueAt" || field === "title" ? "asc" : "desc" }])}>
          <Plus className="size-3.5" />{t(`sort.${field}`)}
        </Button>)}
      </div>}
      <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-border pt-3">
        <Button type="button" variant="ghost" className="mr-auto gap-1 px-1.5 text-xs max-lg:min-h-11 pointer-coarse:min-h-11"
          onClick={() => setDraft([])} disabled={!draft.length}><RotateCcw />{resetLabel}</Button>
        <Button type="button" variant="outline" className="max-lg:min-h-11 pointer-coarse:min-h-11"
          onClick={() => setOpen(false)}>{t("common.cancel")}</Button>
        <Button type="button" className="max-lg:min-h-11 pointer-coarse:min-h-11"
          onClick={() => { onApply(draft); setOpen(false); }}>{t("common.apply")}</Button>
      </div>
    </DialogContent>
  </Dialog>;
}
