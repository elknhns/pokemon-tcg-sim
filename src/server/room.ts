/**
 * One room, transport-agnostic (plan §7: `server/room.ts`). The Durable
 * Object only stores RoomState, tracks which seat each socket belongs to,
 * and delivers the messages these functions return. Everything here is
 * plain data + pure-ish functions so it runs in Vitest without Cloudflare.
 */

import type { DeckId } from "@/data/card-data";
import packJson from "@/data/generated/cardpack.json";
import { applyAction, boardsUp, DECK_IDS, createGame, eventsFor, legalActions, viewFor, type Action, type GameEvent, type GameState, type PlayerId, type Viewer } from "@/engine";
import { cleanDeckList, coverOf, lookFor, type DeckList, type DeckSpec } from "@/engine/deck";
import { checkDeck, mergeDefs, packIndex, pinDeck, registerPinned, type CardPack, type PinnedDefs } from "@/engine/platform/cardpack";
import { describeError, type Fault } from "./reports";
import { diff, type MatchSummary, type ReplayStep } from "./replay";
import { metaOf } from "./stats";
import { CHAT_MAX, EMOTES, PROTOCOL, type ChatLine, type ClientMsg, type RoomPhase, type RoomView, type SeatView, type ServerMsg } from "./protocol";

/** The card pack custom decks are checked against and pinned from (C4). */
export const PACK = packJson as unknown as CardPack;
const PACK_INDEX = packIndex(PACK);

/** A disconnected player forfeits after this long (playing only). */
export const FORFEIT_MS = 5 * 60_000;
/** A lobby seat whose player left can be taken by someone else after this long. */
export const LOBBY_SEAT_TTL_MS = 2 * 60_000;
/** An idle, empty room deletes its storage after this long. */
export const ROOM_TTL_MS = 24 * 60 * 60_000;
/** Each player's thinking time for a whole game (chess clock); running out loses. */
export const CLOCK_MS = 25 * 60_000;

/** A socket in the room: a seat, or a spectator ("watch"). */
export type Member = PlayerId | "watch";

/** Chess clock: ms left per seat as of `since`, and whose time is running. */
export interface Clock {
  left: [number, number];
  who: PlayerId | null;
  since: number;
}

export interface Seat {
  token: string;
  name: string;
  deck: DeckId | null;
  /** Picked "random": `deck` is drawn when each game starts. */
  random?: boolean;
  /** Picked their own list (C4): `deck` is the official deck whose art it borrows. */
  custom?: DeckList;
  ready: boolean;
  /** When the last socket of this seat closed; null while connected. */
  disconnectedAt: number | null;
  /** The signed-in account playing this seat: finished games go into its history. */
  userId?: string;
}

export interface RoomState {
  code: string;
  phase: RoomPhase;
  seats: [Seat | null, Seat | null];
  game: GameState | null;
  /** The game's latest events (unredacted, tagged with the version they produced), so a reconnect gets its log back. */
  history?: { v: number; e: GameEvent }[];
  rematch: [boolean, boolean];
  lastActivity: number;
  /** Recent chat, oldest first (kept across rematches). */
  chat?: ChatLine[];
  /** When each seat last chatted, to slow down spam. */
  chatAt?: [number, number];
  /** Card definitions the running game's custom decks use, copied from the pack at the start (pinned). */
  pinned?: PinnedDefs;
  /** Pinned card keys each socket group has been sent this game: the opponent's only once they were shown to it. */
  sent?: Partial<Record<Member, string[]>>;
  /** The running (or last) game's chess clock. */
  clock?: Clock;
  /** The running (or last) game, for the match history. */
  match?: { id: string; startedAt: number };
  /** Spectator sockets open now; the transport keeps it in step with its connections (setWatchers). */
  watchers?: number;
}

/** Chat lines kept for reconnects. */
const CHAT_KEEP = 50;
/** A seat's next message is dropped if it comes sooner than this. */
export const CHAT_GAP_MS = 600;

/** Events kept for reconnects; a full game is ~400–900, the log shows the recent ones. */
const HISTORY_MAX = 200;

function record(r: RoomState, events: GameEvent[]): void {
  if (!r.game) return;
  const v = r.game.version;
  r.history = [...(r.history ?? []), ...events.map((e) => ({ v, e }))].slice(-HISTORY_MAX);
}

/** Side effects the transport supplies (time, randomness, who is online). */
export interface RoomEnv {
  now: number;
  newToken: () => string;
  newSeed: () => number;
}

