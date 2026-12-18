/** The account store on Cloudflare D1 (schema: party/migrations). */
import { cleanDeckList } from "@/engine/deck";
import type { AccountStore, DeckRecord, User } from "@/server/accounts";

type UserRow = { id: string; username: string; username_key: string; password_hash: string; created_at: number };
type DeckRow = { id: string; name: string; cards: string; cover: string | null; coin: string | null; updated_at: number; deleted: number };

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
      "SELECT id, name, cards, cover, coin, updated_at, deleted FROM decks WHERE user_id = ? ORDER BY updated_at DESC",
    ).bind(userId).all<DeckRow>();
    return results.map((r) => r.deleted
      ? { id: r.id, updatedAt: r.updated_at, deleted: true as const, name: "", cards: [] }
      : { id: r.id, updatedAt: r.updated_at, ...cleanDeckList({ name: r.name, cards: JSON.parse(r.cards), cover: r.cover, coin: r.coin })! });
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

  async mergeDecks(userId: string, decks: DeckRecord[]) {
    if (!decks.length) return;
    const stmt = this.db.prepare(
      `INSERT INTO decks (user_id, id, name, cards, cover, coin, updated_at, deleted) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id, id) DO UPDATE SET name = excluded.name, cards = excluded.cards, cover = excluded.cover, coin = excluded.coin,
         updated_at = excluded.updated_at, deleted = excluded.deleted
       WHERE excluded.updated_at > decks.updated_at`,
    );
    await this.db.batch(decks.map((d) => stmt.bind(userId, d.id, d.name, JSON.stringify(d.cards), d.cover ?? null, d.coin ?? null, d.updatedAt, d.deleted ? 1 : 0)));
  }
}
