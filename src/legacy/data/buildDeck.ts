/**
 * Resolves a DeckList (ids + counts) into the flat CardDef[] the engine's
 * `initGame` expects. Server-side: pulls full definitions from the card DB.
 */

import type { CardDef } from "@/legacy/engine/types";
import { getCard } from "./cardDb";
import { type DeckList } from "./decks";

export function deckSize(deck: DeckList): number {
  return deck.cards.reduce((n, e) => n + e.count, 0);
}

export function expandDeck(deck: DeckList): CardDef[] {
  const out: CardDef[] = [];
  for (const entry of deck.cards) {
    const card = getCard(entry.id);
    for (let i = 0; i < entry.count; i++) out.push(card);
  }
  return out;
}
