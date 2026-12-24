/**
 * Deck lists as text, and a deck's make-up (deck builder polish).
 *
 * Text follows the PTCGL export shape, one card per line under section
 * headers:
 *
 *   Pokémon: 12
 *   4 Charmander MA2 11
 *   Trainer: 36
 *   4 Bola Ultra MA1 123
 *   Energi: 12
 *   12 Energi Dasar {Api}
 *
 * Import reads that, and English PTCGL lists too: a line resolves by its
 * printing (Indonesian product + number, or an English set code + number
 * through PTCGL_SETS), then by Indonesian name, then by English name.
 * Headers and blank lines are skipped.
 */
import type { CardData, EnergyType } from "@/data/card-data";
import type { DeckList } from "@/engine/deck";
import { evenHalves, type PackCard } from "@/engine/platform/cardpack";

export const CATEGORY_ORDER: Record<CardData["category"], number> = { Pokemon: 0, Trainer: 1, Energy: 2 };
export const CATEGORY_LABEL: Record<CardData["category"], string> = { Pokemon: "Pokémon", Trainer: "Trainer", Energy: "Energi" };

type Entry = { key: string; qty: number; c: PackCard };

/** Deck entries in display order: by category, then Indonesian name. */
export function sortedEntries(list: DeckList, index: Map<string, PackCard>): Entry[] {
  return list.cards.flatMap((e) => {
    const c = index.get(e.key);
    return c && e.qty > 0 ? [{ ...e, c }] : [];
  }).sort((a, b) => CATEGORY_ORDER[a.c.data.category] - CATEGORY_ORDER[b.c.data.category] || a.c.data.nameId.localeCompare(b.c.data.nameId, "id"));
}

/** "MA1 123/126" → "MA1 123"; English pool printings ("sv08-002") carry no product the Indonesian lists know. */
function printingLabel(c: PackCard): string {
  const m = c.printing.match(/^(\S+) (\d+)(?:\/\S+)?$/);
  return m ? ` ${m[1]} ${Number(m[2])}` : "";
}

export function deckToText(list: DeckList, index: Map<string, PackCard>): string {
  const entries = sortedEntries(list, index);
  const out: string[] = [];
  for (const cat of ["Pokemon", "Trainer", "Energy"] as const) {
    const group = entries.filter((e) => e.c.data.category === cat);
    if (!group.length) continue;
    out.push(`${CATEGORY_LABEL[cat]}: ${group.reduce((n, e) => n + e.qty, 0)}`);
    for (const e of group) out.push(`${e.qty} ${e.c.data.nameId}${printingLabel(e.c)}`);
    out.push("");
  }
  return out.join("\n").trim() + "\n";
}

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\p{L}\p{N}{}]+/gu, " ").trim();
const HEADER = /^(pok[eé]mon|trainer|energ(y|i)|total cards)\b.*?:?\s*\d*\s*$/i;

/** PTCGL / Limitless set codes → TCGdex set ids, for the sets in the pool (H/I/J Standard). */
export const PTCGL_SETS: Record<string, string> = {
  tef: "sv05", twm: "sv06", sfa: "sv06.5", scr: "sv07", ssp: "sv08", pre: "sv08.5", jtg: "sv09", dri: "sv10",
  blk: "sv10.5b", wht: "sv10.5w", meg: "me01", pfl: "me02", asc: "me02.5", por: "me03", cri: "me04", pbl: "me05", dlr: "me06",
  mee: "mee", "30c": "30th", svp: "svp", "pr-sv": "svp", mep: "mep", "pr-me": "mep",
};

export interface ParsedDeck { cards: { key: string; qty: number }[]; unknown: string[] }

/** Text → deck cards. Lines it can't place come back in `unknown`, as written. */
export function textToDeck(text: string, pack: PackCard[]): ParsedDeck {
  const byPrinting = new Map<string, PackCard>();
  const byName = new Map<string, PackCard>();
  const byId = new Map<string, PackCard>();
  for (const c of pack) {
    for (const id of c.ids ?? []) byId.set(id, c);
    const m = c.printing.match(/^(\S+) (\d+)/);
    if (m) byPrinting.set(`${m[1].toLowerCase()} ${Number(m[2])}`, c);
    // First card wins a name: the pack is stable, so the choice is too.
    for (const n of [c.data.nameId, c.data.nameEn]) if (!byName.has(norm(n))) byName.set(norm(n), c);
  }
  const qty = new Map<string, number>();
  const unknown: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || HEADER.test(line)) continue;
    const m = line.match(/^(\d+)\s*x?\s+(.+)$/i);
    if (!m) {
      unknown.push(line);
      continue;
    }
    const n = Number(m[1]);
    const rest = m[2].trim();
    const set = rest.match(/^(.*?)\s+([A-Za-z0-9.-]+)\s+(\d+)$/);
    const tcgdex = set && PTCGL_SETS[set[2].toLowerCase()];
    const card = (set && byPrinting.get(`${set[2].toLowerCase()} ${Number(set[3])}`))
      ?? (tcgdex ? byId.get(`${tcgdex}-${set![3].padStart(3, "0")}`) : undefined)
      ?? byName.get(norm(set ? set[1] : rest)) ?? byName.get(norm(rest));
    if (!card || n <= 0) {
      unknown.push(line);
      continue;
    }
    qty.set(card.data.key, (qty.get(card.data.key) ?? 0) + n);
  }
  return { cards: evenHalves([...qty].map(([key, q]) => ({ key, qty: q })), new Map(pack.map((c) => [c.data.key, c]))), unknown };
}

export interface DeckStats {
  pokemon: number; trainer: number; energy: number;
  basic: number; stage1: number; stage2: number;
  supporter: number; item: number; tool: number; stadium: number;
  /** Energy cards by the type they provide; Special Energy under "special". */
  energyTypes: [EnergyType | "special", number][];
}

export function deckStats(list: DeckList, index: Map<string, PackCard>): DeckStats {
  const s: DeckStats = { pokemon: 0, trainer: 0, energy: 0, basic: 0, stage1: 0, stage2: 0, supporter: 0, item: 0, tool: 0, stadium: 0, energyTypes: [] };
  const types = new Map<EnergyType | "special", number>();
  for (const { qty, c } of sortedEntries(list, index)) {
    const d = c.data;
    if (d.category === "Pokemon") {
      s.pokemon += qty;
      if (d.stage === "Basic") s.basic += qty;
      else if (d.stage === "Stage1") s.stage1 += qty;
      else s.stage2 += qty;
    } else if (d.category === "Trainer") {
      s.trainer += qty;
      if (d.trainerType === "Supporter") s.supporter += qty;
      else if (d.trainerType === "Item") s.item += qty;
      else if (d.trainerType === "Tool") s.tool += qty;
      else s.stadium += qty;
    } else {
      s.energy += qty;
      const k = d.energyType === "Basic" && d.provides ? d.provides : "special";
      types.set(k, (types.get(k) ?? 0) + qty);
    }
  }
  s.energyTypes = [...types].sort((a, b) => b[1] - a[1]);
  return s;
}
