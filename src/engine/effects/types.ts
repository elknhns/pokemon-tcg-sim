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
  /** Printed Retreat Cost of exactly this much. */
  retreat?: number;
  ruleBox?: boolean;
  ex?: boolean;
  mega?: boolean;
  trainerType?: "Item" | "Supporter" | "Tool" | "Stadium";
  /** Basic Energy card, optionally of a type. false: not a Basic Energy card (with category "Energy": a Special Energy card). */
  basicEnergy?: boolean | EnergyType;
  /** Any of these sub-filters matches. */
  anyOf?: Filter[];
  notKey?: string;
  /** Not a card with this English name ("except any Froslass"). */
  notName?: string;
  /** In-play only: has at least one Energy attached (optionally providing a type). */
  hasEnergy?: boolean | EnergyType;
  /** In-play only: has a Basic Energy card attached. */
  hasBasicEnergy?: boolean;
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
  /** In-play only: has a Pokémon Tool attached, or the one with this English name. */
  hasTool?: boolean | string;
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
  /** In-play only: has at least this many Energy attached (units: a doubled Energy counts twice). */
  minEnergy?: number;
  /** Has an Ability that Knocks Out the Pokémon itself (its script has knockOut "this"): Damp's target. */
  selfKOAbility?: boolean;
  /** Doesn't have this printed tag ("except Future Pokémon"). */
  notTag?: CardTag | "V";
  /** The Pokémon has an Ability with this English name ("has the Festival Lead Ability"). */
  abilityName?: string;
  /** Doesn't have the Ability with this name ("no Abilities, except for Midnight Fluttering"). */
  notAbilityName?: string;
  /** The English name doesn't contain this ("except for Team Rocket's Pokémon"). */
  notNameHas?: string;
  /** Not of this type ("each Poisoned non-{D} Pokémon"). */
  notType?: EnergyType;
  /** Has an attack with this English name ("that has the Round attack"). */
  attackName?: string;
  /** Has Resistance to this type. */
  resistance?: EnergyType;
  aceSpec?: boolean;
  /** In-play only: it's in the Active Spot (true) or on the Bench (false). */
  active?: boolean;
  /** In-play only: has at most this many Energy attached (units). */
  maxEnergy?: number;
  /** In-play only: it was healed during this turn. */
  healedThisTurn?: true;
  /** Not a card that "can only be put into play with the effect of …" another Ability (Palafin ex). */
  freeToPlay?: true;
  /** A card (not in play) with the same name as one of its owner's opponent's Pokémon in play. */
  namedLikeOpp?: true;
}

// -------------------------------------------------------------- selectors

export type Who = "self" | "opp";

/** A set of cards in a zone (card uids). */
export interface CardSource {
  zone: "hand" | "deck" | "discard" | "deckTop" | "deckBottom";
  who?: Who;
  filter?: Filter;
  /** For deckTop / deckBottom: how many cards from the top (bottom). */
  count?: Amount;
  /** Only Pokémon "that are the same type as any Basic Energy attached to this Pokémon". */
  typeOfThisEnergy?: true;
}

/** Pokémon in play (InPlay ids). "this" = the Pokémon whose attack/ability is resolving. */
/** "all" = every Pokémon in play, yours and your opponent's. */
export type PokemonScope = "this" | "myActive" | "myBench" | "myAll" | "oppActive" | "oppBench" | "oppAll" | "all";
export interface PokemonSource {
  pokemon: PokemonScope;
  filter?: Filter;
  /** Not the Pokémon in this variable, or the one the card in it is attached to ("to another of your Pokémon"). */
  exclude?: string;
  /** Not the Pokémon whose effect this is ("except for this Pokémon"). */
  notThis?: true;
  /** Only those with the least HP remaining among them. */
  leastHp?: true;
}

/**
 * Cards attached to Pokémon: Energy (optionally providing a type, or only
 * Special Energy), or with `tools` the Pokémon Tools, or both with `tools: "also"`.
 */
export interface AttachedSource {
  attachedTo: PokemonScope | { var: string };
  energy?: EnergyType;
  special?: boolean;
  /** Only Basic Energy cards. */
  basic?: boolean;
  tools?: true | "also";
  /** Not from the Pokémon whose effect this is ("from your other Pokémon"). */
  notThis?: true;
}

/** Cards in your deck / hand that evolve from that Pokémon ("search your deck for a card that evolves from this Pokémon"). */
export interface EvolutionSource {
  evolutionOf: "this" | { var: string };
  zone: "deck" | "hand";
  filter?: Filter;
}

