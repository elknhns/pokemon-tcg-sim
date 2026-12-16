import { describe, expect, it } from "vitest";
import packJson from "@/data/generated/cardpack.json";
import { card } from "../catalog";
import { createGame } from "../core";
import { cleanDeckList } from "../deck";
import { scriptOf } from "../effects/query";
import { mulberry, playRandomGame } from "../simulate";
import { checkDeck, mergeDefs, packIndex, pinDeck, randomDeck, registerPinned, type CardPack } from "./cardpack";

const pack = packJson as unknown as CardPack;
const index = packIndex(pack);

describe("card pack", () => {
  it("holds only playable cards, built-ins under their own key and without a pool script", () => {
    expect(pack.cards.length).toBeGreaterThan(1000);
    expect(new Set(pack.cards.map((c) => c.status))).toEqual(new Set(["reviewed", "verified", "vanilla"]));
    const ultra = index.get("ultra-ball")!;
    expect(ultra.builtin).toBe(true);
    expect(ultra.script).toBeUndefined();
    expect(ultra.data.nameId).toBe(card("ultra-ball").nameId);
    for (const t of ["Fire", "Water", "Grass", "Lightning", "Psychic", "Fighting", "Darkness", "Metal"]) {
      expect(pack.cards.some((c) => c.data.category === "Energy" && c.data.energyType === "Basic" && c.data.provides === t), t).toBe(true);
    }
  });

  it("checks a list: unknown cards first, then the deck rules", () => {
    expect(checkDeck(pack, { name: "x", cards: [{ key: "nope", qty: 60 }] })).toEqual(["kartu tidak tersedia: nope"]);
    expect(checkDeck(pack, { name: "x", cards: [{ key: "ultra-ball", qty: 5 }, { key: "fire-energy", qty: 55 }] }))
      .toEqual(["Ultra Ball: 5 kopi (maks 4)", "tidak ada Pokémon Basic"]);
  });

  it("cleans a list from the network", () => {
    expect(cleanDeckList({ name: "  Api   besar ", cards: [{ key: "a", qty: 2 }, { key: "a", qty: 1 }] }))
      .toEqual({ name: "Api besar", cards: [{ key: "a", qty: 3 }] });
    expect(cleanDeckList({ cards: [{ key: "a", qty: 0 }] })).toBeNull();
    expect(cleanDeckList({ cards: "x" })).toBeNull();
    expect(cleanDeckList({ cards: [] })!.name).toBe("Deck saya");
  });

  it("pins pool cards under content-addressed keys and plays them", () => {
    const list = randomDeck(pack, mulberry(7));
    expect(checkDeck(pack, list)).toEqual([]);
    const { spec, defs } = pinDeck(pack, list);
    const scripted = list.cards.map((e) => index.get(e.key)!).filter((c) => c.script);
    expect(scripted.length).toBeGreaterThan(0);
    for (const c of scripted) expect(Object.keys(defs.scripts).some((k) => k.startsWith(`${c.data.key}@`))).toBe(true);
    // Built-ins are already in the catalog: nothing to pin.
    expect(defs.cards.every((c) => !index.get(c.key.split("@")[0])?.builtin)).toBe(true);

    registerPinned(defs);
    const key = Object.keys(defs.scripts)[0];
    expect(scriptOf(key)).toBe(defs.scripts[key]);
    expect(card(key).key).toBe(key);
    const { state } = createGame({ decks: [spec, "charizard"], seed: 1 });
    expect(state.players[0].deckName).toBe("Acak");
    expect(Object.values(state.cards).filter((c) => c.owner === 0).every((c) => !!card(c.key))).toBe(true);
  });

  it("merges two seats' definitions without duplicates", () => {
    const a = pinDeck(pack, randomDeck(pack, mulberry(1))).defs;
    const m = mergeDefs(a, a);
    expect(m.cards.length).toBe(a.cards.length);
  });

  // L4 (DESIGN-card-platform §5): random legal decks from the pack, random play, invariants.
  it("survives random games with random pack decks (L4 fuzz)", () => {
    const failures: string[] = [];
    for (let seed = 1; seed <= 24; seed++) {
      const rnd = mulberry(seed * 7919);
      const pins = [pinDeck(pack, randomDeck(pack, rnd)), pinDeck(pack, randomDeck(pack, rnd))];
      for (const p of pins) registerPinned(p.defs);
      try {
        const r = playRandomGame({ decks: [pins[0].spec, pins[1].spec], seed, maxActions: 1500 });
        if (r.violations.length) failures.push(`seed ${seed}: ${r.violations[0]}`);
      } catch (e) {
        failures.push(`seed ${seed}: threw ${(e as Error).message}`);
      }
    }
    expect(failures).toEqual([]);
  });
});
