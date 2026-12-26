/**
 * Accounts (A1): username + password, a session cookie, and the player's
 * decks kept on the server. Transport-agnostic like room.ts: the Worker
 * passes requests for /api/* here with a store (D1 in production, memory in
 * tests). The page reaches these through a same-origin rewrite, so the
 * cookie is first-party: HttpOnly, SameSite=Lax, Secure outside localhost.
 *
 * Decks sync per deck, last write wins: every deck (and every deletion, as a
 * tombstone) carries `updatedAt`; the newer record of each id wins on both
 * sides, so two devices never wipe each other's other decks.
 */

import { cleanDeckList, type DeckList } from "@/engine/deck";
import type { PlayerId } from "@/engine";
import { BACK_HEADERS, MAX_BACKS, readBack } from "./card-backs";
import { unpackReplay, type MatchEntry, type MatchSummary } from "./replay";
import { MIN_TURNS, STATS_DAYS, tally, type StatRow, type StatSeat } from "./stats";

export interface User {
  id: string;
  /** As typed at sign-up (shown); `key` is its lowercase form (unique). */
  username: string;
  key: string;
  passwordHash: string;
  createdAt: number;
}

/** A deck as stored and synced. A deleted deck stays as a tombstone (`deleted`, no cards) so the deletion syncs too. */
export interface DeckRecord extends DeckList {
  id: string;
  updatedAt: number;
  /** Marked as a favourite: listed first. */
  fav?: true;
  deleted?: true;
}

export interface AccountStore {
  /** False when the username is taken. */
  createUser(u: User): Promise<boolean>;
  userByKey(key: string): Promise<User | null>;
  createSession(tokenHash: string, userId: string, expiresAt: number): Promise<void>;
  /** The session's user, if the session exists and hasn't expired. */
  sessionUser(tokenHash: string, now: number): Promise<User | null>;
  deleteSession(tokenHash: string): Promise<void>;
  decks(userId: string): Promise<DeckRecord[]>;
  /** Store each record unless the stored one with that id is as new or newer. */
  mergeDecks(userId: string, decks: DeckRecord[]): Promise<void>;
  /** Failed logins for this username key after `since`. */
  loginFailures(key: string, since: number): Promise<number>;
  /** Record a failed login (and drop this key's records older than `keepSince`). */
  addLoginFailure(key: string, at: number, keepSince: number): Promise<void>;
  clearLoginFailures(key: string): Promise<void>;
  createTicket(tokenHash: string, userId: string, expiresAt: number): Promise<void>;
  /** The ticket's user id, once: a ticket is gone after this. Null when unknown or expired. */
  takeTicket(tokenHash: string, now: number): Promise<string | null>;
  /** Keep a finished game (gzipped replay, or null). Saving the same one twice changes nothing. */
  saveMatch(summary: MatchSummary, users: { seat: PlayerId; userId: string }[], replay: ArrayBuffer | null): Promise<void>;
  /** This user's latest games, newest first. */
  matches(userId: string, limit: number): Promise<MatchEntry[]>;
  /**
   * Games of at least `minTurns`, equal ones counted together: this user's, or everyone's (null) since `since`.
   * Without games someone played against themselves (one account in both seats).
   */
  results(userId: string | null, minTurns: number, since: number): Promise<StatRow[]>;
  /** A game's gzipped replay, only for someone who played in it. */
  replay(matchId: string, userId: string): Promise<ArrayBuffer | null>;
  /** The card backs this user uploaded, oldest first. */
  backs(userId: string): Promise<string[]>;
  /** False (and nothing stored) when the user already has `max`. */
  addBack(id: string, userId: string, image: Uint8Array, at: number, max: number): Promise<boolean>;
  back(id: string): Promise<Uint8Array | null>;
  /** Only the user's own. */
  deleteBack(id: string, userId: string): Promise<void>;
  /** Count a report of this picture; nothing when there's no such picture. */
  reportBack(id: string, at: number): Promise<void>;
}

