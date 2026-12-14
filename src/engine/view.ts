/**
 * Redaction: what one player is allowed to see. The server only ever sends
 * PlayerView + eventsFor(...) to a client, never GameState, so hidden zones
 * (opponent hand, both decks, prizes, face-down setup) can't leak.
 */

import type { DeckId } from "@/data/card-data";
import { inPlay } from "./core";
import { other, type GameEvent, type GameState, type InPlay, type PlayerId, type Prompt, type TurnFlags } from "./types";

export interface PublicPlayer {
  deckId: DeckId;
  deckCount: number;
  /** Own hand uids; null for the opponent. */
  hand: string[] | null;
  handCount: number;
  discard: string[];
  prizeCount: number;
  /** Null while the opponent's setup is still face-down. */
  active: InPlay | null;
  bench: InPlay[];
  benchCount: number;
  setupDone: boolean;
}

export interface PlayerView {
  you: PlayerId;
  version: number;
  phase: GameState["phase"];
  turn: number;
  current: PlayerId;
  first: PlayerId | null;
  flags: TurnFlags;
  /** All pending decisions (so the UI can say "waiting for opponent"). */
  pending: Prompt[];
  winner: GameState["winner"];
  winReason: GameState["winReason"];
  players: [PublicPlayer, PublicPlayer];
  /** uid → card key, only for cards this player may see. */
  cards: Record<string, string>;
}

export function viewFor(s: GameState, you: PlayerId): PlayerView {
  const cards: Record<string, string> = {};
  const reveal = (uids: string[]) => uids.forEach((u) => (cards[u] = s.cards[u].key));
  const faceDown = s.phase === "setup" && !s.players.every((x) => x.setupDone);

  const pub = (p: PlayerId): PublicPlayer => {
    const pl = s.players[p];
    const own = p === you;
    const showField = own || !faceDown;
    if (own) reveal(pl.hand);
    reveal(pl.discard);
    if (showField) for (const m of inPlay(pl)) reveal([...m.stack, ...m.energy, ...(m.tool ? [m.tool] : [])]);
    return {
      deckId: pl.deckId, deckCount: pl.deck.length,
      hand: own ? [...pl.hand] : null, handCount: pl.hand.length,
      discard: [...pl.discard], prizeCount: pl.prizes.length,
      active: showField ? pl.active : null,
      bench: showField ? pl.bench : [],
      benchCount: pl.bench.length,
      setupDone: pl.setupDone,
    };
  };

  return {
    you, version: s.version, phase: s.phase, turn: s.turn, current: s.current, first: s.first,
    flags: s.flags, pending: s.pending, winner: s.winner, winReason: s.winReason,
    players: [pub(0), pub(1)], cards,
  };
}

/** Events as seen by `you`: the opponent's drawn cards become a count. */
export function eventsFor(events: GameEvent[], you: PlayerId): GameEvent[] {
  return events.map((e) => (e.t === "draw" && e.player === other(you) ? { ...e, cards: e.cards.map(() => "?") } : e));
}
