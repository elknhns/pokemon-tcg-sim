/**
 * Redaction: what one player is allowed to see. The server only ever sends
 * PlayerView + eventsFor(...) to a client, never GameState, so hidden zones
 * (opponent hand, both decks, prizes, face-down setup) can't leak.
 */

import type { DeckId } from "@/data/card-data";
import { previewAttacks, prizeSlots, type AttackPreview } from "./combat";
import { cardsOf, inPlay, topCard } from "./core";
import { attachedProvides, attacksOf, maxHp, stadiumAbilityLock, stadiumCards, suppressedBy, wouldSuppress } from "./effects/query";
import type { Filter } from "./effects/types";
import { other, type ActiveEffect, type GameEvent, type GameState, type InPlay, type PlayerId, type Prompt, type TurnFlags } from "./types";

export interface PublicPlayer {
  /** Absent for the opponent until both boards are set up (like `deckName`). */
  deckId?: DeckId;
  /** A custom deck's name (C4). */
  deckName?: string;
  deckCount: number;
  /** Own hand uids; null for the opponent. */
  hand: string[] | null;
  handCount: number;
  discard: string[];
  prizeCount: number;
  /** Slots (0-5) still holding a face-down Prize card. */
  prizeSlots: number[];
  /** Prize cards lying face up, by slot (uid; its key is in `cards`). */
  prizesUp?: { slot: number; card: string }[];
  /** Null while the opponent's setup is still face-down. */
  active: InPlay | null;
  bench: InPlay[];
  benchCount: number;
  setupDone: boolean;
}

export interface PlayerView {
  /** The seat this view is for; a spectator's view is drawn from player 0's side. */
  you: PlayerId;
  /** A spectator's view: neither hand, no one's private choices. */
  spectator?: true;
  version: number;
  phase: GameState["phase"];
  turn: number;
  current: PlayerId;
  first: PlayerId | null;
  flags: TurnFlags;
  /** All pending decisions (so the UI can say "waiting for opponent"). The opponent's effect options are hidden. */
  pending: Prompt[];
  /** Lasting card effects (Item lock, damage boosts, can't-attack). */
  effects: ActiveEffect[];
  winner: GameState["winner"];
  winReason: GameState["winReason"];
  players: [PublicPlayer, PublicPlayer];
  /** In-play Pokémon id → max HP including Tools and effects (Hero's Cape), for the Pokémon this player may see. */
  maxHp: Record<string, number>;
  /** In-play Pokémon id → each attack's damage to the opposing Active as things stand (null: not known ahead). */
  attackPreview: Record<string, (AttackPreview | null)[]>;
  /** In-play Pokémon id → attacks it can use from other Pokémon (Memory Helix), after its own and its Tool's: [card key, attack index]. */
  borrowed?: Record<string, [string, number][]>;
  /** In-play Pokémon id → the card (key) turning its Abilities off (Team Rocket's Watchtower). */
  abilitiesOff?: Record<string, string>;
  /** The same for the Pokémon in this player's own hand (uid), if they came into play now. */
  handAbilitiesOff?: Record<string, string>;
  /** The Stadium in play that turns Abilities off, and of which Pokémon. */
  abilityLock?: { card: string; on: Filter };
  /** Attached Energy uid → how many Energy it counts as, when that's more than one (Meganium's Wild Growth). */
  energyUnits?: Record<string, number>;
  /** uid → card key, only for cards this player may see. */
  cards: Record<string, string>;
  /**
   * Trainer cards whose effect is still resolving (waiting on a choice), oldest first. Public: they were
   * played face up and sit in the discard pile; the board shows them on the field until they're done.
   */
  resolving: string[];
  /** The Stadium in play (uid; its key is in `cards`), or null. Optional for views from before Stadiums. */
  stadium?: string | null;
  /** The right half of a two-card Stadium in play. */
  stadiumHalf?: string;
}

/** Who a view or event list is for: a seat, or someone watching (sees only what both players see). */
export type Viewer = PlayerId | "spectator";

/** Both boards are set up: until then neither player learns what the other is playing. */
export const boardsUp = (s: GameState) => s.phase === "playing" || s.phase === "finished";

