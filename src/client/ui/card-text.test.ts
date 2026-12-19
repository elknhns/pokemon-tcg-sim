/** Indonesian names for the English Ability / Attack / Tool names the engine sends. */

import { describe, expect, it } from "vitest";
import type { PokemonData } from "@/data/card-data";
import { registerCards } from "@/engine/catalog";
import { idName } from "./card-text";

const poolCard = (key: string, nameId: string): PokemonData => ({
  key, tcgdexId: key, nameEn: "Test", nameId: "Test", category: "Pokemon", hp: 100, types: ["Psychic"], stage: "Basic", mega: false,
  abilities: [{ name: "Pool Trick", type: "Ability", effect: "(test)", nameId }], attacks: [], weaknesses: [], resistances: [], retreat: 1,
});

describe("idName", () => {
  it("official decks' cards and Tools", () => {
    expect(idName("Last-Ditch Catch")).toBe("Tangkapan Pemungkas");
    expect(idName("Hero's Cape")).not.toBe("Hero's Cape");
    expect(idName("No Such Name")).toBe("No Such Name");
  });

  it("cards a room registers later; the named card's own translation wins", () => {
    expect(idName("Pool Trick")).toBe("Pool Trick");
    registerCards([poolCard("test-id-a", "Tipuan A"), poolCard("test-id-b", "Tipuan B")]);
    expect(idName("Pool Trick")).not.toBe("Pool Trick");
    expect(idName("Pool Trick", "test-id-a")).toBe("Tipuan A");
    expect(idName("Pool Trick", "test-id-b")).toBe("Tipuan B");
  });
});
