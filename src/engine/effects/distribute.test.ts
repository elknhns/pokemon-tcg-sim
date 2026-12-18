/**
 * Damage counters "in any way you like" (Dragapult ex's Phantom Dive, Sinistcha's Cursed Drop, Munkidori):
 * one prompt where each tap is a counter, instead of one prompt per counter.
 */
import { afterEach, describe, expect, it } from "vitest";
import { legalActions } from "../index";
import { validateScript } from "./registry";
import { act, attack, board, monOf, oppActive, rejected, restoreScripts, spread, top, withScript } from "./testkit";
import type { CardScript } from "./types";

afterEach(restoreScripts);
const phantomDive: CardScript = {
  attacks: { 0: { steps: [
    { op: "mainDamage", amount: 200 },
    { op: "distribute", as: "t", from: { pokemon: "oppBench" }, min: 6, max: 6, label: "Taruh 6 penanda kerusakan" },
    { op: "placeCounters", target: { var: "t" }, n: 1 },
  ] } },
};

describe("distribute", () => {
  it("is a valid script", () => expect(validateScript(phantomDive)).toEqual([]));

  it("hands out 6 counters in one prompt: a Pokémon picked twice gets 20", () => {
    withScript("dratini", phantomDive);
    let s = board({ active: { key: "dratini", energy: "WL" } }, { bench: ["tynamo", "ralts", "toxel"] });
    s = attack(s, 0);
    expect(top(s)).toMatchObject({ kind: "effectDistribute", min: 6, max: 6 });
    expect(s.pending).toHaveLength(1);
    s = spread(s, "tynamo", "tynamo", "ralts", "ralts", "ralts", "toxel");
    expect(monOf(s, 1, "tynamo").damage).toBe(20);
    expect(monOf(s, 1, "ralts").damage).toBe(30);
    expect(monOf(s, 1, "toxel").damage).toBe(10);
    expect(oppActive(s).damage).toBeGreaterThan(0);
  });

  it("refuses too few counters, or a Pokémon not on offer", () => {
    withScript("dratini", phantomDive);
    let s = board({ active: { key: "dratini", energy: "WL" } }, { bench: ["tynamo", "ralts"] });
    s = attack(s, 0);
    const pr = top(s);
    const tynamo = monOf(s, 1, "tynamo").id;
    expect(rejected(s, 0, { type: "resolvePrompt", promptId: pr.id, choice: { kind: "effectDistribute", picks: [tynamo] } })).toMatch(/Taruh 6/);
    expect(rejected(s, 0, { type: "resolvePrompt", promptId: pr.id, choice: { kind: "effectDistribute", picks: Array(6).fill(oppActive(s).id) } })).toMatch(/tidak tersedia/);
  });

  it("one Pokémon to put them on: all 6 go there without a prompt", () => {
    withScript("dratini", phantomDive);
    let s = board({ active: { key: "dratini", energy: "WL" } }, { bench: ["keldeo-ex"] });
    s = attack(s, 0);
    expect(s.pending.filter((x) => x.kind === "effectDistribute")).toHaveLength(0);
    expect(monOf(s, 1, "keldeo-ex").damage).toBe(60);
  });

  it("offers bots legal answers", () => {
    withScript("dratini", phantomDive);
    let s = board({ active: { key: "dratini", energy: "WL" } }, { bench: ["tynamo", "ralts", "toxel"] });
    s = attack(s, 0);
    const answers = legalActions(s, 0).filter((a) => a.type === "resolvePrompt");
    expect(answers.length).toBeGreaterThan(1);
    for (const a of answers) act(s, 0, a); // each one is accepted
  });
});
