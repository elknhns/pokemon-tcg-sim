"use client";
/**
 * An attack, seen on the board: something flies (or lunges) from the
 * attacker to each Pokémon it damages and hits it there, in the attacker's
 * type: a fireball for Fire, a splash for Water, a pink aura ball for
 * Psychic, golden claws for Dragon, and so on. The damage numbers land
 * with the hit (`IMPACT_MS`). Never blocks the board.
 */
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import type { LogEntry } from "@/client/net/room-client";
import type { EnergyType } from "@/data/card-data";
import type { PlayerView } from "@/engine";
import { tossMs } from "./CoinTossHost";
import { monData } from "./model";

/** From the effect's start to the hit. */
export const IMPACT_MS = 380;
const HIT_S = 0.7;

export interface AttackBatch {
  at: number;
  from: string;
  type: EnergyType;
  targets: string[];
  /** Coin flips for the attack play first. */
  delay: number;
}

export function attackBatch(log: LogEntry[], version: number): AttackBatch | null {
  const here = log.filter((x) => x.v.version === version);
  const i = here.findIndex((x) => x.e.t === "attack");
  if (i < 0) return null;
  const a = here[i].e as Extract<LogEntry["e"], { t: "attack" }>;
  const view: PlayerView = here[0].prev ?? here[0].v;
  const mon = [view.players[a.player].active, ...view.players[a.player].bench].find((m) => m?.id === a.pokemon);
  if (!mon) return null;
  const targets: string[] = [];
  for (const { e } of here.slice(i + 1)) {
    if (e.t === "turnEnd") break; // checkups between turns aren't the attack's
    if (e.t === "damage" && e.amount > 0 && !targets.includes(e.target)) targets.push(e.target);
  }
  if (!targets.length) return null;
  const flips = here.filter((x) => x.e.t === "coin" && x.e.player === a.player).length;
  return { at: version, from: a.pokemon, type: monData(view, mon).types[0] ?? "Colorless", targets, delay: flips ? tossMs(flips) : 0 };
}

type Impact = "burst" | "splash" | "rings" | "claw" | "slash" | "bolt" | "star";
interface Style { orb: boolean; core: string; glow: string; impact: Impact }

const STYLE: Record<EnergyType, Style> = {
  Fire: { orb: true, core: "#FFE7A3", glow: "#FF5A1F", impact: "burst" },
  Water: { orb: true, core: "#E0F4FF", glow: "#2E8BFF", impact: "splash" },
  Psychic: { orb: true, core: "#FFE1F4", glow: "#EC4899", impact: "rings" },
  Grass: { orb: true, core: "#ECFCCB", glow: "#22C55E", impact: "burst" },
  Lightning: { orb: false, core: "#FFFBEB", glow: "#FACC15", impact: "bolt" },
  Dragon: { orb: false, core: "#FFF7D6", glow: "#F5B400", impact: "claw" },
  Darkness: { orb: false, core: "#E9D5FF", glow: "#7C3AED", impact: "slash" },
  Fighting: { orb: false, core: "#FFEDD5", glow: "#EA580C", impact: "star" },
  Metal: { orb: false, core: "#F8FAFC", glow: "#94A3B8", impact: "star" },
  Colorless: { orb: false, core: "#FFFFFF", glow: "#E2E8F0", impact: "star" },
};

type Pt = { x: number; y: number; w: number };
const center = (id: string): Pt | null => {
  const r = document.querySelector(`[data-mon="${id}"]`)?.getBoundingClientRect();
  return r && r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width } : null;
};

