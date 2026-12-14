/**
 * Win-condition evaluation.
 *
 * Three ways to win:
 *  1. Prizes  — take all 6 of your prize cards.
 *  2. No Pokémon — opponent has no Pokémon in play (after KO resolution).
 *  3. Deck-out — a player cannot draw at the start of their turn (handled by
 *     the draw action, which calls `flagDeckOut`).
 *
 * Simultaneous conditions (e.g. both players left with no Pokémon after a
 * double-KO) result in a draw: winner = null but the game is over.
 */

import { PRIZE_COUNT, type GameState, type PlayerId, type WinReason } from "../types";
import { opponentOf } from "../helpers";

export interface WinOutcome {
  winner: PlayerId | null; // null = draw
  reason: WinReason;
}

/** A player who has taken all their prizes, if any. */
export function prizesWinner(state: GameState): PlayerId | null {
  for (const board of state.players) {
    if (board.prizesTaken >= PRIZE_COUNT) return board.id;
  }
  return null;
}

/** Players with no Pokémon in play (no Active and empty Bench). */
export function playersWithNoPokemon(state: GameState): PlayerId[] {
  return state.players
    .filter((b) => !b.active && b.bench.length === 0)
    .map((b) => b.id);
}

/**
 * Evaluate prize and no-Pokémon conditions. Should be called after KO/promotion
 * resolution. Returns null if the game continues.
 */
export function evaluateWin(state: GameState): WinOutcome | null {
  const byPrizes = prizesWinner(state);
  if (byPrizes !== null) return { winner: byPrizes, reason: "prizes" };

  const empty = playersWithNoPokemon(state);
  if (empty.length === 2) return { winner: null, reason: "no-pokemon" };
  if (empty.length === 1) {
    return { winner: opponentOf(empty[0]), reason: "no-pokemon" };
  }
  return null;
}
