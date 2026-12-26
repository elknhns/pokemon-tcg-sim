"use client";
/**
 * The Knock Out that takes the last Prize cards: nothing is left to choose, so
 * the cards are simply turned over, big, for both players to see before the
 * result comes up.
 */
import { motion } from "motion/react";
import { useEffect } from "react";
import { sfxLater } from "@/client/audio/sfx";
import type { LogEntry } from "@/client/net/room-client";
import type { PlayerId } from "@/engine";
import { CardFace } from "./CardFace";

export interface LastPrizeBatch {
  at: number;
  player: PlayerId;
  keys: string[];
}

/** The Prize cards that won the game in update `version`, if they did. */
export function lastPrizeBatch(log: LogEntry[], version: number): LastPrizeBatch | null {
  const here = log.filter((x) => x.v.version === version).map((x) => x.e);
  const over = here.find((e) => e.t === "gameOver");
  if (!over || over.t !== "gameOver" || over.reason !== "prizes") return null;
  let player: PlayerId | null = null;
  const keys: string[] = [];
  for (const e of here) {
    if (e.t !== "prizeTaken") continue;
    player = e.player;
    keys.push(...(e.keys ?? []).filter((k) => k !== "?"));
  }
  return player === null || !keys.length ? null : { at: version, player, keys };
}

const ENTER = 0.45;
const STAGGER = 0.12;
const HOLD_MS = 1600;
/** On screen from the first card turning over until the result may show. */
export const lastPrizeMs = (n: number) => Math.round((ENTER + STAGGER * Math.max(0, n - 1)) * 1000) + HOLD_MS;

export function LastPrize({ b, mine, name }: { b: LastPrizeBatch; mine: boolean; name: string }) {
  const many = b.keys.length > 1;
  useEffect(() => sfxLater("lastPrize", 0), []);
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.2 }}
      className="pointer-events-none fixed inset-0 z-[65] flex bg-[#060914]/60 p-4 pr-board" role="status" aria-live="polite">
      <div className="m-auto flex flex-col items-center gap-4 text-center text-[#EEF1F8]">
        <span className="text-xs font-semibold tracking-[.12em] text-[#F5C443] uppercase">Kartu Hadiah terakhir</span>
        <p className="m-0 text-base font-bold">{mine ? "Kamu" : name} mengambil {many ? `${b.keys.length} kartu Hadiah terakhir` : "kartu Hadiah terakhir"}</p>
        <div className="flex flex-wrap justify-center gap-3 [perspective:900px]">
          {b.keys.map((k, i) => (
            <motion.div key={i} className="relative [transform-style:preserve-3d]"
              initial={{ rotateY: 180, y: 24, scale: 0.8 }} animate={{ rotateY: 0, y: 0, scale: 1 }}
              transition={{ delay: STAGGER * i, duration: ENTER, ease: "easeOut" }}>
              <div className="[backface-visibility:hidden]">
                <CardFace cardKey={k} big sizes="220px" width={many ? "clamp(96px, 26vw, 168px)" : "clamp(140px, 42vw, 220px)"}
                  className="shadow-[0_0_40px_rgba(245,196,67,.45),0_12px_28px_rgba(0,0,0,.55)]" />
              </div>
              <div className={`card-back back-p${b.player} absolute inset-0 rounded-[5%] [backface-visibility:hidden] [transform:rotateY(180deg)]`} />
            </motion.div>
          ))}
        </div>
      </div>
    </motion.div>
  );
}
