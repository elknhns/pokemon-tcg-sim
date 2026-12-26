/** The account store on Cloudflare D1 (schema: party/migrations). */
import { cleanDeckList } from "@/engine/deck";
import type { PlayerId } from "@/engine";
import type { AccountStore, DeckRecord, User } from "@/server/accounts";
import type { MatchEntry, MatchSummary } from "@/server/replay";
import type { StatRow, StatSeat } from "@/server/stats";

type UserRow = { id: string; username: string; username_key: string; password_hash: string; created_at: number };
type DeckRow = { id: string; name: string; cards: string; cover: string | null; coin: string | null; back: string | null; fav: number; updated_at: number; deleted: number };

const toUser = (r: UserRow): User => ({ id: r.id, username: r.username, key: r.username_key, passwordHash: r.password_hash, createdAt: r.created_at });

export class D1AccountStore implements AccountStore {
  constructor(private db: D1Database) {}

  async createUser(u: User) {
    const res = await this.db.prepare(
      "INSERT INTO users (id, username, username_key, password_hash, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (username_key) DO NOTHING",
    ).bind(u.id, u.username, u.key, u.passwordHash, u.createdAt).run();
    return res.meta.changes === 1;
  }

  async userByKey(key: string) {
    const r = await this.db.prepare("SELECT * FROM users WHERE username_key = ?").bind(key).first<UserRow>();
    return r ? toUser(r) : null;
  }

