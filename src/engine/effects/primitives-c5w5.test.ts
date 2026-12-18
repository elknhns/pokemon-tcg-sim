/**
 * C5 wave 5 (DESIGN-card-platform §13.15): evolving by an effect with a card
 * from the deck or hand (source `evolutionOf`, step `evolve`), devolving,
 * Special Energy as a filter and as a source of continuous modifiers, and
 * comparing the Prize cards left.
 */

import { afterEach, describe, expect, it } from "vitest";
import { maxHp } from "./query";
import { describeScript, validateScript } from "./registry";
import { attack, board, keyOf, keys, mk, oppActive, restoreScripts, top, pick, withScript } from "./testkit";
import type { CardScript, Cond, Step } from "./types";
import type { GameState } from "../types";

afterEach(restoreScripts);
const atk = (...steps: Step[]): CardScript => ({ attacks: { 0: { steps } } });
const atkIf = (cond: Cond, ...steps: Step[]): CardScript => ({ attacks: { 0: { cond, steps } } });
const withSpecial = (s: GameState, p: 0 | 1, key = "telepathic-psychic-energy") => {
  s.players[p].active!.energy.push(mk(s, p, key));
  return s;
};

describe("evolving from the deck", () => {
  it("evolutionOf + evolve: search the deck for a card that evolves from this Pokémon", () => {
    withScript("dratini", atk(
      { op: "choose", as: "e", from: { evolutionOf: "this", zone: "deck" }, min: 0, max: 1, label: "x" },
      { op: "evolve", target: "this", card: { var: "e" } },
      { op: "shuffleDeck" },
    ));
    const s0 = board({ active: { key: "dratini", energy: "WL" }, deck: ["charmeleon", "dragonair", "water-energy"] });
    const s1 = attack(s0, 0);
    const prompt = top(s1);
    expect(prompt.kind === "effectChoose" && keys(s1, prompt.options)).toEqual(["dragonair"]);
    const s = pick(s1, "dragonair");
    const me = s.players[0].active!;
    expect(keyOf(s, me.stack[me.stack.length - 1])).toBe("dragonair");
    expect(keys(s, s.players[0].deck).includes("dragonair")).toBe(false);
  });

  it("evolve refuses a card that doesn't evolve from the target", () => {
    withScript("dratini", atk(
      { op: "select", as: "e", from: { zone: "deck", filter: { name: "Charmeleon" } } },
      { op: "evolve", target: "this", card: { var: "e" } },
    ));
    const s = attack(board({ active: { key: "dratini", energy: "WL" }, deck: ["charmeleon"] }), 0);
    expect(s.players[0].active!.stack).toHaveLength(1);
  });
});

describe("devolve", () => {
  it("the opponent's evolved Active loses its highest Stage card to its owner's hand", () => {
    withScript("dratini", atk({ op: "devolve", target: "oppActive", to: "hand" }));
    const s0 = board({ active: { key: "dratini", energy: "WL" } }, { active: { key: "charmeleon", under: ["charmander"] } });
    const s = attack(s0, 0);
    expect(keys(s, oppActive(s).stack)).toEqual(["charmander"]);
    expect(keys(s, s.players[1].hand)).toContain("charmeleon");
  });

  it("a Basic can't be devolved; damage left over its new HP Knocks it Out", () => {
    withScript("dratini", atk({ op: "devolve", target: "oppActive", to: "deck" }));
    const basic = attack(board({ active: { key: "dratini", energy: "WL" } }, { active: "charmander" }), 0);
    expect(oppActive(basic).stack).toHaveLength(1);
    const hurt = board({ active: { key: "dratini", energy: "WL" } }, { active: { key: "charmeleon", under: ["charmander"], damage: 90 }, bench: ["ralts"] });
    const s = attack(hurt, 0);
    expect(s.players[1].active).toBeNull(); // Charmander has 80 HP
  });
});

