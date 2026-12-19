/** C5 wave 7, second part: small gaps found while drafting the cards (coin-sized mill, shields that end, order of picks…). */

import { afterEach, describe, expect, it } from "vitest";
import type { EnergyData, PokemonData, TrainerData } from "@/data/card-data";
import { registerCards } from "../catalog";
import { act, attack, board, handUid, keyOf, keys, oppActive, pick, play, restoreScripts, run, withScript } from "./testkit";
import type { CardScript, Modifier, Step } from "./types";

const poke = (key: string, o: Partial<PokemonData> = {}): PokemonData => ({
  key, tcgdexId: key, nameEn: key, nameId: key, category: "Pokemon", hp: 200, types: ["Colorless"], stage: "Basic", mega: false,
  abilities: [{ name: "Test", type: "Ability", effect: "(test)" }],
  attacks: [{ name: "Zap", cost: ["Colorless"], damage: "50" }], weaknesses: [], resistances: [], retreat: 1, ...o,
});
const trainer = (key: string, trainerType: TrainerData["trainerType"]): TrainerData => ({
  key, tcgdexId: key, nameEn: key, nameId: key, category: "Trainer", trainerType, aceSpec: false, effect: "(test)",
});
const special: EnergyData = { key: "w8-energy", tcgdexId: "w8-energy", nameEn: "W8 Energy", nameId: "W8 Energy", category: "Energy", energyType: "Special", provides: "Colorless", effect: "(test)" };
registerCards([poke("w8-a"), poke("w8-b"), poke("w8-d"), poke("w8-ex", { suffix: "ex" }), poke("w8-fire", { types: ["Fire"] }), trainer("w8-item", "Item"), trainer("w8-tool", "Tool"), special]);

afterEach(restoreScripts);
const atk = (...steps: Step[]): CardScript => ({ attacks: { 0: { steps } } });
const passive = (...modifiers: Modifier[]): CardScript => ({ abilities: [{ name: "Test", kind: "passive", modifiers }] });
const duel = (mine: Parameters<typeof board>[0] = {}, theirs: Parameters<typeof board>[1] = {}) =>
  board({ active: { key: "w8-a", energy: "RR" }, bench: ["w8-b"], ...mine }, { active: { key: "w8-d", energy: "RR" }, bench: ["w8-b"], ...theirs });

