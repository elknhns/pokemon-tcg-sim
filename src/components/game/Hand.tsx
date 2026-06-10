"use client";

import { AnimatePresence, motion } from "motion/react";
import type { CardInstance } from "@/engine/types";
import { CardView } from "./CardView";
import { Draggable } from "./dnd";

interface HandProps {
  cards: CardInstance[];
  selectedUid: string | null;
  /** Whether each card is playable right now (non-playable cards are greyed). */
  isPlayable: (card: CardInstance) => boolean;
  onCardClick: (card: CardInstance) => void;
}

function cardBadge(card: CardInstance): string {
  if (card.def.supertype === "Pokémon") return card.def.stage;
  if (card.def.supertype === "Trainer") return card.def.trainerType;
  return "Energy";
}

export function Hand({ cards, selectedUid, isPlayable, onCardClick }: HandProps) {
  return (
    <div className="flex items-end gap-2 overflow-x-auto rounded-xl bg-slate-900/60 p-3">
      {cards.length === 0 && (
        <span className="px-2 text-sm text-slate-500">Hand is empty</span>
      )}
      <AnimatePresence initial={false} mode="popLayout">
        {cards.map((card) => {
          const playable = isPlayable(card);
          return (
            <motion.div
              key={card.uid}
              layout
              initial={{ opacity: 0, y: 24, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -24, scale: 0.9 }}
              transition={{ type: "spring", stiffness: 500, damping: 32 }}
              className="flex flex-col items-center gap-1"
            >
              <Draggable id={card.uid}>
                <CardView
                  card={card.def}
                  size="md"
                  selected={selectedUid === card.uid}
                  className={playable ? undefined : "opacity-45"}
                  onClick={() => onCardClick(card)}
                />
              </Draggable>
              <span
                className={
                  "rounded px-1 text-[8px] uppercase " +
                  (playable ? "bg-slate-700 text-slate-300" : "bg-slate-800 text-slate-500")
                }
              >
                {cardBadge(card)}
              </span>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
