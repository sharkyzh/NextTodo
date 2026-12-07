import { getInitials } from "@/lib/taskMeta";

interface AvatarProps {
  name: string;
  color: string;
  size?: "xs" | "sm" | "md";
  title?: string;
}

const SIZE_CLASSES: Record<"xs" | "sm" | "md", string> = {
  xs: "h-5 w-5 text-[10px]",
  sm: "h-6 w-6 text-[11px]",
  md: "h-8 w-8 text-xs",
};

export function Avatar({ name, color, size = "sm", title }: AvatarProps) {
  return (
    <span
      title={title ?? name}
      aria-label={name}
      style={{ backgroundColor: color || "#4F46E5" }}
      className={`inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold text-white ring-1 ring-black/10 dark:ring-white/10 ${SIZE_CLASSES[size]}`}
    >
      {getInitials(name)}
    </span>
  );
}
