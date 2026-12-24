"use client";
/**
 * An attack, seen on the board: something flies (or lunges) from the
 * attacker to each Pokémon it damages and hits it there, in the attacker's
 * type: a fireball and embers for Fire, a splash for Water, leaves and
 * flowers for Grass, a sword's slash for Metal, a pink aura ball for
 * Psychic, golden claws for Dragon, a dark aura blast for Darkness, and so on. The damage numbers land
 * with the hit (`IMPACT_MS`). Never blocks the board.
 */
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import type { LogEntry } from "@/client/net/room-client";
import type { EnergyType } from "@/data/card-data";
import type { PlayerView } from "@/engine";
import { card } from "@/engine/catalog";
import { idName } from "../card-text";
import { tossMs } from "./CoinTossHost";
import { monData } from "./model";
import { StrikeSpot, TOOL_SPOT_MS } from "./AbilitySpot";
import { shake } from "./shake";
import { sfxLater } from "@/client/audio/sfx";
import { hitStrength } from "@/client/audio/events";

/** From the effect's start to the hit. */
export const IMPACT_MS = 380;
const HIT_S = 0.7;
/** Longer than this from arrival to the first frame means the page was hidden. */
const STALE_MS = 500;

export interface AttackBatch {
  at: number;
  from: string;
  type: EnergyType;
  targets: string[];
  /** Targets it did no damage to (prevented, or reduced to 0): the hit glances off them. */
  blocked: string[];
  /** Its coin flips play first. Counted from the end of the attack's call: GameScreen mounts this only once the call is over. */
  delay: number;
  /**
   * Damage that strikes back at the attacker (Punk Helmet): not the attack's own, so it gets its own
   * beat after the hit: the card that does it lights up on Pokémon `from`, then `target` takes a plain hit.
   */
  counters: { target: string; from: string; card: string; ability?: string }[];
  /** The attack's biggest hit, and whether any hit a Weakness (the hit's sound). */
  amount: number;
  weak: boolean;
}

/** After the attack's hit, before the card striking back lights up. */
const COUNTER_LEAD_MS = 250;
/** How long it's lit before its hit lands. */
const COUNTER_SHOW_MS = TOOL_SPOT_MS;
/** When damage that strikes back lands (ms from the update). */
export const counterHitMs = (b: AttackBatch) => b.delay + IMPACT_MS + COUNTER_LEAD_MS + COUNTER_SHOW_MS;
/** How long the whole attack plays (prompts and the next turn wait for it). */
export const attackFxMs = (b: AttackBatch) => (b.counters.length ? counterHitMs(b) + HIT_S * 1000 : b.delay + IMPACT_MS + 700);

export function attackBatch(log: LogEntry[], version: number): AttackBatch | null {
  const first = log.findIndex((x) => x.v.version === version);
  if (first < 0) return null;
  const here = log.slice(first).filter((x) => x.v.version === version);
  // The attack may be in an earlier update of the same turn: when it asks something first
  // (Inferno X: which Fire Energy to discard), its damage only comes once that's answered.
  let ai = here.findIndex((x) => x.e.t === "attack");
  let atk: LogEntry | undefined = ai >= 0 ? here[ai] : undefined;
  if (!atk) {
    ai = -1;
    for (let k = first - 1; k >= 0; k--) {
      const e = log[k].e;
      if (e.t === "turnEnd" || e.t === "turnStart") break;
      // That attack already hit: this update's damage is something else's.
      if (e.t === "damage") break;
      if (e.t === "attack") { atk = log[k]; break; }
    }
  }
  if (!atk || atk.e.t !== "attack") return null;
  const a = atk.e;
  const view: PlayerView = atk.prev ?? atk.v;
  const mon = [view.players[a.player].active, ...view.players[a.player].bench].find((m) => m?.id === a.pokemon);
  if (!mon) return null;
  const targets: string[] = [];
  const counters: AttackBatch["counters"] = [];
  const hurt = new Set<string>();
  let amount = 0, weak = false;
  for (const { e } of here.slice(ai + 1)) {
    if (e.t === "turnEnd") break; // checkups between turns aren't the attack's
    if (e.t !== "damage" || e.confusion) continue;
    if (e.source) counters.push({ target: e.target, from: e.source.from, card: e.source.card, ...(e.source.ability ? { ability: e.source.ability } : {}) });
    else {
      if (!targets.includes(e.target)) targets.push(e.target);
      if (e.amount > 0) hurt.add(e.target);
      amount = Math.max(amount, e.amount);
      weak ||= e.weak;
    }
  }
  if (!targets.length) return null;
  const flips = here.filter((x) => x.e.t === "coin" && x.e.player === a.player).length;
  return { at: version, from: a.pokemon, type: monData(view, mon).types[0] ?? "Colorless", targets, blocked: targets.filter((t) => !hurt.has(t)), delay: flips ? tossMs(flips) : 0, counters, amount, weak };
}

