/**
 * Automatic problem reports. Pages post them to /api/report, rooms file them directly.
 * The same problem in the same build is one row with a count; its first report is kept as the sample.
 * A report holds the problem, the cards and the board. Never who: no account, name, room code, chat or address.
 */
import type { Action, GameState, PlayerId, PlayerView } from "@/engine";
import type { PinnedDefs } from "@/engine/platform/cardpack";

/**
 * page: the page broke. crash: the engine threw. refused: an action the engine itself offered was turned down.
 * stuck: nobody can do anything. bot: the computer opponent failed.
 */
export const REPORT_KINDS = ["page", "crash", "refused", "stuck", "bot"] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

/** Something wrong with the engine: with the state before and the action, it can be played again (`npm run reports -- replay`). */
export interface Fault {
  kind: Exclude<ReportKind, "page">;
  message: string;
  stack?: string;
  state?: GameState;
  player?: PlayerId;
  action?: Action;
}

export interface Report extends Omit<Fault, "kind"> {
  kind: ReportKind;
  /** The page's path without anything that identifies a room. */
  path?: string;
  /** Browser and screen, for problems only some devices have. */
  device?: string;
  pinned?: PinnedDefs;
  /** What the page was showing (its own player's view). */
  shown?: PlayerView;
}

export interface ReportRow { fingerprint: string; build: string; kind: ReportKind; message: string; at: number; sample: ArrayBuffer }

export interface ReportStore {
  /** Count one more of a known problem; false when this one is new. */
  countReport(fingerprint: string, build: string, at: number): Promise<boolean>;
  newReportsSince(since: number): Promise<number>;
  /** Keep a new problem, and drop those last seen before `keepSince`. */
  addReport(row: ReportRow, keepSince: number): Promise<void>;
}

export const REPORT_MAX = 512 * 1024;
/** New problems kept per hour: a flood of made-up ones stops here. */
export const REPORTS_PER_HOUR = 40;
export const REPORT_KEEP_MS = 60 * 24 * 60 * 60_000;

const text = (x: unknown, max: number): string | undefined =>
  // Control characters would reach the terminal that lists the reports.
  typeof x === "string" && x ? x.replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, " ").slice(0, max) : undefined;

/** `/r/ABC123` → `/r/…`; no query. */
export const publicPath = (path: string) => path.split(/[?#]/)[0].replace(/^\/(r|riwayat)\/.+/, "/$1/…");

/** An error's message and stack, whatever was thrown. */
export function describeError(e: unknown): { message: string; stack?: string } {
  if (e instanceof Error) return { message: `${e.name}: ${e.message}`, ...(e.stack ? { stack: e.stack } : {}) };
  return { message: String(e) };
}

/** The players' own deck names can be anything they typed. */
export function withoutNames<T extends { players: { deckName?: string }[] }>(s: T): T {
  return { ...s, players: s.players.map((p) => ({ ...p, deckName: undefined })) };
}

/** A report from the outside, cut down to what we keep, or null when it isn't one. */
export function cleanReport(raw: unknown): Report | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const message = text(o.message, 500);
  const kind = REPORT_KINDS.find((k) => k === o.kind);
  if (!message || !kind) return null;
  const obj = <T,>(x: unknown) => (x && typeof x === "object" ? (x as T) : undefined);
  const board = <T extends { players: { deckName?: string }[] }>(x: unknown) => {
    const b = obj<T>(x);
    return b && Array.isArray(b.players) ? withoutNames(b) : undefined;
  };
  return {
    kind, message, stack: text(o.stack, 6000), path: text(o.path, 200) && publicPath(text(o.path, 200)!), device: text(o.device, 300),
    state: board<GameState>(o.state),
    player: o.player === 0 || o.player === 1 ? o.player : undefined,
    action: obj(o.action), pinned: obj(o.pinned), shown: board(o.shown),
  };
}

/** The same problem reads the same whatever ids and numbers are in it. */
export function fingerprint(r: Report): string {
  const said = r.message.replace(/\b\d+-\d+-\d+\b|\b[0-9a-f]{8,}\b|\d+/g, "#");
  // What was being played says more than a bundled stack: two cards that crash alike are two problems.
  const a = r.action as { type?: string; card?: string } | undefined;
  const key = a?.card && r.state?.cards?.[a.card]?.key;
  return [r.kind, r.path ?? "", a?.type ?? "", key ?? "", said].join("|").slice(0, 400);
}

const gzip = (x: unknown) => new Response(new Response(JSON.stringify(x)).body!.pipeThrough(new CompressionStream("gzip"))).arrayBuffer();

export async function fileReport(store: ReportStore, r: Report, build: string, now: number): Promise<void> {
  const fp = fingerprint(r);
  if (await store.countReport(fp, build, now)) return;
  if ((await store.newReportsSince(now - 60 * 60_000)) >= REPORTS_PER_HOUR) return;
  await store.addReport({ fingerprint: fp, build, kind: r.kind, message: r.message, at: now, sample: await gzip(r) }, now - REPORT_KEEP_MS);
}

/** POST /api/report. Always answers 204: the page has nothing to do about a report that wasn't kept. */
export async function handleReport(req: Request, store: ReportStore, now: number): Promise<Response> {
  const none = () => new Response(null, { status: 204 });
  if (req.method !== "POST" || !req.headers.get("Content-Type")?.startsWith("application/json")) return none();
  if (Number(req.headers.get("Content-Length") ?? 0) > REPORT_MAX) return none();
  const body = await req.text();
  if (body.length > REPORT_MAX) return none();
  let raw: { build?: unknown } | null;
  try {
    raw = JSON.parse(body) as { build?: unknown } | null;
  } catch {
    return none();
  }
  const r = cleanReport(raw);
  if (r) await fileReport(store, r, text(raw?.build, 40) ?? "?", now);
  return none();
}

/** For tests. */
export class MemoryReportStore implements ReportStore {
  rows: (ReportRow & { count: number; lastAt: number })[] = [];
  async countReport(fp: string, build: string, at: number) {
    const r = this.rows.find((x) => x.fingerprint === fp && x.build === build);
    if (r) { r.count++; r.lastAt = at; }
    return !!r;
  }
  async newReportsSince(since: number) {
    return this.rows.filter((r) => r.at > since).length;
  }
  async addReport(row: ReportRow, keepSince: number) {
    this.rows = [...this.rows.filter((r) => r.lastAt >= keepSince), { ...row, count: 1, lastAt: row.at }];
  }
}
