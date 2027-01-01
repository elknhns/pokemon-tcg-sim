/** What every page shares besides its content: "Yang baru", the bug form, and which version you've seen. */
import { useEffect, useSyncExternalStore } from "react";
import { since, VERSION } from "@/changelog";

type Panel = "news" | "bug" | "about" | null;
const SEEN_KEY = "tcg.version";

const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

let panel: Panel = null;
let games = 0;
let missed: boolean | null = null;

function readMissed(): boolean {
  try {
    const seen = localStorage.getItem(SEEN_KEY);
    // Someone who has never been here hasn't missed anything: whatever they see is all new.
    const here = seen !== null || Object.keys(localStorage).some((k) => k.startsWith("tcg."));
    if (here && since(seen).length) return true;
    localStorage.setItem(SEEN_KEY, VERSION);
  } catch { /* storage blocked: nothing to compare with */ }
  return false;
}

/** The version last seen, for what to mark as new. */
export function seenVersion(): string | null {
  try { return localStorage.getItem(SEEN_KEY); } catch { return VERSION; }
}
export function markSeen() {
  missed = false;
  try { localStorage.setItem(SEEN_KEY, VERSION); } catch { /* storage blocked: still applies for this visit */ }
  changed();
}

export const openPanel = (p: Panel) => { panel = p; changed(); };
export const usePanel = () => useSyncExternalStore(subscribe, () => panel, () => null);
/** There's a version since your last visit that you haven't looked at. */
export const useMissed = () => useSyncExternalStore(subscribe, () => (missed ??= readMissed()), () => false);

/** A room or a board is on screen: the page's own footer and notices stay away. */
export function useInGame() {
  useEffect(() => {
    games++;
    changed();
    return () => { games--; changed(); };
  }, []);
}
export const usePlaying = () => useSyncExternalStore(subscribe, () => games > 0, () => false);
