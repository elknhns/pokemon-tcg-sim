import { describe, expect, it } from "vitest";
import packJson from "@/data/generated/cardpack.json";
import { registerCards } from "@/engine/catalog";
import type { CardPack } from "@/engine/platform/cardpack";
import { MEGA_AURA, auraOf } from "./mega-aura";

// The pack lists every card in the game, the ones built in too.
const all = (packJson as unknown as CardPack).cards.map((c) => c.data);
registerCards(all);
const megas = all.filter((c) => c.category === "Pokemon" && c.mega);
const rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));

describe("Mega auras", () => {
  it("every Mega in the game has two colours of its own", () => {
    expect(megas.length).toBeGreaterThan(40);
    const named = new Set(megas.map((c) => c.nameEn.replace(/^Mega /, "").replace(/ ex$/, "")));
    expect([...named].filter((n) => !MEGA_AURA[n])).toEqual([]);
    // Nothing misspelt or left over either.
    expect(Object.keys(MEGA_AURA).filter((n) => !named.has(n))).toEqual([]);
  });

  it("no two Megas share a pair, and a pair's colours are bright and easy to tell apart", () => {
    const pairs = Object.values(MEGA_AURA);
    expect(new Set(pairs.map((p) => [...p].sort().join())).size).toBe(pairs.length);
    for (const [name, [a, b]] of Object.entries(MEGA_AURA)) {
      for (const c of [a, b]) {
        expect(c, name).toMatch(/^#[0-9A-F]{6}$/);
        // Added to a dark board, a dark colour doesn't show.
        expect(Math.max(...rgb(c)), name).toBeGreaterThan(200);
      }
      expect(Math.hypot(...rgb(a).map((v, i) => v - rgb(b)[i])), name).toBeGreaterThan(70);
    }
  });

  it("other cards have none", () => {
    expect(auraOf(null)).toBeNull();
    expect(auraOf("charmander")).toBeNull();
    expect(auraOf("mega-gardevoir-ex")).toEqual(MEGA_AURA.Gardevoir);
  });
});