type Impact = "flame" | "bloom" | "slash" | "splash" | "rings" | "claw" | "void" | "bolt" | "star";
interface Style { orb: boolean; core: string; glow: string; impact: Impact }

const STYLE: Record<EnergyType, Style> = {
  Fire: { orb: true, core: "#FFE7A3", glow: "#FF5A1F", impact: "flame" },
  Water: { orb: true, core: "#E0F4FF", glow: "#2E8BFF", impact: "splash" },
  Psychic: { orb: true, core: "#FFE1F4", glow: "#EC4899", impact: "rings" },
  Grass: { orb: false, core: "#ECFCCB", glow: "#22C55E", impact: "bloom" },
  Lightning: { orb: false, core: "#FFFBEB", glow: "#FACC15", impact: "bolt" },
  Dragon: { orb: false, core: "#FFF7D6", glow: "#F5B400", impact: "claw" },
  Darkness: { orb: false, core: "#C4B5FD", glow: "#4C1D95", impact: "void" },
  Fighting: { orb: false, core: "#FFEDD5", glow: "#EA580C", impact: "star" },
  Metal: { orb: false, core: "#F8FAFC", glow: "#94A3B8", impact: "slash" },
  Colorless: { orb: false, core: "#FFFFFF", glow: "#E2E8F0", impact: "star" },
};

type Pt = { x: number; y: number; w: number };
const center = (id: string): Pt | null => {
  const r = document.querySelector(`[data-mon="${id}"]`)?.getBoundingClientRect();
  return r && r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width } : null;
};

export function AttackFx({ b }: { b: AttackBatch }) {
  const reduce = useReducedMotion();
  const [geo, setGeo] = useState<{ from: Pt | null; to: (Pt & { blocked: boolean })[]; counters: { spot: Spot; to: Pt; name: string; card: string; ability?: string }[] } | null>(null);
  useEffect(() => {
    const born = performance.now();
    // Measured once the board has its new layout (a Knock Out keeps a ghost in place, so targets are still there).
    const id = requestAnimationFrame(() => {
      // A background tab holds frames back until it's shown again: an attack that came in
      // while nobody was looking would then play late, over the next update. Skip it.
      if (performance.now() - born > STALE_MS) return;
      setGeo({
        from: center(b.from), to: b.targets.flatMap((id) => { const p = center(id); return p ? [{ ...p, blocked: b.blocked.includes(id) }] : []; }),
        counters: b.counters.flatMap((c) => {
          // A Tool lights up its badge; an Ability, the whole Pokémon.
          const spot = rect(c.ability ? `[data-mon="${c.from}"]` : `[data-mon="${c.from}"] [data-tool]`) ?? rect(`[data-mon="${c.from}"]`);
          const to = center(c.target);
          return spot && to ? [{ spot, to, name: c.ability ? idName(c.ability) : card(c.card).nameId, card: c.card, ...(c.ability ? { ability: c.ability } : {}) }] : [];
        }),
      });
    });
    // The board jolts with the hit (barely, when it did nothing).
    const jolt = setTimeout(() => shake(b.amount ? "hard" : "soft"), b.delay + IMPACT_MS);
    // Its sound: the shot flying, the hit (as hard as the damage), and any card striking back.
    const sounds = [
      sfxLater("launch", b.delay),
      sfxLater(!b.amount ? "block" : b.type === "Metal" ? "slash" : "hit", b.delay + IMPACT_MS, { k: hitStrength(b.amount), weak: b.weak }),
      ...(b.counters.length ? [sfxLater("ability", b.delay + IMPACT_MS + COUNTER_LEAD_MS), sfxLater("hit", counterHitMs(b), { k: 0.8 })] : []),
    ];
    return () => { cancelAnimationFrame(id); clearTimeout(jolt); sounds.forEach((f) => f()); };
  }, [b]);
  if (!geo || reduce) return null;
  const st = STYLE[b.type];
  const d = b.delay / 1000;
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-[44]">
      {geo.to.map((t, k) => (
        <div key={k}>
          {geo.from && st.impact === "bloom" && <Leaves from={geo.from} to={t} delay={d + k * 0.08} />}
          {geo.from && st.orb && <Orb from={geo.from} to={t} st={st} delay={d + k * 0.08} />}
          {geo.from && !st.orb && st.impact !== "bloom" && st.impact !== "void" && st.impact !== "slash" && <Streak from={geo.from} to={t} st={st} delay={d + k * 0.08} />}
          <Hit at={t.blocked ? { ...t, w: t.w * 0.55 } : t} st={st} delay={d + k * 0.08 + IMPACT_MS / 1000} />
          {t.blocked && <Guard at={t} delay={d + k * 0.08 + IMPACT_MS / 1000} />}
        </div>
      ))}
      {geo.counters.map((c, k) => (
        <Counter key={`c${k}`} c={c} delay={(b.delay + IMPACT_MS + COUNTER_LEAD_MS) / 1000} />
      ))}
    </div>
  );
}