/** Rare Candy: your Basics that a Stage 2 in hand can skip-evolve; then the Stage 2 cards for the chosen Basic. */
export type RareCandySource = { rareCandyBasic: true } | { rareCandyStage2For: string };

export type Source = CardSource | PokemonSource | AttachedSource | EvolutionSource | RareCandySource | { var: string; /** Only the cards / Pokémon in it that match. */ filter?: Filter };

// ---------------------------------------------------------------- amounts

export type Amount =
  | number
  | { count: string; /** Only the cards in it that match ("for each Energy card discarded in this way"). */ filter?: Filter } // size of a var
  | { min: Amount[] }
  | { benchSpace: Who }
  /** The number picked by a chooseNumber step. */
  | { num: string }
  /** Damage counters on the (single) Pokémon in a var. */
  | { counters: string }
  | { times: [Amount, Amount] }
  | { plus: Amount[] }
  | { countPokemon: PokemonScope; filter?: Filter }
  /** Energy units attached (a doubled Energy counts twice), optionally of a type, or of any of several types (each unit once). */
  | { countEnergy: PokemonScope; energy?: EnergyType | EnergyType[]; /** Only on Pokémon matching this. */ filter?: Filter }
  | { prizesTaken: Who }
  /** The first amount minus the second, never below 0. */
  | { minus: [Amount, Amount] }
  /** Flips a coin until tails, right when it's evaluated; the number of heads. Prefer a `flip` step + `{ heads }`. */
  | { flipsUntilTails: true }
  /** The number of heads stored by a `flip` step. */
  | { heads: string }
  | { ifThen: Cond; then: Amount; else: Amount }
  /** The current Retreat Cost of the first Pokémon in scope (e.g. oppActive), after effects. */
  | { retreatCost: PokemonScope }
  /** Cards in that player's hand (not counting the Trainer being played). */
  | { handSize: Who }
  /** Cards in a zone ("for each Kofu card in your discard pile"). */
  | { countCards: CardSource }
  /** Damage counters on all the Pokémon in scope that match. */
  | { countCounters: PokemonScope; filter?: Filter }
  /** How many different types of Basic Energy are attached to the Pokémon in scope. */
  | { energyTypes: PokemonScope }
  /** The damage this attack's mainDamage just did ("heal the same amount of damage you did"). */
  | { dealt: true }
  /** The damage attacks did to this Pokémon during your opponent's last turn. */
  | { damagedLastTurn: true }
  /** Prize cards that player took during their last turn. */
  | { prizesTakenLastTurn: Who }
  /** How many different Pokémon types the cards in this variable have. */
  | { pokemonTypes: string }
  /** The printed HP of the Pokémon card in this variable. */
  | { hpOf: string };

// ------------------------------------------------------------- conditions

export type Cond =
  | { all: Cond[] }
  | { not: Cond }
  | { prizesLeft: Who; eq?: number; lte?: number }
  | { benchCount: Who; lte?: number; gte?: number }
  /** Hand size, not counting the Trainer being played. */
  | { handCount: Who; eq?: number; gte?: number; lte?: number; lt?: number }
  /** At least `gte` (default 1) options exist in a zone / among Pokémon. */
  | { has: CardSource | PokemonSource; gte?: number }
  | { deckCount: Who; gte: number }
  | { inPlay: Who; filter: Filter } // some Pokémon of `who` matches
  | { thisIs: "active" }
  | { thisMatches: Filter }
  | { thisMovedToActiveTurn: true }
  | { thisExtraEnergy: number } // energy attached beyond the current attack's cost
  /** true: "Knocked Out by damage from an attack"; "any": "Knocked Out", however it happened (Cursed Blast counts). */
  | { koDuringOpponentsLastTurn: true | "any"; /** Only counting your Pokémon that match ("any of your Hop's Pokémon"). */ filter?: Filter }
  /** Two amounts compared: the first is the same as / more than … the second. */
  | { compare: [Amount, Amount]; is: "same" | "different" | "more" | "fewer" | "atLeast" | "atMost" }
  /** An attack with this name was used during your last turn, by this Pokémon or by any (other) of yours (matching `filter`). */
  | { usedLastTurn: string | true; by: "this" | "any" | "other"; filter?: Filter }
  /** You played a card matching this from your hand during this turn ("if you played an Ancient Supporter card"). */
  | { playedMatching: Filter }
  /** The Stadium in play matches ("if Festival Grounds is in play"). */
  | { stadiumIs: Filter }
  /** In an attack, after its damage: the opponent's Active Pokémon will be Knocked Out by it. */
  | { attackKO: true }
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
  | { playedThisTurn: string }
  /** The Pokémon in this variable is in the Active Spot. */
  | { isActive: string }
  /** The (first) Pokémon or card in this variable matches the filter. */
  | { varMatches: string; filter: Filter }
  /** This Pokémon has Weakness to (one of) the type(s) of the opponent's Active Pokémon. */
  | { weakToOppActive: true }
  /** That player has a Prize card that's still face down. */
  | { faceDownPrizes: Who };

