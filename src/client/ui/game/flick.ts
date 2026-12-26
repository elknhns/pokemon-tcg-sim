/** Throwing a coin by hand: from the finger's path to a throw, and waiting for one (no React here). */

/** The shortest a thrown coin flies: also what every other coin takes (CoinTossHost FLIP, checkup COIN_FLIP). */
export const FLICK_MIN_MS = 600;
/** A tap's strength, and a coin's that throws itself. */
export const TAP_POWER = 0.35;
/** Only the end of the path counts: how fast it was let go, not how long it was held. */
const WINDOW_MS = 90;
/** px per ms: at or under the first it barely leaves the hand, from the second on it's thrown as hard as it goes. */
const SLOW = 0.15, FAST = 2.4;

export interface Point { x: number; y: number; t: number }

/** 0 (a gentle drop) to 1 (as hard as it goes), whichever way it's flicked. */
export function flickPower(trail: Point[]): number {
  const end = trail[trail.length - 1], first = trail[0];
  if (!end || !first) return TAP_POWER;
  if (Math.max(...trail.map((p) => Math.hypot(p.x - first.x, p.y - first.y))) < 8) return TAP_POWER;
  const from = trail.find((p) => end.t - p.t <= WINDOW_MS) ?? end;
  const speed = Math.hypot(end.x - from.x, end.y - from.y) / Math.max(16, end.t - from.t);
  return Math.min(1, Math.max(0, (speed - SLOW) / (FAST - SLOW)));
}

/** `room`: how far up it can go. */
export const flightOf = (power: number, reduce = false, room = Infinity) => (reduce
  ? { power: 0, ms: FLICK_MIN_MS, height: 0, spins: 0 }
  : { power, ms: Math.round(FLICK_MIN_MS + 900 * power), height: Math.min(room, Math.round(36 + 250 * power)), spins: 2 + Math.round(7 * power) });

/** Something the rest of an animation waits for, for as long as it takes. */
export interface Gate { on: (f: () => void) => () => void; open: () => void }
export function makeGate(): Gate {
  let opened = false;
  const waiting = new Set<() => void>();
  return {
    on(f) {
      if (opened) f();
      else waiting.add(f);
      return () => { waiting.delete(f); };
    },
    open() {
      if (opened) return;
      opened = true;
      const all = [...waiting];
      waiting.clear();
      all.forEach((f) => f());
    },
  };
}

/** `f` at `ms`, or, held at `from` by a gate, as long after it opens as it would have been after `from`. */
export function laterHeld(f: () => void, ms: number, held?: { from: number; gate: Gate }): () => void {
  let t: ReturnType<typeof setTimeout> | undefined;
  const off = held ? held.gate.on(() => { t = setTimeout(f, ms - held.from); }) : undefined;
  if (!held) t = setTimeout(f, ms);
  return () => { off?.(); clearTimeout(t); };
}
