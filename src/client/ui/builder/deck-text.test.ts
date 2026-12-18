import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import packJson from "@/data/generated/cardpack.json";
import { checkDeck, packIndex, pinDeck, randomDeck, registerPinned, type CardPack } from "@/engine/platform/cardpack";
import { mulberry, playRandomGame } from "@/engine/simulate";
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

describe("Limitless meta decks (cards/meta)", () => {
  // "## Archetype" then the PTCGL list, as the Limitless "Export" button gives it.
  const decks = readFileSync(path.join(__dirname, "../../../../cards/meta/limitless-2026-12.txt"), "utf8")
    .split(/^## /m).slice(1).map((chunk) => ({ name: chunk.split("\n")[0].trim(), text: chunk.slice(chunk.indexOf("\n") + 1) }));
  /** Cards these lists play that have no Indonesian printing, so the pack (Indonesian printings only) leaves them out. */
  const NOT_PRINTED_IN_ID = ["Meganium MEG 10", "Azurill DLR 80", "Psyduck ASC 39", "Bloodmoon Ursaluna ex TWM 141"];

  it("reads all 12 lists", () => expect(decks).toHaveLength(12));

  it.each(decks.map((d) => [d.name, d.text]))("%s imports whole and is legal (apart from cards not printed in Indonesia)", (name, text) => {
    const r = textToDeck(text, pack.cards);
    const missing = r.unknown.map((l) => l.replace(/^\d+ /, ""));
    expect(missing.filter((m) => !NOT_PRINTED_IN_ID.includes(m))).toEqual([]);
    if (!missing.length) expect(checkDeck(pack, { name, cards: r.cards })).toEqual([]);
  });

  it("bots play the legal lists against each other with no rule violations", () => {
    const legal = decks.map((d) => ({ name: d.name, ...textToDeck(d.text, pack.cards) })).filter((d) => !d.unknown.length);
    const used: Record<string, number> = {};
    for (let i = 0; i < legal.length; i++) {
      for (let seed = 1; seed <= 3; seed++) {
        const [a, b] = [legal[i], legal[(i + seed) % legal.length]].map((d) => pinDeck(pack, { name: d.name, cards: d.cards }));
        registerPinned(a.defs);
        registerPinned(b.defs);
        const r = playRandomGame({ decks: [a.spec, b.spec], seed: seed * 7919 + i });
        expect(r.violations, `${legal[i].name} (seed ${seed})`).toEqual([]);
        for (const [k, n] of Object.entries(r.used)) used[k] = (used[k] ?? 0) + n;
      }
    }
    // This wave's cards really got played, not just imported.
    for (const name of ["Night Joker", "Seek Inspiration", "Excited Dive", "Trade"]) expect(used[name] ?? 0, name).toBeGreaterThan(0);
  });

  it("set code + number picks the right printing when two cards share a name", () => {
    const r = textToDeck("3 Abra MEG 54\n1 Abra TWM 80", pack.cards);
    expect(r.unknown).toEqual([]);
    const ids = r.cards.map((c) => pack.cards.find((p) => p.data.key === c.key)!.ids);
    expect(r.cards).toHaveLength(2);
    expect(ids[0]).toContain("me01-054");
    expect(ids[1]).toContain("sv06-080");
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
