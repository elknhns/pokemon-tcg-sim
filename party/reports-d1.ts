/** Problem reports on Cloudflare D1 (schema: party/migrations/0005_error_reports.sql). */
import type { ReportRow, ReportStore } from "@/server/reports";

export class D1ReportStore implements ReportStore {
  constructor(private db: D1Database) {}

  async countReport(fingerprint: string, build: string, at: number) {
    const r = await this.db.prepare("UPDATE error_reports SET count = count + 1, last_at = ? WHERE fingerprint = ? AND build = ?").bind(at, fingerprint, build).run();
    return r.meta.changes > 0;
  }

  async newReportsSince(since: number, written: boolean) {
    const r = await this.db.prepare("SELECT COUNT(*) AS n FROM error_reports WHERE first_at > ? AND (kind = 'bug') = ?").bind(since, written ? 1 : 0).first<{ n: number }>();
    return r?.n ?? 0;
  }

  async addReport(r: ReportRow, keepSince: number) {
    await this.db.batch([
      this.db.prepare("DELETE FROM error_reports WHERE last_at < ?").bind(keepSince),
      this.db.prepare(
        `INSERT INTO error_reports (fingerprint, build, kind, message, count, first_at, last_at, sample) VALUES (?, ?, ?, ?, 1, ?, ?, ?)
         ON CONFLICT (fingerprint, build) DO UPDATE SET count = count + 1, last_at = excluded.last_at`,
      ).bind(r.fingerprint, r.build, r.kind, r.message, r.at, r.at, r.sample),
    ]);
  }
}
