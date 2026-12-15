/**
 * Browser side of the room protocol: one PartySocket per room with
 * auto-reconnect, the seat token kept per tab, and a plain snapshot object
 * for React's useSyncExternalStore. The server is authoritative; this only
 * mirrors the latest room/game messages it received.
 */
import PartySocket from "partysocket";
import type { Action, GameEvent, PlayerId, PlayerView } from "@/engine";
import type { ClientMsg, RoomView, ServerMsg } from "@/server/protocol";

export const PARTY_HOST = process.env.NEXT_PUBLIC_PARTY_HOST ?? "localhost:8799";
const PING_MS = 20_000;
const LOG_MAX = 200;

export interface LogEntry {
  e: GameEvent;
  /** View right after the event's batch, and the one before it (null for the first). */
  v: PlayerView;
  prev: PlayerView | null;
}

export interface RoomSnapshot {
  status: "connecting" | "open" | "closed";
  seat: PlayerId | null;
  room: RoomView | null;
  game: { version: number; view: PlayerView; legal: Action[] } | null;
  /** Game events seen so far, oldest first (redacted for this seat), with the views around them. */
  log: LogEntry[];
  error: { reason: string; at: number } | null;
}

// Token per tab (sessionStorage): survives a refresh, but two tabs of the
// same browser stay two different players. Name is shared (localStorage).
const tokenKey = (code: string) => `tcg.token.${code}`;
export const savedName = () => (typeof localStorage === "undefined" ? "" : localStorage.getItem("tcg.name") ?? "");
export const saveName = (n: string) => localStorage.setItem("tcg.name", n);

export class RoomClient {
  private socket: PartySocket | null = null;
  private ping: ReturnType<typeof setInterval> | null = null;
  private listeners = new Set<() => void>();
  private seq = 0;
  snapshot: RoomSnapshot = { status: "connecting", seat: null, room: null, game: null, log: [], error: null };

  constructor(readonly code: string, private host = PARTY_HOST) {}

  connect() {
    if (this.socket) return;
    const socket = new PartySocket({ host: this.host, party: "room", room: this.code });
    socket.addEventListener("open", () => {
      this.set({ status: "open" });
      const token = sessionStorage.getItem(tokenKey(this.code)) ?? undefined;
      this.send({ t: "hello", name: savedName(), token });
    });
    // Ignore a socket we already replaced (React StrictMode mounts twice).
    socket.addEventListener("close", () => this.socket === socket && this.set({ status: "connecting" }));
    socket.addEventListener("message", (e: MessageEvent) => {
      if (this.socket !== socket) return;
      if (e.data === "pong") return;
      this.receive(JSON.parse(String(e.data)) as ServerMsg);
    });
    this.socket = socket;
    this.ping = setInterval(() => socket.readyState === WebSocket.OPEN && socket.send("ping"), PING_MS);
  }

  disconnect() {
    if (this.ping) clearInterval(this.ping);
    const s = this.socket;
    this.socket = null;
    s?.close();
    this.set({ status: "closed" });
  }

  send(msg: ClientMsg) {
    this.socket?.send(JSON.stringify(msg));
  }

  act(action: Action) {
    this.send({ t: "action", seq: ++this.seq, action });
  }

  private receive(m: ServerMsg) {
    switch (m.t) {
      case "welcome":
        sessionStorage.setItem(tokenKey(this.code), m.token);
        return this.set({ seat: m.seat });
      case "room":
        // Back in the lobby (rematch): the old game is gone.
        return this.set({ room: m.room, ...(m.room.phase === "lobby" ? { game: null, log: [] } : {}) });
      case "game": {
        const cur = this.snapshot.game;
        if (cur && m.version < cur.version) return; // stale, a newer one already arrived
        // A reconnect snapshot has no events, so the log just continues.
        return this.set({
          game: { version: m.version, view: m.view, legal: m.legal },
          log: [...this.snapshot.log, ...m.events.map((e) => ({ e, v: m.view, prev: cur?.view ?? null }))].slice(-LOG_MAX),
        });
      }
      case "error":
        return this.set({ error: { reason: m.reason, at: Date.now() } });
    }
  }

  private set(patch: Partial<RoomSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    this.listeners.forEach((l) => l());
  }

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  getSnapshot = () => this.snapshot;
}
