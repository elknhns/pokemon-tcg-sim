"use client";
/**
 * When the opponent searches their deck with a card that says "reveal them",
 * the found cards are shown here for a second before they disappear into
 * their hand (engine `move` events with `reveal`); so are cards they show
 * from their hand (`reveal` events). It never blocks the board.
 */
import { idName } from "../card-text";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import type { LogEntry } from "@/client/net/room-client";
import type { PlayerId, PlayerView } from "@/engine";
import { card } from "@/engine/catalog";
import { ReadCard } from "./read-card";

/** Cards shown to both players: taken from the deck, or from a hand. */
const shown = (e: LogEntry["e"], you: PlayerId): string[] => (
  e.t === "prizeUp" || (e.t === "prizeLook" && e.key !== "?") ? [e.key] : (e.t === "reveal" || (e.t === "move" && e.reveal)) && e.player !== you ? e.keys : []);
const isPrize = (e: LogEntry["e"]) => e.t === "prizeUp" || e.t === "prizeLook";

export function RevealHost({ v, log, name }: { v: PlayerView; log: LogEntry[]; name: string }) {
  const latest = useMemo(() => {
    let last = -1;
    log.forEach(({ e }, i) => { if (shown(e, v.you).length) last = i; });
    if (last < 0) return null;
    const at = log[last].v.version;
    const prize = log[last].e;
    // A Prize card turned face up (for both), or one only you may look at.
    if (isPrize(prize)) return { at, keys: shown(prize, v.you), via: null, fromHand: false, prize: prize.t === "prizeLook" ? "Kartu Hadiah ini hanya kamu yang lihat" : "Kartu Hadiah ini sekarang terbuka" };
    const keys = log.flatMap(({ e, v: after }) => (after.version === at && !isPrize(e) ? shown(e, v.you) : []));
    const fromHand = log[last].e.t === "reveal";
    // What caused it: often played an update earlier, before the "choose cards" prompt was answered.
    let src = null;
    for (let i = last; i >= 0 && !src; i--) {
      const e = log[i].e;
      if ((e.t === "playTrainer" || e.t === "ability" || e.t === "attack") && e.player !== v.you) src = e;
      if (e.t === "turnStart") break;
    }
    const via = !src ? null : src.t === "playTrainer" ? card(src.key).nameId : src.t === "ability" || src.t === "attack" ? idName(src.name) : null;
    return { at, keys, via, fromHand, prize: null };
  }, [log, v.you]);
  const [seen, setSeen] = useState(-1);
  const showing = !!latest && latest.at > seen;
  // Shown for a beat, then gone by itself: no button, and the board stays playable underneath.
  useEffect(() => {
    if (!showing || !latest) return;
    const t = setTimeout(() => setSeen(latest.at), revealMs(latest.keys.length));
    return () => clearTimeout(t);
  }, [showing, latest]);

  return (
    <AnimatePresence>
      {showing && latest && (
        <motion.div key={latest.at} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}
          className="pointer-events-none fixed inset-0 z-[65] flex bg-[#060914]/55 p-4 pr-board" role="status" aria-live="polite" aria-label="Kartu yang ditunjukkan lawan">
          <motion.div initial={{ scale: 0.94 }} animate={{ scale: 1 }} exit={{ scale: 0.97 }}
            className="m-auto flex w-full max-w-xl flex-col items-center gap-3 rounded-3xl bg-[#151B2E]/95 p-5 text-center text-[#EEF1F8] shadow-2xl">
            <span className="text-xs font-semibold tracking-[.08em] text-[#A7B0C6] uppercase">{latest.prize ? "Kartu Hadiah" : "Ditunjukkan lawan"}</span>
            <p className="m-0 text-base font-bold">
              {latest.prize ?? <>{name}{latest.via ? <> memakai <span className="text-[#F5C443]">{latest.via}</span> dan</> : ""} {latest.fromHand ? "menunjukkan" : "mengambil"} {latest.keys.length} kartu dari {latest.fromHand ? "tangan" : "deck"}</>}
            </p>
            <div className="flex flex-wrap justify-center gap-2.5">
              {latest.keys.map((k, i) => (
                <motion.div key={i} className="pointer-events-auto" initial={{ opacity: 0, y: 14, rotateY: 90 }} animate={{ opacity: 1, y: 0, rotateY: 0 }} transition={{ delay: STAGGER * i, duration: ENTER }}>
                  <ReadCard cardKey={k} big sizes="180px" width={latest.keys.length > 4 ? "clamp(64px, 20vw, 104px)" : "clamp(96px, 28vw, 168px)"} className="shadow-[0_10px_24px_rgba(0,0,0,.5)]" />
                </motion.div>
              ))}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

const ENTER = 0.3;
const STAGGER = 0.08;
const HOLD_MS = 1000;
/** How long a reveal of `n` cards stays up: cards flip in, then 1 s fully visible. */
export const revealMs = (n: number) => Math.round((ENTER + STAGGER * Math.max(0, n - 1)) * 1000) + HOLD_MS;
