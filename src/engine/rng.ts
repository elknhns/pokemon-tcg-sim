/**
 * Deterministic RNG stored in GameState as a single uint32 (mulberry32).
 * Same seed + same actions ⇒ same game on server and in tests.
 */

import type { GameState } from "./types";

export function nextRandom(state: GameState): number {
  let t = (state.rng = (state.rng + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export const flipCoin = (state: GameState): boolean => nextRandom(state) < 0.5;

/** Fisher–Yates in place. */
export function shuffle<T>(state: GameState, arr: T[]): void {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(nextRandom(state) * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}
