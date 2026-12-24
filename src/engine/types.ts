/**
 * Engine state & protocol types. Everything here is plain JSON-serializable
 * data: the server persists GameState after every action and the client
 * receives a redacted PlayerView. No functions, classes, Maps or Dates.
 */

import type { DeckId, EnergyType } from "@/data/card-data";
import type { Filter, Step } from "./effects/types";

export type PlayerId = 0 | 1;
export const other = (p: PlayerId): PlayerId => (p === 0 ? 1 : 0);

/** A physical card in this game. `uid` is unique per game, `key` points into the card catalog. */
export interface CardInstance {
  uid: string;
  key: string;
  owner: PlayerId;
}

export type SpecialCondition = "Asleep" | "Burned" | "Confused" | "Paralyzed" | "Poisoned";

/** A Pokémon in play (Active or Bench). Identified by `id` = uid of its Basic card, stable across evolution. */
export interface InPlay {
  id: string;
  /** Pokémon cards, bottom (Basic) → top (current form). */
  stack: string[];
  energy: string[];
  tool: string | null;
  /** A second Pokémon Tool (Rotom ex's Multi Adapter). */
  tool2?: string | null;
  damage: number;
  conditions: SpecialCondition[];
  /** Turn number it was put into play / last evolved; gates evolution. */
  enteredTurn: number;
  evolvedTurn: number;
  /** Devolved during this turn: it can't evolve again until the next one. */
  noEvolveTurn?: number;
  /** Its HP ran out from an attack's damage (not from damage counters or an effect): "Knocked Out by damage from an attack". */
  koByDamage?: true;
  /** Turn it was last healed. */
  healedTurn?: number;
  /** Damage attacks did to it during turn `turn` (the last one it was hit in). */
  lastHit?: { turn: number; amount: number };
  /** Damage counters a Special Condition on it puts, when not the usual number ("put 8 damage counters instead of 1"). */
  conditionCounters?: Partial<Record<SpecialCondition, number>>;
  /** Turn it last moved from the Bench to the Active Spot (Keldeo ex's Gale Thrust). */
  movedToActiveTurn: number;
}

export interface PlayerState {
  /** Official deck, or the one whose art a custom deck borrows. */
  deckId: DeckId;
  /** A custom deck's name (C4); absent for the official decks. */
  deckName?: string;
  deck: string[]; // top = index 0
  hand: string[];
  discard: string[];
  prizes: string[];
  /** Prize slots (0-5) already taken; the remaining prizes fill the other slots in order. */
  prizeHoles?: number[];
  /** Prize cards turned face up (uids still in `prizes`): they stay that way for the rest of the game. */
  prizesUp?: string[];
  /** Opening hand without a Basic Pokémon that this player chose to keep, or a hand that's fine (Cinderace's Explosiveness). */
  handKept?: true;
  active: InPlay | null;
  bench: InPlay[];
  mulligans: number;
  /** Setup phase: has this player placed their Active/Bench? */
  setupDone: boolean;
}

export interface TurnFlags {
  energyAttached: boolean;
  supporterPlayed: boolean;
  retreated: boolean;
  /** Once-per-turn keys: "<pokemonId>:<ability name>" and "limit:<shared tag>". */
  abilitiesUsed: string[];
  /** A Stadium was played from hand this turn (optional: states saved before Stadiums existed). */
  stadiumPlayed?: boolean;
  /** The Stadium's "once during each player's turn" effect was used this turn. */
  stadiumUsed?: boolean;
  /** English names of the cards played from hand this turn (Trainers, Pokémon, Stadiums). */
  played?: string[];
  /** Their card keys. */
  playedKeys?: string[];
  /** "May use an attack it has twice": the first one (this index) is done, and the player may use it again or end the turn. */
  attackAgain?: number;
  /** That second attack was used. */
  attackedAgain?: true;
}

/**
 * Where an attack's damage came from, in order, for the log ("200 + 50 Sabuk
 * Maksimum"). `card` is a card key and `ability` an English Ability name; the
 * client translates both. Only sent when something changed the base amount.
 */
