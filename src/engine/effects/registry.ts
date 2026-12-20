/**
 * Registry of the effect DSL's primitives (DESIGN-card-platform §13.5, C1).
 *
 * Every primitive — each Step op, Amount, Cond, Modifier and TimedEffect
 * kind — is registered here with:
 * - `schema`: the JSON Schema of its script shape. Together they make
 *   `cardScriptSchema()`, which an LLM drafting card scripts is given and
 *   which every draft is validated against (`validateScript`).
 * - `describe()`: renders the script back into English card-like text, for
 *   the L2 check "does the script say what the card says?" (`describeScript`).
 * - `example`: one valid use, so tests can exercise every primitive.
 *
 * The registries are typed as complete maps over the DSL unions, so adding a
 * primitive to types.ts without registering it here is a compile error.
 * Execution stays in interpreter.ts / query.ts (an exhaustive switch there).
 */

import type { EnergyType } from "@/data/card-data";
import type { SpecialCondition } from "../types";
import { SCRIPTS } from "./cards";
import { anyOf, arr, bool, int, lit, obj, oneOfValues, ref, str, validate, type JsonSchema } from "./schema";
import type {
  AbilityDef, Amount, CardScript, Cond, Filter, Modifier, PokemonScope, Source, Step, TimedEffect, TriggerEvent,
} from "./types";

// ------------------------------------------------------------- describer

/** What a primitive's describe() can use to render its parts. */
export interface Describer {
  amount(a: Amount): string;
  cond(c: Cond): string;
  steps(steps: Step[]): string;
  /** Noun phrase for cards/Pokémon matching a filter ("Basic Fire Pokémon"). */
  filter(f: Filter | undefined, noun?: string): string;
  source(src: Source): string;
  /** "this Pokémon", or what a variable holds ("the chosen Pokémon"). */
  ref(r: "this" | { var: string }): string;
  /** Remember what a variable holds, for later references to it. */
  bind(name: string, noun: string): void;
}

export interface Primitive<T> {
  schema: JsonSchema;
  describe(x: T, d: Describer): string;
  example: T;
}

const ENERGY_TYPES: EnergyType[] = ["Grass", "Fire", "Water", "Lightning", "Psychic", "Fighting", "Darkness", "Metal", "Dragon", "Colorless"];
const CONDITIONS: SpecialCondition[] = ["Asleep", "Burned", "Confused", "Paralyzed", "Poisoned"];
const SCOPES: PokemonScope[] = ["this", "myActive", "myBench", "myAll", "oppActive", "oppBench", "oppAll", "all"];

const SCOPE_TEXT: Record<PokemonScope, string> = {
  this: "this Pokémon", myActive: "your Active Pokémon", myBench: "your Benched Pokémon", myAll: "your Pokémon",
  oppActive: "your opponent's Active Pokémon", oppBench: "your opponent's Benched Pokémon", oppAll: "your opponent's Pokémon", all: "Pokémon in play (yours or your opponent's)",
};

const whose = (who: "self" | "opp" | undefined) => (who === "opp" ? "your opponent's" : "your");

/** "exactly 6" / "4 or fewer" / "at least 2" / "fewer than 3", joined. */
function cmpText(o: { eq?: number; lte?: number; gte?: number; lt?: number }): string {
  const parts: string[] = [];
  if (o.eq !== undefined) parts.push(`exactly ${o.eq}`);
  if (o.gte !== undefined) parts.push(`at least ${o.gte}`);
  if (o.lte !== undefined) parts.push(`${o.lte} or fewer`);
  if (o.lt !== undefined) parts.push(`fewer than ${o.lt}`);
  return parts.join(" and ") || "any number of";
}

function countText(min: number, max: string): string {
  if (max === String(min)) return max;
  if (/^\d+$/.test(max) && Number(max) >= 60) return min === 0 ? "any number of" : `${min} or more`;
  const m = max.includes(" ") ? `(${max})` : max;
  if (min === 0) return `up to ${m}`;
  return `${min} to ${m}`;
}

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const sentence = (t: string) => (/[.!?]\)?$/.test(t) ? t : `${t}.`);
/** "1 card" / "3 cards" (amount text). */
const cards = (n: string) => (n === "1" ? "1 card" : `${n} cards`);
/** "Choose 1 of your Benched Pokémon" reads better than "Choose 1 your Benched Pokémon". */
const ofScope = (src: string) => (/^your /.test(src) ? `of ${src}` : src);

// ---------------------------------------------------------- shared schemas

const VAR = obj({ var: str }, "A variable set by an earlier choose/select/flip step.");
const MON_REF = anyOf(lit("this"), VAR);
const CMP = { "eq?": int, "lte?": int, "gte?": int, "lt?": int };

const SHARED_DEFS: Record<string, JsonSchema> = {
  EnergyType: oneOfValues(ENERGY_TYPES),
  Who: oneOfValues(["self", "opp"]),
  PokemonScope: oneOfValues(SCOPES),
  SpecialCondition: oneOfValues(CONDITIONS),
  Var: VAR,
  Filter: obj({
    "category?": oneOfValues(["Pokemon", "Trainer", "Energy"]),
    "stage?": oneOfValues(["Basic", "Stage1", "Stage2", "Evolution"]),
    "type?": ref("EnergyType"),
    "maxHp?": int,
    "retreat?": int,
    "ruleBox?": bool,
    "ex?": bool,
    "mega?": bool,
    "trainerType?": oneOfValues(["Item", "Supporter", "Tool", "Stadium"]),
    "basicEnergy?": anyOf(bool, ref("EnergyType")),
    "anyOf?": arr(ref("Filter")),
    "notKey?": str,
    "hasEnergy?": anyOf(bool, ref("EnergyType")),
    "damaged?": bool,
    "name?": anyOf(str, arr(str)),
    "nameHas?": str,
    "tag?": oneOfValues(["Tera", "Ancient", "Future", "V"]),
    "condition?": anyOf(lit(true), ref("SpecialCondition")),
    "hasTool?": anyOf(bool, str),
    "hasAbility?": bool,
    "notName?": str,
    "evolvedThisTurn?": anyOf(lit(true), str),
    "counters?": int,
    "remainingHpLte?": int,
    "specialEnergy?": anyOf(bool, str),
    "enteredThisTurn?": bool,
    "minEnergy?": int,
    "hasBasicEnergy?": bool,
    "notTag?": oneOfValues(["Tera", "Ancient", "Future", "V"]),
    "abilityName?": str,
    "selfKOAbility?": bool,
    "notAbilityName?": str,
    "notNameHas?": str,
    "notType?": ref("EnergyType"),
    "attackName?": str,
    "resistance?": ref("EnergyType"),
    "aceSpec?": bool,
    "active?": bool,
    "maxEnergy?": int,
    "healedThisTurn?": lit(true),
    "freeToPlay?": lit(true),
    "namedLikeOpp?": lit(true),
  }, "Predicate over a card, or over a Pokémon in play (its top card). All given fields must match."),
  CardSource: obj({
    zone: oneOfValues(["hand", "deck", "discard", "deckTop", "deckBottom"]),
    "who?": ref("Who"),
    "filter?": ref("Filter"),
    "count?": ref("Amount"),
    "typeOfThisEnergy?": lit(true),
  }, "Cards in a zone. deckTop / deckBottom = the top / bottom `count` cards of the deck."),
  PokemonSource: obj({ pokemon: ref("PokemonScope"), "filter?": ref("Filter"), "exclude?": str, "notThis?": lit(true), "leastHp?": lit(true) }, "Pokémon in play. exclude = not the Pokémon in that variable (\"another of your Pokémon\")."),
  Source: anyOf(
    ref("CardSource"),
    ref("PokemonSource"),
    obj({ attachedTo: anyOf(ref("PokemonScope"), VAR), "energy?": ref("EnergyType"), "special?": bool, "basic?": bool, "tools?": anyOf(lit(true), lit("also")), "notThis?": lit(true) },
      "Cards attached to Pokémon: Energy (of a type; special = only Special Energy; basic = only Basic Energy), or with tools: true the Pokémon Tools, tools: \"also\" = Tools and the Energy that matches."),
    obj({ evolutionOf: MON_REF, zone: oneOfValues(["deck", "hand"]), "filter?": ref("Filter") }, "Cards in your deck / hand that evolve from that Pokémon."),
    obj({ rareCandyBasic: lit(true) }),
    obj({ rareCandyStage2For: str }),
    obj({ var: str, "filter?": ref("Filter") }),
  ),
};

// ------------------------------------------------------------------ amounts

type Tagged<U, K extends PropertyKey> = Extract<U, Record<K, unknown>>;
type AmountTag =
  | "count" | "min" | "benchSpace" | "num" | "counters" | "times" | "plus" | "countPokemon" | "countEnergy"
  | "prizesTaken" | "flipsUntilTails" | "heads" | "ifThen" | "retreatCost" | "minus"
  | "handSize" | "countCards" | "countCounters" | "energyTypes" | "dealt" | "damagedLastTurn"
  | "prizesTakenLastTurn" | "pokemonTypes" | "hpOf";
type CondTag =
  | "all" | "not" | "prizesLeft" | "benchCount" | "handCount" | "has" | "deckCount" | "inPlay" | "thisIs"
  | "thisMatches" | "thisMovedToActiveTurn" | "thisExtraEnergy" | "koDuringOpponentsLastTurn" | "varNotEmpty"
  | "heads" | "canRareCandy" | "stadiumInPlay" | "myFirstTurn" | "goingSecond" | "playedThisTurn" | "prizesCompare" | "isActive" | "varMatches"
  | "compare" | "usedLastTurn" | "playedMatching" | "stadiumIs" | "attackKO"
  | "weakToOppActive" | "faceDownPrizes";

// Compile-time completeness: every object Amount/Cond must carry one of the tags above.
type Uncovered<U, T extends PropertyKey> = Exclude<U, { [K in T]: Record<K, unknown> }[T]>;
const amountsCovered: [Uncovered<Exclude<Amount, number>, AmountTag>] extends [never] ? true : never = true;
const condsCovered: [Uncovered<Cond, CondTag>] extends [never] ? true : never = true;
void amountsCovered;
void condsCovered;

