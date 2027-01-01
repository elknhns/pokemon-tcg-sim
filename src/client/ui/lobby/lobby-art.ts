"use client";
/** What the deck pick shows and needs loaded early: deck thumbnails, coins, the card pack's index. */
import { useEffect, useState } from "react";
import { META_DECKS, type MetaDeck } from "@/data/meta-decks";
import { DECK_IDS } from "@/engine";
import { coverOf } from "@/engine/deck";
import { packIndex, type CardPack, type PackCard } from "@/engine/platform/cardpack";
import { savedDecks, type SavedDeck } from "../builder/saved-decks";
import { altArt, SMALL_SIZES } from "../game/card-art";
import { preloadImage, preloadRaw, standIns } from "../preload";
import { DECK_META } from "./deck-meta";

/** `sizes` of a deck's thumbnail in the pick; preloading uses the same, so it's the same file. */
export const THUMB_SIZES = "(min-width: 768px) 180px, 50vw";

export const loadDeckThumbs = () => Promise.all(DECK_IDS.map((id) => preloadImage(DECK_META[id].ace.image, THUMB_SIZES)));
export const loadCoins = () => Promise.all(DECK_IDS.map((id) => preloadRaw(DECK_META[id].coin.art)));
/** The small art of a deck's cards, so the board doesn't open with empty cards. */
export const loadDeckCards = (cards: { small: string }[]) => Promise.all(cards.flatMap((c) => (c.small ? [preloadImage(c.small, SMALL_SIZES)] : [])));

let packCache: Promise<Map<string, PackCard>> | null = null;
/** The card pack's index, fetched once (the deck builder's own chunk). */
const loadPackIndex = () => (packCache ??= import("@/data/generated/cardpack.json").then((m) => packIndex(m.default as unknown as CardPack)));

/** The English picture takes over where this one is down (Pic). */
function standIn(src: string, tcgdexId: string) {
  const alt = altArt(tcgdexId, false);
  if (alt && alt !== src) standIns.set(src, alt);
}

/** An own deck's cover art: its picked card, or its first Pokémon. */
export function coverArt(d: SavedDeck, index: Map<string, PackCard>): string | undefined {
  const key = coverOf(d, (k) => index.get(k)?.data.category === "Pokemon");
  const c = key ? index.get(key) : undefined, src = c?.art && (c.art.small || c.art.image);
  if (src) standIn(src, c!.data.tcgdexId);
  return src;
}

/** A tournament deck's cover art (its list carries every card's, so no card pack is needed). */
export const metaCover = (d: MetaDeck) => d.cards.find((c) => c.key === d.cover)!.small;

for (const d of META_DECKS) standIn(metaCover(d), d.coverId);

/** The pack index, once loaded; only fetched while `want`. */
export function usePackIndex(want: boolean): Map<string, PackCard> | null {
  const [index, setIndex] = useState<Map<string, PackCard> | null>(null);
  useEffect(() => {
    if (!want) return;
    let live = true;
    loadPackIndex().then((x) => live && setIndex(x));
    return () => { live = false; };
  }, [want]);
  return index;
}

/** Everything the lobby will want, fetched in the background from the moment a room opens. */
export function warmLobby(): void {
  void loadDeckThumbs();
  void loadCoins();
  const mine = savedDecks.get();
  if (mine.length) {
    void loadPackIndex().then((index) => {
      for (const d of mine) {
        const art = coverArt(d, index);
        if (art) void preloadImage(art, THUMB_SIZES);
      }
    });
  }
}
