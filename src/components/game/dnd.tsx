"use client";

import type { ReactNode } from "react";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { cn } from "@/lib/utils";

/** Drop target id prefix for empty Bench slots (one per slot, kept unique). */
export const BENCH_DROP_PREFIX = "BENCH_SLOT";
/** Drop target covering the play field, for cards that don't need a target. */
export const PLAY_AREA_DROP_ID = "PLAY_AREA";

export function isBenchDrop(id: string): boolean {
  return id.startsWith(BENCH_DROP_PREFIX);
}

export function Draggable({
  id,
  children,
  disabled,
}: {
  id: string;
  children: ReactNode;
  disabled?: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id,
    disabled,
  });
  return (
    <div
      ref={setNodeRef}
      {...(disabled ? {} : listeners)}
      {...attributes}
      style={{
        transform: CSS.Translate.toString(transform),
        opacity: isDragging ? 0.4 : 1,
        touchAction: "none",
      }}
      className={cn("focus:outline-none", !disabled && "cursor-grab", isDragging && "z-50")}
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

/**
 * Full-field drop target shown while dragging a card that doesn't need a
 * specific Pokémon (a Basic to the Bench, or a Trainer). Acts as the "confirm"
 * surface so a stray click never plays a card.
 */
export function PlayAreaOverlay({ label }: { label: string }) {
  const { setNodeRef, isOver } = useDroppable({ id: PLAY_AREA_DROP_ID });
  return (
    <div
      ref={setNodeRef}
      className={cn(
        "absolute inset-0 z-30 flex items-center justify-center rounded-xl border-2 border-dashed transition",
        isOver ? "border-emerald-400 bg-emerald-500/20" : "border-amber-400/60 bg-black/40",
      )}
    >
      <span className="rounded-full bg-slate-900/90 px-4 py-2 text-sm font-semibold text-amber-200 shadow">
        {label}
      </span>
    </div>
  );
}
