/**
 * Notices a socket that never gets through and reports it. A connection left hanging throws no error, so without
 * this nobody hears of it. Whether the server answers a plain request tells a blocked address from blocked sockets.
 */
import { sendReport } from "@/client/report";

export const WATCH_MS = 12_000;
const PROBE_MS = 6000;

async function reachable(host: string): Promise<boolean> {
  const scheme = /^(localhost|127\.0\.0\.1)(:|$)/.test(host) ? "http" : "https";
  try {
    // Any answer counts, also one this page may not read.
    await fetch(`${scheme}://${host}/`, { mode: "no-cors", cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(PROBE_MS) });
    return true;
  } catch {
    return false;
  }
}

export class LinkWatch {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private failures = 0;
  private opened = false;

  /** `what` is being connected to, as the report says it: "Room" or "Queue". */
  constructor(private what: string, private host: string) {}

  /** Trying to connect. Keeps the clock running when it already is. */
  start() {
    if (this.timer) return;
    this.failures = 0;
    this.opened = false;
    this.wait();
  }
  /** The socket opened, but the server hasn't said anything useful yet. */
  open() { this.opened = true; }
  /** An attempt ended; the socket tries again by itself. */
  failed() {
    this.failures++;
    this.opened = false;
    this.start();
  }
  /** Connected, or no longer wanted. */
  stop() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private wait() {
    const from = Date.now();
    const timer = this.timer = setTimeout(async () => {
      // A phone asleep, a tab in the back or no network at all: not the server's doing, look again later.
      if (document.hidden || !navigator.onLine || Date.now() - from > WATCH_MS * 1.5) return this.wait();
      const { failures, opened } = this;
      const up = await reachable(this.host);
      if (this.timer !== timer) return; // got through meanwhile
      const why = opened ? "socket open, no answer" : up ? "socket blocked, server reachable" : "server unreachable";
      sendReport({ kind: "page", message: `${this.what} not connected: ${why}`, stack: `after ${WATCH_MS / 1000} s, ${failures} failed attempts` });
    }, WATCH_MS);
  }
}
