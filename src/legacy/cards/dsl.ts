/**
 * Declarative card-effect DSL.
 *
 * Card behaviour is authored as a SERIALIZABLE intermediate representation (IR):
 * a list of plain `Op` objects produced by the typed builders below. One generic
 * interpreter (`compileEffect`) turns an `Op[]` into the exact same resumable
 * `EffectFn` the engine's effect runner already drives — so the rest of the
 * engine (effectRunner, actions, the PendingChoice step-machine) is untouched.
 *
 * Why a data IR rather than per-card closures: it scales to the full card pool
 * (G→J) without bespoke TypeScript per card, can be validated/generated, and the
 * builders give type-safe, autocompleting authoring. Cards the IR can't yet
 * express keep working by supplying a raw `EffectFn`/`AttackFn` (escape hatch).
 *
 * Resume model: the interpreter walks a flat `Op[]`, carrying a program counter
 * (`__pc`) and scratch values in the choice `payload` between pauses. A pausing
 * op (a search/choice) returns a `ChoiceRequest`; on resume it consumes the
 * player's selection and execution continues from the next op.
 */

import type {
  CardDef,
  ChoicePayload,
  EnergyType,
  GameState,
  PlayerId,
  PokemonCardDef,
} from "@/legacy/engine/types";
import {
  type AttackFn,
  type CardImpl,
  type ChoiceRequest,
  type EffectContext,
  type EffectFn,
  type EffectResult,
  basicEnergyOfType,
  board,
  deckToBench,
  deckToHand,
  deckUidsWhere,
  findInPlay,
  isBasicEnergyDef,
  isPokemonDef,
  shuffleDeck,
} from "@/legacy/engine/effects";
import { opponentOf } from "@/legacy/engine/helpers";

// ---------------------------------------------------------------------------
// IR — selectors, counts, predicates (all plain serializable data)
// ---------------------------------------------------------------------------

/** A declarative card filter. Every field that is set must match. */
export interface CardPredicate {
  supertype?: "Pokémon" | "Trainer" | "Energy";
  stage?: "Basic" | "Stage 1" | "Stage 2";
  trainerType?: "Item" | "Supporter" | "Stadium" | "Pokémon Tool";
  /** Matches any Basic Energy card. */
  basicEnergy?: boolean;
  /** Matches a Basic Energy that provides this type (e.g. Lightning). */
  energyType?: EnergyType;
  /** Max HP (inclusive) — Pokémon only. */
  maxHp?: number;
  /** Pokémon whose printed types include this. */
  pokemonType?: EnergyType;
}

/** A number, or a value scaled from game state (e.g. "+30 per opponent Prize"). */
export type CountExpr =
  | number
  | {
      per: "opponentPrizesTaken" | "selfPrizesRemaining" | "ownBenchCount";
      times?: number;
      plus?: number;
    };

export interface Range {
  min: number;
  max: number;
}

/** Damage = base, optionally plus a scaled bonus. */
export type DamageExpr = number | { base: number; plus: CountExpr };

// ---------------------------------------------------------------------------
// IR — operations
// ---------------------------------------------------------------------------

export type Op =
  // synchronous
  | { op: "draw"; n: CountExpr }
  | { op: "discardHand" }
  | { op: "shuffleDeck" }
  | { op: "attachStored"; from: "discard"; energies: string; target: string }
  | { op: "stopUnlessBench" }
  | { op: "stopUnlessChosen"; key: string }
  // pausing (request a choice, then apply on resume)
  | { op: "searchToBench"; filter: CardPredicate; count: Range; prompt: string }
  | { op: "searchToHand"; filter: CardPredicate; count: Range; prompt: string }
  | { op: "discardFromHand"; count: Range; prompt: string }
  | { op: "chooseFromDiscard"; filter: CardPredicate; count: Range; as: string; prompt: string }
  | { op: "chooseBench"; as: string; prompt: string };

const PAUSING = new Set([
  "searchToBench",
  "searchToHand",
  "discardFromHand",
  "chooseFromDiscard",
  "chooseBench",
]);

// ---------------------------------------------------------------------------
// Typed builders — return plain IR objects
// ---------------------------------------------------------------------------

export const draw = (n: CountExpr): Op => ({ op: "draw", n });
export const discardHand = (): Op => ({ op: "discardHand" });
export const reshuffle = (): Op => ({ op: "shuffleDeck" });
export const stopUnlessBench = (): Op => ({ op: "stopUnlessBench" });
export const stopUnlessChosen = (key: string): Op => ({ op: "stopUnlessChosen", key });

export const searchToBench = (filter: CardPredicate, count: Range, prompt: string): Op => ({
  op: "searchToBench",
  filter,
  count,
  prompt,
});
export const searchToHand = (filter: CardPredicate, count: Range, prompt: string): Op => ({
  op: "searchToHand",
  filter,
  count,
  prompt,
});
export const discardFromHand = (count: Range, prompt: string): Op => ({
  op: "discardFromHand",
  count,
  prompt,
});
export const chooseFromDiscard = (
  filter: CardPredicate,
  count: Range,
  as: string,
  prompt: string,
): Op => ({ op: "chooseFromDiscard", filter, count, as, prompt });
export const chooseBench = (as: string, prompt: string): Op => ({ op: "chooseBench", as, prompt });
export const attachStored = (energies: string, target: string): Op => ({
  op: "attachStored",
  from: "discard",
  energies,
  target,
});

