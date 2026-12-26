/** Shared decks on Cloudflare D1 (schema: party/migrations/0009_shares.sql). */
import type { ShareStore } from "@/server/shares";

export class D1ShareStore implements ShareStore {
  constructor(private db: D1Database) {}

  async share(id: string) {
    return (await this.db.prepare("SELECT list FROM shares WHERE id = ?").bind(id).first<{ list: string }>())?.list ?? null;
  }

  async addShare(id: string, list: string, at: number, since: number, max: number) {
    const r = await this.db.prepare(
      "INSERT INTO shares (id, list, created_at) SELECT ?, ?, ? WHERE (SELECT COUNT(*) FROM shares WHERE created_at > ?) < ? ON CONFLICT (id) DO NOTHING",
    ).bind(id, list, at, since, max).run();
    // Nothing added is also fine when someone shared the same deck a moment ago.
    return r.meta.changes > 0 || (await this.share(id)) !== null;
  }
}
