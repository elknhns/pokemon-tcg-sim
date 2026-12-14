import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { commitStartingPokemon, initGame, isBasicPokemon, startGame } from "@/legacy/engine/setup";
import { endTurn, startTurn } from "@/legacy/engine/actions";
import type { GameState } from "@/legacy/engine/types";
import { fireDeck } from "@/legacy/engine/__fixtures__/cards";
import { MAX_BENCH, PRIZE_COUNT } from "@/legacy/engine/types";

function startedGame(seed: number): GameState {
  let state = initGame({
    players: [
      { name: "A", deck: fireDeck() },
      { name: "B", deck: fireDeck() },
    ],
    seed,
    firstPlayer: 0,
  });
  for (const pid of [0, 1] as const) {
    const basic = state.players[pid].hand.find(isBasicPokemon)!;
    state = commitStartingPokemon(state, pid, basic.uid, []);
  }
  return startGame(state);
}

function assertInvariants(state: GameState): void {
  for (const board of state.players) {
    // Bench never exceeds 5.
    expect(board.bench.length).toBeLessThanOrEqual(MAX_BENCH);
    // Prizes taken + remaining always equals 6.
    expect(board.prizesTaken + board.prizes.length).toBe(PRIZE_COUNT);
    expect(board.prizesTaken).toBeLessThanOrEqual(PRIZE_COUNT);
    // Per-board cards are conserved at 60 (cards never cross players).
    const total =
      board.hand.length +
      board.deck.length +
      board.discard.length +
      board.prizes.length +
      (board.active ? 1 : 0) +
      board.bench.length +
      // energy/tools attached to in-play Pokémon
      [board.active, ...board.bench]
        .filter(Boolean)
        .reduce(
          (n, p) => n + (p!.stack.length - 1) + p!.attachedEnergy.length + p!.attachedTools.length,
          0,
        );
    expect(total).toBe(60);
    // No negative damage anywhere.
    for (const p of [board.active, ...board.bench].filter(Boolean)) {
      expect(p!.damage).toBeGreaterThanOrEqual(0);
    }
  }
}

describe("game invariants (property-based)", () => {
  it("holds across setup for any seed", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2_000_000_000 }), (seed) => {
        assertInvariants(startedGame(seed));
      }),
      { numRuns: 200 },
    );
  });

  it("holds while passing turns until the game ends", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2_000_000_000 }), (seed) => {
        let state = startTurn(startedGame(seed));
        for (let i = 0; i < 80 && state.phase !== "game-over"; i++) {
          assertInvariants(state);
          state = endTurn(state);
        }
        assertInvariants(state);
      }),
      { numRuns: 100 },
    );
  });
});
