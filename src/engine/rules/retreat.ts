/**
 * Manual retreat legality.
 *
 * To retreat: pay the Active Pokémon's retreat cost (discard that many energy),
 * then switch it with a Benched Pokémon. Constraints:
 *  - Once per turn (`retreatedThisTurn`).
 *  - Not while Asleep or Paralyzed.
 *  - There must be a Benched Pokémon to switch to.
 *  - Enough attached energy to pay the cost.
 *
 * (Free-switch card effects bypass this and are handled by card handlers.)
 */

import type { PlayerBoard } from "../types";
import { pokemonDef } from "../helpers";
import { canPayRetreatCost } from "./energy";
import { canRetreatThroughConditions } from "./conditions";

export interface RetreatCheck {
  ok: boolean;
  reason?: string;
  cost?: number;
}

export function canRetreat(board: PlayerBoard): RetreatCheck {
  if (!board.active) {
    return { ok: false, reason: "No Active Pokémon" };
  }
  if (board.retreatedThisTurn) {
    return { ok: false, reason: "Already retreated this turn" };
  }
  if (board.bench.length === 0) {
    return { ok: false, reason: "No Benched Pokémon to switch to" };
  }
  if (!canRetreatThroughConditions(board.active)) {
    return { ok: false, reason: "Cannot retreat while Asleep or Paralyzed" };
  }
  const cost = pokemonDef(board.active).retreatCost;
  if (!canPayRetreatCost(board.active, cost)) {
    return { ok: false, reason: "Not enough energy to pay retreat cost" };
  }
  return { ok: true, cost };
}
