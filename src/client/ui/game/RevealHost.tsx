"use client";
/**
 * When the opponent searches their deck with a card that says "reveal them",
 * the found cards are shown here for a second before they disappear into
 * their hand (engine `move` events with `reveal`); so are cards they show
 * from their hand (`reveal` events). A small strip under the opponent's hand:
 * it never blocks or dims the board, and the log keeps the cards for later.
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
    if (isPrize(prize)) return { at, keys: shown(prize, v.you), via: null, fromHand: false, prize: prize.t === "prizeLook" ? "Hanya kamu yang melihatnya" : "Sekarang terbuka" };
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
  const at = latest?.at ?? -1, count = latest?.keys.length ?? 0;
  // Shown for a beat, then gone by itself. Its clock depends on nothing but the reveal itself: whatever the
  // opponent does next makes a new `latest`, which mustn't start the clock again.
  useEffect(() => {
    if (!showing) return;
    const t = setTimeout(() => setSeen(at), revealMs(count));
    return () => clearTimeout(t);
  }, [showing, at, count]);

  return (
    <AnimatePresence>
      {showing && latest && (
        <motion.div key={latest.at} initial={{ opacity: 0, y: -16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -16 }} transition={{ duration: 0.18 }}
          className="pr-board pointer-events-none fixed inset-x-0 top-11 z-[65] flex justify-center pl-4 md:top-14" role="status" aria-live="polite" aria-label="Kartu yang ditunjukkan lawan">
          <div className="panel flex max-w-full items-center gap-3 rounded-2xl py-1.5 pr-1.5 pl-3.5 text-[#EEF1F8] shadow-[0_10px_24px_rgba(0,0,0,.45)] [--reveal-w:48px] md:[--reveal-w:68px]">
            <p className="m-0 max-w-36 text-xs leading-snug md:max-w-52 md:text-sm">
              <span className="block font-bold text-[#F5C443]">{latest.prize ? "Kartu Hadiah" : latest.via ?? name}</span>
              {latest.prize ?? `${latest.fromHand ? "Menunjukkan" : "Mengambil"} ${count === 1 ? card(latest.keys[0]).nameId : `${count} kartu`}`}
            </p>
            {/* Many cards overlap instead of wrapping: the strip stays one card high. */}
            <div className="flex min-w-0 pr-[var(--reveal-w)]">
              {latest.keys.map((k, i) => (
                <motion.div key={i} className={i === count - 1 ? "w-0 shrink-0" : "w-[calc(var(--reveal-w)+4px)] min-w-0 shrink"} initial={{ opacity: 0, rotateY: 90 }} animate={{ opacity: 1, rotateY: 0 }} transition={{ delay: STAGGER * i, duration: ENTER }}>
                  <div className="pointer-events-auto w-[var(--reveal-w)]"><ReadCard cardKey={k} sizes="68px" /></div>
                </motion.div>
              ))}
            </div>
          </div>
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
