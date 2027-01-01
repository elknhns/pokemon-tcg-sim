"use client";
/**
 * Card flights: every card that changes zone between two board updates flies
 * from where it was to where it is now, instead of blinking out and in.
 *
 * After each update the board's anchors are measured (hand cards, Pokémon,
 * Trash, Deck, Prize slots, the opponent's hand strip). On the next update
 * each visible card's zone is compared with the one before; a card that moved
 * gets a short-lived clone that flies from the cached old box to the new one,
 * and the real card stays hidden until it lands. Cards nobody may see (the
 * opponent's draws and Prize cards) fly face down, counted from the events.
 *
 * It's all imperative DOM (Web Animations API) run from a layout effect, so it
 * starts before the browser paints the new state and causes no re-renders.
 */
import { useLayoutEffect, useRef } from "react";
import type { GameEvent, PlayerId, PlayerView } from "@/engine";
import { boardWidth } from "./board-area";
import { cardArt } from "./model";
import { awaitCard } from "./hand-count";
import { flyingFace } from "./card-art";
import { megaPulse } from "./mega-aura";
import { shake } from "./shake";
import { sfx, type SfxName } from "@/client/audio/sfx";
import { cry } from "@/client/audio/cries";

type Box = { x: number; y: number; w: number; h: number };
/** "played": a Trainer shown on the field while it resolves (it's already in the discard pile in the view). */
/** "stadium": the Stadium in play, on the middle line. */
type Loc = { z: "hand" } | { z: "trash"; p: PlayerId } | { z: "played" } | { z: "stadium" } | { z: "mon"; id: string; part: "stack" | "energy" | "tool" };

/** One card flight's length. */
export const FLIGHT_MS = 480;
const MS = FLIGHT_MS;
/** Card height / width. */
const CARD_H = 88 / 63;
/** A card turning over on its way to the centre: nearly even, so its back is seen, easing as it arrives. */
export const SPIN_EASE = [0.35, 0.3, 0.45, 1] as const;
const STAGGER = 70;
/** How long the board's deck shuffle takes (BOARD_SHUFFLE_S in Shuffle.tsx), before cards dealt from the reshuffled deck fly. */
export const SHUFFLE_MS = 1600;
/** How long `n` cards take to fly, one after another. */
export const legMs = (n: number) => (n ? MS + (n - 1) * STAGGER : 0);
const ANCHORS = "[data-card],[data-trash],[data-mon],[data-deck],[data-prize],[data-hand-anchor],[data-played],[data-stadium]";

/** Whose card it is (a Pokémon's id is its first card's). */
export const ownerOf = (uid: string): PlayerId => (Number(/^\D*(\d)/.exec(uid)?.[1] ?? 0) === 1 ? 1 : 0);
const locKey = (l: Loc | undefined) => (!l ? "" : l.z === "hand" || l.z === "played" || l.z === "stadium" ? l.z : l.z === "trash" ? `trash:${l.p}` : `mon:${l.id}:${l.part}`);

/** Where every card this player can see currently is. */
function locate(v: PlayerView, played: string | null): Map<string, Loc> {
  const out = new Map<string, Loc>();
  for (const u of v.players[v.you].hand ?? []) out.set(u, { z: "hand" });
  v.players.forEach((pl, p) => {
    for (const u of pl.discard) out.set(u, { z: "trash", p: p as PlayerId });
    for (const m of [pl.active, ...pl.bench]) {
      if (!m) continue;
      for (const u of m.stack) out.set(u, { z: "mon", id: m.id, part: "stack" });
      for (const u of m.energy) out.set(u, { z: "mon", id: m.id, part: "energy" });
      for (const u of [m.tool, m.tool2]) if (u) out.set(u, { z: "mon", id: m.id, part: "tool" });
    }
  });
  if (played && out.has(played)) out.set(played, { z: "played" });
  for (const u of [v.stadium, v.stadiumHalf]) if (u) out.set(u, { z: "stadium" });
  return out;
}

function anchorKey(el: HTMLElement): string | null {
  const d = el.dataset;
  if (d.card) return `card:${d.card}`;
  if (d.mon) return `mon:${d.mon}`;
  if (d.trash) return `trash:${d.trash}`;
  if (d.deck) return `deck:${d.deck}`;
  if (d.prize) return `prize:${d.prize}`;
  if (d.handAnchor) return `hand:${d.handAnchor}`;
  if (d.played) return `played:${d.played}`;
  if (d.stadium) return `stadium:${d.stadium}`;
  return null;
}

