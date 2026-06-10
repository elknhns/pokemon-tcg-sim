"use client";

import { useEffect, useState } from "react";
import type { GameState } from "@/engine/types";
import { CardView } from "./CardView";
import { Button } from "@/components/ui/button";

interface PrizeModalProps {
  game: GameState;
  onResolve: (uids: string[]) => void;
}

/**
 * Prize selection: the owed player picks face-down Prize cards. They're hidden
 * until taken (revealed into the hand and log), matching real play.
 */
export function PrizeModal({ game, onResolve }: PrizeModalProps) {
  const req = game.pendingPrizes[0];
  const [selected, setSelected] = useState<string[]>([]);

  useEffect(() => {
    setSelected([]);
  }, [req?.player, req?.count]);

  if (!req) return null;
  const board = game.players[req.player];
  const needed = Math.min(req.count, board.prizes.length);

  const toggle = (uid: string) =>
    setSelected((cur) =>
      cur.includes(uid)
        ? cur.filter((u) => u !== uid)
        : cur.length >= needed
          ? [...cur.slice(1), uid]
          : [...cur, uid],
    );

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/70 p-4">
      <div className="flex w-full max-w-xl flex-col gap-3 rounded-xl bg-slate-900 p-5 shadow-2xl">
        <h3 className="text-sm font-semibold text-amber-300">
          {board.name}: take {needed} Prize card{needed === 1 ? "" : "s"} ({selected.length}/{needed})
        </h3>
        <div className="flex flex-wrap justify-center gap-3 rounded-lg bg-slate-950/50 p-4">
          {board.prizes.map((c) => (
            <CardView
              key={c.uid}
              card={c.def}
              faceDown
              size="md"
              selected={selected.includes(c.uid)}
              onClick={() => toggle(c.uid)}
            />
          ))}
        </div>
        <div className="flex justify-end">
          <Button size="sm" disabled={selected.length !== needed} onClick={() => onResolve(selected)}>
            Take Prize{needed === 1 ? "" : "s"}
          </Button>
        </div>
      </div>
    </div>
  );
}
