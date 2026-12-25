/**
 * The computer opponent. Every decision is searched the same way: guess the cards it can't see, play the
 * rest of the turn many times with a sensible random policy, judge the boards that come out, and take the
 * first move of the lines that did best. It knows no card by name, so it can play any deck in the pool.
 */
import { applyAction, legalActions, other, type Action, type GameState, type InPlay, type PlayerId, type Prompt } from "@/engine";
import type { EnergyType, PokemonData } from "@/data/card-data";
import { card, isBasicPokemon, isPokemon, prizeValue, printedDamage } from "@/engine/catalog";
import { cloneState } from "@/engine/clone";
import { cardOf, inPlay, topCard } from "@/engine/core";
import { attachedProvides, attacksOf, maxHp, scriptOf } from "@/engine/effects/query";
import { mulberry } from "@/engine/simulate";
import { power } from "./power";

export interface BotLimits {
  /** Stop after this many ms… */
  ms?: number;
  /** …or this many played-out turns, whichever comes first. */
  tries?: number;
}

/** How well the computer plays: how many turns it tries out before a move (scripts/arena.ts measures what that's worth). */
export const LEVELS = {
  easy: { tries: 5 },
  medium: { tries: 30 },
  hard: { ms: 900, tries: 900 },
} satisfies Record<string, BotLimits>;
export type BotLevel = keyof typeof LEVELS;

/** Who has to act now: a prompt's player, whoever hasn't set up, else the turn player. */
export function actorOf(s: GameState): PlayerId {
  if (s.pending.length) return s.pending[0].player;
  if (s.phase === "setup") return s.players[0].setupDone ? 1 : 0;
  return s.current;
}

// ------------------------------------------------------- hidden cards

function shuffle<T>(xs: T[], rnd: () => number): T[] {
  for (let i = xs.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [xs[i], xs[j]] = [xs[j], xs[i]];
  }
  return xs;
}

/**
 * The game as `me` could imagine it: everything they can't see dealt again at random. While an effect is
 * resolving, cards it already looked at must stay where they are, so only the order of the decks changes.
 */
export function imagine(s: GameState, me: PlayerId, rnd: () => number): GameState {
  const out = cloneState(s);
  out.rng = Math.floor(rnd() * 4294967296);
  const resolving = out.pending.length > 0 || out.frames.length > 0;
  for (const p of [0, 1] as PlayerId[]) {
    const pl = out.players[p];
    if (resolving) {
      shuffle(pl.deck, rnd);
      continue;
    }
    const up = new Set(pl.prizesUp ?? []);
    const hidden = [...pl.deck, ...pl.prizes.filter((u) => !up.has(u)), ...(p === me ? [] : pl.hand)];
    shuffle(hidden, rnd);
    pl.prizes = pl.prizes.map((u) => (up.has(u) ? u : hidden.pop()!));
    if (p !== me) pl.hand = pl.hand.map(() => hidden.pop()!);
    pl.deck = hidden;
  }
  return out;
}

// ------------------------------------------------------ judging a board

/** Energy units still missing to pay a cost: symbols no attached unit (or one of `more` cards) covers. */
function missing(s: GameState, m: InPlay, cost: readonly EnergyType[], more: string[] = []): number {
  const units = attachedProvides(s, m, [...m.energy, ...more]);
  // The pickiest units first, each to a symbol of its own type; what's left over pays for {C}.
  const typed = cost.filter((c) => c !== "Colorless"), plain = cost.length - typed.length;
  let spare = 0;
  for (const u of [...units].sort((a, b) => a.length - b.length)) {
    const i = typed.findIndex((c) => u.includes(c));
    if (i >= 0) typed.splice(i, 1);
    else spare++;
  }
  return typed.length + Math.max(0, plain - spare);
}
const READY = [1, 0.55, 0.25, 0.1];
const ready = (lacks: number) => READY[lacks] ?? 0.03;

