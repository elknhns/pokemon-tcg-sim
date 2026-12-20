/**
 * Shared mutable-context helpers. applyAction clones the state once and every
 * rule function mutates that clone through a Ctx, appending events.
 */

import type { PokemonData } from "@/data/card-data";
import { card, deck, pokemonForm } from "./catalog";
import type { DeckSpec } from "./deck";
import { flipCoin, shuffle } from "./rng";
import type {
  CardInstance, GameEvent, GameState, InPlay, PlayerId, PlayerState, Prompt, TurnFlags, WinReason,
} from "./types";

export interface Ctx {
  s: GameState;
  ev: GameEvent[];
}

export class RuleError extends Error {}
export function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new RuleError(msg);
}

export const OPENING_HAND = 7;
export const PRIZE_COUNT = 6;
export const BENCH_SIZE = 5;

function buildPlayer(s: GameState, owner: PlayerId, spec: DeckSpec): PlayerState {
  const entries = typeof spec === "string"
    ? deck(spec).entries.map((e) => ({ no: e.no, key: e.cardKey, qty: e.qty }))
    : spec.cards.map((e, i) => ({ no: String(i + 1).padStart(3, "0"), key: card(e.key).key, qty: e.qty }));
  const uids: string[] = [];
  for (const e of entries) {
    for (let i = 0; i < e.qty; i++) {
      const uid = `${owner}-${e.no}-${i}`;
      const inst: CardInstance = { uid, key: e.key, owner };
      s.cards[uid] = inst;
      uids.push(uid);
    }
  }
  shuffle(s, uids);
  return {
    deckId: typeof spec === "string" ? spec : spec.look,
    ...(typeof spec === "string" ? {} : { deckName: spec.name }),
    deck: uids, hand: [], discard: [], prizes: [], active: null, bench: [],
    mulligans: 0, setupDone: false,
  };
}

/**
 * New game: decks shuffled, coin flipped (player 0 calls heads), and the coin
 * winner is asked whether to go first.
 */
export function createGame(opts: { decks: [DeckSpec, DeckSpec]; seed: number }): { state: GameState; events: GameEvent[] } {
  const s: GameState = {
    version: 0, rng: opts.seed >>> 0, cards: {},
    players: undefined as unknown as [PlayerState, PlayerState],
    phase: "chooseFirst", turn: 0, current: 0, first: null,
    flags: newFlags(),
    pending: [], nextPromptId: 1, continuation: null, winner: null, winReason: null,
    frames: [], effects: [], koTurn: [-1, -1], koByAttackTurn: [-1, -1], stadium: null,
  };
  s.players = [buildPlayer(s, 0, opts.decks[0]), buildPlayer(s, 1, opts.decks[1])];
  const ctx: Ctx = { s, ev: [] };
  const heads = flipCoin(s);
  const winner: PlayerId = heads ? 0 : 1;
  ctx.ev.push({ t: "coin", player: 0, heads, reason: "firstPlayer" });
  pushPrompt(ctx, { kind: "chooseFirst", player: winner });
  s.continuation = "dealAfterChoice";
  return { state: s, events: ctx.ev };
}

export const newFlags = (): TurnFlags => ({ energyAttached: false, supporterPlayed: false, retreated: false, abilitiesUsed: [] });

type NewPrompt = Prompt extends infer P ? (P extends Prompt ? Omit<P, "id"> : never) : never;
export function pushPrompt(ctx: Ctx, p: NewPrompt): void {
  ctx.s.pending.push({ ...p, id: ctx.s.nextPromptId++ } as Prompt);
}

export function draw(ctx: Ctx, p: PlayerId, n: number): string[] {
  const pl = ctx.s.players[p];
  const drawn = pl.deck.splice(0, n);
  pl.hand.push(...drawn);
  if (drawn.length) ctx.ev.push({ t: "draw", player: p, cards: drawn });
  return drawn;
}

export const cardOf = (s: GameState, uid: string) => card(s.cards[uid].key);

export function topCard(s: GameState, mon: InPlay): PokemonData {
  const c = pokemonForm(cardOf(s, mon.stack[mon.stack.length - 1]));
  if (!c) throw new Error(`Top of ${mon.id} is not a Pokémon`);
  return c;
}

/** The Pokémon Tools attached to it (2 at most, with Rotom ex's Multi Adapter). */
export const toolsOf = (mon: Pick<InPlay, "tool" | "tool2">): string[] => [mon.tool, mon.tool2].filter((t): t is string => !!t);

/** Every card of a Pokémon in play: its own, the Energy and the Tools. */
export const cardsOf = (mon: InPlay): string[] => [...mon.stack, ...mon.energy, ...toolsOf(mon)];

export function inPlay(pl: PlayerState): InPlay[] {
  return pl.active ? [pl.active, ...pl.bench] : [...pl.bench];
}

export function findInPlay(s: GameState, p: PlayerId, id: string): InPlay | undefined {
  return inPlay(s.players[p]).find((m) => m.id === id);
}

export function newInPlay(s: GameState, uid: string): InPlay {
  return {
    id: uid, stack: [uid], energy: [], tool: null, damage: 0, conditions: [],
    enteredTurn: s.turn, evolvedTurn: -1, movedToActiveTurn: -1,
  };
}

export function removeFromHand(pl: PlayerState, uid: string): void {
  const i = pl.hand.indexOf(uid);
  assert(i >= 0, "Kartu itu tidak ada di tanganmu");
  pl.hand.splice(i, 1);
}

export function endGame(ctx: Ctx, winner: PlayerId | "draw", reason: WinReason): void {
  if (ctx.s.phase === "finished") return;
  ctx.s.phase = "finished";
  ctx.s.winner = winner;
  ctx.s.winReason = reason;
  ctx.s.pending = [];
  ctx.s.frames = [];
  ctx.s.continuation = null;
  ctx.ev.push({ t: "gameOver", winner, reason });
}

/**
 * Effects of attacks on a Pokémon end when it leaves the Active Spot or
 * evolves: drop the lasting effects bound to it (shields, can't attack,
 * can't retreat).
 */
export function leaveActiveEffects(s: GameState, monId: string): void {
  s.effects = s.effects.filter((e) => !(("mon" in e && e.mon === monId) || ("by" in e && e.by === monId)));
}
