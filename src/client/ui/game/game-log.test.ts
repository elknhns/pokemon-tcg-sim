import { describe, expect, it } from "vitest";
import type { LogEntry } from "@/client/net/room-client";
import { buildScenario } from "@/client/dev/scenarios";
import type { DeckId } from "@/data/card-data";
import { applyAction, createGame, eventsFor, legalActions, viewFor, type Action, type GameState, type PlayerId, type SpecialCondition } from "@/engine";
import { mulberry } from "@/engine/simulate";
import { logTurns } from "./game-log";

/** One action's events as player `you` sees them, like the room client keeps them. */
function step(s: GameState, p: PlayerId, a: Action, you: PlayerId = 0) {
  const r = applyAction(s, p, a);
  if (!r.ok) throw new Error(r.error);
  const prev = viewFor(s, you), v = viewFor(r.state, you);
  return { s: r.state, log: eventsFor(r.events, you).map((e): LogEntry => ({ e, v, prev })) };
}

/** A whole game of random moves, and its log for player 0. */
function game(decks: [DeckId, DeckId], seed: number) {
  const rnd = mulberry(seed);
  let s = createGame({ decks, seed }).state;
  const log: LogEntry[] = [];
  for (let i = 0; i < 3000 && s.phase !== "finished"; i++) {
    const p: PlayerId = s.pending[0]?.player ?? (s.phase === "setup" ? (s.players[0].setupDone ? 1 : 0) : s.current);
    const all = legalActions(s, p).filter((a) => a.type !== "concede");
    const busy = all.filter((a) => a.type !== "endTurn" && a.type !== "retreat");
    const from = busy.length && rnd() < 0.9 ? busy : all;
    const r = step(s, p, from[Math.floor(rnd() * from.length)]);
    s = r.s;
    log.push(...r.log);
  }
  return { s, log };
}
/** The same log after a refresh: every entry has today's view. */
const refreshed = (s: GameState, log: LogEntry[]) => log.map(({ e, v }): LogEntry => ({ e, v: { ...viewFor(s, 0), version: v.version }, prev: null, replayed: true }));

describe("logTurns", () => {
  const games = ([["charizard", "gardevoir"], ["sharpedo", "dragonite"], ["dragonite", "charizard"]] as [DeckId, DeckId][]).flatMap((d) => [1, 2, 3].map((n) => game(d, n * 7919)));

  it("groups whole games by turn, each row with its own id", () => {
    for (const { s, log } of games) {
      expect(s.phase).toBe("finished");
      const turns = logTurns(log), rows = turns.flatMap((t) => t.rows);
      expect(turns.filter((t) => t.turn !== null).map((t) => t.turn)).toEqual(Array.from({ length: s.turn }, (_, i) => i + 1));
      expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
      for (const r of rows) for (const l of [r.title, ...r.lines.map((x) => x.text)]) expect(l).not.toMatch(/undefined|Pokémon kena|\bnull\b/);
    }
  });

  it("puts damage and Knock Outs under the attack that caused them", () => {
    const rows = games.flatMap((g) => logTurns(g.log).flatMap((t) => t.rows));
    const hits = rows.filter((r) => r.lines.some((l) => l.tone === "ko"));
    expect(hits.length).toBeGreaterThan(5);
    expect(hits.every((r) => r.main && r.lines.every((l) => l.tone !== "ko" || l.cards[0]))).toBe(true);
    // The Prize cards too, though the turn is over by the time they're taken.
    expect(rows.filter((r) => /mengambil \d kartu Hadiah/.test(r.title))).toEqual([]);
  });

  it("shows the opponent's drawn cards face down and yours face up", () => {
    const lines = games.flatMap(({ log }) => logTurns(log.filter((x) => x.e.t === "draw" || x.e.t === "turnStart")).flatMap((t) => t.rows));
    expect(lines.length).toBeGreaterThan(20);
    for (const r of lines) for (const c of [...(r.main === undefined ? [] : [r.main]), ...r.lines.flatMap((l) => l.cards)]) expect(c === null).toBe(r.player === 1);
  });

  it("names the cards you can see, and never a hidden one", () => {
    const lines = games.flatMap(({ log }) => logTurns(log)).flatMap((t) => t.rows).flatMap((r) => [
      ...(r.main === undefined ? [] : [{ text: r.title, cards: [r.main] }]), ...r.lines,
    ]).filter((l) => /mengambil \d+ kartu/.test(l.text));
    expect(lines.length).toBeGreaterThan(20);
    for (const l of lines) expect(l.text.includes(": ")).toBe(l.cards.some((c) => c !== null));
  });

  it("tells the same story after a refresh, when every entry only has today's board", () => {
    let hidden = 0;
    for (const { s, log } of games) {
      const tell = (l: LogEntry[]) => logTurns(l).flatMap((t) => t.rows);
      const before = tell(log), after = tell(refreshed(s, log));
      expect(after.map((r) => [r.id, r.player, r.lines.length])).toEqual(before.map((r) => [r.id, r.player, r.lines.length]));
      // A card that has since gone back to a deck is a secret again: face down and unnamed. No card shows as another.
      const cards = (r: (typeof before)[number]) => [r.main, r.to, ...r.lines.flatMap((l) => l.cards)];
      after.forEach((r, i) => {
        const was = cards(before[i]), gone = cards(r).filter((c, j) => c !== was[j]);
        expect(gone.every((c) => c === null)).toBe(true);
        if (gone.length) hidden++;
        else expect(r).toEqual(before[i]);
      });
    }
    expect(hidden).toBeGreaterThan(0);
  });

  it("keeps what happens between turns apart from the attack before it, in Indonesian", () => {
    const s = buildScenario("checkup", 1);
    s.players[0].active!.conditions = ["Poisoned", "Paralyzed"] as SpecialCondition[];
    s.players[1].active!.conditions = [];
    const rows = logTurns(step(s, 0, { type: "endTurn" }).log).flatMap((t) => t.rows);
    expect(rows[0]).toMatchObject({ note: "Di antara giliran", title: expect.stringContaining("kena 10 damage") });
    expect(rows.find((r) => r.title.includes("pulih dari"))!.title).toContain("Lumpuh");
  });
});
