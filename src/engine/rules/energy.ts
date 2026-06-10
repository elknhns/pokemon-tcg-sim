/**
 * Energy cost satisfaction.
 *
 * An attack cost is a list of EnergyType. "Colorless" is a wildcard payable by
 * any energy; a specific type (e.g. "Fire") must be paid by an energy that
 * provides that type. Because special energies can provide multiple types, the
 * general problem is a bipartite matching between cost symbols and attached
 * energy cards. Sizes are tiny (≤ ~6), so Kuhn's algorithm is plenty fast.
 */

import type { EnergyType, InPlayPokemon } from "../types";
import { energyProvided } from "../helpers";

/**
 * Returns true if the multiset of `available` energy cards can satisfy `cost`.
 * `available` is a list of cards, each represented by the energy types it provides.
 */
export function canPayCost(
  available: EnergyType[][],
  cost: EnergyType[],
): boolean {
  const specific = cost.filter((t) => t !== "Colorless");
  const colorless = cost.length - specific.length;

  // Match each specific requirement to a distinct energy that provides its type.
  const matchEnergyForReq: number[] = new Array(specific.length).fill(-1);
  const energyTakenBy: number[] = new Array(available.length).fill(-1);

  const tryAssign = (reqIdx: number, visited: boolean[]): boolean => {
    for (let e = 0; e < available.length; e++) {
      if (visited[e]) continue;
      if (!available[e].includes(specific[reqIdx])) continue;
      visited[e] = true;
      if (energyTakenBy[e] === -1 || tryAssign(energyTakenBy[e], visited)) {
        energyTakenBy[e] = reqIdx;
        matchEnergyForReq[reqIdx] = e;
        return true;
      }
    }
    return false;
  };

  for (let r = 0; r < specific.length; r++) {
    if (!tryAssign(r, new Array(available.length).fill(false))) {
      return false; // a specific requirement can't be met
    }
  }

  const usedBySpecific = matchEnergyForReq.filter((e) => e !== -1).length;
  const leftover = available.length - usedBySpecific;
  return leftover >= colorless;
}

/** Convenience: can this Pokémon pay the given attack/ability cost right now? */
export function pokemonCanPayCost(
  pokemon: InPlayPokemon,
  cost: EnergyType[],
): boolean {
  const available = pokemon.attachedEnergy.map(energyProvided);
  return canPayCost(available, cost);
}

/** Retreat cost is N Colorless — any N attached energy cards can pay it. */
export function canPayRetreatCost(
  pokemon: InPlayPokemon,
  retreatCost: number,
): boolean {
  return pokemon.attachedEnergy.length >= retreatCost;
}
