import { describe, expect, it } from "vitest";
import { held, twos } from "./twos";

describe("twos", () => {
  it("shows 12 poses a second and ends where the move ends", () => {
    const seen = new Set(Array.from({ length: 1000 }, (_, i) => held(i / 1000, 0.5)));
    expect(seen.size).toBe(6);
    expect(held(1, 0.5)).toBe(1);
  });
  it("counts poses over the whole move, whatever parts it has", () => {
    const { ease } = twos({ duration: 1, times: [0, 0.25, 1], ease: "linear" });
    const poses = (f: (p: number) => number) => new Set(Array.from({ length: 1000 }, (_, i) => f(i / 1000))).size;
    expect(ease.map(poses)).toEqual([3, 9]);
  });
});