/** Each of `p`'s own cards, by the English name of the Pokémon it evolves from. The deal never changes, so it's worked out once. */
const evolutions = new WeakMap<GameState["cards"], [Map<string, PokemonData[]>, Map<string, PokemonData[]>]>();
function evolvesInto(s: GameState, p: PlayerId, name: string): PokemonData[] {
  let all = evolutions.get(s.cards);
  if (!all) {
    evolutions.set(s.cards, all = [new Map(), new Map()]);
    const seen = new Set<string>();
    for (const { key, owner } of Object.values(s.cards)) {
      const c = card(key);
      if (!isPokemon(c) || !c.evolveFrom || seen.has(owner + key)) continue;
      seen.add(owner + key);
      all[owner].set(c.evolveFrom, [...(all[owner].get(c.evolveFrom) ?? []), c]);
    }
  }
  const next = all[p].get(name) ?? [];
  return next.flatMap((c) => [c, ...evolvesInto(s, p, c.nameEn)]);
}

/** An attack: what it's worth as the board stands, its cost, and the Energy still missing for it. */
interface Price { worth: number; needs: readonly EnergyType[]; lacks: number }
/** A Pokémon's own attacks, and those of the Pokémon it can still become. */
interface Outlook { mon: InPlay; attacks: (ReturnType<typeof power> & Price)[]; later: Price[] }
function outlook(s: GameState, p: PlayerId, mon: InPlay, me: PlayerId): Outlook {
  return {
    mon,
    attacks: attacksOf(s, mon).map((a) => ({ ...power(s, p, mon, a), needs: a.data.cost, lacks: missing(s, mon, a.data.cost) })),
    // Only what the bot may know: its own deck list.
    later: p !== me ? [] : evolvesInto(s, p, topCard(s, mon).nameEn).flatMap((c) => c.attacks.map((a, index) => ({
      worth: power(s, p, mon, { index, data: a, steps: scriptOf(c.key)?.attacks?.[index]?.steps ?? [{ op: "mainDamage", amount: printedDamage(a.damage) }], firstTurn: false }).worth,
      needs: a.cost, lacks: missing(s, mon, a.cost),
    }))),
  };
}

/** The most damage an attack of this Pokémon may do once it's paid for, less the further away that is. */
const strength = (o: Outlook) => o.attacks.reduce((n, a) => Math.max(n, Math.max(20, Math.min(a.worth, 350)) * ready(a.lacks)), 0);

/** Attached Energy units an attack has a use for, its own or one it gets by evolving; for a weak attack they count for less. */
const charged = (o: Outlook) => [...o.attacks, ...o.later].reduce((n, a) => Math.max(n, (a.needs.length - a.lacks) * (0.4 + 0.6 * Math.min(1, a.worth / 120))), 0);

/** The damage it could do to the other Active within `extra` more Energy. */
const reach = (o: Outlook, extra: number) => o.attacks.reduce((n, a) => (a.lacks <= extra ? Math.max(n, a.hit) : n), 0);

/** More than a card in hand is worth, or the bot would rather keep its Energy than attach it. */
const CHARGED = 20;

function side(s: GameState, p: PlayerId, field: Outlook[]): number {
  const pl = s.players[p];
  let v = 0;
  for (const o of field) {
    const m = o.mon;
    const c = topCard(s, m);
    const hp = maxHp(s, m);
    v += 14 + (m.stack.length - 1) * 16 + c.abilities.length * 8 + (m.tool ? 5 : 0);
    v += (hp - m.damage) * 0.06 + strength(o) * 0.28 + charged(o) * CHARGED;
    v -= (m.damage / hp) ** 1.4 * prizeValue(c) * 38;
  }
  v -= (pl.active?.conditions.length ?? 0) * 12;
  if (!pl.bench.length) v -= 70;
  return v;
}

/**
 * What the hand is good for next turn, on top of its size: an Energy someone still needs, a card that evolves a
 * Pokémon in play, a Supporter. Without it, any card found or thrown away would be as good as another.
 */
