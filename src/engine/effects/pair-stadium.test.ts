/** Two-card Stadiums (Legendary Pyroduct, Summit, Trench), and attacks that do no damage. */

import { beforeAll, describe, expect, it } from "vitest";
import packJson from "@/data/generated/cardpack.json";
import { registerCards } from "../catalog";
import { applyAction, legalActions, viewFor, type GameState } from "../index";
import { checkDeck, evenHalves, packIndex, type CardPack } from "../platform/cardpack";
import { registerScripts } from "./query";
import { attack, board, E, handUid, keys, mk, play, rejected } from "./testkit";

const pack = packJson as unknown as CardPack;
beforeAll(() => {
  const pool = pack.cards.filter((c) => !c.builtin);
  registerCards(pool.map((c) => c.data));
  registerScripts(Object.fromEntries(pool.flatMap((c) => (c.script ? [[c.data.key, c.script]] : []))));
  E.G = "grass-energy";
  E.M = "metal-energy";
});

const [L, R] = ["legendary-pyroduct-c69ca2", "legendary-pyroduct-c69ca2-r"];
const [SL, SR] = ["legendary-summit-3bf301", "legendary-summit-3bf301-r"];
const stadium = (s: GameState) => [s.stadium, s.stadiumHalf].map((u) => (u ? s.cards[u].key : null));

describe("two-card Stadiums", () => {
  it("the pack holds each half as its own card, with its own number and picture", () => {
    const halves = pack.cards.filter((c) => c.data.category === "Trainer" && c.data.half);
    expect(halves).toHaveLength(6);
    expect(new Set(halves.map((c) => c.printing)).size).toBe(6);
    expect(new Set(halves.map((c) => c.art?.image)).size).toBe(6);
  });

  it("half of one, or two of the same half, can't be played", () => {
    for (const hand of [[L], [R], [L, L], [L, SR]]) {
      const s = board({ hand });
      expect(legalActions(s, 0).some((a) => a.type === "playTrainer")).toBe(false);
      expect(rejected(s, 0, { type: "playTrainer", card: handUid(s, 0, hand[0]) })).toBeTruthy();
    }
  });

  it("either half plays both as one Stadium, in place", () => {
    for (const from of [L, R]) {
      const s = play(board({ hand: [R, L] }), from);
      expect(stadium(s)).toEqual([L, R]);
      expect(s.players[0].hand).toHaveLength(0);
      expect(viewFor(s, 1).stadiumHalf).toBe(s.stadiumHalf);
    }
  });

  it("another Stadium sends both to their owner's discard pile; one with the same name can't replace it", () => {
    const s = board({ hand: [SL, SR, L, R] });
    s.stadium = mk(s, 1, L);
    s.stadiumHalf = mk(s, 1, R);
    expect(rejected(s, 0, { type: "playTrainer", card: handUid(s, 0, L) })).toBeTruthy();
    const after = play(s, SL);
    expect(stadium(after)).toEqual([SL, SR]);
    expect(keys(after, after.players[1].discard)).toEqual([L, R]);
  });

  it("the 4-card limit counts both halves together, and old one-sided lists are split", () => {
    const index = packIndex(pack);
    const errors = (l: number, r: number) => checkDeck(pack, { name: "x", cards: [{ key: L, qty: l }, { key: R, qty: r }, { key: "charmander", qty: 4 }, { key: "fire-energy", qty: 56 - l - r }] });
    expect(JSON.stringify(errors(3, 2))).not.toBe(JSON.stringify(errors(2, 2)));
    expect(evenHalves([{ key: L, qty: 4 }], index)).toEqual([{ key: L, qty: 2 }, { key: R, qty: 2 }]);
    expect(evenHalves([{ key: L, qty: 1 }], index)).toEqual([{ key: L, qty: 1 }]);
  });
});

describe("attacks that do no damage", () => {
  const run = (defender: string, attacker = "archaludon-ex-af9b82", energy = "MMM") => {
    const r = applyAction(board({ active: { key: attacker, energy } }, { active: defender }), 0, { type: "attack", index: 0 });
    if (!r.ok) throw new Error(r.error);
    return r.events.filter((e) => e.t === "damage");
  };
  it("say so with a 0 (Crustle, against a Pokémon ex)", () => {
    expect(run("crustle-b4678b")).toMatchObject([{ amount: 0 }]);
  });
  it("an attack without damage says nothing", () => {
    expect(run("ralts", "tangela-0d2bfe", "G").filter((e) => e.t === "damage" && e.amount === 0)).toEqual([]);
  });
});

describe("Energy that counts as more than one", () => {
  it("Wild Growth: the view lists the Grass Energy it doubles, on that side only", () => {
    const s = board({ active: { key: "meganium-403be4", energy: "GW" }, bench: [{ key: "charmander", energy: "G" }] }, { active: { key: "ralts", energy: "G" } });
    const [a, b] = [s.players[0].active!.energy[0], s.players[0].bench[0].energy[0]];
    expect(viewFor(s, 1).energyUnits).toEqual({ [a]: 2, [b]: 2 });
    expect(attack(board({ active: { key: "meganium-403be4", energy: "GG" } }, { active: "mega-dragonite-ex" }), 0).players[1].active!.damage).toBe(140);
  });
  it("is absent when nothing is doubled", () => {
    expect(viewFor(board({ active: { key: "charmander", energy: "G" } }), 0).energyUnits).toBeUndefined();
  });
});

describe("damage previews that hang on the opponent's coin", () => {
  const shown = (key: string, damage = 0) => {
    const s = board({ active: { key: "charmander", energy: "R" } }, { active: { key, damage } });
    return viewFor(s, 0).attackPreview[s.players[0].active!.id][0];
  };
  it("say what is left when a flip could prevent the damage", () => {
    expect(shown("kecleon-092365")).toMatchObject({ damage: 20, flip: 0 });
    expect(shown("cinccino-ex-9d6d69")).toMatchObject({ damage: 20, flip: 0 });
  });
  it("say it when a flip could keep the Pokémon at 10 HP, only if it would be Knocked Out", () => {
    expect(shown("mega-hawlucha-ex-43449d", 230)).toMatchObject({ damage: 20, flip: 10 });
    expect(shown("mega-hawlucha-ex-43449d", 100)!.flip).toBeUndefined();
  });
});
