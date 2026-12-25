/** Sends problems on this page to the server (src/server/reports.ts), at most a few per visit and never the same one twice. */
import { describeError, publicPath, type Report } from "@/server/reports";

const MAX_PER_VISIT = 5;
/** Not ours to fix: extensions, a lost connection, a browser that wouldn't play a sound, a page animation cut short, a page older than the deploy. */
const NOISE = /^Script error|ResizeObserver loop|Failed to fetch|Load failed|NetworkError|AbortError|NotAllowedError|Transition was (aborted|skipped)|ChunkLoadError|Loading chunk|dynamically imported module|Failed to load chunk/i;
const EXTENSION = /(chrome|moz|safari(-web)?)-extension:\/\//;

type Context = () => Partial<Report>;
let context: Context | null = null;
/** When the room behind `context` closed. A crash closes it before the error screen reports, so it still counts for a moment. */
let closedAt = Infinity;
const CLOSED_MS = 3000;
const sent = new Set<string>();

/** What the open game adds to a report. */
export function openContext(c: Context) {
  context = c;
  closedAt = Infinity;
}
/** Its room closed (a later one's stays). */
export function closeContext(c: Context) {
  if (context === c) closedAt = Date.now();
}

export function sendReport(r: Partial<Report> & Pick<Report, "kind" | "message">): void {
  const key = `${r.kind}|${r.message}`;
  if (sent.has(key) || sent.size >= MAX_PER_VISIT) return;
  sent.add(key);
  const body = JSON.stringify({
    ...r, build: process.env.NEXT_PUBLIC_BUILD, path: publicPath(location.pathname),
    device: `${navigator.userAgent} · ${innerWidth}×${innerHeight}`,
  });
  void fetch("/api/report", { method: "POST", headers: { "Content-Type": "application/json" }, body, credentials: "omit" }).catch(() => {});
}

export function reportError(e: unknown): void {
  try {
    const { message, stack } = describeError(e);
    if (NOISE.test(message) || EXTENSION.test(stack ?? "")) return;
    let about: Partial<Report> = {};
    try { if (Date.now() - closedAt < CLOSED_MS) about = context?.() ?? {}; } catch { /* the report goes without the board */ }
    sendReport({ ...about, kind: "page", message, ...(stack ? { stack } : {}) });
  } catch { /* reporting must never be a problem of its own */ }
}