type Spot = { x: number; y: number; w: number; h: number };
const rect = (sel: string): Spot | null => {
  const r = document.querySelector(sel)?.getBoundingClientRect();
  return r && r.width ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
};

const COUNTER: Style = { orb: false, core: "#FFF1F2", glow: "#F43F5E", impact: "star" };

/** The card striking back lights up (with its name), then the attacker takes a plain hit from it. */
function Counter({ c, delay }: { c: { spot: Spot; to: Pt; name: string; card: string; ability?: string }; delay: number }) {
  const show = COUNTER_SHOW_MS / 1000;
  const { spot } = c;
  const from: Pt = { x: spot.x + spot.w / 2, y: spot.y + spot.h / 2, w: spot.w };
  return (
    <>
      <StrikeSpot cardKey={c.card} ability={c.ability} delay={delay} />
      <motion.div className="absolute rounded-md" style={{ left: spot.x - 4, top: spot.y - 4, width: spot.w + 8, height: spot.h + 8, boxShadow: `0 0 0 2.5px ${COUNTER.glow}, 0 0 18px 4px ${COUNTER.glow}`, opacity: 0 }}
        animate={{ opacity: [0, 1, 1, 0], scale: [0.8, 1.18, 1.05, 1] }} transition={{ duration: show + 0.35, delay, times: [0, 0.2, 0.75, 1] }} />
      <motion.span className="absolute rounded-full bg-[#F43F5E] px-2 py-0.5 text-[11px] font-bold whitespace-nowrap text-white shadow-[0_2px_8px_rgba(0,0,0,.6)]"
        style={{ left: from.x, top: spot.y - 26, x: "-50%", opacity: 0 }}
        animate={{ opacity: [0, 1, 1, 0], y: [6, 0, 0, -4] }} transition={{ duration: show + 0.35, delay, times: [0, 0.15, 0.8, 1] }}>
        {c.name}
      </motion.span>
      <Streak from={from} to={c.to} st={COUNTER} delay={delay + show - IMPACT_MS / 1000} />
      <Hit at={c.to} st={COUNTER} delay={delay + show} />
    </>
  );
}

