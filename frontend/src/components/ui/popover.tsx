import type * as React from "react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { isSonnerToastEvent } from "@/lib/radix";
import { useOptionalTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

export function Popover(
  props: React.ComponentProps<typeof PopoverPrimitive.Root>,
) {
  return <PopoverPrimitive.Root data-slot="popover" {...props} />;
}

export function PopoverTrigger(
  props: React.ComponentProps<typeof PopoverPrimitive.Trigger>,
) {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />;
}

export function PopoverAnchor(
  props: React.ComponentProps<typeof PopoverPrimitive.Anchor>,
) {
  return <PopoverPrimitive.Anchor data-slot="popover-anchor" {...props} />;
}

const POPOVER_ANIMATION_CLASSES = [
  "motion-safe:data-[state=open]:animate-in motion-safe:data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95",
  "data-[side=bottom]:slide-in-from-top-1 data-[side=left]:slide-in-from-right-1 data-[side=right]:slide-in-from-left-1 data-[side=top]:slide-in-from-bottom-1",
  "glass:data-[side=bottom]:slide-in-from-top-2 glass:data-[side=left]:slide-in-from-right-2 glass:data-[side=right]:slide-in-from-left-2 glass:data-[side=top]:slide-in-from-bottom-2",
];

export interface PopoverContentProps
  extends React.ComponentProps<typeof PopoverPrimitive.Content> {
  animated?: boolean;
}

export function PopoverContent({
  className,
  align = "center",
  sideOffset,
  collisionPadding = 8,
  animated = true,
  onPointerDownOutside,
  onInteractOutside,
  onFocusOutside,
  ...props
}: PopoverContentProps) {
  const glass = useOptionalTheme()?.liquidGlassEnabled;
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        data-slot="popover-content"
        align={align}
        sideOffset={sideOffset ?? (glass ? 4 : 6)}
        collisionPadding={collisionPadding}
        className={cn(
          "pointer-events-auto z-[60] w-72 origin-[var(--radix-popover-content-transform-origin)] rounded-xl border border-border bg-popover p-3 text-popover-foreground shadow-[var(--shadow-lg)] outline-none",
          glass && "p-4",
          animated && POPOVER_ANIMATION_CLASSES,
          className,
        )}
        onPointerDownOutside={(event) => {
          if (isSonnerToastEvent(event)) {
            event.preventDefault();
          }
          onPointerDownOutside?.(event);
        }}
        onInteractOutside={(event) => {
          if (isSonnerToastEvent(event)) {
            event.preventDefault();
          }
          onInteractOutside?.(event);
        }}
        onFocusOutside={(event) => {
          if (isSonnerToastEvent(event)) {
            event.preventDefault();
          }
          onFocusOutside?.(event);
        }}
        {...props}
      />
    </PopoverPrimitive.Portal>
  );
}