export function viewFor(s: GameState, viewer: Viewer): PlayerView {
  const you: PlayerId = viewer === "spectator" ? 0 : viewer;
  const cards: Record<string, string> = {};
  const hp: Record<string, number> = {};
  const preview: Record<string, (AttackPreview | null)[]> = {};
  const borrowed: Record<string, [string, number][]> = {};
  const off: Record<string, string> = {};
  const handOff: Record<string, string> = {};
  const units: Record<string, number> = {};
  const reveal = (uids: string[]) => uids.forEach((u) => (cards[u] = s.cards[u].key));
  const faceDown = s.phase === "setup" && !s.players.every((x) => x.setupDone);

  const pub = (p: PlayerId): PublicPlayer => {
    const pl = s.players[p];
    const own = p === viewer;
    const showField = own || !faceDown;
    if (own) {
      reveal(pl.hand);
      if (s.phase === "playing") for (const u of pl.hand) {
        const by = wouldSuppress(s, u);
        if (by) handOff[u] = by;
      }
    }
    reveal(pl.discard);
    if (showField) for (const m of inPlay(pl)) {
      reveal(cardsOf(m));
      hp[m.id] = maxHp(s, m);
      for (const u of m.energy) {
        const n = attachedProvides(s, m, [u]).length;
        if (n > 1) units[u] = n;
      }
      if (s.phase === "playing") preview[m.id] = previewAttacks(s, p, m);
      if (s.phase === "playing") {
        const extra = attacksOf(s, m).filter((a) => a.from).map((a): [string, number] => [a.from!, a.fromIndex!]);
        if (extra.length) borrowed[m.id] = extra;
        const by = topCard(s, m).abilities.length ? suppressedBy(s, m, "abilities") : null;
        if (by) off[m.id] = by;
      }
    }
    const up = prizeSlots(pl).flatMap((slot, i) => (pl.prizesUp?.includes(pl.prizes[i]) ? [{ slot, card: pl.prizes[i] }] : []));
    reveal(up.map((x) => x.card));
    return {
      ...(own || boardsUp(s) ? { deckId: pl.deckId, ...(pl.deckName ? { deckName: pl.deckName } : {}) } : {}), deckCount: pl.deck.length,
      hand: own ? [...pl.hand] : null, handCount: pl.hand.length,
      discard: [...pl.discard], prizeCount: pl.prizes.length, prizeSlots: prizeSlots(pl), ...(up.length ? { prizesUp: up } : {}),
      active: showField ? pl.active : null,
      bench: showField ? pl.bench : [],
      benchCount: pl.bench.length,
      setupDone: pl.setupDone,
    };
  };

  reveal(stadiumCards(s));
  // Your own effect options may be cards from your deck: reveal them to you only.
  const pending = s.pending.map((pr) => {
    if (pr.kind === "effectConfirm" && pr.show) reveal(pr.show); // already shown to both
    if (pr.kind !== "effectChoose") return pr;
    if (pr.player === viewer) {
      [...pr.options, ...(pr.shown ?? []), ...(pr.about ? [pr.about] : [])].forEach((u) => s.cards[u] && (cards[u] = s.cards[u].key));
      return pr;
    }
    return { ...pr, options: [], ...(pr.shown ? { shown: [] } : {}) };
  });

  const lock = s.phase === "playing" ? stadiumAbilityLock(s) : null;
  return {
    you, ...(viewer === "spectator" ? { spectator: true as const } : {}), version: s.version, phase: s.phase, turn: s.turn, current: s.current, first: s.first,
    flags: s.flags, pending, effects: s.effects, winner: s.winner, winReason: s.winReason,
    players: [pub(0), pub(1)], maxHp: hp, attackPreview: preview, cards, ...(Object.keys(borrowed).length ? { borrowed } : {}),
    ...(Object.keys(off).length ? { abilitiesOff: off } : {}),
    ...(Object.keys(handOff).length ? { handAbilitiesOff: handOff } : {}),
    ...(lock ? { abilityLock: lock } : {}),
    ...(Object.keys(units).length ? { energyUnits: units } : {}),
    resolving: s.frames.filter((f) => f.kind === "trainer").map((f) => f.source),
    stadium: s.stadium ?? null, ...(s.stadiumHalf ? { stadiumHalf: s.stadiumHalf } : {}),
  };
}

/** Events as seen by `viewer`: the opponent's (a spectator: anyone's) drawn or secretly moved cards become a count. */
export function eventsFor(events: GameEvent[], viewer: Viewer): GameEvent[] {
  // The Prize cards that end the game are shown to both players.
  const over = events.some((e) => e.t === "gameOver");
  const hidden = (p: PlayerId) => viewer === "spectator" || p === other(viewer);
  return events.map((e) => {
    if (e.t === "draw" && hidden(e.player)) return { ...e, cards: e.cards.map(() => "?") };
    if (e.t === "prizeTaken" && hidden(e.player) && !over) {
      const open = e.cards?.map((u) => !!e.faceUp?.includes(u));
      return { ...e, cards: e.cards?.map((u, i) => (open![i] ? u : "?")), keys: e.keys?.map((k, i) => (open![i] ? k : "?")) };
    }
    if (e.t === "prizeLook" && hidden(e.player)) return { ...e, card: "?", key: "?" };
    if (e.t === "move" && e.hidden && hidden(e.player)) return { ...e, keys: e.keys.map(() => "?") };
    return e;
  });
}
