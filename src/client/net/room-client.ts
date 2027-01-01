/**
 * Browser side of the room protocol: one PartySocket per room with
 * auto-reconnect, the seat token kept per tab, and a plain snapshot object
 * for React's useSyncExternalStore. The server is authoritative; this only
 * mirrors the latest room/game messages it received.
 */
import PartySocket from "partysocket";
import type { Action, GameEvent, PlayerId, PlayerView } from "@/engine";
import { registerCards } from "@/engine/catalog";
import { closeContext, openContext } from "@/client/report";
import { countVisit } from "@/client/seen";
import { LinkWatch } from "./link-watch";
import { registerArt } from "@/client/ui/game/model";
import { warmCards } from "@/client/ui/game/card-art";
import { PROTOCOL, type ChatLine, type ClientMsg, type EmoteId, type RoomView, type ServerMsg } from "@/server/protocol";

export const PARTY_HOST = process.env.NEXT_PUBLIC_PARTY_HOST ?? "localhost:8799";

/** Dev builds only: `?party=localhost:8800` sends this tab's room traffic elsewhere (scripts/slow-proxy.ts). */
export function roomHost(): string {
  if (process.env.NODE_ENV === "production" || typeof location === "undefined") return PARTY_HOST;
  return new URLSearchParams(location.search).get("party") ?? PARTY_HOST;
}
/** Ping this often; a ping still unanswered at the next one means the link is dead (reconnect). */
const PING_MS = 10_000;
/** A slow phone link may need this long to connect; giving up sooner (4 s by default) would never get there. */
const CONNECT_MS = 10_000;
const LOG_MAX = 200;

export interface LogEntry {
  e: GameEvent;
  /** View right after the event's batch, and the one before it (null for the first). */
  v: PlayerView;
  prev: PlayerView | null;
  /** Restored from the server's history after a refresh: text for the log only, never animated. */
  replayed?: true;
}

/** History entries only know their version, so they borrow the current view (good enough for log text). */
function replayed(history: { v: number; e: GameEvent }[], view: PlayerView): LogEntry[] {
  return history.slice(-LOG_MAX).map(({ v, e }) => ({ e, v: { ...view, version: v }, prev: null, replayed: true }));
}

export interface RoomSnapshot {
  status: "connecting" | "open" | "closed";
  seat: PlayerId | null;
  room: RoomView | null;
  game: { version: number; view: PlayerView; legal: Action[] } | null;
  /** Game events seen so far, oldest first (redacted for this seat), with the views around them. */
  log: LogEntry[];
  /** The room's recent chat, oldest first. */
  chat: ChatLine[];
  error: { reason: string; at: number } | null;
  /** The room runs a newer protocol than this page: it needs a reload. */
  stale?: boolean;
  /** An action was sent and its answer hasn't arrived yet; further actions are ignored until it does. */
  sending?: boolean;
  /** Both seats were taken: this tab watches (no hand, can't act or chat). */
  spectator?: boolean;
  /** A finished game being watched again (Replay): both hands may be shown, and nothing is live. */
  replay?: boolean;
  /** When the latest room message (and its `clock`) arrived, by this page's clock. */
  roomAt?: number;
}

// Token per tab (sessionStorage): survives a refresh, but two tabs of the
// same browser stay two different players. Name is shared (localStorage).
const tokenKey = (code: string) => `tcg.token.${code}`;
export const savedName = () => (typeof localStorage === "undefined" ? "" : localStorage.getItem("tcg.name") ?? "");
export const saveName = (n: string) => localStorage.setItem("tcg.name", n);

export class RoomClient {
  private socket: PartySocket | null = null;
  private ping: ReturnType<typeof setInterval> | null = null;
  private watch: LinkWatch;
  private listeners = new Set<() => void>();
  private seq = 0;
  /** Seat confirmed (welcome) on the current socket; until then messages wait in `held`. */
  /** Against the computer: nobody to chat with. */
  readonly solo: boolean = false;
  protected welcomed = false;
  protected held: ClientMsg[] = [];
  /** Seq of the action waiting for its answer, if any. */
  private awaiting: number | null = null;
  /** Last time anything (a message or a pong) arrived on the current socket. */
  private heardAt = 0;
  private pingedAt = 0;
  /** For a problem report: the last action sent. */
  private lastAction: Action | null = null;
  private about = () => ({ shown: this.snapshot.game?.view, ...(this.lastAction ? { action: this.lastAction } : {}) });
  snapshot: RoomSnapshot = { status: "connecting", seat: null, room: null, game: null, log: [], chat: [], error: null };

  /** `ticket` proves who is signed in, so the game goes into their history (null for a guest). */
  constructor(readonly code: string, private ticket?: () => Promise<string | null>, private host = roomHost()) {
    this.watch = new LinkWatch("Room", host);
  }

  connect() {
    if (this.socket) return;
    openContext(this.about);
    this.watch.start();
    const socket = new PartySocket({ host: this.host, party: "room", room: this.code, connectionTimeout: CONNECT_MS });
    socket.addEventListener("open", () => {
      this.heardAt = this.pingedAt = Date.now();
      this.watch.open();
      this.set({ status: "open" });
      const token = sessionStorage.getItem(tokenKey(this.code)) ?? undefined;
      this.send({ t: "hello", name: savedName(), token });
    });
    // Ignore a socket we already replaced (React StrictMode mounts twice).
    socket.addEventListener("close", () => {
      if (this.socket !== socket) return;
      this.welcomed = false;
      this.watch.failed();
      this.set({ status: "connecting" });
    });
    socket.addEventListener("message", (e: MessageEvent) => {
      if (this.socket !== socket) return;
      this.heardAt = Date.now();
      if (e.data === "pong") return;
      this.receive(JSON.parse(String(e.data)) as ServerMsg);
    });
    this.socket = socket;
    window.addEventListener("pagehide", this.leave);
    window.addEventListener("pageshow", this.back);
    // A link can die without a close event (phone sleeps, network switches): the
    // socket still looks open but nothing arrives. No answer since the last ping → reconnect.
    this.ping = setInterval(() => {
      if (socket.readyState !== WebSocket.OPEN) return;
      if (this.pingedAt && this.heardAt < this.pingedAt) {
        this.pingedAt = 0;
        return socket.reconnect();
      }
      this.pingedAt = Date.now();
      socket.send("ping");
    }, PING_MS);
  }

