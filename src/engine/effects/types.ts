/**
 * Effect DSL (plan §4). Cards are *data*: every effect is a list of Steps
 * built from reusable primitives. All of it is plain JSON, so an effect that
 * pauses for a player decision can be stored inside GameState (a Frame) and
 * resumed later, even after the server restarts.
 */

import type { CardTag, EnergyType } from "@/data/card-data";
import type { SpecialCondition } from "../types";

// ---------------------------------------------------------------- filters

/** Predicate over a card (in any zone) or over a Pokémon in play (its top card). */
export interface Filter {
  category?: "Pokemon" | "Trainer" | "Energy";
  /** "Evolution" = Stage1 or Stage2. */
  stage?: "Basic" | "Stage1" | "Stage2" | "Evolution";
  /** Pokémon type. */
  type?: EnergyType;
  maxHp?: number;
  ruleBox?: boolean;
  ex?: boolean;
  mega?: boolean;
  trainerType?: "Item" | "Supporter" | "Tool";
  /** Basic Energy card, optionally of a type. */
  basicEnergy?: boolean | EnergyType;
  /** Any of these sub-filters matches. */
  anyOf?: Filter[];
  notKey?: string;
  /** Not a card with this English name ("except any Froslass"). */
  notName?: string;
  /** In-play only: has at least one Energy attached (optionally providing a type). */
  hasEnergy?: boolean | EnergyType;
  /** In-play only: has damage counters. */
  damaged?: boolean;
  /** The card's English name is exactly this (or one of these), e.g. "Pikachu ex". */
  name?: string | string[];
  /** The card's English name contains this, e.g. "Team Rocket's", "Hop's", "Rotom". */
  nameHas?: string;
  /** A printed tag: "Tera" Pokémon, "Ancient" / "Future" cards, or "V" (Pokémon V, VSTAR, VMAX). */
  tag?: CardTag | "V";
  /** In-play only: affected by a Special Condition (true = any). */
  condition?: SpecialCondition | true;
  /** In-play only: has a Pokémon Tool attached. */
  hasTool?: boolean;
  /** The Pokémon has an Ability (printed). */
  hasAbility?: boolean;
  /** In-play only: evolved during this turn (true), or evolved this turn from a Pokémon with this name. */
  evolvedThisTurn?: true | string;
  /** In-play only: has exactly this many damage counters. */
  counters?: number;
  /** In-play only: its remaining HP is this much or less. */
  remainingHpLte?: number;
  /** In-play only: has any Special Energy attached (true), none (false), or one with this English name. */
  specialEnergy?: boolean | string;
  /** In-play only: put into play during this turn (true), or not (false). */
  enteredThisTurn?: boolean;
}

// -------------------------------------------------------------- selectors

export type Who = "self" | "opp";

/** A set of cards in a zone (card uids). */
export interface CardSource {
  zone: "hand" | "deck" | "discard" | "deckTop" | "deckBottom";
  who?: Who;
  filter?: Filter;
  /** For deckTop / deckBottom: how many cards from the top (bottom). */
  count?: number;
}

/** Pokémon in play (InPlay ids). "this" = the Pokémon whose attack/ability is resolving. */
export type PokemonScope = "this" | "myActive" | "myBench" | "myAll" | "oppActive" | "oppBench" | "oppAll";
export interface PokemonSource {
  pokemon: PokemonScope;
  filter?: Filter;
}

/**
 * Cards attached to Pokémon: Energy (optionally providing a type, or only
 * Special Energy), or with `tools` the Pokémon Tools, or both with `tools: "also"`.
 */
export interface AttachedSource {
  attachedTo: PokemonScope | { var: string };
  energy?: EnergyType;
  special?: boolean;
  tools?: true | "also";
}

/** Cards in your deck / hand that evolve from that Pokémon ("search your deck for a card that evolves from this Pokémon"). */
export interface EvolutionSource {
  evolutionOf: "this" | { var: string };
  zone: "deck" | "hand";
  filter?: Filter;
}

/** Rare Candy: your Basics that a Stage 2 in hand can skip-evolve; then the Stage 2 cards for the chosen Basic. */
export type RareCandySource = { rareCandyBasic: true } | { rareCandyStage2For: string };

export type Source = CardSource | PokemonSource | AttachedSource | EvolutionSource | RareCandySource | { var: string };

// ---------------------------------------------------------------- amounts