// ------------------------------------------------------------------ steps

/** "deck" and "deckBottom" put cards under the deck (shuffle after, for "shuffle into"); "deckTop" puts them on top. */
export type Destination = "hand" | "deck" | "deckBottom" | "deckTop" | "discard" | "bench";

export type Step =
  /**
   * Player picks min..max of the options; stored in vars[as]. Auto-resolves when there is no real choice.
   * `random`: no one picks; `max` options are taken at random ("discard a random card from your opponent's hand").
   */
  | { op: "choose"; as: string; from: Source; min: Amount; max: Amount; chooser?: Who; label: string; random?: boolean; /** No two picks with the same name ("of different types"). */ distinct?: boolean; /** The order of the picks matters: the first one ends up on top when they go to the deckTop. */ ordered?: boolean; /** The Pokémon this pick is for (shown with the prompt). */ about?: { var: string } }
  /**
   * Hand out min..max damage counters among the Pokémon of `from` ("in any way you like"); stored in vars[as]
   * with one entry per counter (a Pokémon listed twice gets 2). Follow with placeCounters on the var, n: 1.
   * `maxTargets`: at most this many different Pokémon (1 = "on 1 of your opponent's Pokémon").
   */
  | { op: "distribute"; as: string; from: Source; min: Amount; max: Amount; maxTargets?: number; label: string }
  /** Pick a number in [min, max]; stored as vars[as] (single-element array of the number as string). */
  | { op: "chooseNumber"; as: string; min: number; max: Amount; label: string; chooser?: Who; /** Only multiples of this. */ step?: number; /** Adds the name of the card in this variable to the question. */ about?: { var: string } }
  /** Every option of a source, no decision (e.g. "for each of your Benched Pokémon"). */
  | { op: "select"; as: string; from: Source }
  /** "You may …": yes/no; when no, the rest of this block is skipped. */
  /** `use`: the Ability or card being offered ("Use X?"); the prompt then shows that card. */
  | { op: "confirm"; label: string; use?: string }
  /**
   * An optional part in the middle of an effect ("You may discard your hand. If you do, …"): yes runs `then`,
   * no runs `else`, and the effect goes on either way. vars[as] holds one entry after a yes (read with varNotEmpty).
   */
  | { op: "may"; label: string; as?: string; chooser?: Who; then?: Step[]; else?: Step[]; /** Cards the question is about, already shown to both players. */ show?: { var: string }[] }
  /** "Choose 1:" — one of several effects. Options whose `if` doesn't hold aren't offered. */
  | { op: "oneOf"; label: string; options: { label: string; if?: Cond; steps: Step[] }[] }
  /** "Choose 1 of your opponent's Active Pokémon's attacks. During your opponent's next turn, that Pokémon can't use that attack." */
  | { op: "lockAttack" }
  /** Take Prize cards (not for a Knock Out). */
  | { op: "takePrize"; n: number; who?: Who; /** Both players, at the same time. */ both?: true }
  /** Pick 1 of `who`'s face-down Prize cards (nothing when none is). */
  | { op: "choosePrize"; as: string; who?: Who; label: string }
  /** Turn that Prize card face up; it stays that way. */
  | { op: "turnPrizeUp"; card: { var: string } }
  /** Look at that face-down Prize card: only you see it. */
  | { op: "lookPrize"; card: { var: string } }
  /** Switch that face-up Prize card with that card from its owner's hand, which becomes the (face-up) Prize card. */
  | { op: "swapPrize"; prize: { var: string }; hand: { var: string } }
  /** "Count your Prize cards, shuffle them, and put them on the bottom of your deck. Then, put that many from the top face down as your Prize cards." */
  | { op: "renewPrizes" }
  /**
   * Switch the top card of a Pokémon in play with `card` (from the deck or discard pile): attached cards, damage
   * counters, Special Conditions, turns in play and other effects remain. The old card goes to `to` (shuffle after).
   */
  | { op: "swapCard"; target: "this" | { var: string }; card: { var: string }; to: "deck" | "discard" }
  /** "Use the effect of that [Supporter] card as the effect of this attack" (nothing if it isn't one, or can't be used). */
  | { op: "useSupporter"; from: { var: string } }
  /** Tell both players the name (only the name) of this card. */
  | { op: "sayName"; card: { var: string } }
  /**
   * `reveal`: the card text says "reveal them" — deck → hand moves are shown
   * to the opponent. Without it they stay secret (only the count is public).
   */
  /** `shuffled`: in random order (to deckBottom: "shuffle the other cards and put them on the bottom of your deck"). */
  | { op: "move"; cards: { var: string } | CardSource; to: Destination; who?: Who; reveal?: boolean; shuffled?: boolean }
  /** Show these cards from the hand to both players; they stay there. */
  | { op: "reveal"; cards: { var: string } }
  /** "Put this [Trainer card] into your hand instead of the discard pile." */
  | { op: "returnThis" }
  | { op: "draw"; n: Amount; who?: Who }
  | { op: "drawUntil"; n: Amount; who?: Who }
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
  /** `n` counters on the Pokémon, or on each entry of a var (a Pokémon listed twice gets 2n). */
  | { op: "placeCounters"; target: "this" | { var: string }; n: Amount }
  | { op: "moveCounters"; from: { var: string }; to: { var: string }; n: Amount }
  | { op: "heal"; target: "this" | { var: string }; amount: Amount }
  /** "… recovers from all Special Conditions" (or only `conditions`). */
  | { op: "cure"; target: "this" | "oppActive" | { var: string }; conditions?: SpecialCondition[]; /** Only 1 condition, the player's choice ("recover from a Special Condition"). */ one?: true }
  /**
   * Discard the Pokémon Tools attached to the target(s): "this", a scope ("oppActive", "oppAll", …)
   * or every Pokémon in a var. The discarded Tool cards go to vars[as] (to check "if you discarded a Tool").
   */
  | { op: "discardTools"; from: PokemonScope | { var: string }; as?: string }
  | { op: "condition"; target: "this" | "oppActive" | { var: string }; condition: SpecialCondition; /** Damage counters this condition puts instead of the usual (Poisoned 1, Confused 3). */ counters?: number }
  /** Swap my Active with the chosen Benched Pokémon (var) → used by Switch, Sky Transport, Pecharunt. */
  | { op: "switchActive"; with: { var: string } }
  /** Swap the opponent's Active with the chosen opponent Benched Pokémon. */
  | { op: "gust"; target: { var: string } }
  | { op: "returnToHand"; target: "this" }
  /**
   * Put a Pokémon in play and all attached cards into its owner's hand, or
   * shuffle them into its owner's deck. A missing Active is replaced after the effect.
   */
  | { op: "returnPokemon"; target: "this" | { var: string }; to: "hand" | "deck"; /** Only the Pokémon: "discard all cards attached to it". */ discardAttached?: true }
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
  /** Discard the Pokémon in this variable and every card attached to it (no Prize cards: it isn't Knocked Out). */
  | { op: "discardPokemon"; target: { var: string } }
  /** Stop resolving this effect (e.g. "this attack does nothing"). */
  | { op: "stop" }
  /** "Your turn ends" (after this effect). */
  | { op: "endTurn" }
  /**
   * "Choose 1 of its attacks and use it as this attack": the player picks one attack printed on the
   * Pokémon (or card) in `from` and it resolves as this Pokémon's attack. `needEnergy`: only attacks
   * this Pokémon has the Energy for ("can use the attacks of …, you still need the necessary Energy").
   */
  | { op: "useAttackOf"; from: { var: string }; needEnergy?: boolean; /** Only cards matching this ("if that card is a Pokémon that doesn't have a Rule Box"). */ filter?: Filter }
  /** Internal: record once-per-turn usage keys (used after an optional trigger is accepted). */
  /** `announce`: also tell both players the Ability is being used (one offered on play, once its owner says yes). */
  | { op: "markUsed"; keys: string[]; announce?: string };