  async createSession(tokenHash: string, userId: string, expiresAt: number) {
    // Drop this user's expired sessions while we're here.
    await this.db.batch([
      this.db.prepare("DELETE FROM sessions WHERE user_id = ? AND expires_at <= ?").bind(userId, Date.now()),
      this.db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)").bind(tokenHash, userId, expiresAt),
    ]);
  }

  async sessionUser(tokenHash: string, now: number) {
    const r = await this.db.prepare(
      "SELECT users.* FROM sessions JOIN users ON users.id = sessions.user_id WHERE sessions.token_hash = ? AND sessions.expires_at > ?",
    ).bind(tokenHash, now).first<UserRow>();
    return r ? toUser(r) : null;
  }

  async deleteSession(tokenHash: string) {
    await this.db.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(tokenHash).run();
  }

  async decks(userId: string): Promise<DeckRecord[]> {
    const { results } = await this.db.prepare(
      "SELECT id, name, cards, cover, coin, back, fav, updated_at, deleted FROM decks WHERE user_id = ? ORDER BY updated_at DESC",
    ).bind(userId).all<DeckRow>();
    return results.map((r) => r.deleted
      ? { id: r.id, updatedAt: r.updated_at, deleted: true as const, name: "", cards: [] }
      : { id: r.id, updatedAt: r.updated_at, ...cleanDeckList({ name: r.name, cards: JSON.parse(r.cards), cover: r.cover, coin: r.coin, back: r.back })!, ...(r.fav ? { fav: true as const } : {}) });
  }

  async loginFailures(key: string, since: number) {
    const r = await this.db.prepare("SELECT COUNT(*) AS n FROM login_failures WHERE key = ? AND at > ?").bind(key, since).first<{ n: number }>();
    return r?.n ?? 0;
  }

  async addLoginFailure(key: string, at: number, keepSince: number) {
    await this.db.batch([
      this.db.prepare("DELETE FROM login_failures WHERE key = ? AND at <= ?").bind(key, keepSince),
      this.db.prepare("INSERT INTO login_failures (key, at) VALUES (?, ?)").bind(key, at),
    ]);
  }

  async clearLoginFailures(key: string) {
    await this.db.prepare("DELETE FROM login_failures WHERE key = ?").bind(key).run();
  }

  async createTicket(tokenHash: string, userId: string, expiresAt: number) {
    await this.db.batch([
      this.db.prepare("DELETE FROM play_tickets WHERE expires_at <= ?").bind(Date.now()),
      this.db.prepare("INSERT INTO play_tickets (token_hash, user_id, expires_at) VALUES (?, ?, ?)").bind(tokenHash, userId, expiresAt),
    ]);
  }

  async takeTicket(tokenHash: string, now: number) {
    const r = await this.db.prepare("DELETE FROM play_tickets WHERE token_hash = ? RETURNING user_id, expires_at")
      .bind(tokenHash).first<{ user_id: string; expires_at: number }>();
    return r && r.expires_at > now ? r.user_id : null;
  }

  async saveMatch(summary: MatchSummary, users: { seat: PlayerId; userId: string }[], replay: ArrayBuffer | null) {
    const { id, finishedAt } = summary;
    await this.db.batch([
      this.db.prepare("INSERT INTO matches (id, finished_at, summary, replay) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO NOTHING")
        .bind(id, finishedAt, JSON.stringify(summary), replay),
      ...users.map((u) => this.db.prepare("INSERT INTO match_players (match_id, seat, user_id, finished_at) VALUES (?, ?, ?, ?) ON CONFLICT (match_id, seat) DO NOTHING")
        .bind(id, u.seat, u.userId, finishedAt)),
    ]);
  }

  async matches(userId: string, limit: number): Promise<MatchEntry[]> {
    // Both seats yours (two tabs): one entry, as the first seat.
    const { results } = await this.db.prepare(
      `SELECT m.summary, MIN(p.seat) AS seat, m.replay IS NOT NULL AS has_replay FROM match_players p JOIN matches m ON m.id = p.match_id
       WHERE p.user_id = ? GROUP BY m.id ORDER BY m.finished_at DESC LIMIT ?`,
    ).bind(userId, limit).all<{ summary: string; seat: PlayerId; has_replay: number }>();
    return results.map((r) => ({ ...(JSON.parse(r.summary) as MatchSummary), seat: r.seat, replay: !!r.has_replay }));
  }

  async results(userId: string | null, minTurns: number, since: number): Promise<StatRow[]> {
    const seat = (i: PlayerId) => ["deck", "custom.name", "custom.meta", "custom.cover.small"].map((f, k) => `json_extract(m.summary, '$.seats[${i}].${f}') AS s${i}${k}`).join(", ");
    const { results } = await this.db.prepare(
      `SELECT ${seat(0)}, ${seat(1)}, json_extract(m.summary, '$.winner') AS winner, ${userId ? "p.seat" : "NULL"} AS seat, COUNT(*) AS n
       FROM ${userId ? "match_players p JOIN matches m ON m.id = p.match_id" : "matches m"}
       WHERE ${userId ? "p.user_id = ? AND " : ""}m.finished_at >= ? AND json_extract(m.summary, '$.turns') >= ?
         AND NOT EXISTS (SELECT 1 FROM match_players a JOIN match_players b ON b.match_id = a.match_id AND b.user_id = a.user_id AND b.seat > a.seat WHERE a.match_id = m.id)
       GROUP BY s00, s01, s02, s03, s10, s11, s12, s13, winner${userId ? ", p.seat" : ""}`,
    ).bind(...(userId ? [userId] : []), since, minTurns).all<Record<string, string | number | null>>();
    return results.map((r) => ({
      seats: ([0, 1] as const).map((i) => ({ deck: r[`s${i}0`], name: r[`s${i}1`], meta: r[`s${i}2`], cover: r[`s${i}3`] }) as StatSeat) as StatRow["seats"],
      winner: r.winner as StatRow["winner"], seat: r.seat as StatRow["seat"], n: r.n as number,
    }));
  }

  async replay(matchId: string, userId: string): Promise<ArrayBuffer | null> {
    const r = await this.db.prepare(
      "SELECT replay FROM matches WHERE id = ? AND EXISTS (SELECT 1 FROM match_players WHERE match_id = matches.id AND user_id = ?)",
    ).bind(matchId, userId).first<{ replay: number[] | ArrayBuffer | null }>();
    // D1 hands a BLOB back as an array of bytes.
    return r?.replay ? new Uint8Array(r.replay).buffer : null;
  }

  async backs(userId: string): Promise<string[]> {
    const { results } = await this.db.prepare("SELECT id FROM card_backs WHERE user_id = ? ORDER BY created_at, id").bind(userId).all<{ id: string }>();
    return results.map((r) => r.id);
  }

  async addBack(id: string, userId: string, image: Uint8Array, at: number, max: number): Promise<boolean> {
    // Counted in the same statement, so two uploads at once can't both take the last place.
    const r = await this.db.prepare(
      "INSERT INTO card_backs (id, user_id, image, created_at) SELECT ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM card_backs WHERE user_id = ?) < ?",
    ).bind(id, userId, image, at, userId, max).run();
    return r.meta.changes > 0;
  }

  async back(id: string): Promise<Uint8Array | null> {
    const r = await this.db.prepare("SELECT image FROM card_backs WHERE id = ?").bind(id).first<{ image: number[] | ArrayBuffer }>();
    return r ? new Uint8Array(r.image) : null;
  }

  async deleteBack(id: string, userId: string) {
    await this.db.prepare("DELETE FROM card_backs WHERE id = ? AND user_id = ?").bind(id, userId).run();
  }

  async reportBack(id: string, at: number) {
    await this.db.prepare(
      `INSERT INTO back_reports (back, count, first_at, last_at) SELECT id, 1, ?, ? FROM card_backs WHERE id = ?
       ON CONFLICT (back) DO UPDATE SET count = count + 1, last_at = excluded.last_at`,
    ).bind(at, at, id).run();
  }

  async mergeDecks(userId: string, decks: DeckRecord[]) {
    if (!decks.length) return;
    const stmt = this.db.prepare(
      `INSERT INTO decks (user_id, id, name, cards, cover, coin, back, fav, updated_at, deleted) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id, id) DO UPDATE SET name = excluded.name, cards = excluded.cards, cover = excluded.cover, coin = excluded.coin, back = excluded.back, fav = excluded.fav,
         updated_at = excluded.updated_at, deleted = excluded.deleted
       WHERE excluded.updated_at > decks.updated_at`,
    );
    await this.db.batch(decks.map((d) => stmt.bind(userId, d.id, d.name, JSON.stringify(d.cards), d.cover ?? null, d.coin ?? null, d.back ?? null, d.fav ? 1 : 0, d.updatedAt, d.deleted ? 1 : 0)));
  }
}
