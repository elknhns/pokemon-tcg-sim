/**
 * Card-effect framework.
 *
 * Effects are small step-machines. An effect runs against a (mutable, already
 * cloned) GameState and either completes (`{ done: true }`) or requests player
 * input (`{ choice }`). When it requests a choice, the engine stores a
 * serializable PendingChoice; once the player resolves it, the effect is
 * re-invoked at the next step with the chosen uids and any carried `payload`.
 *
 * Effects never import the full card database — they operate only on cards
 * already present in GameState, keeping the client bundle small.
 */

import type {
  CardDef,
  CardInstance,
  ChoicePayload,
  ChoiceZone,
  EnergyType,
  GameState,
  InPlayPokemon,
  PlayerBoard,
  PlayerId,
  PokemonCardDef,
} from "./types";
import { shuffle, type Rng } from "./rng";

// ---------------------------------------------------------------------------
// Effect types
// ---------------------------------------------------------------------------

export interface ChoiceRequest {
  prompt: string;
  zone: ChoiceZone;
  candidates: string[];
  /** uids to display including non-selectable ones (shown greyed out). */
  displayCandidates?: string[];
  min: number;
  max: number;
  payload?: ChoicePayload;
}

export type EffectResult = { done: true } | { choice: ChoiceRequest };

export interface EffectContext {
  state: GameState;
  player: PlayerId;
  /** The instance uid that triggered the effect (hand card or in-play Pokémon). */
  sourceUid: string;
  step: number;
  /** uids chosen for the previous step's request (empty on step 0). */
  selection: string[];
  payload: ChoicePayload;
  rng: Rng;
}

export type EffectFn = (ctx: EffectContext) => EffectResult;

export interface AttackContext {
  state: GameState;
  player: PlayerId;
  attackerUid: string;
  rng: Rng;
}

/** Returns the base damage to deal; may also mutate state for synchronous effects. */
export type AttackFn = (ctx: AttackContext) => number;

export interface AttackImpl {
  /** Base damage to the defender (before Weakness/Resistance). Default: printed.
   *  May also apply synchronous side effects (self-damage, coin flips, etc.). */
  damage?: AttackFn;
  /** Optional follow-up that may require player input (e.g. choose a target).
   *  Runs after damage, via the effect queue, and can pause the turn. */
  effect?: EffectFn;
}

export interface CardImpl {
  onPlay?: EffectFn;
  ability?: EffectFn;
  onEvolve?: EffectFn;
  attacks?: Record<string, AttackImpl>;
  /** Gate for whether the ability may be activated right now. */
  canUseAbility?: (state: GameState, pokemonUid: string, player: PlayerId) => boolean;
  /**
   * Gate for whether this card (Trainer) can be played at all right now — e.g.
   * Nest Ball needs Bench space, Ultra Ball needs 2 other cards to discard.
   * When it returns false the card is greyed out and cannot be played (so it is
   * never wasted into the discard).
   */
  canPlay?: (state: GameState, player: PlayerId) => boolean;
}

// ---------------------------------------------------------------------------
// Card-def predicates
// ---------------------------------------------------------------------------

export const isPokemonDef = (d: CardDef): d is PokemonCardDef => d.supertype === "Pokémon";
export const isBasicPokemonDef = (d: CardDef): d is PokemonCardDef =>
  isPokemonDef(d) && d.stage === "Basic";
export const isBasicEnergyDef = (d: CardDef): boolean =>
  d.supertype === "Energy" && d.energyKind === "Basic";
export const basicEnergyOfType =
  (t: EnergyType) =>
  (d: CardDef): boolean =>
    isBasicEnergyDef(d) && (d as { provides: EnergyType[] }).provides.includes(t);
export const isItemDef = (d: CardDef): boolean =>
  d.supertype === "Trainer" && d.trainerType === "Item";
export const isToolDef = (d: CardDef): boolean =>
  d.supertype === "Trainer" && d.trainerType === "Pokémon Tool";

// ---------------------------------------------------------------------------
// Zone helpers (mutate the board in place)
// ---------------------------------------------------------------------------

export function board(state: GameState, player: PlayerId): PlayerBoard {
  return state.players[player];
}

export function deckUidsWhere(b: PlayerBoard, pred: (d: CardDef) => boolean): string[] {
  return b.deck.filter((c) => pred(c.def)).map((c) => c.uid);
}

export function handUidsWhere(b: PlayerBoard, pred: (d: CardDef) => boolean): string[] {
  return b.hand.filter((c) => pred(c.def)).map((c) => c.uid);
}

export function inPlayUids(b: PlayerBoard): string[] {
  return [b.active, ...b.bench].filter((p): p is InPlayPokemon => !!p).map((p) => p.uid);
}

/** Shuffle a player's deck and log it. */
export function shuffleDeck(state: GameState, player: PlayerId, rng: Rng): void {
  const b = state.players[player];
  b.deck = shuffle(rng, b.deck);
  state.log.push({ turn: state.turn, player, message: `${b.name} shuffled their deck.` });
}

function take(arr: CardInstance[], uid: string): CardInstance | null {
  const i = arr.findIndex((c) => c.uid === uid);
  return i === -1 ? null : arr.splice(i, 1)[0];
}

export function deckToHand(b: PlayerBoard, uid: string): boolean {
  const c = take(b.deck, uid);
  if (!c) return false;
  b.hand.push(c);
  return true;
}

/** Place a Basic Pokémon from the deck onto the Bench (respects the 5 limit). */
export function deckToBench(b: PlayerBoard, uid: string): boolean {
  if (b.bench.length >= 5) return false;
  const c = take(b.deck, uid);
  if (!c) return false;
  b.bench.push({
    uid: c.uid,
    stack: [c],
    attachedEnergy: [],
    attachedTools: [],
    damage: 0,
    conditions: [],
    evolvedThisTurn: false,
    playedThisTurn: true,
    abilitiesUsedThisTurn: [],
    cannotAttackUntilTurnAfter: null,
  });
  return true;
}

export function findInPlay(b: PlayerBoard, uid: string): InPlayPokemon | null {
  if (b.active?.uid === uid) return b.active;
  return b.bench.find((p) => p.uid === uid) ?? null;
}

/** Move an Energy card from the deck and attach it to one of the player's Pokémon. */
export function attachEnergyFromDeck(b: PlayerBoard, energyUid: string, targetUid: string): boolean {
  const target = findInPlay(b, targetUid);
  if (!target) return false;
  const c = take(b.deck, energyUid);
  if (!c) return false;
  target.attachedEnergy.push(c);
  return true;
}