/** Effects that last for a while, stored in GameState.effects. */
export type TimedEffect =
  | {
      /** Negative = less damage. An amount is worked out once, when the effect starts. */
      kind: "damageBoost"; amount: Amount; vsEx?: boolean; duration: "thisTurn" | "myNextTurn"; /** Only attacks by your Pokémon matching this. */ from?: Filter;
      /** Only attacks used by this Pokémon (and only `attack`, by name). */
      self?: true; attack?: string; /** Only against an Active Pokémon matching this. */ vs?: Filter;
    }
  | { kind: "itemLock"; duration: "oppNextTurn" }
  /**
   * "During your next turn, this Pokémon can't attack" (or can't use `attack`, by name);
   * with target "oppActive" (duration "oppNextTurn"): "the Defending Pokémon can't attack",
   * or with `flip`: "… must flip a coin to attack; if tails, that attack doesn't happen".
   */
  | {
      kind: "cantAttack"; duration: "myNextTurn" | "oppNextTurn" | /** Until this Pokémon leaves the Active Spot. */ "untilLeaves"; target?: "oppActive"; attack?: string;
      /** A coin to flip (or this many: any tails stops the attack). */
      flip?: boolean | number;
      /** All of that player's Pokémon matching this, new ones too: yours (myNextTurn) or your opponent's (oppNextTurn). */
      team?: Filter;
    }
  /**
   * "During your opponent's next turn, this Pokémon takes N less damage from
   * attacks" (`amount`), or "prevent all damage done to this Pokémon by
   * attacks" (no `amount`); optionally only from attackers matching `from`
   * ("from Basic Pokémon"). Applied after Weakness and Resistance. Ends when
   * the Pokémon leaves the Active Spot or evolves.
   */
  | {
      kind: "damageShield"; amount?: number; from?: Filter; duration: "oppNextTurn"; /** Also prevent the effects of those attacks. */ effects?: boolean;
      /** Prevent the damage only if it's this much or less. */
      upTo?: number;
      /** On this Pokémon instead of "this Pokémon". */
      target?: { var: string };
      /** On all your Pokémon matching this, new ones too. */
      team?: Filter;
      /** "If this Pokémon is no longer your Active Pokémon, this effect ends." */
      whileActive?: true;
    }
  /** "During your opponent's next turn, the Defending Pokémon's attacks do N less damage (before applying Weakness and Resistance)." */
  | { kind: "weaken"; amount: number; duration: "oppNextTurn" }
  /**
   * Takes N more damage from attacks (after Weakness and Resistance): target "oppActive" = the
   * Defending Pokémon, during your next turn; "this" = this Pokémon, during your opponent's next turn.
   */
  | { kind: "vulnerable"; amount: number; target: "oppActive" | "this" }
  /** "During your opponent's next turn, the Defending Pokémon can't retreat." Ends when it leaves the Active Spot. */
  | { kind: "cantRetreat"; target: "oppActive"; duration: "oppNextTurn"; /** All your opponent's Pokémon matching this instead. */ team?: Filter }
  /** "During your next turn, this Pokémon can't retreat." */
  | { kind: "cantRetreat"; target: "this"; duration: "myNextTurn" }
  /**
   * Weakness changes: "this" during your opponent's next turn, or "oppActive" (the Defending Pokémon) until the
   * end of your next turn. "none" = it has no Weakness.
   */
  | { kind: "weakness"; target: "this" | "oppActive"; to: EnergyType | "none" }
  /** "During your opponent's next turn, if this Pokémon is damaged by an attack, put N damage counters on the Attacking Pokémon" ("damage" = equal to the damage done). */
  | { kind: "retaliate"; counters: number | "damage" }
  /**
   * Steps that run later. endOfTurn "opp": at the end of your opponent's next turn; "self": at the end of this
   * turn. energyAttached: during your opponent's next turn, whenever they attach an Energy card from their hand
   * to the Defending Pokémon. Var `defending` = the Defending Pokémon (nothing happens once it left the Active Spot).
   */
  | { kind: "later"; on: "endOfTurn" | "energyAttached"; turn: "opp" | "self"; steps: Step[] }
  /**
   * "If your opponent's Active Pokémon is Knocked Out by damage from an attack used by your [from] Pokémon, take N more
   * Prize cards", this turn; with `defending`: "during your next turn, if the Defending Pokémon is Knocked Out".
   */
  | { kind: "extraPrize"; amount: number; from?: Filter; defending?: true }
  /** "Your opponent can't play any [cards] from their hand during their next turn." `evolve`: only to evolve. */
  | { kind: "playLock"; cards: Filter; evolve?: true }
  /** "During your opponent's next turn, Energy can't be attached from their hand to the Defending Pokémon." */
  | { kind: "energyLock" }
  /** "During your opponent's next turn, attacks used by the Defending Pokémon cost {C} more, and its Retreat Cost is {C} more." */
  | { kind: "costMore"; attack: number; retreat: number }
  /** "During your opponent's next turn, whenever they try to use a Trainer card from their hand, they flip a coin. If tails, they discard it instead." */
  | { kind: "trainerFlip" };

