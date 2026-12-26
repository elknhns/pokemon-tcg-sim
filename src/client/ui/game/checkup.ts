/**
 * Pokémon Checkup as something to watch: what each Special Condition did between turns, one beat at a time.
 * The server sends it all in one update (often with the attack before it), and doesn't say which condition a
 * damage came from; the order does: poison, then burn with its coin, then sleep's coin, then paralysis wearing off.
 */
import type { LogEntry } from "@/client/net/room-client";
import type { GameEvent, InPlay, PlayerId, PlayerView, SpecialCondition } from "@/engine";

/** One condition acting on one Pokémon. Times are ms from the start of the checkup. */
export interface CheckBeat {
  mon: string;
  player: PlayerId;
  cond: SpecialCondition;
  at: number;
  ms: number;
  /** Its coin, if it flips one. */
  heads?: boolean;
  /** The Pokémon recovers from it at the end of this beat. */
  cured: boolean;
}
export interface CheckBatch {
  at: number;
  beats: CheckBeat[];
  /** Damage dealt during the checkup, and when each lands. */
  hits: { id: string; target: string; player: PlayerId; amount: number; at: number }[];
  /** Each Pokémon's conditions as the checkup starts (the view already has the cured ones gone). */
  before: Record<string, SpecialCondition[]>;
  ms: number;
}

/** Into a beat: when its damage lands, when its coin is thrown and lands, when a cure shows. */
export const BEAT_HIT = 360;
export const COIN_AT = 700;
export const COIN_FLIP = 600;
/** How long a damage number stays: gone by the next beat. */
export const HIT_SHOW = 700;
const CURE_PLAIN = 700;
export const cureAt = (b: CheckBeat) => b.at + (b.heads === undefined ? CURE_PLAIN : COIN_AT + COIN_FLIP + 60);
const beatMs = (heads: boolean | undefined, cured: boolean) => (heads === undefined ? (cured ? 1250 : 1100) : COIN_AT + COIN_FLIP + 750);
/** Damage from anything else at checkup (an Ability) shows after the conditions, this long. */
const OTHER_MS = 700;

type Coin = Extract<GameEvent, { t: "coin" }>;
/** Flipped by a condition at checkup: it plays on the Pokémon, not in the coin overlay. */
export const isCheckCoin = (e: GameEvent): e is Coin => e.t === "coin" && (e.reason === "burn" || e.reason === "sleep");
/** A coin flip the overlay in the middle of the screen shows. */
export const isToss = (e: GameEvent): e is Coin => e.t === "coin" && e.reason !== "firstPlayer" && !isCheckCoin(e);

const TURNED: SpecialCondition[] = ["Asleep", "Confused", "Paralyzed"]; // each replaces the others

const findIn = (v: PlayerView, id: string): InPlay | undefined => v.players.flatMap((p) => [p.active, ...p.bench]).find((m) => m?.id === id) ?? undefined;

