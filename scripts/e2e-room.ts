/**
 * End-to-end check of the room server: two WebSocket clients play a random
 * game to the end against a running worker, one of them drops and
 * reconnects (by token) mid-game, and ping is answered.
 *
 *   cd party && npx wrangler dev --port 8799     # in one terminal
 *   npm run e2e:room -- http://localhost:8799    # in another
 *   npm run e2e:room -- http://localhost:8799 dragapult lucario    # with two tournament decks (ids in src/data/meta-decks.ts)
 */
import { META_DECKS, metaList } from "@/data/meta-decks";
import type { Action, PlayerId } from "@/engine";
import type { ServerMsg } from "@/server/protocol";

const host = (process.argv[2] ?? "http://localhost:8799").replace(/^http/, "ws");
const code = Math.random().toString(36).slice(2, 8).toUpperCase();
const url = `${host}/parties/room/${code}`;

class Client {
  ws!: WebSocket;
  inbox: ServerMsg[] = [];
  seat: PlayerId | null = null;
  token?: string;
  private waiters: (() => void)[] = [];
  constructor(public name: string) {}
  open(): Promise<void> {
    this.ws = new WebSocket(url);
    this.ws.onmessage = (e) => {
      if (e.data === "pong") { this.inbox.push({ t: "error", reason: "pong" }); }
      else {
        const m = JSON.parse(String(e.data)) as ServerMsg;
        if (m.t === "welcome") { this.seat = m.seat; this.token = m.token; }
        this.inbox.push(m);
      }
      this.waiters.splice(0).forEach((w) => w());
    };
    return new Promise((res, rej) => { this.ws.onopen = () => res(); this.ws.onerror = () => rej(new Error("ws error")); });
  }
  send(m: unknown) { this.ws.send(typeof m === "string" ? m : JSON.stringify(m)); }
  async waitFor(pred: (m: ServerMsg) => boolean, ms = 5000): Promise<ServerMsg> {
    const deadline = Date.now() + ms;
    for (;;) {
      const hit = this.inbox.find(pred);
      if (hit) { this.inbox.splice(this.inbox.indexOf(hit), 1); return hit; }
      if (Date.now() > deadline) throw new Error(`${this.name}: timeout`);
      await new Promise<void>((r) => { this.waiters.push(r); setTimeout(r, 200); });
    }
  }
  close(): Promise<void> {
    return new Promise((r) => { this.ws.onclose = () => r(); this.ws.close(); });
  }
  latestGame() {
    return [...this.inbox].reverse().find((m) => m.t === "game") as Extract<ServerMsg, { t: "game" }> | undefined;
  }
}

function assert(c: unknown, msg: string): asserts c {
  if (!c) throw new Error("FAIL: " + msg);
}

function assertDeck(id: string): never {
  throw new Error(`no tournament deck "${id}"`);
}

