import { describe, expect, it } from "vitest";
import { buildScenario } from "@/client/dev/scenarios";
import { applyAction, viewFor, type GameState, type PlayerId } from "@/engine";
import { revealPlan } from "./debut";
import { EVO_MS } from "./EvoFx";

/** Both players ready: player 0 with two ex and a plain Pokémon, player 1 with one ex. */
function ready(): GameState {
  let s = buildScenario("setup", 1);
  for (const p of [0, 1] as PlayerId[]) {
    const [active, ...rest] = s.players[p].hand;
    const r = applyAction(s, p, { type: "setup", active, bench: p ? [] : rest.slice(0, 2) });
    if (!r.ok) throw new Error(r.error);
    s = r.state;
  }
  return s;
}
const plan = (you: PlayerId, o = {}) => revealPlan(viewFor(ready(), you), { all: false, alone: false, still: false, ...o });

describe("revealPlan", () => {
  it("shows each player the other's ex, and both wait for the longer show", () => {
    const a = plan(0), b = plan(1);
    expect(a.list.map((x) => x.player)).toEqual([1]);
    expect(b.list.map((x) => x.player)).toEqual([0, 0]);
    expect(b.mine).toBe(1500 + 2 * EVO_MS); // a plain Pokémon turns over first
    expect(a.mine).toBe(500 + EVO_MS);
    expect(a.total).toBe(b.total);
  });
  it("waits for nobody against the computer, and shows a spectator both sides", () => {
    expect(plan(0, { alone: true }).total).toBe(500 + EVO_MS);
    expect(plan(0, { all: true, alone: true }).list).toHaveLength(3);
  });
  it("has no entrances with reduced motion", () => {
    expect(plan(1, { still: true })).toMatchObject({ list: [], mine: 1500, total: 1500 });
  });
});
