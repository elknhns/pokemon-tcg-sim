/**
 * Cloudflare Worker + Durable Object for online rooms (plan §5).
 * One room = one DO, addressed as /parties/room/<CODE>. All game logic is in
 * src/server/room.ts; this file only stores state, tracks which seat each
 * socket holds, and runs alarms. Hibernation: no timers, nothing in memory
 * that isn't reloaded in onStart, ping/pong answered without waking the DO.
 */
import { routePartykitRequest, Server, type Connection, type WSMessage } from "partyserver";
import { handleAccount } from "@/server/accounts";
import { D1AccountStore } from "./accounts-d1";
import { handleMessage, newRoom, nextAlarm, onAlarm, seatDisconnected, setWatchers, type Member, type Outgoing, type RoomState } from "@/server/room";

interface Env {
  // Binding name decides the URL: "Room" → /parties/room/<code>.
  Room: DurableObjectNamespace<GameRoom>;
  /** Comma-separated origins allowed to open sockets; empty = any. */
  ALLOWED_ORIGINS?: string;
  /** Accounts and saved decks (A1). */
  DB: D1Database;
}
/** The seat this socket holds, "watch" for a spectator, null before hello. */
type ConnState = { seat: Member | null };
const KEY = "room";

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
    const res = handleMessage(this.room, conn.state?.seat ?? null, raw, {
      now: Date.now(),
      newToken: () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join(""),
      newSeed: () => crypto.getRandomValues(new Uint32Array(1))[0],
    });
    if (res.seat !== undefined) conn.setState({ seat: res.seat });
    if (res.dirty) await this.save();
    this.deliver(res.out, conn);
    if (res.seat === "watch") this.countWatchers();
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
    if (res.dirty) await this.save();
    else await this.scheduleAlarm();
    this.deliver(res.out);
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

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const allowed = env.ALLOWED_ORIGINS?.split(",").map((s) => s.trim()).filter(Boolean) ?? [];
    const origin = req.headers.get("Origin");
    if (allowed.length && origin && !allowed.includes(origin)) return new Response("Forbidden", { status: 403 });
    // Accounts: the page reaches these through its own origin (a Next.js rewrite), so the session cookie is first-party.
    if (new URL(req.url).pathname.startsWith("/api/")) {
      return (await handleAccount(req, { store: new D1AccountStore(env.DB), now: Date.now() }))!;
    }
    return (await routePartykitRequest(req, env as unknown as Record<string, unknown>)) ?? new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
