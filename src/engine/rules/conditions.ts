/**
 * Special conditions and the between-turns "Pokémon Checkup".
 *
 * Conditions only ever exist on a player's Active Pokémon — moving to the Bench
 * (retreat, switch, evolve) clears them, which the relevant actions handle.
 *
 * Mutual exclusivity: Asleep / Paralyzed / Confused replace one another;
 * Poisoned and Burned stack alongside any of them (and each other).
 *
 * Checkup order (official): the player whose turn just ended is processed
 * first, then the opponent. Per condition:
 *   1. Poisoned  → 10 damage.
 *   2. Burned    → 20 damage, then flip; heads removes Burned.
 *   3. Asleep    → flip; heads removes Asleep.
 *   4. Paralyzed → removed during the checkup after that Pokémon's owner's turn,
 *      i.e. only for the player whose turn just ended.
 */

import {
  DAMAGE_PER_COUNTER,
  MUTUALLY_EXCLUSIVE_CONDITIONS,
  type GameState,
  type InPlayPokemon,
  type PlayerId,
  type SpecialCondition,
} from "../types";
import { flipCoin, type Rng } from "../rng";
import { opponentOf } from "../helpers";

const POISON_DAMAGE = DAMAGE_PER_COUNTER; // 10
const BURN_DAMAGE = 2 * DAMAGE_PER_COUNTER; // 20

/** Mutates `pokemon` to add a condition, enforcing mutual-exclusivity rules. */
export function applyCondition(
  pokemon: InPlayPokemon,
  condition: SpecialCondition,
): void {
  if (MUTUALLY_EXCLUSIVE_CONDITIONS.includes(condition)) {
    pokemon.conditions = pokemon.conditions.filter(
      (c) => !MUTUALLY_EXCLUSIVE_CONDITIONS.includes(c),
    );
  }
  if (!pokemon.conditions.includes(condition)) {
    pokemon.conditions.push(condition);
  }
}

export function clearConditions(pokemon: InPlayPokemon): void {
  pokemon.conditions = [];
}

export function hasCondition(
  pokemon: InPlayPokemon,
  condition: SpecialCondition,
): boolean {
  return pokemon.conditions.includes(condition);
}

/** Asleep or Paralyzed Pokémon cannot attack. */
export function canAttackThroughConditions(pokemon: InPlayPokemon): boolean {
  return !hasCondition(pokemon, "Asleep") && !hasCondition(pokemon, "Paralyzed");
}

/** Asleep or Paralyzed Pokémon cannot retreat. */
export function canRetreatThroughConditions(pokemon: InPlayPokemon): boolean {
  return !hasCondition(pokemon, "Asleep") && !hasCondition(pokemon, "Paralyzed");
}

function checkupForActive(
  active: InPlayPokemon,
  rng: Rng,
  removeParalysis: boolean,
): void {
  if (hasCondition(active, "Poisoned")) {
    active.damage += POISON_DAMAGE;
  }
  if (hasCondition(active, "Burned")) {
    active.damage += BURN_DAMAGE;
    if (flipCoin(rng) === "heads") {
      active.conditions = active.conditions.filter((c) => c !== "Burned");
    }
  }
  if (hasCondition(active, "Asleep")) {
    if (flipCoin(rng) === "heads") {
      active.conditions = active.conditions.filter((c) => c !== "Asleep");
    }
  }
  if (removeParalysis && hasCondition(active, "Paralyzed")) {
    active.conditions = active.conditions.filter((c) => c !== "Paralyzed");
  }
}

/**
 * Runs the between-turns checkup. `endedTurnPlayer` is the player whose turn
 * just finished (still the active player at this point). Mutates `state`.
 * Knock-outs from poison/burn are detected later by the win/KO pass.
 */
export function runCheckup(
  state: GameState,
  rng: Rng,
  endedTurnPlayer: PlayerId,
): void {
  const order: PlayerId[] = [endedTurnPlayer, opponentOf(endedTurnPlayer)];
  for (const pid of order) {
    const active = state.players[pid].active;
    if (!active) continue;
    // Paralysis recovers only for the player whose turn just ended.
    checkupForActive(active, rng, pid === endedTurnPlayer);
  }
  state.rngSeed = rng.seed;
}
