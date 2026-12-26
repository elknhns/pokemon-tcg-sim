import { describe, expect, it } from "vitest";
import { BACK_H, BACK_W } from "@/engine/deck";
import { handleAccount, MemoryAccountStore } from "./accounts";
import { BACK_BYTES, jpegSize, MAX_BACKS } from "./card-backs";

/** The start of a JPEG of this size: an APP0 block, then the frame header. */
const jpeg = (w = BACK_W, h = BACK_H, pad = 0) => new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 0xff, 0xc0, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, ...new Uint8Array(pad), 0xff, 0xd9,
]);
const text = (b: Uint8Array) => Buffer.from(b).toString("base64");

function client(store = new MemoryAccountStore()) {
  let cookie = "";
  return async (method: string, path: string, body?: unknown) => {
    const res = (await handleAccount(new Request(`http://localhost:3010${path}`, {
      method, headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined,
    }), { store, now: 1 }))!;
    cookie = res.headers.get("Set-Cookie")?.split(";")[0] ?? cookie;
    return res;
  };
}
type Answer = { id: string; backs: string[]; error?: string };

describe("uploaded card backs", () => {
  it("reads a JPEG's size, and nothing else", () => {
    expect(jpegSize(jpeg(504, 704))).toEqual({ w: 504, h: 704 });
    expect(jpegSize(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeNull();
    expect(jpegSize(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 0, 0, 0, 0, 0, 0, 0]))).toBeNull();
    expect(jpegSize(new Uint8Array([0xff, 0xd8]))).toBeNull();
  });

  it("stores a picture for a signed-in player and shows it to anyone", async () => {
    const store = new MemoryAccountStore();
    const a = client(store), guest = client(store);
    expect((await guest("POST", "/api/backs", { image: text(jpeg()) })).status).toBe(401);
    await a("POST", "/api/auth/register", { username: "sabrina", password: "alakazam1" });
    const { id, backs } = (await (await a("POST", "/api/backs", { image: text(jpeg()) })).json()) as Answer;
    expect(id).toMatch(/^u-[0-9a-f]{32}$/);
    expect(backs).toEqual([id]);
    const seen = await guest("GET", `/api/backs/${id}`);
    expect(seen.status).toBe(200);
    expect(seen.headers.get("Content-Type")).toBe("image/jpeg");
    expect(seen.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(new Uint8Array(await seen.arrayBuffer())).toEqual(jpeg());
    expect((await guest("GET", "/api/backs")).status).toBe(401);
  });

  it("refuses anything that isn't a JPEG of a card back's size, or is too big", async () => {
    const a = client();
    await a("POST", "/api/auth/register", { username: "koga", password: "weezing12" });
    for (const image of [undefined, 5, "", "%%%", text(new TextEncoder().encode("<html>")), text(jpeg(5000, 7000)), text(jpeg(BACK_W, BACK_H, BACK_BYTES))]) {
      expect((await a("POST", "/api/backs", { image })).status).toBe(400);
    }
    expect(await (await a("GET", "/api/backs")).json()).toEqual({ backs: [] });
  });

  it("keeps up to the limit, and lets only the owner delete", async () => {
    const store = new MemoryAccountStore();
    const a = client(store), b = client(store);
    await a("POST", "/api/auth/register", { username: "blaine", password: "magmar123" });
    await b("POST", "/api/auth/register", { username: "surge", password: "raichu123" });
    let last = { id: "", backs: [] as string[] };
    for (let i = 0; i < MAX_BACKS; i++) last = (await (await a("POST", "/api/backs", { image: text(jpeg()) })).json()) as Answer;
    expect(last.backs).toHaveLength(MAX_BACKS);
    expect((await a("POST", "/api/backs", { image: text(jpeg()) })).status).toBe(400);
    expect((await b("DELETE", `/api/backs/${last.id}`)).status).toBe(200);
    expect((await b("GET", `/api/backs/${last.id}`)).status).toBe(200); // still there
    expect(((await (await a("DELETE", `/api/backs/${last.id}`)).json()) as Answer).backs).toHaveLength(MAX_BACKS - 1);
    expect((await b("GET", `/api/backs/${last.id}`)).status).toBe(404);
  });

  it("counts reports from anyone, only of pictures that exist, until the picture is gone", async () => {
    const store = new MemoryAccountStore();
    const a = client(store), guest = client(store);
    await a("POST", "/api/auth/register", { username: "janine", password: "ariados12" });
    const { id } = (await (await a("POST", "/api/backs", { image: text(jpeg()) })).json()) as Answer;
    for (const x of [id, id, `u-${"0".repeat(32)}`]) expect((await guest("POST", `/api/backs/${x}/report`)).status).toBe(200);
    expect([...store.backReports]).toEqual([[id, 2]]);
    expect((await guest("GET", `/api/backs/${id}`)).status).toBe(200); // reporting alone takes nothing down
    expect((await guest("POST", "/api/backs/night/report")).status).toBe(404);
    await a("DELETE", `/api/backs/${id}`);
    expect(store.backReports.size).toBe(0);
  });

  it("syncs a deck's card back, dropping one it doesn't know", async () => {
    const a = client();
    await a("POST", "/api/auth/register", { username: "erika", password: "tangela12" });
    const up = `u-${"0a".repeat(16)}`;
    const deck = (id: string, back: string) => ({ id, updatedAt: 1, name: id, cards: [{ key: "pikachu", qty: 4 }], back });
    const { decks } = (await (await a("POST", "/api/decks", { decks: [deck("a", "night"), deck("b", up), deck("c", 'x") url(//evil')] })).json()) as { decks: { id: string; back?: string }[] };
    expect(Object.fromEntries(decks.map((d) => [d.id, d.back]))).toEqual({ a: "night", b: up, c: undefined });
  });
});
