/**
 * XState v5 machine wrapping the pure engine. The engine enforces the rules and
 * computes phase transitions; this machine holds the GameState, exposes a typed
 * event interface to the UI, and gates events by game phase.
 *
 * Engine actions throw on illegal moves. The UI should pre-validate using the
 * selectors, but actions also catch errors as a backstop so a stray event can
 * never crash the actor.
 */

import { assign, setup } from "xstate";
import type { GameState, PlayerId } from "./types";
import {
  attachEnergy,
  attack,
  endTurn,
  evolve,
  playBasicToBench,
  placeEnergy,
  playItem,
  playSupporter,
  promoteActive,
  resolveChoice,
  retreat,
  startTurn,
  takePrizes,
  useAbility,
} from "./actions";
import { commitStartingPokemon, mulligan, startGame } from "./setup";
import * as sel from "./selectors";

export interface GameContext {
  game: GameState;
}

export type GameEvent =
  | { type: "COMMIT_STARTING"; player: PlayerId; activeUid: string; benchUids: string[] }
  | { type: "START" }
  | { type: "ATTACH_ENERGY"; energyUid: string; targetUid: string }
  | { type: "PLAY_BASIC"; uid: string }
  | { type: "EVOLVE"; evolutionUid: string; targetUid: string }
  | { type: "RETREAT"; newActiveUid: string; energyToDiscard?: string[] }
  | { type: "PLAY_SUPPORTER"; uid: string }
  | { type: "PLAY_ITEM"; uid: string }
  | { type: "PROMOTE"; player: PlayerId; benchUid: string }
  | { type: "USE_ABILITY"; pokemonUid: string; abilityName: string }
  | { type: "RESOLVE_CHOICE"; selection: string[] }
  | { type: "TAKE_PRIZES"; selection: string[] }
  | { type: "PLACE_ENERGY"; assignments: { energyUid: string; targetUid: string }[] }
  | { type: "MULLIGAN"; player: PlayerId }
  | { type: "ATTACK"; index: number }
  | { type: "END_TURN" };

export interface GameInput {
  game: GameState;
}

/** Apply an engine transition, swallowing illegal-move errors. */
function apply(game: GameState, fn: () => GameState): Partial<GameContext> {
  try {
    return { game: fn() };
  } catch {
    return {};
  }
}

export const gameMachine = setup({
  types: {
    context: {} as GameContext,
    events: {} as GameEvent,
    input: {} as GameInput,
  },
  guards: {
    isGameOver: ({ context }) => sel.isGameOver(context.game),
    bothActivesPlaced: ({ context }) =>
      context.game.players.every((p) => p.active !== null),
    canAttachEnergy: ({ context }) => sel.canAttachEnergy(context.game),
    canPlaySupporter: ({ context }) => sel.canPlaySupporter(context.game),
    canRetreat: ({ context }) => sel.canRetreat(context.game),
    canEndTurn: ({ context }) => sel.canEndTurn(context.game),
    canAttack: ({ context, event }) =>
      event.type === "ATTACK" && sel.canAttack(context.game, event.index),
  },
  actions: {
    commitStarting: assign(({ context, event }) => {
      if (event.type !== "COMMIT_STARTING") return {};
      return apply(context.game, () =>
        commitStartingPokemon(context.game, event.player, event.activeUid, event.benchUids),
      );
    }),
    mulligan: assign(({ context, event }) => {
      if (event.type !== "MULLIGAN") return {};
      return apply(context.game, () => mulligan(context.game, event.player));
    }),
    useAbility: assign(({ context, event }) => {
      if (event.type !== "USE_ABILITY") return {};
      return apply(context.game, () =>
        useAbility(context.game, event.pokemonUid, event.abilityName),
      );
    }),
    resolveChoice: assign(({ context, event }) => {
      if (event.type !== "RESOLVE_CHOICE") return {};
      return apply(context.game, () => resolveChoice(context.game, event.selection));
    }),
    takePrizes: assign(({ context, event }) => {
      if (event.type !== "TAKE_PRIZES") return {};
      return apply(context.game, () => takePrizes(context.game, event.selection));
    }),
    placeEnergy: assign(({ context, event }) => {
      if (event.type !== "PLACE_ENERGY") return {};
      return apply(context.game, () => placeEnergy(context.game, event.assignments));
    }),
    startGame: assign(({ context }) =>
      apply(context.game, () => startTurn(startGame(context.game))),
    ),
    attachEnergy: assign(({ context, event }) => {
      if (event.type !== "ATTACH_ENERGY") return {};
      return apply(context.game, () =>
        attachEnergy(context.game, event.energyUid, event.targetUid),
      );
    }),
    playBasic: assign(({ context, event }) => {
      if (event.type !== "PLAY_BASIC") return {};
      return apply(context.game, () => playBasicToBench(context.game, event.uid));
    }),
    evolve: assign(({ context, event }) => {
      if (event.type !== "EVOLVE") return {};
      return apply(context.game, () =>
        evolve(context.game, event.evolutionUid, event.targetUid),
      );
    }),
    retreat: assign(({ context, event }) => {
      if (event.type !== "RETREAT") return {};
      return apply(context.game, () =>
        retreat(context.game, event.newActiveUid, event.energyToDiscard),
      );
    }),
    playSupporter: assign(({ context, event }) => {
      if (event.type !== "PLAY_SUPPORTER") return {};
      return apply(context.game, () => playSupporter(context.game, event.uid));
    }),
    playItem: assign(({ context, event }) => {
      if (event.type !== "PLAY_ITEM") return {};
      return apply(context.game, () => playItem(context.game, event.uid));
    }),
    promote: assign(({ context, event }) => {
      if (event.type !== "PROMOTE") return {};
      return apply(context.game, () =>
        promoteActive(context.game, event.player, event.benchUid),
      );
    }),
    attack: assign(({ context, event }) => {
      if (event.type !== "ATTACK") return {};
      return apply(context.game, () => attack(context.game, event.index));
    }),
    endTurn: assign(({ context }) => apply(context.game, () => endTurn(context.game))),
  },
}).createMachine({
  id: "pokemon-tcg",
  context: ({ input }) => ({ game: input.game }),
  initial: "setup",
  states: {
    setup: {
      on: {
        COMMIT_STARTING: { actions: "commitStarting" },
        MULLIGAN: { actions: "mulligan" },
        START: { guard: "bothActivesPlaced", target: "playing", actions: "startGame" },
      },
    },
    playing: {
      always: { guard: "isGameOver", target: "gameOver" },
      on: {
        ATTACH_ENERGY: { guard: "canAttachEnergy", actions: "attachEnergy" },
        PLAY_BASIC: { actions: "playBasic" },
        EVOLVE: { actions: "evolve" },
        RETREAT: { guard: "canRetreat", actions: "retreat" },
        PLAY_SUPPORTER: { guard: "canPlaySupporter", actions: "playSupporter" },
        PLAY_ITEM: { actions: "playItem" },
        USE_ABILITY: { actions: "useAbility" },
        RESOLVE_CHOICE: { actions: "resolveChoice" },
        TAKE_PRIZES: { actions: "takePrizes" },
        PLACE_ENERGY: { actions: "placeEnergy" },
        PROMOTE: { actions: "promote" },
        ATTACK: { guard: "canAttack", actions: "attack" },
        END_TURN: { guard: "canEndTurn", actions: "endTurn" },
      },
    },
    gameOver: { type: "final" },
  },
});