function measure(): Map<string, Box> {
  const out = new Map<string, Box>();
  document.querySelectorAll<HTMLElement>(ANCHORS).forEach((el) => {
    const k = anchorKey(el);
    if (!k) return;
    const r = el.getBoundingClientRect();
    if (r.width && r.height) out.set(k, { x: r.left, y: r.top, w: r.width, h: r.height });
  });
  return out;
}

const box = (el: Element | null): Box | null => {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return r.width && r.height ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
};

/**
 * A hand card's box once it's where it's going: its `left` springs into place, so right after an
 * update the element may still be on its way (or at its old spot); the target is in `data-left`.
 */
function handBox(el: HTMLElement | null): Box | null {
  const b = box(el);
  const row = el?.parentElement?.getBoundingClientRect();
  const left = Number(el?.dataset.left);
  return b && row && Number.isFinite(left) ? { ...b, x: row.left + left } : b;
}

/** Energy lands as a pip at the bottom left of the Pokémon, a Tool at its bottom-right corner, an evolution on top of it. */
function part(b: Box, l: Loc): Box {
  if (l.z !== "mon" || l.part === "stack") return b;
  const s = Math.max(16, Math.min(28, b.w * 0.24));
  return l.part === "energy" ? { x: b.x - 4, y: b.y + b.h - s * 0.8, w: s, h: s * 1.4 } : { x: b.x + b.w * 0.55, y: b.y + b.h - s * 0.6, w: s, h: s * 1.4 };
}

/**
 * `at`: ms before it takes off. `wait`: while waiting it stays where it starts
 * (a card still in the hand) instead of being invisible (a card still in the deck).
 */
interface Plan {
  from: Box; to: Box; key: string | null;
  /** Face down: whose card it is (its back). */
  whose?: PlayerId;
  hide?: HTMLElement | null; at: number; wait?: boolean;
  /** Centre stage on the way (an ex coming into play): up above the EvoFx backdrop, through `via`. */
  stage?: Stage & { via: Box; owner: PlayerId; faceDown: boolean };
  /** An evolution landing on its Pokémon: the board jolts. */
  jolt?: boolean;
  /** Its sound (as it takes off, or as it lands for a card put down on a Pokémon). */
  sfx?: SfxName;
  /** The hands it leaves or lands in, whose count follows it (hand-count.ts). */
  out?: PlayerId; into?: PlayerId;
  /** No flight, only the sound (a Basic of yours sliding to the Bench on its own). */
  soundOnly?: boolean;
}

/** Sounds heard as the card lands rather than as it leaves. */
const LANDING = new Set<SfxName>(["place", "attach", "tool"]);

/**
 * A card that stops at the centre of the screen on its way (EvoFx draws the burst around it): it gets
 * there by `arrive`, turning over on the way, pops at `boom`, glows, leaves at `leave` and lands by `ms` less a beat (ms from the start).
 */
export interface Stage { uid: string; glow: string; arrive: number; boom: number; leave: number; ms: number }

/** When a centre-stage card hits its spot (ms from its start): the board jolts then. */
const stageLand = (st: Stage) => st.ms - 220;
/** A centre-stage Pokémon's cry, this long after its slam (the slam's thud first, then the call). */
const CRY_AFTER_SLAM = 160;

function layer(id: string, z: number): HTMLElement {
  let el = document.getElementById(id);
  if (!el) {
    el = document.createElement("div");
    el.id = id;
    el.setAttribute("aria-hidden", "true");
    el.style.cssText = `position:fixed;inset:0;pointer-events:none;z-index:${z}`;
    document.body.appendChild(el);
  }
  return el;
}

/** Accelerating all the way down (AttackCall's SLAM_EASE): no slowing before the hit. */
const SLAM_EASE = "cubic-bezier(.55,0,.95,.35)";
/** Squash on impact, a small rebound, settled: share of the slam ending after the card lands. */
const SQUASH = 0.9, REBOUND = 1.03;

/**
 * A card slammed onto its spot: it winds up above it, comes down faster and faster, squashes on
 * impact and rebounds. Offsets run from `windAt` (wound up) through `landAt` to `endAt` (settled), in 0–1.
 * Scaled about the card's centre, from its top-left origin: translate makes up the difference.
 */
