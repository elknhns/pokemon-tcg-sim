"use client";

import type { CardInstance } from "@/legacy/engine/types";
import { CardView } from "./CardView";
import { Button } from "@/components/ui/button";

interface CardListModalProps {
  title: string;
  cards: CardInstance[];
  onClose: () => void;
}

/** Read-only viewer for a pile of cards (e.g. the discard pile). */
export function CardListModal({ title, cards, onClose }: CardListModalProps) {
  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/70 p-4">
      <div className="flex max-h-full w-full max-w-3xl flex-col gap-3 rounded-xl bg-slate-900 p-5 shadow-2xl">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-amber-300">
            {title} ({cards.length})
          </h3>
          <Button size="sm" variant="ghost" onClick={onClose}>
            Close
          </Button>
        </div>
        <div className="flex flex-wrap gap-2 overflow-y-auto rounded-lg bg-slate-950/50 p-3">
          {cards.length === 0 && <span className="px-2 py-4 text-sm text-slate-500">Empty.</span>}
          {cards.map((c) => (
            <CardView key={c.uid} card={c.def} size="md" />
          ))}
        </div>
      </div>
    </div>
  );
}