// -------------------------------------------------------------- modifiers

/**
 * Who a modifier reaches, for any modifier. Without `aura` it's the Pokémon that has it.
 * With `aura`: every Pokémon in play of its owner ("own"), the opponent ("opp") or both ("all") that matches `on`.
 */
export interface Reach {
  aura?: "own" | "opp" | "all";
  on?: Filter;
  /** Only while this holds, seen from the Pokémon that has the modifier ("as long as this Pokémon is on your Bench"). */
  if?: Cond;
  /** "The effect of … doesn't stack." */
  noStack?: true;
}

/** Continuous effects from an Ability or an attached Tool, queried by the rules. */
export type Modifier = Reach & ModifierKind;
export type ModifierKind =
  | { mod: "retreatDelta"; amount: number }
  | { mod: "retreatZero"; scope: "self" | "ownPokemon"; filter?: Filter }
  | { mod: "hp"; amount: Amount }
  /** Damage this Pokémon's attacks do to the opponent's Active (before W/R). */
  | { mod: "damageDealt"; amount: Amount; vsEx?: boolean; /** Only against an Active Pokémon matching this. */ vs?: Filter }
  /**
   * Damage this Pokémon takes from attacks (after W/R), optionally only from attackers
   * matching `from`. On a Tool, `discard`: discard the Tool once it reduced damage (Berries).
   */
  | { mod: "damageTaken"; amount: number; from?: Filter; discard?: boolean; /** Only if the damage is at least this much. */ atLeast?: number; /** Only attacks from the opponent's Pokémon (`from` and auras always are). */ oppOnly?: true }
  /**
   * "If this Pokémon has full HP and would be Knocked Out by damage from an attack from your
   * opponent's Pokémon, it is not Knocked Out, and its remaining HP becomes 10." On a Tool, `discard` after.
   */
  | { mod: "survive"; discard?: boolean; /** Not only at full HP, but a coin must come up heads ("flip a coin. If heads, this Pokémon is not Knocked Out"). */ flip?: true }
  | { mod: "weaknessOverride"; filter: Filter; to: EnergyType }
  /** While this Pokémon is Active, the opponent can't play Items (and Tools). */
  | { mod: "itemLock"; tools: boolean }
  /** "Prevent all effects of attacks used by your opponent's Pokémon done to this Pokémon." Damage is not an effect. */
  | { mod: "preventAttackEffects"; /** Only attacks from the opponent's Pokémon matching this. */ from?: Filter }
  /** "Prevent all effects of your opponent's Pokémon's Abilities done to this Pokémon." */
  | { mod: "preventAbilityEffects" }
  /** "Whenever your opponent plays an Item or Supporter card from their hand, prevent all effects of that card done to this Pokémon" (`only`: just that type). */
  | { mod: "preventTrainerEffects"; only?: "Item" | "Supporter" }
  /** Damage counters can't be placed on it by effects of attacks and Abilities from the opponent's Pokémon (Battle Cage). */
  | { mod: "preventCounters" }
  /** "If any damage is done to this Pokémon by attacks, flip a coin. If heads, prevent that damage." */
  | { mod: "flipPrevent" }
  /** Damage from this Pokémon's attacks isn't affected by any effects on the opponent's Active Pokémon. */
  | { mod: "pierce"; /** Nor by Resistance. */ resistance?: true }
  /** Its attacks do N more damage to the opponent's Benched Pokémon. */
  | { mod: "benchDamageDealt"; amount: number }
  /** Healing it heals `times` as much damage. */
  | { mod: "healMore"; times: number }
  /** When it's Knocked Out, however it happened, the opponent takes no Prize cards for it. */
  | { mod: "noPrizes" }
  /** Attacks used by it cost N {C} more (or less, negative). `any`: 1 Energy less, of any type. */
  | { mod: "attackCost"; amount: number; any?: true; /** Only the attack with this English name. */ attack?: string }
  /** It can't attack (with `if`: "can't attack unless you have …" = if not …). */
  | { mod: "cantAttack" }
  /** "This Pokémon can evolve during your first turn or the turn you play it." */
  | { mod: "evolveEarly" }
  /** It can evolve into cards matching `into` that evolve from `name` ("any Pokémon ex that evolves from Eevee"). */
  | { mod: "evolvesAs"; name: string; into: Filter }
  /** It is these types ("it is {G} and {R} type"). `plusBench`: its printed types, these, and those of its owner's Benched Pokémon. */
  | { mod: "types"; types: EnergyType[]; plusBench?: true }
  /** "If you go first, this Pokémon can use attacks during your first turn." */
  | { mod: "firstTurnAttack" }
  /** "… may use an attack it has twice." */
  | { mod: "attackTwice" }
  /** It can use any attack from its previous Evolutions. */
  | { mod: "previousAttacks" }
  /** When the opponent's Active Pokémon (matching `vs`) is Knocked Out by damage from its attack, take N more Prize cards. */
  | { mod: "extraPrize"; amount: number; vs?: Filter }
  /** Poison puts N more damage counters on it during Pokémon Checkup. */
  | { mod: "poisonMore"; counters: number }
  /** The opponent can't play cards matching this from their hand. */
  | { mod: "playLock"; cards: Filter }
  /** It can't be healed. */
  | { mod: "noHeal" }
  /** "This Pokémon can't be affected by Special Conditions" (or only by `conditions`); it recovers from them at once. */
  | { mod: "immuneConditions"; conditions?: SpecialCondition[] }
  /** When this Pokémon (Active, matching filter) is damaged by an opponent's attack. */
  | { mod: "counterOnDamaged"; counters: Amount; filter?: Filter; /** On the Bench too: the text doesn't say "in the Active Spot" (Orthworm ex). */ anywhere?: true; /** On a Tool: discard it after placing the counters. */ discard?: boolean }
  /**
   * Suppression ("… have no Abilities", "Pokémon Tools attached to … have no
   * effect"): turns off the Abilities or Tools of the Pokémon in play that
   * match `filter`, of `who` (default both players; seen from this card's
   * owner). On a Pokémon's Ability it never turns off that Ability itself,
   * and with `whileActive` it only works while that Pokémon is Active.
   * Layers: suppression from Stadiums (and Tools) applies first; an
   * Ability that suppresses only works if that first layer left it on.
   */
  /**
   * On a Tool or Special Energy: "if this Pokémon is Knocked Out by damage from an attack from your opponent's
   * Pokémon, that player takes `amount` fewer Prize cards". `oncePerGame`: that player's such effects of this card name work once a game.
   */
  | { mod: "prizeDelta"; amount: number; oncePerGame?: boolean; /** Only when Knocked Out by a Pokémon matching this. */ from?: Filter }
  /** "This Pokémon can use the attacks of any of your Benched Pokémon" (you still need the Energy). */
  | { mod: "borrowAttacks"; from: PokemonScope }
  /**
   * On a passive Ability: each Energy matching `energy` attached to its owner's Pokémon provides `times`
   * units of its type ("each Basic {G} Energy attached to all of your Pokémon provides {G}{G}"). Doesn't stack.
   */
  | { mod: "energyMultiply"; energy: Filter; times: number }
  /** Weakness is ×N for both Active Pokémon, instead of ×2. */
  | { mod: "weaknessTimes"; times: number }
  /** It may have up to 2 Pokémon Tools attached. */
  | { mod: "twoTools" }
  /** When the opponent's Active Pokémon is Knocked Out, flip a coin: heads, take 1 more Prize card. Doesn't stack. */
  | { mod: "koCoinPrize" }
  /** When the opponent's Active Pokémon retreats, they flip a coin: tails, nothing is discarded and it stays. Doesn't stack. */
  | { mod: "retreatFlip" }
  /** Damage counters on Pokémon in play (both players') can't be moved. */
  | { mod: "countersStay" }
  /** It and the cards attached to it can't be put into its owner's hand. */
  | { mod: "noReturn" }
  /** On a Tool: once during your turn, after flipping coins for its attack, you may ignore them and flip again. */
  | { mod: "reflip" }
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
 * - movedToActive / movedToBench: during its owner's turn, this Pokémon moved from the Bench to the Active Spot / back.
 * On something that happened to another Pokémon (var `mon`):
 * - allyMovedToActive: during your turn, another of your Pokémon moved from your Bench to the Active Spot.
 * - allyEnergyAttached: you attached an Energy card from your hand to 1 of your Pokémon (this one too).
 * - oppMovedToBench: during their turn, your opponent's Active Pokémon moved to the Bench (`promoted` = their new Active).
 * - oppEnergyAttached / oppEvolved: your opponent attached an Energy card, or played a Pokémon to evolve, from their hand.
 * - allyKnockedOut: 1 of your Pokémon (this one too) was Knocked Out by damage from an attack from the opponent (`mon`, `attached`).
 * - milled: this card was discarded from your deck during your opponent's turn by an effect of their attack, Ability, Item or Supporter card.
 * More variables: `damage` (damagedByAttack, a number), `attached` (knockedOut: the Energy that was on it, now in
 * the discard pile) and `stack` (knockedOut: its own cards).
 */
