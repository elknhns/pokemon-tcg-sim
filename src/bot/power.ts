/**
 * What an attack is good for, read from what it does and not from the number printed on it: "30 damage for each of
 * your Benched Pokémon", "2 damage counters for each card in your hand" and "use one of their attacks" print none.
 * Rough on purpose, it's asked thousands of times a second. What only a coin or a choice can tell is guessed.
 */
import { card, isPokemon, printedDamage } from "@/engine/catalog";
import { attackAmount } from "@/engine/combat";
import { cardOf, topCard } from "@/engine/core";
import { evalAmount, evalCond, hangsOnChoice, hasMod, matchCard, monsIn, peekAmount, scriptOf, sourceMons, type AttackOption, type Env } from "@/engine/effects/query";
import type { Amount, CardSource, Cond, Filter, Source, Step } from "@/engine/effects/types";
import { other, type GameState, type InPlay, type PlayerId } from "@/engine";

interface Power {
  /** Damage to the opponent's Active, after Weakness and all that. */
  hit: number;
  /** What the attack does to anyone, before any of that. */
  worth: number;
}

/** The picks made earlier in an attack: out of what, and how many at most. */
type Picks = Record<string, { from: Source; max?: Amount }>;

function size(env: Env, picks: Picks, name: string): number {
  const p = picks[name];
  if (!p) return 1;
  const n = "pokemon" in p.from ? sourceMons(env, p.from).length
    : "zone" in p.from && !("evolutionOf" in p.from) ? evalAmount(env, { countCards: p.from as CardSource })
    // Energy to discard for damage: the Basic ones, or all.
    : "attachedTo" in p.from && typeof p.from.attachedTo === "string" ? monsIn(env.s, env.self, p.from.attachedTo, env.thisId).flatMap((m) => m.energy).filter((u) => !(p.from as { basic?: boolean }).basic || matchCard(env.s, u, { basicEnergy: true })).length
    : 1;
  return p.max === undefined ? n : Math.min(n, guess(env, picks, p.max));
}

function guess(env: Env, picks: Picks, a: Amount): number {
  if (typeof a === "number") return a;
  const g = (x: Amount) => guess(env, picks, x);
  if ("count" in a) return size(env, picks, a.count);
  if ("flipsUntilTails" in a) return 1;
  if ("heads" in a) return 0.5;
  if ("times" in a) return g(a.times[0]) * g(a.times[1]);
  if ("plus" in a) return a.plus.reduce<number>((n, x) => n + g(x), 0);
  if ("min" in a) return Math.min(...a.min.map(g));
  if ("minus" in a) return Math.max(0, g(a.minus[0]) - g(a.minus[1]));
  if ("ifThen" in a) return holds(env, a.ifThen) === null ? (g(a.then) + g(a.else)) / 2 : g(holds(env, a.ifThen) ? a.then : a.else);
  return peekAmount(env, a)?.n ?? 1;
}

/** Null: a coin or a choice still has to tell. */
function holds(env: Env, c: Cond): boolean | null {
  return hangsOnChoice(c) ? null : evalCond(env, c);
}

