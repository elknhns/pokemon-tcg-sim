"use client";
/**
 * A Pokémon ex (or Mega) coming into play is a big moment: the board dims, the
 * card flies from the hand to the centre of the board, turning over on the way, bursts there (white
 * flash, shockwave rings, light rays, sparks), then flies on to its place on the
 * board. An evolution into one gets the same; any other evolution is just a card
 * flight onto the Pokémon (flights.ts), with no centre stage.
 *
 * The card's own path is a card flight (flights.ts, `stage`), since that's what
 * knows where it leaves from and lands; this overlay is the backdrop and burst,
 * on the same clock (`EVO_*`). Every timed part is a CSS animation with a delay,
 * so it runs on the compositor and keeps its timing while the page is busy. It
 * ends when its own fade-out ends (`onEnd`), not on a timer: a page that stalls
 * right after the move (Arc on a busy Mac) would otherwise drop it before it was
 * ever painted. A tap skips it.
 */
import { useReducedMotion } from "motion/react";
import { useEffect, type CSSProperties, useLayoutEffect, useRef } from "react";
import { sfxLater } from "@/client/audio/sfx";
import type { LogEntry } from "@/client/net/room-client";
import type { PlayerId } from "@/engine";
import { card, isPokemon } from "@/engine/catalog";
import { auraOf } from "./mega-aura";
import { cssTwos } from "./twos";

export interface EvoBatch {
  at: number;
  kind: "evolve" | "ex";
  player: PlayerId;
  /** The card played (uid): its flight takes the centre-stage path. */
  card: string;
  key: string;
  mega: boolean;
}

/**
 * The latest evolution or Basic Pokémon put into play, if it's an ex or Mega (null for any other: the
 * latest one decides, so an older ex isn't picked up again).
 */
export function evoBatch(log: LogEntry[]): EvoBatch | null {
  for (let i = log.length - 1; i >= 0; i--) {
    const { e, v, prev } = log[i];
    if (e.t !== "evolve" && e.t !== "playBasic" && e.t !== "swap") continue;
    const key = v.cards[e.card] ?? prev?.cards[e.card];
    if (!key) return null;
    const c = card(key);
    if (!isPokemon(c) || !(c.suffix === "ex" || c.mega)) return null;
    return { at: v.version, kind: e.t === "evolve" ? "evolve" : "ex", player: e.player, card: e.card, key, mega: c.mega };
  }
  return null;
}

/** The timeline (ms from the start): the card reaches the centre, bursts, leaves for the board, and it all ends. */
export const EVO_ARRIVE = 620;
export const EVO_BOOM = 660;
export const EVO_LEAVE = 1820;
export const EVO_MS = 2400;
/** How long it plays; the board holds prompts and this update's other flights for it. */
export const evoMs = (b: EvoBatch | null) => (b ? EVO_MS : 0);
/** Its light: gold for an ex, its own two colours for a Mega. */
const evoLights = (b: EvoBatch) => auraOf(b.key) ?? (["#F5C443", "#F5C443"] as const);
export const evoGlow = (b: EvoBatch) => evoLights(b)[0];

const SPARKS = Array.from({ length: 16 }, (_, k) => {
  const a = (k / 16) * Math.PI * 2 + (k % 2 ? 0.2 : 0);
  const r = k % 3 === 0 ? 46 : k % 3 === 1 ? 36 : 28; // vmin
  return { dx: `${Math.cos(a) * r}vmin`, dy: `${Math.sin(a) * r}vmin`, s: k % 4 === 0 ? 10 : 6 };
});

export function EvoFx({ b, mine, who, onSkip, onEnd }: { b: EvoBatch; mine: boolean; who: string; onSkip: () => void; onEnd: () => void }) {
  const boom = EVO_BOOM;
  // Rising into the centre, then the light it gathers while it hangs there. The slam sounds with the card's own flight
  // (flights.ts), so it lands with a sound even when this is skipped; without flights (reduced motion) it's played here.
  // The Pokémon's cry comes after the slam (flights.ts).
  const reduce = useReducedMotion();
  useEffect(() => {
    const s = [sfxLater("evoRise", EVO_ARRIVE - 480), sfxLater("exCharge", EVO_ARRIVE - 20), ...(reduce ? [sfxLater("exSlam", EVO_MS - 220)] : [])];
    return () => s.forEach((f) => f());
  }, [reduce]);
  // The rays, rings and sparks on twos, like the fire the card throws up and the attacks.
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => cssTwos(root.current), []);
  const c = card(b.key);
  const lights = evoLights(b);
  const t = (ms: number) => `${ms}ms`;
  // "both" also shows the first frame during the delay: only for one that starts clear. The rings and sparks start
  // bright, so they take "forwards" (else they sit in the middle of the screen before the card gets there).
  const anim = (name: string, dur: number, delay: number, extra = "both"): CSSProperties => ({ animation: `${name} ${t(dur)} ${t(delay)} ${extra}` });
  const label = b.kind === "evolve" ? `${mine ? "Pokémon-mu" : `Pokémon ${who}`} berevolusi menjadi ${c.nameId}` : `${mine ? "Kamu" : who} memainkan ${c.nameId}`;
  return (
    <div ref={root} role="status" aria-live="polite" aria-label={label} onClick={onSkip}
      onAnimationEnd={(e) => { if (e.target === e.currentTarget && e.animationName === "evo-shade") onEnd(); }}
      className="over-arena fixed inset-0 z-[60] overflow-hidden" style={anim("evo-shade", EVO_MS, 0)}>
      <div className="absolute inset-0 bg-[#04060e]/80" />
      {/* Light rays turning behind the card, from the burst until it leaves. */}
      <div data-twos className="left-board absolute top-1/2 size-[150vmax] rounded-full opacity-0"
        style={{ background: `repeating-conic-gradient(from 0deg, ${lights[0]}55 0deg 6deg, transparent 6deg 18deg, ${lights[1]}55 18deg 24deg, transparent 24deg 36deg)`, maskImage: "radial-gradient(circle, black 0%, transparent 60%)", ...anim("evo-rays", EVO_LEAVE - boom + 200, boom) }} />
      {/* Shockwaves. */}
      {[0, 160, 320].map((d, k) => (
        <div key={d} data-twos className="left-board absolute top-1/2 size-[30vmin] rounded-full border-[6px] opacity-0"
          style={{ borderColor: lights[k % 2], boxShadow: `0 0 30px 6px ${lights[k % 2]}, inset 0 0 30px 6px ${lights[k % 2]}`, ...anim("evo-ring", 900, boom + d, "forwards") }} />
      ))}
      {SPARKS.map((p, k) => (
        <span key={k} data-twos className="left-board absolute top-1/2 rounded-full opacity-0"
          style={{ width: p.s, height: p.s, background: "#fff", boxShadow: `0 0 12px 4px ${lights[k % 2]}`, ["--dx" as string]: p.dx, ["--dy" as string]: p.dy, ...anim("evo-spark", 800, boom + (k % 3) * 40, "forwards") }} />
      ))}
      <div className="absolute inset-0 bg-white opacity-0" style={anim("evo-flash", 420, boom)} />
    </div>
  );
}
