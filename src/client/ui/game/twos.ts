/**
 * Effects are drawn "on twos", like the Mega's fire: a new pose `FIRE_FPS` times a second, held in between. The canvases
 * do it themselves (attack-canvas.ts, mega-aura.ts); this does it for what moves as elements. Cards and light stay smooth.
 */
import { easeIn, easeInOut, easeOut } from "motion/react";
import { FIRE_FPS } from "./mega-aura";

type Ease = "easeIn" | "easeOut" | "easeInOut" | "linear";
const EASE: Record<Ease, (p: number) => number> = { easeIn, easeOut, easeInOut, linear: (p) => p };

/** How far along a move of `seconds` looks at `p`: the middle of the pose it's in, and there at the end. */
export function held(p: number, seconds: number): number {
  const n = Math.max(1, Math.round(seconds * FIRE_FPS));
  return p >= 1 ? 1 : (Math.floor(p * n) + 0.5) / n;
}

/** A `motion` transition on twos. Poses are counted over the whole move, so its turning and its path change together.
 * `parts`: between how many keyframes it moves, when it has no `times`. */
export function twos<T extends { duration: number; times?: number[]; ease?: Ease | Ease[] }>(t: T, parts = 1) {
  const times = t.times ?? Array.from({ length: parts + 1 }, (_, i) => i / parts);
  const ease = times.slice(1).map((end, i) => {
    const start = times[i], base = EASE[Array.isArray(t.ease) ? t.ease[i % t.ease.length] : t.ease ?? "easeInOut"];
    return (p: number) => base(p >= 1 ? 1 : Math.min(1, Math.max(0, (held(start + p * (end - start), t.duration) - start) / (end - start))));
  });
  return { ...t, times, ease };
}

/** The same for the CSS animations of every `[data-twos]` in `root`. */
export function cssTwos(root: HTMLElement | null) {
  for (const el of root?.querySelectorAll<HTMLElement>("[data-twos]") ?? []) for (const a of el.getAnimations()) {
    const ms = Number(a.effect?.getTiming().duration);
    if (ms) a.effect!.updateTiming({ easing: `steps(${Math.max(1, Math.round((ms / 1000) * FIRE_FPS))}, jump-both)` });
  }
}
