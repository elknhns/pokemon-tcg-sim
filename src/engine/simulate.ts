/**
 * Plays whole games by picking random legal actions. Used by tests (fuzzing
 * the rules with invariants) and by `npm run sim` for a quick sanity report.
 * The policy RNG is separate from the game RNG so games stay reproducible.
 */

import { inPlay } from "./core";
import { benchLimit } from "./effects/query";
import type { DeckSpec } from "./deck";
import { applyAction, createGame, legalActions } from "./index";
import type { Action, GameState, PlayerId } from "./types";

export interface SimResult {
  state: GameState;
  actions: number;
  turns: number;
  violations: string[];
  /** How often each card text was used: Trainer keys, Ability names, attack names. */
  used: Record<string, number>;
}

export function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Cheap rule invariants checked after every action. */
export function invariants(s: GameState): string[] {
  const v: string[] = [];
  for (const p of [0, 1] as PlayerId[]) {
    const pl = s.players[p];
    const field = inPlay(pl).flatMap((m) => [...m.stack, ...m.energy, ...(m.tool ? [m.tool] : [])]);
    const stadium = s.stadium && s.cards[s.stadium].owner === p ? [s.stadium] : [];
    const all = [...pl.deck, ...pl.hand, ...pl.discard, ...pl.prizes, ...field, ...stadium];
    if (all.length !== 60) v.push(`p${p} owns ${all.length} cards (want 60)`);
    if (new Set(all).size !== all.length) v.push(`p${p} has a duplicated card`);
    if (all.some((u) => s.cards[u].owner !== p)) v.push(`p${p} holds a card it doesn't own`);
    // Over the limit only while the discard-down is being asked (Area Zero Underdepths left play).
    const limit = s.frames.length || s.pending.length ? 8 : benchLimit(s, p as PlayerId);
    if (pl.bench.length > limit) v.push(`p${p} bench ${pl.bench.length}`);
    if (inPlay(pl).some((m) => m.damage < 0)) v.push(`p${p} negative damage`);
  }
  if (s.phase === "playing" && !s.pending.length && !s.players[s.current].active) v.push("turn player has no Active");
  return v;
}

export function playRandomGame(opts: { decks: [DeckSpec, DeckSpec]; seed: number; maxActions?: number }): SimResult {
  const rnd = mulberry(opts.seed ^ 0x9e3779b9);
  let { state } = createGame({ decks: opts.decks, seed: opts.seed });
  const violations: string[] = [];
  let actions = 0;
  const used: Record<string, number> = {};
  const count = (k: string) => (used[k] = (used[k] ?? 0) + 1);
  const max = opts.maxActions ?? 4000;

  while (state.phase !== "finished" && actions < max) {
    // Whoever owes a decision acts; otherwise the turn player (or anyone in setup).
    const actor: PlayerId =
      state.pending[0]?.player ??
      (state.phase === "setup" ? (state.players[0].setupDone ? 1 : 0) : state.current);
    const options = legalActions(state, actor).filter((a) => a.type !== "concede");
    const action = pick(options, rnd, state, actor);
    const res = applyAction(state, actor, action);
    if (!res.ok) {
      violations.push(`legal action rejected: ${JSON.stringify(action)} → ${res.error}`);
      break;
    }
    state = res.state;
    actions++;
    for (const e of res.events) {
      if (e.t === "playTrainer") count(e.key);
      else if (e.t === "ability") count(e.name);
      else if (e.t === "attack") count(e.name);
    }
    violations.push(...invariants(state).map((x) => `after #${actions} ${action.type}: ${x}`));
    if (violations.length) break;
  }
  return { state, actions, turns: state.turn, violations, used };
}

/** Mildly sensible random policy: develop the board, then usually attack. */
function pick(options: Action[], rnd: () => number, s: GameState, p: PlayerId): Action {
  if (s.phase === "setup") {
    const a = options[Math.floor(rnd() * options.length)] as Extract<Action, { type: "setup" }>;
    const others = s.players[p].hand.filter((u) => u !== a.active && options.some((o) => o.type === "setup" && o.active === u));
    return { ...a, bench: others.slice(0, Math.floor(rnd() * Math.min(5, others.length + 1))) };
  }
  const by = (t: Action["type"]) => options.filter((a) => a.type === t);
  const develop = [...by("playBasic"), ...by("evolve"), ...by("attachEnergy"), ...by("playTrainer"), ...by("attachTool"), ...by("useAbility"), ...by("useHandAbility"), ...by("useStadium")];
  if (develop.length && rnd() < 0.8) return develop[Math.floor(rnd() * develop.length)];
  const attacks = by("attack");
  if (attacks.length && rnd() < 0.9) return attacks[Math.floor(rnd() * attacks.length)];
  const rest = options.filter((a) => a.type !== "endTurn");
  if (rest.length && rnd() < 0.3) return rest[Math.floor(rnd() * rest.length)];
  return by("endTurn")[0] ?? options[Math.floor(rnd() * options.length)];
}