function slamFrames(x1: number, y1: number, s1: number, w: number, h: number, windAt: number, landAt: number, endAt: number, rest: Keyframe = {}): Keyframe[] {
  const at = (k: number, dy = 0) => `translate(${x1 - (w * s1 * (k - 1)) / 2}px,${y1 - (h * s1 * (k - 1)) / 2 + dy}px) scale(${s1 * k})`;
  const lift = Math.max(18, h * s1 * 0.35);
  const span = endAt - landAt;
  return [
    { offset: windAt, transform: at(1.12, -lift), boxShadow: "0 26px 40px rgba(0,0,0,.5)", ...rest, easing: SLAM_EASE },
    { offset: landAt, transform: at(1), boxShadow: "0 3px 8px rgba(0,0,0,.55)", easing: "ease-out" },
    { offset: landAt + span * 0.35, transform: at(SQUASH), boxShadow: "0 2px 6px rgba(0,0,0,.55)", easing: "ease-in-out" },
    { offset: landAt + span * 0.75, transform: at(REBOUND), boxShadow: "0 5px 12px rgba(0,0,0,.55)", easing: "ease-out" },
    { offset: endAt, transform: at(1), boxShadow: "0 8px 18px rgba(0,0,0,.55)" },
  ];
}

/** A plain evolution: up from the hand to above its Pokémon, then slammed down on it. */
const EVOLVE_MS = 700;
/** When it lands, as a share of EVOLVE_MS (the board jolts then). */
const EVOLVE_LAND = 0.74;

/** The centre-stage path: hand → centre (big) → pop → hold, glowing → its place on the board. */
function stageFrames(f: Plan & { stage: NonNullable<Plan["stage"]> }, w: number, h: number): Keyframe[] {
  const { via, glow, arrive, boom, leave, ms } = f.stage;
  const land = ms - 60;
  const at = (x: number, y: number, k: number) => `translate(${x}px,${y}px) scale(${k})`;
  const x0 = f.from.x, y0 = f.from.y + (f.from.h - h) / 2;
  const sc = via.w / w, xc = via.x, yc = via.y + (via.h - h * sc) / 2;
  const s1 = f.to.w / w, x1 = f.to.x, y1 = f.to.y + (f.to.h - h * s1) / 2;
  const ease = "cubic-bezier(.3,.7,.25,1)";
  const shadow = "0 8px 18px rgba(0,0,0,.55)";
  // The pop scales about the card's centre: shift by half the growth so it stays put.
  const pop = sc * 1.1, px = xc - (w * (pop - sc)) / 2, py = yc - (h * (pop - sc)) / 2;
  // The clone starts at opacity 0 (fly's base style): every frame says 1.
  // From the centre it flies over its spot, winds up there and is slammed down (stageLand: when it hits).
  const hit = stageLand(f.stage);
  const frames: Keyframe[] = [
    // No shadow while the card turns inside it (`spin`): a full card's shadow around one seen edge-on.
    { offset: 0, transform: at(x0, y0, 1), boxShadow: `0 0 0 0 transparent`, easing: ease },
    { offset: arrive / ms, transform: at(xc, yc, sc), boxShadow: `0 0 0 0 ${glow}`, easing: "ease-out" },
    { offset: (boom + 90) / ms, transform: at(px, py, pop), boxShadow: `0 0 70px 22px ${glow}`, easing: "ease-in-out" },
    { offset: (boom + 360) / ms, transform: at(xc, yc, sc), boxShadow: `0 0 34px 8px ${glow}` },
    { offset: leave / ms, transform: at(xc, yc, sc), boxShadow: `0 0 26px 6px ${glow}`, easing: ease },
    ...slamFrames(x1, y1, s1, w, h, (leave + (hit - leave) * 0.6) / ms, hit / ms, Math.min(1, land / ms + 0.04)),
    { offset: 1, transform: at(x1, y1, s1), boxShadow: shadow },
  ];
  return frames.map((k) => ({ ...k, opacity: 1 }));
}

/**
 * The turn on the way to the centre: the card's face and its owner's back, inside the clone. Yours leaves your
 * hand face up and turns once; one from a hidden hand starts on its back, and so turns half as much again.
 * Laid out at its size at the centre and scaled down into the clone: drawn at the clone's own small size (an
 * opponent's hand card is tiny), it would be a blur by the time it's large.
 */
function spin(el: HTMLElement, f: Plan & { stage: NonNullable<Plan["stage"]> }, w: number) {
  const big = f.stage.via.w;
  const holder = document.createElement("div");
  holder.style.cssText = `position:absolute;left:0;top:0;width:${big}px;height:${big * CARD_H}px;transform-origin:0 0;transform:scale(${w / big})`;
  const turn = document.createElement("div");
  turn.style.cssText = "position:absolute;inset:0;transform-style:preserve-3d;will-change:transform";
  const side = "position:absolute;inset:0;border-radius:6%;backface-visibility:hidden;-webkit-backface-visibility:hidden";
  const front = document.createElement("div");
  front.style.cssText = side;
  // The face moves off the clone itself, which doesn't turn.
  front.append(...el.childNodes);
  const back = document.createElement("div");
  back.className = `card-back back-p${f.stage.owner}`;
  back.style.cssText = `${side};transform:rotateY(180deg)`;
  turn.append(front, back);
  holder.append(turn);
  el.appendChild(holder);
  const at = (deg: number) => ({ transform: `perspective(${big * 5}px) rotateY(${deg}deg)` });
  turn.animate([at(f.stage.faceDown ? -540 : -360), at(0)],
    { duration: f.stage.arrive, delay: f.at, easing: `cubic-bezier(${SPIN_EASE.join()})`, fill: "both" });
}

