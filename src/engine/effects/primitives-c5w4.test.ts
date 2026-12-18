/**
 * C5 wave 4 (DESIGN-card-platform §13.14): putting a Pokémon and all
 * attached cards back into the hand or the deck, the bottom of the deck as
 * a source (and "shuffle them, then put them on the bottom"), Knock Out
 * outright and "until its remaining HP is N", damage-counter filters,
 * first-turn / going-second conditions, attack conditions, Supporters that
 * the player going first may play on turn 1, and "if you played X from your
 * hand during this turn".
 */

import { afterEach, describe, expect, it } from "vitest";
import { describeScript, validateScript } from "./registry";
import { act, attack, board, handUid, keys, oppActive, play, rejected, restoreScripts, run, top, withScript } from "./testkit";
import type { CardScript, Cond, Step } from "./types";

afterEach(restoreScripts);
const atk = (...steps: Step[]): CardScript => ({ attacks: { 0: { steps } } });
const atkIf = (cond: Cond, ...steps: Step[]): CardScript => ({ attacks: { 0: { cond, steps } } });

describe("returnPokemon", () => {
  it("shuffles a chosen opponent's Benched Pokémon and all attached cards into its owner's deck", () => {
    withScript("dratini", atk({ op: "select", as: "t", from: { pokemon: "oppBench" } }, { op: "returnPokemon", target: { var: "t" }, to: "deck" }));
    const s0 = board({ active: { key: "dratini", energy: "WL" } }, { bench: [{ key: "charmander", energy: "R" }], deck: [] });
    const { s, ev } = run(s0, 0, { type: "attack", index: 0 });
    expect(s.players[1].bench).toHaveLength(0);
    // The opponent then draws for their turn: the cards are in their deck, or one of them in their hand.
    expect(keys(s, [...s.players[1].deck, ...s.players[1].hand])).toEqual(["charmander", "fire-energy"]);
    expect(ev).toContainEqual({ t: "shuffle", player: 1 });
  });

  it("puts this Active Pokémon into its owner's hand; its owner promotes a new one", () => {
    withScript("dratini", atk({ op: "returnPokemon", target: "this", to: "hand" }));
    const s = attack(board({ active: { key: "dratini", energy: "WL" }, bench: ["charmander"] }), 0);
    expect(s.players[0].active).toBeNull();
    expect(keys(s, s.players[0].hand)).toEqual(expect.arrayContaining(["dratini", "water-energy", "lightning-energy"]));
    expect(s.pending).toContainEqual(expect.objectContaining({ kind: "promote", player: 0 }));
  });

  it("returning your last Pokémon loses the game", () => {
    withScript("dratini", atk({ op: "returnPokemon", target: "this", to: "deck" }));
    const s = attack(board({ active: { key: "dratini", energy: "WL" } }), 0);
    expect(s.winner).toBe(1);
  });

  it("returnToHand still works (as returnPokemon to the hand)", () => {
    withScript("dratini", atk({ op: "returnToHand", target: "this" }));
    const s = attack(board({ active: { key: "dratini", energy: "WL" }, bench: ["charmander"] }), 0);
    expect(keys(s, s.players[0].hand)).toContain("dratini");
  });
});

describe("Knock Out and remaining HP", () => {
  it("knockOut: the opponent's Active is Knocked Out and a Prize card is owed", () => {
    withScript("dratini", atk({ op: "knockOut", target: "oppActive" }));
    const s = attack(board({ active: { key: "dratini", energy: "WL" } }, { active: "keldeo-ex", bench: ["charmander"] }), 0);
    expect(s.players[1].active).toBeNull();
    expect(s.pending).toContainEqual(expect.objectContaining({ kind: "takePrize", player: 0, count: 2 }));
  });

  it("setRemainingHp: counters until 10 HP is left; it never heals", () => {
    withScript("dratini", atk({ op: "setRemainingHp", target: "oppActive", hp: 10 }));
    const s = attack(board({ active: { key: "dratini", energy: "WL" } }, { active: "keldeo-ex" }), 0);
    expect(oppActive(s).damage).toBe(200); // Keldeo ex has 210 HP
    withScript("dratini", atk({ op: "setRemainingHp", target: "oppActive", hp: 100 }));
    const hurt = board({ active: { key: "dratini", energy: "WL" } }, { active: { key: "keldeo-ex", damage: 150 } });
    expect(oppActive(attack(hurt, 0)).damage).toBe(150);
  });

  it("filters: exactly N damage counters, and remaining HP at or below N", () => {
    withScript("dratini", atk(
      { op: "select", as: "six", from: { pokemon: "oppAll", filter: { counters: 6 } } },
      { op: "forEach", in: { var: "six" }, as: "m", do: [{ op: "knockOut", target: { var: "m" } }] },
    ));
    const s0 = board({ active: { key: "dratini", energy: "WL" } }, { active: { key: "keldeo-ex", damage: 50 }, bench: [{ key: "charmander", damage: 60 }, { key: "dratini", damage: 70 }] });
    const s = attack(s0, 0);
    expect(s.players[1].bench.map((m) => s.cards[m.stack[0]].key)).toEqual(["dratini"]);
    withScript("dratini", atk(
      { op: "select", as: "low", from: { pokemon: "oppAll", filter: { remainingHpLte: 160 } } },
      { op: "forEach", in: { var: "low" }, as: "m", do: [{ op: "knockOut", target: { var: "m" } }] },
    ));
    const t = attack(s0, 0);
    expect(t.players[1].active).toBeNull(); // 210 − 50 = 160 left
    expect(t.players[1].bench).toHaveLength(0);
  });
});

