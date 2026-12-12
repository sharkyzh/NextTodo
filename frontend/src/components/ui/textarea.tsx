import type * as React from "react";
import { cn } from "@/lib/utils";

export function Textarea({
  className,
  glowOnFocus = true,
  ...props
}: React.ComponentProps<"textarea"> & { glowOnFocus?: boolean }) {
  return (
    <span className="glass-field" data-glow={glowOnFocus || undefined}>
      <textarea
        data-slot="textarea"
        className={cn(
          "flex min-h-16 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground shadow-[var(--shadow-sm)] transition-colors placeholder:text-muted-foreground hover:border-input focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50",
          "glass:min-h-30 glass:resize-none glass:rounded-xl glass:px-4 glass:py-3 glass:transition-all glass:duration-300 glass:motion-reduce:transition-none",
          className,
        )}
        {...props}
      />
    </span>
  );
}