/** Where a message goes: the socket that sent the request, every socket of a seat, or every spectator. */
export type Outgoing = { to: "sender" | Member; msg: ServerMsg };

export interface HandleResult {
  out: Outgoing[];
  /** Set when a hello assigned the sender to a seat, or made it a spectator. */
  seat?: Member;
  /** State changed: persist it. */
  dirty: boolean;
  /** The game moved on: add this to its replay (the first step of a game starts a new one). */
  step?: ReplayStep;
  /** The engine went wrong: report it. */
  fault?: Fault;
}

export function newRoom(code: string, now: number): RoomState {
  return { code, phase: "lobby", seats: [null, null], game: null, rematch: [false, false], lastActivity: now };
}

const SEATS: PlayerId[] = [0, 1];

// ------------------------------------------------------------- history

/** The replay step that took the game from `before` to where it is now. */
const replayStep = (r: RoomState, before: GameState | null, player: PlayerId | null, action: Action | null, events: GameEvent[], now: number): ReplayStep =>
  ({ player, action, at: now - (r.match?.startedAt ?? now), events, change: diff(before, r.game) });

/** Which account sits in a seat (from a ticket the transport checked). */
export function linkAccount(r: RoomState, seat: PlayerId, userId: string): void {
  const s = r.seats[seat];
  if (s) s.userId = userId;
}

/**
 * The finished game to keep, or null when there's none. Between guests (`users` empty) only what the deck
 * statistics need goes with it: no names, not theirs and not their decks'.
 */
export function finishedMatch(r: RoomState, now: number): { summary: MatchSummary; users: { seat: PlayerId; userId: string }[] } | null {
  const g = r.game;
  if (!g || g.phase !== "finished" || !r.match || g.winner === null || !g.winReason) return null;
  const users = SEATS.flatMap((seat) => (r.seats[seat]?.userId ? [{ seat, userId: r.seats[seat]!.userId! }] : []));
  const seats = r.seats.map((s) => {
    const meta = s!.custom && metaOf(s!.custom);
    if (!users.length) return { name: "", deck: s!.deck!, ...(s!.custom ? { custom: { name: "", meta } } : {}) };
    return { name: s!.name, deck: s!.deck!, ...(s!.custom ? { custom: { ...customLook(s!.custom), meta } } : {}), ...(s!.custom?.back ? { back: s!.custom.back } : {}) };
  }) as MatchSummary["seats"];
  return { users, summary: { ...r.match, finishedAt: now, turns: g.turn, winner: g.winner, reason: g.winReason, seats } };
}
const cleanName = (n: unknown) => (typeof n === "string" ? n.trim().replace(/\s+/g, " ").slice(0, 20) : "") || "Pemain";

// ------------------------------------------------------------------ views

export function roomView(r: RoomState, you: PlayerId | null): RoomView {
  const started = r.phase !== "lobby";
  // The opponent's deck stays secret until both boards are set up.
  const shown = started && !!r.game && boardsUp(r.game);
  return {
    code: r.code,
    phase: r.phase,
    you,
    seats: r.seats.map((s, i) =>
      s && {
        name: s.name,
        connected: s.disconnectedAt === null,
        hasDeck: s.deck !== null || !!s.random,
        ready: s.ready,
        deck: shown || i === you ? s.deck : null,
        ...(i === you && !started && s.random ? { random: true } : {}),
        ...((shown || i === you) && s.custom ? { custom: customLook(s.custom) } : {}),
        ...((started || i === you) && s.custom?.back ? { back: s.custom.back } : {}),
      }) as RoomView["seats"],
    rematch: r.rematch,
    forfeitAt: r.seats.map((s) =>
      r.phase === "playing" && s?.disconnectedAt != null ? s.disconnectedAt + FORFEIT_MS : null) as RoomView["forfeitAt"],
    ...(r.watchers ? { watchers: r.watchers } : {}),
    ...(started && r.clock ? { clock: { left: [...r.clock.left] as [number, number], running: r.clock.who } } : {}),
  };
}

// ------------------------------------------------------------------ clock

/**
 * Whose decision the game waits on: the first pending prompt's owner, else (setup) the first
 * player still placing Pokémon, else the player whose turn it is. Null once it's over.
 */
function waitingOn(g: GameState): PlayerId | null {
  if (g.phase === "finished") return null;
  if (g.pending.length) return g.pending[0].player;
  if (g.phase === "setup") return SEATS.find((p) => !g.players[p].setupDone) ?? null;
  return g.current;
}

