import { describe, expect, it } from "vitest";
import { handleAccount, hashPassword, LOGIN_MAX_FAILURES, LOGIN_WINDOW_MS, MemoryAccountStore, SESSION_COOKIE, SESSION_MS, verifyPassword, type AccountEnv } from "./accounts";

const BASE = "http://localhost:3010";
let now = 1_000_000;

function client(store = new MemoryAccountStore()) {
  let cookie = "";
  const env = (): AccountEnv => ({ store, now });
  const call = async (method: string, path: string, body?: unknown) => {
    const res = (await handleAccount(new Request(BASE + path, {
      method,
      headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }), env()))!;
    const set = res.headers.get("Set-Cookie");
    if (set) cookie = set.split(";")[0].endsWith("=") ? "" : set.split(";")[0];
    return { status: res.status, body: (await res.json()) as Record<string, unknown>, setCookie: set };
  };
  return { call, store, cookie: () => cookie };
}

describe("passwords", () => {
  it("hashes with a salt and verifies only the right password", async () => {
    const a = await hashPassword("rahasia123", 1000);
    const b = await hashPassword("rahasia123", 1000);
    expect(a).not.toBe(b);
    expect(a.startsWith("pbkdf2$1000$")).toBe(true);
    expect(await verifyPassword("rahasia123", a)).toBe(true);
    expect(await verifyPassword("rahasia124", a)).toBe(false);
    expect(await verifyPassword("x", "garbage")).toBe(false);
  });
});

describe("auth", () => {
  it("registers, keeps the session in an HttpOnly cookie, logs out", async () => {
    const c = client();
    const reg = await c.call("POST", "/api/auth/register", { username: "Ash_K", password: "pikachu123" });
    expect(reg.status).toBe(200);
    expect(reg.body.user).toEqual({ username: "Ash_K" });
    expect(reg.setCookie).toMatch(new RegExp(`^${SESSION_COOKIE}=[\\w-]{20,}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MS / 1000}$`));
    expect((await c.call("GET", "/api/auth/me")).body.user).toEqual({ username: "Ash_K" });
    // The store keeps a hash of the token, never the token itself.
    expect([...c.store.sessions.keys()][0]).not.toBe(c.cookie().split("=")[1]);
    await c.call("POST", "/api/auth/logout");
    expect(c.cookie()).toBe("");
    expect((await c.call("GET", "/api/auth/me")).body.user).toBeNull();
    expect(c.store.sessions.size).toBe(0);
  });

  it("logs in case-insensitively and refuses wrong passwords and taken names", async () => {
    const store = new MemoryAccountStore();
    await client(store).call("POST", "/api/auth/register", { username: "Misty", password: "starmie99" });
    expect((await client(store).call("POST", "/api/auth/register", { username: "misty", password: "whatever99" })).status).toBe(409);
    expect((await client(store).call("POST", "/api/auth/login", { username: "MISTY", password: "nope-nope" })).status).toBe(401);
    expect((await client(store).call("POST", "/api/auth/login", { username: "ghost", password: "starmie99" })).status).toBe(401);
    const ok = await client(store).call("POST", "/api/auth/login", { username: "MISTY", password: "starmie99" });
    expect(ok.status).toBe(200);
    expect(ok.body.user).toEqual({ username: "Misty" });
  });

  it("validates names and passwords, and wants JSON", async () => {
    const c = client();
    expect((await c.call("POST", "/api/auth/register", { username: "a b", password: "pikachu123" })).status).toBe(400);
    expect((await c.call("POST", "/api/auth/register", { username: "brock", password: "short" })).status).toBe(400);
    const form = await handleAccount(new Request(BASE + "/api/auth/register", { method: "POST", body: "username=brock&password=pikachu123" }), { store: c.store, now });
    expect(form!.status).toBe(400);
    expect(await handleAccount(new Request(BASE + "/parties/room/X"), { store: c.store, now })).toBeNull();
  });

  it("locks a username after too many wrong passwords, until the window passes", async () => {
    const store = new MemoryAccountStore();
    await client(store).call("POST", "/api/auth/register", { username: "brock", password: "onix12345" });
    for (let i = 0; i < LOGIN_MAX_FAILURES; i++) {
      expect((await client(store).call("POST", "/api/auth/login", { username: "brock", password: "wrong-pass" })).status).toBe(401);
    }
    // Even the right password is refused while locked; another name isn't affected.
    expect((await client(store).call("POST", "/api/auth/login", { username: "brock", password: "onix12345" })).status).toBe(429);
    expect((await client(store).call("POST", "/api/auth/login", { username: "ghost", password: "x" })).status).toBe(401);
    now += LOGIN_WINDOW_MS;
    expect((await client(store).call("POST", "/api/auth/login", { username: "BROCK", password: "onix12345" })).status).toBe(200);
    expect(store.failures.has("brock")).toBe(false);
  });

  it("expires sessions", async () => {
    const c = client();
    await c.call("POST", "/api/auth/register", { username: "gary", password: "eevee1234" });
    now += SESSION_MS;
    expect((await c.call("GET", "/api/auth/me")).body.user).toBeNull();
  });
});