export const SESSION_COOKIE = "tcg_session";
export const SESSION_MS = 30 * 24 * 60 * 60_000;
/** Workers cap PBKDF2 at 100k iterations. */
export const PBKDF2_ITERATIONS = 100_000;
export const MAX_DECKS = 100;
/** A room ticket is used right after it's made. */
export const TICKET_MS = 60_000;
/** Games listed in the history. */
export const HISTORY_LIMIT = 50;
/** This many wrong passwords for one username within LOGIN_WINDOW_MS locks that username's logins until the window passes. */
export const LOGIN_MAX_FAILURES = 5;
export const LOGIN_WINDOW_MS = 15 * 60_000;
const USERNAME = /^[A-Za-z0-9_]{3,20}$/;
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 200;
/** Request bodies bigger than this are refused (100 decks of 60 entries fit easily). */
const BODY_MAX = 512 * 1024;

// ---------------------------------------------------------------- crypto

const enc = new TextEncoder();
const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b)));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const randomBytes = (n: number) => crypto.getRandomValues(new Uint8Array(n));

async function pbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations }, key, 256));
}

/** `pbkdf2$<iterations>$<salt>$<hash>`, base64; the iteration count travels with the hash so it can be raised later. */
export async function hashPassword(password: string, iterations = PBKDF2_ITERATIONS): Promise<string> {
  const salt = randomBytes(16);
  return `pbkdf2$${iterations}$${b64(salt)}$${b64(await pbkdf2(password, salt, iterations))}`;
}

/** Same length and every byte compared, so the time taken says nothing about where they differ. */
function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [kind, iter, salt, hash] = stored.split("$");
  if (kind !== "pbkdf2" || !salt || !hash) return false;
  return sameBytes(await pbkdf2(password, unb64(salt), Number(iter)), unb64(hash));
}

/** Sessions are looked up by the token's SHA-256: a leaked table can't be replayed as cookies. */
async function tokenHash(token: string): Promise<string> {
  return b64(await crypto.subtle.digest("SHA-256", enc.encode(token)));
}

// -------------------------------------------------------------- decks

/** A deck record from the outside, cleaned up, or null when it isn't one. */
export function cleanDeckRecord(raw: unknown): DeckRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as { id?: unknown; updatedAt?: unknown; fav?: unknown; deleted?: unknown };
  if (typeof o.id !== "string" || !/^[\w-]{1,64}$/.test(o.id)) return null;
  if (typeof o.updatedAt !== "number" || !Number.isFinite(o.updatedAt) || o.updatedAt < 0) return null;
  if (o.deleted === true) return { id: o.id, updatedAt: o.updatedAt, deleted: true, name: "", cards: [] };
  const list = cleanDeckList(raw);
  return list && { id: o.id, updatedAt: o.updatedAt, ...list, ...(o.fav === true ? { fav: true as const } : {}) };
}

// ------------------------------------------------------------- handler

export interface AccountEnv {
  store: AccountStore;
  now: number;
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers } });
const fail = (status: number, error: string) => json({ error }, status);