function fly(plans: Plan[]) {
  plans.forEach((f) => {
    if (f.sfx) sfx(f.sfx, { delay: f.at + (LANDING.has(f.sfx) ? MS * 0.8 : 0) });
    if (f.jolt) sfx("slam", { delay: f.at + EVOLVE_MS * EVOLVE_LAND, k: 0.8 });
    // The Pokémon calls as it arrives: just after the slam for a centre-stage ex (its time in the centre has
    // its own sound), as it's slammed on for an evolution, as it lands otherwise.
    if (f.key && (f.stage || f.sfx === "place" || f.sfx === "evolve")) {
      cry(f.key, { delay: f.at + (f.stage ? stageLand(f.stage) + CRY_AFTER_SLAM : f.jolt ? EVOLVE_MS * EVOLVE_LAND : MS * 0.8) });
    }
    if (f.soundOnly) return;
    // Always a card's shape: sized by width and centred on each box, never stretched to fit one.
    const w = f.from.w, h = w * CARD_H;
    const s = f.to.w / w;
    const x0 = f.from.x, y0 = f.from.y + (f.from.h - h) / 2;
    const x1 = f.to.x, y1 = f.to.y + (f.to.h - h * s) / 2;
    const el = document.createElement("div");
    const art = f.key ? cardArt(f.key) : null;
    // Over the ex backdrop (z 60) for centre stage; under the overlays otherwise.
    const into = f.stage ? layer("card-stage", 61) : layer("card-flights", 45);
    el.className = art ? "" : `card-back${f.whose === undefined ? "" : ` back-p${f.whose}`}`;
    el.style.cssText = `position:absolute;left:0;top:0;width:${w}px;height:${h}px;border-radius:6%;box-shadow:0 8px 18px rgba(0,0,0,.55);will-change:transform;opacity:0`;
    if (art) el.appendChild(flyingFace(f.key!, !!f.stage));
    if (f.stage && art) spin(el, f as Plan & { stage: NonNullable<Plan["stage"]> }, w);
    into.appendChild(el);
    if (f.hide) hold(f.hide);
    const landed = f.into === undefined ? null : awaitCard(f.into, true);
    if (f.out !== undefined && f.at > 0) setTimeout(awaitCard(f.out, false), f.at);
    const a = f.stage
      ? el.animate(stageFrames(f as Plan & { stage: NonNullable<Plan["stage"]> }, w, h), { duration: f.stage.ms, delay: f.at, fill: "forwards" })
      : f.jolt
      ? el.animate([
        { offset: 0, transform: `translate(${x0}px,${y0}px) scale(1)`, boxShadow: "0 8px 18px rgba(0,0,0,.55)", easing: "cubic-bezier(.3,.7,.25,1)" },
        ...slamFrames(x1, y1, s, w, h, 0.5, EVOLVE_LAND, 1),
      ].map((k) => ({ ...k, opacity: 1 })), { duration: EVOLVE_MS, delay: f.at, fill: f.wait ? "both" : "forwards" })
      : el.animate(
      [
        { transform: `translate(${x0}px,${y0}px) scale(1)`, opacity: 1 },
        { transform: `translate(${(x0 + x1) / 2}px,${Math.min(y0, y1) - 24}px) scale(${(1 + s) / 2})`, opacity: 1, offset: 0.5 },
        { transform: `translate(${x1}px,${y1}px) scale(${s})`, opacity: 1 },
      ],
      { duration: MS, delay: f.at, easing: "cubic-bezier(.3,.7,.25,1)", fill: f.wait ? "both" : "forwards" },
    );
    el.style.transformOrigin = "0 0";
    const done = () => {
      el.remove();
      landed?.();
      if (f.hide) release(f.hide);
    };
    // The ex's burst at the centre jolts the board hard, and again when it's slammed down; a plain evolution as it lands.
    if (f.stage) {
      shake("hard", f.at + f.stage.boom);
      shake("hard", f.at + stageLand(f.stage));
      sfx("exSlam", { delay: f.at + stageLand(f.stage) });
      // A Mega's aura sweeps over the board from where it lands.
      megaPulse(f.key, { x: x1, y: y1, w: f.to.w, h: h * s }, "big", f.at + stageLand(f.stage));
    }
    if (f.jolt) shake("medium", f.at + EVOLVE_MS * EVOLVE_LAND);
    a.onfinish = done;
    a.oncancel = done;
  });
}