export type TriggerEvent =
  | "evolvedInto" | "energyAttached" | "damagedByAttack" | "knockedOut" | "checkup" | "endOfTurn"
  | "movedToActive" | "movedToBench" | "allyMovedToActive" | "allyEnergyAttached" | "oppMovedToBench" | "oppEnergyAttached" | "oppEvolved"
  | "allyKnockedOut" | "milled";

// -------------------------------------------------------------- card defs

export interface AbilityDef {
  name: string;
  /**
   * "activated": player uses it; "onBench": offered when played from hand to Bench; "passive": modifiers only;
   * "trigger": runs by itself when `on` happens (asks first when `optional`: "you may").
   * "fromHand": used while this card is in your hand ("if this Pokémon is in your hand, … put this Pokémon onto your Bench"):
   * the card goes onto your Bench (with `discard`, to the discard pile), then `steps` run for it. Once per turn per card; `cond` must hold.
   * "setup": "if this Pokémon is in your hand when you are setting up to play, you may put it face down in the Active Spot".
   */
  kind: "activated" | "onBench" | "passive" | "trigger" | "fromHand" | "setup";
  /** fromHand: "discard this card" instead of putting it onto the Bench. */
  discard?: true;
  /** trigger: when it fires. */
  on?: TriggerEvent;
  /** trigger: "you may use this Ability" — the owner is asked first. */
  optional?: boolean;
  /** activated/onBench: at most once per turn per Pokémon (default true). */
  oncePerTurn?: boolean;
  /** At most one use per turn across all Pokémon sharing this tag ("Last-Ditch", "Run Errand"…). */
  sharedLimit?: string;
  /** trigger: "The effect of … doesn't stack": only one of your Pokémon's fires. */
  noStack?: true;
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
  /** While `if` holds, the attack costs `cost` instead ("this Pokémon can use the Trifrost attack for {C}"). */
  altCost?: { if: Cond; cost: EnergyType[]; /** Only while this Pokémon's Ability of that name works. */ ability?: string };
  /**
   * The attack costs `per` fewer `type` Energy ("costs {C} less for each Prize card your opponent has taken").
   * `ability`: only while this Pokémon's Ability of that name works.
   */
  costLess?: { type: EnergyType; per: Amount; ability?: string };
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
  energy?: {
    onAttachFromHand?: { if?: Filter; steps: Step[] }; modifiers?: Modifier[]; holder?: Filter;
    /** "If this card is discarded by an effect of an attack used by the Pokémon it's attached to, attach it from your discard pile to that Pokémon after attacking." */
    returnAfterAttack?: boolean | /** "… put this card into your hand." */ "hand";
    /** What it provides, one entry per unit (the types that unit can be); the first whose `if` matches its Pokémon. */
    provides?: { if?: Filter; units: EnergyType[][] }[];
    /** "This card can only be attached to a [filter] Pokémon" (anywhere else it's discarded). */
    attachTo?: Filter;
    /** "Discard it at the end of your turn." */
    discardAtEndOfTurn?: true;
  };
  /** "This card can't be put into your hand or deck from the discard pile." */
  staysInDiscard?: true;
  /** "Put this Pokémon into play only with the effect of …" that Ability (its English name). */
  onlyBy?: string;
  /** Stadium: continuous effects while in play, and an optional "once during each player's turn" effect. */
  stadium?: StadiumScript;
}

export interface StadiumScript {
  /** Each modifier applies to every Pokémon in play (both players') matching `to`, as if that Pokémon had it. */
  modifiers?: { to?: Filter; mod: Modifier }[];
  /** "Once during each player's turn, that player may …": `self` in its steps is the player using it. */
  activated?: { cond?: Cond; steps: Step[] };
  /**
   * "Whenever any player puts a [to] Pokémon onto their Bench during their turn, …": runs for that player,
   * with `this` = the Benched Pokémon.
   */
  onBench?: { to?: Filter; steps: Step[] };
  /**
   * "Each player who has any [while] Pokémon in play can have up to `n` Pokémon on their Bench": when that stops
   * (or the Stadium leaves play) they discard Benched Pokémon down to 5.
   */
  benchSize?: { n: number; while: Filter };
  /** "Each player's [filter] Pokémon can evolve into [filter] Pokémon during the turn they play those Pokémon" (not on a first turn). */
  evolveSameTurn?: Filter;
  /** "You can put this card into play only if you discard a [name] in play", also during the turn that one was played. */
  over?: string;
  /** "Confused Pokémon don't recover from that Special Condition when they evolve or devolve." */
  staysConfused?: true;
}
