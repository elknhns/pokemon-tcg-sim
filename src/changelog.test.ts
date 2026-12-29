import { describe, expect, it } from "vitest";
import { version as packageVersion } from "../package.json";
import { releaseDate, RELEASES, since, VERSION } from "./changelog";

const num = (v: string) => v.split(".").reduce((n, x) => n * 1000 + Number(x), 0);

describe("changelog", () => {
  it("runs from the newest version down, and package.json has the newest", () => {
    expect(packageVersion).toBe(VERSION);
    RELEASES.forEach((r, i) => {
      expect(r.version).toMatch(/^\d+\.\d+\.\d+$/);
      expect(releaseDate(r)).toMatch(/^\d+ [A-Z][a-z]+ 20\d\d$/);
      expect([...(r.added ?? []), ...(r.better ?? []), ...(r.fixed ?? [])].length).toBeGreaterThan(0);
      const older = RELEASES[i + 1];
      if (older) {
        expect(num(r.version)).toBeGreaterThan(num(older.version));
        expect(r.date >= older.date).toBe(true);
      }
    });
  });

  it("knows what someone has missed", () => {
    expect(since(VERSION)).toEqual([]);
    expect(since(null)).toEqual([RELEASES[0]]);
    expect(since(RELEASES[2].version)).toEqual(RELEASES.slice(0, 2));
    expect(since("9.9.9")).toEqual([]);
  });
});
