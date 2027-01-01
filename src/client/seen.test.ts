import { beforeEach, describe, expect, it, vi } from "vitest";
import { countVisit, setCounted } from "./seen";

const sent = () => vi.mocked(fetch).mock.calls.map(([, init]) => JSON.parse(String(init!.body)) as { visitor: string; kind: string });

describe("counting this browser", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ now: Date.UTC(2027, 0, 2, 5) });
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response())));
  });

  it("once a day for each kind, with the same number", () => {
    countVisit("open");
    countVisit("open");
    countVisit("play", "bot");
    vi.advanceTimersByTime(24 * 3600_000);
    countVisit("open");
    expect(sent().map((s) => s.kind)).toEqual(["open", "play", "bot", "open"]);
    expect(new Set(sent().map((s) => s.visitor)).size).toBe(1);
    expect(sent()[0].visitor).toMatch(/^[0-9a-f]{32}$/);
  });

  it("not at all when switched off, and its number is forgotten", () => {
    countVisit("open");
    setCounted(false);
    countVisit("play");
    expect(sent()).toHaveLength(1);
    expect(localStorage.getItem("tcg.visitor")).toBeNull();
    setCounted(true);
    countVisit("open");
    expect(sent()[1].visitor).not.toBe(sent()[0].visitor);
  });
});
