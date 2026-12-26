/**
 * How card backs look. `.card-back` (globals.css) draws whatever `--card-back` says, the standard blue without it.
 * A deck page sets that on one element (backStyle). The board sets it per player on the page's root
 * (useBoardBacks), and everything of a player's sits in a `back-p0` / `back-p1`: so also what leaves the board's
 * own tree, like cards in flight and the shuffle.
 */
import { useLayoutEffect, useSyncExternalStore, type CSSProperties } from "react";
import type { PlayerId } from "@/engine";
import { BACK_IDS, cleanBack, isUploadedBack } from "@/engine/deck";

type BuiltIn = (typeof BACK_IDS)[number];
interface Look { name: string; background: string; edge: string }

const stripes = (a: string, b: string) => `repeating-linear-gradient(135deg, ${a} 0 6px, ${b} 6px 12px)`;
const STANDARD: Look = { name: "Biru standar", background: stripes("#2c3d6b", "#27365f"), edge: "#6b7fb8" };
/** Sizes in % of the card, so a design looks the same on a Prize card and on the deck. */
const BUILT_IN: Record<BuiltIn, Look> = {
  red: { name: "Merah", background: stripes("#7a2632", "#69202b"), edge: "#c9707c" },
  green: { name: "Hijau", background: stripes("#1f5a45", "#1a4c3a"), edge: "#5fa98c" },
  purple: { name: "Wajik ungu", background: "conic-gradient(from 45deg, #4b3380 25%, #3b2869 0 50%, #4b3380 0 75%, #3b2869 0) 0 0 / 25% 17.9%", edge: "#9a83d6" },
  gold: { name: "Sinar emas", background: "radial-gradient(circle at 50% 50%, #f5d47a 0 9%, transparent 9.5%), repeating-conic-gradient(from 0deg at 50% 50%, #a87418 0 15deg, #8a5d10 15deg 30deg)", edge: "#e9c265" },
  night: { name: "Malam", background: "radial-gradient(circle at 68% 24%, #f3e7b3 0 10%, transparent 10.6%), radial-gradient(circle at 24% 18%, #fff 0 1.6%, transparent 2.2%), radial-gradient(circle at 38% 46%, #cfd8f5 0 1.4%, transparent 2%), radial-gradient(circle at 78% 58%, #fff 0 1.6%, transparent 2.2%), radial-gradient(circle at 20% 72%, #cfd8f5 0 1.6%, transparent 2.2%), radial-gradient(circle at 58% 82%, #fff 0 1.4%, transparent 2%), linear-gradient(#141a38, #2b2f63)", edge: "#7079b8" },
  ocean: { name: "Ombak", background: "repeating-radial-gradient(circle at 50% 118%, #15616f 0 6%, #1b7886 6% 12%)", edge: "#66b9c4" },
  ball: { name: "Bola", background: "radial-gradient(circle at 50% 50%, #eef1f8 0 9%, #10162a 9.6% 14%, transparent 14.6%), linear-gradient(transparent 47.5%, #10162a 47.5% 52.5%, transparent 52.5%), linear-gradient(#b8323c 50%, #dfe4ef 50%)", edge: "#10162a" },
};

/** What the editor offers, the standard one (null) first. */
export const BACK_CHOICES: { id: BuiltIn | null; name: string }[] = [{ id: null, name: STANDARD.name }, ...BACK_IDS.map((id) => ({ id, name: BUILT_IN[id].name }))];

export const backUrl = (id: string) => `/api/backs/${id}`;

function lookOf(back: string | undefined): Look {
  const b = cleanBack(back);
  if (!b) return STANDARD;
  // The standard one lies underneath: a picture still loading (or deleted since) leaves no hole.
  if (isUploadedBack(b)) return { name: "Gambar unggahan", background: `url("${backUrl(b)}") center / cover no-repeat, ${STANDARD.background}`, edge: "#0f1526" };
  return BUILT_IN[b as BuiltIn];
}

/** The variables that make every `.card-back` inside an element look like this one. */
export function backStyle(back: string | undefined): CSSProperties {
  const { background, edge } = lookOf(back);
  return { "--card-back": background, "--card-back-edge": edge } as CSSProperties;
}

// ------------------------------------------------------------- setting

const HIDE_KEY = "tcg.backs.hide";
const listeners = new Set<() => void>();
let hidden: boolean | null = null;
/** "Hide the pictures opponents uploaded" (their built-in designs still show). */
export const hideBacks = {
  subscribe(l: () => void) {
    listeners.add(l);
    return () => { listeners.delete(l); };
  },
  get(): boolean {
    if (hidden === null) {
      try { hidden = localStorage.getItem(HIDE_KEY) === "1"; } catch { hidden = false; }
    }
    return hidden;
  },
  getServer: () => false,
  set(on: boolean) {
    hidden = on;
    try { localStorage.setItem(HIDE_KEY, on ? "1" : "0"); } catch { /* storage blocked: still applies for this visit */ }
    listeners.forEach((l) => l());
  },
};

const REPORTED_KEY = "tcg.backs.reported";
const REPORTED_MAX = 200;
const NONE: readonly string[] = [];
let reported: readonly string[] | null = null;
/** The pictures you reported: never shown again in this browser. */
export const reportedBacks = {
  subscribe: hideBacks.subscribe,
  get(): readonly string[] {
    if (reported === null) {
      try {
        const raw = JSON.parse(localStorage.getItem(REPORTED_KEY) ?? "[]") as unknown;
        reported = Array.isArray(raw) ? raw.filter(isUploadedBack) : NONE;
      } catch { reported = NONE; }
    }
    return reported;
  },
  getServer: () => NONE,
  add(id: string) {
    if (reportedBacks.get().includes(id)) return;
    reported = [...reportedBacks.get(), id].slice(-REPORTED_MAX);
    try { localStorage.setItem(REPORTED_KEY, JSON.stringify(reported)); } catch { /* storage blocked: still applies for this visit */ }
    listeners.forEach((l) => l());
  },
};

/** The back to show for a seat: an uploaded one that isn't yours gives way to the standard one when you hide those, or reported it. */
export const shownBack = (back: string | undefined, mine: boolean, hide: boolean, reported: readonly string[]) =>
  (!mine && isUploadedBack(back) && (hide || reported.includes(back)) ? undefined : back);

/** Give each player's cards their back while the board is up. `own`: the seat that's yours, null when you only watch. */
export function useBoardBacks(backs: [string | undefined, string | undefined], own: PlayerId | null) {
  const hide = useSyncExternalStore(hideBacks.subscribe, hideBacks.get, hideBacks.getServer);
  const reported = useSyncExternalStore(reportedBacks.subscribe, reportedBacks.get, reportedBacks.getServer);
  const [a, b] = backs.map((x, p) => shownBack(x, p === own, hide, reported));
  useLayoutEffect(() => {
    const root = document.documentElement.style;
    [a, b].forEach((x, p) => {
      if (!x) return;
      const { background, edge } = lookOf(x);
      root.setProperty(`--back-p${p}`, background);
      root.setProperty(`--back-p${p}-edge`, edge);
    });
    return () => [0, 1].forEach((p) => { root.removeProperty(`--back-p${p}`); root.removeProperty(`--back-p${p}-edge`); });
  }, [a, b]);
}