/** One claw mark (viewBox 100×20): pointed at both ends, widest past the middle, with torn edges. */
const CLAW_PATH = "M0 10 L9 8.6 L17 7.1 L25 7.6 L33 5.6 L42 5.1 L50 3.9 L58 4.7 L66 3.6 L74 5.2 L82 6.1 L90 8.2 L100 10.2 L91 11.4 L83 13.6 L75 14.1 L67 16.2 L58 15.2 L50 16.4 L41 14.6 L33 15.1 L25 13.2 L16 12.6 L8 11.3 Z";
/** Where each of the three marks starts and how long it is, as a share of the swipe's width. */
const CLAWS = [{ x: 0.08, len: 0.8 }, { x: 0.02, len: 0.94 }, { x: 0.12, len: 0.78 }];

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
      // It's spent on impact: gone the moment the hit bursts (the hit's flash covers the last frames).
      animate={{ x: [0, (to.x - from.x) / 2, to.x - from.x], y: [0, (to.y - from.y) / 2 - s * 0.6, to.y - from.y], opacity: [0, 1 - k * 0.3, 1 - k * 0.3, 0], scale: [0.5, 1.1, 1] }}
      transition={{
        duration: travel, delay: delay + k * 0.04, ease: "easeIn", times: [0, 0.5, 1],
        opacity: { duration: travel + 0.08, delay: delay + k * 0.04, times: [0, 0.15, 0.85, 1] },
      }} />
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

/** 24×24 shapes that fly off a hit. */
const FLAME = "M12 1.5c1.1 4 6.2 6.2 6.2 12.7a6.2 6.2 0 0 1-12.4 0c0-3.1 1.6-5 3-6.4.2 1.9 1.2 3.1 2.4 3.6C10.4 8.4 10.6 4.7 12 1.5z";
const LEAF = "M12 1.5C19.5 7 19.5 16.5 12 22.5 4.5 16.5 4.5 7 12 1.5z";
const PETALS = [0, 72, 144, 216, 288];

function Leaf({ color }: { color: string }) {
  return <svg viewBox="0 0 24 24" className="block size-full"><path d={LEAF} fill={color} stroke="#14532D" strokeWidth="1" /><path d="M12 5v14M12 11l3.4-2.6M12 15l-3.4-2.6" fill="none" stroke="#ECFCCB" strokeWidth="1.1" strokeLinecap="round" /></svg>;
}
function Flower({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 24 24" className="block size-full">
      {PETALS.map((a) => <ellipse key={a} cx="12" cy="6.2" rx="3.7" ry="5" fill={color} stroke="#fff" strokeWidth=".7" transform={`rotate(${a} 12 12)`} />)}
      <circle cx="12" cy="12" r="3" fill="#FACC15" stroke="#CA8A04" strokeWidth=".7" />
    </svg>
  );
}

/** A flurry of leaves spiralling from the attacker to its target. */
function Leaves({ from, to, delay }: { from: Pt; to: Pt; delay: number }) {
  const s = Math.max(20, from.w * 0.24);
  const dx = to.x - from.x, dy = to.y - from.y, len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len; // sideways to the path
  return (
    <>
      {Array.from({ length: 7 }, (_, k) => {
        const side = (k % 2 ? 1 : -1) * (14 + k * 5);
        return (
          <motion.div key={k} className="absolute" style={{ ...abs(from.x, from.y, s * (1 - (k % 3) * 0.14)), opacity: 0, filter: "drop-shadow(0 0 5px #22C55E)" }}
            animate={{ x: [0, dx / 2 + nx * side, dx], y: [0, dy / 2 + ny * side, dy], rotate: [k * 50, k * 50 + 540], opacity: [0, 1, 1, 0] }}
            transition={{ duration: IMPACT_MS / 1000 - 0.05, delay: delay + k * 0.018, ease: "easeIn", opacity: { duration: IMPACT_MS / 1000, delay: delay + k * 0.018, times: [0, 0.15, 0.88, 1] } }}>
            <Leaf color={k % 2 ? "#4ADE80" : "#16A34A"} />
          </motion.div>
        );
      })}
    </>
  );
}

