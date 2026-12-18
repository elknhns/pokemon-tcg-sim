import { describe, expect, it } from "vitest";
import packJson from "@/data/generated/cardpack.json";
import { card } from "../catalog";
import { createGame } from "../core";
import { cleanDeckList, copiesLeft } from "../deck";
import { scriptOf } from "../effects/query";
import { mulberry, playRandomGame } from "../simulate";
import { checkDeck, mergeDefs, packAliases, packIndex, pinDeck, randomDeck, registerPinned, type CardPack } from "./cardpack";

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

describe("copy limit as you build (copiesLeft)", () => {
  const pack = packJson as unknown as CardPack;
  const data = (pred: (c: CardPack["cards"][number]["data"]) => boolean) => pack.cards.find((c) => pred(c.data))!.data;
  const trainer = data((d) => d.category === "Trainer" && !d.aceSpec);
  const ace = data((d) => d.category === "Trainer" && d.aceSpec);
  const ace2 = data((d) => d.category === "Trainer" && d.aceSpec && d.nameEn !== ace.nameEn);
  const basicEnergy = data((d) => d.category === "Energy" && d.energyType === "Basic");

  it("4 per name, then nothing", () => {
    expect(copiesLeft([], trainer)).toBe(4);
    expect(copiesLeft([{ card: trainer, qty: 3 }], trainer)).toBe(1);
    expect(copiesLeft([{ card: trainer, qty: 4 }], trainer)).toBe(0);
  });

  it("other printings of the same name share the 4", () => {
    const reprint = { ...trainer, key: `${trainer.key}-reprint` };
    expect(copiesLeft([{ card: trainer, qty: 2 }, { card: reprint, qty: 2 }], trainer)).toBe(0);
  });

  it("one ACE SPEC per deck, whichever it is", () => {
    expect(copiesLeft([], ace)).toBe(1);
    expect(copiesLeft([{ card: ace2, qty: 1 }], ace)).toBe(0);
  });

  it("basic Energy has no limit", () => {
    expect(copiesLeft([{ card: basicEnergy, qty: 40 }], basicEnergy)).toBe(Infinity);
  });
});


describe("aliases for keys that moved", () => {
  const c = (key: string, printing: string) => ({ data: { key }, printing }) as unknown as CardPack["cards"][number];
  const pack = (cards: CardPack["cards"], aliases?: Record<string, string>): CardPack => ({ version: "x", marks: [], cards, ...(aliases ? { aliases } : {}) });

  it("an old key whose printing now belongs to another card points to it, and the index finds it", () => {
    const prev = pack([c("pikachu-unwind", "MA6 029"), c("eevee", "MA6 118")], { "old-psyduck": "pikachu-unwind" });
    const next = pack([c("pikachu-friend", "MA6 029"), c("eevee", "MA6 118")]);
    const aliases = packAliases(prev, next);
    expect(aliases).toEqual({ "pikachu-unwind": "pikachu-friend", "old-psyduck": "pikachu-friend" });
    expect(packIndex({ ...next, aliases }).get("pikachu-unwind")?.data.key).toBe("pikachu-friend");
  });

  it("drops an alias with nowhere to go", () => {
    expect(packAliases(pack([c("gone", "X 1")]), pack([c("other", "Y 1")]))).toEqual({});
  });
});
