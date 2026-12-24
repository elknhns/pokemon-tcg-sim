import { describe, expect, it } from "vitest";
import { cleanDeckList } from "@/engine/deck";
import { checkDeck, packIndex, type CardPack } from "@/engine/platform/cardpack";
import packJson from "./generated/cardpack.json";
import { META_DECKS, metaList } from "./meta-decks";

const pack = packJson as unknown as CardPack;
const index = packIndex(pack);

describe("ready-made meta decks", () => {
  it("are all there, each with its own name", () => {
    expect(META_DECKS).toHaveLength(12);
    expect(new Set(META_DECKS.map((d) => d.id)).size).toBe(12);
    expect(new Set(META_DECKS.map((d) => d.name)).size).toBe(12);
  });

  it.each(META_DECKS.map((d) => [d.name, d] as const))("%s: legal with today's pack, the room takes it as it is", (_, d) => {
    const list = metaList(d);
    expect(cleanDeckList(list)).toEqual(list);
    expect(checkDeck(pack, list, index)).toEqual([]);
    expect(index.get(d.cover)?.data.category).toBe("Pokemon");
    for (const c of d.cards) {
      // Names and art are copied from the pack: a changed card means `npm run meta -- --write`.
      const p = index.get(c.key)!;
      expect(c).toMatchObject({ name: p.data.nameId, small: p.art?.small ?? p.art?.image ?? "" });
      expect(c.small).toBeTruthy();
    }
    expect(d.types).toContain(index.get(d.cover)!.data.category === "Pokemon" && (index.get(d.cover)!.data as { types: string[] }).types[0]);
  });
});
