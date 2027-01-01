"use client";
/**
 * An attack, seen on the board: something flies from the attacker to each Pokémon it damages and hits it there, in
 * the attacker's type: a fireball, a splash, leaves and flowers for Grass, a blade for Metal, a fist and shattering
 * rock for Fighting, plasma for Lightning, golden claws for Dragon, a black aura for Darkness, and so on.
 * The shot and the blast are drawn on a canvas (attack-canvas.ts); the type's own things lie over them here.
 * Everything grows in steps with the damage (`hitTier`): size, amount, the jolt, the light and the sound.
 * The board is seen from above: what flies off a hit spreads evenly and shrinks away, it never falls. The damage
 * numbers land with the hit (`IMPACT_MS`). Never blocks the board.
 */
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import type { LogEntry } from "@/client/net/room-client";
import type { EnergyType } from "@/data/card-data";
import type { PlayerId, PlayerView } from "@/engine";
import { card } from "@/engine/catalog";
import { idName } from "../card-text";
import { tossMs } from "./CoinTossHost";
import { isToss } from "./checkup";
import { monData } from "./model";
import { StrikeSpot, TOOL_SPOT_MS } from "./AbilitySpot";
import { ownerOf } from "./flights";
import { softLight } from "./mega-aura";
import { twos } from "./twos";
import { shake } from "./shake";
import { sfxLater } from "@/client/audio/sfx";
import { hitStrength, hitTier, type HitTier } from "@/client/audio/events";
import { blastMs, playShots, type Look, type Shot } from "./attack-canvas";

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
  /** What each target took (the size of its blast). */
  took: Record<string, number>;
  /** The attack's biggest hit, and whether any hit a Weakness (the hit's sound). */
  amount: number;
  weak: boolean;
  /** From a Mega: its biggest hits send out a rainbow. */
  mega: boolean;
}

/** After the attack's hit, before the card striking back lights up. */
const COUNTER_LEAD_MS = 250;
/** How long it's lit before its hit lands. */
const COUNTER_SHOW_MS = TOOL_SPOT_MS;
/** When damage that strikes back lands (ms from the update). */
export const counterHitMs = (b: AttackBatch) => b.delay + IMPACT_MS + COUNTER_LEAD_MS + COUNTER_SHOW_MS;
/** How long the whole attack plays (prompts and the next turn wait for it). */
export const attackFxMs = (b: AttackBatch) => (b.counters.length ? counterHitMs(b) + HIT_S * 1000 : b.delay + IMPACT_MS + Math.max(700, blastMs(hitTier(b.amount)) - 100));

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
  const took: Record<string, number> = {};
  let amount = 0, weak = false;
  for (const { e } of here.slice(ai + 1)) {
    if (e.t === "turnEnd") break; // checkups between turns aren't the attack's
    if (e.t !== "damage" || e.confusion) continue;
    if (e.source) counters.push({ target: e.target, from: e.source.from, card: e.source.card, ...(e.source.ability ? { ability: e.source.ability } : {}) });
    else {
      if (!targets.includes(e.target)) targets.push(e.target);
      took[e.target] = (took[e.target] ?? 0) + e.amount;
      amount = Math.max(amount, e.amount);
      weak ||= e.weak;
    }
  }
  if (!targets.length) return null;
  const flips = here.filter((x) => isToss(x.e) && x.e.player === a.player).length;
  return { at: version, from: a.pokemon, type: monData(view, mon).types[0] ?? "Colorless", targets, blocked: targets.filter((t) => !took[t]), delay: flips ? tossMs(flips) : 0, counters, took, amount, weak, mega: !!monData(view, mon).mega };
}

/** The things of its own a type leaves on the target, over the blast. */
type Marks = "bloom" | "slash" | "claw" | "rock" | null;
/** `light`: what its bloom adds to the board. */
interface Style { look: Look; light: string; marks: Marks }

