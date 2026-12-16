/**
 * The player's own decks (C4), kept in this browser (localStorage). No
 * account yet (A1): a deck travels to a room as a plain list, and the room
 * checks it against its card pack.
 */
import type { DeckList } from "@/engine/deck";

export interface SavedDeck extends DeckList {
  id: string;
  updatedAt: number;
}

const KEY = "tcg.decks";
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

function write(decks: SavedDeck[]) {
  cache = [...decks].sort((a, b) => b.updatedAt - a.updatedAt);
  localStorage.setItem(KEY, JSON.stringify(cache));
  listeners.forEach((l) => l());
}

const EMPTY: SavedDeck[] = [];
/** For useSyncExternalStore. */
export const savedDecks = {
  subscribe(l: () => void) {
    listeners.add(l);
    const onStorage = (e: StorageEvent) => {
      if (e.key !== KEY) return;
      cache = null;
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

export function saveDeck(d: DeckList & { id?: string }): SavedDeck {
  const deck: SavedDeck = { id: d.id ?? crypto.randomUUID(), name: d.name, cards: d.cards.filter((c) => c.qty > 0), updatedAt: Date.now() };
  write([deck, ...read().filter((x) => x.id !== deck.id)]);
  return deck;
}

export function deleteDeck(id: string) {
  write(read().filter((x) => x.id !== id));
}

export const deckCount = (d: DeckList) => d.cards.reduce((n, c) => n + c.qty, 0);
