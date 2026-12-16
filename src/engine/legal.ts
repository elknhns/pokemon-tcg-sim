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
import { canAttack, prizeSlots } from "./combat";
import { BENCH_SIZE, cardOf, inPlay, topCard } from "./core";
import { cantRetreatReason, retreatCost } from "./effects/query";
import { canEvolve, toolBlocked, trainerBlocked, abilityUseBlocked, quickPicks, stadiumUseBlocked } from "./turn";
import type { Action, GameState, PlayerId, Prompt, PromptChoice } from "./types";

/**
 * Answers to an effect "choose min..max of these" prompt. All subsets when
 * that's small; otherwise a representative spread (each single option, the
 * first `n` for every allowed size) so bots and the UI hints stay cheap.
 */
function chooseAnswers(pr: Extract<Prompt, { kind: "effectChoose" }>): string[][] {
  const { options: o, min, max } = pr;
  const out: string[][] = [];
  const seen = new Set<string>();
  const add = (x: string[]) => {
    const k = [...x].sort().join(",");
    if (x.length >= min && x.length <= max && !seen.has(k)) {
      seen.add(k);
      out.push(x);
    }
  };
  if (o.length <= 6) {
    for (let mask = 0; mask < 1 << o.length; mask++) add(o.filter((_, i) => mask & (1 << i)));
    return out;
  }
  for (let n = min; n <= max; n++) add(o.slice(0, n));
  for (const x of o) add([x]);
  for (let i = 0; i + max <= o.length; i++) add(o.slice(i, i + max));
  return out;
}

function promptAnswers(s: GameState, p: PlayerId, pr: Prompt): PromptChoice[] {
  switch (pr.kind) {
    case "chooseFirst": return [true, false].map((goFirst) => ({ kind: "chooseFirst", goFirst }));
    case "mulliganDraw": return Array.from({ length: pr.max + 1 }, (_, count) => ({ kind: "mulliganDraw", count }));
    case "promote": return s.players[p].bench.map((_, benchIndex) => ({ kind: "promote", benchIndex }));
    case "takePrize": {
      const open = prizeSlots(s.players[p]);
      const n = Math.min(pr.count, open.length);
      const out: PromptChoice[] = [];
      const rec = (from: number, acc: number[]) => {
        if (acc.length === n) return void out.push({ kind: "takePrize", slots: acc });
        for (let i = from; i < open.length; i++) rec(i + 1, [...acc, open[i]]);
      };
      rec(0, []);
      return out;
    }
    case "effectChoose": return chooseAnswers(pr).map((picks) => ({ kind: "effectChoose", picks }));
    case "effectNumber": return Array.from({ length: pr.max - pr.min + 1 }, (_, i) => ({ kind: "effectNumber", value: pr.min + i }));
    case "effectConfirm": return [true, false].map((yes) => ({ kind: "effectConfirm", yes }));
  }
}

export function legalActions(s: GameState, p: PlayerId): Action[] {
  if (s.phase === "finished") return [];
  const out: Action[] = [];
  const pl = s.players[p];

  const mine = s.pending.filter((x) => x.player === p);
  if (s.pending.length) {
    for (const pr of mine) {
      for (const choice of promptAnswers(s, p, pr)) out.push({ type: "resolvePrompt", promptId: pr.id, choice });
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
    if (c.category === "Trainer") {
      if (c.trainerType === "Tool") {
        for (const m of field) if (!toolBlocked(s, p, uid, m)) out.push({ type: "attachTool", card: uid, target: m.id });
      } else if (!trainerBlocked(s, p, uid)) {
        out.push({ type: "playTrainer", card: uid });
      }
    }
  }
  for (const m of field) {
    topCard(s, m).abilities.forEach((_, i) => {
      if (abilityUseBlocked(s, p, m, i)) return;
      out.push({ type: "useAbility", pokemon: m.id, ability: i });
      for (const picks of quickPicks(s, p, m, i)) out.push({ type: "useAbility", pokemon: m.id, ability: i, picks });
    });
  }

  if (!stadiumUseBlocked(s, p)) out.push({ type: "useStadium" });

  const active = pl.active;
  if (active && !s.flags.retreated && !active.conditions.some((c) => c === "Asleep" || c === "Paralyzed") && !cantRetreatReason(s, active)) {
    const cost = retreatCost(s, p, active);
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
