import { describe, expect, it } from "vitest";
import {
  commitStartingPokemon,
  handHasBasic,
  initGame,
  startGame,
  isBasicPokemon,
} from "./setup";
import {
  attachEnergy,
  attack,
  endTurn,
  evolve,
  playBasicToBench,
  startTurn,
  takePrizes,
} from "./actions";
import type { CardInstance, GameState, InPlayPokemon, PlayerBoard } from "./types";
import {
  charizardEx,
  charmander,
  charmeleon,
  fireDeck,
  fireEnergy,
  repeat,
} from "./__fixtures__/cards";
import { createCardInstances } from "./setup";

const SEED = 42;

function newGame(): GameState {
  return initGame({
    players: [
      { name: "Ash", deck: fireDeck() },
      { name: "Gary", deck: fireDeck() },
    ],
    seed: SEED,
    firstPlayer: 0,
  });
}

/** Place each player's first Basic as Active, then start the game. */
function startedGame(): GameState {
  let state = newGame();
  for (const pid of [0, 1] as const) {
    const basic = state.players[pid].hand.find(isBasicPokemon)!;
    state = commitStartingPokemon(state, pid, basic.uid, []);
  }
  return startGame(state);
}

describe("setup", () => {
  it("deals 7 cards with at least one Basic to each player", () => {
    const state = newGame();
    for (const board of state.players) {
      expect(board.hand.length).toBeGreaterThanOrEqual(7);
      expect(handHasBasic(board.hand)).toBe(true);
    }
  });

  it("places 6 prizes each and starts on turn 1", () => {
    const state = startedGame();
    for (const board of state.players) {
      expect(board.prizes.length).toBe(6);
      expect(board.active).not.toBeNull();
    }
    expect(state.turn).toBe(1);
    expect(state.phase).toBe("draw");
    expect(state.isFirstTurn).toBe(true);
  });

  it("conserves total card count through setup", () => {
    const state = startedGame();
    for (const board of state.players) {
      const total =
        board.hand.length +
        board.deck.length +
        board.discard.length +
        board.prizes.length +
        (board.active ? 1 : 0) +
        board.bench.length;
      expect(total).toBe(60);
    }
  });
});

describe("turn actions", () => {
  it("draws a card at the start of the turn", () => {
    const state = startedGame();
    const before = state.players[0].hand.length;
    const next = startTurn(state);
    expect(next.players[0].hand.length).toBe(before + 1);
    expect(next.phase).toBe("main");
  });

  it("allows only one Energy attachment per turn", () => {
    let state = startTurn(startedGame());
    const board = state.players[0];
    const energies = board.hand.filter((c) => c.def.id === fireEnergy.id);
    state = attachEnergy(state, energies[0].uid, board.active!.uid);
    expect(state.players[0].active!.attachedEnergy.length).toBe(1);
    expect(() =>
      attachEnergy(state, energies[1].uid, state.players[0].active!.uid),
    ).toThrow(/already attached/i);
  });

  it("enforces the 5-Pokémon Bench limit", () => {
    let state = startTurn(startedGame());
    // Inject six Basic Pokémon into the active player's hand with unique uids.
    const basics = createCardInstances(0, repeat(charmander, 6)).map((c, i) => ({
      ...c,
      uid: `bench-${i}`,
    }));
    state.players[0].hand.push(...basics);
    for (let i = 0; i < 5; i++) {
      state = playBasicToBench(state, basics[i].uid);
    }
    expect(state.players[0].bench.length).toBe(5);
    expect(() => playBasicToBench(state, basics[5].uid)).toThrow(/full/i);
  });

  it("prevents the player going first from attacking on turn 1", () => {
    const state = startTurn(startedGame());
    expect(() => attack(state, 0)).toThrow(/first turn/i);
  });

  it("blocks evolving a Pokémon the turn it was played", () => {
    let state = startTurn(startedGame());
    const charmeleonCard = state.players[0].hand.find((c) => c.def.id === charmeleon.id);
    // Active Charmander was placed during setup (playedThisTurn cleared only at
    // end of its owner's turn) → still cannot evolve on the first turn.
    if (charmeleonCard) {
      expect(() => evolve(state, charmeleonCard.uid, state.players[0].active!.uid)).toThrow();
    }
  });
});

// ---------------------------------------------------------------------------
// Combat: build controlled boards directly for deterministic outcomes.
// ---------------------------------------------------------------------------

