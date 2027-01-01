/**
 * Cloudflare Worker + Durable Object for online rooms (plan §5).
 * One room = one DO, addressed as /parties/room/<CODE>. All game logic is in
 * src/server/room.ts; this file only stores state, tracks which seat each
 * socket holds, and runs alarms. Hibernation: no timers, nothing in memory
 * that isn't reloaded in onStart, ping/pong answered without waking the DO.
 * Players looking for anyone share one more DO, /parties/queue/main (src/server/queue.ts).
 */
import { routePartykitRequest, Server, type Connection, type WSMessage } from "partyserver";
import { handleAccount, redeemTicket } from "@/server/accounts";
import { packReplay, type ReplayStep } from "@/server/replay";
import { describeError, fileReport, handleReport, withoutNames, type Fault } from "@/server/reports";
import { answer, expire, join, leave, nextExpiry, type QueueResult, type Waiter } from "@/server/queue";
import { newCode } from "@/server/room-code";
import { handleShare } from "@/server/shares";
import { handleSeen } from "@/server/visits";
import { D1AccountStore } from "./accounts-d1";
import { D1ReportStore } from "./reports-d1";
import { D1ShareStore } from "./shares-d1";
import { D1VisitStore } from "./visits-d1";
import { finishedMatch, handleMessage, type HandleResult, linkAccount, newRoom, nextAlarm, onAlarm, seatDisconnected, setWatchers, type Member, type Outgoing, type RoomState } from "@/server/room";

interface Env {
  // Binding name decides the URL: "Room" → /parties/room/<code>.
  Room: DurableObjectNamespace<GameRoom>;
  /** "Queue" → /parties/queue/main. */
  Queue: DurableObjectNamespace<MatchQueue>;
  /** Comma-separated origins allowed to open sockets; empty = any. */
  ALLOWED_ORIGINS?: string;
  /** Accounts and saved decks (A1). */
  DB: D1Database;
  /** Which deploy this is, for problem reports. */
  VERSION?: WorkerVersionMetadata;
}
/** The seat this socket holds, "watch" for a spectator, null before hello. */
type ConnState = { seat: Member | null };
const KEY = "room";
/** The running game's replay, one key per step: the room itself is stored whole after every action, so it stays small. */
const STEP = "step:";
/** D1 holds at most 2 MB per row; a game's replay is usually under 100 KB. */
const REPLAY_MAX = 1_800_000;

export class GameRoom extends Server<Env> {
  static options = { hibernate: true };
  room: RoomState | null = null;