const STYLE: Record<EnergyType, Style> = {
  Fire: { light: "#FF6A1F", marks: null, look: { front: "#E32A12", body: "#FF9A1F", core: "#FFF0B8", rim: "#fff", edge: "flame", bits: "lick", head: "ball" } },
  Water: { light: "#3B9DFF", marks: null, look: { front: "#1C5FE0", body: "#45B8FF", core: "#E8FAFF", rim: "#fff", edge: "lobe", bits: "drop", head: "ball" } },
  Psychic: { light: "#FF5CB0", marks: null, look: { front: "#8A2BD6", body: "#FF56AE", core: "#FFE6F5", rim: "#fff", edge: "wave", bits: "spark", head: "ball" } },
  Grass: { light: "#3EE07A", marks: "bloom", look: { front: "#128A45", body: "#6BDB5A", core: "#F3FFD2", rim: "#fff", edge: "lobe", bits: null, head: "none" } },
  Lightning: { light: "#FFD91F", marks: null, look: { front: "#1E9BE8", body: "#FFDB1F", core: "#FFFDE3", rim: "#fff", edge: "spike", bits: "bolt", head: "ball" } },
  Dragon: { light: "#FFBE1A", marks: "claw", look: { front: "#C25A00", body: "#FFC21A", core: "#FFF7D6", rim: "#fff", edge: "shard", bits: "shard", head: "claws" } },
  Darkness: { light: "#8B4DFF", marks: null, look: { front: "#6A2BD9", body: "#250A4A", core: "#07020F", rim: "#C9ACFF", edge: "flame", bits: "smoke", head: "ball" } },
  Fighting: { light: "#FF8A3D", marks: "rock", look: { front: "#A33C10", body: "#F58B3C", core: "#FFEDD2", rim: "#fff", edge: "shard", bits: null, head: "none" } },
  Metal: { light: "#BFD9FF", marks: "slash", look: { front: "#55749F", body: "#C3D6EE", core: "#FFFFFF", rim: "#fff", edge: "shard", bits: "shard", head: "blade" } },
  Colorless: { light: "#FFB45C", marks: null, look: { front: "#E2642A", body: "#FFC95E", core: "#FFF8E2", rim: "#fff", edge: "shard", bits: "spark", head: "ball" } },
};

/** By tier: how much bigger a type's own marks are, how bright the bloom, and how the board jolts. */
const MARKS = [0.55, 0.85, 1.05, 1.35, 1.75] as const;
const LIGHT = [0.3, 0.55, 0.9, 1.35, 1.9] as const;
const JOLT = ["soft", "soft", "medium", "hard", "massive"] as const;

type Pt = { x: number; y: number; w: number };
const center = (id: string): Pt | null => {
  const r = document.querySelector(`[data-mon="${id}"]`)?.getBoundingClientRect();
  return r && r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width } : null;
};