function cookieOf(req: Request, name: string): string | null {
  for (const part of (req.headers.get("Cookie") ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=") || null;
  }
  return null;
}

function sessionCookie(req: Request, value: string, maxAgeS: number): string {
  const host = new URL(req.url).hostname;
  const secure = host !== "localhost" && host !== "127.0.0.1" ? "; Secure" : "";
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeS}${secure}`;
}

/** JSON body, or null. Requiring application/json also means a cross-site form can't post here (it would need a preflight). */
async function body(req: Request): Promise<Record<string, unknown> | null> {
  if (!req.headers.get("Content-Type")?.startsWith("application/json")) return null;
  const text = await req.text();
  if (text.length > BODY_MAX) return null;
  try {
    const v = JSON.parse(text) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const publicUser = (u: User) => ({ username: u.username });

const newToken = () => b64(randomBytes(32)).replace(/[+/=]/g, (c) => ({ "+": "-", "/": "_", "=": "" })[c]!);

/** The user a room ticket stands for (the room's side of POST /api/ticket). */
export const redeemTicket = async (store: AccountStore, ticket: unknown, now: number): Promise<string | null> =>
  typeof ticket === "string" && ticket.length <= 100 ? store.takeTicket(await tokenHash(ticket), now) : null;

async function startSession(req: Request, env: AccountEnv, u: User): Promise<Response> {
  const token = newToken();
  await env.store.createSession(await tokenHash(token), u.id, env.now + SESSION_MS);
  return json({ user: publicUser(u) }, 200, { "Set-Cookie": sessionCookie(req, token, SESSION_MS / 1000) });
}

async function currentUser(req: Request, env: AccountEnv): Promise<User | null> {
  const token = cookieOf(req, SESSION_COOKIE);
  return token ? env.store.sessionUser(await tokenHash(token), env.now) : null;
}

/**
 * Handle /api/auth/*, /api/decks and the match history. Returns null for any other path.
 *   POST /api/auth/register {username, password}  → {user} + cookie
 *   POST /api/auth/login    {username, password}  → {user} + cookie
 *   POST /api/auth/logout                          → {} and the cookie cleared
 *   GET  /api/auth/me                              → {user | null}
 *   GET  /api/decks                                → {decks}  (tombstones included)
 *   POST /api/decks         {decks}                → {decks}  merged, newest per id wins
 *   POST /api/ticket                               → {ticket}  for a room's "account" message
 *   GET  /api/matches                              → {matches}  your latest games
 *   GET  /api/stats                                → DeckStats  everyone's, no sign-in needed
 *   GET  /api/stats/mine                           → DeckStats  yours
 *   GET  /api/matches/<id>                         → ReplayData, when you played in it
 *   GET  /api/backs                                → {backs}  the card backs you uploaded
 *   POST /api/backs         {image}                → {id, backs}  a cropped JPEG, base64
 *   GET  /api/backs/<id>                           → the picture, for anyone
 *   DELETE /api/backs/<id>                         → {backs}
 *   POST /api/backs/<id>/report                    → {}  by anyone: an opponent may have no account
 */
export async function handleAccount(req: Request, env: AccountEnv): Promise<Response | null> {
  const path = new URL(req.url).pathname;
  const route = `${req.method} ${path}`;
  switch (route) {
    case "POST /api/auth/register": {
      const b = await body(req);
      const username = typeof b?.username === "string" ? b.username.trim() : "";
      const password = typeof b?.password === "string" ? b.password : "";
      if (!USERNAME.test(username)) return fail(400, "Nama pengguna 3–20 karakter: huruf, angka, atau _.");
      if (password.length < PASSWORD_MIN) return fail(400, `Kata sandi minimal ${PASSWORD_MIN} karakter.`);
      if (password.length > PASSWORD_MAX) return fail(400, "Kata sandi terlalu panjang.");
      const user: User = { id: crypto.randomUUID(), username, key: username.toLowerCase(), passwordHash: await hashPassword(password), createdAt: env.now };
      if (!(await env.store.createUser(user))) return fail(409, "Nama pengguna itu sudah dipakai.");
      return startSession(req, env, user);
    }
    case "POST /api/auth/login": {
      const b = await body(req);
      const username = typeof b?.username === "string" ? b.username.trim() : "";
      const password = typeof b?.password === "string" ? b.password.slice(0, PASSWORD_MAX) : "";
      const key = username.toLowerCase();
      // Per username, not per IP: behind the page's rewrite every request comes from the same proxy.
      // Counted for unknown names too, so a lockout doesn't reveal which names exist.
      const since = env.now - LOGIN_WINDOW_MS;
      if (USERNAME.test(username) && (await env.store.loginFailures(key, since)) >= LOGIN_MAX_FAILURES) {
        return fail(429, `Terlalu banyak percobaan untuk nama ini. Coba lagi dalam ${LOGIN_WINDOW_MS / 60_000} menit.`);
      }
      const user = USERNAME.test(username) ? await env.store.userByKey(key) : null;
      // Hash even when there's no such user, so the answer takes as long either way.
      const ok = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
      if (!user || !ok) {
        if (USERNAME.test(username)) await env.store.addLoginFailure(key, env.now, since);
        return fail(401, "Nama pengguna atau kata sandi salah.");
      }
      await env.store.clearLoginFailures(key);
      return startSession(req, env, user);
    }
    case "POST /api/auth/logout": {
      const token = cookieOf(req, SESSION_COOKIE);
      if (token) await env.store.deleteSession(await tokenHash(token));
      return json({}, 200, { "Set-Cookie": sessionCookie(req, "", 0) });
    }
    case "GET /api/stats":
      // Only the browser may keep it: the page's host would store one compressed copy and send that to everyone,
      // also to browsers that can't read that compression (it did, with zstd).
      return json(tally(await env.store.results(null, MIN_TURNS, env.now - STATS_DAYS * 86_400_000)), 200, { "Cache-Control": "private, max-age=60" });
    case "GET /api/stats/mine": {
      const user = await currentUser(req, env);
      return user ? json(tally(await env.store.results(user.id, MIN_TURNS, 0))) : fail(401, "Masuk dulu.");
    }
    case "GET /api/auth/me": {
      const user = await currentUser(req, env);
      return json({ user: user && publicUser(user) });
    }
    case "GET /api/decks":
    case "POST /api/decks": {
      const user = await currentUser(req, env);
      if (!user) return fail(401, "Masuk dulu.");
      if (req.method === "POST") {
        const b = await body(req);
        if (!b || !Array.isArray(b.decks)) return fail(400, "Daftar deck tidak valid.");
        const decks = b.decks.map(cleanDeckRecord);
        if (decks.some((d) => !d)) return fail(400, "Ada deck yang tidak valid.");
        const live = new Set((await env.store.decks(user.id)).filter((d) => !d.deleted).map((d) => d.id));
        for (const d of decks) if (!d!.deleted) live.add(d!.id);
        if (live.size > MAX_DECKS) return fail(400, `Maksimal ${MAX_DECKS} deck per akun.`);
        await env.store.mergeDecks(user.id, decks as DeckRecord[]);
      }
      return json({ decks: await env.store.decks(user.id) });
    }
  }
  const reported = req.method === "POST" ? /^\/api\/backs\/(u-[0-9a-f]{32})\/report$/.exec(path) : null;
  if (reported) {
    // The same answer for a picture that's gone: there is nothing left to report.
    await env.store.reportBack(reported[1], env.now);
    return json({});
  }
  const picture = /^\/api\/backs(?:\/(u-[0-9a-f]{32}))?$/.exec(path);
  if (picture) {
    const id = picture[1];
    if (id && req.method === "GET") {
      const image = await env.store.back(id);
      return image ? new Response(image as BodyInit, { headers: BACK_HEADERS }) : fail(404, "Gambar tidak ditemukan.");
    }
    const user = await currentUser(req, env);
    if (!user) return fail(401, "Masuk dulu.");
    if (id && req.method === "DELETE") {
      await env.store.deleteBack(id, user.id);
      return json({ backs: await env.store.backs(user.id) });
    }
    if (!id && req.method === "GET") return json({ backs: await env.store.backs(user.id) });
    if (!id && req.method === "POST") {
      const image = readBack((await body(req))?.image);
      if (typeof image === "string") return fail(400, image);
      const added = `u-${[...randomBytes(16)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
      if (!(await env.store.addBack(added, user.id, image, env.now, MAX_BACKS))) return fail(400, `Maksimal ${MAX_BACKS} gambar per akun. Hapus salah satu dulu.`);
      return json({ id: added, backs: await env.store.backs(user.id) });
    }
  }
  const match = req.method === "GET" ? /^\/api\/matches(?:\/([0-9a-z]{1,64}))?$/.exec(path) : null;
  if (match || route === "POST /api/ticket") {
    const user = await currentUser(req, env);
    if (!user) return fail(401, "Masuk dulu.");
    if (!match) {
      const ticket = newToken();
      await env.store.createTicket(await tokenHash(ticket), user.id, env.now + TICKET_MS);
      return json({ ticket });
    }
    if (!match[1]) return json({ matches: await env.store.matches(user.id, HISTORY_LIMIT) });
    const replay = await env.store.replay(match[1], user.id);
    if (!replay) return fail(404, "Replay tidak ditemukan.");
    return new Response(unpackReplay(replay), { headers: { "Content-Type": "application/json", "Cache-Control": "private, max-age=3600" } });
  }
  return path.startsWith("/api/") ? fail(404, "Tidak ditemukan") : null;
}

