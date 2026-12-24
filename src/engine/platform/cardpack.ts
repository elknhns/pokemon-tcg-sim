/**
 * Card pack (C4, DESIGN-card-platform §7): the playable part of the pool as
 * one versioned file, and pinning a deck to it.
 *
 * Pinning: a room copies the definitions its decks use into its own state
 * when the game starts, under content-addressed keys (`<fid>@<script hash>`).
 * A later pack with a fixed script gets a different key, so a running game
 * keeps the rules it started with even when several rooms share one
 * isolate's catalog.
 */

import type { CardData } from "@/data/card-data";
import { card, registerCards } from "../catalog";
import { deckProblems, lookFor, type DeckList, type DeckSpec } from "../deck";
import { registerScripts } from "../effects/query";
import type { CardScript } from "../effects/types";
import { printingOf, sameCardKey, withIdText, type IdCard } from "./id-match";
import { canonical, hash6, statusOf, type SetFile } from "./pool";

export type PackStatus = "reviewed" | "verified" | "vanilla";

export interface PackCard {
  /** `key` is the pool fid, or the hand-written card's key for built-ins. */
  data: CardData;
  /** The pool script; absent for built-ins (code has theirs) and vanilla cards. */
  script?: CardScript;
  status: PackStatus;
  /** Every printing of the card in the pool sets (TCGdex ids, "sv06-128"), so an English list's set and number find it. */
  ids?: string[];
  /** Card art: large and small URLs, when there is any. */
  art?: { image: string; small: string };
  /** The printing the data came from: "sv08-002" (pool), or "SV9s 006/139" (Indonesian product + number). */
  printing: string;
  /** A hand-written card: data and script ship with the code. */
  builtin?: true;
}

export interface CardPack {
  /** Hash of the content: changes whenever any card, script or status does. */
  version: string;
  marks: string[];
  cards: PackCard[];
  /**
   * Keys a card used to have → its key now, so saved decks keep working when a printing gets matched to the
   * right pool card (MA6 029 Pikachu was Unwind's; it's Find a Friend's).
   */
  aliases?: Record<string, string>;
}

/** What a game needs beyond the code: card data, scripts and art, by (pinned) key. */
export interface PinnedDefs {
  version: string;
  cards: CardData[];
  scripts: Record<string, CardScript>;
  art: Record<string, { image: string; small: string }>;
}

const PLAYABLE: ReadonlySet<string> = new Set<PackStatus>(["reviewed", "verified", "vanilla"]);

/**
 * The pack from the stored sets: one entry per distinct card whose status is
 * playable. Built-ins use the hand-written card (Indonesian name and art).
 *
 * With `printed` (fid → its Indonesian printing), the pack holds only cards
 * printed in Indonesia, with the printing's Indonesian name, text and image;
 * built-ins (the official Indonesian decks) are always in.
 */
export function buildPack(
  sets: SetFile[],
  opts: {
    marks: string[];
    builtinArt: (key: string) => PackCard["art"];
    printingArt: (id: string) => PackCard["art"];
    printed?: Map<string, IdCard>;
    printedArt?: (c: IdCard) => PackCard["art"];
    /** One half of a two-card Stadium's picture. */
    halfArt?: (c: IdCard, half: "left" | "right") => PackCard["art"];
  },
): CardPack {
  const cards: PackCard[] = [];
  const seen = new Set<string>();
  // Printings by "same card" (reprints with new wording have their own fid), so every set code finds it.
  const printings = new Map<string, string[]>();
  for (const f of sets) for (const r of f.cards) {
    const k = sameCardKey(r.data);
    printings.set(k, [...(printings.get(k) ?? []), r.id]);
  }
  for (const r of canonical(sets).values()) {
    const status = statusOf(r);
    if (!PLAYABLE.has(status)) continue;
    const id = opts.printed?.get(r.fid);
    if (opts.printed && !id && !r.builtin) continue; // not printed in Indonesia
    const raw = r.builtin ? { ...card(r.builtin), ...(r.data.tags ? { tags: r.data.tags } : {}) } : id ? withIdText(r.data, id) : r.data;
    const data = JSON.parse(JSON.stringify(raw).replace(/<\/?em>/g, "")) as CardData; // the source's markup for italics
    if (seen.has(data.key)) continue;
    seen.add(data.key);
    const halves = id && halvesOf(id);
    if (halves && data.category === "Trainer") {
      // One entry on the official site, two different cards: each half with its own number and picture.
      const ids = [...(printings.get(sameCardKey(r.data)) ?? [r.id])].sort();
      halves.forEach((printing, i) => {
        const half = i ? "right" : "left";
        const art = opts.halfArt?.(id!, half);
        cards.push({
          data: { ...data, key: i ? `${data.key}-r` : data.key, half, effectId: `${pairRule(data.nameId)}\n${data.effectId ?? ""}`.trim() },
          status: status as PackStatus, printing, ...(r.script ? { script: r.script } : {}), ids: [ids[i] ?? ids[0]], ...(art ? { art } : {}),
        });
      });
      continue;
    }
    const art = (r.builtin && opts.builtinArt(r.builtin)) || (id && opts.printedArt?.(id)) || (!opts.printed ? opts.printingArt(r.id) : undefined);
    cards.push({
      data, status: status as PackStatus, printing: id ? printingOf(id) : r.id,
      ...(r.builtin ? { builtin: true as const } : {}),
      ...(!r.builtin && r.script ? { script: r.script } : {}),
      ids: printings.get(sameCardKey(r.data)) ?? [r.id],
      ...(art ? { art } : {}),
    });
  }
  return { version: hash6(JSON.stringify(cards)), marks: opts.marks, cards };
}