/** `you`: the seat looking on, if it plays. */
export function AttackFx({ b, you }: { b: AttackBatch; you?: PlayerId }) {
  const reduce = useReducedMotion();
  const [geo, setGeo] = useState<{ from: Pt | null; to: (Pt & { blocked: boolean; tier: HitTier })[]; counters: { spot: Spot; to: Pt; name: string; card: string; ability?: string; owner: PlayerId }[] } | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const born = performance.now();
    // Measured once the board has its new layout (a Knock Out keeps a ghost in place, so targets are still there).
    const id = requestAnimationFrame(() => {
      // A background tab holds frames back until it's shown again: an attack that came in
      // while nobody was looking would then play late, over the next update. Skip it.
      if (performance.now() - born > STALE_MS) return;
      setGeo({
        from: center(b.from), to: b.targets.flatMap((id) => { const p = center(id); return p ? [{ ...p, blocked: b.blocked.includes(id), tier: hitTier(b.took[id] ?? 0) }] : []; }),
        counters: b.counters.flatMap((c) => {
          // A Tool lights up its badge; an Ability, the whole Pokémon.
          const spot = rect(c.ability ? `[data-mon="${c.from}"]` : `[data-mon="${c.from}"] [data-tool]`) ?? rect(`[data-mon="${c.from}"]`);
          const to = center(c.target);
          return spot && to ? [{ spot, to, name: c.ability ? idName(c.ability) : card(c.card).nameId, card: c.card, owner: ownerOf(c.from), ...(c.ability ? { ability: c.ability } : {}) }] : [];
        }),
      });
    });
    // The board jolts with the hit (barely, when it did little or nothing).
    const tier = hitTier(b.amount);
    const jolt = setTimeout(() => shake(JOLT[tier]), b.delay + IMPACT_MS);
    // Its sound: the shot flying, the hit (as hard as the damage), and any card striking back.
    const sounds = [
      sfxLater("launch", b.delay, { tier }),
      sfxLater(!b.amount ? "block" : b.type === "Metal" ? "slash" : "hit", b.delay + IMPACT_MS, { k: hitStrength(b.amount), tier, weak: b.weak }),
      ...(b.counters.length ? [sfxLater("ability", b.delay + IMPACT_MS + COUNTER_LEAD_MS), sfxLater("hit", counterHitMs(b), { k: 0.8, tier: 1 })] : []),
    ];
    return () => { cancelAnimationFrame(id); clearTimeout(jolt); sounds.forEach((f) => f()); };
  }, [b]);
  useEffect(() => {
    if (!geo || reduce || !canvas.current) return;
    const shots: Shot[] = geo.to.map((t, k) => ({ from: geo.from, to: t, look: STYLE[b.type].look, tier: t.tier, mega: b.mega, at: b.delay + k * 80, travel: IMPACT_MS }));
    // What strikes back, after the card doing it has shown itself.
    for (const c of geo.counters) shots.push({ from: { x: c.spot.x + c.spot.w / 2, y: c.spot.y + c.spot.h / 2, w: c.to.w }, to: c.to, look: COUNTER.look, tier: 1, at: counterHitMs(b) - IMPACT_MS, travel: IMPACT_MS });
    return playShots(canvas.current, shots);
  }, [geo, reduce, b]);
  if (!geo || reduce) return null;
  const st = STYLE[b.type];
  const d = b.delay / 1000;
  return (
    <>
    <div aria-hidden className="over-arena pointer-events-none fixed inset-0 z-[44]">
      <canvas ref={canvas} className="absolute top-0 left-0 max-w-none" />
      {geo.to.map((t, k) => {
        const delay = d + k * 0.08, mark = { ...t, w: t.w * MARKS[t.tier] };
        return (
          <div key={k}>
            {geo.from && st.marks === "bloom" && <Leaves from={geo.from} to={t} tier={t.tier} delay={delay} />}
            <Hit at={mark} marks={st.marks} look={st.look} tier={t.tier} delay={delay + IMPACT_MS / 1000} />
            {/* Over the hit: the rock bursts out from behind it. */}
            {geo.from && st.marks === "rock" && <Fist from={geo.from} to={t} tier={t.tier} delay={delay} />}
            {t.blocked && <Guard at={t} delay={delay + IMPACT_MS / 1000} />}
          </div>
        );
      })}
      {geo.counters.map((c, k) => (
        <Counter mine={c.owner === you} key={`c${k}`} c={c} delay={(b.delay + IMPACT_MS + COUNTER_LEAD_MS) / 1000} />
      ))}
    </div>
    {/* Beside that layer, not in it: a blend only reaches what's in the same stacking context, and it has to reach the board. */}
    {geo.to.map((t, k) => <Bloom key={`b${k}`} from={geo.from} at={t} color={st.light} dark={b.type === "Darkness"} power={LIGHT[t.tier]} delay={d + k * 0.08} />)}
    {geo.counters.map((c, k) => <Bloom key={`bc${k}`} from={null} at={c.to} color={COUNTER.light} power={LIGHT[1]} delay={(counterHitMs(b) - IMPACT_MS) / 1000} />)}
    </>
  );
}

type Spot = { x: number; y: number; w: number; h: number };
const rect = (sel: string): Spot | null => {
  const r = document.querySelector(sel)?.getBoundingClientRect();
  return r && r.width ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
};

const COUNTER = { light: "#FF5470", glow: "#F43F5E", look: { front: "#C81E43", body: "#FF6B85", core: "#FFF1F2", rim: "#fff", edge: "shard", bits: "spark", head: "ball" } } as const;

