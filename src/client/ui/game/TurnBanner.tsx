"use client";
/**
 * "Your Turn" / "<name>'s Turn" across the middle of the board when a turn
 * starts. The turn's draw follows straight on: the card takes off as the
 * banner slides out, and the board lights up what can be played once it lands.
 */
import { motion, useReducedMotion } from "motion/react";
import { useEffect } from "react";
import { sfxLater } from "@/client/audio/sfx";
import { BAND, MegaText } from "../MegaText";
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
  const tone = mine ? "mega" : "foe";
  useEffect(() => sfxLater(mine ? "turnMine" : "turnOpp", 0), [mine]);
  return (
    <motion.div aria-live="polite" role="status"
      className="pointer-events-none fixed right-[calc(var(--side)+var(--arena-x))] left-[var(--arena-x)] top-1/2 z-[60] flex -translate-y-1/2 justify-center overflow-hidden py-12"
      initial={{ opacity: 0, scaleY: 0.4 }} animate={{ opacity: [0, 1, 1, 0], scaleY: [0.4, 1, 1, 1] }}
      transition={{ duration: BANNER_MS / 1000, times: [0, 0.14, 0.78, 1], ease: "easeOut" }}>
      <span aria-hidden className={`absolute inset-x-[-5%] top-1/2 h-14 -translate-y-1/2 -rotate-2 md:h-[72px] ${BAND[tone]}`} />
      <motion.div className="relative flex flex-col items-center"
        initial={{ x: reduce ? 0 : -60 }} animate={{ x: reduce ? 0 : [-60, 0, 8, 60] }}
        transition={{ duration: BANNER_MS / 1000, times: [0, 0.16, 0.76, 1], ease: "easeOut" }}>
        <span className="-rotate-2"><MegaText text={mine ? "Your Turn" : `${name}'s Turn`} tone={tone} size="clamp(64px, 9vw, 104px)" max="min(88vw, calc(100vw - var(--side) - 2.5rem))" /></span>
        <span className="absolute top-full rounded-full bg-[#0B1020]/85 px-3 py-1 text-xs font-semibold whitespace-nowrap text-[#EEF1F8]">Giliran {turn}</span>
      </motion.div>
    </motion.div>
  );
}