export type Amount =
  | number
  | { count: string } // size of a var
  | { min: Amount[] }
  | { benchSpace: Who }
  /** The number picked by a chooseNumber step. */
  | { num: string }
  /** Damage counters on the (single) Pokémon in a var. */
  | { counters: string }
  | { times: [Amount, Amount] }
  | { plus: Amount[] }
  | { countPokemon: PokemonScope; filter?: Filter }
  | { countEnergy: PokemonScope; energy?: EnergyType }
  | { prizesTaken: Who }
  /** Flips a coin until tails, right when it's evaluated; the number of heads. Prefer a `flip` step + `{ heads }`. */
  | { flipsUntilTails: true }
  /** The number of heads stored by a `flip` step. */
  | { heads: string }
  | { ifThen: Cond; then: Amount; else: Amount }
  /** The current Retreat Cost of the first Pokémon in scope (e.g. oppActive), after effects. */
  | { retreatCost: PokemonScope };

// ------------------------------------------------------------- conditions

export type Cond =
  | { all: Cond[] }
  | { not: Cond }
  | { prizesLeft: Who; eq?: number; lte?: number }
  | { benchCount: Who; lte?: number; gte?: number }
  /** Hand size, not counting the Trainer being played. */
  | { handCount: Who; gte?: number; lt?: number }
  /** At least `gte` (default 1) options exist in a zone / among Pokémon. */
  | { has: CardSource | PokemonSource; gte?: number }
  | { deckCount: Who; gte: number }
  | { inPlay: Who; filter: Filter } // some Pokémon of `who` matches
  | { thisIs: "active" }
  | { thisMatches: Filter }
  | { thisMovedToActiveTurn: true }
  | { thisExtraEnergy: number } // energy attached beyond the current attack's cost
  | { koDuringOpponentsLastTurn: true }
  | { varNotEmpty: string }
  /** Heads from a `flip` step: one coin "if heads" = { gte: 1 }, "if tails" = { eq: 0 }. */
  | { heads: string; eq?: number; gte?: number; lte?: number }
  | { canRareCandy: true }
  /** A Stadium is in play (true), or one that `self` / `opp` played. */
  | { stadiumInPlay: true | Who }
  /** Your Prize cards remaining compared with your opponent's: "more" = you have more left (you're behind). */
  | { prizesCompare: "more" | "fewer" | "same" }
  /** It is your first turn (the effect's owner). */
  | { myFirstTurn: true }
  /** You went second this game. */
  | { goingSecond: true }
  /** You played a card with this English name from your hand during this turn ("if you played Cynthia from your hand"). */
  | { playedThisTurn: string };

// ------------------------------------------------------------------ steps

/** "deck" and "deckBottom" put cards under the deck (shuffle after, for "shuffle into"); "deckTop" puts them on top. */
export type Destination = "hand" | "deck" | "deckBottom" | "deckTop" | "discard" | "bench";

