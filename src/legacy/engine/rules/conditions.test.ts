import { describe, expect, it } from "vitest";
import { applyCondition, runCheckup } from "./conditions";
import type { GameState, InPlayPokemon } from "../types";
import { charmander } from "../__fixtures__/cards";
import { createRng } from "../rng";

function mkPokemon(): InPlayPokemon {
  return {
    uid: "x",
    stack: [{ uid: "x", def: charmander, owner: 0 }],
    attachedEnergy: [],
    attachedTools: [],
    damage: 0,
    conditions: [],
    evolvedThisTurn: false,
    playedThisTurn: false,
    abilitiesUsedThisTurn: [],
    cannotAttackUntilTurnAfter: null,
  };
}

describe("applyCondition", () => {
  it("stacks Poisoned and Burned together", () => {
    const p = mkPokemon();
    applyCondition(p, "Poisoned");
    applyCondition(p, "Burned");
    expect(p.conditions).toEqual(["Poisoned", "Burned"]);
  });

  it("replaces mutually-exclusive conditions", () => {
    const p = mkPokemon();
    applyCondition(p, "Asleep");
    applyCondition(p, "Paralyzed");
    expect(p.conditions).toEqual(["Paralyzed"]);
    applyCondition(p, "Confused");
    expect(p.conditions).toEqual(["Confused"]);
  });

  it("keeps Poisoned when a sleep/paralysis condition replaces another", () => {
    const p = mkPokemon();
    applyCondition(p, "Poisoned");
    applyCondition(p, "Asleep");
    applyCondition(p, "Paralyzed");
    expect(p.conditions).toContain("Poisoned");
    expect(p.conditions).toContain("Paralyzed");
    expect(p.conditions).not.toContain("Asleep");
  });
});

describe("runCheckup", () => {
  function stateWith(active: InPlayPokemon): GameState {
    const board = {
      id: 0 as const,
      name: "A",
      hand: [],
      deck: [],
      discard: [],
      prizes: [],
      prizesTaken: 0,
      active,
      bench: [],
      energyAttachedThisTurn: false,
      supporterPlayedThisTurn: false,
      retreatedThisTurn: false,
    };
    return {
      players: [board, { ...board, id: 1, name: "B", active: null }],
      activePlayer: 0,
      turn: 2,
      phase: "between-turns",
      stadium: null,
      isFirstTurn: false,
      setupMulligans: [0, 0],
      pendingChoice: null,
      effectQueue: [],
      pendingPrizes: [],
      pendingPromotions: [],
      pendingEnergyPlacement: null,
      turnEnding: false,
      postCheckup: false,
      winner: null,
      winReason: null,
      rngSeed: 123,
      log: [],
    };
  }

  it("applies 10 poison damage", () => {
    const p = mkPokemon();
    applyCondition(p, "Poisoned");
    const state = stateWith(p);
    runCheckup(state, createRng(state.rngSeed), 0);
    expect(state.players[0].active!.damage).toBe(10);
    expect(state.players[0].active!.conditions).toContain("Poisoned");
  });

  it("applies 20 burn damage", () => {
    const p = mkPokemon();
    applyCondition(p, "Burned");
    const state = stateWith(p);
    runCheckup(state, createRng(state.rngSeed), 0);
    expect(state.players[0].active!.damage).toBe(20);
  });

  it("removes Paralysis from the player whose turn just ended", () => {
    const p = mkPokemon();
    applyCondition(p, "Paralyzed");
    const state = stateWith(p);
    runCheckup(state, createRng(state.rngSeed), 0);
    expect(state.players[0].active!.conditions).not.toContain("Paralyzed");
  });
});
