import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { STEPS, tutorialLegal } from "./script";
import { TutorialRoom } from "./tutorial-room";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

/** The page's side: the board finishes showing whatever arrived, and time passes. */
async function settle(r: TutorialRoom) {
  for (let i = 0; i < 12; i++) {
    r.settled(r.snapshot.game!.version);
    await vi.advanceTimersByTimeAsync(1000);
  }
}
const hand = (r: TutorialRoom, key: string) => {
  const v = r.snapshot.game!.view;
  return v.players[0].hand!.filter((u) => v.cards[u] === key);
};

it("a step is always there to go on with, up to the win", async () => {
  const r = new TutorialRoom();
  r.connect();
  await settle(r);
  // Ready with an empty Bench: turned down with a reminder, and the board isn't left waiting for an answer.
  const [active, second] = hand(r, "carvanha");
  expect(r.act({ type: "setup", active, bench: [] })).toBe(false);
  expect(r.guide.nudge).toContain("Bangku");
  expect(r.act({ type: "setup", active, bench: [second] })).toBe(true);
  await settle(r);
  const told: number[] = [];
  for (let i = 0; i < 60 && r.snapshot.game!.view.phase !== "finished"; i++) {
    const { game } = r.snapshot, step = STEPS[r.guide.at], choosing = game!.view.pending.some((p) => p.player === 0);
    // Either the coach tells a step or an effect asks for a choice: never neither, which would leave you stuck.
    expect(r.guide.ready, `${r.guide.at}`).toBe(!choosing);
    if (r.guide.ready && told.at(-1) !== r.guide.at) told.push(r.guide.at);
    if (step.kind === "read") r.read();
    else expect(r.act(game!.legal.find((a) => a.type === "attack") ?? game!.legal[0])).toBe(true);
    await settle(r);
  }
  expect(r.snapshot.game!.view).toMatchObject({ phase: "finished", winner: 0, winReason: "prizes" });
  expect(r.snapshot.room!.phase).toBe("finished");
  expect(told).toEqual(STEPS.flatMap((s, i) => (s.kind === "foe" || i === 0 ? [] : [i])));
  r.disconnect();
});

it("nothing is open while you read, and the opponent waits for it", async () => {
  const r = new TutorialRoom();
  r.connect();
  await settle(r);
  const [active, second] = hand(r, "carvanha");
  r.act({ type: "setup", active, bench: [second] });
  await settle(r);
  const { version, legal } = r.snapshot.game!;
  expect(STEPS[r.guide.at].kind).toBe("read");
  expect(legal).toEqual([]);
  await settle(r);
  expect(r.snapshot.game!.version).toBe(version);
  r.read();
  r.read(); // a double tap on the next one
  expect(tutorialLegal(STEPS[r.guide.at], (r as unknown as { game: Parameters<typeof tutorialLegal>[1] }).game)).toEqual([]);
  r.disconnect();
});
