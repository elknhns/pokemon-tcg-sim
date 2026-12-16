/**
 * Screen shake: the whole board jolts for a moment (a card slammed down, an attack's hit,
 * an evolution). Imperative, like the card flights: no re-render, and safe to call from anywhere.
 */
export type ShakePower = "soft" | "hard";

const FRAMES: Record<ShakePower, { px: number; ms: number }> = {
  soft: { px: 4, ms: 260 },
  hard: { px: 9, ms: 420 },
};

/** The element that shakes: GameScreen's root (`data-shake`). */
const root = () => document.querySelector<HTMLElement>("[data-shake]");

export function shake(power: ShakePower, delayMs = 0) {
  if (typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const el = root();
  if (!el) return;
  const { px, ms } = FRAMES[power];
  // A decaying wobble: big first, smaller each swing, back to rest.
  const swings = [1, -0.8, 0.6, -0.4, 0.2, 0];
  el.animate(
    swings.map((k, i) => ({ transform: `translate(${(k * px).toFixed(1)}px, ${((i % 2 ? 1 : -1) * k * px * 0.5).toFixed(1)}px)` })),
    { duration: ms, delay: delayMs, easing: "ease-out" },
  );
}
