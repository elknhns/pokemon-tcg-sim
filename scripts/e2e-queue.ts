/**
 * End-to-end check of "Cari lawan" against a running worker (about 10 s): pairs, a silent
 * player, one who leaves, one who reconnects, a crowd.
 *
 *   npm run party:dev                              # in one terminal
 *   npx tsx scripts/e2e-queue.ts                   # in another
 *
 * Against production real players may be waiting: only `--pair` (two of ours, a second) there.
 */
import { ANSWER_MS, type QueueMsg } from "@/server/queue";

const args = process.argv.slice(2);
const host = (args.find((a) => a.startsWith("http")) ?? "http://localhost:8799").replace(/^http/, "ws");
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
function assert(c: unknown, msg: string): asserts c {
  if (!c) throw new Error("FAIL: " + msg);
}

class Player {
  code: string | null = null;
  offers = 0;
  gone = false;
  ws!: WebSocket;
  constructor(readonly id: string, readonly answers = true) {}
  async open() {
    this.ws = new WebSocket(`${host}/parties/queue/main?_pk=${this.id}`);
    this.ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data)) as QueueMsg;
      if (m.t === "match") this.code = m.code;
      else if (m.t === "gone") this.gone = true;
      else { this.offers++; if (this.answers) this.ws.send('{"t":"here"}'); }
    };
    await new Promise<void>((res, rej) => { this.ws.onopen = () => res(); this.ws.onerror = () => rej(new Error("ws error")); });
    return this;
  }
  close() { this.ws.close(); }
}
const run = Math.random().toString(36).slice(2, 8);
const join = (name: string, answers = true) => new Player(`${run}-${name}`, answers).open();
async function until(f: () => boolean, what: string, ms = 5000) {
  for (const t = Date.now(); !f(); await wait(20)) assert(Date.now() - t < ms, what);
}

async function main() {
  const t0 = performance.now();
  const a = await join("a"), b = await join("b");
  await until(() => !!a.code && !!b.code, "two players are matched");
  assert(a.code === b.code && /^[A-Z2-9]{6}$/.test(a.code!), "into the same room");
  console.log(`pair: ${a.code} in ${(performance.now() - t0).toFixed(0)} ms`);
  a.close(); b.close();
  if (args.includes("--pair")) return;

  const asleep = await join("asleep", false), c = await join("c");
  await until(() => c.offers === 1, "c is asked");
  await until(() => asleep.gone, "the silent one is told it lost its place", ANSWER_MS + 3000);
  assert(!c.code, "c isn't sent to an empty room");
  const d = await join("d");
  await until(() => !!c.code && c.code === d.code, "c gets the next player");
  console.log("silent player: dropped, the other matched with the next one");

  const quits = await join("quits", false), e = await join("e");
  await until(() => e.offers === 1, "e is asked");
  quits.close();
  await wait(300);
  const again = await join("e"); // e's page reconnects: its old socket goes, and it isn't matched with itself
  await wait(500);
  assert(!again.code && again.offers === 0, "nobody is matched with themselves");
  const f = await join("f");
  await until(() => !!f.code && f.code === again.code, "e and f meet");
  console.log("left and reconnected: fine");

  const crowd = await Promise.all(Array.from({ length: 20 }, (_, i) => join(`crowd${i}`)));
  await until(() => crowd.every((p) => p.code), "everyone in a crowd of 20 gets a room");
  const sizes = Object.values(Object.groupBy(crowd, (p) => p.code!)).map((g) => g!.length);
  assert(sizes.length === 10 && sizes.every((n) => n === 2), `ten rooms of two, got ${sizes}`);
  console.log("crowd of 20: ten rooms of two");
  for (const p of [c, d, again, f, ...crowd]) p.close();
}

main().then(() => { console.log("OK"); process.exit(0); }, (e) => { console.error(e); process.exit(1); });