export const AMOUNTS: { [K in AmountTag]: Primitive<Tagged<Amount, K>> } = {
  count: { schema: obj({ count: str, "filter?": ref("Filter") }), describe: (a, d) => `the number of ${a.filter ? `${d.filter(a.filter)} among ` : ""}${d.ref({ var: a.count })}`, example: { count: "d" } },
  min: {
    schema: obj({ min: arr(ref("Amount")) }),
    describe: (a, d) => `the smallest of ${a.min.map((x) => d.amount(x)).join(" and ")}`,
    example: { min: [2, { benchSpace: "self" }] },
  },
  benchSpace: { schema: obj({ benchSpace: ref("Who") }), describe: (a) => `the open spaces on ${whose(a.benchSpace)} Bench`, example: { benchSpace: "self" } },
  num: { schema: obj({ num: str }), describe: () => "the chosen number", example: { num: "n" } },
  counters: { schema: obj({ counters: str }), describe: (a, d) => `the number of damage counters on ${d.ref({ var: a.counters })}`, example: { counters: "from" } },
  times: {
    schema: obj({ times: arr(ref("Amount")) }, "Product of exactly 2 amounts."),
    describe: (a, d) => a.times.map((x) => (typeof x === "object" && "plus" in x ? `(${d.amount(x)})` : d.amount(x))).join(" × "),
    example: { times: [50, { countEnergy: "myAll", energy: "Psychic" }] },
  },
  plus: { schema: obj({ plus: arr(ref("Amount")) }), describe: (a, d) => a.plus.map((x) => d.amount(x)).join(" + "), example: { plus: [30, 90] } },
  minus: {
    schema: obj({ minus: arr(ref("Amount")) }, "Exactly 2 amounts: the first minus the second, never below 0."),
    describe: (a, d) => `${d.amount(a.minus[0])} minus ${d.amount(a.minus[1])}`,
    example: { minus: [{ count: "hand" }, 3] },
  },
  countPokemon: {
    schema: obj({ countPokemon: ref("PokemonScope"), "filter?": ref("Filter") }),
    describe: (a, d) => `the number of ${a.filter ? `${d.filter(a.filter)} among ` : ""}${SCOPE_TEXT[a.countPokemon]}`,
    example: { countPokemon: "myBench" },
  },
  countEnergy: {
    schema: obj({ countEnergy: ref("PokemonScope"), "energy?": anyOf(ref("EnergyType"), arr(ref("EnergyType"))), "filter?": ref("Filter") }, "A list of types = Energy of any of them (one that provides several counts once)."),
    describe: (a, d) => `the number of ${a.energy ? `${[a.energy].flat().join(" and ")} ` : ""}Energy attached to ${a.filter ? `${d.filter(a.filter, "Pokémon")} among ` : ""}${SCOPE_TEXT[a.countEnergy]}`,
    example: { countEnergy: "myAll", energy: "Psychic" },
  },
  retreatCost: {
    schema: obj({ retreatCost: ref("PokemonScope") }, "The current Retreat Cost (number of Energy) of the first Pokémon in scope, after effects."),
    describe: (a) => `the number of Energy in ${SCOPE_TEXT[a.retreatCost]}'s Retreat Cost`,
    example: { retreatCost: "oppActive" },
  },
  prizesTaken: {
    schema: obj({ prizesTaken: ref("Who") }),
    describe: (a) => `the number of Prize cards ${a.prizesTaken === "opp" ? "your opponent has" : "you have"} taken`,
    example: { prizesTaken: "opp" },
  },
  flipsUntilTails: {
    schema: obj({ flipsUntilTails: lit(true) }, "Flips right when evaluated. Prefer a flip step with untilTails + { heads }."),
    describe: () => "the number of heads (flip a coin until you get tails)",
    example: { flipsUntilTails: true },
  },
  heads: { schema: obj({ heads: str }, "Heads counted by a flip step."), describe: () => "the number of heads", example: { heads: "c" } },
  ifThen: {
    schema: obj({ ifThen: ref("Cond"), then: ref("Amount"), else: ref("Amount") }),
    describe: (a, d) => `${d.amount(a.then)} if ${d.cond(a.ifThen)}, otherwise ${d.amount(a.else)}`,
    example: { ifThen: { prizesLeft: "self", eq: 6 }, then: 8, else: 6 },
  },
  handSize: { schema: obj({ handSize: ref("Who") }), describe: (a) => `the number of cards in ${whose(a.handSize)} hand`, example: { handSize: "opp" } },
  countCards: {
    schema: obj({ countCards: ref("CardSource") }),
    describe: (a, d) => `the number of ${d.source(a.countCards)}`,
    example: { countCards: { zone: "discard", filter: { name: "Kofu" } } },
  },
  countCounters: {
    schema: obj({ countCounters: ref("PokemonScope"), "filter?": ref("Filter") }, "Damage counters on all those Pokémon together."),
    describe: (a, d) => `the number of damage counters on ${a.filter ? `${d.filter(a.filter, "Pokémon")} among ` : "all of "}${SCOPE_TEXT[a.countCounters]}`,
    example: { countCounters: "myBench" },
  },
  energyTypes: { schema: obj({ energyTypes: ref("PokemonScope") }), describe: (a) => `the number of types of Basic Energy attached to ${SCOPE_TEXT[a.energyTypes]}`, example: { energyTypes: "myAll" } },
  dealt: { schema: obj({ dealt: lit(true) }, "The damage the last mainDamage of this attack did."), describe: () => "the amount of damage you did to your opponent's Active Pokémon", example: { dealt: true } },
  damagedLastTurn: {
    schema: obj({ damagedLastTurn: lit(true) }), describe: () => "the damage done to this Pokémon by attacks during your opponent's last turn", example: { damagedLastTurn: true },
  },
  prizesTakenLastTurn: {
    schema: obj({ prizesTakenLastTurn: ref("Who") }), describe: (a) => `the number of Prize cards ${a.prizesTakenLastTurn === "opp" ? "your opponent" : "you"} took during ${a.prizesTakenLastTurn === "opp" ? "their" : "your"} last turn`, example: { prizesTakenLastTurn: "opp" },
  },
  pokemonTypes: { schema: obj({ pokemonTypes: str }, "Of the cards in that variable."), describe: (a, d) => `the number of different types of Pokémon among ${d.ref({ var: a.pokemonTypes })}`, example: { pokemonTypes: "cs" } },
  hpOf: { schema: obj({ hpOf: str }, "Printed HP of the Pokémon card in that variable."), describe: (a, d) => `the HP of ${d.ref({ var: a.hpOf })}`, example: { hpOf: "c" } },
};

// --------------------------------------------------------------- conditions

export const CONDS: { [K in CondTag]: Primitive<Tagged<Cond, K>> } = {
  all: { schema: obj({ all: arr(ref("Cond")) }), describe: (c, d) => c.all.map((x) => d.cond(x)).join(" and "), example: { all: [{ thisIs: "active" }, { deckCount: "self", gte: 1 }] } },
  not: { schema: obj({ not: ref("Cond") }), describe: (c, d) => `not (${d.cond(c.not)})`, example: { not: { thisIs: "active" } } },
  prizesLeft: {
    schema: obj({ prizesLeft: ref("Who"), "eq?": int, "lte?": int }),
    describe: (c) => `${c.prizesLeft === "opp" ? "your opponent has" : "you have"} ${cmpText(c)} Prize cards remaining`,
    example: { prizesLeft: "opp", lte: 3 },
  },
  benchCount: {
    schema: obj({ benchCount: ref("Who"), "lte?": int, "gte?": int }),
    describe: (c) => `${c.benchCount === "opp" ? "your opponent has" : "you have"} ${cmpText(c)} Benched Pokémon`,
    example: { benchCount: "self", lte: 4 },
  },
  handCount: {
    schema: obj({ handCount: ref("Who"), ...CMP }, "Hand size, not counting the Trainer being played."),
    describe: (c) => `${c.handCount === "opp" ? "your opponent has" : "you have"} ${cmpText(c)} other cards in hand`,
    example: { handCount: "self", gte: 2 },
  },
  has: {
    schema: obj({ has: anyOf(ref("CardSource"), ref("PokemonSource")), "gte?": int }),
    describe: (c, d) => `there ${(c.gte ?? 1) === 1 ? "is at least 1" : `are at least ${c.gte}`} ${ofScope(d.source(c.has))}`,
    example: { has: { pokemon: "oppBench" } },
  },
  deckCount: { schema: obj({ deckCount: ref("Who"), gte: int }), describe: (c) => `${whose(c.deckCount)} deck has at least ${cards(String(c.gte))}`, example: { deckCount: "self", gte: 1 } },
  inPlay: {
    schema: obj({ inPlay: ref("Who"), filter: ref("Filter") }),
    describe: (c, d) => `${c.inPlay === "opp" ? "your opponent has" : "you have"} ${d.filter(c.filter, "Pokémon")} in play`,
    example: { inPlay: "self", filter: { type: "Fire", mega: true, ex: true } },
  },
  thisIs: { schema: obj({ thisIs: lit("active") }), describe: () => "this Pokémon is in the Active Spot", example: { thisIs: "active" } },
  thisMatches: {
    schema: obj({ thisMatches: ref("Filter") }),
    describe: (c, d) => {
      const f = d.filter(c.thisMatches, "Pokémon");
      // "Pokémon with no Energy attached" → "this Pokémon has no Energy attached".
      if (f.startsWith("Pokémon ")) return `this Pokémon ${f.slice(8).replace(/^with /, "has ").replace(/^that /, "")}`;
      return `this Pokémon is ${f}`;
    }, example: { thisMatches: { damaged: true } } },
  thisMovedToActiveTurn: {
    schema: obj({ thisMovedToActiveTurn: lit(true) }),
    describe: () => "this Pokémon moved from your Bench to the Active Spot this turn",
    example: { thisMovedToActiveTurn: true },
  },
  thisExtraEnergy: {
    schema: obj({ thisExtraEnergy: int }),
    describe: (c) => `this Pokémon has at least ${c.thisExtraEnergy} more Energy attached than this attack's cost`,
    example: { thisExtraEnergy: 2 },
  },
  koDuringOpponentsLastTurn: {
    schema: obj({ koDuringOpponentsLastTurn: anyOf(lit(true), lit("any")), "filter?": ref("Filter") }, "true = \"Knocked Out by damage from an attack\"; \"any\" = \"Knocked Out\" with no cause named."),
    describe: (c, d) => `any of your ${d.filter(c.filter, "Pokémon")} were Knocked Out${c.koDuringOpponentsLastTurn === "any" ? "" : " by damage from an attack"} during your opponent's last turn`,
    example: { koDuringOpponentsLastTurn: true },
  },
  varNotEmpty: { schema: obj({ varNotEmpty: str }), describe: (c, d) => `there is at least 1 of ${d.ref({ var: c.varNotEmpty })}`, example: { varNotEmpty: "e" } },
  heads: {
    schema: obj({ heads: str, ...CMP }, "Heads from a flip step. One coin: heads = { gte: 1 }, tails = { eq: 0 }."),
    describe: (c) => {
      const only = (k: string) => Object.keys(c).filter((x) => x !== "heads").join() === k;
      if (only("gte") && c.gte === 1) return "heads";
      if (only("eq") && c.eq === 0) return "tails";
      return `the number of heads is ${cmpText(c)}`;
    },
    example: { heads: "c", gte: 1 },
  },
  canRareCandy: { schema: obj({ canRareCandy: lit(true) }), describe: () => "you can evolve a Basic Pokémon with Rare Candy", example: { canRareCandy: true } },
  stadiumInPlay: {
    schema: obj({ stadiumInPlay: anyOf(lit(true), ref("Who")) }),
    describe: (c) => (c.stadiumInPlay === true ? "a Stadium is in play" : `a Stadium ${c.stadiumInPlay === "opp" ? "your opponent" : "you"} played is in play`),
    example: { stadiumInPlay: true },
  },
  prizesCompare: {
    schema: obj({ prizesCompare: oneOfValues(["more", "fewer", "same"]) }, "Your Prize cards remaining vs your opponent's: more = you have more remaining."),
    describe: (c) => (c.prizesCompare === "same" ? "you have the same number of Prize cards remaining as your opponent" : `you have ${c.prizesCompare} Prize cards remaining than your opponent`),
    example: { prizesCompare: "more" },
  },
  myFirstTurn: { schema: obj({ myFirstTurn: lit(true) }), describe: () => "it is your first turn", example: { myFirstTurn: true } },
  isActive: { schema: obj({ isActive: str }, "The Pokémon in this variable is in the Active Spot."), describe: (c, d) => `${d.ref({ var: c.isActive })} is in the Active Spot`, example: { isActive: "t" } },
  varMatches: {
    schema: obj({ varMatches: str, filter: ref("Filter") }, "The (first) Pokémon or card in this variable matches the filter."),
    describe: (c, d) => `${d.ref({ var: c.varMatches })} is ${d.filter(c.filter, "Pokémon")}`,
    example: { varMatches: "t", filter: { stage: "Evolution" } },
  },
  goingSecond: { schema: obj({ goingSecond: lit(true) }), describe: () => "you went second", example: { goingSecond: true } },
  playedThisTurn: {
    schema: obj({ playedThisTurn: str }, "You played a card with this English name from your hand during this turn."),
    describe: (c) => `you played ${c.playedThisTurn} from your hand during this turn`,
    example: { playedThisTurn: "Cynthia" },
  },
  compare: {
    schema: obj({ compare: arr(ref("Amount")), is: oneOfValues(["same", "different", "more", "fewer", "atLeast", "atMost"]) }, "Exactly 2 amounts: is the first the same as / more than / … the second?"),
    describe: (c, d) => {
      const [a, b] = c.compare.map((x) => d.amount(x));
      return `${a} is ${{ same: "the same as", different: "different from", more: "more than", fewer: "fewer than", atLeast: "at least", atMost: "at most" }[c.is]} ${b}`;
    },
    example: { compare: [{ handSize: "self" }, { handSize: "opp" }], is: "more" },
  },
  usedLastTurn: {
    schema: obj({ usedLastTurn: anyOf(str, lit(true)), by: oneOfValues(["this", "any", "other"]), "filter?": ref("Filter") }, "An attack with this English name (true = any attack) was used during your last turn: by this Pokémon, any of yours, or another of yours."),
    describe: (c, d) => `${c.by === "this" ? "this Pokémon" : `${c.by === "other" ? "another" : "1"} of your ${d.filter(c.filter, "Pokémon")}`} used ${c.usedLastTurn === true ? "an attack" : c.usedLastTurn} during your last turn`,
    example: { usedLastTurn: "Rollout", by: "this" },
  },
  playedMatching: {
    schema: obj({ playedMatching: ref("Filter") }),
    describe: (c, d) => `you played ${d.filter(c.playedMatching)} from your hand during this turn`,
    example: { playedMatching: { trainerType: "Supporter", tag: "Ancient" } },
  },
  stadiumIs: { schema: obj({ stadiumIs: ref("Filter") }), describe: (c, d) => `${d.filter(c.stadiumIs, "a Stadium")} is in play`, example: { stadiumIs: { name: "Festival Grounds" } } },
  weakToOppActive: { schema: obj({ weakToOppActive: lit(true) }), describe: () => "this Pokémon has Weakness to your opponent's Active Pokémon's type", example: { weakToOppActive: true } },
  faceDownPrizes: { schema: obj({ faceDownPrizes: ref("Who") }), describe: (c) => `${c.faceDownPrizes === "opp" ? "your opponent has" : "you have"} any face-down Prize cards`, example: { faceDownPrizes: "self" } },
  attackKO: { schema: obj({ attackKO: lit(true) }, "After mainDamage."), describe: () => "your opponent's Active Pokémon is Knocked Out by damage from this attack", example: { attackKO: true } },
};

// ------------------------------------------------------------ timed effects