/** The card striking back lights up (with its name), then the attacker takes a plain hit from it (drawn with the attack's own shots). */
function Counter({ c, delay, mine }: { mine: boolean; c: { spot: Spot; to: Pt; name: string; card: string; ability?: string; owner: PlayerId }; delay: number }) {
  const show = COUNTER_SHOW_MS / 1000;
  const { spot } = c;
  const from: Pt = { x: spot.x + spot.w / 2, y: spot.y + spot.h / 2, w: spot.w };
  return (
    <>
      <StrikeSpot cardKey={c.card} owner={c.owner} mine={mine} ability={c.ability} delay={delay} />
      <motion.div className="absolute rounded-md" style={{ left: spot.x - 4, top: spot.y - 4, width: spot.w + 8, height: spot.h + 8, boxShadow: `0 0 0 2.5px ${COUNTER.glow}, 0 0 18px 4px ${COUNTER.glow}`, opacity: 0 }}
        animate={{ opacity: [0, 1, 1, 0], scale: [0.8, 1.18, 1.05, 1] }} transition={{ duration: show + 0.35, delay, times: [0, 0.2, 0.75, 1] }} />
      <motion.span className="absolute rounded-full bg-[#F43F5E] px-2 py-0.5 text-[11px] font-bold whitespace-nowrap text-white shadow-[0_2px_8px_rgba(0,0,0,.6)]"
        style={{ left: from.x, top: spot.y - 26, x: "-50%", opacity: 0 }}
        animate={{ opacity: [0, 1, 1, 0], y: [6, 0, 0, -4] }} transition={{ duration: show + 0.35, delay, times: [0, 0.15, 0.8, 1] }}>
        {c.name}
      </motion.span>
    </>
  );
}

/** One claw mark (viewBox 100×20): pointed at both ends, widest past the middle, with torn edges. */
const CLAW_PATH = "M0 10 L9 8.6 L17 7.1 L25 7.6 L33 5.6 L42 5.1 L50 3.9 L58 4.7 L66 3.6 L74 5.2 L82 6.1 L90 8.2 L100 10.2 L91 11.4 L83 13.6 L75 14.1 L67 16.2 L58 15.2 L50 16.4 L41 14.6 L33 15.1 L25 13.2 L16 12.6 L8 11.3 Z";
/** Where each of the three marks starts and how long it is, as a share of the swipe's width. */
const CLAWS = [{ x: 0.08, len: 0.8 }, { x: 0.02, len: 0.94 }, { x: 0.12, len: 0.78 }];

const abs = (x: number, y: number, size: number) => ({ left: x - size / 2, top: y - size / 2, width: size, height: size });

/**
 * The light an attack gives off, added to the board under it (`screen`): a glow travelling with the shot
 * (`from`), then at the hit a white-hot core and a wide soft light in the type's colour, there at once and
 * fading fast. The wide light lies under the effect (z 43), so leaves, rocks and claws keep their colours; only the
 * brief core is over it. `power` goes by the hit's tier (`LIGHT`). `dark`: a black core stays black, only its rim lights up.
 * Small elements rather than one screen-sized layer, so a phone has little to blend again each frame.
 */
