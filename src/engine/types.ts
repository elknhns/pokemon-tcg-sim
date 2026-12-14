/**
 * Engine state & protocol types. Everything here is plain JSON-serializable
 * data: the server persists GameState after every action and the client
 * receives a redacted PlayerView. No functions, classes, Maps or Dates.
 */

import type { DeckId, EnergyType } from "@/data/card-data";

export type PlayerId = 0 | 1;
export const other = (p: PlayerId): PlayerId => (p === 0 ? 1 : 0);

/** A physical card in this game. `uid` is unique per game, `key` points into the card catalog. */
export interface CardInstance {
  uid: string;
  key: string;
  owner: PlayerId;
}

export type SpecialCondition = "Asleep" | "Burned" | "Confused" | "Paralyzed" | "Poisoned";

/** A Pokémon in play (Active or Bench). Identified by `id` = uid of its Basic card, stable across evolution. */
export interface InPlay {
  id: string;
  /** Pokémon cards, bottom (Basic) → top (current form). */
  stack: string[];
  energy: string[];
  tool: string | null;
  damage: number;
  conditions: SpecialCondition[];
  /** Turn number it was put into play / last evolved; gates evolution. */
  enteredTurn: number;
  evolvedTurn: number;
}

export interface PlayerState {
  deckId: DeckId;
  deck: string[]; // top = index 0
  hand: string[];
  discard: string[];
  prizes: string[];
  active: InPlay | null;
  bench: InPlay[];
  mulligans: number;
  /** Setup phase: has this player placed their Active/Bench? */
  setupDone: boolean;
}

export interface TurnFlags {
  energyAttached: boolean;
  supporterPlayed: boolean;
  retreated: boolean;
}

export type Phase = "chooseFirst" | "setup" | "playing" | "finished";

export type WinReason = "prizes" | "noPokemon" | "deckOut" | "concede";

/** A decision the engine is waiting on. Only the named player may resolve it. */
export type Prompt =
  | { id: number; kind: "chooseFirst"; player: PlayerId }
  | { id: number; kind: "mulliganDraw"; player: PlayerId; max: number }
  | { id: number; kind: "promote"; player: PlayerId };

export type PromptChoice =
  | { kind: "chooseFirst"; goFirst: boolean }
  | { kind: "mulliganDraw"; count: number }
  | { kind: "promote"; benchIndex: number };

/** What happens once the pending stack is empty again. */
export type Continuation = "dealAfterChoice" | "startGame" | "nextTurn" | null;

export interface GameState {
  version: number;
  rng: number;
  cards: Record<string, CardInstance>;
  players: [PlayerState, PlayerState];
  phase: Phase;
  /** Global turn counter, 1-based once playing. Player turn n of first player = odd turns. */
  turn: number;
  current: PlayerId;
  first: PlayerId | null;
  flags: TurnFlags;
  pending: Prompt[];
  nextPromptId: number;
  continuation: Continuation;
  winner: PlayerId | "draw" | null;
  winReason: WinReason | null;
}

export type Action =
  | { type: "setup"; active: string; bench: string[] }
  | { type: "playBasic"; card: string }
  | { type: "attachEnergy"; card: string; target: string }
  | { type: "evolve"; card: string; target: string }
  | { type: "retreat"; benchIndex: number; energy: string[] }
  | { type: "attack"; index: number }
  | { type: "endTurn" }
  | { type: "resolvePrompt"; promptId: number; choice: PromptChoice }
  | { type: "concede" };

export type GameEvent =
  | { t: "coin"; player: PlayerId; heads: boolean; reason: string }
  | { t: "firstPlayer"; player: PlayerId }
  | { t: "mulligan"; player: PlayerId; revealed: string[] }
  | { t: "draw"; player: PlayerId; cards: string[] }
  | { t: "setup"; player: PlayerId }
  | { t: "prizesSet" }
  | { t: "turnStart"; player: PlayerId; turn: number }
  | { t: "playBasic"; player: PlayerId; card: string }
  | { t: "attach"; player: PlayerId; card: string; target: string }
  | { t: "evolve"; player: PlayerId; card: string; target: string }
  | { t: "retreat"; player: PlayerId; from: string; to: string; discarded: string[] }
  | { t: "attack"; player: PlayerId; pokemon: string; index: number; name: string }
  | { t: "damage"; target: string; amount: number; weak: boolean; resisted: boolean }
  | { t: "condition"; target: string; condition: SpecialCondition; removed: boolean }
  | { t: "ko"; player: PlayerId; pokemon: string }
  | { t: "prizeTaken"; player: PlayerId; count: number }
  | { t: "promote"; player: PlayerId; pokemon: string }
  | { t: "turnEnd"; player: PlayerId }
  | { t: "gameOver"; winner: PlayerId | "draw"; reason: WinReason };

export type ApplyResult =
  | { ok: true; state: GameState; events: GameEvent[] }
  | { ok: false; error: string };

export type { EnergyType };
