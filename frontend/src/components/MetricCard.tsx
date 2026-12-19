import type { ReactNode } from "react";
import { ArrowUpRight, type LucideIcon } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export function MetricCard({
  icon: Icon, iconClass, label, value, valueClass, detail, onClick, surface,
}: {
  icon: LucideIcon;
  iconClass: string;
  label: string;
  value: ReactNode;
  valueClass?: string;
  detail?: ReactNode;
  onClick?: () => void;
  surface?: string;
}) {
  const card = (
    <Card
      data-glass-surface={surface}
      className={cn("h-full rounded-xl p-4 shadow-[var(--shadow-sm)]", onClick && "transition-colors group-hover:border-primary/40")}
    >
      <dl>
        <dt className="flex items-center gap-2 text-xs font-medium text-text-secondary">
          <span aria-hidden="true" className={cn("grid size-7 shrink-0 place-items-center rounded-lg", iconClass)}>
            <Icon className="size-3.5" />
          </span>
          {label}
          {onClick && (
            <ArrowUpRight aria-hidden="true" className="ml-auto size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-primary" />
          )}
        </dt>
        <dd className={cn("mt-2.5 text-2xl font-semibold tracking-tight tabular-nums", valueClass)}>
          {value}
        </dd>
      </dl>
      {detail && <p className="mt-1 text-xs text-muted-foreground tabular-nums">{detail}</p>}
    </Card>
  );

  return onClick ? (
    <button type="button" onClick={onClick} className="group rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-ring forced-colors:focus-visible:outline-2 forced-colors:focus-visible:outline-offset-2">
      {card}
    </button>
  ) : card;
}