function Bloom({ from, at, color, dark, power, delay }: { from: Pt | null; at: Pt; color: string; dark?: boolean; power: number; delay: number }) {
  const cls = "pointer-events-none fixed rounded-full mix-blend-screen";
  const travel = IMPACT_MS / 1000, hit = delay + travel;
  const s = from ? from.w * (0.24 + power * 0.14) : 0; // about the shot's size
  const wide = at.w * (2.4 + power * 1.1), core = at.w * (0.8 + power * 0.5);
  const peak = Math.min(1, 0.35 + power * 0.5);
  return (
    <>
      {from && (
        <motion.div aria-hidden className={`${cls} z-[43]`} style={{ ...abs(from.x, from.y, s * 4.4), background: softLight(color), opacity: 0 }}
          animate={{ x: [0, at.x - from.x], y: [0, at.y - from.y], opacity: [0, 0.75, 0.75, 0] }}
          transition={{ ...twos({ duration: travel, delay, ease: "easeIn" }), opacity: { duration: travel + 0.08, delay, times: [0, 0.2, 0.85, 1] } }} />
      )}
      <motion.div aria-hidden className={`${cls} z-[43]`} style={{ ...abs(at.x, at.y, wide), background: dark ? `radial-gradient(closest-side, ${color}00 22%, ${color}b3 40%, ${color}4d 60%, ${color}00)` : softLight(color), opacity: 0 }}
        animate={{ scale: [0.45, 1, 1.1], opacity: [0, peak * 0.85, 0] }}
        transition={{ duration: HIT_S * (0.7 + power * 0.25), delay: hit, times: [0, 0.12, 1], ease: "easeOut" }} />
      {!dark && (
        <motion.div aria-hidden className={`${cls} z-[44]`} style={{ ...abs(at.x, at.y, core), background: `radial-gradient(closest-side, #fff, #ffffffcc 24%, ${color}99 50%, ${color}00)`, opacity: 0 }}
          animate={{ scale: [0.3, 1, 0.7], opacity: [0, peak, 0] }}
          transition={{ duration: 0.22, delay: hit, times: [0, 0.2, 1], ease: "easeOut" }} />
      )}
    </>
  );
}

/** A clenched fist, knuckles up (viewBox 100×112). */
function FistShape() {
  return (
    <svg viewBox="0 0 100 112" className="block size-full overflow-visible" stroke="#4A1D08" strokeWidth="4" strokeLinejoin="round">
      <path d="M29 80h42l3 30H26z" fill="#B4531F" />
      <path d="M12 44c0-8 6-12 14-12h48c8 0 14 4 14 12v24c0 13-9 20-22 20H34c-13 0-22-7-22-20z" fill="#E07B39" />
      {[[11, 16], [30.5, 9], [50, 9], [69.5, 15]].map(([x, y]) => (
        <g key={x}>
          <rect x={x} y={y} width="19.5" height={56 - y} rx="8.5" fill="#F29A57" />
          <path d={`M${x + 5.5} ${y + 8}q4-4 8.5 0`} fill="none" stroke="#FFD9B0" strokeWidth="3" strokeLinecap="round" />
        </g>
      ))}
      <path d="M12 58c0-7 5-10 12-9l33 5c7 1 11 5 10 11s-6 9-13 8l-30-3c-8-1-12-5-12-12z" fill="#F7AC6E" />
    </svg>
  );
}

/** Fighting: a fist drawn back a little, then thrown at the target; it stays in for a beat after it lands. */
function Fist({ from, to, tier, delay }: { from: Pt; to: Pt; tier: HitTier; delay: number }) {
  const dx = to.x - from.x, dy = to.y - from.y;
  const s = from.w * 0.6 * MARKS[tier], after = 0.3, total = IMPACT_MS / 1000 + after;
  const hit = IMPACT_MS / 1000 / total;
  const times = [0, hit * 0.35, hit, 1];
  return (
    <motion.div className="absolute" style={{ ...abs(from.x, from.y, s), rotate: (Math.atan2(dy, dx) * 180) / Math.PI + 90, opacity: 0, filter: "drop-shadow(0 4px 6px rgba(0,0,0,.5))" }}
      animate={{ x: [0, -dx * 0.09, dx, dx], y: [0, -dy * 0.09, dy, dy], scale: [0.6, 0.85, 1.3, 1.15], opacity: [0, 1, 1, 0] }}
      transition={{ ...twos({ duration: total, delay, times, ease: ["easeOut", "easeIn", "easeOut"] }), opacity: { duration: total, delay, times: [0, 0.12, hit + (1 - hit) * 0.45, 1] } }}>
      <FistShape />
    </motion.div>
  );
}

