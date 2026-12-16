/**
 * C5 wave 1 (DESIGN-card-platform §13.10): primitives picked from the
 * drafting backlog — one-attack locks, locks on the Defending Pokémon,
 * prevent effects of attacks, weaken / vulnerable, random picks, name
 * filters, an Amount as `choose.min`, the top of the deck, Knock Outs by
 * attack damage, and ignoring Weakness / Resistance.
 */

import { afterEach, describe, expect, it } from "vitest";
import { card } from "../catalog";
import { legalActions, type GameEvent, type GameState } from "../index";
import { matchData } from "./query";
import { act, attack, board, oppActive, rejected, restoreScripts, run, withScript } from "./testkit";
import type { CardScript, Step } from "./types";

afterEach(restoreScripts);

const atk = (...steps: Step[]): CardScript => ({ attacks: { 0: { steps } } });
const seeds = Array.from({ length: 24 }, (_, i) => 1000 + i * 7919);
const coins = (evs: GameEvent[]) => evs.filter((e): e is Extract<GameEvent, { t: "coin" }> => e.t === "coin");
/** Skip to `p`'s next turn without anything happening in between. */
const passTo = (s: GameState, turn: number): GameState => ({ ...structuredClone(s), turn, current: turn % 2 === 1 ? 0 : 1, flags: { ...s.flags, energyAttached: false, supporterPlayed: false, retreated: false, abilitiesUsed: [] } });

describe("cantAttack", () => {
  it("one attack only: this Pokémon can't use it during your next turn, the other attack is fine", () => {
    withScript("keldeo-ex", { attacks: { 1: { steps: [{ op: "mainDamage", amount: 20 }, { op: "addEffect", effect: { kind: "cantAttack", duration: "myNextTurn", attack: "Sonic Edge" } }] } } });
    const s = attack(board({ active: { key: "keldeo-ex", energy: "WWW" } }), 1);
    const mine = passTo(s, s.turn + 1);
    expect(rejected(mine, 0, { type: "attack", index: 1 })).toBe("Sonic Edge tidak bisa dipakai giliran ini");
    expect(legalActions(mine, 0).some((a) => a.type === "attack" && a.index === 0)).toBe(true);
    expect(legalActions(passTo(s, s.turn + 3), 0).some((a) => a.type === "attack" && a.index === 1)).toBe(true);
  });

  it("on the Defending Pokémon: it can't attack during your opponent's next turn", () => {
    withScript("dratini", atk({ op: "mainDamage", amount: 10 }, { op: "addEffect", effect: { kind: "cantAttack", target: "oppActive", duration: "oppNextTurn" } }));
    const s = attack(board({ active: { key: "dratini", energy: "WL" } }, { active: { key: "charmeleon", under: ["charmander"], energy: "R" } }), 0);
    expect(rejected(s, 1, { type: "attack", index: 0 })).toMatch(/tidak bisa menyerang/);
  });

  it("must flip to attack: tails, the attack doesn't happen; heads, it does", () => {
    withScript("dratini", atk({ op: "mainDamage", amount: 10 }, { op: "addEffect", effect: { kind: "cantAttack", target: "oppActive", duration: "oppNextTurn", flip: true } }));
    const seen = new Set<boolean>();
    for (const rng of seeds) {
      const s0 = attack(board({ active: { key: "dratini", energy: "WL" } }, { active: { key: "charmeleon", under: ["charmander"], energy: "R" } }), 0);
      s0.rng = rng;
      const { s, ev } = run(s0, 1, { type: "attack", index: 0 });
      const heads = coins(ev)[0].heads;
      seen.add(heads);
      expect(s.players[0].active!.damage).toBe(heads ? 40 : 0);
      expect(s.current).toBe(0); // the turn ends either way
    }
    expect(seen).toEqual(new Set([true, false]));
  });
});

