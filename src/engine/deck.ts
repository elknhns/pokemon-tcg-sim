/**
 * Decks beyond the four official lists (C4): a player's own 60 cards, and
 * the rules every deck has to meet.
 */

import type { CardData, DeckId, EnergyType } from "@/data/card-data";

/** A deck as the builder saves it and the room receives it: card keys and copies. */
export interface DeckList {
  name: string;
  cards: { key: string; qty: number }[];
  /** The card shown for the deck (deck pick, result screen, coin): a key in `cards`. Default: its first Pokémon (coverOf). */
  cover?: string;
  /** The heads side of the deck's coin. Default: the official deck whose look it borrows. */
  coin?: CoinId;
  /** The back of its cards: one of BACK_IDS, or an uploaded picture ("u-…"). Default: the standard blue. */
  back?: string;
}

/** Heads designs a custom deck can pick: the four official decks' coins, its cover card, or an emblem. */
export const COIN_IDS = ["charizard", "gardevoir", "sharpedo", "dragonite", "cover", "star", "crown", "bolt", "leaf"] as const;
export type CoinId = (typeof COIN_IDS)[number];

/** Card back designs besides the standard blue one. */
export const BACK_IDS = ["red", "green", "purple", "gold", "night", "ocean", "ball"] as const;
/** An uploaded card back's size in pixels (63:88, like a card). */
export const BACK_W = 504, BACK_H = 704;
export const isUploadedBack = (back: unknown): back is string => typeof back === "string" && /^u-[0-9a-f]{32}$/.test(back);
/** A card back from outside, or undefined for the standard one (and for anything unknown). */
export const cleanBack = (back: unknown): string | undefined => (isUploadedBack(back) ? back : BACK_IDS.find((b) => b === back));

/** The card a deck is shown by: its chosen cover while that card is still in it, else its first Pokémon, else its first card. */
export function coverOf(list: DeckList, isPokemon: (key: string) => boolean): string | undefined {
  if (list.cover && list.cards.some((e) => e.key === list.cover)) return list.cover;
  return (list.cards.find((e) => isPokemon(e.key)) ?? list.cards[0])?.key;
}

/** A deck a game is built from: one of the official lists, or a custom one with keys the catalog knows. */
export type DeckSpec = DeckId | { look: DeckId; name: string; cards: { key: string; qty: number }[] };

export const DECK_SIZE = 60;
export const DECK_NAME_MAX = 30;
/** Copies of one card name a deck may run (basic Energy is exempt). */
export const COPY_LIMIT = 4;

const isBasicEnergy = (card: CardData) => card.category === "Energy" && card.energyType === "Basic";
const isAceSpec = (card: CardData) => card.category === "Trainer" && !!card.aceSpec;

/**
 * How many more copies of `card` the deck can take under the copy rules:
 * 4 per card name (counted across printings), 1 ACE SPEC per deck, no
 * limit on basic Energy. The deck builder disables "add" at 0.
 */
export function copiesLeft(entries: { card: CardData; qty: number }[], card: CardData): number {
  if (isBasicEnergy(card)) return Infinity;
  const sum = (match: (c: CardData) => boolean) => entries.reduce((n, e) => n + (match(e.card) ? e.qty : 0), 0);
  let left = COPY_LIMIT - sum((c) => c.nameEn === card.nameEn);
  if (isAceSpec(card)) left = Math.min(left, 1 - sum(isAceSpec));
  return Math.max(0, left);
}

/**
 * Deck legality for a single deck: returns human-readable problems, [] if legal.
 * `entries` pairs each card's data with how many copies the deck runs.
 */
export function deckProblems(entries: { card: CardData; qty: number }[]): string[] {
  const problems: string[] = [];
  const total = entries.reduce((n, e) => n + e.qty, 0);
  if (total !== DECK_SIZE) problems.push(`deck berisi ${total} kartu (harus ${DECK_SIZE})`);

  // Copy limit counts by card name across printings; basic Energy is exempt.
  const byName = new Map<string, number>();
  for (const { card, qty } of entries) {
    if (isBasicEnergy(card)) continue;
    byName.set(card.nameEn, (byName.get(card.nameEn) ?? 0) + qty);
  }
  for (const [name, n] of byName) if (n > COPY_LIMIT) problems.push(`${name}: ${n} kopi (maks ${COPY_LIMIT})`);

  const aceSpec = entries.filter((e) => isAceSpec(e.card));
  const aceCount = aceSpec.reduce((n, e) => n + e.qty, 0);
  if (aceCount > 1) problems.push(`ACE SPEC: ${aceCount} kartu (maks 1): ${aceSpec.map((e) => e.card.nameEn).join(", ")}`);

  if (!entries.some((e) => e.card.category === "Pokemon" && e.card.stage === "Basic")) {
    problems.push("tidak ada Pokémon Basic");
  }
  return problems;
}

/** Which official deck's art (coin, sleeves, colours) a custom deck borrows: by its main Pokémon type. */
const LOOK: Partial<Record<EnergyType, DeckId>> = {
  Fire: "charizard", Grass: "charizard", Fighting: "charizard",
  Psychic: "gardevoir", Metal: "gardevoir",
  Water: "sharpedo", Darkness: "sharpedo", Lightning: "sharpedo",
  Dragon: "dragonite", Colorless: "dragonite",
};

export function lookFor(entries: { card: CardData; qty: number }[]): DeckId {
  const count = new Map<EnergyType, number>();
  for (const { card, qty } of entries) {
    if (card.category !== "Pokemon") continue;
    for (const t of card.types) count.set(t, (count.get(t) ?? 0) + qty);
  }
  const top = [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
  return (top && LOOK[top]) || "charizard";
}

/** A list from the network, cleaned up: a trimmed name, whole positive copies, keys merged. Null when it isn't one. */
export function cleanDeckList(raw: unknown): DeckList | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as { name?: unknown; cards?: unknown; cover?: unknown; coin?: unknown; back?: unknown };
  if (!Array.isArray(o.cards) || o.cards.length > DECK_SIZE) return null;
  const qty = new Map<string, number>();
  for (const e of o.cards as { key?: unknown; qty?: unknown }[]) {
    if (!e || typeof e.key !== "string" || e.key.length > 80 || !Number.isInteger(e.qty) || (e.qty as number) < 1) return null;
    qty.set(e.key, (qty.get(e.key) ?? 0) + (e.qty as number));
  }
  const name = typeof o.name === "string" ? o.name.trim().replace(/\s+/g, " ").slice(0, DECK_NAME_MAX) : "";
  const cover = typeof o.cover === "string" && qty.has(o.cover) ? o.cover : undefined;
  const coin = COIN_IDS.find((c) => c === o.coin);
  const back = cleanBack(o.back);
  return { name: name || "Deck saya", cards: [...qty].map(([key, n]) => ({ key, qty: n })), ...(cover ? { cover } : {}), ...(coin ? { coin } : {}), ...(back ? { back } : {}) };
}
