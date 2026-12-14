/**
 * Attack damage calculation.
 *
 * Weakness/Resistance is determined by the *attacking Pokémon's* type (SV-era
 * rule), and only applies to the printed attack damage dealt to the Pokémon
 * being attacked — not to damage placed by card effects, and not to Bench
 * damage. Card-specific modifiers (the "+"/"×" in printed damage, "does X more
 * if…") are resolved by per-card attack handlers, which pass a final `base`
 * into this function.
 */

import type { EnergyType, InPlayPokemon, Resistance, Weakness } from "../types";
import { pokemonDef } from "../helpers";

export interface ParsedDamage {
  /** Leading numeric value, e.g. 120 from "120+" / "120×" / "120". */
  base: number;
  hasPlus: boolean;
  hasTimes: boolean;
}

export function parseDamage(raw: string): ParsedDamage {
  const match = raw.match(/^(\d+)/);
  return {
    base: match ? Number(match[1]) : 0,
    hasPlus: raw.includes("+"),
    hasTimes: raw.includes("×") || raw.includes("x"),
  };
}

export interface DamageResult {
  base: number;
  final: number;
  weaknessApplied: boolean;
  resistanceApplied: boolean;
}

function applyModifier(value: number, modifier: string): number {
  const num = Number(modifier.replace(/[^0-9]/g, "")) || 0;
  if (modifier.includes("×") || modifier.toLowerCase().includes("x")) {
    return value * (num || 1);
  }
  if (modifier.trim().startsWith("-")) return value - num;
  return value + num; // "+30" or bare number treated as additive
}

/**
 * Apply Weakness then Resistance to a base damage amount.
 * No effect when base is 0 (an attack that deals no printed damage).
 */
export function computeDamage(params: {
  base: number;
  attackerTypes: EnergyType[];
  defenderWeaknesses: Weakness[];
  defenderResistances: Resistance[];
  /** Bench hits and pure-effect damage skip Weakness/Resistance. */
  applyWeaknessResistance?: boolean;
}): DamageResult {
  const {
    base,
    attackerTypes,
    defenderWeaknesses,
    defenderResistances,
    applyWeaknessResistance = true,
  } = params;

  if (base <= 0 || !applyWeaknessResistance) {
    return { base, final: Math.max(0, base), weaknessApplied: false, resistanceApplied: false };
  }

  let value = base;
  let weaknessApplied = false;
  let resistanceApplied = false;

  const weakness = defenderWeaknesses.find((w) => attackerTypes.includes(w.type));
  if (weakness) {
    value = applyModifier(value, weakness.value);
    weaknessApplied = true;
  }

  const resistance = defenderResistances.find((r) => attackerTypes.includes(r.type));
  if (resistance) {
    value = applyModifier(value, resistance.value);
    resistanceApplied = true;
  }

  return { base, final: Math.max(0, value), weaknessApplied, resistanceApplied };
}

/** Full helper: damage a defending Pokémon takes from an attacker's printed attack. */
export function damageAgainst(
  attacker: InPlayPokemon,
  defender: InPlayPokemon,
  base: number,
  applyWeaknessResistance = true,
): DamageResult {
  const def = pokemonDef(defender);
  return computeDamage({
    base,
    attackerTypes: pokemonDef(attacker).types,
    defenderWeaknesses: def.weaknesses,
    defenderResistances: def.resistances,
    applyWeaknessResistance,
  });
}