describe("prevent effects of attacks", () => {
  const confuse = atk({ op: "mainDamage", amount: 40 }, { op: "condition", target: "oppActive", condition: "Confused" });

  it("damageShield with effects: no damage and no Special Condition from the next attack", () => {
    withScript("dratini", atk({ op: "addEffect", effect: { kind: "damageShield", effects: true, duration: "oppNextTurn" } }));
    withScript("charmeleon", confuse);
    const s = attack(board({ active: { key: "dratini", energy: "WL" } }, { active: { key: "charmeleon", under: ["charmander"], energy: "R" } }), 0);
    const after = act(s, 1, { type: "attack", index: 0 });
    expect(after.players[0].active!.damage).toBe(0);
    expect(after.players[0].active!.conditions).toEqual([]);
  });

  it("preventAttackEffects (passive): the damage lands, the effects don't, its Energy stays", () => {
    withScript("dratini", { abilities: [{ name: "Shell", kind: "passive", modifiers: [{ mod: "preventAttackEffects" }] }] });
    withScript("charmeleon", atk(
      { op: "mainDamage", amount: 40 },
      { op: "condition", target: "oppActive", condition: "Paralyzed" },
      { op: "choose", as: "e", from: { attachedTo: "oppActive" }, min: 1, max: 1, label: "Discard" },
      { op: "move", cards: { var: "e" }, to: "discard" },
      { op: "addEffect", effect: { kind: "cantRetreat", target: "oppActive", duration: "oppNextTurn" } },
    ));
    const s = board({ active: { key: "dratini", energy: "WL" } }, { active: { key: "charmeleon", under: ["charmander"], energy: "R" } }, 4);
    const after = act(s, 1, { type: "attack", index: 0 });
    const me = after.players[0].active!;
    expect(me.damage).toBe(40);
    expect(me.conditions).toEqual([]);
    expect(me.energy).toHaveLength(2);
    expect(after.effects.filter((e) => e.kind === "cantRetreat")).toEqual([]);
  });

  it("its owner's own attacks still affect it", () => {
    withScript("dratini", {
      abilities: [{ name: "Shell", kind: "passive", modifiers: [{ mod: "preventAttackEffects" }] }],
      attacks: { 0: { steps: [{ op: "condition", target: "this", condition: "Asleep" }] } },
    });
    const s = attack(board({ active: { key: "dratini", energy: "WL" } }), 0);
    expect(s.players[0].active!.conditions).toEqual(["Asleep"]);
  });
});

describe("weaken and vulnerable", () => {
  it("weaken: the Defending Pokémon's attacks do N less damage during your opponent's next turn", () => {
    withScript("dratini", atk({ op: "addEffect", effect: { kind: "weaken", amount: 30, duration: "oppNextTurn" } }));
    const s = attack(board({ active: { key: "dratini", energy: "WL" } }, { active: { key: "charmeleon", under: ["charmander"], energy: "R" } }), 0);
    expect(act(s, 1, { type: "attack", index: 0 }).players[0].active!.damage).toBe(10);
  });

  it("vulnerable on the Defending Pokémon: +N during your next turn only", () => {
    withScript("dratini", atk({ op: "mainDamage", amount: 10 }, { op: "addEffect", effect: { kind: "vulnerable", amount: 50, target: "oppActive" } }));
    const s = attack(board({ active: { key: "dratini", energy: "WL" } }, { active: { key: "charmeleon", under: ["charmander"], energy: "R" } }), 0);
    expect(oppActive(s).damage).toBe(10);
    const next = act(passTo(s, s.turn + 1), 0, { type: "attack", index: 0 });
    expect(oppActive(next).damage).toBe(70); // 10 + (10 + 50)
  });

  it("vulnerable on this Pokémon: it takes more during your opponent's next turn", () => {
    withScript("dratini", atk({ op: "addEffect", effect: { kind: "vulnerable", amount: 30, target: "this" } }));
    const s = attack(board({ active: { key: "dratini", energy: "WL" } }, { active: { key: "charmeleon", under: ["charmander"], energy: "R" } }), 0);
    expect(act(s, 1, { type: "attack", index: 0 }).players[0].active!.damage).toBe(70);
  });
});

