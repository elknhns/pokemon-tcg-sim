/** Tells the server this browser was here or played today (src/server/visits.ts): once a day for each kind, unless switched off. */
import { useSyncExternalStore } from "react";
import { dayOf, type VisitKind } from "@/server/visits";

const KEY = "tcg.visitor", OFF = "tcg.uncounted";
const SITE = "pokemon-tcg-sim-id.vercel.app";

interface Seen { id: string; day: number; kinds: VisitKind[] }

const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");

export function countVisit(...kinds: VisitKind[]): void {
  try {
    // Test builds share the real database, and automated checks aren't players.
    if (navigator.webdriver || (location.hostname.endsWith(".vercel.app") && location.hostname !== SITE) || !counted()) return;
    const was = JSON.parse(localStorage.getItem(KEY) ?? "null") as Seen | null;
    const day = dayOf(Date.now()), today = was?.day === day ? was.kinds : [];
    const fresh = kinds.filter((k) => !today.includes(k));
    if (!fresh.length) return;
    const id = was?.id ?? newId();
    localStorage.setItem(KEY, JSON.stringify({ id, day, kinds: [...today, ...fresh] } satisfies Seen));
    for (const kind of fresh) void fetch("/api/seen", {
      method: "POST", headers: { "Content-Type": "application/json" }, credentials: "omit", keepalive: true, body: JSON.stringify({ visitor: id, kind }),
    }).catch(() => {});
  } catch { /* storage blocked: not counted */ }
}

function counted(): boolean {
  try { return localStorage.getItem(OFF) === null; } catch { return false; }
}
const listeners = new Set<() => void>();
/** Off also forgets this browser's number. */
export function setCounted(on: boolean) {
  try {
    if (on) localStorage.removeItem(OFF);
    else { localStorage.setItem(OFF, "1"); localStorage.removeItem(KEY); }
  } catch { /* storage blocked: nothing is counted anyway */ }
  listeners.forEach((l) => l());
}
export const useCounted = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, counted, () => true);