/** Where a centre-stage card stops: the middle of the board. */
function centreBox(): Box {
  const vw = boardWidth(), vh = window.innerHeight;
  const w = Math.min(vw * 0.56, vh * 0.34, 260), h = w * CARD_H;
  return { x: (vw - w) / 2, y: (vh - h) / 2, w, h };
}

/** A centre-stage entrance on its own, not out of an update (debut.ts): from `from` (its own place, if left out) onto `el`. */
export function enterStage(el: HTMLElement | null, key: string, owner: PlayerId, stage: Stage, { from, faceDown = false }: { from?: Box; faceDown?: boolean } = {}) {
  const to = box(el);
  if (to) fly([{ from: from ?? to, to, key, hide: el, at: 0, stage: { ...stage, owner, faceDown, via: centreBox() } }]);
}

/**
 * Keeps a real card hidden while clones fly to it. A count in `data-flying`, with a CSS `!important` rule,
 * not an inline style: motion's layout projection rewrites inline `visibility` on `layoutId` cards (the hand),
 * and a card held by two flights (into the deck, then back) must stay hidden until the last one lands.
 */
export function hold(el: HTMLElement) {
  el.dataset.flying = String(Number(el.dataset.flying ?? 0) + 1);
}
export function release(el: HTMLElement) {
  const n = Number(el.dataset.flying ?? 1) - 1;
  if (n > 0) el.dataset.flying = String(n);
  else delete el.dataset.flying;
}

export interface FlightOpts {
  /** Skip this update's flights (another overlay deals these cards itself). */
  quiet?: boolean;
  /** A turn starts in this update: its draw waits this long (for the turn banner). */
  turnDrawAt?: number;
  /** The Trainer card shown on the field (`data-played`), not yet in the discard pile as far as the board goes. */
  played?: string | null;
  /** Everything in this update waits this long first (an Ability's spotlight plays before its cards move). */
  holdMs?: number;
  /**
   * A card that takes the centre-stage path (an ex coming into play); it doesn't wait for `holdMs`. `waits`: what brought
   * it is still being announced (Excited Dive): it sets off when that's cleared, however long that took.
   */
  stage?: (Stage & { waits?: boolean }) | null;
}

/**
 * @param events this update's events (to place cards that came from or went to hidden zones)
 * @param skip cards another animation already moves (Knock Out flights)
 */
export function useCardFlights(v: PlayerView, events: GameEvent[], skip: Set<string>, opts: FlightOpts = {}) {
  const prev = useRef<{ v: PlayerView; played: string | null; locs: Map<string, Loc>; boxes: Map<string, Box> } | null>(null);
  const { quiet = false, turnDrawAt = 0, played = null, holdMs = 0, stage = null } = opts;
  const waiting = useRef<Plan | null>(null);

  useLayoutEffect(() => {
    const before = prev.current;
    const locs = locate(v, played);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    // A new view, or the same one with the played Trainer leaving the field for the discard pile.
    if (before && (before.v !== v || before.played !== played) && before.v.you === v.you && !reduce && !quiet) {
      // Event-only flights (hidden cards) once per server update, not again for each Knock Out ghost step.
      const plans = plan(before, v, locs, before.v.version !== v.version ? events : [], skip, turnDrawAt, stage)
        .map((f) => (holdMs && !f.stage ? { ...f, at: f.at + holdMs, wait: true } : f));
      const late = stage?.waits ? plans.find((f) => f.stage) : undefined;
      if (late) {
        waiting.current = late;
        if (late.hide) hold(late.hide);
      }
      fly(plans.filter((f) => f !== late));
    }
    prev.current = { v, played, locs, boxes: measure() };
    // Motion's own layout animations (hand fanning out, bench reordering) settle after this; measure again then.
    const t = setTimeout(() => prev.current && prev.current.v === v && (prev.current.boxes = measure()), 700);
    return () => clearTimeout(t);
  }, [v, events, skip, quiet, turnDrawAt, played, holdMs, stage]);

  useLayoutEffect(() => {
    const f = waiting.current;
    if (!f || stage?.waits) return;
    waiting.current = null;
    // Unless the game has moved on meanwhile: then it's simply there.
    if (stage && stage.uid === f.stage?.uid) fly([{ ...f, to: box(f.hide ?? null) ?? f.to }]);
    if (f.hide) release(f.hide);
  }, [stage, v]);

  useLayoutEffect(() => {
    const re = () => prev.current && (prev.current.boxes = measure());
    window.addEventListener("resize", re);
    return () => window.removeEventListener("resize", re);
  }, []);
}

