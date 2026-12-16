import { describe, expect, it } from "vitest";
import packJson from "@/data/generated/cardpack.json";
import { packIndex, randomDeck, type CardPack } from "@/engine/platform/cardpack";
import { mulberry } from "@/engine/simulate";
import { deckStats, deckToText, textToDeck } from "./deck-text";

const pack = packJson as unknown as CardPack;
const index = packIndex(pack);
const sorted = (cards: { key: string; qty: number }[]) => [...cards].sort((a, b) => a.key.localeCompare(b.key));

describe("deck text", () => {
  it("export → import gives the same deck", () => {
    for (let seed = 1; seed <= 5; seed++) {
      const list = randomDeck(pack, mulberry(seed));
      const text = deckToText(list, index);
      expect(text).toMatch(/^Pokémon: \d+/);
      const back = textToDeck(text, pack.cards);
      expect(back.unknown).toEqual([]);
      expect(sorted(back.cards)).toEqual(sorted(list.cards));
    }
  });

  it("reads English PTCGL lists by English name, and reports what it can't place", () => {
    const ultra = pack.cards.find((c) => c.data.nameEn === "Ultra Ball")!;
    const r = textToDeck("Trainer: 5\n4 Ultra Ball SVI 196\n1 Not A Real Card XYZ 1\n\nTotal Cards: 5", pack.cards);
    expect(r.cards).toEqual([{ key: ultra.data.key, qty: 4 }]);
    expect(r.unknown).toEqual(["1 Not A Real Card XYZ 1"]);
  });

  it("adds up copies of one card split over lines", () => {
    const ultra = pack.cards.find((c) => c.data.nameEn === "Ultra Ball")!;
    expect(textToDeck(`2 ${ultra.data.nameId}\n2 Ultra Ball`, pack.cards).cards).toEqual([{ key: ultra.data.key, qty: 4 }]);
  });
});

describe("deck stats", () => {
  it("counts every card once, by category and kind", () => {
    const list = randomDeck(pack, mulberry(7));
    const s = deckStats(list, index);
    expect(s.pokemon + s.trainer + s.energy).toBe(60);
    expect(s.basic + s.stage1 + s.stage2).toBe(s.pokemon);
    expect(s.supporter + s.item + s.tool + s.stadium).toBe(s.trainer);
    expect(s.energyTypes.reduce((n, [, q]) => n + q, 0)).toBe(s.energy);
  });
});