/**
 * Charge the time since the last tick to whoever was thinking, then run the clock of whoever the
 * game waits on now. Called before every view is built, so `left` is always "as of now".
 */
function tick(r: RoomState, now: number): void {
  const c = r.clock;
  if (!c) return;
  if (c.who !== null) c.left[c.who] = Math.max(0, c.left[c.who] - (now - c.since));
  c.since = now;
  c.who = r.phase === "playing" && r.game ? waitingOn(r.game) : null;
}

function gameMsg(game: GameState, seat: Member, events: GameEvent[], seq?: number, history?: RoomState["history"]): ServerMsg {
  const viewer: Viewer = seat === "watch" ? "spectator" : seat;
  return {
    t: "game", version: game.version, view: viewFor(game, viewer), events: eventsFor(events, viewer),
    legal: seat === "watch" ? [] : legalActions(game, seat), ...(seq !== undefined ? { seq } : {}),
    ...(history ? { history: history.map(({ v, e }) => ({ v, e: eventsFor([e], viewer)[0] })) } : {}),
  };
}

/** Room view to every seat and spectator, plus the game view if `events` is given. */
function broadcast(r: RoomState, events?: GameEvent[], actor?: { seat: PlayerId; seq: number }): Outgoing[] {
  const out: Outgoing[] = [];
  for (const p of [...SEATS.filter((p) => r.seats[p]), "watch" as const]) {
    out.push({ to: p, msg: { t: "room", room: roomView(r, p === "watch" ? null : p) } });
    if (events && r.game) {
      const msg = gameMsg(r.game, p, events, actor?.seat === p ? actor.seq : undefined);
      out.push(...newCards(r, p, msg).map((m) => ({ to: p, msg: m })), { to: p, msg });
    }
  }
  return out;
}

/** The same action, whatever order its fields came in. */
function sameAction(a: Action, b: Action): boolean {
  const flat = (x: unknown): string => (Array.isArray(x) ? `[${x.map(flat).join()}]`
    : x && typeof x === "object" ? `{${Object.entries(x).filter(([, v]) => v !== undefined).sort(([p], [q]) => (p < q ? -1 : 1)).map(([k, v]) => `${k}:${flat(v)}`).join()}}`
    : JSON.stringify(x));
  return flat(a) === flat(b);
}

/** A game that isn't over but offers neither player anything except giving up. */
const isStuck = (g: GameState) => g.phase !== "finished" && SEATS.every((p) => legalActions(g, p).every((a) => a.type === "concede"));

/** Every pinned key a message mentions, wherever it sits (values and object keys alike). */
function keysIn(x: unknown, pinned: ReadonlySet<string>, out = new Set<string>()): Set<string> {
  if (typeof x === "string") {
    if (pinned.has(x)) out.add(x);
  } else if (Array.isArray(x)) {
    for (const y of x) keysIn(y, pinned, out);
  } else if (x && typeof x === "object") {
    for (const [k, y] of Object.entries(x)) {
      if (pinned.has(k)) out.add(k);
      keysIn(y, pinned, out);
    }
  }
  return out;
}

/**
 * The pinned cards `seat` needs to draw `msg` (already redacted for it) and doesn't have yet, as a message
 * to send first. Its own deck comes whole; an opponent's card only when a message first shows it, so the
 * page never holds the opponent's list. `again`: a fresh page, which needs all it was sent before too.
 */
function newCards(r: RoomState, seat: Member, msg: ServerMsg, again = false): ServerMsg[] {
  if (!r.pinned || !r.game) return [];
  const pinned = new Set(r.pinned.cards.map((c) => c.key));
  const had = new Set(r.sent?.[seat]);
  const need = keysIn(msg, pinned);
  if (seat !== "watch") for (const c of Object.values(r.game.cards)) if (c.owner === seat && pinned.has(c.key)) need.add(c.key);
  const all = new Set([...had, ...need]);
  if (all.size > had.size) (r.sent ??= {})[seat] = [...all];
  const send = again ? all : new Set([...need].filter((k) => !had.has(k)));
  if (!send.size) return [];
  return [{
    t: "cards", cards: r.pinned.cards.filter((c) => send.has(c.key)),
    art: Object.fromEntries(Object.entries(r.pinned.art).filter(([k]) => send.has(k))),
  }];
}

/** Make the room's pinned cards known to this isolate (after a wake-up or deploy). Idempotent. */
function hydrate(r: RoomState): void {
  if (r.pinned) registerPinned(r.pinned);
}

