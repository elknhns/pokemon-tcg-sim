import { describe, expect, it } from "vitest";
import { META_DECKS, metaList } from "@/data/meta-decks";
import { isShareId, shareId } from "./share-id";
import { handleShare, MemoryShareStore, SHARES_PER_HOUR } from "./shares";

const list = metaList(META_DECKS[0]);
const post = (store: MemoryShareStore, body: unknown, now = 1, type = "application/json") =>
  handleShare(new Request("http://localhost/api/shares", { method: "POST", headers: { "Content-Type": type }, body: JSON.stringify(body) }), store, now);
const get = (store: MemoryShareStore, id: string) => handleShare(new Request(`http://localhost/api/shares/${id}`), store, 1);
const idOf = async (r: Response) => ((await r.json()) as { id: string }).id;

describe("sharing a deck by link", () => {
  it("gives the same deck the same short id, and another deck another", async () => {
    expect(await shareId("a")).toBe(await shareId("a"));
    expect(await shareId("a")).not.toBe(await shareId("b"));
    for (let i = 0; i < 200; i++) expect(isShareId(await shareId(String(i)))).toBe(true);
    for (const x of ["", "abc", "ABCDEFGHJK", "abcdefghi1", "abcdefghjkm", null]) expect(isShareId(x)).toBe(false);
  });

  it("keeps a deck once and gives it back as it was, without anything extra", async () => {
    const store = new MemoryShareStore();
    const deck = { ...list, name: "Naga", back: "night" };
    const id = await idOf(await post(store, { list: { ...deck, id: "secret", fav: true } }));
    expect(await idOf(await post(store, { list: deck }))).toBe(id);
    expect(store.rows.size).toBe(1);
    expect(await (await get(store, id)).json()).toEqual({ list: deck });
    expect(await idOf(await post(store, { list: { ...deck, back: "gold" } }))).not.toBe(id);
  });

  it("refuses what can't be played, and what isn't a deck", async () => {
    const store = new MemoryShareStore();
    for (const x of [null, {}, { list: 5 }, { list: { ...list, cards: list.cards.slice(1) } }, { list: { name: "x", cards: [{ key: "nope", qty: 60 }] } }, { list, pad: "x".repeat(20_000) }]) {
      expect((await post(store, x)).status).toBe(400);
    }
    expect((await post(store, { list }, 1, "text/plain")).status).toBe(400);
    expect(store.rows.size).toBe(0);
    expect((await get(store, "abcdefghjk")).status).toBe(404);
    expect((await get(store, "../users")).status).toBe(404);
  });

  it("stops new decks past the hourly limit; one already shared still gets its link", async () => {
    const store = new MemoryShareStore();
    const id = await idOf(await post(store, { list }, 1));
    for (let i = store.rows.size; i < SHARES_PER_HOUR; i++) store.rows.set(String(i), { list: "{}", at: 1 });
    expect((await post(store, { list: { ...list, name: "Baru" } }, 2)).status).toBe(429);
    expect(await idOf(await post(store, { list }, 2))).toBe(id);
    expect((await post(store, { list: { ...list, name: "Baru" } }, 60 * 60_000 + 2)).status).toBe(200);
  });
});
