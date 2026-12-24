/**
 * Static card data produced by scripts/build-decks.ts (M0).
 *
 * This is deliberately a *data* shape, not the engine's CardDef: mechanics
 * come verbatim from TCGdex (EN) and visuals/names/`*Id` texts from the
 * official Indonesian Deck Taktik pages. The engine (M1) compiles these into effects.
 */

export type EnergyType =
  | "Grass" | "Fire" | "Water" | "Lightning" | "Psychic"
  | "Fighting" | "Darkness" | "Metal" | "Dragon" | "Colorless";

export interface AttackData {
  name: string;
  cost: EnergyType[];
  /** Raw printed damage, e.g. "90×", "20+", "120", or "" when none. */
  damage: string;
  effect?: string;
  /** Official Indonesian attack name / effect text (asia.pokemon-card.com/id). */
  nameId?: string;
  effectId?: string;
}

export interface AbilityData {
  name: string;
  type: string;
  effect: string;
  /** Official Indonesian ability name / effect text. */
  nameId?: string;
  effectId?: string;
}

/** Printed tags that effects refer to ("Tera Pokémon", "Ancient", "Future"); not on TCGdex, see cards/tags.json. */
export type CardTag = "Tera" | "Ancient" | "Future";

interface CardBase {
  /** Stable key: one per distinct card (name + rules text), e.g. "mega-charizard-x-ex". */
  key: string;
  /** TCGdex id the mechanics were taken from, e.g. "me02-125". */
  tcgdexId: string;
  nameEn: string;
  nameId: string;
  regulationMark?: string;
  tags?: CardTag[];
}

export interface PokemonData extends CardBase {
  category: "Pokemon";
  hp: number;
  types: EnergyType[];
  stage: "Basic" | "Stage1" | "Stage2";
  evolveFrom?: string;
  /** "ex" for Pokémon ex (incl. Mega Evolution ex). */
  suffix?: string;
  /** Mega Evolution Pokémon ex: gives 3 Prize cards when Knocked Out. */
  mega: boolean;
  abilities: AbilityData[];
  attacks: AttackData[];
  weaknesses: { type: EnergyType; value: string }[];
  resistances: { type: EnergyType; value: string }[];
  retreat: number;
}

export interface TrainerData extends CardBase {
  category: "Trainer";
  trainerType: "Item" | "Supporter" | "Stadium" | "Tool";
  aceSpec: boolean;
  effect: string;
  /** Official Indonesian rules text. */
  effectId?: string;
  /** An Item played as a Basic {C} Pokémon (the Antique Fossils): its HP and Abilities while it's in play. */
  fossil?: { hp: number; abilities: AbilityData[] };
  /** Half of a two-card Stadium (the Legendary ones): it's only played together with the other half, as 1 Stadium. */
  half?: "left" | "right";
  /** Attacks printed on a Pokémon Tool (Technical Machines): the Pokémon it's attached to can use them. */
  attacks?: AttackData[];
}

export interface EnergyData extends CardBase {
  category: "Energy";
  energyType: "Basic" | "Special";
  /** For basic energy: the type it provides. */
  provides?: EnergyType;
  effect?: string;
  /** Official Indonesian rules text (special energy only). */
  effectId?: string;
}

export type CardData = PokemonData | TrainerData | EnergyData;

export interface DeckEntryData {
  /** Position on the official list page, "001".."025". */
  no: string;
  cardKey: string;
  qty: number;
  /** Indonesian card image, relative to /public. */
  image: string;
  imageSmall: string;
}

export interface DeckData {
  id: DeckId;
  nameId: string;
  entries: DeckEntryData[];
}

export type DeckId = "charizard" | "gardevoir" | "sharpedo" | "dragonite";
