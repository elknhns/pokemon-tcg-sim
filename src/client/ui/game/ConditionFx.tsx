"use client";
/**
 * Pokémon Checkup on the board: each Special Condition plays on its Pokémon (condition-fx.ts), named above the card,
 * with its coin landing on the card itself, so both Active Pokémon can be checked at the same time. The timing, and
 * the damage and cures that go with it, are the batch's (checkup.ts); GameScreen lands those.
 */
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import type { CoinConfig } from "@/data/decklists";
import type { SpecialCondition } from "@/engine";
import { sfx } from "@/client/audio/sfx";
import type { SfxName } from "@/client/audio/sfx";
import { CoinBack, CoinFace } from "../lobby/CoinFace";
import { BEAT_HIT, COIN_AT, COIN_FLIP, cureAt, type CheckBatch, type CheckBeat } from "./checkup";
import { conditionFx, cureFx } from "./condition-fx";
import { FLICK_HINT, FlickCoin } from "./FlickCoin";
import { laterHeld, type Gate } from "./flick";
import type { Spot } from "./mega-aura";
import { COND } from "./MonSlot";

const SOUND: Record<SpecialCondition, SfxName> = { Poisoned: "poison", Burned: "burn", Asleep: "sleep", Confused: "confuse", Paralyzed: "paralyze" };
/** Where a beat's coin is; "none": recovered without one. */
type Coin = "" | "ready" | "air" | "down" | "none";
const slotOf = (id: string) => document.querySelector<HTMLElement>(`[data-mon="${id}"]`);

/** The card flinches (added to whatever else moves it). */
const flinch = (id: string, delay: number) =>
  slotOf(id)?.animate([0, -5, 5, -3, 3, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 300, delay, composite: "add" });

/** `held`: the coin this player throws by hand (heldCoin); `gate` opens, and their side goes on, as it comes down. */
export function ConditionFx({ b, coins, held, gate }: { b: CheckBatch; coins: [CoinConfig, CoinConfig]; held?: { beat: number; from: number } | null; gate?: Gate | null }) {
  const reduce = useReducedMotion();
  const [spots, setSpots] = useState<Record<string, Spot>>({});
  const [on, setOn] = useState<{ i: number; coin: Coin }[]>([]);
  useEffect(() => {
    const stops: (() => void)[] = [];
    const wait = held && gate ? { from: held.from, gate } : undefined;
    const you = held ? b.beats[held.beat].player : -1;
    /** `f` at `ms` on the clock of `p`'s side, which stops while their coin waits to be thrown. */
    const later = (f: () => void, ms: number, p: number = -1) => { stops.push(laterHeld(f, ms, wait && p === you && ms >= wait.from ? wait : undefined)); };
    const born = performance.now();
    let opened = 0;
    if (wait) stops.push(wait.gate.on(() => { opened = performance.now(); }));
    const at: Record<string, Spot> = {};
    for (const { mon } of b.beats) {
      const r = slotOf(mon)?.getBoundingClientRect();
      if (r?.width) at[mon] = { x: r.left, y: r.top, w: r.width, h: r.height };
    }
    later(() => setSpots(at), 0);
    const set = (i: number, coin: Coin | null) => setOn((x) => [...x.filter((y) => y.i !== i), ...(coin === null ? [] : [{ i, coin }])]);
    b.beats.forEach((x, i) => {
      const mine = wait && i === held!.beat, go = (f: () => void, ms: number) => later(f, ms, x.player), sound = (n: SfxName, ms: number) => go(() => sfx(n), ms);
      go(() => set(i, ""), x.at);
      go(() => set(i, null), x.at + x.ms - 60);
      sound(SOUND[x.cond], x.at);
      if (x.cured) {
        sound("cured", cureAt(x));
        if (x.heads === undefined) go(() => set(i, "none"), cureAt(x));
      }
      if (x.heads !== undefined) {
        if (mine) later(() => set(i, "ready"), x.at + COIN_AT);
        else { go(() => set(i, "air"), x.at + COIN_AT); sound("coinFlip", x.at + COIN_AT); }
        go(() => set(i, "down"), x.at + COIN_AT + COIN_FLIP);
        sound(x.heads ? "coinHeads" : "coinTails", x.at + COIN_AT + COIN_FLIP);
      }
      const slot = slotOf(x.mon);
      if (reduce || !slot || !at[x.mon]) return;
      const box = at[x.mon], cure = x.cured ? cureAt(x) : undefined;
      if (mine) {
        // Until it's thrown there's no telling when this ends: the picture runs on, and the cure is drawn when it comes.
        const from = wait.from;
        stops.push(conditionFx(x.cond, slot, box, x.at, x.ms - 60, cure, () => Math.max(0, (opened || performance.now()) - born - from)));
        if (cure !== undefined) go(() => stops.push(cureFx(x.cond, slot, box, 0)), cure);
      } else go(() => stops.push(conditionFx(x.cond, slot, box, 0, x.ms - 60, cure === undefined ? undefined : cure - x.at)), x.at);
      if (x.cond !== "Asleep" && x.cond !== "Confused") go(() => flinch(x.mon, BEAT_HIT), x.at);
    });
    return () => stops.forEach((f) => f());
  }, [b, reduce, held, gate]);

  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-0 z-[45]">
      {on.map(({ i, coin }) => {
        const x = b.beats[i], s = spots[x.mon];
        return s && <Beat key={i} x={x} s={s} coin={coin} art={coins[x.player]} reduce={!!reduce} thrower={held?.beat === i ? gate : null} />;
      })}
    </div>
  );
}

