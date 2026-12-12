import { createContext, useContext } from "react";
import type * as React from "react";
import { Tooltip as TooltipPrimitive } from "radix-ui";
import { useOptionalTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

const TooltipProviderContext = createContext(false);

export function TooltipProvider({
  delayDuration = 300,
  children,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
  return (
    <TooltipProviderContext.Provider value={true}>
      <TooltipPrimitive.Provider
        data-slot="tooltip-provider"
        delayDuration={delayDuration}
        {...props}
      >
        {children}
      </TooltipPrimitive.Provider>
    </TooltipProviderContext.Provider>
  );
}

export function Tooltip(
  props: React.ComponentProps<typeof TooltipPrimitive.Root>,
) {
  const hasProvider = useContext(TooltipProviderContext);
  if (hasProvider) {
    return <TooltipPrimitive.Root data-slot="tooltip" {...props} />;
  }
  return (
    <TooltipPrimitive.Provider delayDuration={300}>
      <TooltipPrimitive.Root data-slot="tooltip" {...props} />
    </TooltipPrimitive.Provider>
  );
}

export function TooltipTrigger(
  props: React.ComponentProps<typeof TooltipPrimitive.Trigger>,
) {
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />;
}

export function TooltipContent({
  className,
  sideOffset,
  children,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content>) {
  const glass = useOptionalTheme()?.liquidGlassEnabled;
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        sideOffset={sideOffset ?? (glass ? 4 : 6)}
        className={cn(
          "z-[70] w-fit origin-[var(--radix-tooltip-content-transform-origin)] rounded-md border border-border bg-popover px-2.5 py-1 text-[11px] font-medium text-popover-foreground shadow-[var(--shadow-md)]",
          glass && "overflow-hidden rounded-lg px-3 py-1.5 text-xs font-normal",
          "motion-safe:animate-in fade-in-0 zoom-in-95 motion-safe:data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95",
          "glass:data-[side=bottom]:slide-in-from-top-2 glass:data-[side=left]:slide-in-from-right-2 glass:data-[side=right]:slide-in-from-left-2 glass:data-[side=top]:slide-in-from-bottom-2",
          className,
        )}
        {...props}
      >
        {children}
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  );
}