describe("choose", () => {
  it("random: picks without asking anyone", () => {
    withScript("dratini", atk(
      { op: "choose", as: "r", from: { zone: "hand", who: "opp" }, min: 1, max: 1, random: true, label: "Random" },
      { op: "move", cards: { var: "r" }, to: "discard" },
    ));
    const s = attack(board({ active: { key: "dratini", energy: "WL" } }, { hand: ["switch", "ultra-ball", "fire-energy"] }), 0);
    expect(s.pending).toEqual([]);
    expect(s.players[1].discard).toHaveLength(1);
    expect(s.players[1].hand).toHaveLength(3); // 3 - 1 discarded + 1 drawn at the start of their turn
  });

  it("the opponent's hand is shown, even when nothing can be taken from it", () => {
    withScript("dratini", atk(
      { op: "choose", as: "h", from: { zone: "hand", who: "opp" }, min: 0, max: 0, label: "Opponent's hand" },
      { op: "mainDamage", amount: 10 },
    ));
    const { s } = run(board({ active: { key: "dratini", energy: "WL" } }, { hand: ["switch", "ultra-ball"] }), 0, { type: "attack", index: 0 });
    const pr = s.pending[0];
    expect(pr?.kind).toBe("effectChoose");
    if (pr?.kind !== "effectChoose") return;
    expect(pr.player).toBe(0);
    expect(pr.shown).toHaveLength(2);
    expect(pr.max).toBe(0);
  });

  it("min can be an Amount: discard as many Energy as heads, not fewer", () => {
    withScript("dratini", atk(
      { op: "flip", as: "c", count: 3 },
      { op: "choose", as: "e", from: { attachedTo: "oppActive" }, min: { heads: "c" }, max: { heads: "c" }, label: "Discard" },
      { op: "move", cards: { var: "e" }, to: "discard" },
    ));
    for (const rng of seeds.slice(0, 8)) {
      const s0 = board({ active: { key: "dratini", energy: "WL" } }, { active: { key: "mega-dragonite-ex", energy: "WLLL" } });
      s0.rng = rng;
      const { s, ev } = run(s0, 0, { type: "attack", index: 0 });
      const heads = coins(ev).filter((c) => c.heads).length;
      const pr = s.pending[0];
      if (heads === 0 || heads === 4) continue;
      expect(pr).toMatchObject({ kind: "effectChoose", min: heads, max: heads });
    }
  });
});

describe("name filters, deck top, W/R, Knock Outs by attacks", () => {
  it("name and nameHas", () => {
    expect(matchData(card("dratini"), { name: "Dratini" })).toBe(true);
    expect(matchData(card("dratini"), { name: ["Pikachu", "Dratini"] })).toBe(true);
    expect(matchData(card("dratini"), { name: "Dragonite" })).toBe(false);
    expect(matchData(card("mega-dragonite-ex"), { nameHas: "Dragonite" })).toBe(true);
  });

  it("move to the top of the deck", () => {
    withScript("dratini", atk({ op: "choose", as: "c", from: { zone: "hand" }, min: 1, max: 1, label: "Top" }, { op: "move", cards: { var: "c" }, to: "deckTop" }));
    const s0 = board({ active: { key: "dratini", energy: "WL" }, hand: ["switch"] });
    const s = attack(s0, 0);
    expect(s.cards[s.players[0].deck[0]].key).toBe("switch");
  });

  it("ignoreWeakness: Weakness doesn't double the damage", () => {
    withScript("keldeo-ex", atk({ op: "mainDamage", amount: 50, ignoreWeakness: true }));
    const s = attack(board({ active: { key: "keldeo-ex", energy: "WW" } }, { active: { key: "charmeleon", under: ["charmander"] } }), 0);
    expect(oppActive(s).damage).toBe(50);
  });

  it("koDuringOpponentsLastTurn counts only Knock Outs by damage from an attack", () => {
    withScript("dratini", atk({ op: "if", cond: { koDuringOpponentsLastTurn: true }, then: [{ op: "mainDamage", amount: 70 }], else: [{ op: "mainDamage", amount: 10 }] }));
    const s = board({ active: { key: "dratini", energy: "WL" } });
    s.koTurn = [s.turn - 1, -1]; // e.g. Poison at Checkup
    s.koByAttackTurn = [-1, -1];
    expect(oppActive(attack(s, 0)).damage).toBe(10);
    const t = board({ active: { key: "dratini", energy: "WL" } });
    t.koTurn = [t.turn - 1, -1];
    t.koByAttackTurn = [t.turn - 1, -1];
    expect(oppActive(attack(t, 0)).damage).toBe(70);
  });
});
