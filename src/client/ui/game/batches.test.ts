import { describe, expect, it } from "vitest";
import type { LogEntry } from "@/client/net/room-client";
import { buildScenario } from "@/client/dev/scenarios";
import { applyAction, eventsFor, viewFor, type Action, type GameState, type PlayerId } from "@/engine";
import { attackBatch } from "./AttackFx";
import { openingBatch } from "./MulliganHost";

/** Apply actions and keep player `you`'s log, the way the room client builds it. */
function play(s: GameState, you: PlayerId, steps: [PlayerId, Action][]) {
  const log: LogEntry[] = [];
  for (const [p, a] of steps) {
    const r = applyAction(s, p, a);
    if (!r.ok) throw new Error(r.error);
    const prev = viewFor(s, you), v = viewFor(r.state, you);
    log.push(...eventsFor(r.events, you).map((e) => ({ e, v, prev })));
    s = r.state;
  }
  return { s, log };
}

describe("openingBatch", () => {
  it("finds both players' revealed hands and final hand sizes, from either seat", () => {
    const s = buildScenario("mulligan", 5);
    const chooser = s.pending[0].player;
    for (const you of [0, 1] as PlayerId[]) {
      const { s: after, log } = play(s, you, [[chooser, { type: "resolvePrompt", promptId: s.pending[0].id, choice: { kind: "chooseFirst", goFirst: true } }]]);
      const b = openingBatch(log)!;
      expect(b.at).toBe(after.version);
      expect(b.hands[0].length).toBe(after.players[0].mulligans);
      expect(b.hands[1].length).toBe(after.players[1].mulligans);
      expect(b.hands[0].length).toBeGreaterThan(0); // the scenario stacks player 1's deck
      expect(b.hands[0].every((h) => h.length === 7 && h.every((k) => k !== "?"))).toBe(true);
      expect(b.dealt).toEqual([7, 7]);
    }
  });
});

describe("attackBatch", () => {
  it("keeps Punk Helmet's damage out of the attack and names the Helmet that did it", () => {
    const s = buildScenario("helmet", 4);
    const { log, s: after } = play(s, 0, [[0, { type: "attack", index: 0 }]]);
    const b = attackBatch(log, after.version)!;
    const [jellicent, carvanha] = [s.players[0].active!.id, s.players[1].active!.id];
    expect(b.targets).toEqual([carvanha]);
    expect(b.mega).toBe(false); // no rainbow, however hard it hits
    expect(b.counters).toEqual([{ target: jellicent, from: carvanha, card: "punk-helmet" }]);
  });

  it("names the attacker, its type and the Pokémon it damaged", () => {
    const s = buildScenario("dragonite", 4);
    const { log, s: after } = play(s, 0, [[0, { type: "attack", index: 0 }]]);
    const b = attackBatch(log, after.version)!;
    expect(b.from).toBe(s.players[0].active!.id);
    expect(b.type).toBe("Dragon");
    expect(b.mega).toBe(true);
    expect(b.targets).toEqual([s.players[1].active!.id]);
    expect(b.delay).toBe(0); // counted from the end of its call (no coin flips)
  });

  it("still has a hit to show when the Pokémon takes no damage (Crustle)", () => {
    const s = buildScenario("noeffect", 4);
    const { log, s: after } = play(s, 0, [[0, { type: "attack", index: 0 }]]);
    const b = attackBatch(log, after.version)!;
    expect(b.targets).toEqual([s.players[1].active!.id]);
    expect(b.blocked).toBeTruthy();
    expect(after.players[1].active!.damage).toBe(0);
  });

  it("finds the attack in an earlier update when its damage waits for a choice (Inferno X)", () => {
    const s0 = buildScenario("charizard", 2);
    const asked = play(s0, 0, [[0, { type: "attack", index: 0 }]]);
    const pr = asked.s.pending[0];
    expect(pr?.kind).toBe("effectChoose");
    // Asking which Energy to discard: no damage yet, so nothing to show.
    expect(attackBatch(asked.log, asked.s.version)).toBeNull();
    const picks = pr.kind === "effectChoose" ? pr.options.slice(0, 2) : [];
    const done = play(asked.s, 0, [[0, { type: "resolvePrompt", promptId: pr.id, choice: { kind: "effectChoose", picks } }]]);
    const b = attackBatch([...asked.log, ...done.log], done.s.version)!;
    expect(b).not.toBeNull();
    expect(b.from).toBe(s0.players[0].active!.id);
    expect(b.type).toBe("Fire");
    expect(b.targets).toEqual([s0.players[1].active!.id]);
  });

  it("is null for an update without an attack", () => {
    const s = buildScenario("dragonite", 4);
    const { log, s: after } = play(s, 0, [[0, { type: "endTurn" }]]);
    expect(attackBatch(log, after.version)).toBeNull();
  });
});

describe("view.resolving", () => {
  it("shows a Trainer waiting on a choice to both players, until it's done", () => {
    let s = buildScenario("search", 1);
    const ball = s.players[0].hand.find((u) => s.cards[u].key === "ultra-ball")!;
    const step = (a: Action) => { const r = applyAction(s, 0, a); if (!r.ok) throw new Error(r.error); s = r.state; };
    step({ type: "playTrainer", card: ball });
    for (const you of [0, 1] as PlayerId[]) {
      const v = viewFor(s, you);
      expect(v.resolving).toEqual([ball]);
      expect(v.cards[ball]).toBe("ultra-ball"); // public: both can open it
    }
    while (s.pending.length) {
      const pr = s.pending[0] as Extract<GameState["pending"][number], { kind: "effectChoose" }>;
      step({ type: "resolvePrompt", promptId: pr.id, choice: { kind: "effectChoose", picks: pr.options.slice(0, pr.min) } });
    }
    expect(viewFor(s, 1).resolving).toEqual([]);
  });
});
