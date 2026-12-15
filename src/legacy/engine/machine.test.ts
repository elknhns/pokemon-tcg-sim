import { describe, expect, it } from "vitest";
import { createActor } from "xstate";
import { gameMachine } from "./machine";
import { initGame, isBasicPokemon } from "./setup";
import { fireDeck, fireEnergy } from "./__fixtures__/cards";

function bootedActor() {
  const game = initGame({
    players: [
      { name: "A", deck: fireDeck() },
      { name: "B", deck: fireDeck() },
    ],
    seed: 7,
    firstPlayer: 0,
  });
  const actor = createActor(gameMachine, { input: { game } });
  actor.start();
  return actor;
}

describe("gameMachine", () => {
  it("starts in setup and moves to playing once both Actives are placed", () => {
    const actor = bootedActor();
    expect(actor.getSnapshot().value).toBe("setup");

    for (const pid of [0, 1] as const) {
      const game = actor.getSnapshot().context.game;
      const basic = game.players[pid].hand.find(isBasicPokemon)!;
      actor.send({ type: "COMMIT_STARTING", player: pid, activeUid: basic.uid, benchUids: [] });
    }
    actor.send({ type: "START" });

    const snap = actor.getSnapshot();
    expect(snap.value).toBe("playing");
    expect(snap.context.game.phase).toBe("main"); // first player has drawn
  });

  it("rejects a second energy attachment in the same turn", () => {
    const actor = bootedActor();
    for (const pid of [0, 1] as const) {
      const game = actor.getSnapshot().context.game;
      const basic = game.players[pid].hand.find(isBasicPokemon)!;
      actor.send({ type: "COMMIT_STARTING", player: pid, activeUid: basic.uid, benchUids: [] });
    }
    actor.send({ type: "START" });

    const board = actor.getSnapshot().context.game.players[0];
    const energies = board.hand.filter((c) => c.def.id === fireEnergy.id);
    actor.send({ type: "ATTACH_ENERGY", energyUid: energies[0].uid, targetUid: board.active!.uid });
    expect(actor.getSnapshot().context.game.players[0].active!.attachedEnergy.length).toBe(1);

    // Guard blocks the second attach; state is unchanged.
    actor.send({ type: "ATTACH_ENERGY", energyUid: energies[1].uid, targetUid: board.active!.uid });
    expect(actor.getSnapshot().context.game.players[0].active!.attachedEnergy.length).toBe(1);
  });

  it("passes the turn with END_TURN", () => {
    const actor = bootedActor();
    for (const pid of [0, 1] as const) {
      const game = actor.getSnapshot().context.game;
      const basic = game.players[pid].hand.find(isBasicPokemon)!;
      actor.send({ type: "COMMIT_STARTING", player: pid, activeUid: basic.uid, benchUids: [] });
    }
    actor.send({ type: "START" });
    expect(actor.getSnapshot().context.game.activePlayer).toBe(0);

    actor.send({ type: "END_TURN" });
    const snap = actor.getSnapshot();
    expect(snap.context.game.activePlayer).toBe(1);
    expect(snap.context.game.turn).toBe(2);
    expect(snap.context.game.isFirstTurn).toBe(false);
  });
});
