/**
 * Wire protocol between the browser and a room (plan §5). JSON over one
 * WebSocket per tab. The server is authoritative: clients send intents,
 * the server answers with redacted views. GameState never leaves the server.
 */

import type { CardData, DeckId } from "@/data/card-data";
import type { CoinId, DeckList } from "@/engine/deck";
import type { Action, GameEvent, PlayerId, PlayerView } from "@/engine";

/**
 * Bump when the server starts sending something an older page can't show
 * (a new prompt kind, a new view field it relies on). A page that sees a
 * newer number asks to be reloaded instead of rendering a broken board.
 */
export const PROTOCOL = 5;

/** Quick reactions, by id (the page picks how each looks). */
export const EMOTES = ["hi", "nice", "wow", "lol", "think", "sad", "angry", "gg"] as const;
export type EmoteId = (typeof EMOTES)[number];
/** Longest chat message, in characters. */
export const CHAT_MAX = 120;

/** One chat message: text or an emote, from a seat. `id` counts up per room. */
export interface ChatLine {
  id: number;
  from: PlayerId;
  at: number;
  text?: string;
  emote?: EmoteId;
}

export type RoomPhase = "lobby" | "playing" | "finished";

export type ClientMsg =
  /** First message on every (re)connect. `token` reclaims a seat. */
  | { t: "hello"; name: string; token?: string }
  /**
   * "random": the deck is drawn when the game starts (not even you know it until then).
   * "custom": your own `list` from the deck builder, checked against the server's card pack.
   */
  | { t: "pickDeck"; deck: DeckId | "random" | "custom"; list?: DeckList }
  /** Lock in (or unlock) the picked deck. The game starts when both seats are ready. */
  | { t: "ready"; ready: boolean }
  /** A game action. `seq` is echoed back in error/game messages. */
  | { t: "action"; seq: number; action: Action }
  /** After a finished game: both votes → back to the lobby with the same decks. */
  | { t: "rematch" }
  /** Signed in: a one-time ticket (POST /api/ticket) that tells the room whose history this seat's games go into. */
  | { t: "account"; ticket: string }
  /** A chat message: `text`, or one of the EMOTES. */
  | { t: "chat"; text?: string; emote?: EmoteId };

export interface SeatView {
  name: string;
  connected: boolean;
  hasDeck: boolean;
  ready: boolean;
  /** Your own deck always; the opponent's only once both boards are set up. */
  deck: DeckId | null;
  /** You picked a random deck (your own seat, in the lobby): `deck` is drawn at the start. */
  random?: boolean;
  /**
   * A custom deck: its name (shown when `deck` is), and `deck` is the official deck whose colours it borrows.
   * Its cover card's art and its coin's heads design, when shown.
   */
  custom?: { name: string; cover?: { image: string; small: string }; coin?: CoinId };
  /** The back of a custom deck's cards. The opponent sees it from the start of the game: it's on the table before their deck is known. */
  back?: string;
}

export interface RoomView {
  code: string;
  phase: RoomPhase;
  you: PlayerId | null;
  seats: [SeatView | null, SeatView | null];
  rematch: [boolean, boolean];
  /** Epoch ms after which a disconnected player forfeits, per seat (playing only). */
  forfeitAt: [number | null, number | null];
  /**
   * Chess clock (playing/finished): ms each player has left as of this message, and whose clock
   * is running. The page counts `running`'s time down from when the message arrived.
   */
  clock?: { left: [number, number]; running: PlayerId | null };
  /** How many people are watching right now. */
  watchers?: number;
}

export type ServerMsg =
  /** Your seat and the secret token to reclaim it after a reconnect. */
  | { t: "welcome"; seat: PlayerId; token: string; protocol?: number }
  /** Both seats are taken: you are watching (no hands, chat read-only). Room, game and chat messages follow. */
  | { t: "spectate"; protocol: number }
  | { t: "room"; room: RoomView }
  /**
   * The game as you may see it. `events` are only what just happened
   * (empty on reconnect); `legal` lists actions you can take now.
   * `history` (reconnect only): the recent events, redacted for you, with the version each one produced.
   */
  | { t: "game"; version: number; view: PlayerView; events: GameEvent[]; legal: Action[]; seq?: number; history?: { v: number; e: GameEvent }[] }
  | { t: "error"; reason: string; seq?: number }
  /**
   * Cards this game uses beyond the page's built-in ones (custom decks, C4),
   * with their art: your own deck's before the first game message, an opponent's card right before
   * the first message that shows it, and all of those again on reconnect.
   */
  | { t: "cards"; cards: CardData[]; art: Record<string, { image: string; small: string }> }
  /** New chat lines; `reset` (on connect): these are the room's recent chat, replacing what the page had. */
  | { t: "chat"; lines: ChatLine[]; reset?: true };
