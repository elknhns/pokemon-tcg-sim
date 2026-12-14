/**
 * Core domain types for the Pokémon TCG engine.
 *
 * Two layers:
 *  - "Def" types are static card definitions (sourced from pokemontcg.io, normalized).
 *  - "Instance" / "InPlay" types are mutable per-game runtime state.
 *
 * Rules targeted: 2025 Standard format (Regulation G + H).
 */

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

export type EnergyType =
  | "Grass"
  | "Fire"
  | "Water"
  | "Lightning"
  | "Psychic"
  | "Fighting"
  | "Darkness"
  | "Metal"
  | "Dragon"
  | "Colorless";

export type Supertype = "Pokémon" | "Trainer" | "Energy";

export type PokemonStage = "Basic" | "Stage 1" | "Stage 2";

export type TrainerType = "Item" | "Supporter" | "Stadium" | "Pokémon Tool";

/** The five special conditions. Asleep/Paralyzed/Confused are mutually exclusive. */
export type SpecialCondition =
  | "Poisoned"
  | "Burned"
  | "Asleep"
  | "Paralyzed"
  | "Confused";

export const MUTUALLY_EXCLUSIVE_CONDITIONS: SpecialCondition[] = [
  "Asleep",
  "Paralyzed",
  "Confused",
];

export type PlayerId = 0 | 1;

export type WinReason = "prizes" | "no-pokemon" | "deck-out" | "concede";

export type Coin = "heads" | "tails";

// ---------------------------------------------------------------------------
// Static card definitions
// ---------------------------------------------------------------------------

export interface CardImages {
  small: string;
  large: string;
}

export interface Attack {
  name: string;
  /** Energy required, e.g. ["Fire", "Fire", "Colorless"]. */
  cost: EnergyType[];
  /** Number of energy in the cost (pokemontcg.io's convertedEnergyCost). */
  convertedEnergyCost: number;
  /** Raw printed damage, e.g. "120", "120+", "20×", or "" for non-damaging. */
  damage: string;
  text: string;
}

export interface Ability {
  name: string;
  /** "Ability", "Poké-Power", "Poké-Body", etc. */
  kind: string;
  text: string;
}

export interface Weakness {
  type: EnergyType;
  /** Almost always "×2" in the SV era. */
  value: string;
}

export interface Resistance {
  type: EnergyType;
  /** e.g. "-30". */
  value: string;
}

interface BaseCardDef {
  /** pokemontcg.io id, e.g. "sv3-125". Unique per printing. */
  id: string;
  name: string;
  supertype: Supertype;
  setId: string;
  number: string;
  /** Regulation mark: "G", "H", etc. Used for format legality. */
  regulationMark?: string;
  images: CardImages;
}

export interface PokemonCardDef extends BaseCardDef {
  supertype: "Pokémon";
  subtypes: string[];
  stage: PokemonStage;
  hp: number;
  types: EnergyType[];
  /** Name of the Pokémon this evolves from (undefined for Basic). */
  evolvesFrom?: string;
  abilities: Ability[];
  attacks: Attack[];
  weaknesses: Weakness[];
  resistances: Resistance[];
  /** Retreat cost as a count of Colorless energy. */
  retreatCost: number;
  rules: string[];
  /** True for Pokémon ex (give up 2 prizes when knocked out). */
  isEx: boolean;
}

export interface TrainerCardDef extends BaseCardDef {
  supertype: "Trainer";
  trainerType: TrainerType;
  rules: string[];
}

export interface EnergyCardDef extends BaseCardDef {
  supertype: "Energy";
  energyKind: "Basic" | "Special";
  /** Energy types this card provides when attached. */
  provides: EnergyType[];
  rules: string[];
}

export type CardDef = PokemonCardDef | TrainerCardDef | EnergyCardDef;

// ---------------------------------------------------------------------------
// Runtime instances
// ---------------------------------------------------------------------------

/** A single physical card in a game. Multiple copies of a def get distinct uids. */
export interface CardInstance {
  /** Unique per physical card within a game. */
  uid: string;
  def: CardDef;
  owner: PlayerId;
}

/**
 * A Pokémon in play (Active or Bench). Holds its evolution stack plus
 * everything attached to it.
 */
export interface InPlayPokemon {
  /** Stable id for this slot, equal to the uid of the bottom card. */
  uid: string;
  /** Evolution stack, bottom (Basic) → top (current Pokémon). */
  stack: CardInstance[];
  attachedEnergy: CardInstance[];
  attachedTools: CardInstance[];
  /** Damage taken, in HP (multiples of 10). */
  damage: number;
  conditions: SpecialCondition[];
  /** Set when this Pokémon evolved this turn (blocks further evolution). */
  evolvedThisTurn: boolean;
  /** Set the turn this Pokémon was placed (blocks evolution same turn). */
  playedThisTurn: boolean;
  /** Tracks per-turn ability usage keyed by ability name. */
  abilitiesUsedThisTurn: string[];
  /** When set, this Pokémon cannot attack until this turn number is over
   *  (e.g. Miraidon ex after Photon Blaster). null = no restriction. */
  cannotAttackUntilTurnAfter: number | null;
}