async function main() {
  console.log("room", url);
  const a = new Client("A"), b = new Client("B");
  await a.open(); await b.open();
  a.send({ t: "hello", name: "Ana" }); await a.waitFor((m) => m.t === "welcome");
  b.send({ t: "hello", name: "Budi" }); await b.waitFor((m) => m.t === "welcome");
  a.send("ping"); await a.waitFor((m) => m.t === "error" && m.reason === "pong");

  const metas = process.argv.slice(3).map((id) => META_DECKS.find((d) => d.id === id) ?? assertDeck(id));
  a.send(metas[0] ? { t: "pickDeck", deck: "custom", list: metaList(metas[0]) } : { t: "pickDeck", deck: "gardevoir" });
  b.send(metas[1] ? { t: "pickDeck", deck: "custom", list: metaList(metas[1]) } : { t: "pickDeck", deck: "dragonite" });
  a.send({ t: "ready", ready: true });
  b.send({ t: "ready", ready: true });
  await a.waitFor((m) => m.t === "game");
  await b.waitFor((m) => m.t === "game");
  // Keep the latest game message per client as the source of truth.
  const latest = new Map<Client, Extract<ServerMsg, { t: "game" }>>();
  const sync = (c: Client) => { const g = c.latestGame(); if (g) latest.set(c, g); c.inbox = c.inbox.filter((m) => m.t !== "game" && m.t !== "room"); };
  // The first game msg was consumed by waitFor; ask for a fresh snapshot via reconnect-less hello.
  for (const c of [a, b]) {
    c.send({ t: "hello", name: c.name, token: c.token });
    await c.waitFor((m) => m.t === "welcome");
    latest.set(c, (await c.waitFor((m) => m.t === "game")) as Extract<ServerMsg, { t: "game" }>); // no sleeping: over a slow link it lags
    sync(c);
  }

  // Before the boards are set up neither player is told what the other is playing.
  for (const c of [a, b]) {
    const v = latest.get(c)!.view;
    assert(v.players[v.you].deckId && !v.players[1 - v.you].deckId, `${c.name}: the opponent's deck is secret during setup`);
  }

  let seq = 0, rnd = 12345, reconnected = false, rtt = 0, n = 0;
  let logged = 0; // the last version that told B something: a few choices leave no log line
  const random = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 4000; i++) {
    const actor = [a, b].find((c) => latest.get(c)?.legal.some((x) => x.type !== "concede"));
    if (!actor) break;
    const g = latest.get(actor)!;
    if (g.view.phase === "finished") break;
    const legal = g.legal.filter((x) => x.type !== "concede");
    const atk = legal.filter((x) => x.type === "attack");
    const pick: Action = atk.length && random() < 0.7 ? atk[0] : legal[Math.floor(random() * legal.length)];
    const s = ++seq, t0 = performance.now();
    actor.send({ t: "action", seq: s, action: pick });
    const reply = await actor.waitFor((m) => (m.t === "game" || m.t === "error") && m.seq === s);
    rtt += performance.now() - t0; n++;
    assert(reply.t === "game", `action rejected: ${JSON.stringify(reply)}`);
    // Every action fans out to both seats at the same version: wait for the
    // other seat's copy instead of sleeping (over a real network it lags).
    const version = (reply as Extract<ServerMsg, { t: "game" }>).version;
    const other = actor === a ? b : a;
    const theirs = await other.waitFor((m) => m.t === "game" && m.version >= version);
    latest.set(actor, reply as Extract<ServerMsg, { t: "game" }>);
    latest.set(other, theirs as Extract<ServerMsg, { t: "game" }>);
    if (latest.get(b)!.events.length) logged = latest.get(b)!.version;
    for (const c of [a, b]) sync(c);
    if (c_finished(latest)) break;

    if (!reconnected && i === 10) {
      // Early: random play can finish a game in under 40 actions.
      // Drop B, check A sees it, reconnect B with its token, check B is restored.
      const before = latest.get(b)!.version;
      await b.close();
      const r = await a.waitFor((m) => m.t === "room" && m.room.seats[b.seat!]?.connected === false);
      assert(r.t === "room" && r.room.forfeitAt[b.seat!] != null, "forfeit timer shown");
      await b.open();
      b.send({ t: "hello", name: "x", token: b.token });
      const w = await b.waitFor((m) => m.t === "welcome");
      assert(w.t === "welcome" && w.seat === b.seat, "same seat after reconnect");
      const snap = await b.waitFor((m) => m.t === "game");
      assert(snap.t === "game" && snap.version >= before, "snapshot is current");
      assert(snap.t === "game" && (snap.history?.length ?? 0) > 10 && snap.history!.at(-1)!.v === logged, `log history restored: ends at ${snap.t === "game" ? snap.history?.at(-1)?.v : "?"}, expected ${logged}`);
      latest.set(b, snap);
      reconnected = true;
      console.log(`reconnect ok at action ${i}, version ${snap.version}, ${snap.t === "game" ? snap.history?.length : 0} log events restored`);
    }
  }
  const fa = latest.get(a)!.view, fb = latest.get(b)!.view;
  assert(fa.phase === "finished" && fb.phase === "finished", "game finished for both");
  assert(reconnected, "reconnect exercised");
  // A third person watches: no seat, no hands, and by now both decks are known.
  const c = new Client("C"); await c.open(); c.send({ t: "hello", name: "Cici" });
  await c.waitFor((m) => m.t === "spectate");
  const seen = await c.waitFor((m) => m.t === "game");
  assert(seen.t === "game" && seen.view.players.every((p) => p.hand === null && p.deckId), "spectator sees no hand, and both decks");
  console.log(`OK: ${n} actions, avg round trip ${(rtt / n).toFixed(1)} ms, winner seat ${fa.winner}, reason ${fa.winReason}`);
  for (const x of [a, b, c]) await x.close();
}
function c_finished(l: Map<Client, Extract<ServerMsg, { t: "game" }>>) {
  return [...l.values()].some((g) => g.view.phase === "finished");
}

main().catch((e) => { console.error(e); process.exit(1); });