export type Step =
  /**
   * Player picks min..max of the options; stored in vars[as]. Auto-resolves when there is no real choice.
   * `random`: no one picks; `max` options are taken at random ("discard a random card from your opponent's hand").
   */
  | { op: "choose"; as: string; from: Source; min: Amount; max: Amount; chooser?: Who; label: string; random?: boolean; /** The Pokémon this pick is for (shown with the prompt). */ about?: { var: string } }
  /** Pick a number in [min, max]; stored as vars[as] (single-element array of the number as string). */
  | { op: "chooseNumber"; as: string; min: number; max: Amount; label: string }
  /** Every option of a source, no decision (e.g. "for each of your Benched Pokémon"). */
  | { op: "select"; as: string; from: Source }
  /** "You may …": yes/no; when no, the rest of this block is skipped. */
  | { op: "confirm"; label: string }
  /**
   * `reveal`: the card text says "reveal them" — deck → hand moves are shown
   * to the opponent. Without it they stay secret (only the count is public).
   */
  /** `shuffled`: in random order (to deckBottom: "shuffle the other cards and put them on the bottom of your deck"). */
  | { op: "move"; cards: { var: string } | CardSource; to: Destination; who?: Who; reveal?: boolean; shuffled?: boolean }
  | { op: "draw"; n: Amount; who?: Who }
  | { op: "drawUntil"; n: number; who?: Who }
  | { op: "shuffleDeck"; who?: Who }
  | { op: "shuffleHandIntoDeck"; who?: Who; bottom?: boolean; as?: string }
  | { op: "attach"; cards: { var: string }; to: { var: string } | "this" }
  | { op: "discardAllEnergy"; from: "this" }
  /** The attack's own damage. Target defaults to the opponent's Active. */
  | { op: "mainDamage"; amount: Amount; target?: { var: string }; ignoreDefenderEffects?: boolean; ignoreWeakness?: boolean; ignoreResistance?: boolean }
  /**
   * Attack damage to Benched Pokémon ("also does 30 damage to each of your
   * opponent's Benched Pokémon"): no Weakness/Resistance or attacker boosts,
   * but effects on the damaged Pokémon apply (Diamond Coat, damage shields).
   * Targets that are in the Active Spot are skipped.
   */
  | { op: "benchDamage"; targets: { var: string } | "myBench" | "oppBench"; amount: Amount }
  /**
   * Flip `count` coins (default 1), or until tails with `untilTails`; the
   * number of heads goes to vars[as], read with { heads } / cond { heads }.
   */
  | { op: "flip"; as: string; count?: Amount; untilTails?: boolean }
  /** Damage that ignores Weakness/Resistance/boosts, e.g. "does 10 damage to itself". */
  | { op: "rawDamage"; target: "this" | { var: string }; amount: Amount }
  | { op: "placeCounters"; target: "this" | { var: string }; n: Amount }
  | { op: "moveCounters"; from: { var: string }; to: { var: string }; n: Amount }
  | { op: "heal"; target: "this" | { var: string }; amount: number }
  /** "… recovers from all Special Conditions" (or only `conditions`). */
  | { op: "cure"; target: "this" | "oppActive" | { var: string }; conditions?: SpecialCondition[] }
  /**
   * Discard the Pokémon Tools attached to the target(s): "this", a scope ("oppActive", "oppAll", …)
   * or every Pokémon in a var. The discarded Tool cards go to vars[as] (to check "if you discarded a Tool").
   */
  | { op: "discardTools"; from: PokemonScope | { var: string }; as?: string }
  | { op: "condition"; target: "this" | "oppActive" | { var: string }; condition: SpecialCondition }
  /** Swap my Active with the chosen Benched Pokémon (var) → used by Switch, Sky Transport, Pecharunt. */
  | { op: "switchActive"; with: { var: string } }
  /** Swap the opponent's Active with the chosen opponent Benched Pokémon. */
  | { op: "gust"; target: { var: string } }
  | { op: "returnToHand"; target: "this" }
  /**
   * Put a Pokémon in play and all attached cards into its owner's hand, or
   * shuffle them into its owner's deck. A missing Active is replaced after the effect.
   */
  | { op: "returnPokemon"; target: "this" | { var: string }; to: "hand" | "deck" }
  /**
   * Evolve the Pokémon with the chosen card (from deck or hand) by an effect: the card must evolve from it.
   * The usual "not on your first turn / the turn it was played" limits are the card's own conds, not checked here.
   */
  | { op: "evolve"; target: "this" | { var: string }; card: { var: string } }
  /** Devolve: the highest Stage card of an evolved Pokémon goes to its owner's hand (or is shuffled into the deck). */
  | { op: "devolve"; target: "this" | "oppActive" | { var: string }; to: "hand" | "deck" }
  /** "Knock Out" a Pokémon outright (its damage becomes its HP); Prizes as usual. */
  | { op: "knockOut"; target: "this" | "oppActive" | { var: string } }
  /** "Put damage counters on it until its remaining HP is N" (never removes counters). */
  | { op: "setRemainingHp"; target: "this" | "oppActive" | { var: string }; hp: number }
  /** Evolve a Basic in play straight to a Stage 2 from hand (Rare Candy). */
  | { op: "evolveSkip"; basic: { var: string }; stage2: { var: string } }
  | { op: "addEffect"; effect: TimedEffect }
  | { op: "if"; cond: Cond; then: Step[]; else?: Step[] }
  | { op: "forEach"; in: { var: string }; as: string; do: Step[] }
  /** Discard the Stadium in play (to its owner's discard pile). */
  | { op: "discardStadium" }
  /** Stop resolving this effect (e.g. "this attack does nothing"). */
  | { op: "stop" }
  /** Internal: record once-per-turn usage keys (used after an optional trigger is accepted). */
  /** `announce`: also tell both players the Ability is being used (one offered on play, once its owner says yes). */
  | { op: "markUsed"; keys: string[]; announce?: string };

