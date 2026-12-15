/**
 * What the pre-game screens show about a deck: its Mega ace (card art), type,
 * play style and a one-line pitch, plus the coin config. Card data comes from
 * the generated catalog; style/blurb are UI copy and live here.
 */
import type { DeckId, EnergyType } from "@/data/card-data";
import { DECKLISTS, type CoinConfig } from "@/data/decklists";
import { deck, DECK_IDS } from "@/engine/catalog";
import { TYPE_ID } from "../game/model";

export interface DeckMeta {
  id: DeckId;
  name: string;
  type: EnergyType;
  typeName: string;
  /** Accent for rings and dots (readable on the dark panel, unlike some type colours). */
  color: string;
  style: string;
  blurb: string;
  /** Mega ace card image (large + small). */
  ace: { image: string; small: string };
  coin: CoinConfig;
  /** Every list entry with its art, for the "Lihat 60 kartu" sheet. */
  cards: { no: string; qty: number; name: string; small: string }[];
}

const COPY: Record<DeckId, { style: string; blurb: string; color: string }> = {
  charizard: { color: "#F26B3A", style: "Burst", blurb: "Kumpulkan Energi Api, lalu buang semuanya lewat Inferno X untuk kerusakan masif dalam satu pukulan." },
  gardevoir: { color: "#D67AE0", style: "Kontrol", blurb: "Bangun Energi Psikis di seluruh Arena dan manfaatkan Mega Diancie ex sebagai penyerang kedua." },
  sharpedo: { color: "#8B7BD8", style: "Agresif", blurb: "Serang cepat, sebar kerusakan ke Bangku lawan dengan Munkidori dan Toxtricity." },
  dragonite: { color: "#E0B341", style: "Tangguh", blurb: "Evolusi bertahap lewat Dragonair, didukung Eelektrik dan Mega Kangaskhan ex." },
};

function build(id: DeckId): DeckMeta {
  const list = DECKLISTS.find((d) => d.id === id)!;
  const data = deck(id);
  const art = new Map(data.entries.map((e) => [e.no, e]));
  const aceNo = list.entries.find((e) => e.nameId === list.nameId)!.no;
  const ace = art.get(aceNo)!;
  return {
    id, name: list.nameId, type: list.type, typeName: TYPE_ID[list.type],
    ...COPY[id],
    ace: { image: ace.image, small: ace.imageSmall },
    coin: list.coin,
    cards: list.entries.map((e) => ({ no: e.no, qty: e.qty, name: e.nameId, small: art.get(e.no)!.imageSmall })),
  };
}

export const DECK_META: Record<DeckId, DeckMeta> = Object.fromEntries(DECK_IDS.map((id) => [id, build(id)])) as Record<DeckId, DeckMeta>;
