/**
 * Screen shake: the whole board jolts for a moment (a card slammed down, an attack's hit,
 * an evolution). Imperative, like the card flights: no re-render, and safe to call from anywhere.
 */
export type ShakePower = "soft" | "medium" | "hard" | "massive";

const FRAMES: Record<ShakePower, { px: number; ms: number }> = {
  soft: { px: 4, ms: 260 },
  medium: { px: 7, ms: 340 },
  hard: { px: 11, ms: 460 },
  massive: { px: 19, ms: 720 },
};

/**
 * What shakes: GameScreen's root (`data-shake`), and the card flight layers, which sit on <body> outside it.
 * Without them the card at the centre of an ex's evolution would hold still while everything around it jolts.
 */
const targets = () => document.querySelectorAll<HTMLElement>("[data-shake], #card-stage, #card-flights");

export function shake(power: ShakePower, delayMs = 0) {
  if (typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const { px, ms } = FRAMES[power];
  // A decaying wobble: big first, smaller each swing, back to rest.
  const swings = [1, -0.8, 0.6, -0.4, 0.2, 0];
  const frames = swings.map((k, i) => ({ transform: `translate(${(k * px).toFixed(1)}px, ${((i % 2 ? 1 : -1) * k * px * 0.5).toFixed(1)}px)` }));
  targets().forEach((el) => el.animate(frames, { duration: ms, delay: delayMs, easing: "ease-out" }));
}
