import { beforeEach, expect, it, vi } from "vitest";

const pic = (n: number) => `u-${String(n).padStart(32, "0")}`;
beforeEach(() => { localStorage.clear(); vi.resetModules(); });

it("hides an opponent's uploaded back when you hide them all or reported it, never your own or a built-in one", async () => {
  const { shownBack } = await import("./card-backs");
  expect(shownBack(pic(1), false, false, [])).toBe(pic(1));
  expect(shownBack(pic(1), false, true, [])).toBeUndefined();
  expect(shownBack(pic(1), false, false, [pic(1)])).toBeUndefined();
  expect(shownBack(pic(2), false, false, [pic(1)])).toBe(pic(2));
  expect(shownBack(pic(1), true, true, [pic(1)])).toBe(pic(1));
  expect(shownBack("night", false, true, [])).toBe("night");
});

it("remembers reported pictures, and ignores a broken list", async () => {
  const { reportedBacks } = await import("./card-backs");
  reportedBacks.add(pic(1));
  reportedBacks.add(pic(1));
  vi.resetModules();
  expect((await import("./card-backs")).reportedBacks.get()).toEqual([pic(1)]);
  localStorage.setItem("tcg.backs.reported", "{oops");
  vi.resetModules();
  expect((await import("./card-backs")).reportedBacks.get()).toEqual([]);
});
