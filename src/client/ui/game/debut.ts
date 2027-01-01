/**
 * The Pokémon ex a game starts with get their entrance (EvoFx) too. Yours plays as you put it down during setup,
 * on your screen only: to the opponent it's still a face-down card. Theirs play one after another once both are
 * ready: their other Pokémon turn over, then each ex flies up from its place, and the first turn begins.
 */
import type { PlayerId, PlayerView } from "@/engine";
import { card, isPokemon } from "@/engine/catalog";
import { EVO_ARRIVE, EVO_BOOM, EVO_LEAVE, EVO_MS, evoGlow, type EvoBatch } from "./EvoFx";
import type { Stage } from "./flights";

/** The face-down Pokémon turning over; and the beat before the first ex when none does. */
const FLIP_MS = 1500, PAUSE_MS = 500;

/** The entrance of this card if it's an ex or Mega. `at`: tells it from any other. */
export function debutOf(uid: string, key: string | null | undefined, player: PlayerId, at: number): EvoBatch | null {
  const c = key ? card(key) : null;
  return c && isPokemon(c) && (c.suffix === "ex" || c.mega) ? { at, kind: "ex", player, card: uid, key: key!, mega: c.mega } : null;
}

export const stageOf = (b: EvoBatch): Stage => ({ uid: b.card, glow: evoGlow(b), arrive: EVO_ARRIVE, boom: EVO_BOOM, leave: EVO_LEAVE, ms: EVO_MS });

export interface RevealPlan {
  at: number;
  /** The ex that make their entrance on this screen, in order (the card's uid is its Pokémon's id), from `from` ms, `EVO_MS` each. */
  list: EvoBatch[];
  from: number;
  /** When this screen has shown it all, and when the game goes on: both players' screens wait for the longer one. */
  mine: number; total: number;
}

/**
 * @param v the board as both became ready
 * @param all no seat's cards were placed on this screen (a spectator, a replay): both sides make their entrance
 * @param alone nobody else's screen to wait for
 * @param still reduced motion: no entrances
 */
export function revealPlan(v: PlayerView, { all, alone, still }: { all: boolean; alone: boolean; still: boolean }): RevealPlan {
  const side = (p: PlayerId) => [v.players[p].active, ...v.players[p].bench].filter((m) => !!m);
  const ex = (p: PlayerId) => side(p).map((m) => debutOf(m.id, v.cards[m.stack[m.stack.length - 1]], p, v.version)).filter((b) => !!b);
  const from = (p: PlayerId) => (ex(p).length < side(p).length || !side(p).length ? FLIP_MS : PAUSE_MS);
  const opp = (1 - v.you) as PlayerId;
  const list = still ? [] : all ? [...ex(opp), ...ex(v.you)] : ex(opp);
  const start = list.length ? from(opp) : FLIP_MS;
  const mine = start + list.length * EVO_MS;
  // What the other player's screen shows of your side.
  const theirs = ex(v.you).length ? from(v.you) + ex(v.you).length * EVO_MS : FLIP_MS;
  return { at: v.version, list, from: start, mine, total: all || alone || still ? mine : Math.max(mine, theirs) };
}
