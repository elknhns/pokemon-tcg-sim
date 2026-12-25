import { describe, expect, it } from "vitest";
import { createGame, type GameState, type PlayerId } from "@/engine";
import { playRandomGame } from "@/engine/simulate";
import { handleAccount, MemoryAccountStore, redeemTicket, TICKET_MS } from "./accounts";
import { diff, packReplay, patch, replayStates, unpackReplay, type ReplayStep } from "./replay";
import { finishedMatch, handleMessage, linkAccount, newRoom, type RoomEnv } from "./room";
import { legalActions } from "@/engine";

const json = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

describe("diff and patch", () => {
  it.each([
    [{ a: 1, b: [1, 2] }, { a: 1, b: [1, 3] }],
    [{ a: 1 }, { b: 2 }],
    [{ a: [1, 2, 3] }, { a: [1] }],
    [{ a: { x: 1 } }, { a: null }],
    [{ a: null }, { a: { x: [0] } }],
    [{ a: 0 }, { a: undefined, b: 0 }],
    [{ a: [{ x: 1 }, { x: 2 }] }, { a: [{ x: 1 }, { x: 0, y: false }] }],
    [null, { a: 1 }],
  ])("turns %j into %j", (a, b) => {
    const before = json(a);
    expect(patch(a as unknown, json(diff(a, b)))).toEqual(json(b));
    expect(a).toEqual(before); // left as it was
  });

  it("finds nothing between equal values", () => expect(diff({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] })).toBeNull());

  it("follows a whole game's states", () => {
    const start = createGame({ decks: ["charizard", "gardevoir"], seed: 3 }).state;
    const end = playRandomGame({ decks: ["charizard", "gardevoir"], seed: 3 }).state;
    expect(patch(start, json(diff(start, end)))).toEqual(json(end));
  });
});

/** Two players in a room, the first signed in, play at random to the end. */
function playRoom(userId?: string) {
  let n = 0, t = 1000;
  const env = (): RoomEnv => ({ now: (t += 1000), newToken: () => `tok${n++}`, newSeed: () => 42 });
  const r = newRoom("ABCDEF", t);
  const steps: ReplayStep[] = [], states: GameState[] = [];
  const send = (seat: PlayerId | null, msg: unknown) => {
    const res = handleMessage(r, seat, msg, env());
    if (res.step) { steps.push(json(res.step)); states.push(json(r.game!)); }
  };
  send(null, { t: "hello", name: "Ana" });
  send(null, { t: "hello", name: "Budi" });
  if (userId) linkAccount(r, 0, userId);
  send(0, { t: "pickDeck", deck: "charizard" });
  send(1, { t: "pickDeck", deck: "sharpedo" });
  send(0, { t: "ready", ready: true });
  send(1, { t: "ready", ready: true });
  expect(finishedMatch(r, t)).toBeNull();
  for (let i = 0; r.phase === "playing"; i++) {
    const g = r.game!;
    const who = g.pending[0]?.player ?? (g.phase === "setup" ? (g.players[0].setupDone ? 1 : 0) : g.current);
    const legal = legalActions(g, who).filter((a) => a.type !== "concede");
    const action = i > 60 ? { type: "concede" } : legal.find((a) => a.type === "attack") ?? legal[i % legal.length];
    send(who, { t: "action", seq: i, action });
  }
  return { r, steps, states, now: t };
}

describe("match history", () => {
  it("a game's steps give back every state it went through", async () => {
    const { steps, states } = playRoom("u1");
    expect(steps[0].action).toBeNull();
    expect(steps.length).toBeGreaterThan(20);
    const back = (await new Response(unpackReplay(await packReplay({ v: 1, steps }))).json()) as { v: 1; steps: ReplayStep[] };
    expect(replayStates(back)).toEqual(states);
  });

  it("a signed-in player's game is kept with names, one between guests without", () => {
    const { r, now } = playRoom("u1");
    const done = finishedMatch(r, now)!;
    expect(done.users).toEqual([{ seat: 0, userId: "u1" }]);
    expect(done.summary).toMatchObject({ winner: r.game!.winner, turns: r.game!.turn, seats: [{ name: "Ana", deck: "charizard" }, { name: "Budi", deck: "sharpedo" }] });
    const guests = playRoom();
    const anon = finishedMatch(guests.r, guests.now)!;
    expect(anon.users).toEqual([]);
    expect(anon.summary.seats).toEqual([{ name: "", deck: "charizard" }, { name: "", deck: "sharpedo" }]);
  });

  it("is listed and shown only to those who played", async () => {
    const store = new MemoryAccountStore();
    const now = 5000;
    const person = async (username: string) => {
      const res = (await handleAccount(new Request("http://x/api/auth/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, password: "pikachu123" }) }), { store, now }))!;
      const cookie = res.headers.get("Set-Cookie")!.split(";")[0];
      return (method: string, path: string) => handleAccount(new Request(`http://x${path}`, { method, headers: { Cookie: cookie } }), { store, now }) as Promise<Response>;
    };
    const ana = await person("ana_1"), eve = await person("eve_1");
    const { ticket } = (await (await ana("POST", "/api/ticket")).json()) as { ticket: string };
    const user = await redeemTicket(store, ticket, now);
    expect(user).toBeTruthy();

    const { r, steps, now: end } = playRoom(user!);
    const done = finishedMatch(r, end)!;
    await store.saveMatch(done.summary, done.users, await packReplay({ v: 1, steps }));
    const { matches } = (await (await ana("GET", "/api/matches")).json()) as { matches: { id: string; seat: number; replay: boolean }[] };
    expect(matches).toMatchObject([{ id: done.summary.id, seat: 0, replay: true }]);
    expect(await (await ana("GET", `/api/matches/${done.summary.id}`)).json()).toMatchObject({ v: 1 });

    expect(await (await eve("GET", "/api/matches")).json()).toEqual({ matches: [] });
    expect((await eve("GET", `/api/matches/${done.summary.id}`)).status).toBe(404);
    const guest = await handleAccount(new Request(`http://x/api/matches/${done.summary.id}`), { store, now });
    expect(guest!.status).toBe(401);
  });

  it("a ticket works once, and not for long", async () => {
    const store = new MemoryAccountStore();
    const res = (await handleAccount(new Request("http://x/api/auth/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "ana_1", password: "pikachu123" }) }), { store, now: 0 }))!;
    const headers = { Cookie: res.headers.get("Set-Cookie")!.split(";")[0] };
    const make = async () => ((await (await handleAccount(new Request("http://x/api/ticket", { method: "POST", headers }), { store, now: 0 }))!.json()) as { ticket: string }).ticket;
    const a = await make(), b = await make();
    expect(await redeemTicket(store, a, 1)).toBeTruthy();
    expect(await redeemTicket(store, a, 1)).toBeNull();
    expect(await redeemTicket(store, b, TICKET_MS + 1)).toBeNull();
    expect(await redeemTicket(store, { evil: 1 }, 1)).toBeNull();
    expect((await handleAccount(new Request("http://x/api/ticket", { method: "POST" }), { store, now: 0 }))!.status).toBe(401);
  });
});