function handUse(s: GameState, me: PlayerId, field: Outlook[]): number {
  let energy = 0, evolve = 0, supporter = 0;
  for (const u of s.players[me].hand) {
    const c = cardOf(s, u);
    if (c.category === "Energy") {
      if (energy < 2 && field.some((o) => [...o.attacks, ...o.later].some((a) => a.lacks > 0 && missing(s, o.mon, a.needs, [u]) < a.lacks))) energy++;
    } else if (isPokemon(c)) {
      if (evolve < 2 && c.evolveFrom && field.some((o) => topCard(s, o.mon).nameEn === c.evolveFrom)) evolve++;
    } else if (c.trainerType === "Supporter") supporter++;
  }
  return Math.min(energy, 1) * 7 + Math.min(energy, 2) * 3 + evolve * 8 + (supporter ? 8 : 0);
}

/** How good the position is for `me`, as their turn has just ended. */
export function evaluate(s: GameState, me: PlayerId): number {
  if (s.phase === "finished") return s.winner === me ? 10_000 : s.winner === "draw" ? 0 : -10_000;
  const foe = other(me);
  const mine = s.players[me], theirs = s.players[foe];
  const ours = inPlay(mine).map((m) => outlook(s, me, m, me)), others = inPlay(theirs).map((m) => outlook(s, foe, m, me));
  let v = side(s, me, ours) - side(s, foe, others);
  // Prize cards count for more the closer the game is to its end.
  const taken = (n: number) => (6 - n) * 90 + (6 - n) ** 2 * 6;
  v += taken(mine.prizes.length) - taken(theirs.prizes.length);
  v += Math.min(mine.hand.length, 9) * 5 - Math.min(theirs.hand.length, 9) * 2.5 + handUse(s, me, ours);
  if (mine.deck.length < 10) v -= (10 - mine.deck.length) ** 2 * 3;

  // What their next attack would do to the Active, then what mine would do back.
  const active = mine.active, target = theirs.active;
  if (active && target) {
    const left = maxHp(s, active) - active.damage;
    const worth = prizeValue(topCard(s, active));
    const hit = Math.max(...others.map((o) => (o.mon === target ? reach(o, 1) : 0.6 * reach(o, 0))));
    if (hit >= left) v -= worth >= theirs.prizes.length ? 500 : worth * 50;
    else v -= (hit / left) * worth * 14;
    const back = reach(ours.find((o) => o.mon === active)!, 1);
    const need = maxHp(s, target) - target.damage;
    v += Math.min(1, back / need) * prizeValue(topCard(s, target)) * 22;
  }
  return v;
}

// ------------------------------------------------- playing a turn out

/** How likely the policy is to take an action, next to the others that are legal. */
function weight(s: GameState, p: PlayerId, a: Action): number {
  const pl = s.players[p];
  switch (a.type) {
    case "evolve": return 14;
    case "playBasic": return pl.bench.length < 2 ? 14 : pl.bench.length < 4 ? 6 : 2;
    case "useAbility": case "useHandAbility": return 10;
    case "useStadium": return 8;
    case "attachTool": return 5;
    case "attachEnergy": {
      const m = inPlay(pl).find((x) => x.id === a.target)!;
      const costs = [...attacksOf(s, m).map((x) => x.data.cost), ...evolvesInto(s, p, topCard(s, m).nameEn).flatMap((c) => c.attacks.map((x) => x.cost))];
      const lacks = Math.max(0, ...costs.map((c) => missing(s, m, c)));
      return !lacks ? 0.7 : m === pl.active ? 14 : 7;
    }
    case "playTrainer": return 7;
    case "retreat": return 1;
    case "attack": return 2.5;
    case "endTurn": return 0.25;
    case "discardFossil": return 0.05;
    default: return 1;
  }
}

function answerWeight(pr: Prompt | undefined, a: Extract<Action, { type: "resolvePrompt" }>): number {
  const c = a.choice;
  if (c.kind === "effectConfirm") return c.yes ? 4 : 1;
  if (c.kind === "keepHand") return c.keep ? 1 : 3;
  if ((c.kind === "effectChoose" || c.kind === "effectDistribute") && pr && "max" in pr) return c.picks.length === pr.max ? 6 : 0.5 + c.picks.length;
  if (c.kind === "effectNumber") return 1 + c.value / 10;
  return 1;
}