export function checkupBatch(log: LogEntry[], version: number): CheckBatch | null {
  const here = log.filter((x) => x.v.version === version);
  const end = here.findIndex((x) => x.e.t === "turnEnd");
  if (end < 0) return null;
  const { v, prev } = here[end];
  let after = here.slice(end + 1).map((x) => x.e);
  const next = after.findIndex((e) => e.t === "turnStart");
  if (next >= 0) after = after.slice(0, next);

  /** The conditions Pokémon `id` had as its turn ended. */
  const startOf = (id: string): SpecialCondition[] => {
    const now = findIn(v, id);
    if (now) return [...after.flatMap((e) => (e.t === "condition" && e.removed && e.target === id ? [e.condition] : [])), ...now.conditions];
    // Knocked Out by this checkup: from the board before the update, plus what the attack did to it.
    let out = [...((prev && findIn(prev, id))?.conditions ?? [])];
    for (const { e } of here.slice(0, end)) {
      if (e.t !== "condition" || e.target !== id) continue;
      out = out.filter((c) => c !== e.condition && (e.removed || !TURNED.includes(c) || !TURNED.includes(e.condition)));
      if (!e.removed) out.push(e.condition);
    }
    return out;
  };

  const beats: CheckBeat[] = [];
  const hits: CheckBatch["hits"] = [];
  const before: CheckBatch["before"] = {};
  const other: number[] = [];
  const claimed = new Set<number>();
  for (const p of [0, 1] as PlayerId[]) {
    const fainted = after.flatMap((e) => (e.t === "ko" && e.player === p ? [e.pokemon] : [])).find((id) => startOf(id).length);
    const id = fainted ?? v.players[p].active?.id;
    if (!id) continue;
    const start = startOf(id);
    if (!start.length) continue;
    before[id] = start;
    const left = new Set(start);
    const mine: Omit<CheckBeat, "at" | "ms">[] = [];
    const dealt = new Map<number, number>(); // event → its beat
    const add = (cond: SpecialCondition, more: Partial<CheckBeat> = {}) => { left.delete(cond); return mine.push({ mon: id, player: p, cond, cured: false, ...more }) - 1; };
    after.forEach((e, i) => {
      if (e.t === "damage" && e.target === id && !e.source) {
        const coin = after[i + 1];
        const cond = coin && isCheckCoin(coin) && coin.reason === "burn" && coin.player === p ? "Burned" : "Poisoned";
        if (left.has(cond)) { dealt.set(i, add(cond)); claimed.add(i); }
      } else if (isCheckCoin(e) && e.player === p) {
        const burn = mine.find((b) => b.cond === "Burned");
        if (e.reason === "sleep") add("Asleep", { heads: e.heads });
        else if (burn) burn.heads = e.heads;
      } else if (e.t === "condition" && e.removed && e.target === id) {
        const b = mine.find((x) => x.cond === e.condition);
        if (b) b.cured = true;
        else if (left.has(e.condition)) add(e.condition, { cured: true });
      }
    });
    // These do nothing between turns, but the Pokémon still has them: they show too.
    for (const c of ["Paralyzed", "Confused"] as const) if (left.has(c)) add(c);
    // Both Active Pokémon are checked side by side, each at its own pace.
    let at = 0;
    const timed = mine.map((b) => { const ms = beatMs(b.heads, b.cured), x = { ...b, at, ms }; at += ms; return x; });
    beats.push(...timed);
    for (const [i, k] of dealt) hits.push({ id: `${version}-check-${i}`, target: id, player: p, amount: (after[i] as { amount: number }).amount, at: timed[k].at + BEAT_HIT });
  }
  after.forEach((e, i) => { if (e.t === "damage" && !claimed.has(i)) other.push(i); });
  const done = Math.max(0, ...beats.map((b) => b.at + b.ms));
  for (const i of other) { const e = after[i] as { target: string; amount: number }; hits.push({ id: `${version}-check-${i}`, target: e.target, player: v.you, amount: e.amount, at: done }); }
  return hits.length || beats.length ? { at: version, beats, hits, before, ms: done + (other.length ? OTHER_MS : 0) } : null;
}

/**
 * The coin `you` throw by hand (the first one, if there are two): that player's side of the checkup stops at
 * `from` until it's thrown, and goes on from there. The other side keeps its own pace.
 */
export function heldCoin(b: CheckBatch, you: PlayerId): { beat: number; from: number } | null {
  const beat = b.beats.findIndex((x) => x.player === you && x.heads !== undefined);
  return beat < 0 ? null : { beat, from: b.beats[beat].at + COIN_AT };
}

/** The turn's draw not made yet (it comes in the same update as the checkup): a held checkup shows this meanwhile. */
export function beforeDraw(v: PlayerView, events: GameEvent[]): PlayerView {
  const i = events.findIndex((e) => e.t === "turnStart");
  const drawn = events.slice(i < 0 ? events.length : i).flatMap((e) => (e.t === "draw" ? [e] : []));
  // Half a version back, so putting it right counts as an update (its cards fly: useCardFlights).
  return {
    ...v, version: v.version - 0.5,
    players: v.players.map((p, k) => {
      const cards = drawn.filter((e) => e.player === k).flatMap((e) => e.cards);
      return cards.length ? { ...p, hand: p.hand && p.hand.filter((u) => !cards.includes(u)), handCount: p.handCount - cards.length, deckCount: p.deckCount + cards.length } : p;
    }) as PlayerView["players"],
  };
}

/** How far each player's side of the checkup is (ms; -1: not started). */
export type CheckTime = [number, number];

/** `v` while the checkup plays: a condition stays on its Pokémon until it's seen to be cured. */
export function checkView(v: PlayerView, b: CheckBatch, t: CheckTime): PlayerView {
  const fix = (m: InPlay): InPlay => {
    const start = b.before[m.id];
    if (!start) return m;
    return { ...m, conditions: start.filter((c) => !b.beats.some((x) => x.mon === m.id && x.cond === c && x.cured && t[x.player] >= cureAt(x))) };
  };
  return { ...v, players: v.players.map((p) => ({ ...p, active: p.active && fix(p.active), bench: p.bench.map(fix) })) as PlayerView["players"] };
}

/** When something on `p`'s side changes during the checkup: a hit lands, its number goes, a condition is cured. */
export const checkMarks = (b: CheckBatch, p: PlayerId) => [...new Set([...b.hits.filter((h) => h.player === p).flatMap((h) => [h.at, h.at + HIT_SHOW]), ...b.beats.filter((x) => x.cured && x.player === p).map(cureAt)])].sort((x, y) => x - y);