export type DamagePart =
  | { k: "base"; n: number }
  | { k: "plus"; n: number; card: string; ability?: string }
  /** `times`: not the usual ×2 (Illumise: ×3). */
  | { k: "weak"; times?: number }
  | { k: "resist"; n: number }
  | { k: "minus"; n: number; card: string; ability?: string };

/** A lasting effect created by a card, applying during turn `turn`. */
export type ActiveEffect =
  | { kind: "damageBoost"; player: PlayerId; turn: number; amount: number; vsEx?: boolean; from?: Filter; vs?: Filter; mon?: string; attack?: string; source?: string /* card key */ }
  | { kind: "itemLock"; player: PlayerId; turn: number }
  /** Pokémon `mon` (or all of `player`'s matching `team`) can't attack during turn `turn` (only `attack`, when given; with `flip`, it may try on heads). */
  | { kind: "cantAttack"; player: PlayerId; turn: number; mon?: string; team?: Filter; attack?: string; flip?: number }
  /** Pokémon `mon` (owned by `player`) can't retreat during turn `turn`. */
  | { kind: "cantRetreat"; player: PlayerId; turn: number; mon?: string; team?: Filter }
  /** Damage from attacks to Pokémon `mon` (owned by `player`) is reduced by `amount`, or prevented (no amount); see TimedEffect. */
  | { kind: "damageShield"; player: PlayerId; turn: number; mon?: string; team?: Filter; /** Ends when this Pokémon leaves the Active Spot. */ by?: string; upTo?: number; amount?: number; from?: Filter; effects?: true; source?: string /* card key */ }
  /** Pokémon `mon`'s attacks do `amount` less damage during turn `turn`. */
  | { kind: "weaken"; player: PlayerId; turn: number; mon: string; amount: number; source?: string }
  /** Pokémon `mon` takes `amount` more damage from attacks during turn `turn`. */
  | { kind: "vulnerable"; player: PlayerId; turn: number; mon: string; amount: number; source?: string }
  /** Pokémon `mon`'s Weakness is `to` (or none) through turn `turn`. */
  | { kind: "weakness"; player: PlayerId; turn: number; mon: string; to: EnergyType | "none" }
  /** Pokémon `mon` puts damage counters on whoever damages it with an attack. */
  | { kind: "retaliate"; player: PlayerId; turn: number; mon: string; counters: number | "damage"; source: string }
  /** `steps` run for `player` at the end of turn `turn`, or when Energy is attached to `mon` from the hand during it. */
  | { kind: "later"; player: PlayerId; turn: number; on: "endOfTurn" | "energyAttached"; mon?: string; steps: Step[]; from: string; source: string /* card uid */ }
  /** `player` takes `amount` more Prize cards for a Knock Out during turn `turn`. */
  | { kind: "extraPrize"; player: PlayerId; turn: number; amount: number; from?: Filter; mon?: string }
  | { kind: "playLock"; player: PlayerId; turn: number; cards: Filter; evolve?: true }
  | { kind: "energyLock"; player: PlayerId; turn: number; mon: string }
  | { kind: "costMore"; player: PlayerId; turn: number; mon: string; attack: number; retreat: number }
  /** During turn `turn`, `player` flips a coin for each Trainer card they play from their hand: tails, it's discarded unused. */
  | { kind: "trainerFlip"; player: PlayerId; turn: number; source?: string };

/** `turn` of an effect that lasts until its Pokémon leaves the Active Spot. */
export const UNTIL_LEAVES = 9999;

/** One nested list of steps being executed (if-branches and forEach bodies push blocks). */
export interface Block {
  steps: Step[];
  pc: number;
  loop?: { items: string[]; i: number; as: string };
}

/** A card effect being resolved. Serializable so it can wait on a player's choice. */
export interface Frame {
  id: number;
  player: PlayerId;
  /** "later": a delayed effect of an attack or Trainer. */
  kind: "attack" | "ability" | "trainer" | "energy" | "stadium" | "later";
  /** Card uid whose text is resolving. */
  source: string;
  /** The Pokémon that "this Pokémon" refers to. */
  thisId: string | null;
  blocks: Block[];
  /** Named selections: card uids or Pokémon ids. */
  vars: Record<string, string[]>;
  /** Choices made in advance (by `choose` variable); used instead of prompting, once each. */
  preset?: Record<string, string[]>;
}

