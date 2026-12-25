import { describe, expect, it } from "vitest";
import type { Action, GameState } from "@/engine";
import { cardOf } from "@/engine/core";
import { foeMove, FOE, openTutorial, playTutorial, PRIZES, STEPS, tutorialLegal, YOU, yourMove, type Spot } from "./script";

const apply = (s: GameState, p: 0 | 1, a: Action) => {
  const r = playTutorial(s, p, a);
  if (!r.ok) throw new Error(`${a.type}: ${r.error}`);
  return r.state;
};

/** The whole lesson; `pick` chooses among what each step allows. `seen` gets the board as each step opens. */
function playThrough(pick: (legal: Action[], n: number) => Action, seen: (i: number, s: GameState) => void = () => {}) {
  let { state: s } = openTutorial(), n = 0;
  STEPS.forEach((step, i) => {
    if (step.kind === "foe") {
      while (!yourMove(s)) { if (n++ > 500) throw new Error("stuck"); s = apply(s, FOE, foeMove(s)); }
      return;
    }
    seen(i, s);
    if (step.kind === "read") return;
    for (let done = false; !done || (s.pending.length > 0 && s.pending[0].player === YOU);) {
      if (n++ > 500) throw new Error(`stuck at ${step.title}`);
      const setup = s.phase === "setup";
      const [active, ...bench] = s.players[YOU].hand.filter((u) => s.cards[u].key === "carvanha");
      const a: Action = setup ? { type: "setup", active, bench } : pick(tutorialLegal(step, s), n);
      if (!a) throw new Error(`nothing to do at ${step.title}`);
      if (a.type !== "resolvePrompt" && (step.ends?.(a) ?? true)) done = true;
      s = apply(s, YOU, a);
    }
  });
  return s;
}

describe("tutorial", () => {
  it("is won with the last Prize, whatever you pick among the moves it opens", () => {
    for (let salt = 0; salt < 60; salt++) {
      const end = playThrough((legal, n) => legal[(n * 7919 + salt * 104729) % legal.length]);
      expect(end).toMatchObject({ phase: "finished", winner: YOU, winReason: "prizes" });
    }
  });

  it("says what is true on the board", () => {
    const at = new Map<string, GameState>();
    playThrough((legal) => legal[0], (i, s) => at.set((STEPS[i] as { title: string }).title, s));
    const foe = (t: string) => at.get(t)!.players[FOE], me = (t: string) => at.get(t)!.players[YOU];
    expect(me("Tujuanmu: habiskan Hadiah").prizes).toHaveLength(PRIZES);
    expect(at.get("Tujuanmu: habiskan Hadiah")).toMatchObject({ turn: 1, current: FOE });
    expect(foe("Evolusikan").active!.damage).toBe(60); // 30, doubled
    expect(me("Satu Hadiah untukmu").prizes).toHaveLength(PRIZES - 1);
    const last = at.get("Ambil Hadiah terakhir")!;
    expect(cardOf(last, foe("Ambil Hadiah terakhir").active!.stack.at(-1)!).key).toBe("kirlia");
  });

  it("points at cards that are in your hand", () => {
    playThrough((legal) => legal[0], (i, s) => {
      const from = (STEPS[i] as { from?: Spot }).from;
      if (typeof from === "object") expect(s.players[YOU].hand.map((u) => s.cards[u].key)).toContain(from.hand);
    });
  });

  it("opens only what the step teaches", () => {
    const setup = openTutorial().state;
    expect(tutorialLegal(STEPS[0], setup).every((a) => a.type === "setup")).toBe(true);
    playThrough((legal) => {
      expect(legal.some((a) => a.type === "concede" || a.type === "endTurn" || a.type === "retreat")).toBe(false);
      return legal[0];
    });
  });
});
