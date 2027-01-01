/** Whether the side panel (detail + log, from lg) is hidden: a choice kept in this browser. */
import { useSyncExternalStore } from "react";

const KEY = "tcg.sidePanel";
let hidden: boolean | null = null;
const listeners = new Set<() => void>();

const get = () => {
  if (hidden === null) {
    try { hidden = localStorage.getItem(KEY) === "off"; } catch { hidden = false; }
  }
  return hidden;
};
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

export const useSideHidden = () => useSyncExternalStore(subscribe, get, () => false);

export function toggleSide() {
  hidden = !get();
  try { localStorage.setItem(KEY, hidden ? "off" : "on"); } catch { /* private mode: still applies for this visit */ }
  listeners.forEach((fn) => fn());
}
