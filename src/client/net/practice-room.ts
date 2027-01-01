/**
 * A room against the computer, entirely in this browser: the server's own room code (src/server/room.ts)
 * with you in seat 0 and the bot in seat 1. Every screen sees the same messages as in an online room.
 */
import { Bot, LEVELS, actorOf, type BotLevel, type BotLimits } from "@/bot/bot";
import type { BotAnswer, BotRequest } from "@/bot/bot.worker";
import { closeContext, openContext, sendReport } from "@/client/report";
import { countVisit } from "@/client/seen";
import type { DeckId } from "@/data/card-data";
import { legalActions, type Action, type GameState, type PlayerId } from "@/engine";
import type { DeckList } from "@/engine/deck";
import type { ClientMsg } from "@/server/protocol";
import { describeError, type Fault } from "@/server/reports";
import { handleMessage, newRoom, type HandleResult, type Outgoing, type RoomState } from "@/server/room";
import { RoomClient, savedName } from "./room-client";

export const PRACTICE = "LATIHAN";
/** What the computer plays: an official deck, one drawn at random, or one of your own. */
export type BotDeck = DeckId | "random" | DeckList;
const YOU: PlayerId = 0, BOT: PlayerId = 1;
const KEY = "tcg.practice";
/** The least time between two of its moves, so each can be followed. */
const GAP_MS = 650;
/** Moves wait for the board to finish showing the last one, but never longer than this (a hidden tab shows nothing). */
const SETTLE_MAX_MS = 30_000;

const random32 = () => crypto.getRandomValues(new Uint32Array(1))[0];
const env = () => ({ now: Date.now(), newSeed: random32, newToken: () => random32().toString(16) + random32().toString(16) });

/** The unfinished practice game of this tab, kept so a refresh doesn't end it. */
export function savedPractice(): RoomState | null {
  try {
    const r = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as RoomState | null;
    return r?.game && r.phase === "playing" ? r : null;
  } catch {
    return null;
  }
}
export const forgetPractice = () => sessionStorage.removeItem(KEY);

export class PracticeRoom extends RoomClient {
  override readonly solo = true;
  private room: RoomState;
  private limits: BotLimits;
  private worker: Worker | null = null;
  private local: Bot | null = null;
  /** The game the bot is set up for. */
  private started = "";
  private asked = 0;
  /** The position it is thinking about now. */
  private mulling: GameState | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private open = false;
  /** The latest version the board has finished showing. */
  private shown = -1;
  private movedAt = 0;

  /** `yourDeck`: played without asking, every game. */
  constructor(private botDeck: BotDeck, level: BotLevel, resume: RoomState | null = null, private yourDeck: DeckList | null = null) {
    super(PRACTICE);
    this.limits = LEVELS[level];
    this.room = resume ?? newRoom(PRACTICE, Date.now());
  }

  override connect() {
    if (this.open) return;
    this.open = true;
    openContext(this.board);
    // Dev-only handle for driving a practice game from the console.
    if (process.env.NODE_ENV === "development") (window as unknown as { __tcgPractice: PracticeRoom }).__tcgPractice = this;
    const seated = this.room.seats[YOU];
    this.set({ status: "open" });
    this.handle(null, { t: "hello", name: savedName(), ...(seated ? { token: seated.token } : {}) });
    if (!this.room.seats[BOT]) this.handle(null, { t: "hello", name: "Komputer" }, BOT);
    this.next();
  }

  override disconnect() {
    this.open = false;
    closeContext(this.board);
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.worker?.terminate();
    this.worker = null;
    this.mulling = null;
    this.started = "";
  }

  override send(msg: ClientMsg) {
    // Answers come after the call, as they would from a server.
    queueMicrotask(() => {
      if (!this.open) return;
      this.handle(YOU, msg);
      this.next();
    });
  }

  /** The board has shown this version to its end: the bot may go on. */
  settled = (version: number) => {
    this.shown = version;
    this.next();
  };

  /** For a problem report. The whole game is on this device anyway, so it can be sent as it is. */
  private board = () => ({ ...(this.room.game ? { state: this.room.game } : {}), ...(this.room.pinned ? { pinned: this.room.pinned } : {}) });
  private fault = (f: Fault) => sendReport({ ...(this.room.pinned ? { pinned: this.room.pinned } : {}), ...f });

