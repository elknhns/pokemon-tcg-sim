"use client";
/**
 * Evolution and ex entrances as a big moment: the board dims and the card comes
 * to the centre of the screen. For an evolution, the Pokémon it evolves from
 * sits there first and the new card drops onto it; then a burst (white flash,
 * shockwave rings, light rays, sparks) and the new card's name. A Basic
 * Pokémon ex played to the Bench gets the same burst as it arrives.
 *
 * Every timed part is a CSS animation with a delay, so it runs on the compositor
 * and keeps its timing while the page is busy. It ends when its own fade-out
 * ends (`onEnd`), not on a timer: a page that stalls right after the move (Arc
 * on a busy Mac) would otherwise drop it before it was ever painted. A tap skips it.
 */
import type { CSSProperties } from "react";
import type { LogEntry } from "@/client/net/room-client";
import type { PlayerId } from "@/engine";
import { card, isPokemon } from "@/engine/catalog";
import { CardFace } from "./CardFace";

export interface EvoBatch {
  at: number;
  kind: "evolve" | "ex";
  player: PlayerId;
  /** The card played (uid; the flights skip it, this overlay brings it in). */
  card: string;
  key: string;
  /** The card it evolves onto (the old top of the stack). */
  baseKey: string | null;
  mega: boolean;
  ex: boolean;
}

/** The latest evolution, or Basic Pokémon ex put onto the Bench, in the log. */
export function evoBatch(log: LogEntry[]): EvoBatch | null {
  for (let i = log.length - 1; i >= 0; i--) {
    const { e, v, prev } = log[i];
    if (e.t !== "evolve" && e.t !== "playBasic") continue;
    const key = v.cards[e.card] ?? prev?.cards[e.card];
    if (!key) continue;
    const c = card(key);
    if (!isPokemon(c)) continue;
    const ex = c.suffix === "ex" || c.mega;
    if (e.t === "playBasic") {
      if (!ex) continue;
      return { at: v.version, kind: "ex", player: e.player, card: e.card, key, baseKey: null, mega: c.mega, ex };
    }
    const was = prev && [...prev.players.flatMap((p) => [p.active, ...p.bench])].find((m) => m?.id === e.target);
    const top = was?.stack.at(-1);
    return { at: v.version, kind: "evolve", player: e.player, card: e.card, key, baseKey: top ? prev!.cards[top] ?? null : null, mega: c.mega, ex };
  }
  return null;
}

/** How long it plays; the board holds prompts and this update's other flights for it. */
export const evoMs = (b: EvoBatch) => (b.kind === "evolve" ? 2700 : 2200);
/** When the burst goes off (ms from the start). */
const boomAt = (b: EvoBatch) => (b.kind === "evolve" ? 1000 : 450);

const SPARKS = Array.from({ length: 16 }, (_, k) => {
  const a = (k / 16) * Math.PI * 2 + (k % 2 ? 0.2 : 0);
  const r = k % 3 === 0 ? 46 : k % 3 === 1 ? 36 : 28; // vmin
  return { dx: `${Math.cos(a) * r}vmin`, dy: `${Math.sin(a) * r}vmin`, s: k % 4 === 0 ? 10 : 6 };
});

export function EvoFx({ b, mine, who, onSkip, onEnd }: { b: EvoBatch; mine: boolean; who: string; onSkip: () => void; onEnd: () => void }) {
  const total = evoMs(b), boom = boomAt(b);
  const c = card(b.key);
  const glow = b.mega ? "#F472B6" : b.ex ? "#F5C443" : "#A5F3FC";
  const t = (ms: number) => `${ms}ms`;
  const anim = (name: string, dur: number, delay: number, extra = "both"): CSSProperties => ({ animation: `${name} ${t(dur)} ${t(delay)} ${extra}` });
  const title = b.mega ? "Mega Evolusi!" : b.kind === "evolve" ? "Berevolusi!" : "Pokémon ex!";
  const sub = b.kind === "evolve" ? `${mine ? "Pokémon-mu" : `Pokémon ${who}`} berevolusi menjadi ${c.nameId}` : `${mine ? "Kamu" : who} memainkan ${c.nameId}`;
  return (
    <div role="status" aria-live="polite" aria-label={`${title} ${sub}`} onClick={onSkip}
      onAnimationEnd={(e) => { if (e.target === e.currentTarget && e.animationName === "evo-shade") onEnd(); }}
      className="fixed inset-0 z-[60] overflow-hidden" style={{ ...anim("evo-shade", total, 0), ["--glow" as string]: glow }}>
      <div className="absolute inset-0 bg-[#04060e]/80" />
      {/* Light rays turning behind the card, from the burst on. */}
      <div className="absolute top-1/2 left-1/2 size-[150vmax] rounded-full opacity-0"
        style={{ background: `repeating-conic-gradient(from 0deg, ${glow}55 0deg 6deg, transparent 6deg 18deg)`, maskImage: "radial-gradient(circle, black 0%, transparent 60%)", ...anim("evo-rays", total - boom, boom) }} />
      {/* Shockwaves. */}
      {[0, 160, 320].map((d) => (
        <div key={d} className="absolute top-1/2 left-1/2 size-[30vmin] rounded-full border-[6px] opacity-0"
          style={{ borderColor: glow, boxShadow: `0 0 30px 6px ${glow}, inset 0 0 30px 6px ${glow}`, ...anim("evo-ring", 900, boom + d, "both") }} />
      ))}
      {SPARKS.map((p, k) => (
        <span key={k} className="absolute top-1/2 left-1/2 rounded-full opacity-0"
          style={{ width: p.s, height: p.s, background: "#fff", boxShadow: `0 0 12px 4px ${glow}`, ["--dx" as string]: p.dx, ["--dy" as string]: p.dy, ...anim("evo-spark", 800, boom + (k % 3) * 40, "both") }} />
      ))}

      <div className="absolute top-1/2 left-1/2 -translate-1/2 [--evo-w:min(56vw,34dvh,260px)]">
        {/* The card it evolves from, waiting in the middle; gone in the flash. */}
        {b.baseKey && (
          <div className="absolute inset-0" style={anim("evo-base", boom + 60, 0)}>
            <CardFace cardKey={b.baseKey} width="var(--evo-w)" />
          </div>
        )}
        <div style={anim(b.kind === "evolve" ? "evo-drop" : "evo-rise", boom + 500, b.kind === "evolve" ? 350 : 0)}>
          <div className="rounded-[6%]" style={anim("evo-glowcard", total - boom, boom)}>
            <CardFace cardKey={b.key} width="var(--evo-w)" />
          </div>
        </div>
      </div>

      <div className="absolute inset-0 bg-white opacity-0" style={anim("evo-flash", 420, boom)} />

      <div className="pointer-events-none absolute inset-x-0 bottom-[10%] flex flex-col items-center gap-1 text-center opacity-0" style={anim("evo-title", total - boom - 100, boom + 100)}>
        <p className="m-0 font-[family-name:var(--font-display)] text-4xl font-bold tracking-wide md:text-5xl"
          style={{ color: glow, textShadow: `0 0 24px ${glow}, 0 3px 0 rgba(0,0,0,.6)` }}>{title}</p>
        <p className="m-0 px-6 text-sm font-semibold text-slate-200">{sub}</p>
      </div>
    </div>
  );
}