/** Everything a (re)connecting socket needs to render the room. */
function snapshot(r: RoomState, seat: Member): Outgoing[] {
  const out: Outgoing[] = [{ to: "sender", msg: { t: "room", room: roomView(r, seat === "watch" ? null : seat) } }];
  out.push({ to: "sender", msg: { t: "chat", lines: r.chat ?? [], reset: true } });
  if (r.game) {
    const msg = gameMsg(r.game, seat, [], undefined, r.history ?? []);
    out.push(...[...newCards(r, seat, msg, true), msg].map((m): Outgoing => ({ to: "sender", msg: m })));
  }
  return out;
}

const error = (reason: string, seq?: number): HandleResult => ({
  out: [{ to: "sender", msg: { t: "error", reason, ...(seq !== undefined ? { seq } : {}) } }],
  dirty: false,
});

// --------------------------------------------------------------- messages

/**
 * Handle one client message. `seat` is the seat this socket already holds
 * (null before a successful hello). Mutates `r` in place.
 */
export function handleMessage(r: RoomState, seat: Member | null, raw: unknown, env: RoomEnv): HandleResult {
  const msg = raw as ClientMsg;
  if (!msg || typeof msg !== "object" || typeof msg.t !== "string") return error("Pesan tidak valid");
  hydrate(r);
  tick(r, env.now);
  if (msg.t === "hello") return hello(r, msg, env);
  if (seat === null) return error("Kirim hello dulu");
  if (seat === "watch") return error("Penonton hanya bisa menonton");
  r.lastActivity = env.now;

  switch (msg.t) {
    case "pickDeck": {
      if (r.phase !== "lobby") return error("Deck hanya bisa dipilih di lobby");
      const s = r.seats[seat]!;
      if (s.ready) return error("Batalkan siap dulu untuk ganti deck");
      if (msg.deck === "custom") {
        const list = cleanDeckList(msg.list);
        if (!list) return error("Daftar deck tidak valid");
        const problems = checkDeck(PACK, list, PACK_INDEX);
        if (problems.length) return error(`Deck belum legal: ${problems[0]}`);
        s.custom = list;
        s.random = false;
        s.deck = lookFor(list.cards.map((e) => ({ card: PACK_INDEX.get(e.key)!.data, qty: e.qty })));
        return { out: broadcast(r), dirty: true };
      }
      if (msg.deck !== "random" && !DECK_IDS.includes(msg.deck)) return error("Deck tidak dikenal");
      delete s.custom;
      s.random = msg.deck === "random";
      s.deck = msg.deck === "random" ? null : msg.deck;
      return { out: broadcast(r), dirty: true };
    }
    case "ready": {
      if (r.phase !== "lobby") return error("Game sudah dimulai");
      const s = r.seats[seat]!;
      if (msg.ready && !s.deck && !s.random) return error("Pilih deck dulu");
      s.ready = !!msg.ready;
      if (r.seats.every((x) => x?.ready)) return startGame(r, env);
      return { out: broadcast(r), dirty: true };
    }
    case "action": {
      if (r.phase !== "playing" || !r.game) return error("Tidak ada game yang berjalan", msg.seq);
      let action = msg.action as Action;
      if (!action || typeof action !== "object" || typeof action.type !== "string") return error("Aksi tidak valid", msg.seq);
      if (action.type === "concede") action = { type: "concede" }; // only the clock concedes "on time"
      let res;
      try {
        res = applyAction(r.game, seat, action);
      } catch (e) {
        // A card's script broke, or malformed input reached the engine; the input state is untouched (applyAction is pure).
        return { ...error("Langkah ini gagal diproses. Coba langkah lain.", msg.seq), fault: { kind: "crash", ...describeError(e), state: r.game, player: seat, action } };
      }
      if (!res.ok) {
        // Turned down although it was on offer: the engine disagrees with itself. (Otherwise the page was just late.)
        const offered = action.type !== "concede" && legalActions(r.game, seat).some((a) => sameAction(a, action));
        return { ...error(res.error, msg.seq), ...(offered ? { fault: { kind: "refused", message: res.error, state: r.game, player: seat, action } } : {}) };
      }
      const before = r.game;
      r.game = res.state;
      if (r.game.phase === "finished") r.phase = "finished";
      record(r, res.events);
      tick(r, env.now);
      return { out: broadcast(r, res.events, { seat, seq: msg.seq }), dirty: true, step: replayStep(r, before, seat, action, res.events, env.now),
        ...(isStuck(r.game) ? { fault: { kind: "stuck", message: `Nobody can act: ${r.game.pending[0]?.kind ?? r.game.phase}`, state: before, player: seat, action } } : {}) };
    }
    case "rematch": {
      if (r.phase !== "finished") return error("Game belum selesai");
      r.rematch[seat] = true;
      if (r.rematch.every(Boolean)) {
        r.phase = "lobby";
        r.game = null;
        r.history = [];
        r.rematch = [false, false];
        for (const s of r.seats) if (s) {
          s.ready = false;
          if (s.random) s.deck = null; // drawn again for the next game
        }
      }
      return { out: broadcast(r), dirty: true };
    }
    case "chat":
      return chat(r, seat, msg, env.now);
    default:
      return error("Pesan tidak dikenal");
  }
}

