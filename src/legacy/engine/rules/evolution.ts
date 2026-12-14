/**
 * Evolution legality.
 *
 * Rules enforced:
 *  - The evolution card's `evolvesFrom` must match the current top Pokémon's name.
 *  - A Pokémon cannot evolve the turn it was played (`playedThisTurn`).
 *  - A Pokémon cannot evolve more than once per turn (`evolvedThisTurn`).
 *  - Stage must be the immediate next stage (Basic→Stage 1→Stage 2). This falls
 *    out of the `evolvesFrom` name match for standard lines.
 *
 * Note: the turn-1 setup restriction (Pokémon placed during setup can't evolve
 * on the first turn) is covered by `playedThisTurn` being set during setup
 * placement and cleared at end of each turn.
 */

import type { CardInstance, InPlayPokemon, PokemonCardDef } from "../types";
import { pokemonDef } from "../helpers";

export interface EvolutionCheck {
  ok: boolean;
  reason?: string;
}

export function canEvolve(
  target: InPlayPokemon,
  evolutionCard: CardInstance,
): EvolutionCheck {
  if (evolutionCard.def.supertype !== "Pokémon") {
    return { ok: false, reason: "Card is not a Pokémon" };
  }
  const evo = evolutionCard.def as PokemonCardDef;
  if (!evo.evolvesFrom) {
    return { ok: false, reason: "Card does not evolve from anything" };
  }
  if (target.playedThisTurn) {
    return { ok: false, reason: "Pokémon was played this turn" };
  }
  if (target.evolvedThisTurn) {
    return { ok: false, reason: "Pokémon already evolved this turn" };
  }
  const current = pokemonDef(target);
  if (evo.evolvesFrom !== current.name) {
    return {
      ok: false,
      reason: `${evo.name} evolves from ${evo.evolvesFrom}, not ${current.name}`,
    };
  }
  return { ok: true };
}