export function AttackFx({ b }: { b: AttackBatch }) {
  const reduce = useReducedMotion();
  const [geo, setGeo] = useState<{ from: Pt | null; to: Pt[] } | null>(null);
  useEffect(() => {
    // Measured once the board has its new layout (a Knock Out keeps a ghost in place, so targets are still there).
    const id = requestAnimationFrame(() => setGeo({ from: center(b.from), to: b.targets.map(center).filter((p): p is Pt => !!p) }));
    return () => cancelAnimationFrame(id);
  }, [b]);
  if (!geo || reduce) return null;
  const st = STYLE[b.type];
  const d = b.delay / 1000;
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-[44]">
      {geo.to.map((t, k) => (
        <div key={k}>
          {geo.from && st.orb && <Orb from={geo.from} to={t} st={st} delay={d + k * 0.08} />}
          {geo.from && !st.orb && <Streak from={geo.from} to={t} st={st} delay={d + k * 0.08} />}
          <Hit at={t} st={st} delay={d + k * 0.08 + IMPACT_MS / 1000} />
        </div>
      ))}
    </div>
  );
}

const abs = (x: number, y: number, size: number) => ({ left: x - size / 2, top: y - size / 2, width: size, height: size });

/** A glowing ball with a short trail, attacker → target. */
function Orb({ from, to, st, delay }: { from: Pt; to: Pt; st: Style; delay: number }) {
  const s = Math.max(26, from.w * 0.32);
  const travel = IMPACT_MS / 1000;
  const ball = (k: number) => (
    <motion.div key={k} className="absolute rounded-full" style={{
      ...abs(from.x, from.y, s * (1 - k * 0.22)),
      background: `radial-gradient(circle at 40% 38%, ${st.core}, ${st.glow} 55%, ${st.glow}00 72%)`,
      boxShadow: k ? undefined : `0 0 ${s * 0.6}px ${s * 0.2}px ${st.glow}aa`,
      opacity: 0,
    }}
      animate={{ x: [0, to.x - from.x], y: [0, (to.y - from.y) / 2 - s * 0.6, to.y - from.y], opacity: [0, 1 - k * 0.3, 0.9 - k * 0.3], scale: [0.5, 1.1, 1] }}
      transition={{ duration: travel, delay: delay + k * 0.04, ease: "easeIn", times: [0, 0.5, 1] }} />
  );
  return <>{[2, 1, 0].map(ball)}</>;
}

/** Melee types: a quick streak of light along the path, then the hit. */
function Streak({ from, to, st, delay }: { from: Pt; to: Pt; st: Style; delay: number }) {
  const dx = to.x - from.x, dy = to.y - from.y;
  const len = Math.hypot(dx, dy), ang = (Math.atan2(dy, dx) * 180) / Math.PI;
  return (
    <motion.div className="absolute h-1.5 origin-left rounded-full"
      style={{ left: from.x, top: from.y - 3, width: len, rotate: ang, background: `linear-gradient(90deg, ${st.glow}00, ${st.core})`, boxShadow: `0 0 12px ${st.glow}`, opacity: 0 }}
      animate={{ scaleX: [0, 1, 1], opacity: [0, 0.9, 0] }}
      transition={{ duration: IMPACT_MS / 1000, delay, times: [0, 0.7, 1], ease: "easeOut" }} />
  );
}

