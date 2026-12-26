import { describe, expect, it } from "vitest";
import type { LogEntry } from "@/client/net/room-client";
import { buildScenario } from "@/client/dev/scenarios";
import { applyAction, eventsFor, viewFor, type Action, type GameState, type PlayerId, type SpecialCondition } from "@/engine";
import { attackBatch } from "./AttackFx";
import { beforeDraw, checkMarks, checkView, checkupBatch, COIN_AT, cureAt, heldCoin } from "./checkup";
import { ghostViews, koBatches } from "./knockout";

/** One action's update as player `you` sees it. */
function step(s: GameState, p: PlayerId, a: Action, you: PlayerId = 0) {
  const r = applyAction(s, p, a);
  if (!r.ok) throw new Error(r.error);
  const prev = viewFor(s, you), v = viewFor(r.state, you);
  return { s: r.state, v, log: eventsFor(r.events, you).map((e): LogEntry => ({ e, v, prev })) };
}
const endTurn = (s: GameState) => step(s, 0, { type: "endTurn" });
/** The scenario with `conds` on each Active instead of its own. */
function board(mine: SpecialCondition[], theirs: SpecialCondition[], seed = 1, name = "checkup") {
  const s = buildScenario(name, seed);
  s.players[0].active!.conditions = mine;
  s.players[1].active!.conditions = theirs;
  return s;
}

describe("checkupBatch", () => {
  it("tells poison's damage from burn's by their order, each with its own beat", () => {
    const seen = new Set<boolean>();
    for (let seed = 1; seed <= 12; seed++) {
      const s = board(["Burned", "Poisoned"], [], seed), { v, log } = endTurn(s);
      const b = checkupBatch(log, v.version)!;
      expect(b.beats.map((x) => x.cond)).toEqual(["Poisoned", "Burned"]);
      expect(b.hits.map((x) => x.amount)).toEqual([10, 20]);
      expect(b.hits[1].at).toBeGreaterThanOrEqual(b.beats[1].at);
      const heads = b.beats[1].heads!;
      seen.add(heads);
      expect(b.beats[1].cured).toBe(heads);
      expect(v.players[0].active!.conditions.includes("Burned")).toBe(!heads);
      expect(b.before[s.players[0].active!.id].toSorted()).toEqual(["Burned", "Poisoned"]);
    }
    expect(seen.size).toBe(2); // both sides of the coin came up
  });

  it("shows both Active Pokémon at the same time, and conditions that do nothing between turns", () => {
    const b = checkupBatch(endTurn(board(["Asleep"], ["Poisoned", "Confused"])).log, board([], []).version + 1)!;
    expect(b.beats.map((x) => [x.player, x.cond])).toEqual([[0, "Asleep"], [1, "Poisoned"], [1, "Confused"]]);
    expect(b.beats[0].at).toBe(0);
    expect(b.beats[1].at).toBe(0);
    expect(b.beats[0].heads).toBeDefined();
  });

  it("wears paralysis off only for the player whose turn ended", () => {
    const { v, log } = endTurn(board(["Paralyzed"], ["Paralyzed"]));
    expect(checkupBatch(log, v.version)!.beats.map((x) => x.cured)).toEqual([true, false]);
  });

  it("keeps a condition on the board until it's seen to be cured", () => {
    const { v, log } = endTurn(board(["Paralyzed"], []));
    const b = checkupBatch(log, v.version)!, at = cureAt(b.beats[0]);
    expect(v.players[0].active!.conditions).toEqual([]);
    expect(checkView(v, b, [-1, -1]).players[0].active!.conditions).toEqual(["Paralyzed"]);
    expect(checkView(v, b, [at, -1]).players[0].active!.conditions).toEqual([]);
    expect(checkMarks(b, 0)).toEqual([at]);
  });

  it("is nothing when no one has a condition, or no turn ended", () => {
    const { v, log } = endTurn(board([], []));
    expect(checkupBatch(log, v.version)).toBeNull();
  });
});

describe("Knock Outs around a checkup", () => {
  it("lets poison land before the Pokémon it Knocks Out faints", () => {
    const { v, log } = endTurn(buildScenario("checkupko", 1));
    const kirlia = log[0].prev!.players[0].active!;
    const [ko, ...rest] = koBatches(log, v.version);
    expect(rest).toEqual([]);
    expect(ko.late).toBe(true);
    const b = checkupBatch(log, v.version)!;
    expect(b.beats.find((x) => x.player === 0)).toMatchObject({ mon: kirlia.id, cond: "Poisoned" });
    expect(b.hits).toMatchObject([{ target: kirlia.id, amount: 10 }]);
    // Still standing while the checkup plays, with all its damage (GameScreen holds back what hasn't landed).
    expect(ghostViews(v, [ko], ko, 0).players[0].active).toMatchObject({ id: kirlia.id, damage: kirlia.damage + 10 });
  });

  it("plays the attack's Knock Out first, then the checkup's", () => {
    const s = buildScenario("lastprize", 1);
    const me = s.players[0].active!;
    me.conditions = ["Poisoned"];
    me.damage = 290;
    s.players[0].prizes.push(...s.players[0].deck.splice(0, 3)); // the game goes on after the first
    const { v, log } = step(s, 0, { type: "attack", index: 0 });
    const kos = koBatches(log, v.version);
    expect(kos.map((x) => [x.late, x.mons.map((m) => m.p)])).toEqual([[false, [1]], [true, [0]]]);
    expect(ghostViews(v, kos, kos[0], 0).players.map((p) => !!p.active)).toEqual([true, true]);
    expect(ghostViews(v, kos, kos[1], 0).players.map((p) => !!p.active)).toEqual([true, false]);
  });

  it("doesn't count a checkup's coin among the attack's", () => {
    const s = buildScenario("noeffect", 4);
    const plain = attackBatch(step(s, 0, { type: "attack", index: 0 }).log, s.version + 1)!;
    s.players[0].active!.conditions = ["Burned"];
    const { v, log } = step(s, 0, { type: "attack", index: 0 });
    expect(log.some((x) => x.e.t === "coin" && x.e.reason === "burn")).toBe(true);
    expect(attackBatch(log, v.version)!.delay).toBe(plain.delay);
  });
});

describe("a coin thrown by hand at checkup", () => {
  it("is only this player's, and only their first", () => {
    const { v, log } = endTurn(board(["Burned", "Asleep"], ["Asleep"]));
    const b = checkupBatch(log, v.version)!;
    expect(b.beats.filter((x) => x.player === 0 && x.heads !== undefined)).toHaveLength(2);
    const mine = heldCoin(b, 0)!, theirs = heldCoin(b, 1)!;
    expect(b.beats[mine.beat]).toMatchObject({ player: 0, cond: "Burned" });
    expect(mine.from).toBe(b.beats[mine.beat].at + COIN_AT);
    expect(b.beats[theirs.beat]).toMatchObject({ player: 1, cond: "Asleep" });
    expect(heldCoin(checkupBatch(endTurn(board(["Poisoned"], [])).log, v.version)!, 0)).toBeNull();
  });

  it("holds the next turn's draw back, and comes after burn's damage", () => {
    const { v, log } = endTurn(board(["Burned"], []));
    const b = checkupBatch(log, v.version)!, held = beforeDraw(v, log.map((x) => x.e));
    expect(held.players[1].handCount).toBe(v.players[1].handCount - 1);
    expect(held.players[1].deckCount).toBe(v.players[1].deckCount + 1);
    expect(held.players[0]).toEqual(v.players[0]);
    expect(b.hits[0].at).toBeLessThan(heldCoin(b, 0)!.from);
  });
});