  /** One message into the room, and what comes out of it for you to the page. */
  private handle(seat: PlayerId | null, msg: ClientMsg, from: PlayerId = seat ?? YOU) {
    const { game, phase } = this.room;
    let res: HandleResult;
    try {
      res = handleMessage(this.room, seat, msg, env());
    } catch (e) {
      const action = msg.t === "action" ? msg.action : undefined;
      this.fault({ kind: "crash", ...describeError(e), ...(game ? { state: game } : {}), ...(seat !== null ? { player: seat } : {}), ...(action ? { action } : {}) });
      Object.assign(this.room, { game, phase });
      if (from === YOU) this.receive({ t: "error", reason: "Langkah ini gagal diproses. Coba langkah lain.", ...(msg.t === "action" ? { seq: msg.seq } : {}) });
      return;
    }
    if (res.fault) this.fault(res.fault);
    // Nobody is hurried against the computer.
    delete this.room.clock;
    if (res.seat === YOU || res.seat === BOT) this.room.seats[res.seat]!.disconnectedAt = null;
    const mine = (o: Outgoing) => o.to === YOU || (o.to === "sender" && from === YOU);
    for (const o of res.out) if (mine(o)) this.receive(o.msg.t === "room" ? { ...o.msg, room: { ...o.msg.room, clock: undefined } } : o.msg);
    if (phase === "lobby" && this.room.phase === "playing") countVisit("play", "bot");
    if (phase === "playing" && this.room.phase === "finished" && this.room.game?.winReason !== "concede") countVisit("bot-end");
    if (!res.dirty) return;
    try {
      if (this.room.phase === "playing") sessionStorage.setItem(KEY, JSON.stringify(this.room));
      else forgetPractice();
    } catch { /* storage full or blocked: only a refresh would miss it */ }
  }

  /** Whatever the computer has to do next, if anything. */
  private next() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.open) return;
    const { room } = this, seat = room.seats[BOT];
    if (!seat) return;
    if (room.phase === "lobby") {
      const d = this.botDeck;
      if (!seat.deck && !seat.random) this.handle(BOT, typeof d === "object" ? { t: "pickDeck", deck: "custom", list: d } : { t: "pickDeck", deck: d });
      // An own deck that's no longer legal: any other will do.
      if (!seat.deck && !seat.random) this.handle(BOT, { t: "pickDeck", deck: "random" });
      if (!seat.ready) this.handle(BOT, { t: "ready", ready: true });
      if (this.yourDeck && !room.seats[YOU]!.ready) {
        this.handle(YOU, { t: "pickDeck", deck: "custom", list: this.yourDeck });
        // Not legal after all: you pick one yourself, with the reason on screen.
        if (room.seats[YOU]!.deck) this.handle(YOU, { t: "ready", ready: true });
        else this.yourDeck = null;
      }
      if ((room.phase as RoomState["phase"]) === "playing") this.next();
      return;
    }
    if (room.phase === "finished") {
      if (!room.rematch[BOT]) this.handle(BOT, { t: "rematch" });
      // Both want another game: back in the lobby, the bot locks its deck again.
      if ((room.phase as RoomState["phase"]) === "lobby") this.next();
      return;
    }
    const g = room.game;
    if (!g || actorOf(g) !== BOT || this.mulling === g) return;
    const id = ++this.asked;
    const wait = Math.max(0, this.movedAt + GAP_MS - Date.now());
    // The coin toss has its own screen, which doesn't report back.
    const seen = g.phase === "chooseFirst" ? 3200 : this.shown >= g.version ? wait : SETTLE_MAX_MS;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.mulling = g;
      void this.think(g, id).then((action) => {
        if (this.mulling === g) this.mulling = null;
        if (!this.open || id !== this.asked || this.room.game !== g) return;
        this.movedAt = Date.now();
        this.handle(BOT, { t: "action", seq: 0, action });
        // Turned down (already reported): anything else that works, so the game goes on.
        for (const a of this.room.game === g ? legalActions(g, BOT) : []) {
          if (this.room.game !== g) break;
          if (a.type !== "concede") this.handle(BOT, { t: "action", seq: 0, action: a });
        }
        if (this.room.game === g) return;
        this.next();
      });
    }, seen);
  }

  private think(g: GameState, id: number): Promise<Action> {
    const game = this.room.match?.id ?? "?";
    if (this.started !== game) {
      this.started = game;
      const start: BotRequest = { t: "start", me: BOT, seed: random32(), limits: this.limits, pinned: this.room.pinned };
      this.local = new Bot(BOT, start.seed, { ...this.limits, ms: 120 });
      try {
        this.worker ??= new Worker(new URL("../../bot/bot.worker.ts", import.meta.url), { type: "module" });
        this.worker.postMessage(start);
      } catch {
        this.worker = null;
      }
    }
    const { worker, local } = this;
    // Without a worker it thinks here, and shorter.
    const here = (): Action => {
      try {
        return local!.choose(g);
      } catch (e) {
        this.fault({ kind: "bot", ...describeError(e), state: g, player: BOT });
        return legalActions(g, BOT).find((a) => a.type !== "concede") ?? { type: "concede" };
      }
    };
    if (!worker) return Promise.resolve(here());
    return new Promise((done) => {
      const finish = (a: Action) => {
        worker.removeEventListener("message", onMessage);
        worker.removeEventListener("error", onError);
        done(a);
      };
      const onMessage = (e: MessageEvent<BotAnswer>) => { if (e.data.id === id) finish(e.data.action); };
      const onError = (e: ErrorEvent) => {
        e.preventDefault();
        if (e.message) this.fault({ kind: "bot", message: e.message, state: g, player: BOT });
        if (this.worker === worker) this.worker = null;
        finish(here());
      };
      worker.addEventListener("message", onMessage);
      worker.addEventListener("error", onError);
      worker.postMessage({ t: "choose", id, state: g } satisfies BotRequest);
    });
  }
}
