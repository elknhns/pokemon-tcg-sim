/** What the editor holds: a deck being changed, with its earlier versions to go back to. */
import { cleanDeckList, type CoinId, type DeckList } from "@/engine/deck";
import { evenHalves, type PackCard } from "@/engine/platform/cardpack";

export interface Edit { name: string; qty: Record<string, number>; cover?: string; coin?: CoinId; back?: string }
export interface Edits {
  past: Edit[];
  now: Edit;
  /** What the last change was, when more of the same belong to it (typing a name is one step back, not one per letter). */
  tag?: string;
}

const KEEP = 100;
export const NEW_NAME = "Deck baru";
export const EMPTY_EDIT: Edit = { name: NEW_NAME, qty: {} };

export function step(e: Edits, next: Edit, tag?: string): Edits {
  if (next === e.now) return e;
  if (tag && tag === e.tag) return { ...e, now: next };
  return { past: [...e.past, e.now].slice(-KEEP), now: next, tag };
}

export function undo(e: Edits): Edits {
  const before = e.past.at(-1);
  return before ? { past: e.past.slice(0, -1), now: before } : e;
}

/** A saved list as the editor holds it: under the pack's own keys (a card may have had another one), without cards the pack doesn't have. */
export function toEdit(list: DeckList, index: Map<string, PackCard>): Edit {
  const now = (key: string) => index.get(key)?.data.key;
  const qty: Record<string, number> = {};
  for (const e of evenHalves(list.cards, index)) {
    const key = now(e.key);
    if (key) qty[key] = (qty[key] ?? 0) + e.qty;
  }
  const cover = list.cover && now(list.cover);
  return { name: list.name, qty, ...(cover ? { cover } : {}), ...(list.coin ? { coin: list.coin } : {}), ...(list.back ? { back: list.back } : {}) };
}

export function toList(e: Edit): DeckList {
  return {
    name: e.name,
    cards: Object.entries(e.qty).filter(([, n]) => n > 0).map(([key, qty]) => ({ key, qty })),
    ...(e.cover && e.qty[e.cover] > 0 ? { cover: e.cover } : {}),
    ...(e.coin ? { coin: e.coin } : {}),
    ...(e.back ? { back: e.back } : {}),
  };
}

/** The name as it's saved: the same clean-up as the server's, so a saved deck doesn't come back changed. */
export const cleanName = (name: string) => cleanDeckList({ name, cards: [] })!.name;

export function sameList(a: DeckList, b: DeckList): boolean {
  const qty = new Map(b.cards.map((c) => [c.key, c.qty]));
  return a.name === b.name && a.cover === b.cover && a.coin === b.coin && a.back === b.back
    && a.cards.length === b.cards.length && a.cards.every((c) => qty.get(c.key) === c.qty);
}