describe("decks", () => {
  const deck = (id: string, updatedAt: number, name = id) => ({ id, updatedAt, name, cards: [{ key: "pikachu", qty: 4 }] });

  it("needs a session", async () => {
    expect((await client().call("GET", "/api/decks")).status).toBe(401);
  });

  it("merges per deck: the newer record of each id wins, deletions included", async () => {
    const store = new MemoryAccountStore();
    const a = client(store);
    await a.call("POST", "/api/auth/register", { username: "dawn", password: "piplup123" });
    const b = client(store);
    await b.call("POST", "/api/auth/login", { username: "dawn", password: "piplup123" });

    await a.call("POST", "/api/decks", { decks: [deck("d1", 10), deck("d2", 10)] });
    // Device B: renamed d1 later, deleted d2 later, but has an older copy of nothing else.
    const merged = await b.call("POST", "/api/decks", { decks: [deck("d1", 20, "Baru"), { id: "d2", updatedAt: 20, deleted: true }] });
    // Device A, still holding the old d1: its stale copy doesn't win.
    const again = await a.call("POST", "/api/decks", { decks: [deck("d1", 10, "Lama"), deck("d3", 30)] });
    const byId = Object.fromEntries((again.body.decks as { id: string; name: string; deleted?: true }[]).map((d) => [d.id, d]));
    expect(byId.d1.name).toBe("Baru");
    expect(byId.d2.deleted).toBe(true);
    expect(byId.d3.name).toBe("d3");
    expect((merged.body.decks as unknown[]).length).toBe(2);
  });

  it("keeps a deck's cover card and coin, dropping a cover that isn't in it or an unknown coin", async () => {
    const c = client();
    await c.call("POST", "/api/auth/register", { username: "serena", password: "fennekin1" });
    await c.call("POST", "/api/decks", { decks: [
      { ...deck("a", 1), cover: "pikachu", coin: "star" },
      { ...deck("b", 1), cover: "raichu", coin: "moon" },
    ] });
    const byId = Object.fromEntries(((await c.call("GET", "/api/decks")).body.decks as { id: string }[]).map((d) => [d.id, d]));
    expect(byId.a).toMatchObject({ cover: "pikachu", coin: "star" });
    expect(byId.b).not.toHaveProperty("cover");
    expect(byId.b).not.toHaveProperty("coin");
  });

  it("keeps a favourite, and drops the mark when the newer record has none", async () => {
    const c = client();
    await c.call("POST", "/api/auth/register", { username: "lillie", password: "clefairy1" });
    const first = await c.call("POST", "/api/decks", { decks: [{ ...deck("a", 1), fav: true }, { ...deck("b", 1), fav: "yes" }] });
    const byId = Object.fromEntries((first.body.decks as { id: string }[]).map((d) => [d.id, d]));
    expect(byId.a).toMatchObject({ fav: true });
    expect(byId.b).not.toHaveProperty("fav");
    const later = await c.call("POST", "/api/decks", { decks: [deck("a", 2)] });
    expect((later.body.decks as { id: string }[]).find((d) => d.id === "a")).not.toHaveProperty("fav");
  });

  it("rejects malformed decks without storing any", async () => {
    const c = client();
    await c.call("POST", "/api/auth/register", { username: "iris", password: "axew12345" });
    const bad = await c.call("POST", "/api/decks", { decks: [deck("ok", 1), { id: "x y", updatedAt: 1, name: "n", cards: [] }] });
    expect(bad.status).toBe(400);
    expect((await c.call("GET", "/api/decks")).body.decks).toEqual([]);
  });
});