export const TIMED: { [K in TimedEffect["kind"]]: Primitive<Extract<TimedEffect, { kind: K }>> } = {
  damageBoost: {
    schema: obj({ kind: lit("damageBoost"), amount: ref("Amount"), "vsEx?": bool, duration: oneOfValues(["thisTurn", "myNextTurn"]), "from?": ref("Filter"), "self?": lit(true), "attack?": str, "vs?": ref("Filter") },
      "Negative amount = less damage. from = only attacks used by your Pokémon matching it; self = only by this Pokémon; attack = only that attack, by name; vs = only against an Active Pokémon matching it."),
    describe: (e, d) => `during ${e.duration === "myNextTurn" ? "your next" : "this"} turn, ${e.attack ? `this Pokémon's ${e.attack} attack` : e.self ? "attacks used by this Pokémon" : e.from ? `attacks used by your ${d.filter(e.from, "Pokémon")}` : "your Pokémon's attacks"} do ${typeof e.amount === "number" && e.amount < 0 ? `${-e.amount} less` : `${d.amount(e.amount)} more`} damage to your opponent's Active ${e.vsEx ? "Pokémon ex" : d.filter(e.vs, "Pokémon")} (before applying Weakness and Resistance)`,
    example: { kind: "damageBoost", amount: 40, vsEx: true, duration: "thisTurn" },
  },
  itemLock: {
    schema: obj({ kind: lit("itemLock"), duration: lit("oppNextTurn") }),
    describe: () => "during your opponent's next turn, they can't play any Item cards from their hand",
    example: { kind: "itemLock", duration: "oppNextTurn" },
  },
  cantAttack: {
    schema: obj({ kind: lit("cantAttack"), duration: oneOfValues(["myNextTurn", "oppNextTurn", "untilLeaves"]), "target?": lit("oppActive"), "attack?": str, "flip?": anyOf(bool, int), "team?": ref("Filter") },
      "Default: this Pokémon, during your next turn (attack = only that attack, by name). target oppActive + duration oppNextTurn: the Defending Pokémon (flip = it must flip a coin to attack, or that many; any tails = the attack doesn't happen). team = all of that player's Pokémon matching it. untilLeaves = this Pokémon, until it leaves the Active Spot."),
    describe: (e, d) => {
      if (e.team) return `during your ${e.duration === "myNextTurn" ? "next" : "opponent's next"} turn, ${e.duration === "myNextTurn" ? "your" : "their"} ${d.filter(e.team, "Pokémon")} can't attack`;
      if (e.duration === "untilLeaves") return `until this Pokémon leaves the Active Spot, it can't ${e.attack ? `use ${e.attack}` : "attack"}`;
      if (e.target === "oppActive") {
        return e.flip
          ? `during your opponent's next turn, if the Defending Pokémon tries to attack, your opponent flips ${Number(e.flip) > 1 ? `${e.flip} coins. If any of them are` : "a coin. If"} tails, that attack doesn't happen`
          : `during your opponent's next turn, the Defending Pokémon can't ${e.attack ? `use ${e.attack}` : "attack"}`;
      }
      return `during your next turn, this Pokémon can't ${e.attack ? `use ${e.attack}` : "attack"}`;
    },
    example: { kind: "cantAttack", duration: "myNextTurn", attack: "Giga Impact" },
  },
  cantRetreat: {
    schema: obj({ kind: lit("cantRetreat"), target: oneOfValues(["oppActive", "this"]), duration: oneOfValues(["oppNextTurn", "myNextTurn"]), "team?": ref("Filter") }, "oppActive + oppNextTurn (team = all of your opponent's matching Pokémon), or this + myNextTurn."),
    describe: (e, d) => (e.target === "this" ? "during your next turn, this Pokémon can't retreat"
      : `during your opponent's next turn, ${e.team ? `their ${d.filter(e.team, "Pokémon")}` : "the Defending Pokémon"} can't retreat`),
    example: { kind: "cantRetreat", target: "oppActive", duration: "oppNextTurn" },
  },
  damageShield: {
    schema: obj({ kind: lit("damageShield"), "amount?": int, "from?": ref("Filter"), duration: lit("oppNextTurn"), "effects?": bool, "upTo?": int, "target?": VAR, "team?": ref("Filter"), "whileActive?": lit(true) },
      "whileActive = ends when this Pokémon leaves the Active Spot. On this Pokémon. amount = takes N less damage; no amount = prevent all damage. from = only attacks from matching Pokémon. effects = also prevent the effects of those attacks (\"prevent all damage and effects\"). upTo = prevent it only if the damage is that much or less. target = on that Pokémon instead; team = on all your Pokémon matching it."),
    describe: (e, d) => {
      const from = e.from ? ` from your opponent's ${d.filter(e.from, "Pokémon")}` : "";
      const who = e.team ? `all of your ${d.filter(e.team, "Pokémon")}` : e.target ? d.ref(e.target) : "this Pokémon";
      const what = (e.effects ? `all damage and effects of attacks done to ${who}` : `all damage done to ${who} by attacks`) + (e.whileActive ? " (until this Pokémon leaves the Active Spot)" : "") + (e.upTo ? ` if that damage is ${e.upTo} or less` : "");
      return e.amount === undefined
        ? `during your opponent's next turn, prevent ${what}${from}`
        : `during your opponent's next turn, ${who} takes ${e.amount} less damage from attacks${from} (after applying Weakness and Resistance)${e.effects ? ", and prevent all effects of those attacks done to it" : ""}`;
    },
    example: { kind: "damageShield", amount: 30, duration: "oppNextTurn" },
  },
  weaken: {
    schema: obj({ kind: lit("weaken"), amount: int, duration: lit("oppNextTurn") }, "The Defending Pokémon's attacks do N less damage during your opponent's next turn (before W/R)."),
    describe: (e) => `during your opponent's next turn, attacks used by the Defending Pokémon do ${e.amount} less damage (before applying Weakness and Resistance)`,
    example: { kind: "weaken", amount: 30, duration: "oppNextTurn" },
  },
  vulnerable: {
    schema: obj({ kind: lit("vulnerable"), amount: int, target: oneOfValues(["oppActive", "this"]) },
      "Takes N more damage from attacks (after W/R): oppActive = the Defending Pokémon during your next turn; this = this Pokémon during your opponent's next turn."),
    describe: (e) => (e.target === "oppActive"
      ? `during your next turn, the Defending Pokémon takes ${e.amount} more damage from attacks (after applying Weakness and Resistance)`
      : `during your opponent's next turn, this Pokémon takes ${e.amount} more damage from attacks (after applying Weakness and Resistance)`),
    example: { kind: "vulnerable", amount: 30, target: "oppActive" },
  },
  weakness: {
    schema: obj({ kind: lit("weakness"), target: oneOfValues(["this", "oppActive"]), to: anyOf(ref("EnergyType"), lit("none")) }, "this = during your opponent's next turn; oppActive = the Defending Pokémon until the end of your next turn."),
    describe: (e) => (e.target === "this"
      ? `during your opponent's next turn, this Pokémon ${e.to === "none" ? "has no Weakness" : `has ${e.to} Weakness`}`
      : `until the end of your next turn, the Defending Pokémon's Weakness is now ${e.to}`),
    example: { kind: "weakness", target: "this", to: "none" },
  },
  retaliate: {
    schema: obj({ kind: lit("retaliate"), counters: anyOf(int, lit("damage")) }),
    describe: (e) => `during your opponent's next turn, if this Pokémon is damaged by an attack (even if it is Knocked Out), put ${e.counters === "damage" ? "damage counters on the Attacking Pokémon equal to the damage done to this Pokémon" : `${e.counters} damage counters on the Attacking Pokémon`}`,
    example: { kind: "retaliate", counters: 8 },
  },
  later: {
    schema: obj({ kind: lit("later"), on: oneOfValues(["endOfTurn", "energyAttached"]), turn: oneOfValues(["opp", "self"]), steps: arr(ref("Step")) },
      "Steps that run later, for you (var `defending` = the Defending Pokémon, unless turn is self): endOfTurn + opp = at the end of your opponent's next turn; endOfTurn + self = at the end of this turn; energyAttached + opp = during your opponent's next turn, whenever they attach an Energy card from their hand to the Defending Pokémon."),
    describe: (e, d) => {
      d.bind("defending", "the Defending Pokémon");
      const when = e.on === "energyAttached" ? "during your opponent's next turn, whenever they attach an Energy card from their hand to the Defending Pokémon"
        : e.turn === "opp" ? "at the end of your opponent's next turn" : "at the end of this turn";
      return `${when}: ${d.steps(e.steps)}`;
    },
    example: { kind: "later", on: "endOfTurn", turn: "opp", steps: [{ op: "placeCounters", target: { var: "defending" }, n: 9 }] },
  },
  extraPrize: {
    schema: obj({ kind: lit("extraPrize"), amount: int, "from?": ref("Filter"), "defending?": lit(true) }, "This turn, for Knock Outs of the opponent's Active by damage from an attack used by your Pokémon (matching from); defending = during your next turn, if the Defending Pokémon is Knocked Out."),
    describe: (e, d) => (e.defending
      ? `during your next turn, if the Defending Pokémon is Knocked Out, take ${e.amount} more Prize cards`
      : `during this turn, if your opponent's Active Pokémon is Knocked Out by damage from an attack used by your ${d.filter(e.from, "Pokémon")}, take ${e.amount} more Prize card`),
    example: { kind: "extraPrize", amount: 1, from: { tag: "Tera" } },
  },
  playLock: {
    schema: obj({ kind: lit("playLock"), cards: ref("Filter"), "evolve?": lit(true) }, "During the opponent's next turn. evolve = only to evolve their Pokémon."),
    describe: (e, d) => `during your opponent's next turn, they can't play any ${d.filter(e.cards)} from their hand${e.evolve ? " to evolve their Pokémon" : ""}`,
    example: { kind: "playLock", cards: { trainerType: "Stadium" } },
  },
  energyLock: {
    schema: obj({ kind: lit("energyLock") }),
    describe: () => "during your opponent's next turn, Energy can't be attached from their hand to the Defending Pokémon", example: { kind: "energyLock" },
  },
  costMore: {
    schema: obj({ kind: lit("costMore"), attack: int, retreat: int }),
    describe: (e) => `during your opponent's next turn, attacks used by the Defending Pokémon cost ${e.attack} {C} more, and its Retreat Cost is ${e.retreat} {C} more`,
    example: { kind: "costMore", attack: 1, retreat: 1 },
  },
  trainerFlip: {
    schema: obj({ kind: lit("trainerFlip") }),
    describe: () => "during your opponent's next turn, whenever they try to use a Trainer card from their hand, they flip a coin. If tails, your opponent discards that Trainer card instead of using it",
    example: { kind: "trainerFlip" },
  },
};

// ---------------------------------------------------------------- modifiers

/** Keys any modifier can carry (see Reach in types.ts). */
const REACH = { "aura?": oneOfValues(["own", "opp", "all"]), "on?": ref("Filter"), "if?": ref("Cond"), "noStack?": lit(true) };

/** A modifier as card text: who it reaches, and while what holds. */
function describeModifier(m: Modifier, d: Describer): string {
  let text = (MODIFIERS[m.mod] as Primitive<Modifier>).describe(m, d);
  if (m.aura) {
    const mons = `${m.aura === "own" ? "your" : m.aura === "opp" ? "your opponent's" : "all"} ${describeFilter(m.on, "Pokémon")} in play`;
    text = `for each of ${mons}: ${text.replace(/\bthis Pokémon\b/g, "that Pokémon")}`;
  }
  return `${text}${m.if ? ` as long as ${d.cond(m.if)}` : ""}${m.noStack ? ". The effect of this doesn't stack" : ""}`;
}

