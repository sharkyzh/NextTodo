import type { ReactNode } from "react";
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors } from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical } from "lucide-react";
import type { ProjectDto } from "@contracts/api";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export function ProjectOrder({ projects, onMove, children }: {
  projects: ProjectDto[];
  onMove: (from: number, to: number) => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const ids = projects.map(p => p.id);
  const position = (id: string | number) => ids.indexOf(String(id));
  const name = (id: string | number) => projects[position(id)]?.name ?? "";
  return <DndContext sensors={sensors} collisionDetection={closestCenter}
    accessibility={{
      screenReaderInstructions: { draggable: t("sidebar.sortHelp") },
      announcements: {
        onDragStart: ({ active }) => t("sidebar.sortStart", { name: name(active.id) }),
        onDragOver: ({ over }) => over ? t("sidebar.sortPosition", { position: position(over.id) + 1 }) : undefined,
        onDragEnd: ({ over }) => over ? t("sidebar.sortEnd", { position: position(over.id) + 1 }) : t("sidebar.sortCancel"),
        onDragCancel: () => t("sidebar.sortCancel"),
      },
    }}
    onDragEnd={({ active, over }) => {
      if (over) onMove(position(active.id), position(over.id));
    }}>
    <SortableContext items={ids} strategy={verticalListSortingStrategy}>{children}</SortableContext>
  </DndContext>;
}

export function ProjectRow({ project, sortable, busy, children }: {
  project: ProjectDto;
  sortable: boolean;
  busy?: boolean;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging, isOver, activeIndex, index } =
    useSortable({ id: project.id, disabled: !sortable || busy });
  return <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }}
    className={cn("group relative flex items-center",
      isDragging && "z-10 rounded-lg bg-surface shadow-[var(--shadow-md)]",
      isOver && !isDragging && (activeIndex < index ? "border-b-2 border-primary" : "border-t-2 border-primary"),
    )}>
    {sortable && <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners}
      aria-label={t("sidebar.reorderProject", { name: project.name })}
      className="flex h-8 w-5 shrink-0 touch-none cursor-grab items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing max-lg:size-11 lg:pointer-fine:opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:size-11">
      <GripVertical className="size-4" />
    </button>}
    {children}
  </div>;
}
