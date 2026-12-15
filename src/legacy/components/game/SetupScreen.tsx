"use client";

import { useState } from "react";
import type { CardInstance, PlayerBoard, PokemonCardDef } from "@/legacy/engine/types";
import { CardView } from "./CardView";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface SetupScreenProps {
  board: PlayerBoard;
  onConfirm: (activeUid: string, benchUids: string[]) => void;
  onMulligan: () => void;
}

function isBasic(card: CardInstance): boolean {
  return card.def.supertype === "Pokémon" && (card.def as PokemonCardDef).stage === "Basic";
}

export function SetupScreen({ board, onConfirm, onMulligan }: SetupScreenProps) {
  // Ordered selection: [0] = Active, [1..5] = Bench.
  const [chosen, setChosen] = useState<string[]>([]);
  const basics = board.hand.filter(isBasic);
  const hasBasic = basics.length > 0;

  const toggle = (uid: string) => {
    setChosen((cur) =>
      cur.includes(uid)
        ? cur.filter((u) => u !== uid)
        : cur.length >= 6
          ? cur
          : [...cur, uid],
    );
  };

  const roleOf = (uid: string): string | null => {
    const i = chosen.indexOf(uid);
    if (i === -1) return null;
    return i === 0 ? "Active" : "Bench";
  };

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col items-center gap-6 px-4 py-10">
      <div className="text-center">
        <h2 className="text-xl font-bold text-amber-300">{board.name} — set up</h2>
        <p className="text-sm text-slate-400">
          {hasBasic
            ? "Choose your Active Pokémon (first pick), then up to 5 Basics for your Bench."
            : "No Basic Pokémon in hand — you must mulligan."}
        </p>
      </div>

      <div className="flex flex-wrap justify-center gap-3 rounded-xl bg-slate-900/60 p-4">
        {board.hand.map((card) => {
          const selectable = isBasic(card);
          const role = roleOf(card.uid);
          return (
            <div key={card.uid} className="flex flex-col items-center gap-1">
              <CardView
                card={card.def}
                size="md"
                selected={!!role}
                onClick={selectable ? () => toggle(card.uid) : undefined}
                className={cn(!selectable && "opacity-40")}
              />
              <span
                className={cn(
                  "rounded px-1 text-[9px] uppercase",
                  role === "Active"
                    ? "bg-amber-500 text-black"
                    : role === "Bench"
                      ? "bg-emerald-600 text-white"
                      : "bg-slate-700 text-slate-400",
                )}
              >
                {role ?? (selectable ? "Basic" : "—")}
              </span>
            </div>
          );
        })}
      </div>

      <div className="flex gap-3">
        {hasBasic ? (
          <Button
            size="lg"
            disabled={chosen.length === 0}
            onClick={() => onConfirm(chosen[0], chosen.slice(1))}
          >
            Confirm ({chosen.length === 0 ? "pick an Active" : `Active + ${chosen.length - 1} Bench`})
          </Button>
        ) : (
          <Button size="lg" onClick={onMulligan}>
            Mulligan
          </Button>
        )}
      </div>
    </div>
  );
}
