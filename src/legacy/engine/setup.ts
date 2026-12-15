/**
 * Game setup: building card instances, the initial deal, mulligans, and
 * placing starting Pokémon.
 *
 * Flow:
 *   initGame()              → shuffle, deal 7, resolve mulligans + bonus draws,
 *                             determine who goes first; phase = "setup".
 *   commitStartingPokemon() → each player chooses their Active + initial Bench
 *                             from the Basics in hand.
 *   startGame()             → place 6 prizes each; phase = "draw" for player 1.
 *
 * Determinism: all randomness flows through the seed stored on GameState.
 */

import {
  PRIZE_COUNT,
  STARTING_HAND_SIZE,
  MAX_BENCH,
  type CardDef,
  type CardInstance,
  type GameState,
  type InPlayPokemon,
  type PlayerBoard,
  type PlayerId,
  type PokemonCardDef,
} from "./types";
import { createRng, mixSeed, shuffle, type Rng } from "./rng";

export interface PlayerSetup {
  name: string;
  /** Ordered list of 60 card definitions making up the deck. */
  deck: CardDef[];
}

export interface GameConfig {
  players: [PlayerSetup, PlayerSetup];
  seed: number;
  /** Optional override; otherwise decided by coin flip. */
  firstPlayer?: PlayerId;
  /**
   * When true (default), opening hands with no Basic are auto-reshuffled until
   * legal. Set false for interactive setup, where the player chooses to mulligan.
   */
  autoMulligan?: boolean;
}

export function createCardInstances(
  owner: PlayerId,
  defs: CardDef[],
): CardInstance[] {
  return defs.map((def, i) => ({ uid: `p${owner}-c${i}`, def, owner }));
}

export function isBasicPokemon(card: CardInstance): boolean {
  return (
    card.def.supertype === "Pokémon" &&
    (card.def as PokemonCardDef).stage === "Basic"
  );
}

export function handHasBasic(hand: CardInstance[]): boolean {
  return hand.some(isBasicPokemon);
}

function emptyBoard(id: PlayerId, name: string, deck: CardInstance[]): PlayerBoard {
  return {
    id,
    name,
    hand: [],
    deck,
    discard: [],
    prizes: [],
    prizesTaken: 0,
    active: null,
    bench: [],
    energyAttachedThisTurn: false,
    supporterPlayedThisTurn: false,
    retreatedThisTurn: false,
  };
}

/** Draw `n` cards from the top of the deck into the hand. Mutates board. */
function drawCards(board: PlayerBoard, n: number): void {
  for (let i = 0; i < n && board.deck.length > 0; i++) {
    board.hand.push(board.deck.shift()!);
  }
}

/**
 * Reshuffle a player's hand into their deck and redraw 7 until the opening hand
 * contains at least one Basic Pokémon. Returns the number of mulligans taken.
 */
function resolveMulligans(board: PlayerBoard, rng: Rng): number {
  let mulligans = 0;
  while (!handHasBasic(board.hand)) {
    board.deck = shuffle(rng, [...board.deck, ...board.hand]);
    board.hand = [];
    drawCards(board, STARTING_HAND_SIZE);
    mulligans++;
    if (mulligans > 100) break; // pathological deck guard
  }
  return mulligans;
}

export function initGame(config: GameConfig): GameState {
  const rng = createRng(config.seed);

  const boards: [PlayerBoard, PlayerBoard] = [
    emptyBoard(0, config.players[0].name, []),
    emptyBoard(1, config.players[1].name, []),
  ];

  for (const pid of [0, 1] as const) {
    const instances = createCardInstances(pid, config.players[pid].deck);
    boards[pid].deck = shuffle(rng, instances);
    drawCards(boards[pid], STARTING_HAND_SIZE);
  }

  if (config.autoMulligan !== false) {
    const mulligans: [number, number] = [
      resolveMulligans(boards[0], rng),
      resolveMulligans(boards[1], rng),
    ];
    // Each player draws bonus cards equal to the opponent's mulligan count.
    drawCards(boards[0], mulligans[1]);
    drawCards(boards[1], mulligans[0]);
  }

  const firstPlayer: PlayerId =
    config.firstPlayer ?? (rng.next() < 0.5 ? 0 : 1);

  return {
    players: boards,
    activePlayer: firstPlayer,
    turn: 0,
    phase: "setup",
    stadium: null,
    isFirstTurn: true,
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
    rngSeed: rng.seed,
    log: [],
  };
}

