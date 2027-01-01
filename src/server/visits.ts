/**
 * Counting players: POST /api/seen, at most once per browser, day and kind. Only a random number the browser made up
 * comes along: no account, name or address. Online games are counted by their room (party/server.ts), not by pages.
 */

/** open: opened the site. play: started any game; then which (online, bot, learn) and whether it got to its end. */
export const VISIT_KINDS = ["open", "play", "online", "bot", "bot-end", "learn", "learn-end"] as const;
export type VisitKind = (typeof VISIT_KINDS)[number];

export interface VisitStore {
  /** All that was counted on this day. */
  countOn(day: number): Promise<number>;
  /** Count it, unless it already was. */
  addVisit(day: number, visitor: string, kind: VisitKind): Promise<void>;
  dropBefore(day: number): Promise<void>;
}

/** Past this many a day nothing more is counted, so made-up visitors can't use up the database. */
export const VISITS_PER_DAY = 10_000;
export const VISIT_KEEP_DAYS = 90;
const DAY_MS = 24 * 60 * 60_000;
/** Days since 1970 in Jakarta (UTC+7, no summer time). */
export const dayOf = (at: number) => Math.floor((at + 7 * 60 * 60_000) / DAY_MS);

const ID = /^[0-9a-f]{32}$/;

/** Always 204: the page has nothing to do about it either way. */
export async function handleSeen(req: Request, store: VisitStore, now: number): Promise<Response> {
  const none = () => new Response(null, { status: 204 });
  if (req.method !== "POST" || !req.headers.get("Content-Type")?.startsWith("application/json")) return none();
  if (Number(req.headers.get("Content-Length") ?? 0) > 200) return none();
  const o = await req.json().catch(() => null) as { visitor?: unknown; kind?: unknown } | null;
  const kind = VISIT_KINDS.find((k) => k === o?.kind);
  if (!kind || typeof o?.visitor !== "string" || !ID.test(o.visitor)) return none();
  const day = dayOf(now), n = await store.countOn(day);
  if (n >= VISITS_PER_DAY) return none();
  // The first one of a day clears out what's too old.
  if (!n) await store.dropBefore(day - VISIT_KEEP_DAYS);
  await store.addVisit(day, o.visitor, kind);
  return none();
}
