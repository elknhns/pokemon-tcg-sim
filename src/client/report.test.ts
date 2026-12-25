import { beforeEach, describe, expect, it, vi } from "vitest";

const posted = () => vi.mocked(fetch).mock.calls.map(([, init]) => JSON.parse(String(init!.body)) as Record<string, unknown>);

describe("page reports", () => {
  let r: typeof import("./report");
  beforeEach(async () => {
    vi.useFakeTimers();
    vi.resetModules();
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response())));
    vi.stubGlobal("location", { pathname: "/r/ABC123" });
    vi.stubGlobal("innerWidth", 375);
    vi.stubGlobal("innerHeight", 812);
    r = await import("./report");
  });

  it("carries the board, also right after the crash closed the room, but not a game left long ago", () => {
    const board = () => ({ player: 1 as const });
    r.openContext(board);
    r.closeContext(board);
    r.reportError(new Error("one"));
    vi.advanceTimersByTime(10_000);
    r.reportError(new Error("two"));
    expect(posted().map((p) => [p.message, p.player, p.path])).toEqual([["Error: one", 1, "/r/…"], ["Error: two", undefined, "/r/…"]]);
  });

  it("sends each problem once, a few per visit, and none that aren't ours", () => {
    for (const m of ["Failed to fetch", "ResizeObserver loop limit exceeded", "Transition was aborted because of invalid state. Document hidden"]) r.reportError(new Error(m));
    const theirs = new Error("x");
    theirs.stack = "at chrome-extension://abc/a.js:1";
    r.reportError(theirs);
    expect(posted()).toEqual([]);
    for (let i = 0; i < 20; i++) r.reportError(new Error(`p${Math.floor(i / 2)}`));
    expect(posted()).toHaveLength(5);
  });
});
