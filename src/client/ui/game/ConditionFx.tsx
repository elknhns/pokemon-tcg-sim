"use client";
/**
 * Pokémon Checkup on the board: each Special Condition plays on its Pokémon (condition-fx.ts), named above the card,
 * with its coin landing on the card itself, so both Active Pokémon can be checked at the same time. The timing, and
 * the damage and cures that go with it, are the batch's (checkup.ts); GameScreen lands those.
 */
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import type { CoinConfig } from "@/data/decklists";
import type { SpecialCondition } from "@/engine";
import { sfxLater } from "@/client/audio/sfx";
import type { SfxName } from "@/client/audio/sfx";
import { CoinBack, CoinFace } from "../lobby/CoinFace";
import { BEAT_HIT, COIN_AT, COIN_FLIP, cureAt, type CheckBatch, type CheckBeat } from "./checkup";
import { conditionFx } from "./condition-fx";
import type { Spot } from "./mega-aura";
import { COND } from "./MonSlot";

const SOUND: Record<SpecialCondition, SfxName> = { Poisoned: "poison", Burned: "burn", Asleep: "sleep", Confused: "confuse", Paralyzed: "paralyze" };
/** Where a beat's coin is; "none": recovered without one. */
type Coin = "" | "air" | "down" | "none";
const slotOf = (id: string) => document.querySelector<HTMLElement>(`[data-mon="${id}"]`);

/** The card flinches (added to whatever else moves it). */
const flinch = (id: string, delay: number) =>
  slotOf(id)?.animate([0, -5, 5, -3, 3, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 300, delay, composite: "add" });

export function ConditionFx({ b, coins }: { b: CheckBatch; coins: [CoinConfig, CoinConfig] }) {
  const reduce = useReducedMotion();
  const [spots, setSpots] = useState<Record<string, Spot>>({});
  const [on, setOn] = useState<{ i: number; coin: Coin }[]>([]);
  useEffect(() => {
    const stops: (() => void)[] = [];
    const later = (f: () => void, ms: number) => { const t = setTimeout(f, ms); stops.push(() => clearTimeout(t)); };
    const at: Record<string, Spot> = {};
    for (const { mon } of b.beats) {
      const r = slotOf(mon)?.getBoundingClientRect();
      if (r?.width) at[mon] = { x: r.left, y: r.top, w: r.width, h: r.height };
    }
    later(() => setSpots(at), 0);
    const set = (i: number, coin: Coin | null) => setOn((x) => [...x.filter((y) => y.i !== i), ...(coin === null ? [] : [{ i, coin }])]);
    b.beats.forEach((x, i) => {
      later(() => set(i, ""), x.at);
      later(() => set(i, null), x.at + x.ms - 60);
      stops.push(sfxLater(SOUND[x.cond], x.at));
      if (x.cured) {
        stops.push(sfxLater("cured", cureAt(x)));
        if (x.heads === undefined) later(() => set(i, "none"), cureAt(x));
      }
      if (x.heads !== undefined) {
        later(() => set(i, "air"), x.at + COIN_AT);
        later(() => set(i, "down"), x.at + COIN_AT + COIN_FLIP);
        stops.push(sfxLater("coinFlip", x.at + COIN_AT), sfxLater(x.heads ? "coinHeads" : "coinTails", x.at + COIN_AT + COIN_FLIP));
      }
      const slot = slotOf(x.mon);
      if (reduce || !slot || !at[x.mon]) return;
      stops.push(conditionFx(x.cond, slot, at[x.mon], x.at, x.ms - 60, x.cured ? cureAt(x) : undefined));
      if (x.cond !== "Asleep" && x.cond !== "Confused") flinch(x.mon, x.at + BEAT_HIT);
    });
    return () => stops.forEach((f) => f());
  }, [b, reduce]);

  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-0 z-[45]">
      {on.map(({ i, coin }) => {
        const x = b.beats[i], s = spots[x.mon];
        return s && <Beat key={i} x={x} s={s} coin={coin} art={coins[x.player]} reduce={!!reduce} />;
      })}
    </div>
  );
}

function Beat({ x, s, coin, art, reduce }: { x: CheckBeat; s: Spot; coin: Coin; art: CoinConfig; reduce: boolean }) {
  const c = COND[x.cond], size = Math.round(s.w * 0.56), left = s.x + s.w / 2, top = s.y + s.h / 2;
  const result = coin === "down" ? (x.heads ? "Depan, pulih" : "Belakang, belum pulih") : coin === "none" ? "pulih" : null;
  return (
    <>
      <div className="absolute flex justify-center" style={{ left: left - 110, width: 220, top: Math.max(4, s.y - 32) }}>
        <motion.span initial={reduce ? false : { opacity: 0, scale: 0.7 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: "spring", stiffness: 520, damping: 24 }}
          className="rounded-full px-3 py-1 text-[13px] leading-none font-bold whitespace-nowrap shadow-[0_2px_10px_rgba(0,0,0,.6)] ring-2 ring-white/90" style={{ background: c.color, color: c.ink }}>
          {c.label}{result && `: ${result}`}
        </motion.span>
      </div>
      {(coin === "air" || coin === "down") && (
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
