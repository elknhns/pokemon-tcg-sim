"use client";
/**
 * An attack is called before it plays: the attacking Pokémon's card lifts off its spot, turning over
 * once (front, back, front), to the centre of the board with the attack's name under it, then slams back down (the board shakes),
 * and only then do its coin flips, its hit (AttackFx) and its Knock Outs play.
 */
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import type { LogEntry } from "@/client/net/room-client";
import type { PlayerId } from "@/engine";
import { idName } from "../card-text";
import { boardWidth } from "./board-area";
import { CardFace } from "./CardFace";
import { hold, release, SPIN_EASE } from "./flights";
import { auraOf, megaPulse } from "./mega-aura";
import { topUid } from "./model";
import { shake } from "./shake";
import { sfx } from "@/client/audio/sfx";

/** Card to the centre, one full turn on the way: any faster and its back is only a blur. */
const LIFT = 460;
/** At the centre, with the name. */
const HOLD = 600;
/** Winds up: rises a little and grows, like a hand raised to slam it down. */
const WIND = 150;
/** Down onto its spot, faster and faster. */
const SLAM = 170;
/** Squashed by the impact, then a small rebound. */
const SQUASH = 80;
const REBOUND = 120;
/** A beat after it settles, before the attack's own effects. */
const SETTLE = 140;
/**
 * The whole call, as planned. Coins, the hit and Knock Outs start from the call's own end (`onEnd`), not
 * after this long, so a stalled page can't play them over it. Card flights still use it as an estimate.
 */
export const CALL_MS = LIFT + HOLD + WIND + SLAM + SQUASH + REBOUND + SETTLE;
/** Accelerating all the way down: no slowing before it hits (that reads as being put down, not slammed). */
export const SLAM_EASE = [0.55, 0, 0.95, 0.35] as const;
/** Card height / width. */
const CARD_H = 88 / 63;

export interface CallBatch { at: number; player: PlayerId; pokemon: string; name: string; key: string | null }

/** The attack declared in this update, if any. */
export function callBatch(log: LogEntry[], version: number): CallBatch | null {
  const x = log.find((y) => y.v.version === version && y.e.t === "attack");
  if (!x || x.e.t !== "attack") return null;
  const e = x.e;
  const view = x.prev ?? x.v;
  const mon = [view.players[e.player].active, ...view.players[e.player].bench].find((m) => m?.id === e.pokemon);
  return { at: version, player: e.player, pokemon: e.pokemon, name: e.name, key: mon ? view.cards[topUid(mon)] ?? null : null };
}

type Box = { x: number; y: number; w: number; h: number };

