"use client";

import type { CardInstance } from "@/legacy/engine/types";
import { CardView } from "./CardView";
import { Draggable } from "./dnd";

/** Draggable prefix that marks an energy being placed by an "attach in any way" effect. */
export const PLACE_DRAG_PREFIX = "place:";

/**
 * Floating bar of Energy cards the player must drag onto their Pokémon (Infernal
 * Reign, Electric Generator). Each card is draggable; drop it on a valid target.
 */
export function EnergyPlacementOverlay({
  cards,
  prompt,
}: {
  cards: CardInstance[];
  prompt: string;
}) {
  return (
    <div className="pointer-events-none fixed inset-x-0 top-4 z-40 flex justify-center">
      <div className="pointer-events-auto flex flex-col items-center gap-2 rounded-xl border border-amber-400/50 bg-slate-900/95 p-3 shadow-2xl">
        <span className="text-xs font-semibold text-amber-300">{prompt}</span>
        <div className="flex gap-2">
          {cards.map((c) => (
            <Draggable key={c.uid} id={`${PLACE_DRAG_PREFIX}${c.uid}`}>
              <CardView card={c.def} size="sm" />
            </Draggable>
          ))}
        </div>
        <span className="text-[10px] text-slate-400">Drag each Energy onto a highlighted Pokémon.</span>
      </div>
    </div>
  );
}
