import type { ComponentProps } from "react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export function SettingsCard({ className, ...props }: ComponentProps<typeof Card>) {
  return (
    <Card
      className={cn("min-w-0 rounded-xl p-4 shadow-[var(--shadow-sm)] sm:p-6", className)}
      {...props}
    />
  );
}