/** A two-card Stadium's printings, left half first ("MA7 172/174,173/174" → 172 and 173); null for any other card. */
export function halvesOf(c: IdCard): [string, string] | null {
  const nos = c.collector.split(",").map((x) => x.trim()).filter(Boolean);
  return c.kind === "Stadium" && nos.length === 2 ? [`${c.product} ${nos[0]}`, `${c.product} ${nos[1]}`] : null;
}
/** Printed in small type on both halves (the site's text leaves it out). */
const pairRule = (name: string) => `Kartu ini tidak dapat dimasukkan sendiri, pemain memasukkan kombinasi dari 2 jenis ${name} dari Kartu Pegangan sendiri sebagai 1 lembar Stadium ke Arena.`;

/**
 * Lists with only one half of a two-card Stadium (saved before the halves were separate cards, or imported
 * by name) get half their copies as the other one: a half alone can never be played.
 */
export function evenHalves(list: { key: string; qty: number }[], index: Map<string, PackCard>): { key: string; qty: number }[] {
  const half = (key: string) => { const d = index.get(key)?.data; return d?.category === "Trainer" && d.half ? d : null; };
  return list.flatMap((e) => {
    const d = half(e.key);
    if (!d || e.qty < 2 || list.some((x) => x.key !== e.key && x.qty > 0 && half(x.key)?.nameEn === d.nameEn)) return [e];
    const twin = d.half === "left" ? `${d.key}-r` : d.key.replace(/-r$/, "");
    return index.has(twin) ? [{ ...e, qty: Math.ceil(e.qty / 2) }, { key: twin, qty: Math.floor(e.qty / 2) }] : [e];
  });
}

export const packIndex = (pack: CardPack) => {
  const index = new Map(pack.cards.map((c) => [c.data.key, c]));
  for (const [old, now] of Object.entries(pack.aliases ?? {})) if (!index.has(old) && index.has(now)) index.set(old, index.get(now)!);
  return index;
};

/**
 * The aliases for a new pack: the old pack's, plus every old key that's gone whose printing a new card now
 * has. Only aliases whose target is in the new pack are kept.
 */
export function packAliases(prev: CardPack | undefined, next: CardPack): Record<string, string> {
  if (!prev) return {};
  const keys = new Set(next.cards.map((c) => c.data.key));
  const byPrinting = new Map(next.cards.map((c) => [c.printing, c.data.key]));
  const out: Record<string, string> = {};
  for (const [old, now] of Object.entries(prev.aliases ?? {})) if (!keys.has(old)) out[old] = now;
  for (const c of prev.cards) {
    const now = byPrinting.get(c.printing);
    if (!keys.has(c.data.key) && now) out[c.data.key] = now;
  }
  // An alias to a key that is itself gone follows on to where that one went.
  for (const old of Object.keys(out)) {
    let now = out[old];
    for (let i = 0; i < 5 && !keys.has(now) && out[now]; i++) now = out[now];
    if (keys.has(now)) out[old] = now;
    else delete out[old];
  }
  return out;
}

/** Problems with a list against a pack: cards it doesn't hold, then the deck rules. [] when legal. */
export function checkDeck(pack: CardPack, list: DeckList, index = packIndex(pack)): string[] {
  const unknown = list.cards.filter((e) => !index.has(e.key));
  if (unknown.length) return unknown.map((e) => `kartu tidak tersedia: ${e.key}`);
  return deckProblems(list.cards.map((e) => ({ card: index.get(e.key)!.data, qty: e.qty })));
}

