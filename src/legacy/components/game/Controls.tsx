"use client";

import type { GameState } from "@/legacy/engine/types";
import { canEndTurn } from "@/legacy/engine/selectors";
import { Button } from "@/components/ui/button";
import type { InteractionMode } from "@/legacy/store/uiStore";

interface ControlsProps {
  game: GameState;
  mode: InteractionMode;
  onEndTurn: () => void;
  onCancel: () => void;
}

const MODE_HINT: Record<InteractionMode, string> = {
  idle: "Click a Pokémon for its moves & abilities. Drag or click cards from hand to play them.",
  attaching: "Select one of your Pokémon to attach the Energy.",
  evolving: "Select the Pokémon to evolve.",
  retreating: "Select a Benched Pokémon to switch in.",
};

export function Controls({ game, mode, onEndTurn, onCancel }: ControlsProps) {
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-slate-900/60 p-4">
      <div className="text-sm font-semibold text-amber-300">Actions</div>

      <div
        className={
          "rounded px-3 py-2 text-xs " +
          (mode === "idle" ? "bg-slate-800/60 text-slate-400" : "bg-amber-950/60 text-amber-200")
        }
      >
        <div className="flex items-center justify-between gap-2">
          <span>{MODE_HINT[mode]}</span>
          {mode !== "idle" && (
            <Button size="xs" variant="ghost" onClick={onCancel}>
              Cancel
            </Button>
          )}
        </div>
      </div>

      <Button size="sm" disabled={!canEndTurn(game)} onClick={onEndTurn}>
        End Turn
      </Button>
    </div>
  );
}
