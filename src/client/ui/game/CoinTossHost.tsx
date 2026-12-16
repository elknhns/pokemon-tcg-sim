"use client";
/**
 * Coin flips during play (attacks like Mega Kangaskhan ex's "flip until you
 * get tails", Confused / Burned / Asleep checks). Like TCG Pocket, every flip
 * drops a new coin in the middle of the screen, one after another, with a
 * running heads / tails count. Both players see it; it never blocks the board
 * and goes away on its own. Coins use the flipping player's deck coin.
 */
import { idName } from "../card-text";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import type { LogEntry } from "@/client/net/room-client";
import type { DeckId } from "@/data/card-data";
import type { PlayerId, PlayerView } from "@/engine";
import { CoinBack, CoinFace } from "../lobby/CoinFace";
import { callLead } from "./AttackCall";
import { DECK_META } from "../lobby/deck-meta";

const STEP = 0.5; // s between coins
const FLIP = 0.6; // s per coin spin
const HOLD_MS = 1300; // after the last coin lands

/** How long the overlay for `n` flips stays up. */
export const tossMs = (n: number) => ((n - 1) * STEP + FLIP) * 1000 + HOLD_MS;

const WHY: Record<string, string> = { confusion: "cek Bingung", burn: "cek Terbakar", sleep: "cek Tertidur" };

export function CoinTossHost({ v, log, names, decks }: { v: PlayerView; log: LogEntry[]; names: [string, string]; decks: [DeckId | null, DeckId | null] }) {
  const toss = useMemo(() => {
    let last = -1;
    log.forEach(({ e }, i) => { if (e.t === "coin" && e.reason !== "firstPlayer") last = i; });
    if (last < 0) return null;
    const at = log[last].v.version;
    // One overlay per flipping player per update (Burned + Asleep checks can both happen at a turn's end).
    const player = (log[last].e as { player: PlayerId }).player;
    const flips = log.filter((x) => x.v.version === at && x.e.t === "coin" && x.e.reason !== "firstPlayer" && x.e.player === player)
      .map((x) => (x.e as { heads: boolean; reason: string }));
    const reason = flips[flips.length - 1].reason;
    let what = WHY[reason] ?? null;
    if (!what) {
      for (let i = last; i >= 0 && !what; i--) {
        const e = log[i].e;
        if ((e.t === "attack" || e.t === "ability") && e.player === player) what = idName(e.name);
        if (e.t === "turnStart") break;
      }
    }
    // An attack's flips wait for its call (AttackCall) first.
    return { at, player, flips: flips.map((f) => f.heads), what, lead: callLead(log.filter((x) => x.v.version === at)) };
  }, [log]);

  const reduce = useReducedMotion();
  const [seen, setSeen] = useState(-1);
  // Coins landed so far, tied to the toss (a new toss starts again from 0 without a reset).
  const [count, setCount] = useState({ at: -1, n: 0 });
  // Coins in the air or landed: each one appears only when it's thrown, so the row doesn't give away how many are coming.
  const [thrown, setThrown] = useState({ at: -1, n: 0 });
  // The call before an attack's flips has played (no call: straight away).
  const [started, setStarted] = useState(-1);
  const showing = !!toss && toss.at > seen;

  // Count coins as they land, then close.
  useEffect(() => {
    if (!showing || !toss) return;
    const n = toss.flips.length, d = toss.lead;
    const timers = reduce ? [] : toss.flips.flatMap((_, i) => [
      setTimeout(() => setThrown({ at: toss.at, n: i + 1 }), d + i * STEP * 1000),
      setTimeout(() => setCount({ at: toss.at, n: i + 1 }), d + (i * STEP + FLIP) * 1000),
    ]);
    timers.push(setTimeout(() => setStarted(toss.at), d));
    timers.push(setTimeout(() => setSeen(toss.at), d + (reduce ? HOLD_MS : ((n - 1) * STEP + FLIP) * 1000 + HOLD_MS)));
    return () => timers.forEach(clearTimeout);
  }, [showing, toss, reduce]);

  if (!showing || !toss || (toss.lead && started !== toss.at)) return null;
  const landed = reduce ? toss.flips.length : count.at === toss.at ? count.n : 0;
  const heads = toss.flips.slice(0, landed).filter(Boolean).length;
  const tails = landed - heads;
  const deck = decks[toss.player];
  const coin = DECK_META[deck ?? "charizard"].coin;
  const inAir = reduce ? toss.flips.length : thrown.at === toss.at ? thrown.n : 0;
  // One size for every toss: a size picked by the count would tell it too (and "flip until tails" may stop at one).
  const size = 56;
  const who = toss.player === v.you ? "Kamu" : names[toss.player];

  return (
    <motion.div key={toss.at} initial={{ opacity: 0 }} animate={{ opacity: 1 }}
      className="pointer-events-none fixed inset-0 z-[64] flex bg-[#060914]/45 p-4" role="status" aria-live="polite" aria-label="Lempar koin">
      <div className="m-auto flex w-full max-w-md flex-col items-center gap-4 rounded-3xl bg-[#151B2E]/95 px-5 py-5 text-center text-[#EEF1F8] shadow-2xl">
        <p className="m-0 text-sm font-semibold text-[#A7B0C6]">
          {who} lempar koin{toss.what ? <> · <span className="text-[#F5C443]">{toss.what}</span></> : ""}
        </p>
        {/* Left-aligned and growing coin by coin: a centred row would show the total as soon as it opens. */}
        <div className="flex w-full flex-wrap justify-start gap-2.5" style={{ perspective: 600, minHeight: size }}>
          {toss.flips.slice(0, inAir).map((h, i) => (
            <motion.div key={i} className="relative" style={{ width: size, height: size, transformStyle: "preserve-3d" }}
              initial={reduce ? false : { opacity: 0, y: -40, rotateX: 0, scale: 0.6 }}
              animate={{ opacity: 1, y: [-40, -size * 0.9, 0], rotateX: 360 * 3 + (h ? 0 : 180), scale: 1 }}
              transition={{ duration: FLIP, ease: "easeOut", y: { duration: FLIP, times: [0, 0.45, 1] } }}>
              <CoinFace coin={coin} size={size} style={{ position: "absolute", backfaceVisibility: "hidden" }} />
              <CoinBack size={size} style={{ position: "absolute", backfaceVisibility: "hidden", transform: "rotateX(180deg)" }} />
            </motion.div>
          ))}
        </div>
        <div className="flex gap-3 text-sm font-bold">
          <span className="flex items-center gap-1.5 rounded-full bg-[#F5C443]/15 px-3 py-1 text-[#F5C443]">Depan <span className="num-outline text-lg">{heads}</span></span>
          <span className="flex items-center gap-1.5 rounded-full bg-white/5 px-3 py-1 text-slate-300">Belakang <span className="num-outline text-lg">{tails}</span></span>
        </div>
      </div>
    </motion.div>
  );
}