export const MODIFIERS: { [K in Modifier["mod"]]: Primitive<Extract<Modifier, { mod: K }>> } = {
  retreatDelta: {
    schema: obj({ mod: lit("retreatDelta"), amount: int }),
    describe: (m) => `this Pokémon's Retreat Cost is ${m.amount < 0 ? `${-m.amount} less` : `${m.amount} more`}`,
    example: { mod: "retreatDelta", amount: -2 },
  },
  retreatZero: {
    schema: obj({ mod: lit("retreatZero"), scope: oneOfValues(["self", "ownPokemon"]), "filter?": ref("Filter")}),
    describe: (m, d) => (m.scope === "self"
      ? `this Pokémon has no Retreat Cost`
      : `your ${d.filter(m.filter, "Pokémon")} in play have no Retreat Cost`),
    example: { mod: "retreatZero", scope: "ownPokemon", filter: { stage: "Basic" } },
  },
  hp: { schema: obj({ mod: lit("hp"), amount: ref("Amount") }), describe: (m, d) => `this Pokémon gets +${d.amount(m.amount)} HP`, example: { mod: "hp", amount: 100 } },
  damageDealt: {
    schema: obj({ mod: lit("damageDealt"), amount: ref("Amount"), "vsEx?": bool, "vs?": ref("Filter") }, "Negative = less damage."),
    describe: (m, d) => `this Pokémon's attacks do ${typeof m.amount === "number" && m.amount < 0 ? `${-m.amount} less` : `${d.amount(m.amount)} more`} damage to your opponent's Active ${m.vsEx ? "Pokémon ex" : d.filter(m.vs, "Pokémon")} (before applying Weakness and Resistance)`,
    example: { mod: "damageDealt", amount: 50, vsEx: true },
  },
  damageTaken: {
    schema: obj({ mod: lit("damageTaken"), amount: int, "from?": ref("Filter"), "discard?": bool, "atLeast?": int, "oppOnly?": lit(true) },
      "atLeast = only if the damage is that much or more. oppOnly = only attacks from your opponent's Pokémon. Damage taken from attacks (after W/R) is reduced; `from` = only from the opponent's Pokémon matching it; `discard` (Tool) = then discard this card."),
    describe: (m, d) => `${m.amount >= 999 ? "prevent all damage done to this Pokémon by attacks" : `this Pokémon takes ${m.amount} less damage from attacks`}${m.from ? ` from your opponent's ${d.filter(m.from, "Pokémon")}` : ""} (after applying Weakness and Resistance)${m.atLeast ? `, if that damage is ${m.atLeast} or more` : ""}${m.discard ? ", and discard this card when that happens" : ""}`,
    example: { mod: "damageTaken", amount: 60, from: { type: "Fire" }, discard: true },
  },
  survive: {
    schema: obj({ mod: lit("survive"), "discard?": bool, "flip?": lit(true) }, "flip = at any HP, but flip a coin: only if heads. Full HP + would be Knocked Out by damage from an opponent's attack → not Knocked Out, remaining HP 10. `discard` (Tool): then discard this card."),
    describe: (m) => `if this Pokémon ${m.flip ? "" : "has full HP and "}would be Knocked Out by damage from an attack${m.flip ? ", flip a coin. If heads" : " from your opponent's Pokémon"}, it is not Knocked Out, and its remaining HP becomes 10${m.discard ? ". Then, discard this card" : ""}`,
    example: { mod: "survive", discard: true },
  },
  weaknessOverride: {
    schema: obj({ mod: lit("weaknessOverride"), filter: ref("Filter"), to: ref("EnergyType") }),
    describe: (m, d) => `your opponent's ${d.filter(m.filter, "Pokémon")} in play have ${m.to} Weakness instead`,
    example: { mod: "weaknessOverride", filter: { type: "Dragon" }, to: "Psychic" },
  },
  itemLock: {
    schema: obj({ mod: lit("itemLock"), tools: bool }),
    describe: (m) => `as long as this Pokémon is in the Active Spot, your opponent can't play Item${m.tools ? " or Pokémon Tool" : ""} cards from their hand`,
    example: { mod: "itemLock", tools: true },
  },
  suppress: {
    schema: obj({
      mod: lit("suppress"), what: oneOfValues(["abilities", "tools"]), "who?": anyOf(lit("both"), ref("Who")), "filter?": ref("Filter"), "whileActive?": bool,
    }, "Turns off Abilities / Tools of matching Pokémon in play (default both players'). An Ability never turns off its own Pokémon's Abilities."),
    describe: (m, d) => {
      const whose_ = m.who === "self" ? "your" : m.who === "opp" ? "your opponent's" : "each player's";
      const mons = `${whose_} ${d.filter(m.filter, "Pokémon")} in play`;
      const what = m.what === "abilities" ? `${mons} have no Abilities` : `Pokémon Tools attached to ${mons} have no effect`;
      return m.whileActive ? `as long as this Pokémon is in the Active Spot, ${what}` : what;
    },
    example: { mod: "suppress", what: "abilities", filter: { ruleBox: true } },
  },
  prizeDelta: {
    schema: obj({ mod: lit("prizeDelta"), amount: int, "oncePerGame?": bool, "from?": ref("Filter") },
      "On a Tool or Special Energy: if this Pokémon is Knocked Out by damage from an opponent's attack, that player takes `amount` more (negative = fewer) Prize cards. oncePerGame = a card name's effect works once per game."),
    describe: (m, d) => `if this Pokémon is Knocked Out by damage from an attack from your opponent's ${d.filter(m.from, "Pokémon")}, that player takes ${Math.abs(m.amount)} ${m.amount < 0 ? "fewer" : "more"} Prize card${Math.abs(m.amount) === 1 ? "" : "s"}${m.oncePerGame ? ". This effect can't be applied more than once per game" : ""}`,
    example: { mod: "prizeDelta", amount: -1 },
  },
  borrowAttacks: {
    schema: obj({ mod: lit("borrowAttacks"), from: ref("PokemonScope") }, "This Pokémon can use the printed attacks of those Pokémon (it still needs the Energy for them)."),
    describe: (m) => `this Pokémon can use the attacks of any of ${SCOPE_TEXT[m.from]}. (You still need the necessary Energy to use each attack.)`,
    example: { mod: "borrowAttacks", from: "myBench" },
  },
  energyMultiply: {
    schema: obj({ mod: lit("energyMultiply"), energy: ref("Filter"), times: int },
      "On a passive Ability: each Energy card matching `energy` attached to its owner's Pokémon provides `times` units of its Energy. Doesn't stack."),
    describe: (m) => `each ${describeFilter(m.energy, "Energy")} attached to all of your Pokémon provides ${m.times} times its Energy. The effect of this Ability doesn't stack`,
    example: { mod: "energyMultiply", energy: { basicEnergy: "Grass" }, times: 2 },
  },
  preventAttackEffects: {
    schema: obj({ mod: lit("preventAttackEffects"), "from?": ref("Filter") }, "Prevent all effects of attacks used by your opponent's Pokémon done to this Pokémon (damage is not an effect)."),
    describe: (m, d) => `prevent all effects of attacks used by your opponent's ${d.filter(m.from, "Pokémon")} done to this Pokémon (damage is not an effect)`,
    example: { mod: "preventAttackEffects" },
  },
  preventAbilityEffects: {
    schema: obj({ mod: lit("preventAbilityEffects") }),
    describe: () => "prevent all effects of your opponent's Pokémon's Abilities done to this Pokémon", example: { mod: "preventAbilityEffects" },
  },
  preventTrainerEffects: {
    schema: obj({ mod: lit("preventTrainerEffects"), "only?": oneOfValues(["Item", "Supporter"]) }),
    describe: (m) => `whenever your opponent plays ${m.only === "Item" ? "an Item" : m.only === "Supporter" ? "a Supporter" : "an Item or Supporter"} card from their hand, prevent all effects of that card done to this Pokémon`,
    example: { mod: "preventTrainerEffects" },
  },
  preventCounters: {
    schema: obj({ mod: lit("preventCounters") }),
    describe: () => "prevent all damage counters from being placed on this Pokémon by effects of attacks and Abilities from the opponent's Pokémon", example: { mod: "preventCounters" },
  },
  flipPrevent: {
    schema: obj({ mod: lit("flipPrevent") }),
    describe: () => "if any damage is done to this Pokémon by attacks, flip a coin. If heads, prevent that damage", example: { mod: "flipPrevent" },
  },
  pierce: {
    schema: obj({ mod: lit("pierce"), "resistance?": lit(true) }, "resistance = not affected by Resistance either."),
    describe: (m) => `damage from attacks used by this Pokémon isn't affected by ${m.resistance ? "Resistance or " : ""}any effects on your opponent's Active Pokémon`, example: { mod: "pierce" },
  },
  benchDamageDealt: {
    schema: obj({ mod: lit("benchDamageDealt"), amount: int }, "Extra damage to the opponent's Benched Pokémon only (damageDealt is for their Active)."),
    describe: (m) => `attacks used by this Pokémon do ${m.amount} more damage to your opponent's Benched Pokémon`, example: { mod: "benchDamageDealt", amount: 30 },
  },
  healMore: {
    schema: obj({ mod: lit("healMore"), times: int }),
    describe: (m) => `whenever this Pokémon is healed, heal ${m.times} times that amount of damage`, example: { mod: "healMore", times: 2 },
  },
  noPrizes: {
    schema: obj({ mod: lit("noPrizes") }, "However it was Knocked Out."),
    describe: () => "when this Pokémon is Knocked Out, your opponent doesn't take any Prize cards for it", example: { mod: "noPrizes" },
  },
  attackCost: {
    schema: obj({ mod: lit("attackCost"), amount: int, "any?": lit(true), "attack?": str }, "attack = only the attack with this name. amount {C} more (negative = less); any = Energy of any type (amount -1 = \"1 Energy less\")."),
    describe: (m) => `${m.attack ? `${m.attack} attacks` : "attacks"} used by this Pokémon cost ${Math.abs(m.amount)} ${m.any ? "Energy (of any type)" : "{C}"} ${m.amount < 0 ? "less" : "more"}`, example: { mod: "attackCost", amount: 1 },
  },
  cantAttack: {
    schema: obj({ mod: lit("cantAttack") }, "With if. \"Can't attack unless X\" = if: { not: X }."),
    describe: () => "this Pokémon can't attack", example: { mod: "cantAttack" },
  },
  evolveEarly: {
    schema: obj({ mod: lit("evolveEarly") }),
    describe: () => "this Pokémon can evolve during your first turn or the turn you play it", example: { mod: "evolveEarly" },
  },
  evolvesAs: {
    schema: obj({ mod: lit("evolvesAs"), name: str, into: ref("Filter") }, "It can evolve into cards matching into that evolve from the Pokémon named name."),
    describe: (m, d) => `this Pokémon can evolve into any ${d.filter(m.into, "Pokémon")} that evolves from ${m.name} if you play it from your hand onto this Pokémon`,
    example: { mod: "evolvesAs", name: "Eevee", into: { ex: true } },
  },
  types: {
    schema: obj({ mod: lit("types"), types: arr(ref("EnergyType")), "plusBench?": lit(true) }, "plusBench = on top of its printed types, with the types of all your Benched Pokémon (types may be [])."),
    describe: (m) => (m.plusBench ? `this Pokémon is also the types of each of your Benched Pokémon${m.types.length ? ` and ${m.types.join(" and ")}` : ""}, in addition to its own` : `this Pokémon is ${m.types.join(" and ")} type`), example: { mod: "types", types: ["Grass", "Fire"] },
  },
  firstTurnAttack: {
    schema: obj({ mod: lit("firstTurnAttack") }),
    describe: () => "if you go first, this Pokémon can use attacks during your first turn", example: { mod: "firstTurnAttack" },
  },
  attackTwice: {
    schema: obj({ mod: lit("attackTwice") }),
    describe: () => "this Pokémon may use an attack it has twice. (If the first attack Knocks Out your opponent's Active Pokémon, you may attack again after your opponent chooses a new Active Pokémon.)",
    example: { mod: "attackTwice" },
  },
  previousAttacks: {
    schema: obj({ mod: lit("previousAttacks") }),
    describe: () => "this Pokémon can use any attack from its previous Evolutions. (You still need the necessary Energy to use each attack.)", example: { mod: "previousAttacks" },
  },
  extraPrize: {
    schema: obj({ mod: lit("extraPrize"), amount: int, "vs?": ref("Filter") }),
    describe: (m, d) => `if your opponent's ${d.filter(m.vs, "Pokémon")} is Knocked Out by damage from an attack used by this Pokémon, take ${m.amount} more Prize card`, example: { mod: "extraPrize", amount: 1 },
  },
  poisonMore: {
    schema: obj({ mod: lit("poisonMore"), counters: int }),
    describe: (m) => `during Pokémon Checkup, put ${m.counters} more damage counters on this Pokémon for being Poisoned`, example: { mod: "poisonMore", counters: 5 },
  },
  playLock: {
    schema: obj({ mod: lit("playLock"), cards: ref("Filter") }),
    describe: (m, d) => `your opponent can't play any ${d.filter(m.cards)} from their hand`, example: { mod: "playLock", cards: { aceSpec: true } },
  },
  noHeal: { schema: obj({ mod: lit("noHeal") }), describe: () => "this Pokémon can't be healed", example: { mod: "noHeal" } },
  immuneConditions: {
    schema: obj({ mod: lit("immuneConditions"), "conditions?": arr(ref("SpecialCondition")) }, "This Pokémon can't be affected by Special Conditions (or only by `conditions`)."),
    describe: (m) => (m.conditions?.length
      ? `this Pokémon can't be ${m.conditions.join(" or ")}`
      : "this Pokémon can't be affected by any Special Conditions"),
    example: { mod: "immuneConditions" },
  },
  counterOnDamaged: {
    schema: obj({ mod: lit("counterOnDamaged"), counters: ref("Amount"), "filter?": ref("Filter"), "anywhere?": lit(true), "discard?": bool }, "anywhere = on the Bench too (the text doesn't say \"in the Active Spot\")."),
    describe: (m, d) => `if this Pokémon${m.filter ? ` (${d.filter(m.filter, "Pokémon")})` : ""} ${m.anywhere ? "" : "is in the Active Spot and "}is damaged by an attack from your opponent's Pokémon, put ${d.amount(m.counters)} damage counters on the Attacking Pokémon${m.discard ? ". Then, discard this card" : ""}`,
    example: { mod: "counterOnDamaged", counters: 4, filter: { type: "Darkness" } },
  },
  weaknessTimes: { schema: obj({ mod: lit("weaknessTimes"), times: int }), describe: (m) => `apply Weakness for both Active Pokémon as ×${m.times}`, example: { mod: "weaknessTimes", times: 3 } },
  twoTools: { schema: obj({ mod: lit("twoTools") }), describe: () => "this Pokémon may have up to 2 Pokémon Tool cards attached. If this goes away, discard Pokémon Tools from it until only 1 remains", example: { mod: "twoTools" } },
  koCoinPrize: { schema: obj({ mod: lit("koCoinPrize") }), describe: () => "when your opponent's Active Pokémon is Knocked Out, flip a coin. If heads, take 1 more Prize card. The effect of this doesn't stack", example: { mod: "koCoinPrize" } },
  retreatFlip: { schema: obj({ mod: lit("retreatFlip") }), describe: () => "when your opponent's Active Pokémon retreats, your opponent flips a coin. If tails, Energy for its Retreat Cost is not discarded, and they don't switch Pokémon. The effect of this doesn't stack", example: { mod: "retreatFlip" } },
  countersStay: { schema: obj({ mod: lit("countersStay") }), describe: () => "damage counters on each Pokémon (both yours and your opponent's) can't be moved to other Pokémon", example: { mod: "countersStay" } },
  noReturn: { schema: obj({ mod: lit("noReturn") }), describe: () => "this Pokémon and all cards attached to it can't be put into its owner's hand", example: { mod: "noReturn" } },
  reflip: { schema: obj({ mod: lit("reflip") }), describe: () => "once during your turn, after you flip any coins for an attack of this Pokémon, you may ignore all results of those coin flips and begin flipping those coins again", example: { mod: "reflip" } },
};