describe("Special Energy", () => {
  it("filter specialEnergy: any, none, or by name", () => {
    withScript("dratini", atkIf({ has: { pokemon: "oppActive", filter: { specialEnergy: true } } }, { op: "knockOut", target: "oppActive" }));
    const plain = board({ active: { key: "dratini", energy: "WL" } }, { active: "charmander", bench: ["ralts"] });
    expect(() => attack(plain, 0)).toThrow(/belum bisa/);
    const s = attack(withSpecial(board({ active: { key: "dratini", energy: "WL" } }, { active: "charmander", bench: ["ralts"] }), 1), 0);
    expect(s.players[1].active).toBeNull();
    withScript("dratini", atkIf({ thisMatches: { specialEnergy: "Telepathic Psychic Energy" } }, { op: "mainDamage", amount: 10 }));
    expect(() => attack(withSpecial(board({ active: { key: "dratini", energy: "WL" } }), 0), 0)).not.toThrow();
  });

  it("energy.modifiers apply to the Pokémon it's attached to, only while it matches holder", () => {
    withScript("telepathic-psychic-energy", { energy: { modifiers: [{ mod: "hp", amount: 50 }], holder: { type: "Dragon" } } });
    const dragon = withSpecial(board({ active: "dratini" }), 0);
    expect(maxHp(dragon, dragon.players[0].active!)).toBe(130);
    const fire = withSpecial(board({ active: "charmander" }), 0);
    expect(maxHp(fire, fire.players[0].active!)).toBe(80);
  });
});

describe("Prize cards compared", () => {
  it("prizesCompare: more / fewer / same Prize cards remaining than the opponent", () => {
    withScript("dratini", atkIf({ prizesCompare: "more" }, { op: "mainDamage", amount: 10 }));
    expect(oppActive(attack(board({ active: { key: "dratini", energy: "WL" }, prizes: 6 }, { prizes: 4 }), 0)).damage).toBe(10);
    expect(() => attack(board({ active: { key: "dratini", energy: "WL" }, prizes: 4 }, { prizes: 4 }), 0)).toThrow(/belum bisa/);
  });
});

describe("registry", () => {
  it("validates and renders the new pieces", () => {
    const sc: CardScript = {
      attacks: { 0: { cond: { prizesCompare: "more" }, steps: [
        { op: "choose", as: "e", from: { evolutionOf: "this", zone: "deck" }, min: 0, max: 1, label: "x" },
        { op: "evolve", target: "this", card: { var: "e" } },
        { op: "devolve", target: "oppActive", to: "hand" },
      ] } },
      energy: { modifiers: [{ mod: "retreatZero", scope: "self" }], holder: { specialEnergy: true } },
    };
    expect(validateScript(sc)).toEqual([]);
    const text = describeScript(sc).join("\n");
    expect(text).toMatch(/evolves from this Pokémon/);
    expect(text).toMatch(/Devolve your opponent's Active Pokémon/);
    expect(text).toMatch(/more Prize cards remaining/);
    expect(text).toMatch(/Energy: The Pokémon that has any Special Energy attached this card is attached to/);
  });
});

describe("follow-ups", () => {
  it("an immunity from a Special Energy cures at once when it's attached", async () => {
    const { act, handUid } = await import("./testkit");
    withScript("telepathic-psychic-energy", { energy: { modifiers: [{ mod: "immuneConditions" }] } });
    const s0 = board({ active: "dratini", hand: ["telepathic-psychic-energy"] });
    s0.players[0].active!.conditions = ["Asleep"];
    const s = act(s0, 0, { type: "attachEnergy", card: handUid(s0, 0, "telepathic-psychic-energy"), target: s0.players[0].active!.id });
    expect(s.players[0].active!.conditions).toEqual([]);
  });

  it("filter enteredThisTurn", () => {
    withScript("dratini", atk({ op: "select", as: "n", from: { pokemon: "myBench", filter: { enteredThisTurn: true } } }, { op: "knockOut", target: { var: "n" } }));
    const s0 = board({ active: { key: "dratini", energy: "WL" }, bench: ["charmander", "ralts"] });
    s0.players[0].bench[0].enteredTurn = s0.turn;
    s0.players[0].bench[1].enteredTurn = s0.turn - 2;
    const s = attack(s0, 0);
    expect(s.players[0].bench.map((m) => keyOf(s, m.stack[0]))).toEqual(["ralts"]);
  });
});
