"use client";

import type { ReactNode } from "react";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { cn } from "@/lib/utils";

/** Drop target id prefix for empty Bench slots (one per slot, kept unique). */
export const BENCH_DROP_PREFIX = "BENCH_SLOT";

export function isBenchDrop(id: string): boolean {
  return id.startsWith(BENCH_DROP_PREFIX);
}

export function Draggable({ id, children }: { id: string; children: ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id });
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      style={{
        transform: CSS.Translate.toString(transform),
        opacity: isDragging ? 0.4 : 1,
        touchAction: "none",
      }}
      className={cn("focus:outline-none", isDragging && "z-50")}
    >
      {children}
    </div>
  );
}

export function Droppable({
  id,
  children,
  className,
}: {
  id: string;
  children: ReactNode;
  className?: string;
}) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <div
      ref={setNodeRef}
      className={cn("rounded-md transition", isOver && "ring-2 ring-emerald-400", className)}
    >
      {children}
    </div>
  );
}