/** Effects that last for a while, stored in GameState.effects. */
export type TimedEffect =
  | { kind: "damageBoost"; amount: number; vsEx?: boolean; duration: "thisTurn" }
  | { kind: "itemLock"; duration: "oppNextTurn" }
  /**
   * "During your next turn, this Pokémon can't attack" (or can't use `attack`, by name);
   * with target "oppActive" (duration "oppNextTurn"): "the Defending Pokémon can't attack",
   * or with `flip`: "… must flip a coin to attack; if tails, that attack doesn't happen".
   */
  | { kind: "cantAttack"; duration: "myNextTurn" | "oppNextTurn"; target?: "oppActive"; attack?: string; flip?: boolean }
  /**
   * "During your opponent's next turn, this Pokémon takes N less damage from
   * attacks" (`amount`), or "prevent all damage done to this Pokémon by
   * attacks" (no `amount`); optionally only from attackers matching `from`
   * ("from Basic Pokémon"). Applied after Weakness and Resistance. Ends when
   * the Pokémon leaves the Active Spot or evolves.
   */
  | { kind: "damageShield"; amount?: number; from?: Filter; duration: "oppNextTurn"; /** Also prevent the effects of those attacks. */ effects?: boolean }
  /** "During your opponent's next turn, the Defending Pokémon's attacks do N less damage (before applying Weakness and Resistance)." */
  | { kind: "weaken"; amount: number; duration: "oppNextTurn" }
  /**
   * Takes N more damage from attacks (after Weakness and Resistance): target "oppActive" = the
   * Defending Pokémon, during your next turn; "this" = this Pokémon, during your opponent's next turn.
   */
  | { kind: "vulnerable"; amount: number; target: "oppActive" | "this" }
  /** "During your opponent's next turn, the Defending Pokémon can't retreat." Ends when it leaves the Active Spot. */
  | { kind: "cantRetreat"; target: "oppActive"; duration: "oppNextTurn" };

// -------------------------------------------------------------- modifiers

/** Continuous effects from an Ability or an attached Tool, queried by the rules. */
export type Modifier =
  | { mod: "retreatDelta"; amount: number }
  | { mod: "retreatZero"; scope: "self" | "ownPokemon"; filter?: Filter; if?: Cond }
  | { mod: "hp"; amount: number }
  /** Damage this Pokémon's attacks do to the opponent's Active (before W/R). */
  | { mod: "damageDealt"; amount: number; vsEx?: boolean; if?: Cond }
  /**
   * Damage this Pokémon takes from attacks (after W/R), optionally only from attackers
   * matching `from`. On a Tool, `discard`: discard the Tool once it reduced damage (Berries).
   */
  | { mod: "damageTaken"; amount: number; from?: Filter; discard?: boolean }
  /**
   * "If this Pokémon has full HP and would be Knocked Out by damage from an attack from your
   * opponent's Pokémon, it is not Knocked Out, and its remaining HP becomes 10." On a Tool, `discard` after.
   */
  | { mod: "survive"; discard?: boolean }
  | { mod: "weaknessOverride"; filter: Filter; to: EnergyType }
  /** While this Pokémon is Active, the opponent can't play Items (and Tools). */
  | { mod: "itemLock"; tools: boolean }
  /** "Prevent all effects of attacks used by your opponent's Pokémon done to this Pokémon." Damage is not an effect. */
  | { mod: "preventAttackEffects" }
  /** "This Pokémon can't be affected by Special Conditions" (or only by `conditions`); it recovers from them at once. */
  | { mod: "immuneConditions"; conditions?: SpecialCondition[] }
  /** When this Pokémon (Active, matching filter) is damaged by an opponent's attack. */
  | { mod: "counterOnDamaged"; counters: number; filter?: Filter; /** On a Tool: discard it after placing the counters. */ discard?: boolean }
  /**
   * Suppression ("… have no Abilities", "Pokémon Tools attached to … have no
   * effect"): turns off the Abilities or Tools of the Pokémon in play that
   * match `filter`, of `who` (default both players; seen from this card's
   * owner). On a Pokémon's Ability it never turns off that Ability itself,
   * and with `whileActive` it only works while that Pokémon is Active.
   * Layers: suppression from Stadiums (and Tools) applies first; an
   * Ability that suppresses only works if that first layer left it on.
   */
  | { mod: "suppress"; what: "abilities" | "tools"; who?: "both" | Who; filter?: Filter; whileActive?: boolean };

