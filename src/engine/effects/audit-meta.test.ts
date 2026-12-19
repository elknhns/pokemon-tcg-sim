/**
 * Rules found wrong while comparing the Limitless meta decks' cards with their text: Energy counted in
 * units (Wild Growth), what "Knocked Out by damage from an attack" covers, attacks that move a Pokémon
 * protected from their effects, secret cards put on the deck, and Ability-bound attack costs.
 */

import { afterEach, describe, expect, it } from "vitest";
import { legalActions, type GameState } from "../index";
import { act, attack, board, monOf, oppActive, pick, rejected, restoreScripts, run, top, withScript } from "./testkit";
import type { CardScript, Step } from "./types";

afterEach(restoreScripts);
const atk = (...steps: Step[]): CardScript => ({ attacks: { 0: { steps } } });
const wildGrowth: CardScript = { abilities: [{ name: "Wild Growth", kind: "passive", modifiers: [{ mod: "energyMultiply", energy: { basicEnergy: "Fire" }, times: 2 }] }] };

describe("Energy counts in units", () => {
  it("countEnergy: a doubled Energy counts twice", () => {
    withScript("victini", atk({ op: "mainDamage", amount: { times: [10, { countEnergy: "myAll", energy: "Fire" }] } }));
    const vs = () => board({ active: { key: "victini", energy: "RR" }, bench: ["ralts"] }, { active: "keldeo-ex" });
    expect(oppActive(attack(vs(), 0)).damage).toBe(20);
    withScript("ralts", wildGrowth);
    expect(oppActive(attack(vs(), 0)).damage).toBe(40);
  });

  it("countEnergy with several types counts each unit once", () => {
    withScript("dratini", atk({ op: "mainDamage", amount: { times: [10, { countEnergy: "this", energy: ["Water", "Lightning"] }] } }));
    expect(oppActive(attack(board({ active: { key: "dratini", energy: "WLR" } }, { active: "keldeo-ex" }), 0)).damage).toBe(20);
  });

  it("retreating: one doubled Energy pays for two, and no more cards than needed are accepted", () => {
    withScript("ralts", wildGrowth);
    const s = board({ active: { key: "charmander", energy: "RR" }, bench: ["ralts"] }); // Retreat Cost 2
    const a = legalActions(s, 0).find((x) => x.type === "retreat");
    expect(a?.type === "retreat" && a.energy).toHaveLength(1);
    expect(act(s, 0, a!).players[0].discard).toHaveLength(1);
    expect(rejected(s, 0, { type: "retreat", benchIndex: 0, energy: s.players[0].active!.energy })).toMatch(/Biaya Mundur/);
  });
});

describe("Knocked Out by damage from an attack", () => {
  const vs = (...steps: Step[]) => {
    withScript("dratini", atk(...steps));
    return attack(board({ active: { key: "dratini", energy: "WL" } }, { active: "ralts", bench: ["frillish"] }), 0);
  };

  it("damage counts, damage counters and effects don't", () => {
    expect(vs({ op: "mainDamage", amount: 200 }).koByAttackTurn?.[1]).toBe(3);
    const counters = vs(
      { op: "choose", as: "t", from: { pokemon: "oppActive" }, min: 1, max: 1, label: "x" },
      { op: "placeCounters", target: { var: "t" }, n: 20 },
    );
    expect(counters.koByAttackTurn?.[1] ?? -1).toBe(-1);
    expect(counters.koTurn[1]).toBe(3); // it was still Knocked Out during this turn
  });

  it('"any" covers every Knock Out of the turn', () => {
    withScript("dratini", atk({ op: "if", cond: { koDuringOpponentsLastTurn: "any" }, then: [{ op: "mainDamage", amount: 70 }], else: [{ op: "mainDamage", amount: 10 }] }));
    const s = board({ active: { key: "dratini", energy: "WL" } });
    s.koTurn = [s.turn - 1, -1];
    s.koByAttackTurn = [-1, -1];
    expect(oppActive(attack(s, 0)).damage).toBe(70);
  });
});

describe("attacks that switch in a Benched Pokémon", () => {
  const gusted = (protectedKey?: string): GameState => {
    withScript("dratini", atk({ op: "choose", as: "t", from: { pokemon: "oppBench" }, min: 1, max: 1, label: "x" }, { op: "gust", target: { var: "t" } }));
    if (protectedKey) withScript(protectedKey, { abilities: [{ name: "Agile", kind: "passive", modifiers: [{ mod: "preventAttackEffects" }] }] });
    const s = attack(board({ active: { key: "dratini", energy: "WL" } }, { active: "charmander", bench: ["ralts", "frillish"] }), 0);
    return top(s)?.kind === "effectChoose" ? pick(s, "ralts") : s;
  };

  it("work normally, but not on a protected Active Pokémon", () => {
    const moved = gusted();
    expect(oppActive(moved).id).toBe(monOf(moved, 1, "ralts").id);
    const kept = gusted("charmander");
    expect(oppActive(kept).id).toBe(monOf(kept, 1, "charmander").id);
  });
});

describe("secret cards and Ability-bound costs", () => {
  it("cards put from the deck on top of it stay hidden from the opponent", () => {
    withScript("dratini", atk({ op: "choose", as: "c", from: { zone: "deck" }, min: 1, max: 1, label: "x" }, { op: "move", cards: { var: "c" }, to: "deckTop" }));
    const s = attack(board({ active: { key: "dratini", energy: "WL" }, deck: ["switch", "fire-energy", "water-energy"] }), 0);
    const pr = top(s);
    if (pr.kind !== "effectChoose") throw new Error(pr.kind);
    const { ev } = run(s, 0, { type: "resolvePrompt", promptId: pr.id, choice: { kind: "effectChoose", picks: [pr.options[0]] } });
    expect(ev.find((e) => e.t === "move" && e.to === "deckTop")).toMatchObject({ hidden: true });
  });

  it("altCost with `ability` stops working while that Ability is suppressed", () => {
    const abilities: CardScript["abilities"] = [{ name: "Agile", kind: "passive", modifiers: [] }];
    withScript("charmander", { abilities, attacks: { 0: { altCost: { if: { handCount: "self", gte: 0 }, cost: [], ability: "Agile" }, steps: [{ op: "mainDamage", amount: 30 }] } } });
    const vs = () => board({ active: "charmander" }, { active: "keldeo-ex", bench: ["ralts"] });
    expect(oppActive(attack(vs(), 0)).damage).toBe(30);
    withScript("ralts", { abilities: [{ name: "Damp", kind: "passive", modifiers: [{ mod: "suppress", what: "abilities", who: "both", filter: { name: "Charmander" } }] }] });
    expect(rejected(vs(), 0, { type: "attack", index: 0 })).toMatch(/Energinya kurang/);
  });
});
