import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import builtIn from "@/data/generated/cards.json";
import pack from "@/data/generated/cardpack.json";
import dex from "@/data/generated/dex.json";

type Named = { category: string; nameEn: string };

describe("cry files", () => {
  // The card pool grew once without them, and 263 Pokémon were silent. Fails? `npm run cries`.
  it("every Pokémon card has a cry", () => {
    const cards: Named[] = [...(pack as unknown as { cards: { data: Named }[] }).cards.map((c) => c.data), ...Object.values(builtIn as unknown as Record<string, Named>)];
    const numbers = dex as Record<string, number>;
    const silent = new Set(cards.filter((c) => c.category === "Pokemon" && !(numbers[c.nameEn] && existsSync(path.resolve("public/cries", `${numbers[c.nameEn]}.m4a`)))).map((c) => c.nameEn));
    expect([...silent]).toEqual([]);
  });
});