/**
 * When a trigger Ability fires. Variables the steps can use:
 * `attacker` (damagedByAttack, knockedOut), `energy` (energyAttached).
 * - evolvedInto: you played this card from your hand to evolve a Pokémon (incl. Rare Candy).
 * - energyAttached: an Energy card was attached from your hand to this Pokémon.
 * - damagedByAttack: this Pokémon, in the Active Spot, was damaged by an attack from the opponent (even if Knocked Out).
 * - knockedOut: this Pokémon was Knocked Out by damage from an attack from the opponent.
 * - checkup: during Pokémon Checkup, while this Pokémon is in play.
 * - endOfTurn: at the end of its owner's turn (after the attack), before Pokémon Checkup.
 */
export type TriggerEvent = "evolvedInto" | "energyAttached" | "damagedByAttack" | "knockedOut" | "checkup" | "endOfTurn";

// -------------------------------------------------------------- card defs

export interface AbilityDef {
  name: string;
  /**
   * "activated": player uses it; "onBench": offered when played from hand to Bench; "passive": modifiers only;
   * "trigger": runs by itself when `on` happens (asks first when `optional`: "you may").
   */
  kind: "activated" | "onBench" | "passive" | "trigger";
  /** trigger: when it fires. */
  on?: TriggerEvent;
  /** trigger: "you may use this Ability" — the owner is asked first. */
  optional?: boolean;
  /** activated/onBench: at most once per turn per Pokémon (default true). */
  oncePerTurn?: boolean;
  /** At most one use per turn across all Pokémon sharing this tag ("Last-Ditch", "Run Errand"…). */
  sharedLimit?: string;
  cond?: Cond;
  steps?: Step[];
  modifiers?: Modifier[];
  /**
   * Drag & drop: the `choose` variables for "the hand card being dragged" and
   * "the Pokémon it's dropped on". Legal actions then list every pair with
   * `picks`, so one drop = one use (e.g. Oricorio ex, as often as you like).
   */
  quick?: { card: string; target: string };
}

/** A Tool's trigger: `discard` = then discard this Tool ("…, and discard this card"). */
export interface ToolTrigger {
  on: "damagedByAttack" | "knockedOut" | "endOfTurn";
  cond?: Cond;
  optional?: boolean;
  steps: Step[];
  discard?: boolean;
}

export interface AttackDef {
  /** Full replacement of the attack's resolution. Default: [{ op: "mainDamage", amount: printed }]. */
  steps: Step[];
  /** "You can use this attack during your first turn even if you go first." */
  firstTurn?: boolean;
  /** The attack can only be used when this holds ("only if you go second, during your first turn"). */
  cond?: Cond;
}

export interface CardScript {
  attacks?: Record<number, AttackDef>;
  abilities?: AbilityDef[];
  /** Item / Supporter. */
  trainer?: { cond?: Cond; steps: Step[]; /** A Supporter the player going first may play during their first turn. */ firstTurnOk?: boolean };
  /**
   * Pokémon Tool: modifiers apply to the Pokémon it's attached to; triggers run like trigger
   * Abilities of that Pokémon; `attacks` (keyed by the index of the attack printed on the Tool)
   * can be used by that Pokémon ("can use the attack on this card"). All of it only while the
   * Pokémon matches `holder` ("The Team Rocket's Pokémon this card is attached to").
   */
  tool?: { holder?: Filter; modifiers?: Modifier[]; triggers?: ToolTrigger[]; attacks?: Record<number, AttackDef> };
  /** Special Energy: runs when attached from hand by the once-per-turn attachment. */
  /**
   * Special Energy: `onAttachFromHand` steps, and `modifiers` that apply to the Pokémon it's attached to
   * (only while that Pokémon matches `holder`).
   */
  energy?: { onAttachFromHand?: { if?: Filter; steps: Step[] }; modifiers?: Modifier[]; holder?: Filter };
  /** Stadium: continuous effects while in play, and an optional "once during each player's turn" effect. */
  stadium?: StadiumScript;
}

export interface StadiumScript {
  /** Each modifier applies to every Pokémon in play (both players') matching `to`, as if that Pokémon had it. */
  modifiers?: { to?: Filter; mod: Modifier }[];
  /** "Once during each player's turn, that player may …": `self` in its steps is the player using it. */
  activated?: { cond?: Cond; steps: Step[] };
}
