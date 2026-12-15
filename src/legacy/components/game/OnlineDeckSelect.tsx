"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import type { DeckSummary } from "@/legacy/components/DeckSelect";

const THEME_GLYPH: Record<string, string> = {
  Fire: "🔥",
  Lightning: "⚡",
  Water: "💧",
  Grass: "🌿",
  Psychic: "🔮",
};

interface OnlineDeckSelectProps {
  decks: DeckSummary[];
  /** Whether each player has locked in a deck (the pick itself stays hidden). */
  myReady: boolean;
  oppReady: boolean;
  opponentName: string;
  /** Called once, when the local player locks their choice. */
  onLock: (deckId: string) => void;
}

/**
 * In-room deck selection. Both players choose at the same time; a player's pick
 * is never shown to the other — only a "ready" indicator crosses over. A locked
 * player waits until the opponent has also locked in.
 */
export function OnlineDeckSelect({
  decks,
  myReady,
  oppReady,
  opponentName,
  onLock,
}: OnlineDeckSelectProps) {
  const [picked, setPicked] = useState<string>(decks[0]?.id ?? "");

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center gap-6 px-4 py-10">
      <div className="text-center">
        <h2 className="text-xl font-bold text-amber-300">Choose your deck</h2>
        <p className="text-sm text-slate-400">
          You and your opponent pick at the same time. Your choice stays hidden until the battle begins.
        </p>
      </div>

      <div className="grid w-full gap-3 sm:grid-cols-2">
        {decks.map((deck) => {
          const selected = picked === deck.id;
          return (
            <button
              key={deck.id}
              type="button"
              disabled={myReady}
              onClick={() => setPicked(deck.id)}
              className={cn(
                "flex w-full flex-col gap-1 rounded-lg border p-4 text-left transition",
                selected
                  ? "border-amber-400 bg-amber-950/40 ring-2 ring-amber-400"
                  : "border-slate-700 bg-slate-900 hover:border-slate-500",
                myReady && !selected && "opacity-40",
                myReady && "cursor-default",
              )}
            >
              <div className="flex items-center gap-2">
                <span className="text-xl">{THEME_GLYPH[deck.theme] ?? "✦"}</span>
                <span className="font-semibold">{deck.name}</span>
              </div>
              <p className="text-xs text-slate-400">{deck.description}</p>
            </button>
          );
        })}
      </div>

      {myReady ? (
        <div className="flex flex-col items-center gap-2 text-sm">
          <span className="text-emerald-400">✓ Locked in. Your pick is hidden.</span>
          <span className="text-slate-400">
            {oppReady ? "Both ready — starting…" : `Waiting for ${opponentName} to choose…`}
          </span>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-2">
          <Button size="lg" disabled={!picked} onClick={() => onLock(picked)} className="px-10">
            Lock In Deck
          </Button>
          <span className="text-xs text-slate-500">
            {oppReady ? `${opponentName} has already locked in.` : `${opponentName} is choosing…`}
          </span>
        </div>
      )}
    </div>
  );
}
