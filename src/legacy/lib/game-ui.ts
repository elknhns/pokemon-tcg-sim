/**
 * View-layer helpers: auto-choosing starting Pokémon and energy-type theming.
 */

import type { CardInstance, EnergyType, PokemonCardDef } from "@/legacy/engine/types";

/**
 * v1 auto-setup: Active = first Basic in hand, Bench = the next Basics (max 5).
 * Replaced by interactive setup later.
 */
export function chooseStartingPokemon(hand: CardInstance[]): {
  activeUid: string;
  benchUids: string[];
} {
  const basics = hand.filter(
    (c) => c.def.supertype === "Pokémon" && (c.def as PokemonCardDef).stage === "Basic",
  );
  if (basics.length === 0) throw new Error("No Basic Pokémon to start with");
  return {
    activeUid: basics[0].uid,
    benchUids: basics.slice(1, 6).map((c) => c.uid),
  };
}

/**
 * Per energy type: a Tailwind color and the official TCG single-letter symbol
 * (G/R/W/L/P/F/D/M/N/C). Rendered as a colored circle — no emoji.
 */
export const ENERGY_THEME: Record<EnergyType, { color: string; text: string; letter: string }> = {
  Grass: { color: "bg-green-500", text: "text-white", letter: "G" },
  Fire: { color: "bg-red-500", text: "text-white", letter: "R" },
  Water: { color: "bg-blue-500", text: "text-white", letter: "W" },
  Lightning: { color: "bg-yellow-400", text: "text-black", letter: "L" },
  Psychic: { color: "bg-purple-500", text: "text-white", letter: "P" },
  Fighting: { color: "bg-orange-700", text: "text-white", letter: "F" },
  Darkness: { color: "bg-slate-800", text: "text-white", letter: "D" },
  Metal: { color: "bg-slate-400", text: "text-black", letter: "M" },
  Dragon: { color: "bg-amber-500", text: "text-black", letter: "N" },
  Colorless: { color: "bg-gray-300", text: "text-black", letter: "C" },
};

/** Group a flat list of energy types into [type, count] pairs (stable order). */
export function groupEnergy(types: EnergyType[]): [EnergyType, number][] {
  const counts = new Map<EnergyType, number>();
  for (const t of types) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts.entries()];
}
