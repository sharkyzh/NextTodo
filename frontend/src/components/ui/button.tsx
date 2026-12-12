import type * as React from "react";
import { Slot } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  [
    "glass-button inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg text-xs font-medium transition-colors outline-none glass:cursor-pointer glass:gap-2 glass:rounded-xl glass:[&_svg]:size-4",
    "focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-offset-1 focus-visible:ring-offset-background",
    "disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
    "motion-reduce:transition-none forced-colors:focus-visible:outline-2",
  ],
  {
    variants: {
      variant: {
        default:
          "glass-button-default bg-primary text-primary-foreground shadow-[var(--shadow-sm)] hover:bg-primary-hover",
        primary:
          "glass-button-primary bg-primary text-primary-foreground shadow-[var(--shadow-sm)] hover:bg-primary-hover",
        secondary:
          "glass-button-default bg-secondary text-secondary-foreground hover:bg-accent hover:text-accent-foreground",
        outline:
          "glass-button-outline border border-border bg-card text-foreground shadow-[var(--shadow-sm)] hover:bg-accent hover:text-accent-foreground hover:border-input",
        glass:
          "glass-button-default border border-input bg-card text-foreground shadow-[var(--shadow-sm)] hover:bg-accent aria-expanded:bg-active-surface",
        ghost:
          "glass-button-ghost text-text-secondary hover:bg-accent hover:text-accent-foreground",
        destructive:
          "glass-button-destructive bg-destructive text-destructive-foreground shadow-[var(--shadow-sm)] hover:opacity-90",
        "destructive-outline":
          "border border-destructive/30 bg-transparent text-destructive hover:bg-destructive-soft hover:border-destructive/50",
        "destructive-ghost":
          "text-destructive hover:bg-destructive-soft",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-8 px-3.5 py-1.5 text-xs glass:h-10 glass:px-4 glass:py-2 glass:text-sm",
        md: "h-9 px-4 py-2 text-sm glass:h-10",
        sm: "h-7 px-2.5 text-xs glass:h-8 glass:px-3",
        lg: "h-12 px-6 py-2 text-base",
        xs: "h-6 rounded-md px-2 text-[11px]",
        icon: "h-8 w-8 p-0 glass:size-10",
        "icon-sm": "h-7 w-7 p-0",
        "icon-xs": "h-6 w-6 rounded-md p-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ComponentProps<"button">,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  glowEffect?: boolean;
}

export function Button({
  className,
  variant,
  size,
  asChild = false,
  glowEffect = false,
  type = "button",
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot.Root : "button";
  return (
    <Comp
      data-slot="button"
      data-glass-button=""
      data-glow={glowEffect || undefined}
      type={asChild ? undefined : type}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { buttonVariants };