// -------------------------------------------------------------------- steps

const DEST_TEXT: Record<Extract<Step, { op: "move" }>["to"], string> = {
  hand: "into your hand", deck: "into your deck", deckBottom: "on the bottom of your deck", deckTop: "on top of your deck", discard: "in the discard pile", bench: "onto your Bench",
};

export const STEPS: { [K in Step["op"]]: Primitive<Extract<Step, { op: K }>> } = {
  choose: {
    schema: obj({
      op: lit("choose"), as: str, from: ref("Source"), min: ref("Amount"), max: ref("Amount"), "chooser?": ref("Who"), label: str, "random?": bool, "about?": VAR, "distinct?": bool, "ordered?": bool,
    }, "ordered = the order of the picks matters: the first pick ends up on top once moved to the deckTop. distinct = no two picks with the same name (\"of different types\"). The player picks min..max options (min and max are clamped to what there is); stored in vars[as]. If min ≥ 1 and it's among a Trainer's first steps, the Trainer can't be played without options. random = no one picks: max options at random."),
    describe: (x, d) => {
      const src = d.source(x.from);
      d.bind(x.as, `the ${x.random ? "randomly chosen" : "chosen"} ${nounOf(x.from, d)}`);
      if (x.random) return `Choose ${d.amount(x.max)} at random ${ofScope(src)}`;
      if (x.max === 0) return `Look at ${src}`; // a reveal: nothing is taken
      const who = x.chooser === "opp" ? "Your opponent chooses" : "Choose";
      const n = typeof x.min === "number" ? countText(x.min, d.amount(x.max)) : d.amount(x.min) === d.amount(x.max) ? d.amount(x.max) : `${d.amount(x.min)} to ${d.amount(x.max)}`;
      return `${who} ${n} ${ofScope(src)}${x.distinct ? " (each with a different name)" : ""}${x.ordered ? " in any order" : ""}`;
    },
    example: { op: "choose", as: "t", from: { pokemon: "myBench" }, min: 1, max: 1, label: "Pick a Benched Pokémon" },
  },
  distribute: {
    schema: obj({ op: lit("distribute"), as: str, from: ref("Source"), min: ref("Amount"), max: ref("Amount"), "maxTargets?": int, label: str },
      "Damage counters \"in any way you like\": the player hands out min..max counters among the Pokémon of `from`, one tap per counter. vars[as] holds one entry per counter (a Pokémon picked twice is listed twice); follow with placeCounters on that var, n 1 (or moveCounters with n { count: as }). maxTargets = at most that many different Pokémon."),
    describe: (x, d) => {
      d.bind(x.as, "the Pokémon the counters go on");
      const n = d.amount(x.min) === d.amount(x.max) ? d.amount(x.max) : `up to ${d.amount(x.max)}`;
      return `Choose where ${n} damage counters go ${ofScope(d.source(x.from))}${x.maxTargets === 1 ? " (all on 1 Pokémon)" : " (in any way you like)"}`;
    },
    example: { op: "distribute", as: "t", from: { pokemon: "oppBench" }, min: 6, max: 6, label: "Put 6 damage counters on your opponent's Benched Pokémon" },
  },
  chooseNumber: {
    schema: obj({ op: lit("chooseNumber"), as: str, min: int, max: ref("Amount"), label: str, "chooser?": ref("Who"), "step?": int, "about?": VAR }, "step = only multiples (HP: 10). about: {name} in the label becomes the name of that card."),
    describe: (x, d) => {
      d.bind(x.as, "the chosen number");
      return `${x.chooser === "opp" ? "Your opponent guesses" : "Choose"} a number from ${x.min} to ${d.amount(x.max)}`;
    },
    example: { op: "chooseNumber", as: "n", min: 1, max: 3, label: "How many?" },
  },
  select: {
    schema: obj({ op: lit("select"), as: str, from: ref("Source") }, "Every option, no decision."),
    describe: (x, d) => {
      const src = d.source(x.from);
      d.bind(x.as, src);
      return `Take every one ${ofScope(src)}`;
    },
    example: { op: "select", as: "bench", from: { pokemon: "myBench" } },
  },
  confirm: {
    schema: obj({ op: lit("confirm"), label: str, "use?": str }, "\"You may …\": when declined, the rest of this block is skipped."),
    describe: () => "You may do the following",
    example: { op: "confirm", label: "Use it?" },
  },
  may: {
    schema: obj({ op: lit("may"), label: str, "as?": str, "chooser?": ref("Who"), "then?": arr(ref("Step")), "else?": arr(ref("Step")), "show?": arr(VAR) },
      "\"You may …\" in the middle of an effect: yes → then, no → else, and the effect goes on either way (unlike confirm). vars[as] has one entry after a yes: read it with varNotEmpty."),
    describe: (x, d) => {
      if (x.as) d.bind(x.as, "what you chose to do");
      return `${x.chooser === "opp" ? "Your opponent" : "You"} may do this${x.then?.length ? `: ${d.steps(x.then)}` : " (see below)"}${x.else?.length ? ` If not: ${d.steps(x.else)}` : ""}`;
    },
    example: { op: "may", label: "Discard your hand?", as: "y", then: [{ op: "draw", n: 1 }] },
  },
  oneOf: {
    schema: obj({ op: lit("oneOf"), label: str, options: arr(obj({ label: str, "if?": ref("Cond"), steps: arr(ref("Step")) })) }, "\"Choose 1:\". Options whose if doesn't hold aren't offered."),
    describe: (x, d) => `Choose 1: ${x.options.map((o) => `• ${o.if ? `(if ${d.cond(o.if)}) ` : ""}${d.steps(o.steps)}`).join(" ")}`,
    example: { op: "oneOf", label: "Pilih 1", options: [{ label: "Draw", steps: [{ op: "draw", n: 1 }] }, { label: "Shuffle", steps: [{ op: "shuffleDeck" }] }] },
  },
  lockAttack: {
    schema: obj({ op: lit("lockAttack") }),
    describe: () => "Choose 1 of your opponent's Active Pokémon's attacks. During your opponent's next turn, that Pokémon can't use that attack", example: { op: "lockAttack" },
  },
  takePrize: {
    schema: obj({ op: lit("takePrize"), n: int, "who?": ref("Who"), "both?": lit(true) }, "Not for a Knock Out. both = each player, at the same time."),
    describe: (x) => `${x.both ? "Each player takes" : x.who === "opp" ? "Your opponent takes" : "Take"} ${x.n} Prize card${x.n === 1 ? "" : "s"}`, example: { op: "takePrize", n: 1 },
  },
  move: {
    schema: obj({ op: lit("move"), cards: anyOf(VAR, ref("CardSource")), to: oneOfValues(Object.keys(DEST_TEXT)), "who?": ref("Who"), "reveal?": bool, "shuffled?": bool }),
    describe: (x, d) => {
      const cards = "var" in x.cards ? d.ref(x.cards) : d.source(x.cards);
      if (x.to === "discard") return `Discard ${cards}`;
      return `${x.shuffled ? `Shuffle ${cards} and put them` : `Put ${cards}`} ${DEST_TEXT[x.to]}${x.reveal ? " (reveal them)" : ""}`;
    },
    example: { op: "move", cards: { var: "found" }, to: "hand", reveal: true },
  },
  draw: {
    schema: obj({ op: lit("draw"), n: ref("Amount"), "who?": ref("Who") }),
    describe: (x, d) => `${x.who === "opp" ? "Your opponent draws" : "Draw"} ${cards(d.amount(x.n))}`,
    example: { op: "draw", n: 2 },
  },
  drawUntil: {
    schema: obj({ op: lit("drawUntil"), n: ref("Amount"), "who?": ref("Who") }),
    describe: (x, d) => `${x.who === "opp" ? "Your opponent draws" : "Draw"} cards until ${x.who === "opp" ? "they have" : "you have"} ${d.amount(x.n)} cards in hand`,
    example: { op: "drawUntil", n: 6 },
  },
  shuffleDeck: {
    schema: obj({ op: lit("shuffleDeck"), "who?": ref("Who") }),
    describe: (x) => `Shuffle ${whose(x.who)} deck`,
    example: { op: "shuffleDeck" },
  },
  shuffleHandIntoDeck: {
    schema: obj({ op: lit("shuffleHandIntoDeck"), "who?": ref("Who"), "bottom?": bool, "as?": str }),
    describe: (x, d) => {
      if (x.as) d.bind(x.as, "the cards from that hand");
      return x.bottom
        ? `${x.who === "opp" ? "Your opponent shuffles their" : "Shuffle your"} hand and puts it on the bottom of their deck`
        : `${x.who === "opp" ? "Your opponent shuffles their" : "Shuffle your"} hand into ${x.who === "opp" ? "their" : "your"} deck`;
    },
    example: { op: "shuffleHandIntoDeck", who: "opp", bottom: true, as: "r" },
  },
  attach: {
    schema: obj({ op: lit("attach"), cards: VAR, to: MON_REF }),
    describe: (x, d) => `Attach ${d.ref(x.cards)} to ${d.ref(x.to)}`,
    example: { op: "attach", cards: { var: "e" }, to: { var: "t" } },
  },
  discardAllEnergy: {
    schema: obj({ op: lit("discardAllEnergy"), from: lit("this") }),
    describe: () => "Discard all Energy from this Pokémon",
    example: { op: "discardAllEnergy", from: "this" },
  },
  mainDamage: {
    schema: obj({ op: lit("mainDamage"), amount: ref("Amount"), "target?": VAR, "ignoreDefenderEffects?": bool, "ignoreWeakness?": bool, "ignoreResistance?": bool },
      "The attack's own damage (default target: the opponent's Active). Weakness/Resistance apply to the Active only, unless ignored."),
    describe: (x, d) => {
      const to = x.target ? ` to ${d.ref(x.target)}` : "";
      const ignore = x.ignoreDefenderEffects ? ". This attack's damage isn't affected by any effects on your opponent's Active Pokémon" : "";
      const wr = x.ignoreWeakness && x.ignoreResistance ? "Weakness or Resistance" : x.ignoreWeakness ? "Weakness" : x.ignoreResistance ? "Resistance" : "";
      return `This attack does ${d.amount(x.amount)} damage${to}${ignore}${wr ? `. This attack's damage isn't affected by ${wr}` : ""}`;
    },
    example: { op: "mainDamage", amount: 120 },
  },
  benchDamage: {
    schema: obj({ op: lit("benchDamage"), targets: anyOf(VAR, oneOfValues(["myBench", "oppBench"])), amount: ref("Amount") },
      "Attack damage to Benched Pokémon: no Weakness/Resistance or attacker boosts; effects on the damaged Pokémon apply."),
    describe: (x, d) => {
      const to = typeof x.targets === "string" ? `each of ${SCOPE_TEXT[x.targets]}` : d.ref(x.targets);
      return `This attack also does ${d.amount(x.amount)} damage to ${to}. (Don't apply Weakness and Resistance for Benched Pokémon.)`;
    },
    example: { op: "benchDamage", targets: "oppBench", amount: 20 },
  },
  flip: {
    schema: obj({ op: lit("flip"), as: str, "count?": ref("Amount"), "untilTails?": bool },
      "Flip coins; the number of heads goes to vars[as], read with Amount { heads } / Cond { heads }."),
    describe: (x, d) => {
      d.bind(x.as, "heads");
      if (x.untilTails) return "Flip a coin until you get tails";
      if (x.count === undefined || x.count === 1) return "Flip a coin";
      return `Flip ${d.amount(x.count)} coins`;
    },
    example: { op: "flip", as: "c", count: 3 },
  },
  rawDamage: {
    schema: obj({ op: lit("rawDamage"), target: MON_REF, amount: ref("Amount") }, "Damage that ignores Weakness, Resistance and every effect (e.g. damage to itself)."),
    describe: (x, d) => (x.target === "this"
      ? `This Pokémon also does ${d.amount(x.amount)} damage to itself`
      : `Do ${d.amount(x.amount)} damage to ${d.ref(x.target)} (ignoring Weakness, Resistance and all effects)`),
    example: { op: "rawDamage", target: "this", amount: 10 },
  },
  placeCounters: {
    schema: obj({ op: lit("placeCounters"), target: MON_REF, n: ref("Amount") }),
    describe: (x, d) => `Put ${d.amount(x.n)} damage counters on ${d.ref(x.target)}`,
    example: { op: "placeCounters", target: { var: "t" }, n: 2 },
  },
  moveCounters: {
    schema: obj({ op: lit("moveCounters"), from: VAR, to: VAR, n: ref("Amount") }),
    describe: (x, d) => `Move ${d.amount(x.n)} damage counters from ${d.ref(x.from)} to ${d.ref(x.to)}`,
    example: { op: "moveCounters", from: { var: "from" }, to: { var: "to" }, n: { num: "n" } },
  },
  heal: {
    schema: obj({ op: lit("heal"), target: MON_REF, amount: ref("Amount") }),
    describe: (x, d) => (typeof x.amount === "number" && x.amount >= 999 ? `Heal all damage from ${d.ref(x.target)}` : `Heal ${d.amount(x.amount)} damage from ${d.ref(x.target)}`),
    example: { op: "heal", target: "this", amount: 10 },
  },
  cure: {
    schema: obj({ op: lit("cure"), target: anyOf(lit("this"), lit("oppActive"), VAR), "conditions?": arr(ref("SpecialCondition")), "one?": lit(true) }, "one = only 1 of them, the player's choice. The target recovers from all Special Conditions (or only `conditions`)."),
    describe: (x, d) => `${cap(x.target === "oppActive" ? SCOPE_TEXT.oppActive : d.ref(x.target))} recovers from ${x.one ? "a Special Condition" : x.conditions?.length ? `being ${x.conditions.join(" and ")}` : "all Special Conditions"}`,
    example: { op: "cure", target: "this" },
  },
  discardTools: {
    schema: obj({ op: lit("discardTools"), from: anyOf(ref("PokemonScope"), VAR), "as?": str },
      "Discard all Pokémon Tools attached to the Pokémon in scope (or every Pokémon in a var). The Tools discarded go to vars[as]."),
    describe: (x, d) => {
      if (x.as) d.bind(x.as, "the discarded Pokémon Tools");
      return `Discard all Pokémon Tools attached to ${typeof x.from === "string" ? SCOPE_TEXT[x.from] : d.ref(x.from)}`;
    },
    example: { op: "discardTools", from: "oppActive" },
  },
  condition: {
    schema: obj({ op: lit("condition"), target: anyOf(lit("this"), lit("oppActive"), VAR), condition: ref("SpecialCondition"), "counters?": int }, "counters = damage counters it puts instead of the usual number (Poisoned 1, Burned 2, Confused 3)."),
    describe: (x, d) => `${cap(x.target === "oppActive" ? SCOPE_TEXT.oppActive : d.ref(x.target))} is now ${x.condition}${x.counters === undefined ? "" : `. Put ${x.counters} damage counters on it for that Special Condition instead of the usual number`}`,
    example: { op: "condition", target: "oppActive", condition: "Confused" },
  },
  switchActive: {
    schema: obj({ op: lit("switchActive"), with: VAR }),
    describe: (x, d) => `Switch your Active Pokémon with ${d.ref(x.with)}`,
    example: { op: "switchActive", with: { var: "t" } },
  },
  gust: {
    schema: obj({ op: lit("gust"), target: VAR }),
    describe: (x, d) => `Switch ${d.ref(x.target)} with your opponent's Active Pokémon`,
    example: { op: "gust", target: { var: "t" } },
  },
  returnToHand: {
    schema: obj({ op: lit("returnToHand"), target: lit("this") }),
    describe: () => "Put this Pokémon and all attached cards into your hand",
    example: { op: "returnToHand", target: "this" },
  },
  returnPokemon: {
    schema: obj({ op: lit("returnPokemon"), target: MON_REF, to: oneOfValues(["hand", "deck"]), "discardAttached?": lit(true) },
      "discardAttached = only the Pokémon goes; everything attached to it is discarded. Put the Pokémon and all attached cards into its owner's hand, or shuffle them into its owner's deck."),
    describe: (x, d) => (x.to === "hand"
      ? `Put ${d.ref(x.target)} ${x.discardAttached ? "into its owner's hand and discard all attached cards" : "and all attached cards into its owner's hand"}`
      : `Shuffle ${d.ref(x.target)} and all attached cards into its owner's deck`),
    example: { op: "returnPokemon", target: { var: "t" }, to: "deck" },
  },
  knockOut: {
    schema: obj({ op: lit("knockOut"), target: anyOf(lit("this"), lit("oppActive"), VAR) }, "Knock Out the Pokémon outright."),
    describe: (x, d) => `Knock Out ${x.target === "oppActive" ? "your opponent's Active Pokémon" : d.ref(x.target)}`,
    example: { op: "knockOut", target: "oppActive" },
  },
  setRemainingHp: {
    schema: obj({ op: lit("setRemainingHp"), target: anyOf(lit("this"), lit("oppActive"), VAR), hp: int }, "Put damage counters on the Pokémon until its remaining HP is hp."),
    describe: (x, d) => `Put damage counters on ${x.target === "oppActive" ? "your opponent's Active Pokémon" : d.ref(x.target)} until its remaining HP is ${x.hp}`,
    example: { op: "setRemainingHp", target: "oppActive", hp: 10 },
  },
  evolve: {
    schema: obj({ op: lit("evolve"), target: MON_REF, card: VAR }, "Evolve the Pokémon with the chosen card (it must evolve from it)."),
    describe: (x, d) => `Put ${d.ref(x.card)} onto ${d.ref(x.target)} to evolve it`,
    example: { op: "evolve", target: "this", card: { var: "e" } },
  },
  devolve: {
    schema: obj({ op: lit("devolve"), target: anyOf(lit("this"), lit("oppActive"), VAR), to: oneOfValues(["hand", "deck"]) },
      "Devolve: put the highest Stage Evolution card of that Pokémon into its owner's hand (or shuffle it into their deck)."),
    describe: (x, d) => `Devolve ${x.target === "oppActive" ? "your opponent's Active Pokémon" : d.ref(x.target)}: ${x.to === "hand" ? "put" : "shuffle"} its highest Stage Evolution card ${x.to === "hand" ? "into its owner's hand" : "into its owner's deck"}`,
    example: { op: "devolve", target: "oppActive", to: "hand" },
  },
  evolveSkip: {
    schema: obj({ op: lit("evolveSkip"), basic: VAR, stage2: VAR }),
    describe: (x, d) => `Evolve ${d.ref(x.basic)} into ${d.ref(x.stage2)}, skipping the Stage 1`,
    example: { op: "evolveSkip", basic: { var: "b" }, stage2: { var: "s2" } },
  },
  addEffect: {
    schema: obj({ op: lit("addEffect"), effect: ref("TimedEffect") }),
    describe: (x, d) => cap(describeTimed(x.effect, d)),
    example: { op: "addEffect", effect: { kind: "damageShield", duration: "oppNextTurn" } },
  },
  if: {
    schema: obj({ op: lit("if"), cond: ref("Cond"), then: arr(ref("Step")), "else?": arr(ref("Step")) }),
    describe: (x, d) => {
      const then = x.then.length === 1 && x.then[0].op === "stop" ? "nothing else happens." : d.steps(x.then);
      return `If ${d.cond(x.cond)}: ${then}${x.else?.length ? ` Otherwise: ${d.steps(x.else)}` : ""}`;
    },
    example: { op: "if", cond: { heads: "c", gte: 1 }, then: [{ op: "condition", target: "oppActive", condition: "Paralyzed" }] },
  },
  forEach: {
    schema: obj({ op: lit("forEach"), in: VAR, as: str, do: arr(ref("Step")) }),
    describe: (x, d) => {
      d.bind(x.as, "that Pokémon");
      return `For each of ${d.ref(x.in)}: ${d.steps(x.do)}`;
    },
    example: { op: "forEach", in: { var: "bench" }, as: "t", do: [{ op: "heal", target: { var: "t" }, amount: 20 }] },
  },
  discardStadium: {
    schema: obj({ op: lit("discardStadium") }, "Discard the Stadium in play (to its owner's discard pile)."),
    describe: () => "Discard the Stadium in play",
    example: { op: "discardStadium" },
  },
  endTurn: { schema: obj({ op: lit("endTurn") }, "This player's turn ends once this effect is done."), describe: () => "Your turn ends", example: { op: "endTurn" } },
  useAttackOf: {
    schema: obj({ op: lit("useAttackOf"), from: VAR, "needEnergy?": bool, "filter?": ref("Filter") },
      "\"Choose 1 of that Pokémon's attacks and use it as this attack\": `from` holds Pokémon in play or Pokémon cards; the player picks one of their printed attacks and it resolves as this Pokémon's attack. needEnergy = only attacks this Pokémon has the Energy for."),
    describe: (x, d) => `${x.filter ? `If ${d.ref(x.from)} is a ${d.filter(x.filter, "Pokémon")}: ` : ""}Choose 1 of ${d.ref(x.from)}'s attacks${x.needEnergy ? " that this Pokémon has the necessary Energy for" : ""} and use it as this attack`,
    example: { op: "useAttackOf", from: { var: "t" } },
  },
  discardPokemon: {
    schema: obj({ op: lit("discardPokemon"), target: VAR }, "Discard that Pokémon and all cards attached to it (not a Knock Out: no Prize cards)."),
    describe: (x, d) => `Discard ${d.ref(x.target)} and all cards attached to it`,
    example: { op: "discardPokemon", target: { var: "t" } },
  },
  reveal: {
    schema: obj({ op: lit("reveal"), cards: VAR }, "Show the chosen cards from your hand; they stay there (move them after, if the card says so)."),
    describe: (x, d) => `Reveal ${d.ref(x.cards)}`,
    example: { op: "reveal", cards: { var: "c" } },
  },
  choosePrize: {
    schema: obj({ op: lit("choosePrize"), as: str, "who?": ref("Who"), label: str }, "1 Prize card that's still face down; vars[as] stays empty when there is none."),
    describe: (x, d) => { d.bind(x.as, "that Prize card"); return `Choose 1 of ${whose(x.who)} face-down Prize cards`; },
    example: { op: "choosePrize", as: "pz", who: "opp", label: "Pilih 1 kartu Hadiah lawan" },
  },
  turnPrizeUp: { schema: obj({ op: lit("turnPrizeUp"), card: VAR }), describe: (x, d) => `Turn ${d.ref(x.card)} face up (it remains face up for the rest of the game)`, example: { op: "turnPrizeUp", card: { var: "pz" } } },
  lookPrize: { schema: obj({ op: lit("lookPrize"), card: VAR }), describe: (x, d) => `Look at ${d.ref(x.card)}`, example: { op: "lookPrize", card: { var: "pz" } } },
  swapPrize: {
    schema: obj({ op: lit("swapPrize"), prize: VAR, hand: VAR }),
    describe: (x, d) => `Switch ${d.ref(x.prize)} with ${d.ref(x.hand)} (that Prize card remains face up)`,
    example: { op: "swapPrize", prize: { var: "pz" }, hand: { var: "h" } },
  },
  renewPrizes: {
    schema: obj({ op: lit("renewPrizes") }),
    describe: () => "Count your Prize cards, shuffle them, and put them on the bottom of your deck. Then, take that many cards from the top of your deck and put them face down as your Prize cards",
    example: { op: "renewPrizes" },
  },
  swapCard: {
    schema: obj({ op: lit("swapCard"), target: MON_REF, card: VAR, to: oneOfValues(["deck", "discard"]) }, "Everything on the Pokémon stays (attached cards, damage counters, Special Conditions, turns in play, effects). No card chosen = nothing happens."),
    describe: (x, d) => `Switch ${d.ref(x.card)} with ${d.ref(x.target)}. Any attached cards, damage counters, Special Conditions, turns in play, and any other effects remain on the new Pokémon. If you switched, put the old card into your ${x.to === "deck" ? "deck" : "discard pile"}`,
    example: { op: "swapCard", target: "this", card: { var: "c" }, to: "deck" },
  },
  useSupporter: {
    schema: obj({ op: lit("useSupporter"), from: VAR }),
    describe: (x, d) => `If ${d.ref(x.from)} is a Supporter card, use the effect of that card as the effect of this attack`,
    example: { op: "useSupporter", from: { var: "c" } },
  },
  sayName: { schema: obj({ op: lit("sayName"), card: VAR }), describe: (x, d) => `Tell your opponent the name of ${d.ref(x.card)} and put it face down in front of you`, example: { op: "sayName", card: { var: "c" } } },
  returnThis: {
    schema: obj({ op: lit("returnThis") }, "Item / Supporter: this card goes to the hand instead of the discard pile."),
    describe: () => "Put this card into your hand instead of the discard pile",
    example: { op: "returnThis" },
  },
  stop: { schema: obj({ op: lit("stop") }, "Stop resolving: nothing else happens."), describe: () => "Nothing else happens", example: { op: "stop" } },
  markUsed: {
    schema: obj({ op: lit("markUsed"), keys: arr(str), "announce?": str }, "Internal (engine-generated); card scripts don't use it."),
    describe: () => "(mark the Ability as used)",
    example: { op: "markUsed", keys: ["x"] },
  },
};

