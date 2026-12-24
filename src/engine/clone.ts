import type { GameState } from "./types";

function copy<T>(x: T): T {
  if (typeof x !== "object" || x === null) return x;
  if (Array.isArray(x)) {
    const out = new Array(x.length);
    for (let i = 0; i < x.length; i++) out[i] = copy(x[i]);
    return out as T;
  }
  const out: Record<string, unknown> = {};
  for (const k in x) out[k] = copy(x[k]);
  return out as T;
}

/**
 * A state of its own to change. States are plain data without cycles, so this does what structuredClone does, several
 * times faster (the computer opponent plays out thousands of turns). `cards` never changes after the deal: it's shared.
 */
export function cloneState(s: GameState): GameState {
  const out: Record<string, unknown> = {};
  for (const k in s) out[k] = k === "cards" ? s.cards : copy(s[k as keyof GameState]);
  return out as unknown as GameState;
}
