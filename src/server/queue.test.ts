import { describe, expect, it } from "vitest";
import { answer, ANSWER_MS, expire, join, leave, nextExpiry, type QueueResult, type Waiter } from "./queue";

let n = 0;
const code = () => `CODE${++n}`;
const names = (r: QueueResult) => r.queue.map((w) => w.key).sort();
/** `keys` join one after another, a second apart. */
const line = (...keys: string[]) => keys.reduce<QueueResult>((r, k, i) => join(r.queue, k, `page-${k}`, i * 1000), { queue: [], out: [], drop: [] });

describe("queue", () => {
  it("one player waits; the second gets both asked, then a room of their own", () => {
    expect(line("a")).toMatchObject({ out: [], drop: [] });
    const r = line("a", "b");
    expect(r.out).toEqual([{ to: "a", msg: { t: "offer" } }, { to: "b", msg: { t: "offer" } }]);
    const one = answer(r.queue, "b", code);
    expect(one.out).toEqual([]);
    const two = answer(one.queue, "a", code);
    expect(two.queue).toEqual([]);
    expect(two.out.map((o) => o.to).sort()).toEqual(["a", "b"]);
    expect(two.out[0].msg).toEqual(two.out[1].msg);
  });

  it("someone who joins during an offer waits for the next player", () => {
    const r = line("a", "b", "c");
    expect(r.out).toEqual([]);
    expect(join(r.queue, "d", "page-d", 9000).out.map((o) => o.to)).toEqual(["c", "d"]);
  });

  it("a sleeping phone is dropped and the other keeps its place", () => {
    const r = line("asleep", "b", "c");
    const asked = answer(r.queue, "b", code);
    const due = nextExpiry(asked.queue)!;
    expect(due).toBe(1000 + ANSWER_MS);
    expect(expire(asked.queue, due - 1)).toMatchObject({ out: [], drop: [] });
    const late = expire(asked.queue, due);
    expect(late.drop).toEqual(["asleep"]);
    expect(late.out.map((o) => [o.to, o.msg.t])).toEqual([["asleep", "gone"], ["b", "offer"], ["c", "offer"]]);
  });

  it("leaving during an offer sets the other one free", () => {
    const r = leave(line("a", "b").queue, "a", 5000);
    expect(r.queue).toEqual([{ key: "b", page: "page-b", since: 1000 }]);
    expect(nextExpiry(r.queue)).toBeNull();
    // An answer to an offer that is gone does nothing.
    expect(answer(r.queue, "b", code)).toEqual({ queue: r.queue, out: [], drop: [] });
  });

  it("a page that reconnects replaces its old socket and never meets itself", () => {
    const r = join(line("old").queue, "new", "page-old", 60_000);
    expect(r.drop).toEqual(["old"]);
    expect(r.queue).toEqual([{ key: "new", page: "page-old", since: 0 }]);
    expect(r.out).toEqual([]);
  });

  it("whatever happens, nobody is lost, matched twice or left beside another free player", () => {
    let seed = 7;
    const rnd = (k: number) => (seed = (seed * 16807) % 2147483647) % k;
    let queue: Waiter[] = [], now = 0, id = 0, rooms = 0;
    const inRoom = new Set<string>();
    for (let i = 0; i < 5000; i++) {
      now += rnd(2500);
      const before = queue.map((w) => w.key), who = before[rnd(Math.max(1, before.length))];
      const move = rnd(5);
      const r = move < 2 || !who ? join(queue, `s${++id}`, `p${id}`, now) : move === 2 ? leave(queue, who, now) : move === 3 ? answer(queue, who, code) : expire(queue, now);
      queue = r.queue;
      const matched = r.out.filter((o) => o.msg.t === "match").map((o) => o.to);
      expect([0, 2]).toContain(matched.length);
      rooms += matched.length / 2;
      for (const k of matched) { expect(inRoom.has(k)).toBe(false); inRoom.add(k); }
      for (const k of before) expect(names(r).includes(k) || matched.includes(k) || r.drop.includes(k) || (move === 2 && k === who)).toBe(true);
      for (const w of queue) if (w.offer) expect(queue.find((o) => o.key === w.offer!.with)?.offer?.with).toBe(w.key);
      expect(queue.filter((w) => !w.offer).length).toBeLessThan(2);
    }
    expect(rooms).toBeGreaterThan(50);
  });
});
