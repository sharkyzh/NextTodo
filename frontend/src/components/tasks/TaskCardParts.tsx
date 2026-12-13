import { Check } from "lucide-react";
import type { TagDto } from "@contracts/api";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export function TaskCheckMark({ done, compact }: { done: boolean; compact?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex items-center justify-center rounded-full border-2 transition-colors",
        compact ? "size-4" : "size-5",
        done
          ? "animate-check-pop border-primary bg-primary text-primary-foreground"
          : "border-task-check text-transparent group-hover/check:border-primary group-hover/check:bg-brand-soft group-hover/check:text-primary",
      )}
    >
      <Check className="size-3 stroke-[3]" />
    </span>
  );
}

export function TaskTags({ tags }: { tags: TagDto[] }) {
  return (
    <>
      {tags.slice(0, 2).map((tag, index) => (
        <Badge
          key={tag.id}
          variant="secondary"
          title={tag.name}
          className={cn("max-w-full border-transparent bg-muted/55 px-1.5 py-0 text-[11px] font-normal text-muted-foreground", index === 1 && "max-md:hidden")}
        >
          <span className="max-w-28 truncate">{tag.name}</span>
        </Badge>
      ))}
      {tags.length > 1 && (
        <span className="text-[11px] text-muted-foreground md:hidden">
          +{tags.length - 1}
        </span>
      )}
      {tags.length > 2 && (
        <span
          className="hidden text-[11px] text-muted-foreground md:inline"
          title={tags.slice(2).map((tag) => tag.name).join(", ")}
        >
          +{tags.length - 2}
        </span>
      )}
    </>
  );
}