// ------------------------------------------------------------- dispatchers

function tagOf<T extends string>(o: object, registry: Record<T, unknown>): T {
  const t = Object.keys(o).find((k) => k in registry);
  if (!t) throw new Error(`Unknown primitive ${JSON.stringify(o)}`);
  return t as T;
}

function describeTimed(e: TimedEffect, d: Describer): string {
  return (TIMED[e.kind] as Primitive<TimedEffect>).describe(e, d);
}

function describeFilter(f: Filter | undefined, noun = "card"): string {
  if (!f) return noun === "card" ? "cards" : noun;
  if (f.anyOf) return f.anyOf.map((g) => describeFilter({ ...f, anyOf: undefined, ...g }, noun)).join(" or ");
  const pre: string[] = [];
  const post: string[] = [];
  let head = noun;
  if (f.category === "Energy" && f.basicEnergy === false) head = "Special Energy";
  else if (f.basicEnergy) head = `Basic ${typeof f.basicEnergy === "string" ? `${f.basicEnergy} ` : ""}Energy`;
  else if (f.trainerType) head = f.trainerType === "Tool" ? "Pokémon Tool" : f.trainerType;
  else if (f.category === "Energy") head = "Energy";
  else if (f.category === "Trainer") head = "Trainer";
  else if (f.category === "Pokemon" || f.stage || f.type || f.ex !== undefined || f.mega !== undefined || noun === "Pokémon") head = "Pokémon";
  if (f.stage) pre.push(f.stage === "Stage1" ? "Stage 1" : f.stage === "Stage2" ? "Stage 2" : f.stage);
  if (f.type) pre.push(f.type);
  if (f.mega) pre.push("Mega Evolution");
  if (f.ex) head += " ex";
  if (f.ex === false) post.push("that isn't a Pokémon ex");
  if (f.maxHp !== undefined) post.push(`with ${f.maxHp} HP or less`);
  if (f.retreat !== undefined) post.push(`with a Retreat Cost of exactly ${f.retreat}`);
  if (f.ruleBox === false) post.push("that doesn't have a Rule Box");
  if (f.ruleBox === true) post.push("that has a Rule Box");
  if (f.hasEnergy === true) post.push("with Energy attached");
  if (f.hasEnergy === false) post.push("with no Energy attached");
  if (typeof f.hasEnergy === "string") post.push(`with ${f.hasEnergy} Energy attached`);
  if (f.damaged === true) post.push("that has damage counters on it");
  if (f.damaged === false) post.push("with no damage counters");
  if (f.notKey) post.push(`other than ${f.notKey}`);
  if (f.name !== undefined) head = typeof f.name === "string" ? f.name : f.name.join(" or ");
  if (f.nameHas !== undefined) post.push(`that has "${f.nameHas}" in its name`);
  if (f.tag === "V") head += " V";
  else if (f.tag) pre.unshift(f.tag);
  if (f.condition === true) post.push("that is affected by a Special Condition");
  else if (f.condition) post.push(`that is ${f.condition}`);
  if (f.notName) post.push(`except any ${f.notName}`);
  if (f.hasAbility === true) post.push("that has an Ability");
  if (f.hasAbility === false) post.push("that has no Abilities");
  if (f.counters !== undefined) post.push(`that has exactly ${f.counters} damage counters on it`);
  if (f.enteredThisTurn === true) post.push("that was put into play during this turn");
  if (f.enteredThisTurn === false) post.push("that wasn't put into play during this turn");
  if (f.specialEnergy === true) post.push("that has any Special Energy attached");
  if (f.specialEnergy === false) post.push("with no Special Energy attached");
  if (typeof f.specialEnergy === "string") post.push(`that has ${f.specialEnergy} attached`);
  if (f.remainingHpLte !== undefined) post.push(`that has ${f.remainingHpLte} HP or less remaining`);
  if (typeof f.hasTool === "string") post.push(`that has ${f.hasTool} attached`);
  if (f.hasTool === true) post.push("that has a Pokémon Tool attached");
  if (f.hasTool === false) post.push("with no Pokémon Tool attached");
  if (f.hasBasicEnergy === true) post.push("that has any Basic Energy attached");
  if (f.hasBasicEnergy === false) post.push("with no Basic Energy attached");
  if (f.minEnergy !== undefined) post.push(`that has ${f.minEnergy} or more Energy attached`);
  if (f.notTag) post.push(`except ${f.notTag} Pokémon`);
  if (f.abilityName) post.push(`that has the ${f.abilityName} Ability`);
  if (f.notAbilityName) post.push(`that doesn't have the ${f.notAbilityName} Ability`);
  if (f.notNameHas) post.push(`except for ${f.notNameHas} Pokémon`);
  if (f.notType) pre.push(`non-${f.notType}`);
  if (f.attackName) post.push(`that has the ${f.attackName} attack`);
  if (f.resistance) post.push(`that has ${f.resistance} Resistance`);
  if (f.aceSpec) pre.push("ACE SPEC");
  if (f.active === true) post.push("in the Active Spot");
  if (f.active === false) post.push("on the Bench");
  if (f.maxEnergy !== undefined) post.push(`that has ${f.maxEnergy} or less Energy attached`);
  if (f.namedLikeOpp) post.push("with the same name as 1 of your opponent's Pokémon in play");
  if (f.healedThisTurn) post.push("that was healed during this turn");
  if (f.selfKOAbility) post.push("that has an Ability that Knocks Out that Pokémon itself");
  if (f.evolvedThisTurn === true) post.push("that evolved during this turn");
  else if (f.evolvedThisTurn) post.push(`that evolved from ${f.evolvedThisTurn} during this turn`);
  return [...pre, head, ...post].join(" ");
}

