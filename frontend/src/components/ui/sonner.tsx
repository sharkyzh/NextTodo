import type * as React from "react";
import { Toaster as SonnerToaster, type ToasterProps } from "sonner";
import { useOptionalTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

const DEFAULT_TOAST_CLASSNAMES = {
  toast:
    "group toast rounded-xl border border-border bg-popover text-popover-foreground shadow-[var(--shadow-md)]",
  title: "text-sm font-medium text-foreground",
  description: "text-xs text-text-secondary",
  actionButton:
    "rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground hover:bg-primary-hover",
  cancelButton:
    "rounded-md bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground",
  closeButton:
    "border-border bg-popover text-muted-foreground hover:bg-accent hover:text-foreground",
};

const SONNER_THEME_VARS: React.CSSProperties = {
  pointerEvents: "auto",
  zIndex: 100,
  "--normal-bg": "var(--bg-elevated)",
  "--normal-text": "var(--text-primary)",
  "--normal-border": "var(--border-subtle)",
  "--normal-bg-hover": "var(--bg-hover)",
  "--normal-border-hover": "var(--border-strong)",
  "--success-bg": "var(--bg-elevated)",
  "--success-text": "var(--text-primary)",
  "--success-border": "color-mix(in srgb, var(--success) 38%, var(--border-subtle))",
  "--error-bg": "var(--bg-elevated)",
  "--error-text": "var(--text-primary)",
  "--error-border": "color-mix(in srgb, var(--danger) 42%, var(--border-subtle))",
  "--info-bg": "var(--bg-elevated)",
  "--info-text": "var(--text-primary)",
  "--info-border": "color-mix(in srgb, var(--brand) 36%, var(--border-subtle))",
  "--warning-bg": "var(--bg-elevated)",
  "--warning-text": "var(--text-primary)",
  "--warning-border": "color-mix(in srgb, var(--warning) 40%, var(--border-subtle))",
  "--border-radius": "0.75rem",
} as React.CSSProperties;

export function Toaster({
  className,
  style,
  toastOptions,
  ...props
}: ToasterProps) {
  const themeCtx = useOptionalTheme();
  const theme: ToasterProps["theme"] = themeCtx?.resolvedTheme ?? "system";

  return (
    <SonnerToaster
      theme={theme}
      position="bottom-right"
      closeButton
      visibleToasts={4}
      className={cn("toaster group z-[100]", className)}
      style={{ ...SONNER_THEME_VARS, ...style }}
      toastOptions={{
        ...toastOptions,
        style: toastOptions?.style,
        classNames: {
          ...DEFAULT_TOAST_CLASSNAMES,
          ...toastOptions?.classNames,
        },
      }}
      {...props}
    />
  );
}