function makeInPlay(card: CardInstance): InPlayPokemon {
  return {
    uid: card.uid,
    stack: [card],
    attachedEnergy: [],
    attachedTools: [],
    damage: 0,
    conditions: [],
    evolvedThisTurn: false,
    playedThisTurn: true, // setup Pokémon can't evolve on the first turn
    abilitiesUsedThisTurn: [],
    cannotAttackUntilTurnAfter: null,
  };
}

/**
 * Place a player's starting Active and Bench from the Basics in their hand.
 * Mutates a cloned state and returns it. Validates legality.
 */
export function commitStartingPokemon(
  state: GameState,
  player: PlayerId,
  activeUid: string,
  benchUids: string[],
): GameState {
  const next = structuredClone(state);
  const board = next.players[player];

  const take = (uid: string): CardInstance => {
    const idx = board.hand.findIndex((c) => c.uid === uid);
    if (idx === -1) throw new Error(`Card ${uid} not in hand`);
    const [card] = board.hand.splice(idx, 1);
    if (!isBasicPokemon(card)) {
      throw new Error(`${card.def.name} is not a Basic Pokémon`);
    }
    return card;
  };

  if (benchUids.length > MAX_BENCH) {
    throw new Error(`Bench limited to ${MAX_BENCH} Pokémon`);
  }

  const activeCard = take(activeUid);
  board.active = makeInPlay(activeCard);
  board.bench = benchUids.map((uid) => makeInPlay(take(uid)));

  return next;
}

/**
 * Mulligan: reveal a no-Basic opening hand, shuffle it back, and redraw 7, and
 * record the mulligan. The opponent's bonus cards are NOT drawn now — they are
 * resolved in `startGame` once both players have set up (per the rules).
 *
 * The reshuffle uses a per-player stream derived from (seed, player, mulligan #)
 * and deliberately does NOT advance the shared `rngSeed`. During online setup
 * both players mulligan simultaneously and each client applies the two players'
 * mulligans in whatever order they arrive; keeping each player's shuffle a pure
 * function of its own mulligan count makes the outcome order-independent (both
 * clients converge) and leaves the in-game RNG stream untouched.
 */
export function mulligan(state: GameState, player: PlayerId): GameState {
  const next = structuredClone(state);
  const board = next.players[player];
  const rng = createRng(mixSeed(next.rngSeed, player + 1, next.setupMulligans[player] + 1));
  board.deck = shuffle(rng, [...board.deck, ...board.hand]);
  board.hand = [];
  drawCards(board, STARTING_HAND_SIZE);
  next.setupMulligans[player] += 1;
  return next;
}

/**
 * Both players have placed their Pokémon: grant bonus draws by the *net*
 * mulligan difference — each player draws a card for every EXTRA mulligan the
 * opponent took (per the Rulings Compendium). E.g. P1 mulligans once and P2
 * twice → P1 draws 1, P2 draws 0. Then place 6 prizes and begin turn 1.
 */
export function startGame(state: GameState): GameState {
  const next = structuredClone(state);
  for (const board of next.players) {
    if (!board.active) {
      throw new Error(`Player ${board.id} has not placed an Active Pokémon`);
    }
  }
  const [m0, m1] = next.setupMulligans;
  drawCards(next.players[0], Math.max(0, m1 - m0));
  drawCards(next.players[1], Math.max(0, m0 - m1));
  for (const board of next.players) {
    for (let i = 0; i < PRIZE_COUNT; i++) {
      board.prizes.push(board.deck.shift()!);
    }
  }
  next.turn = 1;
  next.phase = "draw";
  next.isFirstTurn = true;
  return next;
}