function attachedNoun(src: Extract<Source, { attachedTo: unknown }>): string {
  const energy = `${src.special ? "Special " : src.basic ? "Basic " : ""}${src.energy ? `${src.energy} ` : ""}Energy`;
  return src.tools === true ? "Pokémon Tool" : src.tools === "also" ? `Pokémon Tool or ${energy}` : energy;
}

/** Short noun for what a choice picks ("Basic Lightning Energy", "Benched Pokémon"), for later references. */
function nounOf(src: Source, d: Describer): string {
  if ("var" in src) return d.ref(src).replace(/^the chosen /, "");
  if ("evolutionOf" in src) return "card that evolves from it";
  if ("zone" in src) return describeFilter(src.filter, "card");
  if ("pokemon" in src) return src.filter ? describeFilter(src.filter, "Pokémon") : SCOPE_TEXT[src.pokemon].replace(/^(your opponent's|your) /, "");
  if ("attachedTo" in src) return attachedNoun(src);
  return "rareCandyBasic" in src ? "Basic Pokémon" : "Stage 2 card";
}

function describeSource(src: Source, d: Describer): string {
  if ("var" in src) return src.filter ? `${describeFilter(src.filter)} among ${d.ref(src)}` : d.ref(src);
  if ("evolutionOf" in src) return `a card that evolves from ${d.ref(src.evolutionOf)}${src.filter ? ` (${describeFilter(src.filter)})` : ""} from your ${src.zone}`;
  if ("zone" in src) {
    const what = describeFilter(src.filter) + (src.typeOfThisEnergy ? " that are the same type as any Basic Energy attached to this Pokémon" : "");
    const w = whose(src.who);
    switch (src.zone) {
      case "hand": return `${what} from ${w} hand`;
      case "deck": return `${what} from ${w} deck`;
      case "discard": return `${what} from ${w} discard pile`;
      case "deckTop": return `${what} from the top ${d.amount(src.count ?? 1)} cards of ${w} deck`;
      case "deckBottom": return `${what} from the bottom ${d.amount(src.count ?? 1)} cards of ${w} deck`;
    }
  }
  if ("pokemon" in src) {
    const other = `${src.leastHp ? " that has the least HP remaining" : ""}${src.exclude ? ` other than ${d.ref({ var: src.exclude })}` : ""}${src.notThis ? ", except for this Pokémon" : ""}`;
    if (!src.filter) return SCOPE_TEXT[src.pokemon] + other;
    return `${describeFilter(src.filter, "Pokémon")} among ${SCOPE_TEXT[src.pokemon]}${other}`;
  }
  if ("attachedTo" in src) {
    const on = typeof src.attachedTo === "string" ? SCOPE_TEXT[src.attachedTo] : d.ref(src.attachedTo);
    return `${attachedNoun(src)} attached to ${on}${src.notThis ? " other than this Pokémon" : ""}`;
  }
  if ("rareCandyBasic" in src) return "Basic Pokémon in play that a Stage 2 card in your hand evolves from";
  return `Stage 2 card from your hand that evolves from ${d.ref({ var: src.rareCandyStage2For })}`;
}

function newDescriber(): Describer {
  const names = new Map<string, string>();
  const d: Describer = {
    amount: (a) => (typeof a === "number" ? String(a) : (AMOUNTS[tagOf(a, AMOUNTS)] as Primitive<Amount>).describe(a, d)),
    cond: (c) => (CONDS[tagOf(c, CONDS)] as Primitive<Cond>).describe(c, d),
    steps: (steps) => steps.map((x) => sentence((STEPS[x.op] as Primitive<Step>).describe(x, d))).join(" "),
    filter: describeFilter,
    source: (src) => describeSource(src, d),
    ref: (r) => (r === "this" ? "this Pokémon" : names.get(r.var) ?? `[${r.var}]`),
    bind: (name, noun) => void names.set(name, noun),
  };
  return d;
}

/** One primitive, alone (for tests and the drafting prompt's primitive list). */
export function describeStep(step: Step): string {
  return newDescriber().steps([step]);
}

const TRIGGER_TEXT: Record<TriggerEvent, string> = {
  evolvedInto: "When you play this Pokémon from your hand to evolve 1 of your Pokémon during your turn",
  energyAttached: "When you attach an Energy card from your hand to this Pokémon",
  damagedByAttack: "If this Pokémon is in the Active Spot and is damaged by an attack from your opponent's Pokémon",
  knockedOut: "If this Pokémon is Knocked Out by damage from an attack from your opponent's Pokémon",
  checkup: "During Pokémon Checkup",
  endOfTurn: "At the end of your turn",
  movedToActive: "When this Pokémon moves from your Bench to the Active Spot during your turn",
  movedToBench: "When this Pokémon moves from the Active Spot to your Bench during your turn",
  allyMovedToActive: "When 1 of your other Pokémon moves from your Bench to the Active Spot during your turn",
  allyEnergyAttached: "Whenever you attach an Energy card from your hand to 1 of your Pokémon",
  oppMovedToBench: "Whenever your opponent's Active Pokémon moves to the Bench during their turn",
  oppEnergyAttached: "Whenever your opponent attaches an Energy card from their hand to 1 of their Pokémon",
  oppEvolved: "Whenever your opponent plays a Pokémon from their hand to evolve 1 of their Pokémon during their turn",
  allyKnockedOut: "When 1 of your Pokémon is Knocked Out by damage from an attack from your opponent's Pokémon",
  milled: "During your opponent's turn, if this Pokémon is discarded from your deck by an effect of an attack or Ability from your opponent's Pokémon, or by an effect of your opponent's Item or Supporter cards",
};

/** What the variables a trigger starts with hold (effects/triggers.ts). */
function bindTrigger(on: TriggerEvent | undefined, d: Describer): void {
  if (on === "damagedByAttack" || on === "knockedOut") d.bind("attacker", "the Attacking Pokémon");
  if (on === "damagedByAttack") d.bind("damage", "the damage done");
  if (on === "allyKnockedOut") d.bind("attached", "the Energy attached to that Pokémon");
  if (on === "knockedOut") {
    d.bind("attached", "the Energy that was attached to this Pokémon");
    d.bind("stack", "this Pokémon's cards");
  }
  if (on === "energyAttached" || on === "allyEnergyAttached" || on === "oppEnergyAttached") d.bind("energy", "that Energy");
  d.bind("mon", "that Pokémon");
  d.bind("promoted", "the new Active Pokémon");
}

function describeAbility(a: AbilityDef, d: Describer): string {
  if (a.kind === "trigger") {
    bindTrigger(a.on, d);
    const when = a.on ? TRIGGER_TEXT[a.on] : "When triggered";
    const limit = `${a.oncePerTurn ? " (once per turn)" : ""}${a.sharedLimit ? ` (only 1 "${a.sharedLimit}" Ability each turn)` : ""}`;
    const cond = a.cond ? ` and ${d.cond(a.cond)}` : "";
    return `Ability ${a.name}: ${when}${cond}${a.optional ? ", you may use this Ability" : ""}${limit}. ${d.steps(a.steps ?? [])}${a.noStack ? " The effect of this Ability doesn't stack." : ""}`.trim();
  }
  if (a.kind === "fromHand") {
    const cond = a.cond ? `, and if ${d.cond(a.cond)}` : "";
    return `Ability ${a.name}: Once during your turn, if this Pokémon is in your hand${cond}, you may use this Ability. ${a.discard ? "Discard this card" : "Put this Pokémon onto your Bench"}. ${d.steps(a.steps ?? [])}`.trim();
  }
  if (a.kind === "setup") return `Ability ${a.name}: If this Pokémon is in your hand when you are setting up to play, you may put it face down in the Active Spot.`;
  const kind = a.kind === "passive" ? "" : a.kind === "onBench"
    ? "When you play this Pokémon from your hand onto your Bench during your turn, you may use this Ability. "
    : a.oncePerTurn === false ? "As often as you like during your turn, you may use this Ability. " : "Once during your turn, you may use this Ability. ";
  const limit = a.sharedLimit ? `You can't use more than 1 "${a.sharedLimit}" Ability each turn. ` : "";
  const cond = a.cond ? `Only if ${d.cond(a.cond)}. ` : "";
  const mods = (a.modifiers ?? []).map((m) => sentence(cap(describeModifier(m, d)))).join(" ");
  return `Ability ${a.name}: ${kind}${limit}${cond}${d.steps(a.steps ?? [])}${mods}`.trim();
}

/** The script rendered back to English card text, one line per piece (L2 verification). */
export function describeScript(sc: CardScript): string[] {
  const out: string[] = [];
  for (const a of sc.abilities ?? []) out.push(describeAbility(a, newDescriber()));
  for (const [i, atk] of Object.entries(sc.attacks ?? {})) {
    const d = newDescriber();
    const alt = (atk.altCost ? `If ${d.cond(atk.altCost.if)}, this attack costs ${atk.altCost.cost.map((t) => `{${t}}`).join("") || "nothing"}. ` : "")
      + (atk.costLess ? `${atk.costLess.ability ? `While the ${atk.costLess.ability} Ability works, t` : "T"}his attack costs N fewer {${atk.costLess.type}} Energy, where N is ${d.amount(atk.costLess.per)}. ` : "");
    out.push(`Attack ${Number(i) + 1}: ${alt}${atk.firstTurn ? "You can use this attack during your first turn even if you go first. " : ""}${atk.cond ? `You can use this attack only if ${d.cond(atk.cond)}. ` : ""}${d.steps(atk.steps)}`);
  }
  if (sc.trainer) {
    const d = newDescriber();
    out.push(`Trainer: ${sc.trainer.firstTurnOk ? "You can play this card during your first turn even if you go first. " : ""}${sc.trainer.cond ? `You can play this card only if ${d.cond(sc.trainer.cond)}. ` : ""}${d.steps(sc.trainer.steps)}`);
  }
  if (sc.tool) {
    const d = newDescriber();
    const who = sc.tool.holder ? `The ${describeFilter(sc.tool.holder, "Pokémon")} this card is attached to` : "The Pokémon this card is attached to";
    const parts = (sc.tool.modifiers ?? []).map((m) => sentence(describeModifier(m, d)));
    if (sc.tool.attacks) parts.push("can use the attack on this card. (You still need the necessary Energy to use this attack.)");
    for (const tr of sc.tool.triggers ?? []) {
      const td = newDescriber();
      bindTrigger(tr.on, td);
      const when = tr.on === "endOfTurn" ? "At the end of your turn"
        : tr.on === "knockedOut" ? "If that Pokémon is Knocked Out by damage from an attack from your opponent's Pokémon"
        : "If that Pokémon is in the Active Spot and is damaged by an attack from your opponent's Pokémon (even if it is Knocked Out)";
      parts.push(`${when}${tr.cond ? ` and ${td.cond(tr.cond)}` : ""}${tr.optional ? ", you may use this card" : ""}: ${td.steps(tr.steps)}${tr.discard ? " Then, discard this card." : ""}`.trim());
    }
    out.push(`Tool: ${who}: ${parts.join(" ")}`);
    for (const [i, atk] of Object.entries(sc.tool.attacks ?? {})) out.push(`Tool attack ${Number(i) + 1}: ${newDescriber().steps(atk.steps)}`);
  }
  if (sc.stadium) {
    const d = newDescriber();
    const mods = (sc.stadium.modifiers ?? []).map((x) => {
      const text = describeModifier(x.mod, d);
      return sentence(cap(x.to ? `Each ${describeFilter(x.to, "Pokémon")} in play (both yours and your opponent's): ${text}` : text));
    });
    const act = sc.stadium.activated;
    if (act) mods.push(`Once during each player's turn, that player may use this card${act.cond ? ` if ${d.cond(act.cond)}` : ""}: ${d.steps(act.steps)}`);
    const ob = sc.stadium.onBench;
    if (ob) mods.push(`Whenever any player puts a ${describeFilter(ob.to, "Pokémon")} onto their Bench during their turn: ${d.steps(ob.steps)}`);
    if (sc.stadium.benchSize) {
      const b = sc.stadium.benchSize;
      mods.push(`Each player who has any ${describeFilter(b.while, "Pokémon")} in play can have up to ${b.n} Pokémon on their Bench. If a player no longer has any, that player discards Pokémon from their Bench until they have 5. When this card leaves play, both players discard Pokémon from their Bench until they have 5.`);
    }
    if (sc.stadium.evolveSameTurn) {
      const f = describeFilter(sc.stadium.evolveSameTurn, "Pokémon");
      mods.push(`Each player's ${f} can evolve into ${f} during the turn they play those Pokémon, except during their first turn.`);
    }
    if (sc.stadium.over) mods.unshift(`You can put this card into play only if you discard a ${sc.stadium.over} in play, and you can put this card into play during the same turn you play ${sc.stadium.over}.`);
    if (sc.stadium.staysConfused) mods.push("Confused Pokémon (both yours and your opponent's) don't recover from that Special Condition when they evolve or devolve.");
    out.push(`Stadium: ${mods.join(" ")}`);
  }
  if (sc.energy?.modifiers) {
    const d = newDescriber();
    const who = sc.energy.holder ? `The ${describeFilter(sc.energy.holder, "Pokémon")} this card is attached to` : "The Pokémon this card is attached to";
    out.push(`Energy: ${who}: ${sc.energy.modifiers.map((m) => sentence(describeModifier(m, d))).join(" ")}`);
  }
  if (sc.energy?.returnAfterAttack) {
    const back = sc.energy.returnAfterAttack === "hand" ? "put this card from your discard pile into your hand" : "attach this card from your discard pile to that Pokémon";
    out.push(`Energy: If this card is discarded by an effect of an attack used by the Pokémon this card is attached to, ${back} after attacking.`);
  }
  if (sc.energy?.provides) {
    const units = (u: EnergyType[][]) => u.map((x) => (x.length >= 9 ? "1 Energy of every type" : x.join(" or "))).join(" + ");
    out.push(`Energy: This card provides ${sc.energy.provides.map((x) => `${units(x.units)}${x.if ? ` while attached to a ${describeFilter(x.if, "Pokémon")}` : ""}`).join(", otherwise ")} Energy.`);
  }
  if (sc.energy?.attachTo) out.push(`Energy: This card can only be attached to a ${describeFilter(sc.energy.attachTo, "Pokémon")}. If it is attached to anything else, discard this card.`);
  if (sc.energy?.discardAtEndOfTurn) out.push("Energy: Discard this card at the end of your turn.");
  if (sc.onlyBy) out.push(`Put this Pokémon into play only with the effect of the ${sc.onlyBy} Ability.`);
  if (sc.staysInDiscard) out.push("This card can't be put into your hand or deck from the discard pile.");
  if (sc.energy?.onAttachFromHand) {
    const d = newDescriber();
    const on = sc.energy.onAttachFromHand;
    out.push(`Energy: When you attach this card from your hand to ${on.if ? `a ${describeFilter(on.if, "Pokémon")}` : "a Pokémon"}: ${d.steps(on.steps)}`);
  }
  return out;
}

/** describeScript for a scripted card key. */
export const describeCard = (key: string): string[] => (SCRIPTS[key] ? describeScript(SCRIPTS[key]) : []);

// ------------------------------------------------------------------- schema

const union = (reg: Record<string, Primitive<unknown>>) => ({ oneOf: Object.values(reg).map((p) => p.schema) });

/** obj()-style optional keys as plain properties. */
const optional = (props: Record<string, JsonSchema>) => obj(props).properties;

/** JSON Schema for a CardScript: every registered primitive, nothing else. */
export function cardScriptSchema(): JsonSchema {
  const stepsWithoutInternal = Object.fromEntries(Object.entries(STEPS).filter(([op]) => op !== "markUsed"));
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $defs: {
      ...SHARED_DEFS,
      Amount: { anyOf: [int, union(AMOUNTS as Record<string, Primitive<unknown>>)] },
      Cond: union(CONDS as Record<string, Primitive<unknown>>),
      Step: union(stepsWithoutInternal as Record<string, Primitive<unknown>>),
      TimedEffect: union(TIMED as Record<string, Primitive<unknown>>),
      Modifier: { oneOf: Object.values(MODIFIERS).map((p) => ({ ...p.schema, properties: { ...p.schema.properties, ...optional(REACH) } })) },
      AbilityDef: obj({
        name: str,
        kind: oneOfValues(["activated", "onBench", "passive", "trigger", "fromHand", "setup"]),
        "discard?": lit(true),
        "on?": oneOfValues(Object.keys(TRIGGER_TEXT)),
        "optional?": bool,
        "oncePerTurn?": bool,
        "sharedLimit?": str,
        "noStack?": lit(true),
        "cond?": ref("Cond"),
        "steps?": arr(ref("Step")),
        "modifiers?": arr(ref("Modifier")),
        "quick?": obj({ card: str, target: str }),
      }),
      CardScript: obj({
        "staysInDiscard?": lit(true),
        "onlyBy?": str,
        "attacks?": { type: "object", description: "Attack index (\"0\", \"1\") → { steps, firstTurn?, cond?, altCost? }. firstTurn: true = \"You can use this attack during your first turn even if you go first\". cond = the attack can only be used when it holds. altCost { if, cost } = while `if` holds the attack costs `cost` instead. costLess { type, per, ability? } = `per` fewer `type` symbols (only while that Ability works)." },
        "abilities?": arr(ref("AbilityDef")),
        "trainer?": obj({ "cond?": ref("Cond"), steps: arr(ref("Step")), "firstTurnOk?": bool }, "Item / Supporter. firstTurnOk = a Supporter that can be played during the first turn of the player going first."),
        "tool?": obj({
          "holder?": ref("Filter"),
          "modifiers?": arr(ref("Modifier")),
          "triggers?": arr(obj({
            on: oneOfValues(["damagedByAttack", "knockedOut", "endOfTurn"]), "cond?": ref("Cond"), "optional?": bool, steps: arr(ref("Step")), "discard?": bool,
          }, "Runs when it happens to the Pokémon this Tool is attached to (vars: attacker). discard = then discard this Tool.")),
          "attacks?": { type: "object", description: "Index of the attack printed on this Tool (\"0\") → { steps }: the Pokémon it's attached to can use it." },
        }, "Pokémon Tool. holder = it only works while attached to a Pokémon matching this filter."),
        "energy?": obj({
          "onAttachFromHand?": obj({ "if?": ref("Filter"), steps: arr(ref("Step")) }),
          "modifiers?": arr(ref("Modifier")),
          "holder?": ref("Filter"),
          "returnAfterAttack?": anyOf(bool, lit("hand")),
          "provides?": arr(obj({ "if?": ref("Filter"), units: arr(arr(ref("EnergyType"))) })),
          "attachTo?": ref("Filter"),
          "discardAtEndOfTurn?": lit(true),
        }, "Special Energy. provides = one entry per unit of Energy (the types it can be); the first whose if matches its Pokémon applies. attachTo = can only be attached to a matching Pokémon. returnAfterAttack: \"hand\" = to the hand instead. returnAfterAttack = when an effect of an attack used by its Pokémon discards it, it's attached back to that Pokémon after attacking. modifiers apply to the Pokémon it's attached to (only while it matches holder)."),
        "stadium?": obj({
          "modifiers?": arr(obj({ "to?": ref("Filter"), mod: ref("Modifier") })),
          "activated?": obj({ "cond?": ref("Cond"), steps: arr(ref("Step")) }),
          "onBench?": obj({ "to?": ref("Filter"), steps: arr(ref("Step")) }, "Whenever any player puts a matching Pokémon onto their Bench during their turn: steps run for that player, `this` = that Pokémon."),
          "evolveSameTurn?": ref("Filter"),
          "over?": str,
          "staysConfused?": lit(true),
          "benchSize?": obj({ n: int, while: ref("Filter") }, "Each player with a Pokémon matching `while` in play can have up to n Benched Pokémon; when that stops they discard down to 5."),
        }, "Stadium: modifiers apply to each matching Pokémon in play (both players'); activated = once during each player's turn. evolveSameTurn = each player's Pokémon matching it can evolve into Pokémon matching it during the turn they play them (not on a first turn)."),
      }),
    },
    $ref: "#/$defs/CardScript",
  };
}

const SCHEMA = cardScriptSchema();
const ATTACK_SCHEMA = obj({ steps: arr(ref("Step")), "firstTurn?": bool, "cond?": ref("Cond"), "altCost?": obj({ if: ref("Cond"), cost: arr(ref("EnergyType")), "ability?": str }), "costLess?": obj({ type: ref("EnergyType"), per: ref("Amount"), "ability?": str }) });

/** Problems with a drafted script (empty = it fits the DSL). */
export function validateScript(sc: unknown): string[] {
  const errors = validate(SCHEMA, sc);
  // `attacks` (and a Tool's) are keyed by index: check each value against { steps } with the same $defs.
  const check = (attacks: unknown, at: string) => {
    if (!attacks || typeof attacks !== "object") return;
    for (const [i, a] of Object.entries(attacks)) {
      if (!/^\d+$/.test(i)) errors.push(`${at}: key "${i}" is not an attack index`);
      errors.push(...validate({ ...ATTACK_SCHEMA, $defs: SCHEMA.$defs }, a).map((e) => e.replace(/^\$/, `${at}.${i}`)));
    }
  };
  const x = sc as { attacks?: unknown; tool?: { attacks?: unknown } } | null;
  check(x?.attacks, "$.attacks");
  check(x?.tool?.attacks, "$.tool.attacks");
  return errors;
}