function Beat({ x, s, coin, art, reduce, thrower }: { x: CheckBeat; s: Spot; coin: Coin; art: CoinConfig; reduce: boolean; thrower?: Gate | null }) {
  const c = COND[x.cond], size = Math.round(s.w * 0.56), left = s.x + s.w / 2, top = s.y + s.h / 2;
  const result = coin === "down" ? (x.heads ? "Depan, pulih" : "Belakang, belum pulih") : coin === "none" ? "pulih" : null;
  const [flying, setFlying] = useState(false);
  const throwing = coin === "ready" && !flying;
  // As it's about to come down, the checkup goes on (its own coin time is the end of this flight).
  const open = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(open.current), []);
  return (
    <>
      <div className="absolute flex justify-center" style={{ left: left - 110, width: 220, top: Math.max(4, s.y - 32) }}>
        <motion.span initial={reduce ? false : { opacity: 0, scale: 0.7 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: "spring", stiffness: 520, damping: 24 }}
          className="rounded-full px-3 py-1 text-[13px] leading-none font-bold whitespace-nowrap shadow-[0_2px_10px_rgba(0,0,0,.6)] ring-2 ring-white/90" style={{ background: c.color, color: c.ink }}>
          {c.label}{result && `: ${result}`}
        </motion.span>
      </div>
      {thrower && (coin === "ready" || coin === "down") && (
        <div className="absolute" style={{ left: left - size / 2, top: top - size / 2 }}>
          <FlickCoin coin={art} size={size} heads={!!x.heads} reduce={reduce} onThrow={(ms) => { setFlying(true); open.current = setTimeout(thrower.open, ms - COIN_FLIP); }} />
        </div>
      )}
      {thrower && throwing && (
        <div className="absolute flex justify-center" style={{ left: left - 130, width: 260, top: s.y + s.h + 8 }}>
          <span className="rounded-full bg-[#0B1020]/92 px-3 py-1.5 text-[13px] leading-none font-semibold whitespace-nowrap text-[#EEF1F8] shadow-[0_2px_10px_rgba(0,0,0,.6)] ring-1 ring-[#F5C443]/80">{FLICK_HINT}</span>
        </div>
      )}
      {!thrower && (coin === "air" || coin === "down") && (
        // Seen from above: it comes up towards you, turning, and drops back onto the card.
        <motion.div className="absolute" style={{ left: left - size / 2, top: top - size / 2, width: size, height: size, transformStyle: "preserve-3d", transformPerspective: 700 }}
          initial={reduce ? false : { opacity: 0, scale: 0.4, rotateX: 0 }}
          animate={{ opacity: 1, scale: [0.4, 1.5, 1], rotateX: 1080 + (x.heads ? 0 : 180) }}
          transition={{ duration: reduce ? 0 : COIN_FLIP / 1000, ease: "easeOut", opacity: { duration: 0.08 }, scale: { duration: reduce ? 0 : COIN_FLIP / 1000, times: [0, 0.5, 1] } }}>
          <CoinFace coin={art} size={size} style={{ position: "absolute", backfaceVisibility: "hidden" }} />
          <CoinBack size={size} style={{ position: "absolute", backfaceVisibility: "hidden", transform: "rotateX(180deg)" }} />
        </motion.div>
      )}
    </>
  );
}
