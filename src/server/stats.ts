/**
 * How each deck does (S1), worked out from the stored match summaries. Pure: the store only counts equal
 * rows, so the same rules hold for a player's own numbers and for everyone's.
 */
import type { DeckId } from "@/data/card-data";
import { META_DECKS } from "@/data/meta-decks";
import type { DeckList } from "@/engine/deck";
import type { PlayerId } from "@/engine";

/** A deck in the statistics: an official one, a tournament one, a player's own by name, or anyone's own. */
export type DeckKey = `official:${DeckId}` | `meta:${string}` | `own:${string}` | "own";

/** One seat of a stored game, as far as statistics care. `meta` is missing in games from before it was kept. */
export interface StatSeat { deck: DeckId; name: string | null; meta: string | null; cover: string | null }
/** `n` equal games. `seat`: whose numbers these are; null for everyone's. */
export interface StatRow { seats: [StatSeat, StatSeat]; winner: PlayerId | "draw"; seat: PlayerId | null; n: number }

/** Games of one deck against another, from the first one's side. */
export interface Matchup { deck: DeckKey; against: DeckKey; won: number; lost: number; drawn: number }
export interface DeckStats {
  /** Games counted. */
  games: number;
  matchups: Matchup[];
  /** Cover art of players' own decks. */
  covers: Record<string, string>;
}

/** Games that ended before this turn say nothing about the decks (someone left right away). */
export const MIN_TURNS = 2;
/** Everyone's numbers cover this long: older decks and card texts would blur them. */
export const STATS_DAYS = 90;

const same = (a: { key: string; qty: number }[], b: { key: string; qty: number }[]) => {
  const flat = (l: typeof a) => l.map((c) => `${c.key}×${c.qty}`).sort().join();
  return flat(a) === flat(b);
};
/** The tournament deck this list is, card for card ("" when it's nobody's but the player's): a copy with one change is their own. */
export const metaOf = (list: DeckList): string => META_DECKS.find((d) => same(d.cards, list.cards))?.id ?? "";

function keyOf(s: StatSeat, mine: boolean): DeckKey {
  if (s.name === null) return `official:${s.deck}`;
  // Before `meta` was kept, the name is all there is to go by.
  const meta = s.meta ?? META_DECKS.find((d) => d.name === s.name)?.id;
  if (meta) return `meta:${meta}`;
  // What players call their own decks is only shown to them.
  return mine ? `own:${s.name}` : "own";
}

export function tally(rows: StatRow[]): DeckStats {
  const cells = new Map<string, Matchup>();
  const covers: Record<string, string> = {};
  let games = 0;
  for (const { seats, winner, seat, n } of rows) {
    games += n;
    for (const p of seat === null ? ([0, 1] as const) : [seat]) {
      const deck = keyOf(seats[p], p === seat), against = keyOf(seats[1 - p], false);
      const id = `${deck}|${against}`;
      const c = cells.get(id) ?? { deck, against, won: 0, lost: 0, drawn: 0 };
      if (winner === "draw") c.drawn += n;
      else if (winner === p) c.won += n;
      else c.lost += n;
      cells.set(id, c);
      if (deck.startsWith("own:") && seats[p].cover) covers[deck] = seats[p].cover;
    }
  }
  return { games, matchups: [...cells.values()], covers };
}

export interface DeckLine {
  deck: DeckKey;
  won: number; lost: number; drawn: number;
  /** Share of the decided games won, 0–1; null when none was decided. */
  rate: number | null;
  matchups: Matchup[];
}

/**
 * One line per deck, best first, those with fewer than `min` decided games after the rest (their share is mostly luck).
 * `mirrors: false` leaves out a deck against itself: seen from both sides that is always one win, one loss.
 */
export function deckLines(s: DeckStats, { min, mirrors }: { min: number; mirrors: boolean }): DeckLine[] {
  const by = new Map<DeckKey, Matchup[]>();
  for (const m of s.matchups) if (mirrors || m.deck !== m.against) by.set(m.deck, [...(by.get(m.deck) ?? []), m]);
  const total = (m: Matchup) => m.won + m.lost + m.drawn;
  const enough = (l: DeckLine) => l.won + l.lost >= min;
  return [...by].map(([deck, matchups]): DeckLine => {
    const sum = (k: "won" | "lost" | "drawn") => matchups.reduce((n, m) => n + m[k], 0);
    const won = sum("won"), lost = sum("lost");
    return { deck, won, lost, drawn: sum("drawn"), rate: won + lost ? won / (won + lost) : null, matchups: matchups.sort((a, b) => total(b) - total(a)) };
  }).sort((a, b) => Number(enough(b)) - Number(enough(a)) || (enough(a) ? (b.rate ?? 0) - (a.rate ?? 0) : 0) || b.won + b.lost - a.won - a.lost);
}
