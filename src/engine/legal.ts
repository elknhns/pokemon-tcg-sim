/**
 * Enumerates actions the player can take right now. Used by the UI to
 * highlight playable cards and by bots/simulations. The server still
 * validates through applyAction, which is the source of truth.
 *
 * Setup and retreat have combinatorial choices; for those this lists one
 * representative per meaningful target (bench empty / first N Energy) and
 * applyAction accepts any valid variant.
 */

import { isBasicPokemon, isEnergy } from "./catalog";
import { canAttack } from "./combat";
import { BENCH_SIZE, cardOf, inPlay, topCard } from "./core";
import { canEvolve } from "./turn";
import type { Action, GameState, PlayerId } from "./types";

export function legalActions(s: GameState, p: PlayerId): Action[] {
  if (s.phase === "finished") return [];
  const out: Action[] = [];
  const pl = s.players[p];

  const mine = s.pending.filter((x) => x.player === p);
  if (s.pending.length) {
    for (const pr of mine) {
      if (pr.kind === "chooseFirst") {
        for (const goFirst of [true, false]) out.push({ type: "resolvePrompt", promptId: pr.id, choice: { kind: "chooseFirst", goFirst } });
      } else if (pr.kind === "mulliganDraw") {
        for (let n = 0; n <= pr.max; n++) out.push({ type: "resolvePrompt", promptId: pr.id, choice: { kind: "mulliganDraw", count: n } });
      } else {
        pl.bench.forEach((_, i) => out.push({ type: "resolvePrompt", promptId: pr.id, choice: { kind: "promote", benchIndex: i } }));
      }
    }
    return [...out, { type: "concede" }];
  }

  if (s.phase === "setup") {
    if (!pl.setupDone) {
      for (const uid of pl.hand) if (isBasicPokemon(cardOf(s, uid))) out.push({ type: "setup", active: uid, bench: [] });
    }
    return [...out, { type: "concede" }];
  }
  if (s.phase !== "playing" || s.current !== p) return [{ type: "concede" }];

  const field = inPlay(pl);
  for (const uid of pl.hand) {
    const c = cardOf(s, uid);
    if (isBasicPokemon(c) && pl.bench.length < BENCH_SIZE) out.push({ type: "playBasic", card: uid });
    if (isEnergy(c) && !s.flags.energyAttached) {
      for (const m of field) out.push({ type: "attachEnergy", card: uid, target: m.id });
    }
    for (const m of field) if (canEvolve({ s }, p, uid, m)) out.push({ type: "evolve", card: uid, target: m.id });
  }

  const active = pl.active;
  if (active && !s.flags.retreated && !active.conditions.some((c) => c === "Asleep" || c === "Paralyzed")) {
    const cost = topCard(s, active).retreat;
    if (active.energy.length >= cost) {
      pl.bench.forEach((_, i) => out.push({ type: "retreat", benchIndex: i, energy: active.energy.slice(0, cost) }));
    }
  }
  if (active) {
    topCard(s, active).attacks.forEach((_, i) => {
      if (!canAttack(s, p, i)) out.push({ type: "attack", index: i });
    });
  }
  out.push({ type: "endTurn" }, { type: "concede" });
  return out;
}
