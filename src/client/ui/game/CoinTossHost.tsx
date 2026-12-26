"use client";
/**
 * Coin flips during play (attacks like Mega Kangaskhan ex's "flip until you
 * get tails", a Confused Pokémon's attack; those at Pokémon Checkup land on the Pokémon itself: ConditionFx). Like TCG Pocket, every flip
 * drops a new coin in the middle of the screen, one after another, with a
 * running heads / tails count. Both players see it, and it goes away on its own.
 * The player flipping throws the first coin themselves (FlickCoin). Coins use the flipping player's deck coin.
 */
import { idName } from "../card-text";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { LogEntry } from "@/client/net/room-client";
import { isToss } from "./checkup";
import type { PlayerId, PlayerView } from "@/engine";
import { COIN_TILT, CoinBody, coinView } from "../lobby/CoinFace";
import { FLICK_HINT, FlickCoin } from "./FlickCoin";
import type { CoinConfig } from "@/data/decklists";
import { sfx } from "@/client/audio/sfx";

const FLIP = 0.6; // s per coin spin
const REST = 0.7; // s each result is there to be read before the next coin goes up (a next coin already tells it was heads, in "until tails")
const STEP = FLIP + REST; // s from one coin to the next
const HOLD_MS = 1300; // after the last coin lands

/** How long the overlay for `n` flips stays up. */
export const tossMs = (n: number) => ((n - 1) * STEP + FLIP) * 1000 + HOLD_MS;

const WHY: Record<string, string> = { confusion: "cek Bingung" };

export interface Toss { at: number; player: PlayerId; flips: boolean[]; what: string | null }

/** The latest flips the overlay shows: one player's, in one update. */
export function lastToss(log: LogEntry[]): Toss | null {
  const last = log.findLastIndex(({ e }) => isToss(e));
  if (last < 0) return null;
  const at = log[last].v.version;
  const player = (log[last].e as { player: PlayerId }).player;
  const flips = log.filter((x) => x.v.version === at && isToss(x.e) && x.e.player === player)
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
  return { at, player, flips: flips.map((f) => f.heads), what };
}

/** The size of a coin about to be thrown, beside the others' (they line up small once they're down). */
const BIG = 2.1;
/** s it stays big once it's down, showing its side, before it joins the row (done before the next one goes up). */
const SHOW = 0.35;

/**
 * `wait`: the update whose coins these may be is still playing its attack call; nothing starts until it's false.
 * `ready`: the flipping player is this one, and throws the first coin (FlickCoin); the rest follow on their own.
 * `onThrown` comes as that coin is about to land (one FLIP before): from there on it's timed like any other toss.
 */
