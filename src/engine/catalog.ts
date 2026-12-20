/**
 * Read-only access to the generated card data (M0) plus small derived facts
 * the rules need. The engine never touches TCGdex shapes directly.
 */

import type { CardData, DeckData, DeckId, EnergyData, EnergyType, PokemonData, TrainerData } from "@/data/card-data";
import cardsJson from "@/data/generated/cards.json";
import decksJson from "@/data/generated/decks.json";

const CARDS: Record<string, CardData> = { ...(cardsJson as unknown as Record<string, CardData>) };
const DECKS = decksJson as unknown as DeckData[];

/**
 * Add card data beyond the generated set (tests today; versioned card packs
 * later, C4). A key that already exists is replaced.
 */
export function registerCards(cards: CardData[]): void {
  for (const c of cards) CARDS[c.key] = c;
}

/** Every known card. */
export const allCards = (): CardData[] => Object.values(CARDS);

export function card(key: string): CardData {
  const c = CARDS[key];
  if (!c) throw new Error(`Unknown card key: ${key}`);
  return c;
}

/** Every playable deck, in catalog order. */
export const DECK_IDS: DeckId[] = DECKS.map((d) => d.id);

export function deck(id: DeckId): DeckData {
  const d = DECKS.find((x) => x.id === id);
  if (!d) throw new Error(`Unknown deck: ${id}`);
  return d;
}

export const isPokemon = (c: CardData): c is PokemonData => c.category === "Pokemon";
/** An Item that's played as a Basic Pokémon (Antique Fossils). Everywhere but in play it's just an Item. */
export const isFossil = (c: CardData): c is TrainerData & { fossil: NonNullable<TrainerData["fossil"]> } => c.category === "Trainer" && !!c.fossil;

const fossilForms = new WeakMap<CardData, PokemonData>();
/** What this card is while it's in play as a Pokémon: itself, or a fossil's 60-HP Basic {C} Pokémon. Null for anything else. */
export function pokemonForm(c: CardData): PokemonData | null {
  if (isPokemon(c)) return c;
  if (!isFossil(c)) return null;
  let form = fossilForms.get(c);
  if (!form) {
    form = {
      key: c.key, tcgdexId: c.tcgdexId, nameEn: c.nameEn, nameId: c.nameId, ...(c.regulationMark ? { regulationMark: c.regulationMark } : {}),
      category: "Pokemon", hp: c.fossil.hp, types: ["Colorless"], stage: "Basic", mega: false,
      abilities: c.fossil.abilities, attacks: [], weaknesses: [], resistances: [], retreat: 0,
    };
    fossilForms.set(c, form);
  }
  return form;
}
export const isBasicPokemon = (c: CardData): c is PokemonData => isPokemon(c) && c.stage === "Basic";
export const isEnergy = (c: CardData): c is EnergyData => c.category === "Energy";

/** Prize cards the opponent takes when this Pokémon is Knocked Out. */
export function prizeValue(c: PokemonData): number {
  if (c.mega) return 3;
  return c.suffix === "ex" ? 2 : 1;
}

const SYMBOL: Record<string, EnergyType> = {
  G: "Grass", R: "Fire", W: "Water", L: "Lightning", P: "Psychic",
  F: "Fighting", D: "Darkness", M: "Metal", N: "Dragon", C: "Colorless",
};

/**
 * Energy types one attached Energy card provides. Basic: its type. Special:
 * parsed from "provides {X} Energy" in its text (e.g. Telepathic Psychic
 * Energy); otherwise Colorless.
 */
export function energyProvides(c: EnergyData): EnergyType[] {
  if (c.energyType === "Basic" && c.provides) return [c.provides];
  // "Provides every type of Energy but provides only 1 Energy at a time" (Legacy Energy): one unit of any type.
  if (/provides every type of Energy/.test(c.effect ?? "")) return ["Grass", "Fire", "Water", "Lightning", "Psychic", "Fighting", "Darkness", "Metal", "Dragon"];
  const m = c.effect?.match(/provides \{(\w)\} Energy/);
  return [m ? SYMBOL[m[1]] : "Colorless"];
}

/**
 * Base damage printed on an attack, for the effect-less core (M1).
 * "120" → 120, "20+" → 20 (the bonus is an effect), "90×" → 0 (needs an
 * effect to supply the multiplier), "" → 0.
 */
export function printedDamage(damage: string): number {
  if (!damage || damage.endsWith("×")) return 0;
  return parseInt(damage, 10) || 0;
}
