/**
 * Enumerates actions the player can take right now. Used by the UI to
 * highlight playable cards and by bots/simulations. The server still
 * validates through applyAction, which is the source of truth.
 *
 * Setup and retreat have combinatorial choices; for those this lists one
 * representative per meaningful target (bench empty / first N Energy) and
 * applyAction accepts any valid variant.
 */

import { card, isBasicPokemon, isEnergy, isFossil } from "./catalog";
import { canAttack, prizeSlots } from "./combat";
import { cardOf, inPlay, topCard } from "./core";
import { attachedProvides, attacksOf, benchLimit, cantRetreatReason, energyBlockedReason, itemLockReason, playLockReason, retreatCost } from "./effects/query";
import { canStartActive } from "./setup";
import { canEvolve, fossilDiscardBlocked, handAbilityBlocked, handAbilityDef, toolBlocked, trainerBlocked, abilityUseBlocked, quickPicks, stadiumUseBlocked } from "./turn";
import type { Action, GameState, PlayerId, Prompt, PromptChoice } from "./types";

/**
 * Answers to an effect "choose min..max of these" prompt. All subsets when
 * that's small; otherwise a representative spread (each single option, the
 * first `n` for every allowed size) so bots and the UI hints stay cheap.
 */
function chooseAnswers(s: GameState, pr: Extract<Prompt, { kind: "effectChoose" }>): string[][] {
  const { min, max } = pr;
  const name = (u: string) => card(s.cards[u].key).nameEn;
  // Different names only: one card of each name is enough to offer every legal answer.
  const o = pr.distinct ? pr.options.filter((u, i) => pr.options.findIndex((x) => name(x) === name(u)) === i) : pr.options;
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

/**
 * Ways to hand out the counters: all on one Pokémon, and spread evenly from each in turn, for the
 * fewest and the most counters. Every legal answer is accepted; this is just a cheap spread for bots.
 */
function distributeAnswers(pr: Extract<Prompt, { kind: "effectDistribute" }>): string[][] {
  const out: string[][] = [];
  const seen = new Set<string>();
  const add = (x: string[]) => {
    const k = [...x].sort().join(",");
    if (x.length >= pr.min && x.length <= pr.max && (!pr.maxTargets || new Set(x).size <= pr.maxTargets) && !seen.has(k)) {
      seen.add(k);
      out.push(x);
    }
  };
  const width = Math.min(pr.options.length, pr.maxTargets ?? pr.options.length);
  for (const n of new Set([pr.min, pr.max])) {
    pr.options.forEach((o, i) => {
      add(Array(n).fill(o));
      add(Array.from({ length: n }, (_, k) => pr.options[(i + (k % width)) % pr.options.length]));
    });
  }
  return out;
}

function promptAnswers(s: GameState, p: PlayerId, pr: Prompt): PromptChoice[] {
  switch (pr.kind) {
    case "chooseFirst": return [true, false].map((goFirst) => ({ kind: "chooseFirst", goFirst }));
    case "mulliganDraw": return Array.from({ length: pr.max + 1 }, (_, count) => ({ kind: "mulliganDraw", count }));
    case "keepHand": return [true, false].map((keep) => ({ kind: "keepHand", keep }));
    case "effectPrize": return pr.slots.map((slot) => ({ kind: "effectPrize", slot }));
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
    case "effectChoose": return chooseAnswers(s, pr).map((picks) => ({ kind: "effectChoose", picks }));
    case "effectDistribute": return distributeAnswers(pr).map((picks) => ({ kind: "effectDistribute", picks }));
    case "effectNumber": return Array.from({ length: Math.floor((pr.max - pr.min) / (pr.step ?? 1)) + 1 }, (_, i) => ({ kind: "effectNumber", value: pr.min + i * (pr.step ?? 1) }));
    case "effectConfirm": return [true, false].map((yes) => ({ kind: "effectConfirm", yes }));
    case "effectOption": return pr.options.map((_, index) => ({ kind: "effectOption", index }));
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
      for (const uid of pl.hand) if (canStartActive(s, uid)) out.push({ type: "setup", active: uid, bench: [] });
    }
    return [...out, { type: "concede" }];
  }
  if (s.phase !== "playing" || s.current !== p) return [{ type: "concede" }];

  // Between two attacks (Festival Lead): use it again, or end the turn.
  if (s.flags.attackAgain !== undefined) return [{ type: "attack", index: s.flags.attackAgain }, { type: "endTurn" }, { type: "concede" }];

  const field = inPlay(pl);
  for (const uid of pl.hand) {
    const c = cardOf(s, uid);
    if ((isBasicPokemon(c) || (isFossil(c) && !itemLockReason(s, p, false))) && pl.bench.length < benchLimit(s, p) && !playLockReason(s, p, uid)) out.push({ type: "playBasic", card: uid });
    if (isEnergy(c) && !s.flags.energyAttached) {
      for (const m of field) if (!energyBlockedReason(s, uid, m)) out.push({ type: "attachEnergy", card: uid, target: m.id });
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
  for (const uid of pl.hand) {
    const c = cardOf(s, uid);
    if (c.category === "Pokemon") c.abilities.forEach((_, i) => { if (!handAbilityBlocked(s, p, uid, i)) out.push({ type: "useHandAbility", card: uid, ability: i, ...(handAbilityDef(c, i)?.discard ? { discards: true as const } : {}) }); });
  }
  for (const m of field) {
    topCard(s, m).abilities.forEach((_, i) => {
      if (abilityUseBlocked(s, p, m, i)) return;
      out.push({ type: "useAbility", pokemon: m.id, ability: i });
      for (const picks of quickPicks(s, p, m, i)) out.push({ type: "useAbility", pokemon: m.id, ability: i, picks });
    });
  }

  for (const m of field) if (!fossilDiscardBlocked(s, p, m)) out.push({ type: "discardFossil", pokemon: m.id });
  if (!stadiumUseBlocked(s, p)) out.push({ type: "useStadium" });

  const active = pl.active;
  if (active && !s.flags.retreated && !active.conditions.some((c) => c === "Asleep" || c === "Paralyzed") && !cantRetreatReason(s, active)) {
    const cost = retreatCost(s, p, active);
    // The fewest cards that pay it: those worth the most units first (a doubled Energy pays for two).
    const worth = new Map(active.energy.map((e) => [e, attachedProvides(s, active, [e]).length]));
    const energy: string[] = [];
    let paid = 0;
    for (const e of [...active.energy].sort((a, b) => worth.get(b)! - worth.get(a)!)) {
      if (paid >= cost) break;
      energy.push(e);
      paid += worth.get(e)!;
    }
    if (paid >= cost) pl.bench.forEach((_, i) => out.push({ type: "retreat", benchIndex: i, energy }));
  }
  if (active) {
    for (const { index } of attacksOf(s, active)) if (!canAttack(s, p, index)) out.push({ type: "attack", index });
  }
  out.push({ type: "endTurn" }, { type: "concede" });
  return out;
}
