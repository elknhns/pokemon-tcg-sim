"use client";
/**
 * "Your Turn" / "<name>'s Turn" across the middle of the board when a turn
 * starts. The turn's draw follows straight on: the card takes off as the
 * banner slides out, and the board lights up what can be played once it lands.
 */
import { motion, useReducedMotion } from "motion/react";
import { useEffect } from "react";
import { sfxLater } from "@/client/audio/sfx";
import { FLIGHT_MS } from "./flights";

/** How long the banner is up. */
export const BANNER_MS = 1100;
/** When the turn's drawn card takes off, counted from the banner's start: as it starts to slide out. */
export const BANNER_DRAW_MS = 820;
/** The draw's flight, plus a beat for it to settle in the hand. */
const DRAW_LAND_MS = FLIGHT_MS + 60;
/** When the board lights up what can be played: once the drawn card is in the hand. */
export const TURN_READY_MS = Math.max(BANNER_MS, BANNER_DRAW_MS + DRAW_LAND_MS);

export function TurnBanner({ mine, name, turn }: { mine: boolean; name: string; turn: number }) {
  const reduce = useReducedMotion();
  const color = mine ? "#F5C443" : "#7DD3FC";
  useEffect(() => sfxLater(mine ? "turnMine" : "turnOpp", 0), [mine]);
  return (
    <motion.div aria-live="polite" role="status"
      className="pointer-events-none fixed right-[var(--side)] left-0 top-1/2 z-[60] flex -translate-y-1/2 justify-center overflow-hidden py-5"
      style={{ background: `linear-gradient(90deg, transparent, rgba(6,9,20,.82) 18%, rgba(6,9,20,.82) 82%, transparent)` }}
      initial={{ opacity: 0, scaleY: 0.4 }} animate={{ opacity: [0, 1, 1, 0], scaleY: [0.4, 1, 1, 1] }}
      transition={{ duration: BANNER_MS / 1000, times: [0, 0.14, 0.78, 1], ease: "easeOut" }}>
      <motion.div className="flex flex-col items-center gap-0.5"
        initial={{ x: reduce ? 0 : -60 }} animate={{ x: reduce ? 0 : [-60, 0, 8, 60] }}
        transition={{ duration: BANNER_MS / 1000, times: [0, 0.16, 0.76, 1], ease: "easeOut" }}>
        <p className="m-0 font-[family-name:var(--font-display)] text-4xl font-bold tracking-wide md:text-5xl"
          style={{ color, textShadow: `0 0 24px ${color}88, 0 3px 0 rgba(0,0,0,.6)` }}>
          {mine ? "Your Turn" : `${name}'s Turn`}
        </p>
        <p className="m-0 text-xs font-semibold tracking-[0.25em] text-slate-300 uppercase">Giliran {turn}</p>
      </motion.div>
    </motion.div>
  );
}