describe("gaps found while drafting wave 7", () => {
  it("count of a deck source is an Amount: mill one card per matching Pokémon, and none for 0", () => {
    const mill = (filter: { name: string }): Step => ({ op: "move", cards: { zone: "deckTop", who: "opp", count: { countPokemon: "myBench", filter } }, to: "discard" });
    const theirs = { deck: ["w8-a", "w8-b", "w8-d", "w8-item", "w8-a"] };
    withScript("w8-item", { trainer: { steps: [mill({ name: "w8-b" })] } });
    expect(play(duel({ bench: ["w8-b", "w8-b"], hand: ["w8-item"] }, theirs), "w8-item").players[1].discard).toHaveLength(2);
    withScript("w8-item", { trainer: { steps: [mill({ name: "nobody" })] } });
    expect(play(duel({ hand: ["w8-item"] }, theirs), "w8-item").players[1].discard).toHaveLength(0);
  });

  it("hasTool by name, and countEnergy only on matching Pokémon", () => {
    withScript("w8-a", atk({ op: "mainDamage", amount: { plus: [
      { ifThen: { thisMatches: { hasTool: "w8-tool" } }, then: 100, else: 0 },
      { times: [10, { countEnergy: "myAll", filter: { name: "w8-b" } }] }] } }));
    const bench = [{ key: "w8-b", energy: "RR" }, { key: "w8-d", energy: "R" }];
    expect(oppActive(attack(duel({ active: { key: "w8-a", energy: "R", tool: "w8-tool" }, bench }), 0)).damage).toBe(120);
    expect(oppActive(attack(duel({ bench }), 0)).damage).toBe(20);
  });

  it("ordered: the first card picked ends up on top of the deck", () => {
    withScript("w8-item", { trainer: { steps: [
      { op: "choose", as: "o", from: { zone: "deckTop", count: 3 }, min: 3, max: 3, label: "Susun", ordered: true },
      { op: "move", cards: { var: "o" }, to: "deckTop" }] } });
    const s = play(duel({ hand: ["w8-item"], deck: ["w8-a", "w8-b", "w8-d", "w8-fire"] }), "w8-item");
    const after = pick(s, "w8-d", "w8-a", "w8-b");
    expect(after.players[0].deck.map((u) => keyOf(after, u))).toEqual(["w8-d", "w8-a", "w8-b", "w8-fire"]);
  });

  it("damageShield whileActive ends when the Pokémon that used it leaves the Active Spot", () => {
    withScript("w8-a", atk({ op: "addEffect", effect: { kind: "damageShield", duration: "oppNextTurn", team: {}, whileActive: true } }));
    const s = attack(duel(), 0);
    expect(oppActive(attack(s, 0, 1), 0).damage).toBe(0);
    withScript("w8-item", { trainer: { steps: [{ op: "choose", as: "t", from: { pokemon: "oppBench" }, min: 1, max: 1, label: "Gust" }, { op: "gust", target: { var: "t" } }] } });
    const g = attack(duel({}, { hand: ["w8-item"] }), 0);
    const moved = play(g, "w8-item", 1);
    const out = moved.pending.length ? pick(moved, "w8-b") : moved;
    expect(oppActive(attack(out, 0, 1), 0).damage).toBe(50);
  });

  it("an effect that prevents effects of attacks also stops its Energy being moved and the Pokémon being discarded", () => {
    withScript("w8-a", atk({ op: "select", as: "o", from: { pokemon: "oppActive" } }, { op: "discardPokemon", target: { var: "o" } }));
    withScript("w8-d", passive({ mod: "preventAttackEffects" }));
    expect(oppActive(attack(duel(), 0))).not.toBeNull();
    withScript("w8-a", atk({ op: "select", as: "e", from: { attachedTo: "oppActive" } }, { op: "select", as: "b", from: { pokemon: "oppBench" } }, { op: "attach", cards: { var: "e" }, to: { var: "b" } }));
    expect(oppActive(attack(duel(), 0)).energy).toHaveLength(2);
    withScript("w8-d", {});
    expect(oppActive(attack(duel(), 0)).energy).toHaveLength(0);
  });

  it("a hand card revealed and put into the deck is shown to both players", () => {
    const toDeck = (reveal?: true): CardScript => ({ trainer: { steps: [{ op: "select", as: "h", from: { zone: "hand", who: "opp" } }, { op: "move", cards: { var: "h" }, to: "deck", ...(reveal ? { reveal } : {}) }] } });
    const hidden = (sc: CardScript) => {
      withScript("w8-item", sc);
      const s = duel({ hand: ["w8-item"] }, { hand: ["w8-b"] });
      const { ev } = run(s, 0, { type: "playTrainer", card: handUid(s, 0, "w8-item") });
      return ev.some((e) => e.t === "move" && e.to === "deck" && !!e.hidden);
    };
    expect(hidden(toDeck())).toBe(true);
    expect(hidden(toDeck(true))).toBe(false);
  });

  it("a delayed effect can end the turn of the player it waits for (Hypno)", () => {
    withScript("w8-a", atk({ op: "addEffect", effect: { kind: "later", on: "energyAttached", turn: "opp", steps: [{ op: "endTurn" }] } }));
    const s = attack(duel({}, { hand: ["fire-energy"] }), 0);
    expect(s.current).toBe(1);
    const after = act(s, 1, { type: "attachEnergy", card: handUid(s, 1, "fire-energy"), target: oppActive(s).id });
    expect(after.current).toBe(0);
  });

  it("returnAfterAttack with a holder: only from a Pokémon that matches it (Nitro Fire Energy)", () => {
    withScript("w8-energy", { energy: { holder: { type: "Fire" }, returnAfterAttack: "hand" } });
    const back = (key: string) => {
      withScript(key, atk({ op: "discardAllEnergy", from: "this" }));
      const s = duel({ active: key, hand: ["w8-energy"] });
      const on = act(s, 0, { type: "attachEnergy", card: handUid(s, 0, "w8-energy"), target: s.players[0].active!.id });
      return keys(attack(on, 0), attack(on, 0).players[0].hand).includes("w8-energy");
    };
    expect(back("w8-fire")).toBe(true);
    expect(back("w8-a")).toBe(false);
  });

  it("an optional trigger tells both players once its owner says yes", () => {
    withScript("w8-a", atk({ op: "mainDamage", amount: 50 }));
    withScript("w8-d", { abilities: [{ name: "Test", kind: "trigger", on: "damagedByAttack", optional: true, steps: [{ op: "draw", n: 1 }] }] });
    const s = attack(duel(), 0);
    const say = (yes: boolean) => run(s, 1, { type: "resolvePrompt", promptId: s.pending[0].id, choice: { kind: "effectConfirm", yes } }).ev.some((e) => e.t === "ability" && e.name === "Test");
    expect([say(true), say(false)]).toEqual([true, false]);
  });

  it("damage to a Benched Pokémon: only `anywhere` and an attack's own retaliation answer it", () => {
    withScript("w8-a", atk({ op: "benchDamage", targets: "oppBench", amount: 30 }));
    const hurt = (anywhere?: true) => {
      withScript("w8-b", passive({ mod: "counterOnDamaged", counters: 2, ...(anywhere ? { anywhere } : {}) }));
      return attack(duel({ bench: [] }), 0).players[0].active!.damage;
    };
    expect(hurt()).toBe(0);
    expect(hurt(true)).toBe(20);
  });
});