export type Phase = "chooseFirst" | "setup" | "playing" | "finished";

export type WinReason = "prizes" | "noPokemon" | "deckOut" | "concede" | "timeout";

/** A decision the engine is waiting on. Only the named player may resolve it. */
export type Prompt =
  | { id: number; kind: "chooseFirst"; player: PlayerId }
  | { id: number; kind: "mulliganDraw"; player: PlayerId; max: number }
  /** No Basic Pokémon in the opening hand, but a Pokémon that may start in the Active Spot: keep this hand, or mulligan? */
  | { id: number; kind: "keepHand"; player: PlayerId }
  | { id: number; kind: "promote"; player: PlayerId }
  /** Pick `count` face-down Prize cards (by slot) after a Knock Out. */
  | { id: number; kind: "takePrize"; player: PlayerId; count: number }
  | {
      id: number; kind: "effectChoose"; player: PlayerId; frame: number; label: string;
      /** Where the options live, so the UI knows how to show them. */
      zone: "hand" | "deck" | "discard" | "pokemon" | "energy";
      options: string[]; min: number; max: number;
      /** Every card looked at (top of the deck), including ones that can't be picked. */
      shown?: string[];
      /** The Pokémon this pick is for (e.g. "attach to this one"), shown with the prompt. */
      about?: string;
      /** No two picks may share a name. */
      distinct?: boolean;
      /** Shown with numbers: the first pick goes on top ("put them back in any order"). */
      ordered?: boolean;
    }
  /**
   * Hand out min..max damage counters among the options ("in any way you like"), one at a time:
   * a Pokémon picked twice gets 2. At most `maxTargets` different Pokémon, when set.
   */
  | { id: number; kind: "effectDistribute"; player: PlayerId; frame: number; label: string; options: string[]; min: number; max: number; maxTargets?: number }
  /** Pick one of several labelled options (e.g. which attack to use). */
  | {
      id: number; kind: "effectOption"; player: PlayerId; frame: number; label: string; options: string[];
      /**
       * When the options are other Pokémon's attacks (N's Zoroark ex's Night Joker): which card and attack each one
       * is, and what it would do to the opponent's Active if this Pokémon used it, so it can be shown like an attack.
       */
      attacks?: { key: string; index: number; damage?: number; base?: number; more?: boolean; flip?: number }[];
    }
  | { id: number; kind: "effectNumber"; player: PlayerId; frame: number; label: string; min: number; max: number; /** Only multiples of this from `min` (HP: 10). */ step?: number }
  /** Pick 1 of `owner`'s Prize cards that are still face down, by slot. */
  | { id: number; kind: "effectPrize"; player: PlayerId; frame: number; label: string; owner: PlayerId; slots: number[] }
  | {
      id: number; kind: "effectConfirm"; player: PlayerId; frame: number; label: string;
      /** Cards the question is about, already shown to both players. */
      show?: string[];
      /** An offer to use an Ability (or a Tool's effect): its name, and the card it's printed on. */
      use?: string; source?: string;
    };

export type PromptChoice =
  | { kind: "chooseFirst"; goFirst: boolean }
  | { kind: "mulliganDraw"; count: number }
  | { kind: "keepHand"; keep: boolean }
  | { kind: "promote"; benchIndex: number }
  | { kind: "takePrize"; slots: number[] }
  | { kind: "effectChoose"; picks: string[] }
  /** One entry per damage counter: a Pokémon listed twice gets 2. */
  | { kind: "effectDistribute"; picks: string[] }
  | { kind: "effectNumber"; value: number }
  | { kind: "effectPrize"; slot: number }
  | { kind: "effectConfirm"; yes: boolean }
  | { kind: "effectOption"; index: number };

/** What happens once the pending stack is empty again. */
/** "checkup": the between-turns step, put off until effects triggered by the attack (a Knock Out) have resolved. */
export type Continuation = "dealAfterChoice" | "startGame" | "checkup" | "promote" | "nextTurn" | /** The first of two attacks is done (Festival Lead). */ "attackAgain" | null;