function inPlay(def: CardInstance["def"], uid: string, owner: 0 | 1): InPlayPokemon {
  return {
    uid,
    stack: [{ uid, def, owner }],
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

function combatState(
  configure: (a: PlayerBoard, b: PlayerBoard) => void,
): GameState {
  const mkBoard = (id: 0 | 1, name: string): PlayerBoard => ({
    id,
    name,
    hand: [],
    deck: createCardInstances(id, [fireEnergy, fireEnergy, fireEnergy]),
    discard: [],
    prizes: createCardInstances(id, [fireEnergy, fireEnergy, fireEnergy, fireEnergy, fireEnergy, fireEnergy]),
    prizesTaken: 0,
    active: null,
    bench: [],
    energyAttachedThisTurn: false,
    supporterPlayedThisTurn: false,
    retreatedThisTurn: false,
  });
  const a = mkBoard(0, "A");
  const b = mkBoard(1, "B");
  configure(a, b);
  return {
    players: [a, b],
    activePlayer: 0,
    turn: 3,
    phase: "main",
    stadium: null,
    isFirstTurn: false,
    pendingChoice: null,
    effectQueue: [],
    pendingPrizes: [],
    turnEnding: false,
    postCheckup: false,
    winner: null,
    winReason: null,
    rngSeed: SEED,
    log: [],
  };
}

describe("combat", () => {
  it("knocks out a Pokémon; the player picks one prize", () => {
    const state = combatState((a, b) => {
      const charizard = inPlay(charizardEx, "a-zard", 0);
      charizard.attachedEnergy = createCardInstances(0, [fireEnergy, fireEnergy]);
      a.active = charizard;
      b.active = inPlay(charmander, "b-char", 1); // 70 HP
      b.bench = [inPlay(charmander, "b-bench", 1)]; // something to promote to
    });
    const afterAttack = attack(state, 0); // Burning Darkness, 180
    // Prize not auto-taken: the active player owes 1 pick.
    expect(afterAttack.pendingPrizes).toEqual([{ player: 0, count: 1 }]);
    expect(afterAttack.players[0].prizesTaken).toBe(0);

    const prizeUid = afterAttack.players[0].prizes[0].uid;
    const done = takePrizes(afterAttack, [prizeUid]);
    expect(done.players[0].prizesTaken).toBe(1);
    expect(done.players[1].active!.uid).toBe("b-bench"); // promoted
    expect(done.activePlayer).toBe(1); // turn passed
  });

  it("owes two prizes for knocking out a Pokémon ex", () => {
    const state = combatState((a, b) => {
      const attacker = inPlay(charizardEx, "a-zard", 0);
      attacker.attachedEnergy = createCardInstances(0, [fireEnergy, fireEnergy]);
      a.active = attacker;
      const victim = inPlay(charizardEx, "b-zard", 1);
      victim.damage = 160; // 330 HP, +180 → KO
      b.active = victim;
    });
    const afterAttack = attack(state, 0);
    expect(afterAttack.pendingPrizes).toEqual([{ player: 0, count: 2 }]);
    const uids = afterAttack.players[0].prizes.slice(0, 2).map((c) => c.uid);
    const done = takePrizes(afterAttack, uids);
    expect(done.players[0].prizesTaken).toBe(2);
  });

  it("wins the game by taking the last prize", () => {
    const state = combatState((a, b) => {
      const attacker = inPlay(charizardEx, "a-zard", 0);
      attacker.attachedEnergy = createCardInstances(0, [fireEnergy, fireEnergy]);
      a.active = attacker;
      a.prizesTaken = 5;
      a.prizes = createCardInstances(0, [fireEnergy]); // 1 prize left
      b.active = inPlay(charmander, "b-char", 1);
    });
    const afterAttack = attack(state, 0);
    const done = takePrizes(afterAttack, [afterAttack.players[0].prizes[0].uid]);
    expect(done.phase).toBe("game-over");
    expect(done.winner).toBe(0);
    expect(done.winReason).toBe("prizes");
  });

  it("loses by deck-out when unable to draw", () => {
    const state = combatState((a) => {
      a.active = inPlay(charmander, "a-char", 0);
      a.deck = [];
    });
    const next = startTurn(state);
    expect(next.phase).toBe("game-over");
    expect(next.winner).toBe(1);
    expect(next.winReason).toBe("deck-out");
  });
});
