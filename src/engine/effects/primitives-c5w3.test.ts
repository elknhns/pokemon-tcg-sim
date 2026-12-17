/**
 * C5 wave 3 (DESIGN-card-platform §13.13): Pokémon Tools with their own
 * rules — damage reduction from some attackers that discards the Tool
 * (Berries), retaliation that discards it (Deluxe Bomb), "not Knocked Out at
 * full HP" (Survival Brace), triggers when damaged / Knocked Out / at the end
 * of the turn, a `holder` filter, attacks printed on a Tool (Technical
 * Machines), and choosing attached Tools or Special Energy.
 */

import { afterEach, describe, expect, it } from "vitest";
import type { TrainerData } from "@/data/card-data";
import { registerCards } from "../catalog";
import { legalActions } from "../index";
import { describeScript, validateScript } from "./registry";
import { act, attack, board, oppActive, pick, restoreScripts, withScript } from "./testkit";
import type { CardScript, Step } from "./types";

const tool = (key: string, nameEn: string, extra: Partial<TrainerData> = {}): TrainerData => ({
  key, tcgdexId: `test-${key}`, nameEn, nameId: nameEn, category: "Trainer", trainerType: "Tool", aceSpec: false, effect: "(test)", ...extra,
});
registerCards([
  tool("test-tm", "Test Machine", { attacks: [{ name: "Test Beam", cost: [], damage: "50" }] }),
]);

afterEach(restoreScripts);
const atk = (...steps: Step[]): CardScript => ({ attacks: { 0: { steps } } });
const keysIn = (s: ReturnType<typeof board>, p: 0 | 1, zone: "discard" | "hand") => s.players[p][zone].map((u) => s.cards[u].key);
/** Dratini (Dragon) attacks with Headbutt for 30 unless a test script says otherwise. */
const vsTool = (toolKey: string, defender = "keldeo-ex", p1: Parameters<typeof board>[1] = {}) =>
  board({ active: { key: "dratini", energy: "WL" } }, { active: { key: defender, tool: toolKey }, deck: ["charmander", "charmander", "charmander"], ...p1 });

describe("Tool modifiers that discard the Tool", () => {
  it("Berry: 60 less from Dragon attackers, then the Tool is discarded", () => {
    withScript("heros-cape", { tool: { modifiers: [{ mod: "damageTaken", amount: 60, from: { type: "Dragon" }, discard: true }] } });
    withScript("dratini", atk({ op: "mainDamage", amount: 100 }));
    const s = attack(vsTool("heros-cape"), 0);
    expect(oppActive(s).damage).toBe(40);
    expect(oppActive(s).tool).toBeNull();
    expect(keysIn(s, 1, "discard")).toContain("heros-cape");
  });

  it("Berry: an attacker of another type gets no reduction, and the Tool stays", () => {
    withScript("heros-cape", { tool: { modifiers: [{ mod: "damageTaken", amount: 60, from: { type: "Fire" }, discard: true }] } });
    withScript("dratini", atk({ op: "mainDamage", amount: 100 }));
    const s = attack(vsTool("heros-cape"), 0);
    expect(oppActive(s).damage).toBe(100);
    expect(oppActive(s).tool).not.toBeNull();
  });

  it("Deluxe Bomb: 12 counters on the Attacking Pokémon, then the Tool is discarded", () => {
    withScript("punk-helmet", { tool: { modifiers: [{ mod: "counterOnDamaged", counters: 12, discard: true }] } });
    const s = attack(vsTool("punk-helmet"), 0);
    expect(s.players[0].active === null || s.players[0].discard.length > 0).toBe(true); // Dratini (80 HP) is Knocked Out
    expect(keysIn(s, 1, "discard")).toContain("punk-helmet");
  });

  it("Survival Brace: at full HP a Knock Out leaves it at 10 HP, and the Tool goes", () => {
    withScript("heros-cape", { tool: { modifiers: [{ mod: "survive", discard: true }] } });
    withScript("dratini", atk({ op: "mainDamage", amount: 300 }));
    const s = attack(vsTool("heros-cape"), 0);
    expect(oppActive(s).damage).toBe(200); // Keldeo ex has 210 HP
    expect(oppActive(s).tool).toBeNull();
    const hurt = vsTool("heros-cape");
    oppActive(hurt).damage = 10;
    expect(attack(hurt, 0).players[1].active).toBeNull(); // not at full HP: Knocked Out
  });
});

