import { describe, expect, it } from "vitest";
import type { PokemonData } from "@/data/card-data";
import { card } from "@/engine/catalog";
import type { Action } from "@/engine";
import { actionForDrop, cardArt, costPips, damagePreview, playsFor, retreatEnergy } from "./model";

describe("cardArt", () => {
  it("finds the official image for a deck card", () => {
    expect(cardArt("charmander")).toMatch(/^\/cards\/id\/charizard\/\d{3}-sm\.webp$/);
    expect(cardArt("charmander", true)).toMatch(/\d{3}\.webp$/);
    expect(cardArt("nope")).toBeNull();
  });
});

describe("playsFor / actionForDrop", () => {
  const legal: Action[] = [
    { type: "playBasic", card: "a" },
    { type: "attachEnergy", card: "e", target: "m1" },
    { type: "attachEnergy", card: "e", target: "m2" },
    { type: "playTrainer", card: "t" },
    { type: "endTurn" },
  ];
  it("lists each place a card can go", () => {
    expect(playsFor(legal, "e").map((p) => p.target)).toEqual([{ kind: "mon", id: "m1" }, { kind: "mon", id: "m2" }]);
    expect(playsFor(legal, "a")[0].target).toEqual({ kind: "bench" });
    expect(playsFor(legal, "zzz")).toEqual([]);
  });
  it("maps a drop to its action, or null", () => {
    expect(actionForDrop(legal, "e", { kind: "mon", id: "m2" })).toEqual(legal[2]);
    expect(actionForDrop(legal, "e", { kind: "bench" })).toBeNull();
    expect(actionForDrop(legal, "t", { kind: "play" })).toEqual(legal[3]);
  });
});

describe("costPips", () => {
  it("matches typed symbols first, Colorless from the rest", () => {
    expect(costPips(["Fire", "Colorless", "Colorless"], [["Fire"], ["Water"]])).toEqual([true, true, false]);
    // A Water card must not be spent on Colorless before Water is covered.
    expect(costPips(["Colorless", "Water"], [["Water"], ["Fire"]])).toEqual([true, true]);
    expect(costPips(["Fire", "Fire"], [["Fire"]])).toEqual([true, false]);
  });
});

describe("damagePreview", () => {
  const charizard = card("mega-charizard-x-ex") as PokemonData; // Fire, weak to Water
  const water = { ...charizard, types: ["Water"] } as PokemonData;
  it("applies weakness and keeps multipliers as printed", () => {
    expect(damagePreview("120", water, charizard, [], 0, 3)).toBe("240");
    expect(damagePreview("90×", water, charizard, [], 0, 3)).toBe("90×");
    expect(damagePreview("20+", charizard, charizard, [], 0, 3)).toBe("20+");
    expect(damagePreview("", charizard, charizard, [], 0, 3)).toBe("");
  });
  it("adds this turn's damage boost before weakness", () => {
    const boost = [{ kind: "damageBoost" as const, player: 0 as const, turn: 3, amount: 40, vsEx: true }];
    expect(damagePreview("100", water, charizard, boost, 0, 3)).toBe("280");
    expect(damagePreview("100", water, charizard, boost, 0, 4)).toBe("200");
  });
});

describe("retreatEnergy", () => {
  const cards = { f1: "fire-energy", f2: "fire-energy", f3: "fire-energy", w1: "water-energy" };
  it("needs no choice when any pick is the same", () => {
    expect(retreatEnergy(cards, ["f1", "w1"], 0)).toEqual([]);
    expect(retreatEnergy(cards, ["f1", "w1"], 2)).toEqual(["f1", "w1"]);
    expect(retreatEnergy(cards, ["f1", "f2", "f3"], 2)).toEqual(["f1", "f2"]);
  });
  it("asks when different Energy could be discarded", () => {
    expect(retreatEnergy(cards, ["f1", "w1"], 1)).toBeNull();
    expect(retreatEnergy(cards, ["f1", "f2", "w1"], 2)).toBeNull();
  });
});
