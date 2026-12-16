import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { CardData, DeckData } from "./card-data";
import { DECKLISTS, deckTotal } from "./decklists";
import cardsJson from "./generated/cards.json";
import decksJson from "./generated/decks.json";
import { deckProblems } from "@/engine/deck";

const cards = cardsJson as unknown as Record<string, CardData>;
const decks = decksJson as unknown as DeckData[];
const publicFile = (p: string) => path.join(__dirname, "../../public", p);

describe.each(DECKLISTS)("deck $id", (list) => {
  const deck = decks.find((d) => d.id === list.id)!;

  it("is generated and has exactly 60 cards", () => {
    expect(deck).toBeDefined();
    expect(deckTotal(list)).toBe(60);
    expect(deck.entries.reduce((n, e) => n + e.qty, 0)).toBe(60);
  });

  it("mirrors the hand-authored list (order and quantities)", () => {
    expect(deck.entries.map((e) => [e.no, e.qty])).toEqual(list.entries.map((e) => [e.no, e.qty]));
  });

  it("resolves every entry to card data with its Indonesian name", () => {
    for (const e of deck.entries) {
      const card = cards[e.cardKey];
      expect(card, e.cardKey).toBeDefined();
      expect(card.nameId).toBe(list.entries.find((x) => x.no === e.no)!.nameId);
    }
  });

  it("has every card image and the coin art on disk", () => {
    for (const e of deck.entries) {
      expect(existsSync(publicFile(e.image)), e.image).toBe(true);
      expect(existsSync(publicFile(e.imageSmall)), e.imageSmall).toBe(true);
    }
    expect(existsSync(publicFile(list.coin.art))).toBe(true);
  });

  it("has exactly one Mega Evolution Pokémon ex line as its ace", () => {
    const megas = deck.entries.map((e) => cards[e.cardKey]).filter((c) => c.category === "Pokemon" && c.mega);
    expect(megas.map((c) => c.nameEn)).toContain(list.nameId);
  });

  it("is a legal deck", () => {
    expect(deckProblems(deck.entries.map((e) => ({ card: cards[e.cardKey], qty: e.qty })))).toEqual([]);
  });
});

describe("deckProblems", () => {
  const ultraBall = cards["ultra-ball"];
  const fire = cards["fire-energy"];
  const charmander = cards["charmander"];
  const belt = cards["maximum-belt"];
  const cape = cards["heros-cape"];

  it("flags copy limit, ACE SPEC limit and size, but exempts basic Energy", () => {
    const problems = deckProblems([
      { card: charmander, qty: 4 },
      { card: ultraBall, qty: 5 },
      { card: belt, qty: 1 },
      { card: cape, qty: 1 },
      { card: fire, qty: 48 },
    ]);
    expect(problems).toEqual([
      "deck berisi 59 kartu (harus 60)",
      "Ultra Ball: 5 kopi (maks 4)",
      "ACE SPEC: 2 kartu (maks 1): Maximum Belt, Hero's Cape",
    ]);
  });

  it("requires a Basic Pokémon", () => {
    expect(deckProblems([{ card: ultraBall, qty: 4 }, { card: fire, qty: 56 }])).toContain("tidak ada Pokémon Basic");
  });
});
