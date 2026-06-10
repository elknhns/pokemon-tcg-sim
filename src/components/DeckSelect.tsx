"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

export interface DeckSummary {
  id: string;
  name: string;
  description: string;
  theme: string;
}

const THEME_GLYPH: Record<string, string> = {
  Fire: "🔥",
  Lightning: "⚡",
  Water: "💧",
  Grass: "🌿",
  Psychic: "🔮",
};

function DeckCard({
  deck,
  selected,
  onSelect,
}: {
  deck: DeckSummary;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        "flex w-full flex-col gap-1 rounded-lg border p-4 text-left transition",
        selected
          ? "border-amber-400 bg-amber-950/40 ring-2 ring-amber-400"
          : "border-slate-700 bg-slate-900 hover:border-slate-500",
      )}
    >
      <div className="flex items-center gap-2">
        <span className="text-xl">{THEME_GLYPH[deck.theme] ?? "✦"}</span>
        <span className="font-semibold">{deck.name}</span>
      </div>
      <p className="text-xs text-slate-400">{deck.description}</p>
    </button>
  );
}

export function DeckSelect({ decks }: { decks: DeckSummary[] }) {
  const router = useRouter();
  const [p1, setP1] = useState(decks[0]?.id);
  const [p2, setP2] = useState(decks[1]?.id ?? decks[0]?.id);

  const start = () => router.push(`/play?p1=${p1}&p2=${p2}`);

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-6 md:grid-cols-2">
        {(["Player 1", "Player 2"] as const).map((label, i) => {
          const value = i === 0 ? p1 : p2;
          const setValue = i === 0 ? setP1 : setP2;
          return (
            <div key={label} className="flex flex-col gap-3">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-400">
                {label}
              </h2>
              {decks.map((deck) => (
                <DeckCard
                  key={deck.id}
                  deck={deck}
                  selected={value === deck.id}
                  onSelect={() => setValue(deck.id)}
                />
              ))}
            </div>
          );
        })}
      </div>
      <Button size="lg" onClick={start} className="self-center px-10">
        Start Game
      </Button>
    </div>
  );
}
