/**
 * Pre-built decks for v1, expressed as (card id, count) lists referencing real
 * Regulation G/H cards in the seeded database. Each list is a legal 60-card
 * deck (≤4 of any card by name; basic Energy is exempt).
 *
 * These are simplified, self-contained builds intended to be playable end to
 * end — not tournament-optimized lists. Refine the counts/ids freely.
 */

export interface DeckCardEntry {
  id: string;
  count: number;
}

export interface DeckList {
  id: string;
  name: string;
  description: string;
  /** Dominant energy type, for theming/UI. */
  theme: string;
  cards: DeckCardEntry[];
}

const charizardEx: DeckList = {
  id: "charizard-ex",
  name: "Charizard ex",
  description:
    "A Fire-type powerhouse. Evolve into Charizard ex for huge damage, with Pidgeot ex for consistency.",
  theme: "Fire",
  cards: [
    // Pokémon (14)
    { id: "sv3-26", count: 4 }, // Charmander
    { id: "sv3-27", count: 2 }, // Charmeleon
    { id: "sv3-125", count: 3 }, // Charizard ex
    { id: "sv3-162", count: 2 }, // Pidgey
    { id: "sv3-163", count: 1 }, // Pidgeotto
    { id: "sv3-164", count: 2 }, // Pidgeot ex
    // Trainers (27)
    { id: "sv4pt5-87", count: 4 }, // Professor's Research
    { id: "sv2-185", count: 3 }, // Iono
    { id: "sv1-166", count: 4 }, // Arven
    { id: "sv1-196", count: 4 }, // Ultra Ball
    { id: "sv1-181", count: 4 }, // Nest Ball
    { id: "sv1-191", count: 4 }, // Rare Candy
    { id: "sv5-144", count: 4 }, // Buddy-Buddy Poffin
    // Energy (19)
    { id: "sve-2", count: 19 }, // Basic Fire Energy
  ],
};

const miraidonEx: DeckList = {
  id: "miraidon-ex",
  name: "Miraidon ex",
  description:
    "Lightning aggro. Miraidon ex accelerates Energy from the deck to power up Pikachu ex and friends fast.",
  theme: "Lightning",
  cards: [
    // Pokémon (11)
    { id: "sv1-81", count: 4 }, // Miraidon ex
    { id: "sv2-63", count: 3 }, // Pikachu ex
    { id: "sv2-169", count: 1 }, // Squawkabilly ex
    { id: "sv1-63", count: 2 }, // Magnemite
    { id: "sv1-64", count: 1 }, // Magneton
    // Trainers (25)
    { id: "sv4pt5-87", count: 4 }, // Professor's Research
    { id: "sv2-185", count: 3 }, // Iono
    { id: "sv1-166", count: 3 }, // Arven
    { id: "sv1-196", count: 4 }, // Ultra Ball
    { id: "sv1-181", count: 4 }, // Nest Ball
    { id: "sv1-170", count: 4 }, // Electric Generator
    { id: "sv5-144", count: 3 }, // Buddy-Buddy Poffin
    // Energy (24)
    { id: "sve-4", count: 24 }, // Basic Lightning Energy
  ],
};

export const PREBUILT_DECKS: DeckList[] = [charizardEx, miraidonEx];

export function getDeck(id: string): DeckList {
  const deck = PREBUILT_DECKS.find((d) => d.id === id);
  if (!deck) throw new Error(`Unknown deck id: ${id}`);
  return deck;
}