describe("Tool triggers", () => {
  it("damagedByAttack: Lucky Helmet draws 2", () => {
    withScript("heros-cape", { tool: { triggers: [{ on: "damagedByAttack", steps: [{ op: "draw", n: 2 }] }] } });
    const s = attack(vsTool("heros-cape"), 0);
    expect(s.players[1].hand.length).toBe(3); // 2, then the draw for their turn
    expect(oppActive(s).tool).not.toBeNull();
  });

  it("damagedByAttack with discard, and the attacker var: the Attacking Pokémon is now Asleep", () => {
    withScript("heros-cape", { tool: { triggers: [{ on: "damagedByAttack", discard: true, steps: [{ op: "condition", target: { var: "attacker" }, condition: "Asleep" }] }] } });
    const s = attack(vsTool("heros-cape"), 0);
    expect(s.players[0].active!.conditions).toContain("Asleep");
    expect(oppActive(s).tool).toBeNull();
  });

  it("holder: the Tool does nothing on a Pokémon that doesn't match", () => {
    withScript("heros-cape", { tool: { holder: { type: "Fire" }, triggers: [{ on: "damagedByAttack", steps: [{ op: "draw", n: 2 }] }] } });
    expect(attack(vsTool("heros-cape"), 0).players[1].hand.length).toBe(1); // only the draw for their turn
  });

  it("knockedOut: Amulet of Hope draws even though its Pokémon is gone", () => {
    withScript("heros-cape", { tool: { triggers: [{ on: "knockedOut", steps: [{ op: "draw", n: 1 }] }] } });
    withScript("dratini", atk({ op: "mainDamage", amount: 300 }));
    const s0 = attack(vsTool("heros-cape", "keldeo-ex", { bench: ["charmander"] }), 0);
    expect(keysIn(s0, 1, "discard")).toContain("heros-cape");
    // The Amulet's effect waits until the Prize cards are taken.
    const pr = s0.pending[0];
    const s = act(s0, 0, { type: "resolvePrompt", promptId: pr.id, choice: { kind: "takePrize", slots: [0, 1] } });
    expect(s.players[1].hand.length).toBe(1);
  });
});

describe("Technical Machine: an attack printed on a Tool", () => {
  const tm: CardScript = {
    tool: { attacks: { 0: { steps: [{ op: "mainDamage", amount: 50 }] } }, triggers: [{ on: "endOfTurn", steps: [], discard: true }] },
  };
  const withTm = () => board({ active: { key: "dratini", energy: "WL", tool: "test-tm" } }, { active: "keldeo-ex" });

  it("the holder can use it (index after its own attacks), and the TM is discarded at the end of the turn", () => {
    withScript("test-tm", tm);
    const s = withTm();
    expect(legalActions(s, 0).some((a) => a.type === "attack" && a.index === 1)).toBe(true);
    const after = act(s, 0, { type: "attack", index: 1 });
    expect(oppActive(after).damage).toBe(50);
    expect(after.players[0].active!.tool).toBeNull();
    expect(keysIn(after, 0, "discard")).toContain("test-tm");
  });

  it("ending the turn without attacking discards it too", () => {
    withScript("test-tm", tm);
    const s = act(withTm(), 0, { type: "endTurn" });
    expect(s.players[0].active!.tool).toBeNull();
  });

  it("a holder filter keeps the attack from other Pokémon (Core Memory)", () => {
    withScript("test-tm", { tool: { holder: { name: "Mega Zygarde ex" }, attacks: { 0: { steps: [{ op: "mainDamage", amount: 50 }] } } } });
    expect(legalActions(withTm(), 0).some((a) => a.type === "attack" && a.index === 1)).toBe(false);
  });

  it("validates and renders", () => {
    expect(validateScript(tm)).toEqual([]);
    expect(describeScript(tm).join(" ")).toMatch(/can use the attack on this card.*At the end of your turn.*discard this card/);
  });
});

describe("choosing attached cards", () => {
  it("tools: discard a chosen Pokémon Tool from the opponent's Pokémon", () => {
    withScript("dratini", atk(
      { op: "choose", as: "t", from: { attachedTo: "oppAll", tools: true }, min: 1, max: 1, label: "Tool" },
      { op: "move", cards: { var: "t" }, to: "discard" },
    ));
    const s0 = attack(board({ active: { key: "dratini", energy: "WL" } }, { active: { key: "keldeo-ex", tool: "heros-cape", energy: "W" } }), 0);
    const s = s0.pending.length ? pick(s0, "heros-cape") : s0;
    expect(oppActive(s).tool).toBeNull();
    expect(oppActive(s).energy.length).toBe(1);
    expect(keysIn(s, 1, "discard")).toContain("heros-cape");
  });

  it("special: only Special Energy is offered", () => {
    withScript("dratini", atk({ op: "choose", as: "e", from: { attachedTo: "oppActive", special: true }, min: 0, max: 1, label: "Energy" }));
    const s = attack(board({ active: { key: "dratini", energy: "WL" } }, { active: { key: "keldeo-ex", energy: "W" } }), 0);
    expect(s.pending.length).toBe(0); // a Basic Energy only: nothing to pick
  });
});
