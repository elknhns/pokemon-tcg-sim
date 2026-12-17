/**
 * C5 wave 2 (DESIGN-card-platform §13.12): printed tags (Tera, Ancient,
 * Future, V) with the Tera Bench rule, Special Condition / Tool / "evolved
 * this turn" filters, Retreat Cost as an Amount, cure and discardTools,
 * immunity to Special Conditions, and attacks usable on the first turn.
 */

import { afterEach, describe, expect, it } from "vitest";
import type { PokemonData } from "@/data/card-data";
import { card, registerCards } from "../catalog";
import { legalActions } from "../index";
import { matchData } from "./query";
import { act, attack, board, oppActive, rejected, restoreScripts, withScript } from "./testkit";
import type { CardScript, Step } from "./types";

const mon = (key: string, nameEn: string, extra: Partial<PokemonData> = {}): PokemonData => ({
  key, tcgdexId: `test-${key}`, nameEn, nameId: nameEn, category: "Pokemon", hp: 200, types: ["Dragon"], stage: "Basic",
  mega: false, abilities: [], attacks: [{ name: "Hit", cost: [], damage: "10" }], weaknesses: [], resistances: [], retreat: 1, ...extra,
});
registerCards([
  mon("test-tera", "Test Tera ex", { suffix: "ex", tags: ["Tera"] }),
  mon("test-ancient", "Test Ancient", { tags: ["Ancient"] }),
  mon("test-v", "Test Pokemon V"),
]);

afterEach(restoreScripts);
const atk = (...steps: Step[]): CardScript => ({ attacks: { 0: { steps } } });
const dmg = (s: ReturnType<typeof board>, p: 0 | 1 = 1) => [s.players[p].active!, ...s.players[p].bench].map((m) => m.damage);

describe("tags", () => {
  it("filter by printed tag, and V by name", () => {
    expect(matchData(card("test-tera"), { tag: "Tera" })).toBe(true);
    expect(matchData(card("test-ancient"), { tag: "Tera" })).toBe(false);
    expect(matchData(card("test-ancient"), { tag: "Ancient" })).toBe(true);
    expect(matchData(card("test-v"), { tag: "V" })).toBe(true);
    expect(matchData(card("test-tera"), { tag: "V" })).toBe(false);
  });

  it("Tera rule: no attack damage while on the Bench, from either player; Active takes damage as usual", () => {
    withScript("dratini", atk({ op: "mainDamage", amount: 30 }, { op: "benchDamage", targets: "oppBench", amount: 20 }, { op: "benchDamage", targets: "myBench", amount: 10 }));
    const s = attack(board(
      { active: { key: "dratini", energy: "WL" }, bench: ["test-tera", "charmander"] },
      { active: "test-tera", bench: ["test-tera", "charmander"] },
    ), 0);
    expect(dmg(s, 1)).toEqual([30, 0, 20]);
    expect(dmg(s, 0)).toEqual([0, 0, 10]);
  });
});

describe("in-play filters", () => {
  it("condition: more damage if the Defending Pokémon is Poisoned", () => {
    withScript("dratini", atk({ op: "mainDamage", amount: { ifThen: { has: { pokemon: "oppActive", filter: { condition: "Poisoned" } } }, then: 70, else: 10 } }));
    const b = board({ active: { key: "dratini", energy: "WL" } }, { active: "test-ancient" });
    expect(oppActive(attack(b, 0)).damage).toBe(10);
    const b2 = board({ active: { key: "dratini", energy: "WL" } }, { active: "test-ancient" });
    oppActive(b2).conditions.push("Poisoned");
    expect(oppActive(attack(b2, 0)).damage).toBe(80); // 70, then 10 from Poison at Checkup
  });

  it("hasTool, and discardTools that remembers what it discarded", () => {
    withScript("dratini", atk(
      { op: "discardTools", from: "oppActive", as: "gone" },
      { op: "if", cond: { varNotEmpty: "gone" }, then: [{ op: "mainDamage", amount: 50 }] },
    ));
    const b = board({ active: { key: "dratini", energy: "WL" } }, { active: { key: "test-ancient", tool: "heros-cape" } });
    expect(matchData(card("test-ancient"), { hasTool: true })).toBe(true); // a card alone has no Tool: the filter only reads Pokémon in play
    const s = attack(b, 0);
    expect(oppActive(s).tool).toBeNull();
    expect(s.players[1].discard.map((u) => s.cards[u].key)).toContain("heros-cape");
    expect(oppActive(s).damage).toBe(50);
    const none = attack(board({ active: { key: "dratini", energy: "WL" } }, { active: "test-ancient" }), 0);
    expect(oppActive(none).damage).toBe(0);
  });

  it("evolvedThisTurn: only on the turn it evolved, and from the named Pokémon", () => {
    withScript("charmeleon", atk({ op: "mainDamage", amount: { ifThen: { thisMatches: { evolvedThisTurn: "Charmander" } }, then: 90, else: 10 } }));
    const b = board({ active: { key: "charmeleon", under: ["charmander"], energy: "RR" } }, { active: "test-ancient" });
    b.players[0].active!.evolvedTurn = b.turn;
    expect(oppActive(attack(b, 0)).damage).toBe(90);
    const old = board({ active: { key: "charmeleon", under: ["charmander"], energy: "RR" } }, { active: "test-ancient" });
    old.players[0].active!.evolvedTurn = old.turn - 2;
    expect(oppActive(attack(old, 0)).damage).toBe(10);
  });
});