function policy(s: GameState, p: PlayerId, rnd: () => number): Action | undefined {
  const options = legalActions(s, p).filter((a) => a.type !== "concede");
  let total = 0;
  const w = options.map((a) => {
    const x = a.type === "resolvePrompt" ? answerWeight(s.pending.find((q) => q.id === a.promptId), a) : weight(s, p, a);
    total += x;
    return x;
  });
  let r = rnd() * total;
  for (let i = 0; i < options.length; i++) if ((r -= w[i]) <= 0) return options[i];
  return options[options.length - 1];
}

const MAX_STEPS = 70;
const ENDS = new Set<Action["type"]>(["attack", "endTurn", "setup"]);
/** After this many decisions in one turn the bot only attacks or ends it. */
const TURN_DECISIONS = 80;

/** The next step of a plan that can be taken now; steps that can't are passed over. A question the plan didn't foresee leaves it be. */
function planned(s: GameState, me: PlayerId, line: Action[], at: number): { s: GameState; action: Action; next: number } | null {
  const pr = s.pending[0];
  if (pr) {
    const a = line[at];
    if (a?.type !== "resolvePrompt" || a.choice.kind !== pr.kind) return null;
    const action = { ...a, promptId: pr.id };
    const r = applyAction(s, me, action);
    return r.ok ? { s: r.state, action, next: at + 1 } : null;
  }
  for (let i = at; i < line.length; i++) {
    const action = line[i];
    if (action.type === "resolvePrompt") continue;
    const r = applyAction(s, me, action);
    if (r.ok) return { s: r.state, action, next: i + 1 };
  }
  return null;
}

/** Plays on until the other player's own turn (or the end), by `line` as far as it goes, then by the policy. */
function playOut(from: GameState, me: PlayerId, line: Action[], rnd: () => number): { value: number; line: Action[] } {
  let s = from;
  const done: Action[] = [];
  let follow = 0;
  for (let i = 0; i < MAX_STEPS && s.phase !== "finished"; i++) {
    const who = actorOf(s);
    if (who !== me && !s.pending.length && s.phase === "playing") break;
    if (who === me && follow < line.length) {
      const step = planned(s, me, line, follow);
      if (step) {
        done.push(step.action);
        follow = step.next;
        s = step.s;
        continue;
      }
      if (!s.pending.length) follow = line.length;
    }
    const a = policy(s, who, rnd);
    if (!a) break; // an imagined opening hand without a Basic Pokémon
    const r = applyAction(s, who, a);
    if (!r.ok) break; // the policy only takes legal actions; judge the board as it is
    if (who === me) done.push(a);
    s = r.state;
  }
  return { value: evaluate(s, me), line: done };
}

// ---------------------------------------------------------- choosing

/** Two actions that come to the same thing (copies of one card) share this. */
function sameAs(s: GameState, a: Action): string {
  const field = new Set(s.players.flatMap((p) => inPlay(p).map((m) => m.id)));
  return JSON.stringify(a, (_, x) => (typeof x === "string" && !field.has(x) && s.cards[x] ? s.cards[x].key : x));
}

/** Setup lists one action per Active; the Bench is ours to add: everything, or only what gives up one Prize card. */
function setups(s: GameState, me: PlayerId, options: Action[]): Action[] {
  return options.flatMap((a): Action[] => {
    if (a.type !== "setup") return [a];
    const rest = s.players[me].hand.filter((u) => u !== a.active && isBasicPokemon(cardOf(s, u)));
    const small = rest.filter((u) => { const c = cardOf(s, u); return isPokemon(c) && prizeValue(c) === 1; });
    return [{ ...a, bench: rest.slice(0, 4) }, { ...a, bench: small.slice(0, 3) }];
  });
}

const TOP = 0.15;
/** How often a search step puts the move in front of the best plan so far, or varies the move's own best line; else it plays the turn anew. */
const PLAN_FIRST = 0.6, VARY = 0.24;

interface Arm { action: Action; values: number[]; best: { value: number; line: Action[] } | null }

/** A move is worth what its best lines come to: the later moves are ours to choose too, but one lucky draw shouldn't decide. */
function score(a: Arm): number {
  if (!a.values.length) return -Infinity;
  const top = [...a.values].sort((x, y) => y - x).slice(0, Math.ceil(a.values.length * TOP));
  return top.reduce((n, x) => n + x, 0) / top.length;
}

