import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Bot, actorOf } from "@/bot/bot";
import { META_DECKS, metaList } from "@/data/meta-decks";
import * as engine from "@/engine";
import type { RoomState } from "@/server/room";
import { PracticeRoom } from "./practice-room";

const roomOf = (p: PracticeRoom) => (p as unknown as { room: RoomState }).room;
const reports = () => vi.mocked(fetch).mock.calls.filter(([url]) => url === "/api/report").map(([, init]) => JSON.parse(String(init!.body)) as { kind: string; message: string; state?: unknown });

/** A practice game (no Worker here, so the bot thinks in the page), played by you as simply as possible until `done`. */
async function play(p: PracticeRoom, done: () => boolean) {
  p.connect();
  p.send({ t: "pickDeck", deck: "sharpedo" });
  p.send({ t: "ready", ready: true });
  for (let i = 0; i < 400 && !done(); i++) {
    await vi.advanceTimersByTimeAsync(4000);
    const g = p.snapshot.game;
    if (g) p.settled(g.version);
    const a = g?.legal.find((x) => x.type !== "concede");
    if (a && roomOf(p).game && actorOf(roomOf(p).game!) === 0) p.act(g!.legal.find((x) => x.type === "endTurn") ?? a);
    await vi.advanceTimersByTimeAsync(10);
  }
}

describe("a practice game goes on when the computer fails", () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response())));
    vi.stubGlobal("Worker", undefined);
    sessionStorage.clear();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("the bot throws: it plays something legal instead, and the problem is reported with the game", async () => {
    vi.spyOn(Bot.prototype, "choose").mockImplementation(() => { throw new Error("bot broke"); });
    const p = new PracticeRoom("charizard", "easy");
    await play(p, () => (roomOf(p).game?.turn ?? 0) >= 4);
    p.disconnect();
    expect(roomOf(p).game!.turn).toBeGreaterThanOrEqual(4);
    expect(reports()).toHaveLength(1);
    expect(reports()[0]).toMatchObject({ kind: "bot", message: "Error: bot broke", player: 1 });
    expect(reports()[0].state).toBeTruthy();
  });

  it("the bot's move is turned down: it takes another", async () => {
    vi.spyOn(Bot.prototype, "choose").mockReturnValue({ type: "attack", index: 9 });
    const p = new PracticeRoom("charizard", "easy");
    await play(p, () => (roomOf(p).game?.turn ?? 0) >= 4);
    p.disconnect();
    expect(roomOf(p).game!.turn).toBeGreaterThanOrEqual(4);
  });

  it("a move of yours that breaks the engine is reported, and you can still play", async () => {
    vi.spyOn(Bot.prototype, "choose").mockImplementation((s) => engine.legalActions(s, 1).find((a) => a.type !== "concede")!);
    const p = new PracticeRoom("charizard", "easy");
    const mine = () => !!roomOf(p).game && roomOf(p).game!.phase === "playing" && actorOf(roomOf(p).game!) === 0 && !roomOf(p).game!.pending.length;
    await play(p, mine);
    const before = roomOf(p).game;
    const spy = vi.spyOn(engine, "applyAction").mockImplementation(() => { throw new Error("card broke"); });
    p.act({ type: "endTurn" });
    await vi.advanceTimersByTimeAsync(10);
    spy.mockRestore();
    expect(roomOf(p).game).toBe(before);
    expect(p.snapshot).toMatchObject({ sending: false, error: { reason: "Langkah ini gagal diproses. Coba langkah lain." } });
    expect(reports().at(-1)).toMatchObject({ kind: "crash", message: "Error: card broke", action: { type: "endTurn" } });
    p.act({ type: "endTurn" });
    await vi.advanceTimersByTimeAsync(10);
    expect(roomOf(p).game).not.toBe(before);
    p.disconnect();
  });
});

describe("trying your own deck", () => {
  afterEach(() => sessionStorage.clear());
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it("starts at once with it, and again after a rematch", async () => {
    const list = { ...metaList(META_DECKS[0]), name: "Percobaan", back: "night" };
    const p = new PracticeRoom("charizard", "easy", null, list);
    p.connect();
    expect(roomOf(p).phase).toBe("playing");
    expect(p.snapshot.room!.seats[0]).toMatchObject({ custom: { name: "Percobaan" }, back: "night" });
    const first = roomOf(p).match!.id;
    p.act({ type: "concede" });
    await flush();
    expect(roomOf(p).phase).toBe("finished");
    p.send({ t: "rematch" });
    await flush();
    expect(roomOf(p).phase).toBe("playing");
    expect(roomOf(p).match!.id).not.toBe(first);
    p.disconnect();
  });

  it("leaves the choice to you when it isn't legal", () => {
    const p = new PracticeRoom("charizard", "easy", null, { name: "Rusak", cards: [{ key: "nope", qty: 60 }] });
    p.connect();
    expect(roomOf(p).phase).toBe("lobby");
    expect(p.snapshot.room!.seats[0]!.ready).toBe(false);
    expect(p.snapshot.error?.reason).toMatch(/^Deck belum legal/);
    p.disconnect();
  });
});