describe("Retreat Cost as an Amount", () => {
  it("30 damage for each Energy in the Defending Pokémon's Retreat Cost", () => {
    withScript("dratini", atk({ op: "mainDamage", amount: { times: [30, { retreatCost: "oppActive" }] } }));
    const s = attack(board({ active: { key: "dratini", energy: "WL" } }, { active: { key: "charmeleon", under: ["charmander"] } }), 0);
    expect(oppActive(s).damage).toBe(60); // Charmeleon retreats for 2
  });
});

describe("Special Conditions", () => {
  it("cure: recovers from all of them", () => {
    withScript("dratini", atk({ op: "cure", target: "this" }));
    const b = board({ active: { key: "dratini", energy: "WL" } }, { active: "test-ancient" });
    b.players[0].active!.conditions.push("Poisoned", "Burned");
    expect(attack(b, 0).players[0].active!.conditions).toEqual([]);
  });

  it("immuneConditions: can't be Confused; one it already had goes away at Pokémon Checkup", () => {
    withScript("dratini", atk({ op: "condition", target: "oppActive", condition: "Confused" }));
    withScript("test-ancient", { abilities: [{ name: "Test Calm", kind: "passive", modifiers: [{ mod: "immuneConditions", conditions: ["Confused"] }] }] });
    const b = board({ active: { key: "dratini", energy: "WL" } }, { active: "test-ancient" });
    oppActive(b).conditions.push("Poisoned");
    const s = attack(b, 0); // the attack ends the turn: Checkup runs
    expect(oppActive(s).conditions).toEqual(["Poisoned"]);

    withScript("test-ancient", { abilities: [{ name: "Test Calm", kind: "passive", modifiers: [{ mod: "immuneConditions" }] }] });
    const b2 = board({ active: { key: "dratini", energy: "WL" } }, { active: "test-ancient" });
    oppActive(b2).conditions.push("Poisoned");
    const s2 = attack(b2, 0);
    expect(oppActive(s2).conditions).toEqual([]);
    expect(oppActive(s2).damage).toBe(0); // no Poison damage either
  });
});

describe("first turn", () => {
  it("an attack marked firstTurn can be used on the first turn of the game; others can't", () => {
    const first = () => {
      const s = board({ active: { key: "keldeo-ex", energy: "WWW" } }, { active: "test-ancient" }, 1);
      return { ...s, current: 0 as const };
    };
    expect(rejected(first(), 0, { type: "attack", index: 0 })).toMatch(/giliran pertamanya/);
    withScript("keldeo-ex", { attacks: { 0: { firstTurn: true, steps: [{ op: "mainDamage", amount: 20 }] } } });
    const s = first();
    expect(legalActions(s, 0).some((a) => a.type === "attack" && a.index === 0)).toBe(true);
    expect(legalActions(s, 0).some((a) => a.type === "attack" && a.index === 1)).toBe(false);
    expect(oppActive(act(s, 0, { type: "attack", index: 0 })).damage).toBe(20);
  });
});
