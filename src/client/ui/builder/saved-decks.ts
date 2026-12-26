/**
 * The player's own decks (C4), kept in this browser (localStorage). A deck
 * travels to a room as a plain list, and the room checks it against its card
 * pack. Signed in (A1), the decks also sync with the account: per deck, the
 * newer copy wins, and a deletion is kept as a tombstone so it syncs too.
 */
import type { DeckList } from "@/engine/deck";

export interface SavedDeck extends DeckList {
  id: string;
  updatedAt: number;
  /** Listed first. */
  fav?: true;
}

const KEY = "tcg.decks";
/** Deleted deck ids → when, until the account has heard about it. */
const DELETED_KEY = "tcg.decks.deleted";
const listeners = new Set<() => void>();
let cache: SavedDeck[] | null = null;

function read(): SavedDeck[] {
  if (cache) return cache;
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]") as SavedDeck[];
    cache = Array.isArray(raw) ? raw.filter((d) => d && typeof d.id === "string" && Array.isArray(d.cards)) : [];
  } catch {
    cache = [];
  }
  return cache;
}

function write(decks: SavedDeck[], sync = true) {
  cache = [...decks].sort((a, b) => Number(!!b.fav) - Number(!!a.fav) || b.updatedAt - a.updatedAt);
  localStorage.setItem(KEY, JSON.stringify(cache));
  listeners.forEach((l) => l());
  if (sync) scheduleSync();
}

function readDeleted(): Record<string, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(DELETED_KEY) ?? "{}") as unknown;
    return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, number>) : {};
  } catch {
    return {};
  }
}
const writeDeleted = (d: Record<string, number>) => localStorage.setItem(DELETED_KEY, JSON.stringify(d));

// ---------------------------------------------------------------- sync

type Rec = SavedDeck & { deleted?: true };
let syncOn = false;
let timer: ReturnType<typeof setTimeout> | null = null;

/** Signed in or out (account.ts): signed in, sync now and after every change. */
export function setDeckSync(on: boolean) {
  syncOn = on;
  if (on) void syncDecks();
}

function scheduleSync() {
  if (!syncOn) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void syncDecks(), 800);
}

/** Send every deck and tombstone; keep what the account answers (newest per id from all devices). */
export async function syncDecks(): Promise<boolean> {
  if (!syncOn || typeof localStorage === "undefined") return false;
  const deleted = readDeleted();
  const records = [...read(), ...Object.entries(deleted).map(([id, updatedAt]) => ({ id, updatedAt, deleted: true }))];
  try {
    const res = await fetch("/api/decks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ decks: records }) });
    if (!res.ok) return false;
    const { decks } = (await res.json()) as { decks: Rec[] };
    // Newest per id wins across the answer and this browser as it is now (a change made while the request was out stays).
    const best = new Map<string, Rec>();
    const put = (r: Rec) => (best.get(r.id)?.updatedAt ?? -1) < r.updatedAt && best.set(r.id, r);
    decks.forEach(put);
    read().forEach(put);
    Object.entries(readDeleted()).forEach(([id, updatedAt]) => put({ id, updatedAt, deleted: true, name: "", cards: [] }));
    const server = new Map(decks.map((d) => [d.id, d.updatedAt]));
    const newer = [...best.values()].filter((r) => (server.get(r.id) ?? -1) < r.updatedAt);
    writeDeleted(Object.fromEntries(newer.filter((r) => r.deleted).map((r) => [r.id, r.updatedAt])));
    write([...best.values()].filter((r) => !r.deleted).map(({ id, name, cards, cover, coin, back, fav, updatedAt }) => ({ id, name, cards, ...(cover ? { cover } : {}), ...(coin ? { coin } : {}), ...(back ? { back } : {}), ...(fav ? { fav } : {}), updatedAt })), false);
    if (newer.length) scheduleSync(); // the account hasn't seen these yet
    return true;
  } catch {
    return false; // offline: try again after the next change
  }
}

const EMPTY: SavedDeck[] = [];
/** For useSyncExternalStore. */
export const savedDecks = {
  subscribe(l: () => void) {
    listeners.add(l);
    const onStorage = (e: StorageEvent) => {
      if (e.key !== KEY && e.key !== DRAFT_KEY) return;
      cache = draftCache = null;
      l();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(l);
      window.removeEventListener("storage", onStorage);
    };
  },
  get: () => read(),
  getServer: () => EMPTY,
};

export function saveDeck(d: DeckList & { id?: string; fav?: true }): SavedDeck {
  const cards = d.cards.filter((c) => c.qty > 0);
  const cover = d.cover && cards.some((c) => c.key === d.cover) ? d.cover : undefined;
  const deck: SavedDeck = { id: d.id ?? crypto.randomUUID(), name: d.name, cards, ...(cover ? { cover } : {}), ...(d.coin ? { coin: d.coin } : {}), ...(d.back ? { back: d.back } : {}), updatedAt: Date.now() };
  if (d.fav ?? read().find((x) => x.id === deck.id)?.fav) deck.fav = true;
  // Saved again after a deletion (undone): newer than its tombstone, wherever that one got to.
  const { [deck.id]: gone, ...deleted } = readDeleted();
  if (gone !== undefined) {
    deck.updatedAt = Math.max(deck.updatedAt, gone + 1);
    writeDeleted(deleted);
  }
  write([deck, ...read().filter((x) => x.id !== deck.id)]);
  return deck;
}

export function deleteDeck(id: string) {
  writeDeleted({ ...readDeleted(), [id]: Date.now() });
  write(read().filter((x) => x.id !== id));
}

export function toggleFav(id: string) {
  write(read().map((d) => {
    if (d.id !== id) return d;
    const { fav, ...rest } = d;
    return { ...rest, ...(fav ? {} : { fav: true as const }), updatedAt: Date.now() };
  }));
}

// -------------------------------------------------------------- drafts

/** Unsaved changes in the editor, by deck id (a new deck has its id from the start). Only in this browser. */
export interface Draft extends DeckList { at: number }
const DRAFT_KEY = "tcg.decks.drafts";
let draftCache: Record<string, Draft> | null = null;
const NO_DRAFTS: Record<string, Draft> = {};

function readDrafts(): Record<string, Draft> {
  if (draftCache) return draftCache;
  if (typeof localStorage === "undefined") return NO_DRAFTS;
  try {
    const raw = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "{}") as unknown;
    draftCache = raw && typeof raw === "object" && !Array.isArray(raw)
      ? Object.fromEntries(Object.entries(raw as Record<string, Draft>).filter(([, d]) => d && typeof d.name === "string" && Array.isArray(d.cards)))
      : {};
  } catch {
    draftCache = {};
  }
  return draftCache;
}

/** Keep (or, with null, drop) a deck's draft. */
export function setDraft(id: string, list: DeckList | null) {
  const { [id]: had, ...rest } = readDrafts();
  if (!list && !had) return;
  draftCache = list ? { ...rest, [id]: { ...list, at: Date.now() } } : rest;
  localStorage.setItem(DRAFT_KEY, JSON.stringify(draftCache));
  listeners.forEach((l) => l());
}

export const deckDrafts = { subscribe: savedDecks.subscribe, get: readDrafts, getServer: () => NO_DRAFTS };

export const deckCount = (d: DeckList) => d.cards.reduce((n, c) => n + c.qty, 0);