/** A real hash of a random password: logins for unknown names still run PBKDF2. */
const DUMMY_HASH = `pbkdf2$${PBKDF2_ITERATIONS}$${b64(new Uint8Array(16))}$${b64(new Uint8Array(32))}`;

// ------------------------------------------------------- memory store

/** In-memory store, for tests and local experiments. */
export class MemoryAccountStore implements AccountStore {
  users = new Map<string, User>();
  sessions = new Map<string, { userId: string; expiresAt: number }>();
  deckRows = new Map<string, Map<string, DeckRecord>>();
  failures = new Map<string, number[]>();
  tickets = new Map<string, { userId: string; expiresAt: number }>();
  games = new Map<string, { summary: MatchSummary; users: { seat: PlayerId; userId: string }[]; replay: ArrayBuffer | null }>();

  async createTicket(hash: string, userId: string, expiresAt: number) {
    this.tickets.set(hash, { userId, expiresAt });
  }
  async takeTicket(hash: string, now: number) {
    const t = this.tickets.get(hash);
    this.tickets.delete(hash);
    return t && t.expiresAt > now ? t.userId : null;
  }
  async saveMatch(summary: MatchSummary, users: { seat: PlayerId; userId: string }[], replay: ArrayBuffer | null) {
    if (!this.games.has(summary.id)) this.games.set(summary.id, { summary, users, replay });
  }
  async matches(userId: string, limit: number) {
    return [...this.games.values()].flatMap((g) => {
      const me = g.users.find((u) => u.userId === userId);
      return me ? [{ ...g.summary, seat: me.seat, replay: !!g.replay }] : [];
    }).sort((a, b) => b.finishedAt - a.finishedAt).slice(0, limit);
  }
  async results(userId: string | null, minTurns: number, since: number) {
    return [...this.games.values()].flatMap(({ summary: s, users }): StatRow[] => {
      if (s.turns < minTurns || s.finishedAt < since || (users.length === 2 && users[0].userId === users[1].userId)) return [];
      const me = users.find((u) => u.userId === userId);
      if (userId !== null && !me) return [];
      const seats = s.seats.map((x): StatSeat => ({ deck: x.deck, name: x.custom?.name ?? null, meta: x.custom?.meta ?? null, cover: x.custom?.cover?.small ?? null }));
      return [{ seats: seats as StatRow["seats"], winner: s.winner, seat: me?.seat ?? null, n: 1 }];
    });
  }
  async replay(matchId: string, userId: string) {
    const g = this.games.get(matchId);
    return g?.users.some((u) => u.userId === userId) ? g.replay : null;
  }

