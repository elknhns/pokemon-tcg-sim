import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LinkWatch as Watch } from "./link-watch";

let up = true;
const reports = () => vi.mocked(fetch).mock.calls.filter(([u]) => u === "/api/report").map(([, i]) => (JSON.parse(String(i!.body)) as { message: string }).message);

describe("a connection that never gets through", () => {
  let w: Watch;
  beforeEach(async () => {
    vi.useFakeTimers();
    vi.resetModules();
    up = true;
    vi.stubGlobal("fetch", vi.fn((u: string) => (u === "/api/report" || up ? Promise.resolve(new Response()) : Promise.reject(new TypeError("Failed to fetch")))));
    w = new (await import("./link-watch")).LinkWatch("Room", "rooms.example");
  });
  afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

  it("is reported once, saying whether the server itself can be reached", async () => {
    w.start();
    w.failed();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(reports()).toEqual(["Room not connected: socket blocked, server reachable"]);
  });

  it("tells a blocked address and a silent server apart", async () => {
    up = false;
    w.start();
    await vi.advanceTimersByTimeAsync(13_000);
    w.stop();
    up = true;
    w.start();
    w.open();
    await vi.advanceTimersByTimeAsync(13_000);
    expect(reports()).toEqual(["Room not connected: server unreachable", "Room not connected: socket open, no answer"]);
  });

  it("says nothing when it connects in time, or while the page is in the back", async () => {
    w.start();
    await vi.advanceTimersByTimeAsync(11_000);
    w.stop();
    await vi.advanceTimersByTimeAsync(20_000);
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    w.start();
    await vi.advanceTimersByTimeAsync(40_000);
    expect(reports()).toEqual([]);
    hidden.mockReturnValue(false);
    await vi.advanceTimersByTimeAsync(13_000);
    expect(reports()).toHaveLength(1);
  });
});
