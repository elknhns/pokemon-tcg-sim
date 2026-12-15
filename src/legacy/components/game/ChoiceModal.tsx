"use client";

import { useEffect, useState } from "react";
import type { CardDef, GameState, PendingChoice } from "@/legacy/engine/types";
import { topCard } from "@/legacy/engine/helpers";
import { CardView } from "./CardView";
import { Button } from "@/components/ui/button";

interface ChoiceModalProps {
  game: GameState;
  onResolve: (uids: string[]) => void;
}

/**
 * Resolve each shown uid to a CardDef from the right zone, flagging which are
 * actually selectable (the rest render greyed out).
 */
function candidateCards(
  game: GameState,
  choice: PendingChoice,
): { uid: string; def: CardDef; selectable: boolean }[] {
  const board = game.players[choice.player];
  const byUid = new Map<string, CardDef>();
  if (choice.zone === "in-play") {
    for (const p of [board.active, ...board.bench]) {
      if (p) byUid.set(p.uid, topCard(p).def);
    }
  } else {
    const zone =
      choice.zone === "hand" ? board.hand : choice.zone === "discard" ? board.discard : board.deck;
    for (const c of zone) byUid.set(c.uid, c.def);
  }
  const shown = choice.displayCandidates ?? choice.candidates;
  const selectable = new Set(choice.candidates);
  return shown
    .filter((uid) => byUid.has(uid))
    .map((uid) => ({ uid, def: byUid.get(uid)!, selectable: selectable.has(uid) }));
}

export function ChoiceModal({ game, onResolve }: ChoiceModalProps) {
  const choice = game.pendingChoice;
  const [selected, setSelected] = useState<string[]>([]);

  // Reset the selection whenever a new choice appears.
  useEffect(() => {
    setSelected([]);
  }, [choice?.sourceUid, choice?.step]);

  if (!choice) return null;

  const cards = candidateCards(game, choice);

  const toggle = (uid: string) => {
    setSelected((cur) => {
      if (cur.includes(uid)) return cur.filter((u) => u !== uid);
      if (cur.length >= choice.max) {
        // At max: replace the oldest selection (or ignore when max is 1+).
        return choice.max === 1 ? [uid] : [...cur.slice(1), uid];
      }
      return [...cur, uid];
    });
  };

  const canConfirm = selected.length >= choice.min && selected.length <= choice.max;

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/70 p-4">
      <div className="flex max-h-full w-full max-w-3xl flex-col gap-3 rounded-xl bg-slate-900 p-5 shadow-2xl">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-amber-300">{choice.prompt}</h3>
          <span className="text-xs text-slate-400">
            {selected.length}/{choice.max} selected
            {choice.min > 0 ? ` (min ${choice.min})` : ""}
          </span>
        </div>

        <div className="flex flex-wrap gap-2 overflow-y-auto rounded-lg bg-slate-950/50 p-3">
          {cards.length === 0 && (
            <span className="px-2 py-4 text-sm text-slate-500">No eligible cards.</span>
          )}
          {cards.map(({ uid, def, selectable }) => (
            <CardView
              key={uid}
              card={def}
              size="md"
              selected={selected.includes(uid)}
              className={selectable ? undefined : "opacity-35 grayscale"}
              onClick={selectable ? () => toggle(uid) : undefined}
            />
          ))}
        </div>

        <div className="flex justify-end gap-2">
          {choice.min === 0 && (
            <Button size="sm" variant="ghost" onClick={() => onResolve([])}>
              {choice.zone === "deck" ? "Take none" : "Skip"}
            </Button>
          )}
          <Button size="sm" disabled={!canConfirm} onClick={() => onResolve(selected)}>
            Confirm
          </Button>
        </div>
      </div>
    </div>
  );
}