/** Chunks of rock (24×24): the outline, then the side the light falls on. */
const ROCKS = [
  ["M4 9 10 2 19 4 22 13 16 22 6 20 2 14Z", "M4 9 10 2 19 4 13 10Z"],
  ["M3 12 8 4 17 3 21 10 18 19 9 21Z", "M3 12 8 4 17 3 11 11Z"],
  ["M2 15 7 6 15 5 22 12 17 18 8 19Z", "M2 15 7 6 15 5 12 13Z"],
];
const ROCK_COLORS = [["#8A5A34", "#C99565"], ["#6E4A30", "#A97B54"], ["#7C7169", "#B8ACA1"]];
function Rock({ k }: { k: number }) {
  const [side, lit] = ROCKS[k % 3], [dark, light] = ROCK_COLORS[(k * 2 + (k >> 2)) % 3];
  return <><path d={side} fill={dark} stroke="#2F1A0D" strokeWidth="1.4" strokeLinejoin="round" /><path d={lit} fill={light} /></>;
}
/** Cracks spreading from where the fist lands (viewBox −50…50). */
const CRACKS = ["M0 0 9 -14 6 -24 15 -44", "M0 0 16 -3 26 5 45 2", "M0 0 10 13 7 25 17 43", "M0 0 -9 14 -7 23 -20 41", "M0 0 -17 4 -26 -3 -46 1", "M0 0 -8 -13 -17 -19 -20 -42"];