export class Bot {
  /** The rest of the best line found for the last decision: the next search starts from it. */
  private plan: Action[] = [];
  private rnd: () => number;
  /** Decisions taken this turn: some effects can be repeated for ever. */
  private busy = { turn: -1, n: 0 };
  constructor(readonly me: PlayerId, seed: number, private limits: BotLimits = { ms: 500 }) {
    this.rnd = mulberry(seed);
  }

  /** The action to take now. Only call it when it's this player's decision (actorOf). */
  choose(s: GameState): Action {
    const { me, rnd } = this;
    this.busy = s.turn === this.busy.turn ? { turn: s.turn, n: this.busy.n + 1 } : { turn: s.turn, n: 1 };
    const legal = legalActions(s, me).filter((a) => a.type !== "concede");
    const closing = this.busy.n > TURN_DECISIONS ? legal.filter((a) => a.type === "attack" || a.type === "endTurn") : [];
    const seen = new Set<string>();
    const arms: Arm[] = setups(s, me, closing.length ? closing : legal).filter((a) => {
      const k = sameAs(s, a);
      return !seen.has(k) && !!seen.add(k);
    }).map((action) => ({ action, values: [], best: null }));
    const prompt = s.pending.find((p) => p.player === me);
    // Nothing to weigh: which face-down Prize cards, who goes first (evolving earlier is worth it), extra cards.
    if (arms.length === 1 || prompt?.kind === "takePrize") return this.take(arms[0].action, []);
    if (prompt?.kind === "chooseFirst") return this.take({ type: "resolvePrompt", promptId: prompt.id, choice: { kind: "chooseFirst", goFirst: true } }, []);
    if (prompt?.kind === "mulliganDraw") return this.take({ type: "resolvePrompt", promptId: prompt.id, choice: { kind: "mulliganDraw", count: prompt.max } }, []);

    const { ms = Infinity, tries = Infinity } = this.limits;
    const end = performance.now() + ms;
    let best: { value: number; line: Action[] } | null = null;
    const run = (arm: Arm, line: Action[]) => {
      const r = playOut(imagine(s, me, rnd), me, line, rnd);
      arm.values.push(r.value);
      if (!arm.best || r.value > arm.best.value) arm.best = r;
      if (!best || r.value > best.value) best = r;
    };
    // "This first, then the best plan so far": a small gain (attaching an Energy) isn't lost in a random rest of the turn.
    const before = (arm: Arm): Action[] => [arm.action, ...(best && !ENDS.has(arm.action.type) ? best.line.filter((a) => sameAs(s, a) !== sameAs(s, arm.action)) : [])];
    const kept = this.plan.length ? arms.find((a) => sameAs(s, a.action) === sameAs(s, this.plan[0])) : undefined;
    let n = 0;
    if (kept) { run(kept, this.plan); n++; }
    for (; n < tries && (performance.now() < end || n < 1); n++) {
      const fresh = arms.filter((a) => !a.values.length);
      if (fresh.length) {
        const arm = fresh[Math.floor(rnd() * fresh.length)];
        run(arm, before(arm));
        continue;
      }
      // Mostly the most promising ones, now and then another.
      const scale = Math.max(40, Math.abs(score(arms[0])) * 0.1);
      let arm = arms[0], top = -Infinity;
      for (const a of arms) {
        const u = score(a) + scale * Math.sqrt((2 * Math.log(n + 1)) / a.values.length);
        if (u > top) { top = u; arm = a; }
      }
      // Vary its best line from some point on, or play it out anew.
      const known = arm.best!.line;
      const dice = rnd();
      run(arm, dice < PLAN_FIRST ? before(arm) : dice < PLAN_FIRST + VARY ? known.slice(0, 1 + Math.floor(rnd() * known.length)) : [arm.action]);
    }
    const pick = arms.reduce((a, b) => (score(b) > score(a) ? b : a));
    return this.take(pick.action, pick.best?.line.slice(1) ?? []);
  }

  private take(a: Action, plan: Action[]): Action {
    this.plan = plan;
    return a;
  }
}