/** The hit did nothing: a pale barrier flashes in front of the target. */
function Guard({ at, delay }: { at: Pt; delay: number }) {
  return (
    <motion.svg className="absolute" viewBox="0 0 100 100" style={{ ...abs(at.x, at.y, at.w * 1.35), opacity: 0, filter: "drop-shadow(0 0 8px #7DD3FC)" }}
      animate={{ scale: [0.7, 1.05, 1], opacity: [0, 0.95, 0.8, 0] }} transition={{ duration: 0.75, delay: delay - 0.06, times: [0, 0.2, 0.6, 1] }}>
      <path d="M50 4 90 27v46L50 96 10 73V27z" fill="#BAE6FD33" stroke="#E0F2FE" strokeWidth="3.5" strokeLinejoin="round" />
      <path d="M50 18 77 34v32L50 82 23 66V34z" fill="none" stroke="#7DD3FC" strokeWidth="1.5" strokeLinejoin="round" />
    </motion.svg>
  );
}

/** One sword stroke (viewBox 100×16): a long thin crescent, sharp at both ends. */
const BLADE = "M0 11 Q48 -5 100 6 Q50 4 0 11 Z";
const BLADE_EDGE = "M4 10.4 Q48 -1.5 97 5.9 Q50 3 4 10.4 Z";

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
    case "flame": {
      // It catches fire: tongues of flame leap up along its lower half, embers rising off them.
      const f = s * 0.42;
      return (
        <>
          {flash}
          {Array.from({ length: 9 }, (_, k) => {
            const u = (k - 4) / 4; // −1…1 across the card
            const size = f * (1.25 - Math.abs(u) * 0.45) * (k % 2 ? 0.8 : 1);
            return (
              <motion.svg key={k} viewBox="0 0 24 24" className="absolute origin-bottom"
                style={{ ...abs(at.x + u * s * 0.5, at.y + s * 0.3 - size * 0.3, size), opacity: 0, filter: "drop-shadow(0 0 6px #FF5A1F)" }}
                animate={{ scaleY: [0.2, 1.5, 1.1, 1.7], scaleX: [0.5, 1, 1.1, 0.6], y: [s * 0.1, -s * 0.08, -s * 0.12, -s * 0.45], rotate: [0, u * 14, -u * 8, u * 10], opacity: [0, 1, 1, 0] }}
                transition={{ ...t, duration: HIT_S * 1.15, delay: delay + (k % 3) * 0.05, times: [0, 0.3, 0.6, 1] }}>
                <path d={FLAME} fill="#FF4B12" />
                <path d={FLAME} fill="#FFB020" transform="translate(4.2 8) scale(.65)" />
                <path d={FLAME} fill="#FFF3C4" transform="translate(7.4 14) scale(.38)" />
              </motion.svg>
            );
          })}
          {Array.from({ length: 12 }, (_, k) => {
            const u = ((k * 7) % 12) / 5.5 - 1;
            return (
              <motion.div key={`e${k}`} className="absolute rounded-full" style={{ ...abs(at.x + u * s * 0.45, at.y + s * 0.2, 3 + (k % 3) * 1.5), background: k % 2 ? "#FFD27A" : "#FF7A2F", boxShadow: "0 0 7px 1px #FF5A1F", opacity: 0 }}
                animate={{ x: [0, u * s * 0.12, u * s * 0.35 + (k % 2 ? 6 : -6)], y: [0, -s * 0.45, -s * (0.85 + (k % 4) * 0.13)], opacity: [0, 1, 0] }}
                transition={{ ...t, duration: HIT_S * 1.3, delay: delay + 0.06 + (k % 4) * 0.04 }} />
            );
          })}
        </>
      );
    }
    case "bloom": {
      // Leaves and flowers burst out of it, spinning, then flutter down.
      const COLORS = ["#F9A8D4", "#FFFFFF", "#FDE68A", "#F472B6", "#DDD6FE"];
      return (
        <>
          <motion.div className="absolute rounded-full border-[3px]" style={{ ...abs(at.x, at.y, s * 0.7), borderColor: "#86EFAC", boxShadow: "0 0 16px #22C55E", opacity: 0 }}
            animate={{ scale: [0.3, 0.6, 1.7], opacity: [0, 0.9, 0] }} transition={{ ...t, duration: HIT_S * 0.7 }} />
          {Array.from({ length: 16 }, (_, k) => {
            const a = (k / 16) * Math.PI * 2 + 0.2;
            const flower = k % 2 === 0;
            const r = s * (flower ? 0.62 : 0.85) * (1 + (k % 3) * 0.1);
            const x = Math.cos(a) * r, y = Math.sin(a) * r;
            return (
              <motion.div key={k} className="absolute" style={{ ...abs(at.x, at.y, s * (flower ? 0.33 : 0.26)), opacity: 0, filter: "drop-shadow(0 1px 2px rgba(0,0,0,.4))" }}
                animate={{ x: [0, x, x * 1.12 + (k % 4 < 2 ? 8 : -8)], y: [0, y, y + s * 0.3], rotate: [k * 40, k * 40 + (k % 3 ? 220 : -220)], scale: [0.2, 1, 0.85], opacity: [0, 1, 0] }}
                transition={{ ...t, duration: HIT_S * 1.35, times: [0, 0.45, 1], rotate: { ...t, duration: HIT_S * 1.35 }, opacity: { ...t, duration: HIT_S * 1.35, times: [0, 0.08, 1], ease: "easeIn" } }}>
                {flower ? <Flower color={COLORS[(k / 2) % COLORS.length]} /> : <Leaf color={k % 4 === 1 ? "#22C55E" : "#65A30D"} />}
              </motion.div>
            );
          })}
        </>
      );
    }
    case "slash": {
      // Two sword strokes, one across the other, sparks flying off along the blade.
      const W = s * 2, H = W * 0.16;
      const glint = s * 0.5;
      const strokes = [{ rot: -38, at: 0, flip: 1 }, { rot: -34, at: 0.13, flip: -1 }];
      return (
        <>
          {/* The blade catches the light just before it falls. */}
          <motion.svg viewBox="0 0 24 24" className="absolute" style={{ ...abs(at.x + s * 0.42, at.y - s * 0.5, glint), opacity: 0 }}
            animate={{ scale: [0.1, 1.2, 0], rotate: [0, 50, 90], opacity: [0, 1, 0] }} transition={{ duration: IMPACT_MS / 1000, delay: delay - IMPACT_MS / 1000, ease: "easeInOut" }}>
            <path d="M12 0 L13.4 10.6 L24 12 L13.4 13.4 L12 24 L10.6 13.4 L0 12 L10.6 10.6 Z" fill="#fff" />
          </motion.svg>
          {strokes.map((c) => (
            <motion.div key={c.rot} className="absolute"
              style={{ left: at.x - W / 2, top: at.y - H / 2, width: W, height: H, rotate: c.rot, scaleX: c.flip, opacity: 0, filter: "drop-shadow(0 0 7px #CBD5E1)" }}
              animate={{ clipPath: ["inset(-50% 100% -50% 0%)", "inset(-50% 0% -50% 0%)", "inset(-50% 0% -50% 0%)", "inset(-50% 0% -50% 100%)"], opacity: [0, 1, 1, 0] }}
              transition={{ duration: 0.46, delay: delay + c.at, times: [0, 0.22, 0.6, 1], ease: "easeOut", opacity: { duration: 0.46, delay: delay + c.at, times: [0, 0.03, 0.7, 1] } }}>
              <svg viewBox="0 0 100 16" preserveAspectRatio="none" className="block size-full">
                <path d={BLADE} fill="#94A3B8" />
                <path d={BLADE_EDGE} fill="#FFFFFF" />
              </svg>
            </motion.div>
          ))}
          <motion.div className="absolute rounded-full" style={{ ...abs(at.x, at.y, s * 0.5), background: "radial-gradient(circle, #fff, #E2E8F0aa 35%, #94A3B800 70%)", opacity: 0 }}
            animate={{ scale: [0.2, 1.5, 0.4], opacity: [0, 1, 0] }} transition={{ duration: 0.3, delay: delay + 0.13 }} />
          {Array.from({ length: 14 }, (_, k) => {
            const a = ((k % 2 ? 34 : -38) + (k % 4 < 2 ? 0 : 180) + ((k * 13) % 34) - 17) * (Math.PI / 180);
            const r = s * (0.55 + ((k * 5) % 7) * 0.09);
            return (
              <motion.div key={k} className="absolute rounded-full" style={{ left: at.x - 6, top: at.y - 1, width: 12, height: 2, rotate: (a * 180) / Math.PI, background: k % 3 ? "#F8FAFC" : "#FDE68A", boxShadow: "0 0 6px #FDE68A", opacity: 0 }}
                animate={{ x: [0, Math.cos(a) * r * 0.2, Math.cos(a) * r], y: [0, Math.sin(a) * r * 0.2, Math.sin(a) * r + s * 0.12], opacity: [0, 1, 0], scaleX: [1.4, 0.8, 0.3] }}
                transition={{ duration: 0.4 + (k % 3) * 0.08, delay: delay + 0.05 + (k % 2) * 0.13, times: [0, 0.12, 1], ease: "easeOut" }} />
            );
          })}
        </>
      );
    }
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
    case "claw": {
      // Three thick, ragged claw marks raked across the target together in one stroke, then fading.
      const W = s * 1.5, H = s * 0.9, th = s * 0.2;
      return (
        <>
          {flash}
          <motion.div className="absolute" style={{ left: at.x - W / 2, top: at.y - H / 2, width: W, height: H, rotate: 32, opacity: 0, filter: `drop-shadow(0 0 6px ${st.glow}) drop-shadow(0 0 2px ${st.core})` }}
            animate={{ clipPath: ["inset(0 100% 0 0)", "inset(0 0% 0 0)", "inset(0 0% 0 0)"], x: [-s * 0.18, s * 0.04, s * 0.06], opacity: [1, 1, 0] }}
            transition={{ duration: 0.62, delay, times: [0, 0.24, 1], ease: ["easeOut", "easeIn"] }}>
            {CLAWS.map((c, k) => (
              <svg key={k} viewBox="0 0 100 20" preserveAspectRatio="none" className="absolute"
                style={{ left: W * c.x, width: W * c.len, top: H / 2 + (k - 1) * s * 0.26 - th / 2, height: th }}>
                <path d={CLAW_PATH} fill={st.core} stroke={st.glow} strokeWidth="1.6" strokeLinejoin="miter" />
              </svg>
            ))}
          </motion.div>
        </>
      );
    }
    case "void":
      // A blast of dark aura: a black-violet sphere swells over the target, its rim glowing,
      // with wisps of smoke curling off it.
      return (
        <>
          <motion.div className="absolute rounded-full" style={{ ...abs(at.x, at.y, s * 1.1), background: "radial-gradient(circle, #05010C 0%, #1A0533 38%, #4C1D95cc 58%, #7C3AED55 68%, #7C3AED00 74%)", opacity: 0 }}
            animate={{ scale: [0.15, 1.25, 1.45], opacity: [0, 0.95, 0] }} transition={{ ...t, duration: HIT_S * 1.1, times: [0, 0.45, 1] }} />
          <motion.div className="absolute rounded-full border-2" style={{ ...abs(at.x, at.y, s * 0.9), borderColor: "#A78BFA", boxShadow: "0 0 18px #7C3AED, inset 0 0 14px #7C3AED", opacity: 0 }}
            animate={{ scale: [0.3, 1.7], opacity: [0.9, 0] }} transition={{ ...t, delay: delay + 0.1 }} />
          {Array.from({ length: 10 }, (_, k) => {
            const a = (k / 10) * Math.PI * 2 + 0.2;
            const r = s * (0.6 + (k % 3) * 0.12);
            return (
              <motion.div key={k} className="absolute rounded-full blur-[2px]"
                style={{ ...abs(at.x, at.y, s * 0.18), background: "radial-gradient(circle, #2E1065, #4C1D9500 70%)", opacity: 0 }}
                animate={{ x: [0, Math.cos(a) * r, Math.cos(a + 0.5) * r * 1.15], y: [0, Math.sin(a) * r, Math.sin(a + 0.5) * r * 1.15 - s * 0.15], scale: [0.6, 1.4, 1.8], opacity: [0, 0.9, 0] }}
                transition={{ ...t, duration: HIT_S * 1.2, delay: delay + 0.05 }} />
            );
          })}
        </>
      );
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
