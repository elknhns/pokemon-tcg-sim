/**
 * How many people play (src/server/visits.ts), read from the accounts database with your wrangler login.
 *   npm run stats            the last 14 days, and totals
 *   npm run stats -- 60      the last 60 days
 * Add --local for the local worker's database. Games against the computer are counted as people per day, not as games.
 */
import { dayOf, type VisitKind } from "@/server/visits";
import { args, sql } from "./d1";

const days = Math.min(Math.max(Number(args[0]) || 14, 1), 365);
const now = Date.now(), today = dayOf(now), from = today - days + 1;
const DAY = "(started_at + 25200000) / 86400000";

const visits = sql<{ day: number; kind: VisitKind; n: number }>(`SELECT day, kind, n FROM visit_days WHERE day >= ${from}`);
const games = sql<{ day: number; started: number; ended: number; quit: number }>(
  `SELECT ${DAY} AS day, COUNT(*) AS started, COUNT(ended_at) AS ended, SUM(how = 'left') AS quit FROM games WHERE ${DAY} >= ${from} GROUP BY 1`);
// A day counts for coming back only once it's over.
const back = (d: number) => `(SELECT COUNT(*) FROM f WHERE first <= ${today - d - 1}) AS of${d}, (SELECT COUNT(*) FROM f JOIN visits v ON v.visitor = f.visitor AND v.kind = 'open' AND v.day = f.first + ${d} WHERE first <= ${today - d - 1}) AS back${d}`;
const [t] = sql<Record<string, number | null>>(`WITH f AS (SELECT visitor, MIN(day) AS first FROM visits WHERE kind = 'open' GROUP BY visitor)
  SELECT (SELECT COUNT(DISTINCT visitor) FROM visits WHERE kind = 'play' AND day > ${today - 7}) AS week,
    (SELECT COUNT(DISTINCT visitor) FROM visits WHERE kind = 'play' AND day > ${today - 30}) AS month,
    (SELECT COUNT(*) FROM games) AS started, (SELECT COUNT(ended_at) FROM games) AS ended,
    (SELECT COUNT(*) FROM games WHERE ended_at IS NULL AND started_at > ${now - 3 * 3600_000}) AS running,
    (SELECT CAST(AVG(ended_at - started_at) / 60000 AS INTEGER) FROM games WHERE ended_at IS NOT NULL) AS minutes, ${back(1)}, ${back(7)}`);

const COLS: [string, (d: number) => number][] = [
  ...([["buka", "open"], ["main", "play"], ["online", "online"], ["komputer", "bot"], ["tutorial", "learn"]] as const)
    .map(([name, kind]): [string, (d: number) => number] => [name, (d) => visits.find((v) => v.day === d && v.kind === kind)?.n ?? 0]),
  ["game online", (d) => games.find((g) => g.day === d)?.started ?? 0],
  ["selesai", (d) => games.find((g) => g.day === d)?.ended ?? 0],
  ["ditinggal", (d) => games.find((g) => g.day === d)?.quit ?? 0],
];
console.log(`tanggal     ${COLS.map(([n]) => n.padStart(Math.max(n.length, 8))).join("  ")}`);
for (let d = from; d <= today; d++) console.log(`${new Date(d * 86400_000).toISOString().slice(0, 10)}  ${COLS.map(([n, get]) => String(get(d) || "·").padStart(Math.max(n.length, 8))).join("  ")}`);
const share = (d: number) => (t[`of${d}`] ? `${Math.round((100 * t[`back${d}`]!) / t[`of${d}`]!)}% (${t[`back${d}`]} dari ${t[`of${d}`]})` : "belum ada data");
console.log(`
Pemain aktif       7 hari: ${t.week}   30 hari: ${t.month}
Kembali lagi       besoknya: ${share(1)}   hari ke-7: ${share(7)}
Game online        mulai: ${t.started}   selesai: ${t.ended}   sedang jalan: ${t.running}   rata-rata: ${t.minutes ?? "–"} menit`);
