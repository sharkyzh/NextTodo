import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export const settingsGridClass = "mx-auto grid min-h-0 w-full max-w-[68rem] flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[auto_auto_minmax(0,1fr)] gap-4 px-4 pt-3 sm:px-6 md:grid-cols-[12rem_minmax(0,1fr)] md:grid-rows-[auto_minmax(0,1fr)] md:gap-x-6 md:pt-6 lg:gap-y-2.5";

export const settingsHeadingClass = "flex min-w-0 items-center gap-2 md:col-span-2 lg:col-span-1 lg:block";

export const settingsNavClass = "flex min-h-0 min-w-0 items-center gap-1 overflow-x-auto rounded-xl border border-border bg-background/80 p-1 shadow-[var(--shadow-sm)] backdrop-blur-md [scrollbar-width:thin] md:col-start-1 md:row-start-2 md:max-h-full md:flex-col md:items-stretch md:self-start md:overflow-x-hidden md:overflow-y-auto md:p-3";

export function settingsNavItemClass(isActive: boolean) {
  return cn(
    "flex min-h-10 shrink-0 items-center gap-2.5 rounded-lg px-4 text-left text-sm font-medium transition-colors outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-ring max-md:min-h-11 max-md:whitespace-nowrap md:w-full md:px-3",
    isActive
      ? "bg-primary/10 text-primary"
      : "text-text-secondary hover:bg-accent hover:text-foreground",
  );
}

export function SettingsPane({ section, label, children }: {
  section: string;
  label: string;
  children: ReactNode;
}) {
  const scrollTimer = useRef<number>(undefined);

  useEffect(() => {
    return () => window.clearTimeout(scrollTimer.current);
  }, [section]);

  return (
    <section
      key={section}
      aria-label={label}
      tabIndex={0}
      data-settings-section={section}
      data-glass-surface="settings-pane"
      onScroll={({ currentTarget }) => {
        currentTarget.dataset.scrolling = "true";
        window.clearTimeout(scrollTimer.current);
        scrollTimer.current = window.setTimeout(() => {
          delete currentTarget.dataset.scrolling;
        }, 800);
      }}
      className="-mx-1 min-h-0 min-w-0 overflow-y-auto px-1 pb-8 [scrollbar-gutter:stable] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring/50 *:max-w-[50rem] md:col-start-2 md:row-start-2 lg:row-start-1 lg:row-end-3"
    >
      {children}
    </section>
  );
}
