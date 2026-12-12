import type * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex w-fit shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors [&>svg]:pointer-events-none [&>svg]:size-3 glass:transition-all glass:duration-300 glass:motion-reduce:transition-none",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary text-primary-foreground",
        brand: "border-transparent bg-brand-soft text-primary",
        primary: "border-transparent bg-brand-soft text-primary",
        secondary: "border-transparent bg-accent text-text-secondary",
        muted: "border-transparent bg-accent text-muted-foreground",
        outline: "border-border bg-card text-text-secondary",
        destructive: "border-transparent bg-destructive-soft text-destructive",
        success: "border-transparent bg-success/10 text-success",
        warning: "border-transparent bg-warning/10 text-warning",
      },
      size: {
        sm: "glass:px-2 glass:py-0.5 glass:text-xs",
        md: "glass:px-3 glass:py-1 glass:text-sm",
        lg: "glass:px-4 glass:py-2 glass:text-base",
      },
    },
    defaultVariants: {
      variant: "secondary",
      size: "md",
    },
  },
);

export interface BadgeProps
  extends React.ComponentProps<"span">,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, size, ...props }: BadgeProps) {
  return (
    <span
      data-slot="badge"
      data-variant={variant ?? "secondary"}
      className={cn(badgeVariants({ variant, size }), className)}
      {...props}
    />
  );
}

export { badgeVariants };