/** 24×24 shapes that fly off a hit. */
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
function Leaves({ from, to, tier, delay }: { from: Pt; to: Pt; tier: HitTier; delay: number }) {
  const s = Math.max(20, from.w * 0.2 * (0.8 + tier * 0.2));
  const dx = to.x - from.x, dy = to.y - from.y, len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len; // sideways to the path
  return (
    <>
      {Array.from({ length: 4 + tier * 4 }, (_, k) => {
        const side = (k % 2 ? 1 : -1) * (14 + (k % 8) * 5) * (0.7 + tier * 0.2);
        return (
          <motion.div key={k} className="absolute" style={{ ...abs(from.x, from.y, s * (1 - (k % 3) * 0.14)), opacity: 0, filter: "drop-shadow(0 0 5px #22C55E)" }}
            animate={{ x: [0, dx / 2 + nx * side, dx], y: [0, dy / 2 + ny * side, dy], rotate: [k * 50, k * 50 + 270, k * 50 + 540], opacity: [0, 1, 1, 0] }}
            transition={{ ...twos({ duration: IMPACT_MS / 1000 - 0.05, delay: delay + k * 0.018, ease: "easeIn" }, 2), opacity: { duration: IMPACT_MS / 1000, delay: delay + k * 0.018, times: [0, 0.15, 0.88, 1] } }}>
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
      animate={{ scale: [0.7, 1.05, 1], opacity: [0, 0.95, 0.8, 0] }} transition={{ scale: twos({ duration: 0.75, delay: delay - 0.06 }, 2), opacity: { duration: 0.75, delay: delay - 0.06, times: [0, 0.2, 0.6, 1] } }}>
      <path d="M50 4 90 27v46L50 96 10 73V27z" fill="#BAE6FD33" stroke="#E0F2FE" strokeWidth="3.5" strokeLinejoin="round" />
      <path d="M50 18 77 34v32L50 82 23 66V34z" fill="none" stroke="#7DD3FC" strokeWidth="1.5" strokeLinejoin="round" />
    </motion.svg>
  );
}

/** One sword stroke (viewBox 100×16): a long thin crescent, sharp at both ends. */
const BLADE = "M0 11 Q48 -5 100 6 Q50 4 0 11 Z";
const BLADE_EDGE = "M4 10.4 Q48 -1.5 97 5.9 Q50 3 4 10.4 Z";

/** A type's own marks on the target, over the blast (`at.w` already carries the tier's size). */
function Hit({ at, marks, look, tier, delay }: { at: Pt; marks: Marks; look: Look; tier: HitTier; delay: number }) {
  const s = at.w;
  const t = { duration: HIT_S * (0.8 + tier * 0.1), delay, ease: "easeOut" as const };
  switch (marks) {
    case "bloom": {
      // Leaves and flowers burst out of it, spinning, and shrink away.
      const COLORS = ["#F9A8D4", "#FFFFFF", "#FDE68A", "#F472B6", "#DDD6FE"];
      return (
        <>
          {Array.from({ length: 5 + tier * 5 }, (_, k) => {
            const a = (k / (5 + tier * 5)) * Math.PI * 2 + 0.2;
            const flower = k % 2 === 0;
            const r = s * (flower ? 0.62 : 0.85) * (1 + (k % 3) * 0.1);
            const x = Math.cos(a) * r, y = Math.sin(a) * r;
            return (
              <motion.div key={k} className="absolute" style={{ ...abs(at.x, at.y, s * (flower ? 0.33 : 0.26)), opacity: 0, filter: "drop-shadow(0 1px 2px rgba(0,0,0,.4))" }}
                animate={{ x: [0, x, x * 1.15], y: [0, y, y * 1.15], rotate: [k * 40, k * 40 + (k % 3 ? 220 : -220)], scale: [0.2, 1, 0.1], opacity: [0, 1, 0] }}
                transition={{ ...twos({ ...t, duration: HIT_S * 1.35, times: [0, 0.45, 1] }), rotate: twos({ ...t, duration: HIT_S * 1.35 }), opacity: { ...t, duration: HIT_S * 1.35, times: [0, 0.08, 1], ease: "easeIn" } }}>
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
      const strokes = [{ rot: -38, at: 0, flip: 1 }, { rot: -34, at: 0.13, flip: -1 }];
      return (
        <>
          {strokes.map((c) => (
            <motion.div key={c.rot} className="absolute"
              style={{ left: at.x - W / 2, top: at.y - H / 2, width: W, height: H, rotate: c.rot, scaleX: c.flip, opacity: 0, filter: "drop-shadow(0 0 7px #CBD5E1)" }}
              animate={{ clipPath: ["inset(-50% 100% -50% 0%)", "inset(-50% 0% -50% 0%)", "inset(-50% 0% -50% 0%)", "inset(-50% 0% -50% 100%)"], opacity: [0, 1, 1, 0] }}
              transition={{ ...twos({ duration: 0.46, delay: delay + c.at, times: [0, 0.22, 0.6, 1], ease: "easeOut" }), opacity: { duration: 0.46, delay: delay + c.at, times: [0, 0.03, 0.7, 1] } }}>
              <svg viewBox="0 0 100 16" preserveAspectRatio="none" className="block size-full">
                <path d={BLADE} fill="#94A3B8" />
                <path d={BLADE_EDGE} fill="#FFFFFF" />
              </svg>
            </motion.div>
          ))}
          <motion.div className="absolute rounded-full" style={{ ...abs(at.x, at.y, s * 0.5), background: "radial-gradient(circle, #fff, #E2E8F0aa 35%, #94A3B800 70%)", opacity: 0 }}
            animate={{ scale: [0.2, 1.5, 0.4], opacity: [0, 1, 0] }} transition={twos({ duration: 0.3, delay: delay + 0.13 }, 2)} />
          {Array.from({ length: 14 }, (_, k) => {
            const a = ((k % 2 ? 34 : -38) + (k % 4 < 2 ? 0 : 180) + ((k * 13) % 34) - 17) * (Math.PI / 180);
            const r = s * (0.55 + ((k * 5) % 7) * 0.09);
            return (
              <motion.div key={k} className="absolute rounded-full" style={{ left: at.x - 6, top: at.y - 1, width: 12, height: 2, rotate: (a * 180) / Math.PI, background: k % 3 ? "#F8FAFC" : "#FDE68A", boxShadow: "0 0 6px #FDE68A", opacity: 0 }}
                animate={{ x: [0, Math.cos(a) * r * 0.2, Math.cos(a) * r], y: [0, Math.sin(a) * r * 0.2, Math.sin(a) * r], opacity: [0, 1, 0], scaleX: [1.4, 0.8, 0.3] }}
                transition={twos({ duration: 0.4 + (k % 3) * 0.08, delay: delay + 0.05 + (k % 2) * 0.13, times: [0, 0.12, 1], ease: "easeOut" })} />
            );
          })}
        </>
      );
    }
    case "claw": {
      // Three thick, ragged claw marks raked across the target together in one stroke, then fading.
      const W = s * 1.5, H = s * 0.9, th = s * 0.2;
      return (
        <>
          <motion.div className="absolute" style={{ left: at.x - W / 2, top: at.y - H / 2, width: W, height: H, rotate: 32, opacity: 0, filter: `drop-shadow(0 0 6px ${look.front}) drop-shadow(0 0 2px ${look.core})` }}
            animate={{ clipPath: ["inset(0 100% 0 0)", "inset(0 0% 0 0)", "inset(0 0% 0 0)"], x: [-s * 0.18, s * 0.04, s * 0.06], opacity: [1, 1, 0] }}
            transition={twos({ duration: 0.62, delay, times: [0, 0.24, 1], ease: ["easeOut", "easeIn"] })}>
            {CLAWS.map((c, k) => (
              <svg key={k} viewBox="0 0 100 20" preserveAspectRatio="none" className="absolute"
                style={{ left: W * c.x, width: W * c.len, top: H / 2 + (k - 1) * s * 0.26 - th / 2, height: th }}>
                <path d={CLAW_PATH} fill={look.core} stroke={look.front} strokeWidth="1.6" strokeLinejoin="miter" />
              </svg>
            ))}
          </motion.div>
        </>
      );
    }
    case "rock": {
      // The fist lands and rock shatters: chunks thrown out, tumbling and shrinking away, in a puff of dust.
      const c = s * 0.27;
      return (
        <>
          {Array.from({ length: 7 }, (_, k) => {
            const a = (k / 7) * Math.PI * 2 + 0.4;
            return (
              <motion.div key={`d${k}`} className="absolute rounded-full blur-[3px]" style={{ ...abs(at.x, at.y, s * 0.5), background: "radial-gradient(circle, #D6B48Acc, #A9825A66 50%, #A9825A00 72%)", opacity: 0 }}
                animate={{ x: [0, Math.cos(a) * s * 0.5], y: [0, Math.sin(a) * s * 0.45], scale: [0.4, 1.5], opacity: [0, 0.8, 0] }}
                transition={{ ...twos({ ...t, duration: HIT_S * 1.1 }), opacity: { ...t, duration: HIT_S * 1.1, times: [0, 0.15, 1] } }} />
            );
          })}
          <motion.svg viewBox="-50 -50 100 100" className="absolute" style={{ ...abs(at.x, at.y, s * 1.25), opacity: 0 }}
            animate={{ scale: [0.5, 1, 1], opacity: [0, 1, 0] }} transition={twos({ ...t, times: [0, 0.1, 1] })}>
            {CRACKS.map((d) => <path key={d} d={d} fill="none" stroke="#2A1206" strokeWidth="2.6" strokeLinejoin="miter" />)}
          </motion.svg>
          {Array.from({ length: 5 + tier * 5 }, (_, k) => {
            const a = (k / (5 + tier * 5)) * Math.PI * 2 + (k % 3) * 0.14;
            const out = s * (0.62 + ((k * 5) % 7) * 0.07);
            const x = Math.cos(a) * out, y = Math.sin(a) * out;
            return (
              <motion.svg key={k} viewBox="0 0 24 24" className="absolute" style={{ ...abs(at.x, at.y, c * (1.15 - ((k * 3) % 5) * 0.15)), opacity: 0, filter: "drop-shadow(0 2px 2px rgba(0,0,0,.45))" }}
                animate={{ x: [x * 0.4, x, x * 1.15], y: [y * 0.4, y, y * 1.15], rotate: [k * 47, k * 47 + (k % 2 ? 260 : -260)], scale: [0.7, 1.05, 0], opacity: [0, 1, 1, 0] }}
                transition={{ ...twos({ duration: HIT_S * 1.1, delay, times: [0, 0.5, 1], ease: ["easeOut", "easeIn"] }), rotate: twos({ duration: HIT_S * 1.1, delay, ease: "linear" }), opacity: { duration: HIT_S * 1.1, delay, times: [0, 0.03, 0.7, 1] } }}>
                <Rock k={k} />
              </motion.svg>
            );
          })}
        </>
      );
    }
    default:
      return null;
  }
}
