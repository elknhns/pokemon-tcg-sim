import { describe, expect, it } from "vitest";
import { buildScenario } from "@/client/dev/scenarios";
import { applyAction, eventsFor, type Action, type GameEvent, type PlayerId } from "@/engine";
import { legMs, SHUFFLE_MS, shuffleMs, timeline } from "./flights";

const events = (scenario: string, action: (hand: string[]) => Action, you: PlayerId) => {
  const s = buildScenario(scenario, 1);
  const r = applyAction(s, 0, action(s.players[0].hand));
  if (!r.ok) throw new Error(r.error);
  return eventsFor(r.events, you);
};
const find = (ev: GameEvent[], p: PlayerId, t: "move" | "shuffle" | "draw") =>
  ev.findIndex((e) => e.t === t && "player" in e && e.player === p && (e.t !== "move" || (e.from === "hand" && e.to.startsWith("deck"))));

describe("timeline", () => {
  it("Judge: each player's hand goes in, then their deck is shuffled, then they draw, from either seat", () => {
    for (const you of [0, 1] as PlayerId[]) {
      const ev = events("judge", (hand) => ({ type: "playTrainer", card: hand[0] }), you);
      const { at } = timeline(ev);
      for (const [p, cards] of [[0, 3], [1, 5]] as [PlayerId, number][]) {
        const into = find(ev, p, "move"), riffle = find(ev, p, "shuffle"), draw = find(ev, p, "draw");
        expect(Math.min(into, riffle, draw)).toBeGreaterThanOrEqual(0);
        expect(at[into]).toBe(0); // side by side, not one player after the other
        expect(at[riffle]).toBe(at[into] + legMs(cards));
        expect(at[draw]).toBe(at[riffle] + SHUFFLE_MS);
      }
    }
  });

  it("a new turn's draw waits for the turn banner, and a shuffle with nothing going in holds nothing up", () => {
    const ev: GameEvent[] = [{ t: "shuffle", player: 0 }, { t: "draw", player: 0, cards: ["a"] } as GameEvent, { t: "turnStart", player: 1 } as GameEvent, { t: "draw", player: 1, cards: ["b"] } as GameEvent];
    expect(timeline(ev, 900).at).toEqual([0, 0, 900, 900]);
  });
});

describe("shuffleMs", () => {
  it("lasts until the riffle is through and the cards dealt after it have landed", () => {
    for (const you of [0, 1] as PlayerId[]) {
      const ev = events("judge", (hand) => ({ type: "playTrainer", card: hand[0] }), you);
      const { at } = timeline(ev);
      const starts = ([0, 1] as PlayerId[]).map((p) => at[find(ev, p, "shuffle")]) as [number, number];
      // Player 1's five cards go in last; then four come out.
      expect(shuffleMs(ev, starts)).toBe(legMs(5) + SHUFFLE_MS + legMs(4));
    }
  });
  it("counts only the riffle when nothing is dealt, and nothing without a shuffle", () => {
    const ev = [{ t: "draw", player: 0, cards: ["a"] }, { t: "shuffle", player: 0 }] as GameEvent[];
    expect(shuffleMs(ev, [200, null])).toBe(200 + SHUFFLE_MS);
    expect(shuffleMs([], [null, null])).toBe(0);
  });
});
