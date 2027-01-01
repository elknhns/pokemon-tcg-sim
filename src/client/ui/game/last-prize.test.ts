import { describe, expect, it } from "vitest";
import type { LogEntry } from "@/client/net/room-client";
import { buildScenario } from "@/client/dev/scenarios";
import { applyAction, eventsFor, viewFor, type GameState, type PlayerId } from "@/engine";
import { beforePrizes, lastPrizeBatch } from "./LastPrize";

/** Machinegun Combo takes the last Prize card(s), as `you` sees it. */
function win(you: PlayerId, change: (s: GameState) => void = () => {}) {
  for (let seed = 1; seed < 40; seed++) {
    const s = buildScenario("lastprize", seed);
    change(s);
    const r = applyAction(s, 0, { type: "attack", index: 0 });
    if (!r.ok) throw new Error(r.error);
    if (r.state.phase !== "finished" || !r.events.some((e) => e.t === "coin" && e.heads)) continue;
    const prev = viewFor(s, you), v = viewFor(r.state, you);
    return { prev, v, b: lastPrizeBatch(eventsFor(r.events, you).map((e): LogEntry => ({ e, v, prev })), v.version)! };
  }
  throw new Error("no winning seed");
}

describe("the last Prize cards", () => {
  for (const you of [0, 1] as PlayerId[]) it(`lie where they were until they're taken (seat ${you})`, () => {
    const { prev, v, b } = win(you);
    expect(b).toMatchObject({ player: 0, keys: ["mega-dragonite-ex"], slots: [0] });
    const held = beforePrizes(v, b.taken, true).players[0], was = prev.players[0];
    expect([held.hand, held.handCount, held.prizeSlots, held.prizeCount]).toEqual([was.hand, was.handCount, was.prizeSlots, was.prizeCount]);
    // On their way to the centre: gone from their place, not in the hand yet.
    const shown = beforePrizes(v, b.taken, false).players[0];
    expect([shown.hand, shown.handCount, shown.prizeSlots]).toEqual([was.hand, was.handCount, []]);
  });
  it("are held back too when the opponent has no Pokémon left", () => {
    const { v, b } = win(0, (s) => { s.players[1].bench = []; });
    expect(v.players[1].active).toBeNull();
    expect(b.keys).toEqual(["mega-dragonite-ex"]);
  });
});