/**
 * When each event's cards take off (ms from the update; for a shuffle, when the deck's riffle starts), and when each
 * player's cards are all through. Most cards take off together. Some things happen in order, though: a hand shuffled
 * back into the deck goes in first, the deck is riffled, then the new hand comes out; and a new turn's draw waits for
 * the turn banner. Each player has their own order: when both shuffle their hand in (Judge), they do it side by side.
 */
export function timeline(events: GameEvent[], turnDrawAt = 0): { at: number[]; end: [number, number] } {
  const end: [number, number] = [0, 0];
  /** Cards that went into or came out of each deck since it was last shuffled. */
  const moved = [0, 0];
  const at = events.map((e) => {
    if (e.t === "turnStart") {
      end[0] = Math.max(end[0], turnDrawAt);
      end[1] = Math.max(end[1], turnDrawAt);
      return turnDrawAt;
    }
    if (!("player" in e)) return 0;
    const p = e.player, start = end[p];
    if (e.t === "swap" || e.t === "attach") moved[p]++; // an attach may come straight from the deck (Mega Symphonia)
    if (e.t === "move") {
      if (e.to.startsWith("deck") && e.from === "hand") {
        end[p] += legMs(e.cards.length);
        moved[p] = e.cards.length;
      } else if (e.to.startsWith("deck") || e.from.startsWith("deck")) moved[p] += e.cards.length;
    }
    if (e.t === "shuffle") {
      const riffle = Math.max(start, legMs(moved[p]));
      if (moved[p]) end[p] = riffle + SHUFFLE_MS;
      moved[p] = 0;
      return riffle;
    }
    return start;
  });
  return { at, end };
}

/**
 * How long the decks shuffled in this update keep the board (ms): until each riffle is through and the cards dealt
 * from that deck after it have landed. `riffleAt`: when each player's riffle starts (null: none).
 */
export function shuffleMs(events: GameEvent[], riffleAt: [number | null, number | null]): number {
  return Math.max(0, ...riffleAt.map((at, p) => {
    if (at === null) return 0;
    const last = events.findLastIndex((e) => e.t === "shuffle" && e.player === p);
    const dealt = events.slice(last + 1).reduce((n, e) => n + (e.t === "draw" && e.player === p ? e.cards.length : 0), 0);
    return at + SHUFFLE_MS + legMs(dealt);
  }));
}