  async onStart() {
    this.room = (await this.ctx.storage.get<RoomState>(KEY)) ?? null;
    // Woken from hibernation: the sockets are still there, the stored count may not match them.
    if (this.room) this.room.watchers = [...this.getConnections<ConnState>()].filter((c) => c.state?.seat === "watch").length;
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  onConnect(conn: Connection<ConnState>) {
    conn.setState({ seat: null });
  }

  async onMessage(conn: Connection<ConnState>, message: WSMessage) {
    let raw: unknown;
    try {
      raw = JSON.parse(typeof message === "string" ? message : new TextDecoder().decode(message));
    } catch {
      return conn.send(JSON.stringify({ t: "error", reason: "Pesan tidak valid" }));
    }
    this.room ??= newRoom(this.name, Date.now());
    const msg = raw as { t?: unknown; ticket?: unknown } | null;
    if (msg?.t === "account") return this.onAccount(conn, msg.ticket);
    const before = this.room.game;
    let res: HandleResult;
    try {
      res = handleMessage(this.room, conn.state?.seat ?? null, raw, {
        now: Date.now(),
        newToken: () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join(""),
        newSeed: () => crypto.getRandomValues(new Uint32Array(1))[0],
      });
    } catch (e) {
      // It may have stopped halfway: go back to the room as last saved.
      const { action, seq } = (raw ?? {}) as { action?: Fault["action"]; seq?: number };
      const seat = conn.state?.seat;
      this.report({ kind: "crash", ...describeError(e), ...(before ? { state: before } : {}), ...(seat === 0 || seat === 1 ? { player: seat } : {}), ...(action ? { action } : {}) });
      this.room = (await this.ctx.storage.get<RoomState>(KEY)) ?? null;
      return conn.send(JSON.stringify({ t: "error", reason: "Langkah ini gagal diproses. Coba langkah lain.", ...(typeof seq === "number" ? { seq } : {}) }));
    }
    if (res.fault) this.report(res.fault);
    if (res.seat !== undefined) conn.setState({ seat: res.seat });
    if (res.step) await this.addStep(res.step);
    if (res.dirty) await this.save();
    this.deliver(res.out, conn);
    if (res.seat === "watch") this.countWatchers();
    if (res.step) await this.keepMatch();
  }

  /** File a problem without keeping the room waiting for it. */
  private report(f: Fault) {
    console.error("fault", f.kind, f.message);
    const pinned = this.room?.pinned;
    this.ctx.waitUntil(fileReport(
      new D1ReportStore(this.env.DB), { ...f, ...(f.state ? { state: withoutNames(f.state) } : {}), ...(pinned ? { pinned } : {}) },
      `room ${this.env.VERSION?.id.slice(0, 8) || "dev"}`, Date.now(),
    ).catch((e) => console.error("report not kept", e)));
  }

  /** "account": the ticket says whose history this seat's games go into. A bad one changes nothing. */
  private async onAccount(conn: Connection<ConnState>, ticket: unknown) {
    const seat = conn.state?.seat;
    if (seat !== 0 && seat !== 1) return;
    const user = await redeemTicket(new D1AccountStore(this.env.DB), ticket, Date.now()).catch(() => null);
    if (!user || !this.room) return;
    linkAccount(this.room, seat, user);
    await this.save();
  }

  private async addStep(step: ReplayStep) {
    if (!step.action) {
      await this.dropSteps();
      const { match } = this.room!;
      if (match) this.count((s) => s.gameStarted(match.id, match.startedAt));
    }
    await this.ctx.storage.put(`${STEP}${String(this.room!.game!.version).padStart(6, "0")}`, step);
  }

  /** For the number of games played. Nothing waits for it, or minds if it fails. */
  private count(what: (s: D1VisitStore) => Promise<void>) {
    this.ctx.waitUntil(what(new D1VisitStore(this.env.DB)).catch((e) => console.error("game not counted", e)));
  }

  private async dropSteps() {
    const keys = [...(await this.ctx.storage.list({ prefix: STEP })).keys()];
    for (let i = 0; i < keys.length; i += 128) await this.ctx.storage.delete(keys.slice(i, i + 128));
  }

  /** The game just ended: put it in its players' histories and the deck statistics. Nothing here may keep the room from going on. */
  private async keepMatch() {
    const done = this.room && finishedMatch(this.room, Date.now());
    if (!done) return;
    const { id, startedAt, finishedAt, reason, turns } = done.summary;
    const left = reason === "concede" && this.room!.seats.some((s) => s?.disconnectedAt != null);
    this.count((s) => s.gameEnded(id, startedAt, finishedAt, left ? "left" : reason, turns));
    const pinned = this.room!.pinned;
    try {
      // Between guests there is nobody who could watch it again.
      const steps = !done.users.length ? [] : [...(await this.ctx.storage.list<ReplayStep>({ prefix: STEP })).values()];
      // Without its first step (a game that began before replays existed) there's nothing to build on.
      const whole = steps.length > 0 && steps[0].action === null;
      const replay = whole ? await packReplay({ v: 1, ...(pinned ? { pinned } : {}), steps }) : null;
      await new D1AccountStore(this.env.DB).saveMatch(done.summary, done.users, replay && replay.byteLength <= REPLAY_MAX ? replay : null);
    } catch (e) {
      console.error("match not saved", done.summary.id, e);
    }
  }

  /** Spectators are counted from the open sockets, so the number can't drift (a restart drops them all). */
  private countWatchers(leaving?: string) {
    if (!this.room) return;
    const n = [...this.getConnections<ConnState>()].filter((c) => c.id !== leaving && c.state?.seat === "watch").length;
    this.deliver(setWatchers(this.room, n));
  }

  async onClose(conn: Connection<ConnState>) {
    const seat = conn.state?.seat;
    if (seat === "watch") return this.countWatchers(conn.id);
    if (seat == null || !this.room) return;
    for (const c of this.getConnections<ConnState>()) if (c.id !== conn.id && c.state?.seat === seat) return;
    const out = seatDisconnected(this.room, seat, Date.now());
    await this.save();
    this.deliver(out);
  }

  async onAlarm() {
    if (!this.room) return;
    const anyone = [...this.getConnections()].length > 0;
    const res = onAlarm(this.room, Date.now(), anyone);
    if (res.expired) {
      this.room = null;
      await this.ctx.storage.deleteAll();
      return;
    }
    if (res.step) await this.addStep(res.step);
    if (res.dirty) await this.save();
    else await this.scheduleAlarm();
    this.deliver(res.out);
    if (res.step) await this.keepMatch();
  }

  private async save() {
    await this.ctx.storage.put(KEY, this.room);
    await this.scheduleAlarm();
  }

  private async scheduleAlarm() {
    const at = this.room && nextAlarm(this.room);
    if (at != null) await this.ctx.storage.setAlarm(Math.max(at, Date.now() + 1000));
  }

  private deliver(out: Outgoing[], sender?: Connection) {
    if (!out.length) return;
    const conns = [...this.getConnections<ConnState>()];
    for (const o of out) {
      const data = JSON.stringify(o.msg);
      if (o.to === "sender") sender?.send(data);
      else for (const c of conns) if (c.state?.seat === o.to) c.send(data);
    }
  }
}

/** Everyone looking for an opponent. The sockets are the queue: each carries its own place in line, nothing is stored. */
export class MatchQueue extends Server<Env> {
  static options = { hibernate: true };