describe("the bottom of the deck", () => {
  it("deckBottom: choose from the bottom N cards; the player is shown all of them", () => {
    withScript("dratini", atk(
      { op: "choose", as: "p", from: { zone: "deckBottom", count: 2, filter: { category: "Pokemon" } }, min: 0, max: 1, label: "x" },
      { op: "move", cards: { var: "p" }, to: "hand" },
    ));
    const s0 = board({ active: { key: "dratini", energy: "WL" }, deck: ["charmander", "water-energy", "water-energy", "dratini", "water-energy"] });
    const s = attack(s0, 0);
    const prompt = top(s);
    expect(prompt.kind).toBe("effectChoose");
    if (prompt.kind !== "effectChoose") return;
    expect(keys(s, prompt.options)).toEqual(["dratini"]);
    expect(prompt.shown).toHaveLength(2);
  });

  it("move shuffled to deckBottom: the cards end up under the deck", () => {
    withScript("dratini", atk(
      { op: "select", as: "t", from: { zone: "deckTop", count: 3 } },
      { op: "move", cards: { var: "t" }, to: "deckBottom", shuffled: true },
    ));
    const s0 = board({ active: { key: "dratini", energy: "WL" }, deck: ["charmander", "dratini", "ralts", "water-energy", "water-energy"] });
    const s = attack(s0, 0);
    const deck = keys(s, s.players[0].deck.slice(0, 2));
    expect(deck).toEqual(["water-energy", "water-energy"]);
    expect(keys(s, s.players[0].deck.slice(-3))).toEqual(["charmander", "dratini", "ralts"]);
  });
});

describe("first turn, going second, and cards played this turn", () => {
  it("an attack usable only if you go second, during your first turn", () => {
    withScript("dratini", atkIf({ all: [{ goingSecond: true }, { myFirstTurn: true }] }, { op: "mainDamage", amount: 10 }));
    // Player 0 went first, so player 1 takes turn 2 (their first) and turn 4.
    const turn2 = board({}, { active: { key: "dratini", energy: "WL" } }, 2);
    expect(() => attack(turn2, 0, 1)).not.toThrow();
    const turn4 = board({}, { active: { key: "dratini", energy: "WL" } }, 4);
    expect(rejected(turn4, 1, { type: "attack", index: 0 })).toMatch(/belum bisa/);
    const p0 = board({ active: { key: "dratini", energy: "WL" } }, {}, 3);
    expect(rejected(p0, 0, { type: "attack", index: 0 })).toMatch(/belum bisa/);
  });

  it("firstTurnOk: the player going first may play this Supporter on turn 1", () => {
    const s = board({ hand: ["dawn"] }, {}, 1);
    expect(rejected(s, 0, { type: "playTrainer", card: handUid(s, 0, "dawn") })).toMatch(/jalan duluan/);
    withScript("dawn", { trainer: { firstTurnOk: true, steps: [{ op: "draw", n: 1 }] } });
    expect(play(s, "dawn").players[0].hand).toHaveLength(1);
  });

  it("playedThisTurn: true only after that card was played from the hand this turn", () => {
    withScript("dratini", atkIf({ playedThisTurn: "Hilda" }, { op: "mainDamage", amount: 10 }));
    const s = board({ active: { key: "dratini", energy: "WL" }, hand: ["hilda"] });
    expect(rejected(s, 0, { type: "attack", index: 0 })).toMatch(/belum bisa/);
    let after = play(s, "hilda");
    while (after.pending.length) after = act(after, 0, { type: "resolvePrompt", promptId: after.pending[0].id, choice: { kind: "effectChoose", picks: [] } });
    expect(oppActive(attack(after, 0)).damage).toBe(10);
  });
});

describe("registry", () => {
  it("validates and renders the new pieces", () => {
    const sc: CardScript = {
      attacks: { 0: { cond: { all: [{ goingSecond: true }, { myFirstTurn: true }] }, steps: [{ op: "setRemainingHp", target: "oppActive", hp: 10 }] } },
      trainer: { firstTurnOk: true, steps: [{ op: "move", cards: { zone: "deckBottom", count: 3 }, to: "deckBottom", shuffled: true }] },
    };
    expect(validateScript(sc)).toEqual([]);
    const text = describeScript(sc).join("\n");
    expect(text).toMatch(/only if you went second and it is your first turn/);
    expect(text).toMatch(/until its remaining HP is 10/);
    expect(text).toMatch(/even if you go first/);
    expect(text).toMatch(/bottom 3 cards/);
  });
});
