import { describe, expect, it, vi } from "vitest";
import * as engine from "@/engine";
import { playRandomGame } from "@/engine/simulate";
import { BUG_MAX, BUGS_PER_HOUR, cleanReport, fileReport, fingerprint, handleReport, MemoryReportStore, publicPath, REPORT_MAX, REPORTS_PER_HOUR, type Report } from "./reports";
import { handleMessage, newRoom } from "./room";

const post = (body: unknown, type = "application/json") =>
  new Request("https://x/api/report", { method: "POST", headers: { "Content-Type": type }, body: typeof body === "string" ? body : JSON.stringify(body) });
const unzip = async (b: ArrayBuffer) => JSON.parse(await new Response(new Response(b).body!.pipeThrough(new DecompressionStream("gzip"))).text()) as Report;

describe("problem reports", () => {
  it("counts the same problem once per build, whatever ids are in it", async () => {
    const store = new MemoryReportStore();
    for (const n of [12, 57]) await handleReport(post({ kind: "crash", message: `No card ${n}`, build: "a1" }), store, 1000 + n);
    await handleReport(post({ kind: "crash", message: "No card 3", build: "b2" }), store, 2000);
    expect(store.rows.map((r) => [r.build, r.count, r.lastAt])).toEqual([["a1", 2, 1057], ["b2", 1, 2000]]);
  });

  it("says nothing about who: no room code, no deck name, no extra fields", async () => {
    const { state } = playRandomGame({ decks: ["charizard", "sharpedo"], seed: 5, maxActions: 30 });
    state.players[0].deckName = "Deck Rahasia";
    const store = new MemoryReportStore();
    const shown = engine.viewFor(state, 0);
    expect(JSON.stringify(shown)).toContain("Deck Rahasia");
    await handleReport(post({ kind: "page", message: "boom", path: "/r/ABC123?x=1", state, shown, username: "ana", token: "t0k" }), store, 1);
    const kept = await unzip(store.rows[0].sample);
    expect(kept.path).toBe("/r/…");
    expect(kept.state!.players[0].hand).toEqual(state.players[0].hand);
    expect(JSON.stringify(kept)).not.toMatch(/Rahasia|ABC123|ana"|t0k/);
    expect(publicPath("/latihan")).toBe("/latihan");
  });

  it("ignores what isn't a report, and stops a flood", async () => {
    const store = new MemoryReportStore();
    const bad = [post("{"), post("null"), post({ kind: "other", message: "x" }), post({ kind: "page" }), post({ kind: "page", message: "x" }, "text/plain"),
      post({ kind: "page", message: "x", stack: "y".repeat(REPORT_MAX) }), new Request("https://x/api/report")];
    for (const r of bad) expect((await handleReport(r, store, 1)).status).toBe(204);
    expect(store.rows).toEqual([]);
    const name = (i: number) => String.fromCharCode(97 + (i % 26), 97 + Math.floor(i / 26));
    for (let i = 0; i < REPORTS_PER_HOUR + 20; i++) await fileReport(store, { kind: "page", message: name(i) }, "a", 10);
    expect(store.rows).toHaveLength(REPORTS_PER_HOUR);
    await fileReport(store, { kind: "page", message: "later" }, "a", 10 + 2 * 60 * 60_000);
    expect(store.rows).toHaveLength(REPORTS_PER_HOUR + 1);
  });

  it("tells the player whether what they wrote arrived, apart from the automatic ones", async () => {
    const store = new MemoryReportStore();
    const bug = (message: string) => handleReport(post({ kind: "bug", message, path: "/r/ABC123", version: "1.0.0", build: "a", username: "ana" }), store, 10);
    for (let i = 0; i < REPORTS_PER_HOUR; i++) await fileReport(store, { kind: "page", message: "x".repeat(i + 1) }, "a", 10);
    expect((await bug("Kartu 1 hilang\ndi giliran 2")).status).toBe(200);
    // A second tap is the same report; other words, numbers included, are another.
    expect((await bug("Kartu 1 hilang\ndi giliran 2")).status).toBe(200);
    expect((await bug("Kartu 2 hilang\ndi giliran 2")).status).toBe(200);
    const bugs = () => store.rows.filter((r) => r.kind === "bug");
    expect(bugs().map((r) => r.count)).toEqual([2, 1]);
    const kept = await unzip(bugs()[0].sample);
    expect(kept).toEqual({ kind: "bug", message: "Kartu 1 hilang\ndi giliran 2", version: "1.0.0", path: "/r/…" });
    expect((await bug("  \n ")).status).toBe(204);
    await bug("y".repeat(BUG_MAX + 50));
    expect(bugs()[2].message).toHaveLength(BUG_MAX);
    for (let i = 3; i < BUGS_PER_HOUR; i++) expect((await bug(`n${i}`)).status).toBe(200);
    expect((await bug("satu lagi")).status).toBe(429);
  });

  it("keeps escape codes out of the terminal, and two cards that crash alike apart", () => {
    expect(cleanReport({ kind: "page", message: "a\u001b[31mb" })!.message).toBe("a [31mb");
    const { state } = playRandomGame({ decks: ["charizard", "sharpedo"], seed: 5, maxActions: 30 });
    const [a, b] = Object.keys(state.cards).filter((u, i, all) => i === 0 || state.cards[u].key !== state.cards[all[0]].key);
    const of = (card: string) => fingerprint({ kind: "crash", message: "x is undefined", state, action: { type: "playTrainer", card } as engine.Action });
    expect(of(a)).not.toBe(of(b));
  });
});

describe("a room reports what the engine gets wrong", () => {
  const start = () => {
    let n = 0;
    const env = { now: 1, newToken: () => `t${n++}`, newSeed: () => 42 };
    const r = newRoom("ABCDEF", 1);
    for (const name of ["A", "B"]) handleMessage(r, null, { t: "hello", name }, env);
    for (const p of [0, 1] as const) handleMessage(r, p, { t: "pickDeck", deck: "charizard" }, env);
    for (const p of [0, 1] as const) handleMessage(r, p, { t: "ready", ready: true }, env);
    const who = r.game!.pending[0].player;
    const action = engine.legalActions(r.game!, who).find((a) => a.type !== "concede")!;
    return { r, who, act: (a: unknown) => handleMessage(r, who, { t: "action", seq: 1, action: a }, env), action };
  };

  it("a crash: the player hears about it, the game stays as it was", () => {
    const { r, who, act, action } = start();
    const before = r.game;
    const spy = vi.spyOn(engine, "applyAction").mockImplementation(() => { throw new TypeError("script broke"); });
    const res = act(action);
    spy.mockRestore();
    expect(res.fault).toMatchObject({ kind: "crash", message: "TypeError: script broke", player: who, action });
    expect(res.fault!.state).toBe(before);
    expect(res.out[0].msg).toMatchObject({ t: "error", seq: 1 });
    expect(r.game).toBe(before);
    expect(act(action).fault).toBeUndefined();
  });

  it("an offered action turned down, but not one that never was on offer", () => {
    const { act, action } = start();
    expect(act({ type: "endTurn" }).fault).toBeUndefined();
    const spy = vi.spyOn(engine, "applyAction").mockReturnValue({ ok: false, error: "Tidak bisa" });
    // Fields in another order are still the same action.
    const res = act(Object.fromEntries(Object.entries(action).reverse()));
    spy.mockRestore();
    expect(res.fault).toMatchObject({ kind: "refused", message: "Tidak bisa" });
  });
});
