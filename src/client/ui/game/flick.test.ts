import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flickPower, flightOf, laterHeld, makeGate, TAP_POWER } from "./flick";

/** A finger moving up at `v` px/ms for 160 ms, then held still for `rest` ms. */
const flick = (v: number, rest = 0) => {
  const up = Array.from({ length: 11 }, (_, i) => ({ x: 0, y: -v * i * 16, t: i * 16 }));
  return rest ? [...up, { ...up[10], t: 160 + rest }] : up;
};

describe("flickPower", () => {
  it("goes by how fast the coin is let go", () => {
    const p = [0.3, 1, 2, 4].map((v) => flickPower(flick(v)));
    expect(p).toEqual([...p].sort((a, b) => a - b));
    expect(p[0]).toBeLessThan(0.15);
    expect(p[3]).toBe(1);
  });
  it("is gentle when the finger stops before letting go, and a tap is in between", () => {
    expect(flickPower(flick(3, 200))).toBe(0);
    expect(flickPower([{ x: 0, y: 0, t: 0 }, { x: 2, y: 1, t: 60 }])).toBe(TAP_POWER);
  });
  it("throws harder: longer, higher, more turns", () => {
    const soft = flightOf(0), hard = flightOf(1);
    expect(hard.ms).toBeGreaterThan(soft.ms);
    expect(hard.height).toBeGreaterThan(soft.height);
    expect(hard.spins).toBeGreaterThan(soft.spins);
  });
});

describe("laterHeld", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  it("keeps the time after the gate, however long it stays shut", () => {
    const gate = makeGate(), f = vi.fn(), off = vi.fn();
    laterHeld(f, 900, { from: 700, gate });
    laterHeld(off, 900, { from: 700, gate })();
    vi.advanceTimersByTime(10_000);
    expect(f).not.toHaveBeenCalled();
    gate.open();
    gate.open();
    vi.advanceTimersByTime(199);
    expect(f).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(f).toHaveBeenCalledTimes(1);
    expect(off).not.toHaveBeenCalled();
  });
});