function walk(env: Env, mon: InPlay, steps: Step[], picks: Picks, deep: boolean, attack?: string): Power {
  const { s, self } = env;
  const sum: Power = { hit: 0, worth: 0 };
  const add = (x: Power, times = 1) => { sum.hit += x.hit * times; sum.worth += x.worth * times; };
  /** Is the opponent's Active (one of) what this variable can name? */
  const active = (v: string) => { const f = picks[v]?.from; return !!f && "pokemon" in f && (f.pokemon === "oppActive" || f.pokemon === "oppAll"); };
  const theirs = (v: string) => { const f = picks[v]?.from; return !!f && "pokemon" in f && f.pokemon.startsWith("opp"); };
  const target = s.players[other(self)].active;
  for (const x of steps) {
    if (x.op === "select" && "pokemon" in x.from && !x.from.filter && env.known) {
      if (x.from.pokemon === "this") env.known[x.as] = mon;
      else if (x.from.pokemon === "oppActive" && target) env.known[x.as] = target;
    }
    if (x.op === "select" || x.op === "choose") picks[x.as] = { from: x.from, ...(x.op === "choose" ? { max: x.max } : {}) };
    else if (x.op === "forEach") {
      picks[x.as] = picks[x.in.var];
      const each = walk(env, mon, x.do, { ...picks, [x.as]: { ...picks[x.in.var], max: 1 } }, deep, attack);
      add({ hit: each.hit, worth: each.worth * size(env, picks, x.in.var) });
    } else if (x.op === "mainDamage") {
      const n = guess(env, picks, x.amount);
      const onActive = !x.target || active(x.target.var);
      add({ worth: n, hit: !onActive || !target || n <= 0 ? 0 : attackAmount(s, self, mon, target, n, !!x.ignoreDefenderEffects, { ...x, attack }).amount });
    } else if (x.op === "benchDamage") {
      if (x.targets === "oppBench") add({ hit: 0, worth: guess(env, picks, x.amount) * s.players[other(self)].bench.length });
      else if (x.targets !== "myBench" && theirs(x.targets.var)) add({ hit: 0, worth: guess(env, picks, x.amount) * size(env, picks, x.targets.var) });
    } else if (x.op === "placeCounters" && x.target !== "this" && theirs(x.target.var)) {
      const n = guess(env, picks, x.n) * 10;
      add({ hit: active(x.target.var) ? n : 0, worth: n * size(env, picks, x.target.var) });
    } else if (x.op === "if") {
      const yes = holds(env, x.cond);
      if (yes !== false) {
        if (yes && x.then.some((y) => y.op === "stop")) return sum;
        add(walk(env, mon, x.then, picks, deep, attack), yes ? 1 : 0.5);
      } else if (x.else) add(walk(env, mon, x.else, picks, deep, attack));
    } else if (x.op === "may" && x.then) add(walk(env, mon, x.then, picks, deep, attack), 0.5);
    else if (x.op === "useAttackOf" && deep) add(borrowed(env, mon, picks[x.from.var]?.from, x.filter));
  }
  return sum;
}

/** The best attack printed on this card, as if `mon` used it. */
function bestOf(env: Env, mon: InPlay, key: string): Power {
  const c = card(key), script = scriptOf(key)?.attacks;
  let best: Power = { hit: 0, worth: 0 };
  if (isPokemon(c)) c.attacks.forEach((a, i) => {
    const x = walk(env, mon, script?.[i]?.steps ?? [{ op: "mainDamage", amount: printedDamage(a.damage) }], {}, false);
    if (x.worth > best.worth) best = x;
  });
  return best;
}

/** "Choose 1 of their attacks and use it": the best one on offer, or for a card off the deck what the deck has on average. */
function borrowed(env: Env, mon: InPlay, from: Source | undefined, filter: Filter | undefined): Power {
  const { s, self } = env;
  if (from && "pokemon" in from) {
    return sourceMons(env, from).map((m) => bestOf(env, mon, topCard(s, m).key)).reduce((b, x) => (x.worth > b.worth ? x : b), { hit: 0, worth: 0 });
  }
  const deck = s.players[self].deck, seen = new Map<string, Power>(), total: Power = { hit: 0, worth: 0 };
  for (const u of deck) {
    const { key } = s.cards[u];
    let x = seen.get(key);
    if (!x) seen.set(key, x = isPokemon(cardOf(s, u)) && (!filter || matchCard(s, u, filter)) ? bestOf(env, mon, key) : { hit: 0, worth: 0 });
    total.hit += x.hit / deck.length;
    total.worth += x.worth / deck.length;
  }
  return total;
}

/** What this attack would do as the board stands, its cost aside. */
export function power(s: GameState, p: PlayerId, mon: InPlay, a: AttackOption): Power {
  const env: Env = { s, self: p, thisId: mon.id, attackIndex: a.index, known: {} };
  const { hit, worth } = walk(env, mon, a.steps, {}, true, a.data.name);
  const times = hasMod(s, mon, "attackTwice") ? 2 : 1;
  return { hit: hit * times, worth: worth * times };
}
