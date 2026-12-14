/**
 * In-memory card database, loaded from the seeded snapshot
 * (src/data/cards.generated.json — produced by `npm run seed:cards`).
 *
 * This module loads ~2k card definitions; keep it on the server side (deck
 * resolution, API routes). The client only ever receives the ~120 CardDefs of
 * the two decks actually in play.
 */

import type { CardDef } from "@/legacy/engine/types";
import raw from "./cards.generated.json";

const cards = raw as CardDef[];
const byId = new Map<string, CardDef>(cards.map((c) => [c.id, c]));

export function getCard(id: string): CardDef {
  const card = byId.get(id);
  if (!card) throw new Error(`Unknown card id: ${id}`);
  return card;
}

export function hasCard(id: string): boolean {
  return byId.has(id);
}

export function allCards(): CardDef[] {
  return cards;
}

export function findByName(name: string): CardDef[] {
  return cards.filter((c) => c.name === name);
}
