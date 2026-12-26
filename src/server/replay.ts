/**
 * Match history and replays (A1). A replay stores what changed in the GameState with every action,
 * not just the actions: playing the actions again would come out differently after any rule fix,
 * while the stored states always show the game as it was played.
 */
import type { DeckId } from "@/data/card-data";
import type { CoinId } from "@/engine/deck";
import type { Action, GameEvent, GameState, PlayerId, WinReason } from "@/engine";
import type { PinnedDefs } from "@/engine/platform/cardpack";

/** What changed from one JSON value to the next: `[value]` replaces it, `0` removes the key, an object goes into it. */
export type Delta = [unknown] | 0 | { [key: string]: Delta };

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null;

/** The change from `a` to `b`, or null when they're the same. An undefined property counts as absent (as in JSON). */
export function diff(a: unknown, b: unknown): Delta | null {
  if (Object.is(a, b)) return null;
  if (!isObject(a) || !isObject(b) || Array.isArray(a) !== Array.isArray(b)) return [b];
  if (Array.isArray(a) && a.length !== (b as unknown as unknown[]).length) return [b];
  const out: Record<string, Delta> = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (b[k] === undefined) {
      if (a[k] !== undefined) out[k] = 0;
      continue;
    }
    const d = a[k] === undefined ? ([b[k]] as Delta) : diff(a[k], b[k]);
    if (d) out[k] = d;
  }
  return Object.keys(out).length ? out : null;
}

/** `a` with the change applied. `a` is left as it was; whatever didn't change is shared with it. */
export function patch<T>(a: T, d: Delta | null): T {
  if (!d) return a;
  if (Array.isArray(d)) return d[0] as T;
  const out = (Array.isArray(a) ? [...a] : { ...a }) as Record<string, unknown>;
  for (const [k, x] of Object.entries(d)) {
    if (x === 0) delete out[k];
    else out[k] = patch(out[k], x);
  }
  return out as T;
}

/** One update of the game: who did what, the events it caused, and how the state changed. */
export interface ReplayStep {
  /** Null for the start of the game. */
  player: PlayerId | null;
  action: Action | null;
  /** Ms since the game started. */
  at: number;
  events: GameEvent[];
  change: Delta | null;
}

export interface MatchSeat {
  name: string;
  /** The deck, or for a custom one the official deck whose colours it borrows. */
  deck: DeckId;
  /** `meta`: the tournament deck it is, "" for a player's own (missing in games from before 2026-12-25). */
  custom?: { name: string; cover?: { image: string; small: string }; coin?: CoinId; meta?: string };
  /** The back of its cards (custom decks). */
  back?: string;
}

export interface MatchSummary {
  id: string;
  startedAt: number;
  finishedAt: number;
  turns: number;
  winner: PlayerId | "draw";
  reason: WinReason;
  seats: [MatchSeat, MatchSeat];
}

/** A summary in a player's own history: the seat that was theirs. */
export interface MatchEntry extends MatchSummary {
  seat: PlayerId;
  /** False when the game was too long to keep its replay. */
  replay: boolean;
}

/** Everything needed to watch a finished game again. Both hands are in it, so only its players may have it. */
export interface ReplayData {
  v: 1;
  /** Definitions of the cards outside the built-in decks, as they were in that game. */
  pinned?: PinnedDefs;
  steps: ReplayStep[];
}

/** The state after every step, first to last. */
export function replayStates(r: ReplayData): GameState[] {
  const out: GameState[] = [];
  for (const s of r.steps) out.push(patch(out.at(-1) as GameState, s.change));
  return out;
}

/** JSON, gzipped. */
export async function packReplay(r: ReplayData): Promise<ArrayBuffer> {
  return new Response(new Response(JSON.stringify(r)).body!.pipeThrough(new CompressionStream("gzip"))).arrayBuffer();
}
/** Back to JSON text, as a stream. */
export const unpackReplay = (b: ArrayBuffer): ReadableStream => new Response(b).body!.pipeThrough(new DecompressionStream("gzip"));
