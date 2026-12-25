import { describe, expect, it } from "vitest";
import { META_DECKS, metaList } from "@/data/meta-decks";
import { handleAccount, MemoryAccountStore } from "./accounts";
import type { MatchSummary } from "./replay";
import { deckLines, metaOf, tally, type StatRow, type StatSeat } from "./stats";

const off = (deck: StatSeat["deck"]): StatSeat => ({ deck, name: null, meta: null, cover: null });
const own = (name: string, meta: string | null = ""): StatSeat => ({ deck: "charizard", name, meta, cover: "c.png" });
const row = (a: StatSeat, b: StatSeat, winner: StatRow["winner"], n = 1, seat: StatRow["seat"] = null): StatRow => ({ seats: [a, b], winner, seat, n });

describe("deck statistics", () => {
  it("counts everyone's games from both sides", () => {
    const s = tally([row(off("charizard"), off("sharpedo"), 0, 3), row(off("sharpedo"), off("charizard"), 0), row(off("charizard"), off("sharpedo"), "draw")]);
    expect(s.games).toBe(5);
    const [c, sh] = deckLines(s, { min: 1, mirrors: false });
    expect(c).toMatchObject({ deck: "official:charizard", won: 3, lost: 1, drawn: 1, rate: 0.75 });
    expect(sh).toMatchObject({ deck: "official:sharpedo", won: 1, lost: 3, drawn: 1, rate: 0.25 });
  });

  it("counts a player's games from their seat only, their own decks by name, the opponent's never", () => {
    const s = tally([row(own("Punyaku"), own("Rahasia"), 1, 2, 1), row(own("Punyaku"), own("Rahasia"), 0, 1, 0)]);
    expect(s.matchups).toEqual([
      { deck: "own:Rahasia", against: "own", won: 2, lost: 0, drawn: 0 },
      { deck: "own:Punyaku", against: "own", won: 1, lost: 0, drawn: 0 },
    ]);
  });

  it("everyone's numbers never name a player's deck", () => {
    expect(JSON.stringify(tally([row(own("Nama asli saya"), off("sharpedo"), 0)]))).not.toMatch(/Nama asli|c\.png/);
  });

  it("leaves mirrors out of the shares and puts decks with few games last", () => {
    const s = tally([row(off("charizard"), off("charizard"), 0, 50), row(off("charizard"), off("sharpedo"), 0, 6), row(off("sharpedo"), off("charizard"), 0, 5), row(off("dragonite"), off("gardevoir"), 0)]);
    const lines = deckLines(s, { min: 10, mirrors: false });
    expect(lines.map((l) => l.deck)).toEqual(["official:charizard", "official:sharpedo", "official:dragonite", "official:gardevoir"]);
    expect(lines[0]).toMatchObject({ won: 6, lost: 5 });
    expect(deckLines(s, { min: 10, mirrors: true })[0]).toMatchObject({ won: 56, lost: 55 });
  });

  it("knows a tournament deck by its cards, not its name; old games only have the name", () => {
    const d = META_DECKS[0], list = metaList(d);
    expect(metaOf({ ...list, name: "Lain", cards: [...list.cards].reverse() })).toBe(d.id);
    expect(metaOf({ ...list, cards: [{ ...list.cards[0], qty: list.cards[0].qty + 1 }, ...list.cards.slice(1)] })).toBe("");
    const deckOf = (s: StatSeat) => tally([row(s, off("sharpedo"), 0)]).matchups[0].deck;
    expect(deckOf(own("Lain", d.id))).toBe(`meta:${d.id}`);
    expect(deckOf(own(d.name, ""))).toBe("own");
    expect(deckOf(own(d.name, null))).toBe(`meta:${d.id}`);
  });
});

it("the API: everyone's without signing in, yours only signed in; no quick exits, old games or games against yourself", async () => {
  const store = new MemoryAccountStore(), now = 100 * 86_400_000;
  const reg = (await handleAccount(new Request("http://x/api/auth/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "ana_1", password: "pikachu123" }) }), { store, now }))!;
  const me = [...store.users.values()][0].id;
  const get = async (path: string, Cookie = "") => (await handleAccount(new Request(`http://x${path}`, { headers: { Cookie } }), { store, now }))!;
  const save = (id: string, users: { seat: 0 | 1; userId: string }[], patch: Partial<MatchSummary> = {}) =>
    store.saveMatch({ id, startedAt: now, finishedAt: now, turns: 8, winner: 0, reason: "prizes", seats: [{ name: "Ana", deck: "charizard" }, { name: "B", deck: "sharpedo" }], ...patch }, users, null);
  await save("mine", [{ seat: 1, userId: me }]);
  await save("guests", []);
  await save("left", [{ seat: 0, userId: me }], { turns: 1 });
  await save("old", [{ seat: 0, userId: me }], { finishedAt: 0 });
  await save("alone", [{ seat: 0, userId: me }, { seat: 1, userId: me }]);
  const all = await get("/api/stats");
  expect(await all.json()).toMatchObject({ games: 2 });
  // A shared cache in front of this once sent one browser's compression to all of them.
  expect(all.headers.get("Cache-Control")).toMatch(/^private/);
  expect((await get("/api/stats/mine")).status).toBe(401);
  // Your own numbers go back as far as your games do.
  expect(await (await get("/api/stats/mine", reg.headers.get("Set-Cookie")!.split(";")[0])).json()).toMatchObject({
    games: 2, matchups: [{ deck: "official:sharpedo", won: 0, lost: 1 }, { deck: "official:charizard", won: 1, lost: 0 }],
  });
});