  /**
   * The browser may keep a page you leave in memory for its back button, socket and all: the opponent would
   * wait for someone who's gone. So it's closed on the way out, and opened again if you do come back.
   */
  private leave = () => this.socket?.close();
  private back = (e: PageTransitionEvent) => { if (e.persisted) this.socket?.reconnect(); };

  disconnect() {
    window.removeEventListener("pagehide", this.leave);
    window.removeEventListener("pageshow", this.back);
    this.watch.stop();
    if (this.ping) clearInterval(this.ping);
    const s = this.socket;
    this.socket = null;
    closeContext(this.about);
    s?.close();
    this.set({ status: "closed" });
  }

  /**
   * Everything but hello waits for the seat to be confirmed: PartySocket flushes
   * its own queue *before* our open handler sends hello, so a click made while
   * reconnecting would reach the server seatless and be dropped.
   */
  send(msg: ClientMsg): void {
    if (msg.t !== "hello" && !this.welcomed) return void this.held.push(msg);
    this.socket?.send(JSON.stringify(msg));
  }

  /**
   * One action at a time: a second tap while the first is on its way (a slow
   * link makes people tap again) would reach the server after the board
   * changed and come back as a confusing error. Returns whether it was sent.
   */
  act(action: Action): boolean {
    if (this.awaiting !== null || this.snapshot.spectator) return false;
    this.lastAction = action;
    this.awaiting = ++this.seq;
    this.set({ sending: true });
    this.send({ t: "action", seq: this.seq, action });
    return true;
  }

  /** Say something to the room: a line of text, or an emote. */
  say(msg: { text: string } | { emote: EmoteId }) {
    if (this.snapshot.spectator) return;
    this.send({ t: "chat", ...msg });
  }

  /** Tell the room whose seat this is. Without it (a guest, no network) the game just isn't kept. */
  private async link() {
    const socket = this.socket;
    const ticket = await this.ticket?.().catch(() => null);
    if (ticket && socket && socket === this.socket && this.welcomed) this.send({ t: "account", ticket });
  }

  private settle(seq: number | undefined) {
    if (seq !== undefined && seq === this.awaiting) {
      this.awaiting = null;
      this.set({ sending: false });
    }
  }

  protected receive(m: ServerMsg) {
    switch (m.t) {
      case "welcome":
        sessionStorage.setItem(tokenKey(this.code), m.token);
        this.welcomed = true;
        // An action sent on the socket that died may never be answered: unless it's
        // still held (it goes out now), stop waiting; the fresh snapshot says what happened.
        if (this.awaiting !== null && !this.held.some((h) => h.t === "action" && h.seq === this.awaiting)) {
          this.awaiting = null;
        }
        this.set({ seat: m.seat, stale: (m.protocol ?? 0) > PROTOCOL, sending: this.awaiting !== null });
        for (const h of this.held.splice(0)) this.send(h);
        void this.link();
        return;
      case "spectate":
        // Watching: no seat, no token to keep, nothing of ours to send.
        this.welcomed = true;
        this.held = [];
        this.awaiting = null;
        return this.set({ seat: null, spectator: true, stale: m.protocol > PROTOCOL, sending: false });
      case "room":
        this.watch.stop();
        if (!this.solo && m.room.you !== null && m.room.phase === "playing") countVisit("play", "online");
        // Back in the lobby (rematch): the old game is gone.
        return this.set({ room: m.room, roomAt: Date.now(), ...(m.room.phase === "lobby" ? { game: null, log: [] } : {}) });
      case "game": {
        const cur = this.snapshot.game;
        this.settle(m.seq);
        if (cur && m.version < cur.version) return; // stale, a newer one already arrived
        // A reconnect snapshot has no events but the room's recent history: a fresh tab (refresh) takes all of it,
        // a tab that kept its log adds what it missed while it was away.
        const missed = m.history ? (cur ? m.history.filter((h) => h.v > cur.version) : m.history) : [];
        const log = m.history && !this.snapshot.log.length ? replayed(m.history, m.view)
          : [...this.snapshot.log, ...replayed(missed, m.view), ...m.events.map((e) => ({ e, v: m.view, prev: cur?.view ?? null }))].slice(-LOG_MAX);
        return this.set({ game: { version: m.version, view: m.view, legal: m.legal }, log });
      }
      case "cards":
        // A custom deck's cards: the board looks them up by key like the built-in ones.
        registerCards(m.cards);
        registerArt(m.art);
        warmCards(Object.keys(m.art));
        return;
      case "chat":
        return this.set({ chat: m.reset ? m.lines : [...this.snapshot.chat, ...m.lines].slice(-LOG_MAX) });
      case "error":
        this.settle(m.seq);
        return this.set({ error: { reason: m.reason, at: Date.now() } });
    }
  }

  protected set(patch: Partial<RoomSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    this.listeners.forEach((l) => l());
  }

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  getSnapshot = () => this.snapshot;
}