/** Common predicates. */
export const BASIC_POKEMON: CardPredicate = { supertype: "Pokémon", stage: "Basic" };
export const ANY_POKEMON: CardPredicate = { supertype: "Pokémon" };
export const BASIC_ENERGY: CardPredicate = { basicEnergy: true };

// ---------------------------------------------------------------------------
// Predicate / count evaluation
// ---------------------------------------------------------------------------

function predToFn(p: CardPredicate): (d: CardDef) => boolean {
  return (d) => {
    if (p.supertype && d.supertype !== p.supertype) return false;
    if (p.stage && !(isPokemonDef(d) && d.stage === p.stage)) return false;
    if (p.trainerType && !(d.supertype === "Trainer" && d.trainerType === p.trainerType)) return false;
    if (p.basicEnergy && !isBasicEnergyDef(d)) return false;
    if (p.energyType && !basicEnergyOfType(p.energyType)(d)) return false;
    if (p.maxHp !== undefined && !(isPokemonDef(d) && (d as PokemonCardDef).hp <= p.maxHp)) return false;
    if (p.pokemonType && !(isPokemonDef(d) && (d as PokemonCardDef).types.includes(p.pokemonType)))
      return false;
    return true;
  };
}

function evalCount(expr: CountExpr, state: GameState, player: PlayerId): number {
  if (typeof expr === "number") return expr;
  let base = 0;
  switch (expr.per) {
    case "opponentPrizesTaken":
      base = state.players[opponentOf(player)].prizesTaken;
      break;
    case "selfPrizesRemaining":
      base = state.players[player].prizes.length;
      break;
    case "ownBenchCount":
      base = state.players[player].bench.length;
      break;
  }
  return base * (expr.times ?? 1) + (expr.plus ?? 0);
}

const allDeckUids = (b: { deck: { uid: string }[] }) => b.deck.map((c) => c.uid);

// ---------------------------------------------------------------------------
// Interpreter
// ---------------------------------------------------------------------------

const DONE: EffectResult = { done: true };

/** Build the ChoiceRequest for a pausing op from current state + scratch. */
function buildChoice(op: Op, ctx: EffectContext): ChoiceRequest | null {
  const b = board(ctx.state, ctx.player);
  switch (op.op) {
    case "searchToBench":
    case "searchToHand": {
      const candidates = deckUidsWhere(b, predToFn(op.filter));
      const room = op.op === "searchToBench" ? 5 - b.bench.length : op.count.max;
      return {
        prompt: op.prompt,
        zone: "deck",
        candidates,
        displayCandidates: allDeckUids(b),
        min: op.count.min,
        max: Math.max(0, Math.min(op.count.max, room)),
      };
    }
    case "discardFromHand":
      return {
        prompt: op.prompt,
        zone: "hand",
        candidates: b.hand.map((c) => c.uid),
        min: op.count.min,
        max: op.count.max,
      };
    case "chooseFromDiscard":
      return {
        prompt: op.prompt,
        zone: "discard",
        candidates: b.discard.filter((c) => predToFn(op.filter)(c.def)).map((c) => c.uid),
        min: op.count.min,
        max: op.count.max,
      };
    case "chooseBench":
      return {
        prompt: op.prompt,
        zone: "in-play",
        candidates: b.bench.map((p) => p.uid),
        min: 1,
        max: 1,
      };
    default:
      return null;
  }
}

/** Apply a resolved selection to its pausing op. */
function applyChoice(op: Op, ctx: EffectContext, scratch: ChoicePayload, selection: string[]): void {
  const b = board(ctx.state, ctx.player);
  switch (op.op) {
    case "searchToBench":
      for (const uid of selection) deckToBench(b, uid);
      break;
    case "searchToHand":
      for (const uid of selection) deckToHand(b, uid);
      break;
    case "discardFromHand":
      for (const uid of selection) {
        const i = b.hand.findIndex((c) => c.uid === uid);
        if (i !== -1) b.discard.push(b.hand.splice(i, 1)[0]);
      }
      break;
    case "chooseFromDiscard":
      scratch[op.as] = selection;
      break;
    case "chooseBench":
      scratch[op.as] = selection[0] ?? "";
      break;
  }
}

/** Run a synchronous op. Returns true to halt the whole effect (early "done"). */
function runSync(op: Op, ctx: EffectContext, scratch: ChoicePayload): boolean {
  const b = board(ctx.state, ctx.player);
  switch (op.op) {
    case "draw": {
      const n = evalCount(op.n, ctx.state, ctx.player);
      for (let i = 0; i < n && b.deck.length > 0; i++) b.hand.push(b.deck.shift()!);
      return false;
    }
    case "discardHand":
      b.discard.push(...b.hand);
      b.hand = [];
      return false;
    case "shuffleDeck":
      shuffleDeck(ctx.state, ctx.player, ctx.rng);
      return false;
    case "stopUnlessBench":
      return b.bench.length === 0;
    case "stopUnlessChosen": {
      const v = scratch[op.key];
      return !v || (Array.isArray(v) && v.length === 0);
    }
    case "attachStored": {
      const target = findInPlay(b, String(scratch[op.target] ?? ""));
      const energies = (scratch[op.energies] as string[]) ?? [];
      for (const uid of energies) {
        const i = b.discard.findIndex((c) => c.uid === uid);
        if (target && i !== -1) target.attachedEnergy.push(b.discard.splice(i, 1)[0]);
      }
      return false;
    }
    default:
      return false;
  }
}

