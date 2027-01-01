import { describe, expect, it } from "vitest";
import { card } from "@/engine/catalog";
import "@/client/dev/scenarios"; // registers a few pool cards
import { markDown } from "../preload";
import { altArt, artOf, tileIcon } from "./card-art";
import { cardArt } from "./model";

describe("card art when its site is down", () => {
  it("is the English picture of the same card", () => {
    expect(altArt("me01-010", false)).toBe("https://assets.tcgdex.net/en/me/me01/010/low.webp");
    expect(altArt("sv08.5-034", true)).toBe("https://assets.tcgdex.net/en/sv/sv08.5/034/high.webp");
    expect(altArt("30th-001", true)).toBe("https://assets.tcgdex.net/en/me/30th/001/high.webp");
    expect(altArt("asia-m7-002", true)).toBeNull();
  });
  it("only steps in once the card's own didn't load, and then gives way to the tile", () => {
    const own = cardArt("meganium-403be4")!, alt = altArt(card("meganium-403be4").tcgdexId, false)!;
    expect(artOf("meganium-403be4")).toBe(own);
    markDown(own);
    expect(artOf("meganium-403be4")).toBe(alt);
    markDown(alt);
    expect(artOf("meganium-403be4")).toBeNull();
  });
  it("leaves an Energy card its symbol", () => {
    expect(tileIcon("grass-energy")).toBe("/icons/energy/grass.png");
    expect(tileIcon("meganium-403be4")).toBeNull();
  });
});