export function AttackCall({ b, mine, who, onEnd }: { b: CallBatch; mine: boolean; who: string; onEnd: () => void }) {
  const reduce = useReducedMotion();
  // Everything starts together, once the slot is measured (a card that mounts a render later runs behind the rest).
  // `slot` null: no card to lift (reduced motion, or it isn't on the board), only the name shows.
  const [geo, setGeo] = useState<{ slot: Box | null } | null>(null);
  const slotEl = useRef<HTMLElement | null>(null);

  useEffect(() => {
    // Measured on the next frame, once the board has its new layout.
    const id = requestAnimationFrame(() => {
      sfx("call", { delay: LIFT - 340 }); // its rise peaks as the card gets there
      const el = document.querySelector<HTMLElement>(`[data-mon="${b.pokemon}"]`);
      const r = el?.getBoundingClientRect();
      if (!el || !r?.width || reduce) return setGeo({ slot: null });
      // The real card leaves its spot while the copy is up (counted, so a card flight on it doesn't show it early).
      hold(el);
      slotEl.current = el;
      setGeo({ slot: { x: r.left, y: r.top, w: r.width, h: r.height } });
    });
    return () => {
      cancelAnimationFrame(id);
      if (slotEl.current) release(slotEl.current);
      slotEl.current = null;
    };
  }, [b, reduce]);

  // It lands: the board jolts. (The real card comes back when the call ends, under the copy that's settled on it.)
  // A Mega's aura pulses out from under it.
  const land = () => { shake("medium"); sfx("slam"); if (geo?.slot) megaPulse(b.key, geo.slot, "small"); };

  const vw = boardWidth(), vh = typeof window === "undefined" ? 800 : window.innerHeight;
  // Big: the Active spot is near the middle already, so the lift reads as the card growing toward you.
  const W = Math.min(vw * 0.62, vh * 0.4, 290);
  const total = CALL_MS / 1000;
  // Breakpoints: up, held, wound up, landed, squashed, rebounded, settled.
  const marks = [0, LIFT, HOLD, WIND, SLAM, SQUASH, REBOUND].reduce<number[]>((acc, d) => [...acc, (acc.at(-1) ?? 0) + d], []).slice(1);
  const times = [0, ...marks.map((ms) => ms / CALL_MS), 1];
  const LAND = marks[3];
  const caption = `${mine ? "Kamu" : who} menyerang dengan`;
  if (!geo) return null;
  const { slot } = geo;

  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-0 z-[58]">
      <motion.div className="absolute inset-0 bg-black" initial={{ opacity: 0 }}
        animate={{ opacity: [0, 0.5, 0.5, 0.5, 0, 0, 0, 0] }} transition={{ duration: total, times }} />
      {slot && b.key && (() => {
        const k = W / slot.w;
        const h = slot.w * CARD_H;
        const y0 = slot.y + (slot.h - h) / 2;
        // Scaled about its centre (so the squash stays on its spot): centre to centre.
        const tx = vw / 2 - (slot.x + slot.w / 2), ty = vh / 2 - 36 - (y0 + h / 2);
        // A Mega glows in its own two colours while it's up, and all the way down.
        const aura = auraOf(b.key);
        const lit = aura ? `0 0 34px 8px ${aura[0]}b3, 0 0 70px 22px ${aura[1]}66` : "0 0 40px 10px rgba(245,196,67,.55)";
        const high = aura ? `0 0 30px 10px ${aura[0]}, 0 30px 60px 14px ${aura[1]}80` : "0 30px 50px 8px rgba(0,0,0,.55)";
        const flat = "0 4px 10px rgba(0,0,0,.5)";
        return (
          <motion.div className="absolute" style={{ left: slot.x, top: y0, width: slot.w, transformOrigin: "50% 50%" }}
            initial={{ x: 0, y: 0, scale: 1 }}
            animate={{
              x: [0, tx, tx, tx, 0, 0, 0, 0],
              y: [0, ty, ty - 4, ty - 26, 0, 0, 0, 0],
              scale: [1, k, k, k * 1.08, 1, 0.9, 1.03, 1],
            }}
            transition={{ duration: total, times, ease: ["easeOut", "easeInOut", "easeOut", SLAM_EASE, "easeOut", "easeInOut", "easeOut"] }}>
            {/* The glow is on what turns, so it turns with it. */}
            <motion.div className="relative rounded-[5%]" style={{ transformStyle: "preserve-3d", transformPerspective: slot.w * 5 }}
              initial={{ rotateY: -360 }}
              animate={{ boxShadow: [flat, lit, lit, high, flat, flat, flat, flat], rotateY: 0 }}
              transition={{ duration: total, times, rotateY: { duration: LIFT / 1000, ease: SPIN_EASE } }}>
              <CardFace cardKey={b.key} width="100%" big style={{ backfaceVisibility: "hidden" }} />
              <div className={`card-back back-p${b.player} absolute inset-0 rounded-[5%]`} style={{ backfaceVisibility: "hidden", transform: "rotateY(180deg)" }} />
            </motion.div>
            <Lander at={LAND / 1000} onLand={land} />
          </motion.div>
        );
      })()}
      <Lander at={total} onLand={onEnd} />
      {/* The attack's name, under the card while it's up. */}
      <motion.div className="left-board absolute flex -translate-x-1/2 flex-col items-center gap-1 text-center"
        style={{ top: `calc(50% + ${(W * CARD_H) / 2 - 36 + 14}px)` }}
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: [0, 1, 1, 0, 0, 0, 0, 0], y: [10, 0, 0, -4, -4, -4, -4, -4] }}
        transition={{ duration: total, times }}>
        <span className="text-xs font-semibold text-slate-200 drop-shadow">{caption}</span>
        <span className="rounded-full bg-[#F5C443] px-5 py-1.5 font-[family-name:var(--font-dmg)] text-xl font-bold whitespace-nowrap text-[#1A1404] shadow-[0_6px_20px_rgba(0,0,0,.6)]">
          {idName(b.name)}
        </span>
      </motion.div>
    </div>
  );
}

/** Calls `onLand` when the slam lands: an animation of nothing, so it keeps time with the card's (a stalled page delays both). */
function Lander({ at, onLand }: { at: number; onLand: () => void }) {
  const done = useRef(false);
  return (
    <motion.span aria-hidden className="absolute" initial={{ opacity: 0 }} animate={{ opacity: 0.001 }}
      transition={{ duration: 0.01, delay: at }}
      onAnimationComplete={() => { if (!done.current) { done.current = true; onLand(); } }} />
  );
}