export interface PlayerBoard {
  id: PlayerId;
  name: string;
  hand: CardInstance[];
  /** Draw pile; index 0 is the top of the deck. */
  deck: CardInstance[];
  discard: CardInstance[];
  /** Face-down prize cards (6 at start). */
  prizes: CardInstance[];
  prizesTaken: number;
  active: InPlayPokemon | null;
  /** Benched Pokémon, max 5. */
  bench: InPlayPokemon[];
  energyAttachedThisTurn: boolean;
  supporterPlayedThisTurn: boolean;
  retreatedThisTurn: boolean;
}

export type Phase =
  | "setup"
  | "draw"
  | "main"
  | "attack"
  | "between-turns"
  | "game-over";

export interface GameLogEntry {
  turn: number;
  player: PlayerId;
  message: string;
}

// ---------------------------------------------------------------------------
// Card-effect player input (pending choices)
// ---------------------------------------------------------------------------

/** Which zone the choosable cards live in (drives how the UI renders them). */
export type ChoiceZone = "hand" | "deck" | "in-play" | "discard";

/** Serializable scratch data carried between steps of a multi-step effect. */
export type ChoicePayload = Record<string, string | number | string[]>;

/** Which registered effect produced a pending choice (so it can be resumed). */
export type EffectTrigger = "play" | "ability" | "evolve" | "attack";

/**
 * A request for the player to choose cards, surfaced by a card effect that
 * needs input (search deck, discard, pick a target). Fully serializable so it
 * can live in GameState and cross the server/client boundary.
 */
export interface PendingChoice {
  sourceCardId: string; // def id — used to find the effect handler
  sourceUid: string; // instance uid that triggered the effect
  player: PlayerId;
  trigger: EffectTrigger;
  /** For attack-triggered effects: which attack's effect to resume. */
  attackName?: string;
  step: number; // step to invoke when this choice resolves
  prompt: string;
  zone: ChoiceZone;
  candidates: string[]; // uids the player may pick from (selectable)
  /** uids to display, including non-selectable ones (shown greyed out). */
  displayCandidates?: string[];
  min: number;
  max: number;
  payload: ChoicePayload;
}

/** A queued card-effect to start once the current one finishes (effect chaining). */
export interface QueuedEffect {
  trigger: EffectTrigger;
  sourceUid: string;
  defId: string;
  player: PlayerId;
  /** For attack-triggered effects: which attack's effect to run. */
  attackName?: string;
}

/** A player owes prize cards and must choose which face-down prizes to take. */
export interface PrizeRequest {
  player: PlayerId;
  count: number;
}

export interface GameState {
  players: [PlayerBoard, PlayerBoard];
  activePlayer: PlayerId;
  /** 1-based turn counter (increments each player's turn). */
  turn: number;
  phase: Phase;
  /** The single shared Stadium in play, if any. */
  stadium: { card: CardInstance; controller: PlayerId } | null;
  /** True only during the very first turn (player going first cannot attack). */
  isFirstTurn: boolean;
  /** Mulligans taken by each player during setup (drives opponent bonus draws). */
  setupMulligans: [number, number];
  /** Set when a card effect is waiting on player input; blocks other actions. */
  pendingChoice: PendingChoice | null;
  /** Card effects queued to run after the current one (effect chaining). */
  effectQueue: QueuedEffect[];
  /** Prize-card picks owed; the player chooses which face-down prizes to take. */
  pendingPrizes: PrizeRequest[];
  /** Players who must promote a Benched Pokémon to their empty Active slot. */
  pendingPromotions: PlayerId[];
  /** Energy a player must place on their Pokémon "in any way", by dragging.
   *  `targetUids` limits which Pokémon may receive it (e.g. Benched Lightning). */
  pendingEnergyPlacement: {
    player: PlayerId;
    energyUids: string[];
    targetUids: string[];
  } | null;
  /** True while an attack/END_TURN is resolving and the turn will pass. */
  turnEnding: boolean;
  /** True once the between-turns checkup has run during turn resolution. */
  postCheckup: boolean;
  winner: PlayerId | null;
  winReason: WinReason | null;
  /** Seed driving deterministic shuffles and coin flips. */
  rngSeed: number;
  log: GameLogEntry[];
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const MAX_BENCH = 5;
export const STARTING_HAND_SIZE = 7;
export const PRIZE_COUNT = 6;
export const DECK_SIZE = 60;
export const DAMAGE_PER_COUNTER = 10;
