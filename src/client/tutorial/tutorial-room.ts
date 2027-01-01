/** The guided first game, in this browser: every screen sees it as a room, like the practice games. */
import { closeContext, openContext } from "@/client/report";
import { countVisit } from "@/client/seen";
import { RoomClient } from "@/client/net/room-client";
import { eventsFor, viewFor, type Action, type GameEvent, type GameState, type PlayerId } from "@/engine";
import type { ClientMsg, SeatView } from "@/server/protocol";
import { foeMove, FOE, openTutorial, playTutorial, STEPS, TUTORIAL_DECKS, tutorialLegal, YOU, yourMove } from "./script";

const CODE = "BELAJAR";
/** Between two of the opponent's moves, so each can be followed. */
const GAP_MS = 900;

/** Where the lesson is. A new object whenever it changes. */
export interface Guide {
  /** Index into STEPS; past the end when the game is over. */
  at: number;
  /** The step can be told: the board has shown everything up to here, and no effect waits for your choice. */
  ready: boolean;
  /** What went wrong with the last try, if anything. */
  nudge: string | null;
}

export class TutorialRoom extends RoomClient {
  override readonly solo = true;
  private game: GameState;
  private opening: GameEvent[];
  private open = false;
  private shown = -1;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** The step's move is made, but an effect of it still waits for a choice. */
  private done = false;
  guide: Guide = { at: 0, ready: false, nudge: null };

  constructor() {
    super(CODE);
    const { state, events } = openTutorial();
    this.game = state;
    this.opening = events;
  }

  override connect() {
    if (this.open) return;
    this.open = true;
    openContext(this.board);
    // Dev-only handle for driving the lesson from the console.
    if (process.env.NODE_ENV === "development") (window as unknown as { __tcgTutorial: TutorialRoom }).__tcgTutorial = this;
    countVisit("play", "learn");
    this.welcomed = true;
    this.set({ status: "open", seat: YOU });
    this.tellRoom();
    if (!this.snapshot.game) this.tell(this.opening);
    this.next();
  }

  override disconnect() {
    this.open = false;
    closeContext(this.board);
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  override act(a: Action): boolean {
    if (a.type === "setup" && !a.bench.length) {
      this.setGuide({ nudge: "Taruh juga Carvanha kedua di Bangku. Kalau Pokémon di Arena KO dan Bangkumu kosong, kamu langsung kalah." });
      return false;
    }
    return super.act(a);
  }

  override send(msg: ClientMsg) {
    if (msg.t !== "action") return;
    // Answers come after the call, as they would from a server.
    queueMicrotask(() => this.open && this.play(YOU, msg.action, msg.seq));
  }

  /** On from a step that was only to be read. */
  read = () => {
    if (STEPS[this.guide.at]?.kind !== "read" || !this.guide.ready) return;
    this.advance();
    this.next();
  };

  /** The board has shown this version to its end. */
  settled = (version: number) => {
    this.shown = Math.max(this.shown, version);
    this.next();
  };

  private board = () => ({ state: this.game });

  private play(p: PlayerId, a: Action, seq?: number) {
    const r = playTutorial(this.game, p, a);
    if (!r.ok) return this.receive({ t: "error", reason: r.error, ...(seq !== undefined ? { seq } : {}) });
    this.game = r.state;
    const step = STEPS[this.guide.at];
    if (p === YOU && step?.kind === "do" && a.type !== "resolvePrompt" && (step.ends?.(a) ?? true)) this.done = true;
    const choosing = r.state.pending[0]?.player === YOU;
    if (p === YOU && this.done && !choosing) this.advance();
    else if (step?.kind === "foe" && yourMove(r.state)) this.advance();
    else this.setGuide({ ready: false, nudge: null });
    this.tell(r.events, seq);
    if (r.state.phase === "finished") {
      this.tellRoom();
      countVisit("learn-end");
    }
    this.next();
  }

  private advance() {
    this.done = false;
    this.setGuide({ at: this.guide.at + 1, ready: false, nudge: null });
    // Same board, other moves open.
    const { game } = this.snapshot;
    if (game && game.version === this.game.version) this.set({ game: { ...game, legal: tutorialLegal(STEPS[this.guide.at], this.game) } });
  }

  private setGuide(g: Partial<Guide>) {
    this.guide = { ...this.guide, ...g };
    this.set({});
  }

  private tell(events: GameEvent[], seq?: number) {
    const s = this.game;
    this.receive({
      t: "game", version: s.version, view: viewFor(s, YOU), events: eventsFor(events, YOU), legal: tutorialLegal(STEPS[this.guide.at], s),
      ...(seq !== undefined ? { seq } : {}),
    });
  }

  private tellRoom() {
    const seat = (p: PlayerId, name: string): SeatView => ({ name, connected: true, hasDeck: true, ready: true, deck: TUTORIAL_DECKS[p] });
    this.receive({
      t: "room",
      room: {
        code: CODE, phase: this.game.phase === "finished" ? "finished" : "playing", you: YOU,
        seats: [seat(YOU, "Kamu"), seat(FOE, "Lawan")], rematch: [false, false], forfeitAt: [null, null],
      },
    });
  }

  /** Once the board is still: tell the step, or let the opponent move. */
  private next() {
    if (!this.open || this.shown < this.game.version) return;
    if (STEPS[this.guide.at]?.kind !== "foe") {
      if (!this.guide.ready && this.game.pending[0]?.player !== YOU) this.setGuide({ ready: true });
      return;
    }
    this.timer ??= setTimeout(() => {
      this.timer = null;
      if (this.open && !yourMove(this.game)) this.play(FOE, foeMove(this.game));
    }, GAP_MS);
  }
}
