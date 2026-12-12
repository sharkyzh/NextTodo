import type * as React from "react";
import { getInitials } from "@/lib/taskMeta";
import { cn } from "@/lib/utils";

export interface AvatarProps
  extends Omit<React.ComponentPropsWithoutRef<"span">, "color"> {
  name: string;
  color: string;
  size?: "xs" | "sm" | "md" | "lg";
  singleInitial?: boolean;
  glowEffect?: boolean;
}

const SIZE_CLASSES: Record<"xs" | "sm" | "md" | "lg", string> = {
  xs: "h-5 w-5 text-[10px]",
  sm: "h-6 w-6 text-[11px]",
  md: "h-8 w-8 text-xs",
  lg: "h-12 w-12 text-base",
};

const NAME_SEGMENTER =
  typeof Intl.Segmenter === "function" ? new Intl.Segmenter() : undefined;

export function Avatar({
  name,
  color,
  size: requestedSize,
  singleInitial = requestedSize === "xs",
  glowEffect = true,
  title,
  className,
  "aria-hidden": ariaHidden,
  "aria-label": ariaLabel,
  style,
  ...props
}: AvatarProps) {
  const size = requestedSize ?? "sm";
  const initials = getInitials(name);
  const label =
    singleInitial
      ? (NAME_SEGMENTER?.segment(name.trim().toUpperCase()).containing(0)
          ?.segment ?? Array.from(initials)[0])
      : initials;
  const isDecorative = ariaHidden === true || ariaHidden === "true";

  return (
    <span
      data-slot="avatar"
      data-glow={glowEffect || undefined}
      {...props}
      aria-hidden={ariaHidden}
      title={isDecorative ? undefined : (title ?? name)}
      aria-label={isDecorative ? undefined : (ariaLabel ?? name)}
      style={{ backgroundColor: color || "#4F46E5", ...style }}
      className={cn(
        "inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold text-white ring-1 ring-black/10 dark:ring-white/10",
        SIZE_CLASSES[size],
        !requestedSize && "glass:size-10 glass:text-sm",
        className,
      )}
    >
      {label}
    </span>
  );
}
