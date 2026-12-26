/** Opening hands, for trying out a deck in the editor. */
import type { DeckList } from "@/engine/deck";
import type { PackCard } from "@/engine/platform/cardpack";

export const HAND_SIZE = 7;

/** Can start the game in the Active Spot: a Basic Pokémon. */
export const isStarter = (c: PackCard) => c.data.category === "Pokemon" && c.data.stage === "Basic";

/** The chance (0…1) that `HAND_SIZE` cards from `total` hold none of `basics`: a mulligan. */
export function mulliganChance(total: number, basics: number): number {
  if (total < HAND_SIZE) return basics ? 0 : 1;
  let p = 1;
  for (let i = 0; i < HAND_SIZE; i++) p *= Math.max(0, total - basics - i) / (total - i);
  return p;
}

/** A random opening hand (fewer cards when the deck has fewer). */
export function drawHand(list: DeckList, index: Map<string, PackCard>, rnd: () => number = Math.random): PackCard[] {
  const deck = list.cards.flatMap(({ key, qty }) => { const c = index.get(key); return c ? Array<PackCard>(qty).fill(c) : []; });
  const n = Math.min(HAND_SIZE, deck.length);
  for (let i = 0; i < n; i++) {
    const j = i + Math.floor(rnd() * (deck.length - i));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck.slice(0, n);
}
