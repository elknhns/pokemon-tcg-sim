"use client";

import type { GameState, PlayerId } from "@/legacy/engine/types";
import { pokemonDef } from "@/legacy/engine/helpers";
import { CardView } from "./CardView";

interface PromotionModalProps {
  game: GameState;
  onPromote: (player: PlayerId, benchUid: string) => void;
}

/** Choose which Benched Pokémon to promote after the Active was Knocked Out. */
export function PromotionModal({ game, onPromote }: PromotionModalProps) {
  const player = game.pendingPromotions[0];
  if (player === undefined) return null;
  const board = game.players[player];

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/70 p-4">
      <div className="flex w-full max-w-2xl flex-col items-center gap-3 rounded-xl bg-slate-900 p-5 shadow-2xl">
        <h3 className="text-sm font-semibold text-amber-300">
          {board.name}: choose a Pokémon to promote to Active
        </h3>
        <div className="flex flex-wrap justify-center gap-3 rounded-lg bg-slate-950/50 p-4">
          {board.bench.map((p) => (
            <CardView
              key={p.uid}
              card={pokemonDef(p)}
              size="md"
              onClick={() => onPromote(player, p.uid)}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