function chat(r: RoomState, seat: PlayerId, msg: Extract<ClientMsg, { t: "chat" }>, now: number): HandleResult {
  const emote = EMOTES.find((e) => e === msg.emote);
  // One line, no control characters, at most CHAT_MAX (React escapes the rest when it's shown).
  // By code point, so an emoji at the cut isn't split in half; joiners inside emoji (ZWJ, a format char) stay.
  const text = typeof msg.text === "string" ? [...msg.text.replace(/[\p{Cc}\s]+/gu, " ").trim()].slice(0, CHAT_MAX).join("").trim() : "";
  if (!emote && !text) return error("Pesan kosong");
  const at = r.chatAt ?? [0, 0];
  if (now - at[seat] < CHAT_GAP_MS) return { out: [], dirty: false }; // too fast: drop it quietly
  at[seat] = now;
  r.chatAt = at;
  const chat = r.chat ?? [];
  const line: ChatLine = { id: (chat.at(-1)?.id ?? 0) + 1, from: seat, at: now, ...(emote ? { emote } : { text }) };
  r.chat = [...chat, line].slice(-CHAT_KEEP);
  const out: Outgoing[] = [...SEATS.filter((p) => r.seats[p]), "watch" as const].map((p) => ({ to: p, msg: { t: "chat", lines: [line] } }));
  return { out, dirty: true };
}

function hello(r: RoomState, msg: Extract<ClientMsg, { t: "hello" }>, env: RoomEnv): HandleResult {
  r.lastActivity = env.now;
  // Reconnect: the token proves the seat.
  const mine = SEATS.find((p) => msg.token && r.seats[p]?.token === msg.token);
  if (mine !== undefined) {
    const s = r.seats[mine]!;
    s.disconnectedAt = null;
    return {
      seat: mine, dirty: true,
      out: [{ to: "sender", msg: { t: "welcome", seat: mine, token: s.token, protocol: PROTOCOL } }, ...snapshot(r, mine), ...broadcast(r)],
    };
  }
  // New player: an empty seat, or (lobby only) one abandoned for a while.
  let free = SEATS.find((p) => !r.seats[p]);
  if (free === undefined && r.phase === "lobby") {
    free = SEATS.find((p) => {
      const d = r.seats[p]!.disconnectedAt;
      return d !== null && env.now - d >= LOBBY_SEAT_TTL_MS;
    });
  }
  // Both seats taken: watch instead (no hands, chat read-only).
  if (free === undefined) {
    return { seat: "watch", dirty: false, out: [{ to: "sender", msg: { t: "spectate", protocol: PROTOCOL } }, ...snapshot(r, "watch")] };
  }
  // Someone new in the seat: the old chat wasn't theirs.
  if (r.seats[free]) r.chat = [];
  const token = env.newToken();
  r.seats[free] = { token, name: cleanName(msg.name), deck: null, ready: false, disconnectedAt: null };
  return {
    seat: free, dirty: true,
    out: [{ to: "sender", msg: { t: "welcome", seat: free, token, protocol: PROTOCOL } }, ...snapshot(r, free), ...broadcast(r)],
  };
}

/** What the room shows of a custom deck: its name, its cover card's art and its coin. */
function customLook(list: DeckList): NonNullable<SeatView["custom"]> {
  const cover = coverOf(list, (key) => PACK_INDEX.get(key)?.data.category === "Pokemon");
  const art = cover ? PACK_INDEX.get(cover)?.art : undefined;
  return { name: list.name, ...(art ? { cover: art } : {}), ...(list.coin ? { coin: list.coin } : {}) };
}

