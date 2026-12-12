import type * as React from "react";
import { cn } from "@/lib/utils";

export function Input({
  className,
  type = "text",
  glowOnFocus = true,
  ...props
}: React.ComponentProps<"input"> & { glowOnFocus?: boolean }) {
  return (
    <span className="glass-field" data-glow={glowOnFocus || undefined}>
      <input
        type={type}
        data-slot="input"
        className={cn(
          "flex h-9 w-full min-w-0 rounded-lg border border-border bg-background px-3 py-1.5 text-sm text-foreground shadow-[var(--shadow-sm)] transition-colors",
          "placeholder:text-muted-foreground hover:border-input focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50",
          "glass:h-10 glass:rounded-xl glass:px-4 glass:py-2 glass:transition-all glass:duration-300 glass:file:border-0 glass:file:bg-transparent glass:file:text-sm glass:file:font-medium glass:file:text-foreground",
          "glass:motion-reduce:transition-none forced-colors:focus-visible:outline-2",
          className,
        )}
        {...props}
      />
    </span>
  );
}
