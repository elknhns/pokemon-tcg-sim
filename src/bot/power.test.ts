import { afterEach, describe, expect, it } from "vitest";
import { attacksOf } from "@/engine/effects/query";
import { board, restoreScripts, withScript, type SideSpec } from "@/engine/effects/testkit";
import type { Step } from "@/engine/effects/types";
import { power } from "./power";

afterEach(restoreScripts);
/** What Charmander's first attack is good for once it does this. */
function of(steps: Step[], mine: SideSpec = {}, theirs: SideSpec = { active: "keldeo-ex" }, twice = false) {
  withScript("charmander", { attacks: { 0: { steps } }, ...(twice ? { abilities: [{ name: "x", kind: "passive" as const, modifiers: [{ mod: "attackTwice" as const }] }] } : {}) });
  const s = board({ active: "charmander", ...mine }, theirs);
  const m = s.players[0].active!;
  return power(s, 0, m, attacksOf(s, m)[0]);
}
const oppActive: Step = { op: "select", as: "t", from: { pokemon: "oppActive" } };

describe("what an attack is good for", () => {
  it("damage per something counts what's there", () => {
    const steps: Step[] = [{ op: "mainDamage", amount: { times: [20, { countPokemon: "myBench" }] } }];
    expect(of(steps, { bench: ["ralts", "ralts", "ralts"] }).worth).toBe(60);
    expect(of(steps).worth).toBe(0);
  });

  it("damage counters for each card in hand", () => {
    const steps: Step[] = [oppActive, { op: "select", as: "h", from: { zone: "hand" } }, { op: "placeCounters", target: { var: "t" }, n: { times: [2, { count: "h" }] } }];
    expect(of(steps, { hand: ["ralts", "ralts", "ralts", "ralts"] })).toEqual({ hit: 80, worth: 80 });
  });

  it("an attack borrowed from the Bench is as good as the best one there", () => {
    const steps: Step[] = [{ op: "select", as: "b", from: { pokemon: "myBench" } }, { op: "useAttackOf", from: { var: "b" } }];
    withScript("dratini", { attacks: { 0: { steps: [{ op: "mainDamage", amount: 170 }] } } });
    expect(of(steps, { bench: ["ralts", "dratini"] }).worth).toBe(170);
    expect(of(steps).worth).toBe(0);
  });

  it("Energy to discard, coins and attacking twice are weighed", () => {
    expect(of([
      { op: "choose", as: "e", from: { attachedTo: "myAll", basic: true }, min: 0, max: 60, label: "x" },
      { op: "move", cards: { var: "e" }, to: "discard" },
      { op: "mainDamage", amount: { times: [70, { count: "e" }] } },
    ], { bench: [{ key: "ralts", energy: "RL" }] }).worth).toBe(140);
    expect(of([{ op: "mainDamage", amount: { plus: [200, { times: [50, { flipsUntilTails: true }] }] } }]).worth).toBe(250);
    expect(of([{ op: "mainDamage", amount: 30 }], {}, { active: "keldeo-ex" }, true).worth).toBe(60);
  });

  it("damage to the Bench is worth something but doesn't hit the Active", () => {
    const steps: Step[] = [{ op: "choose", as: "t", from: { pokemon: "oppBench" }, min: 1, max: 1, label: "x" }, { op: "mainDamage", amount: 100, target: { var: "t" } }];
    expect(of(steps, {}, { active: "keldeo-ex", bench: ["ralts"] })).toEqual({ hit: 0, worth: 100 });
  });
});
