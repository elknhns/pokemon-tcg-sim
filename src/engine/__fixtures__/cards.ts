/**
 * Minimal hand-authored card definitions for engine tests. Not real card data —
 * just enough shape to exercise the rules deterministically.
 */

import type {
  CardDef,
  EnergyCardDef,
  PokemonCardDef,
  TrainerCardDef,
} from "../types";

const images = { small: "", large: "" };

export const charmander: PokemonCardDef = {
  id: "test-charmander",
  name: "Charmander",
  supertype: "Pokémon",
  setId: "test",
  number: "1",
  regulationMark: "H",
  images,
  subtypes: ["Basic"],
  stage: "Basic",
  hp: 70,
  types: ["Fire"],
  abilities: [],
  attacks: [
    { name: "Ember", cost: ["Fire"], convertedEnergyCost: 1, damage: "30", text: "" },
  ],
  weaknesses: [{ type: "Water", value: "×2" }],
  resistances: [],
  retreatCost: 1,
  rules: [],
  isEx: false,
};

export const charmeleon: PokemonCardDef = {
  ...charmander,
  id: "test-charmeleon",
  name: "Charmeleon",
  number: "2",
  subtypes: ["Stage 1"],
  stage: "Stage 1",
  hp: 100,
  evolvesFrom: "Charmander",
  attacks: [
    { name: "Flame Tail", cost: ["Fire", "Colorless"], convertedEnergyCost: 2, damage: "60", text: "" },
  ],
  retreatCost: 1,
};

export const charizardEx: PokemonCardDef = {
  ...charmander,
  id: "test-charizard-ex",
  name: "Charizard ex",
  number: "3",
  subtypes: ["Stage 2", "ex"],
  stage: "Stage 2",
  hp: 330,
  evolvesFrom: "Charmeleon",
  attacks: [
    { name: "Burning Darkness", cost: ["Fire", "Fire"], convertedEnergyCost: 2, damage: "180", text: "" },
  ],
  retreatCost: 2,
  isEx: true,
};

/** Grass Basic that is Weak to Fire — for weakness tests. */
export const grassMon: PokemonCardDef = {
  id: "test-grass",
  name: "Grasshopper",
  supertype: "Pokémon",
  setId: "test",
  number: "4",
  regulationMark: "H",
  images,
  subtypes: ["Basic"],
  stage: "Basic",
  hp: 60,
  types: ["Grass"],
  abilities: [],
  attacks: [{ name: "Tackle", cost: ["Colorless"], convertedEnergyCost: 1, damage: "10", text: "" }],
  weaknesses: [{ type: "Fire", value: "×2" }],
  resistances: [{ type: "Water", value: "-30" }],
  retreatCost: 1,
  rules: [],
  isEx: false,
};

export const fireEnergy: EnergyCardDef = {
  id: "test-fire-energy",
  name: "Fire Energy",
  supertype: "Energy",
  setId: "test",
  number: "5",
  images,
  energyKind: "Basic",
  provides: ["Fire"],
  rules: [],
};

export const waterEnergy: EnergyCardDef = {
  ...fireEnergy,
  id: "test-water-energy",
  name: "Water Energy",
  number: "6",
  provides: ["Water"],
};

export const professorsResearch: TrainerCardDef = {
  id: "test-professors-research",
  name: "Professor's Research",
  supertype: "Trainer",
  setId: "test",
  number: "7",
  images,
  trainerType: "Supporter",
  rules: ["Discard your hand and draw 7 cards."],
};

export const potion: TrainerCardDef = {
  ...professorsResearch,
  id: "test-potion",
  name: "Potion",
  number: "8",
  trainerType: "Item",
  rules: ["Heal 30 damage from 1 of your Pokémon."],
};

/** Repeat a definition `count` times into a deck list. */
export function repeat(def: CardDef, count: number): CardDef[] {
  return Array.from({ length: count }, () => def);
}

/** A legal 60-card deck guaranteed to open with a Basic (lots of Charmander). */
export function fireDeck(): CardDef[] {
  return [
    ...repeat(charmander, 12),
    ...repeat(charmeleon, 4),
    ...repeat(charizardEx, 4),
    ...repeat(professorsResearch, 4),
    ...repeat(potion, 4),
    ...repeat(fireEnergy, 32),
  ];
}
