/**
 * Deterministic, seedable PRNG (mulberry32) plus game-specific helpers.
 *
 * Determinism matters: given the same seed and the same sequence of actions,
 * the game must replay identically. This makes the engine fully testable and
 * is the basis for authoritative server-side multiplayer later on.
 */

import type { Coin } from "./types";

export interface Rng {
  /** Next float in [0, 1). */
  next(): number;
  /** Current internal state (so it can be persisted in GameState). */
  seed: number;
}

/** mulberry32 — small, fast, good enough for a card game. */
export function createRng(seed: number): Rng {
  let state = seed >>> 0;
  return {
    get seed() {
      return state;
    },
    next() {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
  };
}

/** Integer in [0, max). */
export function randInt(rng: Rng, max: number): number {
  return Math.floor(rng.next() * max);
}

export function flipCoin(rng: Rng): Coin {
  return rng.next() < 0.5 ? "heads" : "tails";
}

export function flipCoins(rng: Rng, count: number): Coin[] {
  return Array.from({ length: count }, () => flipCoin(rng));
}

/**
 * Fisher–Yates shuffle returning a new array; does not mutate the input.
 * Advances the rng state.
 */
export function shuffle<T>(rng: Rng, items: readonly T[]): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = randInt(rng, i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
