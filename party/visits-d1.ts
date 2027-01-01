/** Visitors and online games on Cloudflare D1 (schema: party/migrations/0010_visits.sql). */
import type { VisitKind, VisitStore } from "@/server/visits";

export class D1VisitStore implements VisitStore {
  constructor(private db: D1Database) {}

  async countOn(day: number) {
    return (await this.db.prepare("SELECT SUM(n) AS n FROM visit_days WHERE day = ?").bind(day).first<{ n: number | null }>())?.n ?? 0;
  }

  async addVisit(day: number, visitor: string, kind: VisitKind) {
    const r = await this.db.prepare("INSERT OR IGNORE INTO visits (day, visitor, kind) VALUES (?, ?, ?)").bind(day, visitor, kind).run();
    if (r.meta.changes) await this.db.prepare("INSERT INTO visit_days (day, kind, n) VALUES (?, ?, 1) ON CONFLICT (day, kind) DO UPDATE SET n = n + 1").bind(day, kind).run();
  }

  async dropBefore(day: number) {
    await this.db.prepare("DELETE FROM visits WHERE day < ?").bind(day).run();
  }

  async gameStarted(id: string, at: number) {
    await this.db.prepare("INSERT OR IGNORE INTO games (id, started_at) VALUES (?, ?)").bind(id, at).run();
  }

  /** `how`: the engine's reason, or "left" when a player went away and didn't come back. */
  async gameEnded(id: string, startedAt: number, at: number, how: string, turns: number) {
    await this.db.prepare("INSERT INTO games (id, started_at, ended_at, how, turns) VALUES (?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET ended_at = excluded.ended_at, how = excluded.how, turns = excluded.turns")
      .bind(id, startedAt, at, how, turns).run();
  }
}