const PC = "__pc";

/** Turn a program (Op[]) into a resumable EffectFn the engine's runner drives. */
export function compileEffect(program: Op[]): EffectFn {
  return (ctx: EffectContext): EffectResult => {
    const scratch: ChoicePayload = { ...ctx.payload };
    let pc = ctx.step === 0 ? 0 : Number(scratch[PC] ?? 0);
    delete scratch[PC];

    // Resuming: the pausing op at `pc` produced this selection — apply and move on.
    if (ctx.step > 0 && pc < program.length) {
      applyChoice(program[pc], ctx, scratch, ctx.selection);
      pc += 1;
    }

    while (pc < program.length) {
      const op = program[pc];
      if (PAUSING.has(op.op)) {
        const choice = buildChoice(op, ctx);
        if (choice && !(choice.candidates.length === 0 && choice.min === 0)) {
          return { choice: { ...choice, payload: { ...scratch, [PC]: pc } } };
        }
        // Optional choice with nothing to pick: treat as "chose nothing" and continue.
        applyChoice(op, ctx, scratch, []);
      } else if (runSync(op, ctx, scratch)) {
        return DONE;
      }
      pc += 1;
    }
    return DONE;
  };
}

/** Compile a DamageExpr into the engine's AttackFn (base damage before W/R). */
export function damage(expr: DamageExpr): AttackFn {
  return ({ state, player }) => {
    if (typeof expr === "number") return expr;
    return expr.base + evalCount(expr.plus, state, player);
  };
}

// ---------------------------------------------------------------------------
// Gates (canPlay / canUseAbility) — small, composable predicates
// ---------------------------------------------------------------------------

export const benchNotFull =
  () =>
  (state: GameState, player: PlayerId): boolean =>
    board(state, player).bench.length < 5;

export const handSizeAtLeast =
  (n: number) =>
  (state: GameState, player: PlayerId): boolean =>
    board(state, player).hand.length >= n;

/** Ability gate: optionally once-per-turn (by ability name) and/or first-turn-only. */
export const abilityGate =
  (opts: { oncePerTurn?: string; firstTurnOnly?: boolean }) =>
  (state: GameState, uid: string, player: PlayerId): boolean => {
    const p = findInPlay(board(state, player), uid);
    if (!p) return false;
    if (opts.oncePerTurn && p.abilitiesUsedThisTurn.includes(opts.oncePerTurn)) return false;
    if (opts.firstTurnOnly && !(state.activePlayer === player && state.turn <= 2)) return false;
    return true;
  };

// ---------------------------------------------------------------------------
// card() factory — assembles a CardImpl from declarative spec + escape hatches
// ---------------------------------------------------------------------------

/** An effect field: either a declarative program or a raw EffectFn (escape hatch). */
type EffectSpec = Op[] | EffectFn;
type DamageSpec = DamageExpr | AttackFn;

interface CardSpec {
  canPlay?: CardImpl["canPlay"];
  canUseAbility?: CardImpl["canUseAbility"];
  onPlay?: EffectSpec;
  ability?: EffectSpec;
  onEvolve?: EffectSpec;
  attacks?: Record<string, { damage?: DamageSpec; effect?: EffectSpec }>;
}

const asEffect = (spec: EffectSpec): EffectFn =>
  typeof spec === "function" ? spec : compileEffect(spec);
const asDamage = (spec: DamageSpec): AttackFn =>
  typeof spec === "function" ? spec : damage(spec);

/**
 * Build a CardImpl from a declarative spec. Each effect/damage field may be
 * declarative IR or a raw function, so a single card can mix the data-driven
 * model with an imperative escape hatch for the parts the IR can't express yet.
 */
export function card(spec: CardSpec): CardImpl {
  const impl: CardImpl = {};
  if (spec.canPlay) impl.canPlay = spec.canPlay;
  if (spec.canUseAbility) impl.canUseAbility = spec.canUseAbility;
  if (spec.onPlay) impl.onPlay = asEffect(spec.onPlay);
  if (spec.ability) impl.ability = asEffect(spec.ability);
  if (spec.onEvolve) impl.onEvolve = asEffect(spec.onEvolve);
  if (spec.attacks) {
    impl.attacks = {};
    for (const [name, atk] of Object.entries(spec.attacks)) {
      impl.attacks[name] = {
        damage: atk.damage !== undefined ? asDamage(atk.damage) : undefined,
        effect: atk.effect !== undefined ? asEffect(atk.effect) : undefined,
      };
    }
  }
  return impl;
}