  onStart() {
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  async onConnect(conn: Connection<Waiter | null>) {
    // The page's socket keeps its id when it reconnects, so the id says which page this is.
    await this.apply(join(this.queue(), crypto.randomUUID(), conn.id, Date.now()), conn);
  }

  async onMessage(conn: Connection<Waiter | null>, message: WSMessage) {
    if (conn.state && message === '{"t":"here"}') await this.apply(answer(this.queue(), conn.state.key, newCode));
  }

  async onClose(conn: Connection<Waiter | null>) {
    const key = conn.state?.key;
    if (!key) return;
    conn.setState(null);
    await this.apply(leave(this.queue(), key, Date.now()));
  }

  async onAlarm() {
    await this.apply(expire(this.queue(), Date.now()));
  }

  private queue(): Waiter[] {
    return [...this.getConnections<Waiter | null>()].flatMap((c) => (c.state?.key ? [c.state] : []));
  }

  /** Write the new line back onto the sockets, then tell them. `joined`: the socket that has no place yet. */
  private async apply(r: QueueResult, joined?: Connection<Waiter | null>) {
    const conns = new Map([...this.getConnections<Waiter | null>()].flatMap((c) => (c.state?.key ? [[c.state.key, c] as const] : [])));
    if (joined) for (const w of r.queue) if (!conns.has(w.key)) conns.set(w.key, joined);
    const waiting = new Map(r.queue.map((w) => [w.key, w]));
    for (const [key, c] of conns) c.setState(waiting.get(key) ?? null);
    for (const { to, msg } of r.out) conns.get(to)?.send(JSON.stringify(msg));
    for (const key of r.drop) conns.get(key)?.close(4000, "no answer");
    const at = nextExpiry(r.queue);
    if (at !== null) await this.ctx.storage.setAlarm(at);
  }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const allowed = env.ALLOWED_ORIGINS?.split(",").map((s) => s.trim()).filter(Boolean) ?? [];
    const origin = req.headers.get("Origin");
    if (allowed.length && origin && !allowed.includes(origin)) return new Response("Forbidden", { status: 403 });
    // Accounts: the page reaches these through its own origin (a Next.js rewrite), so the session cookie is first-party.
    const { pathname } = new URL(req.url);
    if (pathname === "/api/report") {
      return handleReport(req, new D1ReportStore(env.DB), Date.now()).catch(() => new Response(null, { status: 204 }));
    }
    if (pathname === "/api/seen") {
      return handleSeen(req, new D1VisitStore(env.DB), Date.now()).catch(() => new Response(null, { status: 204 }));
    }
    if (pathname === "/api/shares" || pathname.startsWith("/api/shares/")) return handleShare(req, new D1ShareStore(env.DB), Date.now());
    if (pathname.startsWith("/api/")) {
      return (await handleAccount(req, { store: new D1AccountStore(env.DB), now: Date.now() }))!;
    }
    return (await routePartykitRequest(req, env as unknown as Record<string, unknown>)) ?? new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
