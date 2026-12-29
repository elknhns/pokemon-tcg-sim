/** Sends problems on this page to the server (src/server/reports.ts), at most a few per visit and never the same one twice. */
import { VERSION } from "@/changelog";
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

/** The open game's board, or undefined outside one. */
function board(): Partial<Report> | undefined {
  try { return Date.now() - closedAt < CLOSED_MS ? context?.() : undefined; } catch { return undefined; }
}
const post = (r: Partial<Report>) => fetch("/api/report", {
  method: "POST", headers: { "Content-Type": "application/json" }, credentials: "omit",
  body: JSON.stringify({ ...r, build: process.env.NEXT_PUBLIC_BUILD, path: publicPath(location.pathname), device: `${navigator.userAgent} · ${innerWidth}×${innerHeight}` }),
});

/** What goes along with a bug someone writes down: taken when the form opens. */
export const bugContext = board;
export async function sendBug(message: string, about: Partial<Report> | undefined): Promise<"sent" | "failed" | "full"> {
  const res = await post({ ...about, kind: "bug", message, version: VERSION }).catch(() => null);
  return res?.status === 200 ? "sent" : res?.status === 429 ? "full" : "failed";
}

export function sendReport(r: Partial<Report> & Pick<Report, "kind" | "message">): void {
  const key = `${r.kind}|${r.message}`;
  if (sent.has(key) || sent.size >= MAX_PER_VISIT) return;
  sent.add(key);
  void post(r).catch(() => {});
}

export function reportError(e: unknown): void {
  try {
    const { message, stack } = describeError(e);
    if (NOISE.test(message) || EXTENSION.test(stack ?? "")) return;
    sendReport({ ...board(), kind: "page", message, ...(stack ? { stack } : {}) });
  } catch { /* reporting must never be a problem of its own */ }
}