export function CoinTossHost({ v, toss, names, coins, wait = -1, ready = false, onThrown, onDone }: {
  v: PlayerView; toss: Toss | null; names: [string, string]; coins: [CoinConfig, CoinConfig]; wait?: number; ready?: boolean;
  onThrown?: (at: number) => void; onDone?: (at: number) => void;
}) {
  const reduce = useReducedMotion();
  const [seen, setSeen] = useState(-1);
  // Coins landed so far, tied to the toss (a new toss starts again from 0 without a reset).
  const [count, setCount] = useState({ at: -1, n: 0 });
  // Coins in the air or landed: each one appears only when it's thrown, so the row doesn't give away how many are coming.
  const [thrown, setThrown] = useState({ at: -1, n: 0 });
  // An attack's flips wait for its call (AttackCall) to end.
  const showing = !ready && !!toss && toss.at > seen && toss.at !== wait;

  // This player's own first coin: thrown by hand (`air`), then down with the rest.
  const [byHand, setByHand] = useState({ at: -1, air: false });
  if (ready && toss && byHand.at !== toss.at) setByHand({ at: toss.at, air: false });
  const hand = !!toss && byHand.at === toss.at;
  const landing = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(landing.current), []);
  const row = useRef<HTMLDivElement>(null);
  const [rowW, setRowW] = useState(0);
  useLayoutEffect(() => { if (ready && row.current) setRowW(row.current.clientWidth); }, [ready]);

  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; });
  // Count coins as they land, then close.
  useEffect(() => {
    if (!showing || !toss) return;
    const n = toss.flips.length;
    const timers = reduce ? [] : toss.flips.flatMap((_, i) => [
      setTimeout(() => { setThrown({ at: toss.at, n: i + 1 }); if (i || !hand) sfx("coinFlip"); }, i * STEP * 1000),
      setTimeout(() => { setCount({ at: toss.at, n: i + 1 }); sfx(toss.flips[i] ? "coinHeads" : "coinTails"); }, (i * STEP + FLIP) * 1000),
    ]);
    timers.push(setTimeout(() => { setSeen(toss.at); done.current?.(toss.at); }, (reduce ? HOLD_MS : ((n - 1) * STEP + FLIP) * 1000 + HOLD_MS)));
    return () => timers.forEach(clearTimeout);
  }, [showing, toss, reduce, hand]);

  if (!toss || !(showing || ready)) return null;
  const landed = ready ? 0 : reduce ? toss.flips.length : count.at === toss.at ? count.n : 0;
  const heads = toss.flips.slice(0, landed).filter(Boolean).length;
  const tails = landed - heads;
  const coin = coins[toss.player];
  const inAir = ready ? 1 : reduce ? toss.flips.length : Math.max(hand ? 1 : 0, thrown.at === toss.at ? thrown.n : 0);
  // One size for every toss: a size picked by the count would tell it too (and "flip until tails" may stop at one).
  const size = 56;
  // Big in the middle until it's down, then into its place at the start of the row.
  const big = hand && !landed, bigSize = Math.round(size * BIG), stage = bigSize + 24;
  const who = toss.player === v.you ? "Kamu" : names[toss.player];

  return (
    <motion.div key={toss.at} initial={{ opacity: 0 }} animate={{ opacity: 1 }}
      className="pointer-events-none fixed inset-0 z-[64] flex bg-[#060914]/45 p-4 pr-board" role="status" aria-live="polite" aria-label="Lempar koin">
      <div className="m-auto flex w-full max-w-md flex-col items-center gap-4 rounded-3xl bg-[#151B2E]/95 px-5 py-5 text-center text-[#EEF1F8] shadow-2xl">
        <p className="m-0 text-sm font-semibold text-[#A7B0C6]">
          {who} lempar koin{toss.what ? <> · <span className="text-[#F5C443]">{toss.what}</span></> : ""}
        </p>
        {/* Left-aligned and growing coin by coin: a centred row would show the total as soon as it opens. */}
        <motion.div ref={row} className="flex w-full flex-wrap content-start justify-start gap-2.5"
          initial={false} animate={{ minHeight: `${big ? stage : size}px` }} transition={{ duration: reduce ? 0 : 0.28, delay: landed && !reduce ? SHOW : 0, ease: "easeOut" }}>
          {toss.flips.slice(0, inAir).map((h, i) => (!i && hand ? (
            // Drawn big and shrunk into the row, not the other way round: enlarged, it would be blurry.
            <div key="hand" className="relative z-10" style={{ width: size, height: size }}>
            <motion.div className="absolute" style={{ left: (size - bigSize) / 2, top: (size - bigSize) / 2 }}
              initial={false} animate={big ? { x: (rowW - size) / 2, y: (stage - size) / 2, scale: 1 } : { x: 0, y: 0, scale: size / bigSize }}
              transition={{ duration: landed && !reduce ? 0.28 : 0, delay: landed && !reduce ? SHOW : 0, ease: "easeOut" }}>
              <FlickCoin coin={coin} size={bigSize} heads={h} reduce={!!reduce} onThrow={(ms) => {
                setByHand({ at: toss.at, air: true });
                landing.current = setTimeout(() => onThrown?.(toss.at), ms - FLIP * 1000);
              }} />
            </motion.div>
            </div>
          ) : (
            <motion.div key={i} className="relative" style={{ width: size, height: size, transformStyle: "preserve-3d", transformPerspective: coinView(size) }}
              initial={reduce ? false : { opacity: 0, y: -40, rotateX: COIN_TILT, scale: 0.6 }}
              animate={{ opacity: 1, y: [-40, -size * 0.9, 0], rotateX: 360 * 3 + (h ? 0 : 180) + COIN_TILT, scale: 1 }}
              // See-through only for a moment: opacity flattens what's 3D.
              transition={{ duration: FLIP, ease: "easeOut", opacity: { duration: 0.08 }, y: { duration: FLIP, times: [0, 0.45, 1] } }}>
              <CoinBody coin={coin} size={size} />
            </motion.div>
          )))}
        </motion.div>
        {big && <p className="m-0 text-sm font-semibold" style={{ visibility: byHand.air ? "hidden" : undefined }}>{FLICK_HINT}</p>}
        <div className="flex gap-3 text-sm font-bold">
          <span className="flex items-center gap-1.5 rounded-full bg-[#F5C443]/15 px-3 py-1 text-[#F5C443]">Depan <span className="num-outline text-lg">{heads}</span></span>
          <span className="flex items-center gap-1.5 rounded-full bg-white/5 px-3 py-1 text-slate-300">Belakang <span className="num-outline text-lg">{tails}</span></span>
        </div>
      </div>
    </motion.div>
  );
}