export interface GameState {
  version: number;
  rng: number;
  cards: Record<string, CardInstance>;
  players: [PlayerState, PlayerState];
  phase: Phase;
  /** Global turn counter, 1-based once playing. Player turn n of first player = odd turns. */
  turn: number;
  current: PlayerId;
  first: PlayerId | null;
  flags: TurnFlags;
  pending: Prompt[];
  nextPromptId: number;
  continuation: Continuation;
  winner: PlayerId | "draw" | null;
  winReason: WinReason | null;
  /** Card effects being resolved, innermost last. */
  frames: Frame[];
  /** Lasting effects (Black Belt's Training, Oceanic Gloom, Eon Blade…). */
  effects: ActiveEffect[];
  /** Last turn number in which each player had a Pokémon Knocked Out (-1 = never). */
  koTurn: [number, number];
  /** The same, counting only Knock Outs by damage from an opponent's attack. Optional: older saved states. */
  koByAttackTurn?: [number, number];
  /** Knock Outs of the last turns, for "any of your Hop's Pokémon were Knocked Out during your opponent's last turn". */
  kos?: { turn: number; player: PlayerId; key: string; byAttack: boolean }[];
  /** Prize cards each player took during the last turns, by the turn it was. */
  prizeLog?: { turn: number; player: PlayerId; count: number }[];
  /** Attacks used in the last turns ("if this Pokémon used Rollout during your last turn"). */
  attackLog?: { turn: number; player: PlayerId; mon: string; key: string; name: string }[];
  /** "Can't be applied more than once per game": `${player}:${card name}` of effects already used. */
  usedOnce?: string[];
  /** The Stadium card in play (uid; its owner is in `cards`). Optional: states saved before Stadiums existed. */
  stadium?: string | null;
  /** The right half of a two-card Stadium in play (`stadium` is the left one). */
  stadiumHalf?: string | null;
}

export type Action =
  | { type: "setup"; active: string; bench: string[] }
  | { type: "playBasic"; card: string }
  | { type: "attachEnergy"; card: string; target: string }
  | { type: "evolve"; card: string; target: string }
  | { type: "retreat"; benchIndex: number; energy: string[] }
  | { type: "playTrainer"; card: string }
  | { type: "attachTool"; card: string; target: string }
  /**
   * `picks`: answers for the Ability's `choose` steps, by variable name, given
   * up front (drag & drop of a "quick" Ability). Without it, prompts ask.
   */
  | { type: "useAbility"; pokemon: string; ability: number; picks?: Record<string, string[]> }
  /** An Ability used from the hand ("if this Pokémon is in your hand … put it onto your Bench"). */
  /** `discards`: the Ability discards the card (it isn't put onto the Bench). */
  | { type: "useHandAbility"; card: string; ability: number; discards?: true }
  /** The Stadium in play's "once during each player's turn, that player may …" effect. */
  | { type: "useStadium" }
  /** "At any time during your turn, you may discard this card from play" (an Antique Fossil). */
  | { type: "discardFossil"; pokemon: string }
  | { type: "attack"; index: number }
  | { type: "endTurn" }
  | { type: "resolvePrompt"; promptId: number; choice: PromptChoice }
  /** Give up. `timeout` is set only by the server when a player's clock runs out. */
  | { type: "concede"; timeout?: true };

