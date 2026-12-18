/**
 * The heads side of a deck's coin. An official deck uses its own; a custom
 * deck picks one (COIN_IDS): an official deck's, a crop of its cover card's
 * art, or an emblem. Without a pick it keeps the coin of the deck it borrows
 * its colours from.
 */
import type { DeckId } from "@/data/card-data";
import type { CoinConfig } from "@/data/decklists";
import type { CoinId } from "@/engine/deck";
import type { SeatView } from "@/server/protocol";
import { DECK_META } from "./deck-meta";

/** An emblem fills most of the coin, centred. */
const emblem = (name: string, colors: [string, string], rim: string): CoinConfig => ({ art: `/coins/${name}.svg`, colors, rim, focus: { x: 0.5, y: 0.5, zoom: 0.74 } });
const EMBLEMS: Record<"star" | "crown" | "bolt" | "leaf", CoinConfig> = {
  star: emblem("star", ["#FFE6A0", "#C98F16"], "#5A3D05"),
  crown: emblem("crown", ["#F6C6FA", "#B04FC0"], "#4A1D52"),
  bolt: emblem("bolt", ["#3B3F5C", "#12142A"], "#05060F"),
  leaf: emblem("leaf", ["#B7F5C8", "#1F8A4C"], "#0F3D22"),
};

/** In the order the deck builder offers them. */
export const COIN_CHOICES: { id: CoinId; name: string }[] = [
  { id: "cover", name: "Kartu sampul" },
  ...(["charizard", "gardevoir", "sharpedo", "dragonite"] as const).map((id) => ({ id, name: DECK_META[id].name })),
  { id: "star", name: "Bintang" }, { id: "crown", name: "Mahkota" }, { id: "bolt", name: "Petir" }, { id: "leaf", name: "Daun" },
];

/** A coin's heads config. `look`: the official deck the custom one borrows from; `cover`: its cover card's image. */
export function coinConfig(id: CoinId | undefined, look: DeckId, cover?: string): CoinConfig {
  const base = DECK_META[look].coin;
  if (!id) return base;
  if (id === "cover") return cover ? { art: cover, colors: base.colors, rim: base.rim, focus: { x: 0.5, y: 0.31, zoom: 1.75 }, ratio: 88 / 63 } : base;
  if (id in EMBLEMS) return EMBLEMS[id as keyof typeof EMBLEMS];
  return DECK_META[id as DeckId].coin;
}

/** The coin of the deck in this seat. */
export const seatCoin = (seat: SeatView | null | undefined): CoinConfig =>
  coinConfig(seat?.custom?.coin, seat?.deck ?? "charizard", seat?.custom?.cover?.image);