function Hit({ at, st, delay }: { at: Pt; st: Style; delay: number }) {
  const s = at.w;
  const t = { duration: HIT_S, delay, ease: "easeOut" as const };
  const flash = (
    <motion.div className="absolute rounded-full" style={{ ...abs(at.x, at.y, s * 0.9), background: `radial-gradient(circle, ${st.core}, ${st.glow}cc 40%, ${st.glow}00 70%)`, opacity: 0 }}
      animate={{ scale: [0.2, 1.5, 1.9], opacity: [0, 1, 0] }} transition={{ ...t, duration: HIT_S * 0.8 }} />
  );
  const rays = (n: number, color: string, len: number, w = 4) => Array.from({ length: n }, (_, k) => {
    const a = (k / n) * Math.PI * 2 + 0.3;
    return (
      <motion.div key={k} className="absolute rounded-full" style={{ ...abs(at.x, at.y, w), background: color, boxShadow: `0 0 8px ${st.glow}`, opacity: 0 }}
        animate={{ x: [0, Math.cos(a) * len], y: [0, Math.sin(a) * len], opacity: [1, 1, 0], scale: [1, 1, 0.4] }}
        transition={{ ...t, times: [0, 0.6, 1] }} />
    );
  });

  switch (st.impact) {
    case "burst":
      return <>{flash}{rays(9, st.core, s * 0.75, Math.max(6, s * 0.08))}</>;
    case "splash":
      return (
        <>
          <motion.div className="absolute rounded-[50%] border-[3px]" style={{ ...abs(at.x, at.y + s * 0.3, s), height: s * 0.35, borderColor: st.glow, opacity: 0 }}
            animate={{ scale: [0.3, 1.6], opacity: [0.9, 0] }} transition={t} />
          {Array.from({ length: 12 }, (_, k) => {
            const a = -Math.PI * (0.08 + (0.84 * k) / 11); // fan upward
            const r = s * (0.55 + (k % 3) * 0.18);
            return (
              <motion.div key={k} className="absolute rounded-[50%_50%_50%_50%/60%_60%_40%_40%]"
                style={{ ...abs(at.x, at.y, 9), height: 12, background: `radial-gradient(circle at 35% 30%, ${st.core}, ${st.glow})`, opacity: 0 }}
                animate={{ x: [0, Math.cos(a) * r, Math.cos(a) * r * 1.2], y: [0, Math.sin(a) * r, Math.sin(a) * r + s * 0.5], opacity: [1, 1, 0] }}
                transition={{ ...t, duration: HIT_S * 1.1, ease: "easeOut" }} />
            );
          })}
        </>
      );
    case "rings":
      return (
        <>
          {flash}
          {[0, 1, 2].map((k) => (
            <motion.div key={k} className="absolute rounded-full border-[3px]" style={{ ...abs(at.x, at.y, s * 0.7), borderColor: st.glow, boxShadow: `0 0 16px ${st.glow}, inset 0 0 12px ${st.glow}`, opacity: 0 }}
              animate={{ scale: [0.3, 1.8], opacity: [1, 0] }} transition={{ ...t, delay: delay + k * 0.12 }} />
          ))}
        </>
      );
    case "claw":
    case "slash": {
      const marks = st.impact === "claw" ? [-1, 0, 1].map((k) => ({ dy: k * s * 0.2, rot: -38 })) : [{ dy: 0, rot: -40 }, { dy: 0, rot: 40 }];
      return (
        <>
          {flash}
          {marks.map((m, k) => (
            <motion.div key={k} className="absolute origin-left rounded-full"
              style={{ left: at.x - s * 0.6, top: at.y + m.dy - 3.5, width: s * 1.2, height: 7, rotate: m.rot, x: 0, background: `linear-gradient(90deg, ${st.glow}00, ${st.core} 30%, ${st.glow})`, boxShadow: `0 0 14px ${st.glow}, 0 0 4px ${st.core}`, opacity: 0 }}
              animate={{ scaleX: [0, 1, 1], opacity: [1, 1, 0] }}
              transition={{ duration: 0.45, delay: delay + k * 0.06, times: [0, 0.35, 1], ease: "easeOut" }} />
          ))}
        </>
      );
    }
    case "bolt":
      return (
        <>
          {flash}
          <motion.svg className="absolute" viewBox="0 0 40 100" style={{ left: at.x - s * 0.3, top: at.y - s * 1.1, width: s * 0.6, height: s * 1.4, opacity: 0, filter: `drop-shadow(0 0 8px ${st.glow})` }}
            animate={{ opacity: [0, 1, 0.3, 1, 0] }} transition={{ ...t, times: [0, 0.15, 0.3, 0.45, 1] }}>
            <path d="M24 0 L8 52 H20 L12 100 L34 40 H22 Z" fill={st.core} stroke={st.glow} strokeWidth="3" strokeLinejoin="round" />
          </motion.svg>
        </>
      );
    case "star":
      return <>{flash}{rays(8, st.core, s * 0.6, 5)}</>;
  }
}
