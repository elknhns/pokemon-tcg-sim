"use client";

import { useEffect, useState } from "react";
import { motion } from "motion/react";
import type { GameState } from "@/legacy/engine/types";
import { CardView } from "./CardView";
import { Button } from "@/components/ui/button";

interface PrizeModalProps {
  game: GameState;
  onResolve: (uids: string[]) => void;
}

const REVEAL_MS = 1900;

/**
 * Prize selection: the owed player picks face-down Prize cards laid out 2×3.
 * On confirm, the chosen cards flip face-up, are shown for a beat, then animate
 * down toward the hand before the engine moves them in.
 */
export function PrizeModal({ game, onResolve }: PrizeModalProps) {
  const req = game.pendingPrizes[0];
  const [selected, setSelected] = useState<string[]>([]);
  const [revealing, setRevealing] = useState(false);

  useEffect(() => {
    setSelected([]);
    setRevealing(false);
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

  const confirm = () => {
    setRevealing(true);
    window.setTimeout(() => onResolve(selected), REVEAL_MS);
  };

  const pickedCards = selected
    .map((uid) => board.prizes.find((c) => c.uid === uid))
    .filter((c): c is NonNullable<typeof c> => !!c);

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/70 p-4">
      <div className="flex w-full max-w-md flex-col items-center gap-3 rounded-xl bg-slate-900 p-5 shadow-2xl">
        {!revealing ? (
          <>
            <h3 className="text-sm font-semibold text-amber-300">
              {board.name}: take {needed} Prize card{needed === 1 ? "" : "s"} ({selected.length}/
              {needed})
            </h3>
            {/* 2 columns × 3 rows */}
            <div className="grid grid-cols-2 gap-3 rounded-lg bg-slate-950/50 p-4">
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
            <Button size="sm" disabled={selected.length !== needed} onClick={confirm}>
              Take Prize{needed === 1 ? "" : "s"}
            </Button>
          </>
        ) : (
          <div className="flex h-72 items-center justify-center gap-3 overflow-hidden">
            {pickedCards.map((c, i) => (
              <motion.div
                key={c.uid}
                initial={{ scale: 0.6, opacity: 0, rotateY: 90 }}
                animate={{
                  scale: [0.6, 1.15, 1, 1, 0.7],
                  rotateY: [90, 0, 0, 0, 0],
                  y: [0, 0, 0, 0, 360],
                  opacity: [0, 1, 1, 1, 0],
                }}
                transition={{ duration: REVEAL_MS / 1000, times: [0, 0.18, 0.3, 0.72, 1], delay: i * 0.12 }}
              >
                <CardView card={c.def} size="lg" />
              </motion.div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
