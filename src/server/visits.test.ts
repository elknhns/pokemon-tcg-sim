import { beforeEach, describe, expect, it } from "vitest";
import { dayOf, handleSeen, VISIT_KEEP_DAYS, VISITS_PER_DAY, type VisitKind, type VisitStore } from "./visits";

class MemoryVisits implements VisitStore {
  rows = new Set<string>();
  full = false;
  async countOn(day: number) { return this.full ? VISITS_PER_DAY : [...this.rows].filter((r) => r.startsWith(`${day}|`)).length; }
  async addVisit(day: number, visitor: string, kind: VisitKind) { this.rows.add(`${day}|${visitor}|${kind}`); }
  async dropBefore(day: number) { for (const r of this.rows) if (Number(r.split("|")[0]) < day) this.rows.delete(r); }
}

const A = "a".repeat(32), B = "b".repeat(32);
const NOW = Date.UTC(2027, 0, 2, 5);
describe("counting players", () => {
  let store: MemoryVisits;
  const send = (body: unknown, at = NOW, init: RequestInit = {}) => handleSeen(new Request("https://x/api/seen", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body), ...init,
  }), store, at);
  beforeEach(() => { store = new MemoryVisits(); });

  it("counts a browser once a day for each kind", async () => {
    for (const kind of ["open", "open", "play"]) expect((await send({ visitor: A, kind })).status).toBe(204);
    await send({ visitor: B, kind: "open" });
    expect(store.rows.size).toBe(3);
    await send({ visitor: A, kind: "open" }, NOW + 24 * 3600_000);
    expect(store.rows.size).toBe(4);
  });

  it("a day starts at midnight in Jakarta", () => {
    const midnight = Date.UTC(2027, 0, 1, 17);
    expect(dayOf(midnight) - dayOf(midnight - 1)).toBe(1);
  });

  it("ignores anything else, without an error", async () => {
    for (const body of ["{", "null", { visitor: A }, { visitor: A, kind: "x" }, { visitor: "Budi", kind: "open" }, { visitor: [A], kind: "open" }]) expect((await send(body)).status).toBe(204);
    expect((await handleSeen(new Request("https://x/api/seen"), store, NOW)).status).toBe(204);
    expect(store.rows.size).toBe(0);
  });

  it("stops at a full day, and forgets visitors after 90 days", async () => {
    store.full = true;
    await send({ visitor: A, kind: "open" });
    expect(store.rows.size).toBe(0);
    store.full = false;
    await send({ visitor: A, kind: "open" });
    await send({ visitor: B, kind: "open" }, NOW + (VISIT_KEEP_DAYS + 1) * 24 * 3600_000);
    expect([...store.rows].map((r) => r.split("|")[1])).toEqual([B]);
  });
});