function startGame(r: RoomState, env: RoomEnv): HandleResult {
  for (const s of r.seats) if (s?.random) s.deck = DECK_IDS[env.newSeed() % DECK_IDS.length];
  // Custom decks are checked again: the pack may have changed since they were picked.
  const pins = r.seats.map((s) => {
    if (!s?.custom) return null;
    return checkDeck(PACK, s.custom, PACK_INDEX).length ? null : pinDeck(PACK, s.custom, PACK_INDEX);
  });
  const bad = SEATS.find((p) => r.seats[p]?.custom && !pins[p]);
  if (bad !== undefined) {
    const s = r.seats[bad]!;
    delete s.custom;
    s.deck = null;
    s.ready = false;
    return { out: [...broadcast(r), { to: bad, msg: { t: "error", reason: "Deck-mu tidak legal lagi dengan kartu terbaru. Pilih ulang." } }], dirty: true };
  }
  const decks = SEATS.map((p) => pins[p]?.spec ?? r.seats[p]!.deck!) as [DeckSpec, DeckSpec];
  const defs = pins.filter((x) => !!x).map((x) => x.defs);
  r.pinned = defs.length ? defs.reduce(mergeDefs) : undefined;
  delete r.sent;
  hydrate(r);
  const { state, events } = createGame({ decks, seed: env.newSeed() });
  r.game = state;
  r.phase = "playing";
  r.rematch = [false, false];
  r.history = [];
  r.match = { id: env.newToken(), startedAt: env.now };
  record(r, events);
  r.clock = { left: [CLOCK_MS, CLOCK_MS], who: null, since: env.now };
  tick(r, env.now);
  return { out: broadcast(r, events), dirty: true, step: replayStep(r, null, null, null, events, env.now) };
}

// --------------------------------------------------------- connections

/** The last socket of a seat closed. */
export function seatDisconnected(r: RoomState, seat: PlayerId, now: number): Outgoing[] {
  const s = r.seats[seat];
  if (!s) return [];
  tick(r, now);
  s.disconnectedAt = now;
  r.lastActivity = now;
  return broadcast(r);
}

/** The number of spectators changed: tell everyone. */
export function setWatchers(r: RoomState, n: number): Outgoing[] {
  if ((r.watchers ?? 0) === n) return [];
  r.watchers = n;
  return broadcast(r);
}

/** When the transport should wake the room next (forfeit or cleanup), or null. */
export function nextAlarm(r: RoomState): number | null {
  const times: number[] = [];
  if (r.phase === "playing") {
    for (const s of r.seats) if (s?.disconnectedAt != null) times.push(s.disconnectedAt + FORFEIT_MS);
    const c = r.clock;
    if (c?.who != null) times.push(c.since + c.left[c.who]);
  }
  times.push(r.lastActivity + ROOM_TTL_MS);
  return Math.min(...times);
}

export interface AlarmResult {
  out: Outgoing[];
  dirty: boolean;
  /** Nobody has touched the room for ROOM_TTL_MS: delete its storage. */
  expired: boolean;
  /** As in HandleResult. */
  step?: ReplayStep;
}

/** Flag a player whose clock ran out, forfeit players who stayed away too long; expire idle rooms. */
export function onAlarm(r: RoomState, now: number, anyoneConnected: boolean): AlarmResult {
  hydrate(r);
  if (!anyoneConnected && now - r.lastActivity >= ROOM_TTL_MS) return { out: [], dirty: false, expired: true };
  if (r.phase !== "playing" || !r.game) return { out: [], dirty: false, expired: false };
  tick(r, now);
  const before = r.game;
  const c = r.clock;
  if (c?.who != null && c.left[c.who] <= 0) {
    const who = c.who;
    const action: Action = { type: "concede", timeout: true };
    const res = applyAction(r.game, who, action);
    if (res.ok) {
      r.game = res.state;
      r.phase = "finished";
      record(r, res.events);
      tick(r, now);
      return { out: broadcast(r, res.events), dirty: true, expired: false, step: replayStep(r, before, who, action, res.events, now) };
    }
  }
  for (const p of SEATS) {
    const s = r.seats[p];
    if (s?.disconnectedAt == null || now - s.disconnectedAt < FORFEIT_MS) continue;
    const res = applyAction(r.game, p, { type: "concede" });
    if (!res.ok) continue;
    r.game = res.state;
    r.phase = "finished";
    record(r, res.events);
    return { out: broadcast(r, res.events), dirty: true, expired: false, step: replayStep(r, before, p, { type: "concede" }, res.events, now) };
  }
  return { out: [], dirty: false, expired: false };
}