export type GameEvent =
  | { t: "coin"; player: PlayerId; heads: boolean; reason: string }
  | { t: "firstPlayer"; player: PlayerId }
  | { t: "mulligan"; player: PlayerId; revealed: string[]; /** Card keys of the revealed hand (both players see it). */ keys: string[] }
  | { t: "draw"; player: PlayerId; cards: string[] }
  | { t: "setup"; player: PlayerId }
  | { t: "prizesSet" }
  | { t: "turnStart"; player: PlayerId; turn: number }
  | { t: "playBasic"; player: PlayerId; card: string }
  | { t: "attach"; player: PlayerId; card: string; target: string }
  | { t: "evolve"; player: PlayerId; card: string; target: string }
  | { t: "retreat"; player: PlayerId; from: string; to: string; discarded: string[] }
  | { t: "attack"; player: PlayerId; pokemon: string; index: number; name: string }
  | {
      t: "damage"; target: string; amount: number; weak: boolean; resisted: boolean; parts?: DamagePart[];
      /** Not the attack's own damage: placed by this card (a Tool, or an Ability) on Pokémon `from` (Punk Helmet). */
      source?: { card: string; from: string; ability?: string };
      /** The attacker hurt itself in its confusion. */
      confusion?: true;
    }
  | { t: "condition"; target: string; condition: SpecialCondition; removed: boolean }
  | { t: "ko"; player: PlayerId; pokemon: string }
  | { t: "prizeTaken"; player: PlayerId; count: number; slots?: number[]; cards?: string[]; keys?: string[]; /** Those that were face up: no secret. */ faceUp?: string[] }
  /** A Prize card of `player`'s was turned face up. */
  | { t: "prizeUp"; player: PlayerId; slot: number; card: string; key: string }
  /** `player` looked at a face-down Prize card of `owner`'s; only they see which. */
  | { t: "prizeLook"; player: PlayerId; owner: PlayerId; slot: number; card: string; key: string }
  /** The face-up Prize card in `slot` and a card from that player's hand were switched; the new one is face up too. */
  | { t: "prizeSwap"; player: PlayerId; slot: number; taken: string; takenKey: string; card: string; key: string }
  /** All their Prize cards went under the deck and as many new ones were put face down. */
  | { t: "prizesRenewed"; player: PlayerId; count: number }
  /**
   * The top card of a Pokémon in play was switched for `card`; everything on it stays. `from` / `to`: the
   * Pokémon's id before and after (it changes when that was its only card).
   */
  | { t: "swap"; player: PlayerId; from: string; to: string; card: string; key: string; old: string; oldKey: string }
  /** Tails: the Trainer card was discarded instead of being used. */
  | { t: "trainerFailed"; player: PlayerId; card: string; key: string }
  /** Tails: the Active Pokémon didn't retreat. */
  | { t: "retreatFailed"; player: PlayerId; pokemon: string }
  /** A Supporter card's effect is used as an attack's effect. */
  | { t: "copySupporter"; player: PlayerId; key: string }
  /** A player named a Pokémon they hold, without showing it. */
  | { t: "named"; player: PlayerId; name: string }
  | { t: "promote"; player: PlayerId; pokemon: string }
  | { t: "turnEnd"; player: PlayerId }
  | { t: "playTrainer"; player: PlayerId; card: string; key: string }
  | { t: "attachTool"; player: PlayerId; card: string; target: string }
  /** A Stadium was put into play; `replaced`: the one it sent to its owner's discard pile. */
  | { t: "stadium"; player: PlayerId; card: string; key: string; replaced?: string }
  /** The Stadium in play left it (discarded by an effect). */
  | { t: "stadiumDiscarded"; player: PlayerId; card: string; key: string }
  | { t: "useStadium"; player: PlayerId; card: string; key: string }
  /** An Ability was used, or (with `tool`, its card key) a Pokémon Tool's own effect went off. */
  /** `key`: used from the hand by a card that then left it (pokemon is ""). */
  | { t: "ability"; player: PlayerId; pokemon: string; name: string; tool?: string; key?: string }
  /** A player showed cards from their hand, which stay there for now ("you may reveal … from your hand"). */
  | { t: "reveal"; player: PlayerId; cards: string[]; keys: string[] }
  /**
   * Cards moved by an effect. `hidden`: only the owner may see which cards.
   * `reveal`: searched from the deck and shown to both players before going to hand.
   */
  | { t: "move"; player: PlayerId; cards: string[]; keys: string[]; from: string; to: string; hidden?: boolean; reveal?: boolean }
  | { t: "switch"; player: PlayerId; from: string; to: string }
  | { t: "heal"; target: string; amount: number }
  | { t: "shuffle"; player: PlayerId }
  /** An effect looked in a deck or Trash (`owner`'s) for cards it could use and found none: it does nothing there. */
  | { t: "nothingFound"; player: PlayerId; owner: PlayerId; zone: "deck" | "discard" }
  | { t: "gameOver"; winner: PlayerId | "draw"; reason: WinReason };

export type ApplyResult =
  | { ok: true; state: GameState; events: GameEvent[] }
  | { ok: false; error: string };

export type { EnergyType };