/** The key a pack card plays under: pool cards with a script carry its hash. */
const pinnedKey = (c: PackCard) => (c.script ? `${c.data.key}@${hash6(JSON.stringify(c.script)).slice(0, 4)}` : c.data.key);

/** A legal list (checkDeck first) → the game's deck spec and the definitions to pin. */
export function pinDeck(pack: CardPack, list: DeckList, index = packIndex(pack)): { spec: DeckSpec; defs: PinnedDefs } {
  const defs: PinnedDefs = { version: pack.version, cards: [], scripts: {}, art: {} };
  const cards = evenHalves(list.cards, index).map((e) => {
    const c = index.get(e.key)!;
    const key = pinnedKey(c);
    if (!c.builtin && !defs.cards.some((x) => x.key === key)) {
      defs.cards.push({ ...c.data, key });
      if (c.script) defs.scripts[key] = c.script;
    }
    if (c.art) defs.art[key] = c.art;
    return { key, qty: e.qty };
  });
  const look = lookFor(list.cards.map((e) => ({ card: index.get(e.key)!.data, qty: e.qty })));
  return { spec: { look, name: list.name, cards }, defs };
}

/** Two seats' definitions as one (keys are content-addressed, so they never disagree). */
export const mergeDefs = (a: PinnedDefs, b: PinnedDefs): PinnedDefs => ({
  version: a.version,
  cards: [...a.cards, ...b.cards.filter((c) => !a.cards.some((x) => x.key === c.key))],
  scripts: { ...a.scripts, ...b.scripts },
  art: { ...a.art, ...b.art },
});

/** Make pinned definitions known to this isolate's engine (idempotent). */
export function registerPinned(defs: PinnedDefs): void {
  registerCards(defs.cards);
  registerScripts(defs.scripts);
}

/**
 * A random legal deck from the pack (L4 fuzz): a few evolution lines of one
 * or two types, random Trainers, basic Energy of those types to fill.
 */
export function randomDeck(pack: CardPack, rnd: () => number): DeckList {
  const pick = <T>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
  const mons = pack.cards.filter((c) => c.data.category === "Pokemon");
  const trainers = pack.cards.filter((c) => c.data.category === "Trainer");
  const energy = pack.cards.filter((c) => c.data.category === "Energy" && c.data.energyType === "Basic");
  const qty = new Map<string, number>();
  const byName = new Map<string, number>();
  let total = 0;
  let ace = false;
  const add = (c: PackCard, n: number) => {
    const basicEnergy = c.data.category === "Energy" && c.data.energyType === "Basic";
    if (!basicEnergy) n = Math.min(n, 4 - (byName.get(c.data.nameEn) ?? 0));
    n = Math.min(n, 60 - total);
    if (n <= 0) return;
    if (c.data.category === "Trainer" && c.data.aceSpec) {
      if (ace) return;
      ace = true;
      n = 1;
    }
    qty.set(c.data.key, (qty.get(c.data.key) ?? 0) + n);
    byName.set(c.data.nameEn, (byName.get(c.data.nameEn) ?? 0) + n);
    total += n;
  };
  const types = new Set<string>();
  const basics = mons.filter((c) => c.data.category === "Pokemon" && c.data.stage === "Basic");
  for (let line = 0; line < 4 && total < 20; line++) {
    const b = pick(basics);
    if (b.data.category !== "Pokemon") continue;
    b.data.types.forEach((t) => types.add(t));
    add(b, 2 + Math.floor(rnd() * 3));
    const s1 = mons.filter((c) => c.data.category === "Pokemon" && c.data.evolveFrom === b.data.nameEn);
    if (s1.length) {
      const e1 = pick(s1);
      add(e1, 2 + Math.floor(rnd() * 2));
      const s2 = mons.filter((c) => c.data.category === "Pokemon" && c.data.evolveFrom === e1.data.nameEn);
      if (s2.length) add(pick(s2), 1 + Math.floor(rnd() * 2));
    }
  }
  while (total < 40) add(pick(trainers), 1 + Math.floor(rnd() * 4));
  const fill = energy.filter((c) => c.data.category === "Energy" && c.data.provides && types.has(c.data.provides));
  const pool = fill.length ? fill : energy;
  while (total < 60) add(pick(pool), 60 - total);
  return { name: "Acak", cards: evenHalves([...qty].map(([key, n]) => ({ key, qty: n })), packIndex(pack)) };
}
