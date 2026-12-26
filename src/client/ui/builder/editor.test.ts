import { describe, expect, it } from "vitest";
import packJson from "@/data/generated/cardpack.json";
import { META_DECKS, metaList } from "@/data/meta-decks";
import { packIndex, type CardPack } from "@/engine/platform/cardpack";
import { cleanName, EMPTY_EDIT, sameList, step, toEdit, toList, undo, type Edits } from "./edits";
import { matches, NO_FILTERS } from "./filters";
import { drawHand, HAND_SIZE, mulliganChance } from "./hand";
import { editHref, listHref, safeBack } from "./links";

const pack = packJson as unknown as CardPack;
const index = packIndex(pack);

describe("edits", () => {
  const start: Edits = { past: [], now: EMPTY_EDIT };
  it("goes back one change at a time; typing a name is one change", () => {
    let e = step(start, { ...start.now, qty: { a: 1 } });
    e = step(e, { ...e.now, name: "N" }, "name");
    e = step(e, { ...e.now, name: "Na" }, "name");
    e = undo(e);
    expect(e.now).toEqual({ name: "Deck baru", qty: { a: 1 } });
    // Typing again after going back is a new change.
    e = step(e, { ...e.now, name: "X" }, "name");
    expect(undo(e).now.name).toBe("Deck baru");
    expect(undo(undo(undo(e)))).toMatchObject({ past: [], now: EMPTY_EDIT });
  });
  it("a change that changes nothing isn't a step", () => expect(step(start, start.now)).toBe(start));
  it.each(META_DECKS.map((d) => [d.name, metaList(d)] as const))("%s comes back the same", (_, list) => {
    expect(sameList(toList(toEdit(list, index)), list)).toBe(true);
  });
  it("moves a card's old key to its present one and drops cards the pack doesn't have", () => {
    const [old, now] = Object.entries(pack.aliases ?? {})[0];
    expect(toEdit({ name: "x", cards: [{ key: old, qty: 1 }, { key: now, qty: 2 }, { key: "nope", qty: 1 }], cover: old }, index)).toEqual({ name: "x", qty: { [now]: 3 }, cover: now });
  });
  it("leaves out the main card once it's out of the deck", () => expect(toList({ name: "x", qty: { a: 0, b: 1 }, cover: "a" })).toEqual({ name: "x", cards: [{ key: "b", qty: 1 }] }));
  it("cleans a name like the server does", () => { expect(cleanName("  Deck   api ")).toBe("Deck api"); expect(cleanName(" ")).toBe("Deck saya"); });
});

describe("filters", () => {
  const some = (f: Partial<typeof NO_FILTERS>) => pack.cards.map((c) => c.data).filter((d) => matches(d, { ...NO_FILTERS, ...f }));
  it("nothing picked shows everything", () => expect(some({})).toHaveLength(pack.cards.length));
  it("a stage and a type narrow each other", () => {
    const r = some({ stages: ["Stage2"], types: ["Fire"] });
    expect(r.length).toBeGreaterThan(0);
    expect(r.every((d) => d.category === "Pokemon" && d.stage === "Stage2" && d.types.includes("Fire"))).toBe(true);
  });
  it("a Trainer kind adds to a type", () => {
    expect(some({ trainers: ["Stadium"], types: ["Fire"] })).toHaveLength(some({ trainers: ["Stadium"] }).length + some({ types: ["Fire"] }).length);
  });
  it("a type also finds its basic Energy", () => expect(some({ types: ["Fire"] }).some((d) => d.category === "Energy")).toBe(true));
});

describe("opening hands", () => {
  const list = metaList(META_DECKS[0]);
  it("knows the odds", () => {
    expect(mulliganChance(60, 0)).toBe(1);
    expect(mulliganChance(60, 60)).toBe(0);
    // C(48,7) / C(60,7)
    expect(mulliganChance(60, 12)).toBeCloseTo(0.1906, 3);
  });
  it("draws seven, never more copies than the deck has", () => {
    for (let i = 0; i < 50; i++) {
      const hand = drawHand(list, index);
      expect(hand).toHaveLength(HAND_SIZE);
      for (const c of hand) expect(hand.filter((x) => x === c).length).toBeLessThanOrEqual(list.cards.find((e) => e.key === c.data.key)!.qty);
    }
    expect(drawHand({ name: "x", cards: list.cards.slice(0, 1).map((c) => ({ ...c, qty: 2 })) }, index)).toHaveLength(2);
  });
});

describe("links", () => {
  it("keeps the way back, only within this site", () => {
    expect(listHref("/")).toBe("/deck");
    const url = new URL(editHref("a-1", "/r/ABCD?x=1&y=2"), "http://x");
    expect(url.searchParams.get("back")).toBe("/r/ABCD?x=1&y=2");
    expect([safeBack("//evil.test"), safeBack("https://evil.test"), safeBack("/\\evil"), safeBack(["/a"]), safeBack("/r/A")]).toEqual(["/", "/", "/", "/", "/r/A"]);
  });
});
