"use client";
/**
 * The stadium under the cards: a lit pitch of real-looking grass (ArenaFloor, the whole board) and, centred on the
 * Active Pokémon, our mark painted on it with a storm that swirls while a Mega is Active (ArenaCentre).
 * All of it is still, except the storm: one image, turned by the compositor, so nothing is repainted per frame.
 */
import { AnimatePresence, motion } from "motion/react";
import type { PlayerView } from "@/engine";
import { MARK_BARS, MARK_OUTLINE } from "../mega-paths";
import { auraOf, type Aura } from "./mega-aura";

export function ArenaFloor() {
  return (
    <div aria-hidden className="arena-floor pointer-events-none absolute inset-0 z-0">
      <div className="arena-turf absolute inset-0" />
      <div className="arena-lights absolute inset-0" />
      <div className="absolute inset-x-2 inset-y-1.5 rounded-[14px] border-2 border-white/15 lg:inset-x-3 lg:inset-y-2.5" />
    </div>
  );
}

/** The colours of a side's Active Pokémon while it's a Mega. */
function activeAura(v: PlayerView, p: 0 | 1): Aura | null {
  const top = v.players[p].active?.stack.at(-1);
  return top ? auraOf(v.cards[top] ?? null) : null;
}

/** `veiled`: their Active is still face down on screen, so its colours don't give it away. */
export function ArenaCentre({ v, veiled }: { v: PlayerView; veiled?: boolean }) {
  const opp = veiled ? null : activeAura(v, v.you === 0 ? 1 : 0), me = activeAura(v, v.you);
  const [a, b] = opp && me ? [opp, me] : [opp ?? me, opp ?? me];
  return (
    <div aria-hidden className="pointer-events-none absolute top-1/2 left-1/2 -z-10 size-[370px] -translate-1/2 md:size-[520px] lg:size-[600px]">
      <svg viewBox="0 0 64 64" className="absolute inset-0 size-full">
        <defs>
          <linearGradient id="arena-paint" gradientUnits="userSpaceOnUse" x1="8" y1="8" x2="56" y2="56">
            <stop offset=".08" stopColor="#FF7DB9" /><stop offset=".4" stopColor="#FFD96B" />
            <stop offset=".68" stopColor="#7DF5D0" /><stop offset=".95" stopColor="#86C1FF" />
          </linearGradient>
        </defs>
        <circle cx="32" cy="32" r="29" fill="rgba(3,28,30,.42)" />
        <path d="M-60 32 H1.4 M62.6 32 H124" stroke="rgba(255,255,255,.32)" strokeWidth=".35" />
        <circle cx="32" cy="32" r="30.6" fill="none" stroke="rgba(255,255,255,.32)" strokeWidth=".35" />
        <g fill="none" stroke="url(#arena-paint)" strokeLinejoin="round" opacity=".42">
          <circle cx="32" cy="32" r="28" strokeWidth="2.6" />
          <g transform="translate(6.4 6.4) scale(.8)">
            <path d={MARK_BARS} strokeWidth="6" />
            <path d={MARK_OUTLINE} strokeWidth="10.5" />
          </g>
        </g>
      </svg>
      <AnimatePresence>
        {a && b && (
          <motion.div key={[...a, ...b].join()} className="absolute -inset-[16%]" initial={{ opacity: 0, scale: 0.7 }} animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 1.1 }} transition={{ duration: 1.1, ease: "easeOut" }}>
            <div className="arena-storm absolute inset-0" style={{ background: `conic-gradient(${a[0]}, ${b[1]}, ${b[0]}, ${a[1]}, ${a[0]})` }} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