function plan(
  before: { v: PlayerView; locs: Map<string, Loc>; boxes: Map<string, Box> },
  v: PlayerView, locs: Map<string, Loc>, events: GameEvent[], skip: Set<string>, turnDrawAt: number, stage: Stage | null,
): Plan[] {
  const me = v.you;
  const opp = (1 - me) as PlayerId;
  const old = before.boxes;
  const plans: Plan[] = [];
  const key = (u: string) => v.cards[u] ?? before.v.cards[u] ?? null;
  // The opponent's setup turning face up flips in place (MonSlot), it doesn't fly from their hand.
  const oppWasHidden = before.v.phase === "setup" && !before.v.players[opp].active;
  const prevMons = new Set(before.v.players.flatMap((pl) => [pl.active, ...pl.bench]).filter(Boolean).map((m) => m!.id));

  // Hints from the events: where a card came from (or went to) when that zone is hidden.
  const fromHint = new Map<string, Box | undefined>();
  const toHint = new Map<string, Box | undefined>();
  const fromPrize = new Set<string>();
  /** Cards that end up in a hand this view can't see (from the Trash, say). */
  const toHidden = new Map<string, PlayerId>();
  const deck = (p: PlayerId) => old.get(`deck:${p}`) ?? box(document.querySelector(`[data-deck="${p}"]`));
  // A hand this view can't see (the opponent's; a spectator: both) is a row of backs: cards drawn into it or
  // played from it fly face down (when hidden) to one card's place in its middle, sized like those backs (the deck
  // pile's width). The opponent's strip runs along the top edge, the backs peeking down out of it; a spectator's
  // player 1 has theirs along the bottom.
  const hidden = (p: PlayerId) => !v.players[p].hand;
  const hand = (p: PlayerId): Box | null => {
    const strip = old.get(`hand:${p}`) ?? box(document.querySelector(`[data-hand-anchor="${p}"]`));
    if (!strip) return null;
    const w = deck(p)?.w ?? 40, h = w * CARD_H;
    return { x: strip.x + strip.w / 2 - w / 2, y: p === me ? strip.y : strip.y - h / 2, w, h };
  };

  const { at: startAt, end } = timeline(events, turnDrawAt);
  const toDeckAt = new Map<string, number>();
  const drawAt = new Map<string, number>();
  events.forEach((e, ei) => {
    const start = startAt[ei];
    if (e.t === "prizeTaken" && e.slots) {
      e.slots.forEach((s, i) => {
        const from = old.get(`prize:${e.player}:${s}`);
        const u = e.cards?.[i];
        if (e.player === me && u && u !== "?") { fromHint.set(u, from); fromPrize.add(u); }
        else if (from && hidden(e.player)) {
          const to = hand(e.player);
          if (to) plans.push({ from, to, key: null, whose: e.player, at: i * STAGGER, wait: true, sfx: "prize", into: e.player });
        }
      });
    }
    if (e.t === "draw") {
      e.cards.forEach((u, i) => {
        const at = start + i * STAGGER;
        if (!hidden(e.player)) drawAt.set(u, at);
        else {
          const from = deck(e.player), to = hand(e.player);
          if (from && to) plans.push({ from, to, key: null, whose: e.player, at, sfx: "draw", into: e.player });
        }
      });
    }
    // A Pokémon in play switched for a card from the deck (or the Trash, which is in sight).
    if (e.t === "swap") {
      if (!before.locs.has(e.card)) fromHint.set(e.card, deck(e.player) ?? undefined);
      if (!locs.has(e.old)) toHint.set(e.old, deck(e.player) ?? undefined);
    }
    // A Prize card taken from its slot by a swap (the hand card goes to that slot).
    if (e.t === "prizeSwap") {
      const slot = old.get(`prize:${e.player}:${e.slot}`);
      if (e.player === me) { fromHint.set(e.taken, slot); toHint.set(e.card, slot); }
      else if (slot) {
        const at = hand(e.player);
        if (at) plans.push({ from: slot, to: at, key: e.takenKey, at: 0, wait: true, sfx: "prize" }, { from: at, to: slot, key: e.key, at: STAGGER, wait: true });
      }
    }
    if (e.t === "move") {
      const intoDeck = e.to.startsWith("deck");
      if (intoDeck && e.from === "hand") {
        // A hand going back into the deck: every card goes in, even one that comes straight back out.
        e.cards.forEach((u, i) => toDeckAt.set(u, start + i * STAGGER));
        if (hidden(e.player)) {
          const from = hand(e.player), to = deck(e.player);
          if (from && to) e.cards.forEach((_, i) => plans.push({ from, to, key: null, whose: e.player, at: start + i * STAGGER, wait: true, sfx: "deal", out: e.player }));
        }
      }
      e.cards.forEach((u) => {
        if (e.from.startsWith("deck")) fromHint.set(u, deck(e.player) ?? undefined);
        else if (e.from === "hand" && hidden(e.player)) fromHint.set(u, hand(e.player) ?? undefined);
        if (intoDeck) toHint.set(u, box(document.querySelector(`[data-deck="${e.player}"]`)) ?? undefined);
        else if (e.to === "hand" && hidden(e.player)) { toHint.set(u, hand(e.player) ?? undefined); toHidden.set(u, e.player); }
      });
    }
  });

  // A card that turns up from nowhere came out of a hidden hand, or else (yours) out of the deck.
  const unseen = (u: string) => (hidden(ownerOf(u)) ? hand(ownerOf(u)) : deck(ownerOf(u)));

  // Your hand, as a card-sized box in its middle (a card that left it before it was measured).
  const handStrip = (p: PlayerId): Box | undefined => {
    const strip = box(document.querySelector(`[data-hand-anchor="${p}"]`));
    const w = old.get(`deck:${p}`)?.w ?? 60;
    return strip ? { x: strip.x + strip.w / 2 - w / 2, y: strip.y, w, h: w * CARD_H } : undefined;
  };

  let n = 0; // cards taking off together, for the stagger
  const uids = new Set([...before.locs.keys(), ...locs.keys()]);
  for (const u of uids) {
    if (skip.has(u)) continue;
    if (oppWasHidden && ownerOf(u) === opp && !before.locs.has(u)) continue;
    const a = before.locs.get(u), b = locs.get(u);
    // An ex coming into play: from the hand (theirs: the strip along the top) to the centre, then onto the board.
    if (stage?.uid === u && b?.z === "mon" && locKey(a) !== locKey(b)) {
      const from = a?.z === "hand" ? old.get(`card:${u}`) ?? handStrip(me) : hand(ownerOf(u)) ?? undefined;
      const el = document.querySelector<HTMLElement>(`[data-mon="${b.id}"]`);
      const to = box(el);
      // The Pokémon stays hidden until the card lands on it (an evolution's old card would show through the backdrop).
      if (from && to) plans.push({ from, to, key: key(u), hide: el, at: 0, stage: { ...stage, owner: ownerOf(u), faceDown: !a, via: centreBox() } });
      continue;
    }
    if (locKey(a) === locKey(b)) {
      // In the hand before and after, but it went through the deck: into the deck, then dealt back out.
      if (a?.z === "hand" && toDeckAt.has(u)) {
        const hide = document.querySelector<HTMLElement>(`[data-card="${u}"]`);
        const to = handBox(hide);
        // No box from before (the hand wasn't measured as it stood): it leaves from where it is.
        const from = old.get(`card:${u}`) ?? box(hide), d = deck(me);
        if (from && d && to) {
          plans.push({ from, to: d, key: key(u), at: toDeckAt.get(u)!, wait: true, sfx: "deal", out: me });
          plans.push({ from: d, to, key: key(u), hide, at: drawAt.get(u) ?? end[me], sfx: "draw", into: me });
        }
      }
      continue;
    }
    // Your own Basic going to the Bench already slides there (shared layoutId with the hand card).
    if (a?.z === "hand" && b?.z === "mon" && b.id === u) {
      plans.push({ from: { x: 0, y: 0, w: 1, h: 1 }, to: { x: 0, y: 0, w: 1, h: 1 }, key: key(u), at: n++ * STAGGER, soundOnly: true, sfx: "place" });
      continue;
    }

    // Where from (old layout).
    let from: Box | undefined;
    if (!a) from = fromHint.get(u) ?? unseen(u) ?? undefined;
    else if (a.z === "hand") from = old.get(`card:${u}`) ?? (b?.z === "hand" ? undefined : handStrip(me));
    else if (a.z === "trash") from = old.get(`trash:${a.p}`);
    else if (a.z === "played") from = old.get(`played:${u}`);
    else if (a.z === "stadium") from = old.get(`stadium:${u}`);
    else {
      const m = old.get(`mon:${a.id}`);
      from = m && part(m, a);
    }
    if (!from) continue;

    // Where to (new layout).
    let to: Box | null | undefined;
    let hide: HTMLElement | null = null;
    let jolt = false;
    if (!b) to = toHint.get(u) ?? unseen(u);
    else if (b.z === "hand") {
      hide = document.querySelector<HTMLElement>(`[data-card="${u}"]`);
      to = handBox(hide);
    } else if (b.z === "trash") to = box(document.querySelector(`[data-trash="${b.p}"]`));
    else if (b.z === "played") {
      // Shown on the field once it lands there.
      hide = document.querySelector<HTMLElement>(`[data-played="${u}"]`);
      to = box(hide);
    } else if (b.z === "stadium") {
      // A Stadium stays in play on the middle line: shown once it lands there.
      hide = document.querySelector<HTMLElement>(`[data-stadium="${u}"]`);
      to = box(hide);
    }
    else if (b.part !== "stack") {
      // An Energy pip / Tool badge: hidden until the card lands on it, so it isn't there before the card is.
      hide = document.querySelector<HTMLElement>(b.part === "energy" ? `[data-energy="${u}"]` : `[data-tool="${u}"]`);
      const m = box(document.querySelector(`[data-mon="${b.id}"]`));
      to = box(hide) ?? (m && part(m, b));
    } else {
      const el = document.querySelector<HTMLElement>(`[data-mon="${b.id}"]`);
      to = box(el);
      if (!prevMons.has(b.id)) hide = el; // a new Pokémon: show it once its card lands
      else if (a?.z === "hand") {
        // An evolution: the new card shows once it's slammed down, not before.
        jolt = true;
        hide = el;
      }
    }
    if (!to) continue;
    // Timed by the events when it's part of a sequence; otherwise with the rest, staggered.
    const at = toDeckAt.get(u) ?? drawAt.get(u) ?? n++ * STAGGER;
    const sound: SfxName = fromPrize.has(u) ? "prize" : !b ? "deal" : b.z === "hand" ? "draw" : b.z === "trash" ? "discard" : b.z === "played" || b.z === "stadium" ? "play"
      : b.part === "energy" ? "attach" : b.part === "tool" ? "tool" : jolt ? "evolve" : "place";
    plans.push({ from, to, key: key(u), hide, at, wait: !!a, sfx: sound, ...(jolt ? { jolt } : {}),
      out: a?.z === "hand" ? me : undefined, into: b?.z === "hand" ? me : b ? undefined : toHidden.get(u) });
  }
  return plans;
}
