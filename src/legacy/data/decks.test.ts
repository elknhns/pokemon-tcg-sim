import { describe, expect, it } from "vitest";
import { PREBUILT_DECKS } from "./decks";
import { deckSize, expandDeck } from "./buildDeck";
import { initGame } from "@/legacy/engine/setup";
import { isBasicPokemon } from "@/legacy/engine/setup";
import { createCardInstances } from "@/legacy/engine/setup";

describe.each(PREBUILT_DECKS)("pre-built deck: $name", (deck) => {
  it("contains exactly 60 cards", () => {
    expect(deckSize(deck)).toBe(60);
  });

  it("resolves every card id against the database", () => {
    const cards = expandDeck(deck);
    expect(cards).toHaveLength(60);
    expect(cards.every((c) => c.id && c.name)).toBe(true);
  });

  it("honors the 4-copy limit (basic Energy exempt)", () => {
    const counts = new Map<string, number>();
    for (const entry of deck.cards) {
      const cards = expandDeck({ ...deck, cards: [entry] });
      const card = cards[0];
      const isBasicEnergy =
        card.supertype === "Energy" && card.energyKind === "Basic";
      if (!isBasicEnergy) {
        counts.set(card.name, (counts.get(card.name) ?? 0) + entry.count);
      }
    }
    for (const [name, count] of counts) {
      expect(count, `${name} count`).toBeLessThanOrEqual(4);
    }
  });

  it("contains at least one Basic Pokémon", () => {
    const instances = createCardInstances(0, expandDeck(deck));
    expect(instances.some(isBasicPokemon)).toBe(true);
  });

  it("can start a game without erroring", () => {
    const state = initGame({
      players: [
        { name: "A", deck: expandDeck(deck) },
        { name: "B", deck: expandDeck(deck) },
      ],
      seed: 1,
      firstPlayer: 0,
    });
    expect(state.players[0].hand.length).toBeGreaterThanOrEqual(7);
  });
});