  pictures = new Map<string, { userId: string; image: Uint8Array }>();
  async backs(userId: string) {
    return [...this.pictures].filter(([, p]) => p.userId === userId).map(([id]) => id);
  }
  async addBack(id: string, userId: string, image: Uint8Array, _at: number, max: number) {
    if ((await this.backs(userId)).length >= max) return false;
    this.pictures.set(id, { userId, image });
    return true;
  }
  async back(id: string) {
    return this.pictures.get(id)?.image ?? null;
  }
  async deleteBack(id: string, userId: string) {
    if (this.pictures.get(id)?.userId !== userId) return;
    this.pictures.delete(id);
    this.backReports.delete(id);
  }
  backReports = new Map<string, number>();
  async reportBack(id: string) {
    if (this.pictures.has(id)) this.backReports.set(id, (this.backReports.get(id) ?? 0) + 1);
  }

  async loginFailures(key: string, since: number) {
    return (this.failures.get(key) ?? []).filter((t) => t > since).length;
  }
  async addLoginFailure(key: string, at: number, keepSince: number) {
    this.failures.set(key, [...(this.failures.get(key) ?? []).filter((t) => t > keepSince), at]);
  }
  async clearLoginFailures(key: string) {
    this.failures.delete(key);
  }

  async createUser(u: User) {
    if (this.users.has(u.key)) return false;
    this.users.set(u.key, u);
    return true;
  }
  async userByKey(key: string) {
    return this.users.get(key) ?? null;
  }
  async createSession(hash: string, userId: string, expiresAt: number) {
    this.sessions.set(hash, { userId, expiresAt });
  }
  async sessionUser(hash: string, now: number) {
    const s = this.sessions.get(hash);
    if (!s || s.expiresAt <= now) return null;
    return [...this.users.values()].find((u) => u.id === s.userId) ?? null;
  }
  async deleteSession(hash: string) {
    this.sessions.delete(hash);
  }
  async decks(userId: string) {
    return [...(this.deckRows.get(userId)?.values() ?? [])].sort((a, b) => b.updatedAt - a.updatedAt);
  }
  async mergeDecks(userId: string, decks: DeckRecord[]) {
    const rows = this.deckRows.get(userId) ?? new Map<string, DeckRecord>();
    for (const d of decks) if ((rows.get(d.id)?.updatedAt ?? -1) < d.updatedAt) rows.set(d.id, d);
    this.deckRows.set(userId, rows);
  }
}
