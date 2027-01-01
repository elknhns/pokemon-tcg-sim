/**
 * Which sound a game event makes, for the events no animation host plays
 * itself. Card movement (draw, play, attach, discard, Prize cards) sounds with
 * its card flight (flights.ts); attacks, coins, Knock Outs, evolutions,
 * Abilities, turns and the result sound in their own overlays.
 */
import type { GameEvent } from "@/engine";
import type { SfxName } from "./sfx";

export function eventSfx(e: GameEvent): SfxName | null {
  switch (e.t) {
    case "retreat":
    case "switch":
    case "swap":
      return "swap";
    case "heal":
      return e.amount > 0 ? "heal" : null;
    case "condition":
      return e.removed ? null : "status";
    case "stadium":
      return "place";
    case "useStadium":
      return "play";
    case "nothingFound":
    case "trainerFailed":
    case "retreatFailed":
      return "nothing";
    default:
      return null;
  }
}

/** Sounds for one update's events: each kind once (three heals in one update are one chime). */
export function updateSfx(events: GameEvent[]): SfxName[] {
  const out: SfxName[] = [];
  for (const e of events) {
    const s = eventSfx(e);
    if (s && !out.includes(s)) out.push(s);
  }
  return out;
}

/** A hit's strength from its damage: 10 is a tap, 120+ lands hard. */
export const hitStrength = (amount: number) => Math.min(1.6, Math.max(0.55, 0.45 + amount / 110));

export type HitTier = 0 | 1 | 2 | 3 | 4;
/**
 * How big a hit looks and sounds, in steps a player can tell apart: nothing, under 60, 60+, 130+, 220+.
 * Of the attacks in the pool, by their printed damage, that's about 57%, 27%, 12% and 3%, so the biggest stays a rare sight.
 */
export const hitTier = (amount: number): HitTier => (amount <= 0 ? 0 : amount < 60 ? 1 : amount < 130 ? 2 : amount < 220 ? 3 : 4);
