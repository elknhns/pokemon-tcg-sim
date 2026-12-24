/**
 * Public engine API (plan §3):
 *   createGame(opts)                    → { state, events }
 *   applyAction(state, player, action)  → { ok, state, events } | { ok:false, error }
 *   legalActions(state, player)         → Action[]
 *   viewFor(state, player)              → PlayerView (hidden info redacted)
 *
 * Pure & deterministic: the input state is never mutated, randomness comes
 * from state.rng, so server and tests replay identically.
 */

import { cloneState } from "./clone";
import { askPromotions, attack, betweenTurns, continueAttacking, promote, takePrize } from "./combat";
import { assert, createGame, endGame, RuleError, type Ctx } from "./core";
import { chooseFirst, dealOpeningHands, keepHand, mulliganDraw, placeSetup, startGame } from "./setup";
import { enforceBenchLimit, resolveEffectPrompt, runFrames } from "./effects/interpreter";
import { attachEnergy, attachTool, discardFossil, endTurn, evolve, nextTurn, playBasic, playTrainer, retreat, activateAbility, activateStadium, playFromHandAbility } from "./turn";
import { other, type Action, type ApplyResult, type GameState, type PlayerId } from "./types";

export { createGame };
export { DECK_IDS } from "./catalog";
export { legalActions } from "./legal";
export { viewFor, boardsUp, eventsFor, type PlayerView, type Viewer } from "./view";
export * from "./types";

export function applyAction(state: GameState, player: PlayerId, action: Action): ApplyResult {
  const s = cloneState(state);
  const ctx: Ctx = { s, ev: [] };
  try {
    dispatch(ctx, player, action);
    drain(ctx);
    s.version++;
    return { ok: true, state: s, events: ctx.ev };
  } catch (e) {
    if (e instanceof RuleError) return { ok: false, error: e.message };
    throw e;
  }
}

function dispatch(ctx: Ctx, p: PlayerId, a: Action): void {
  const s = ctx.s;
  if (a.type === "concede") {
    assert(s.phase !== "finished", "Game sudah selesai");
    endGame(ctx, other(p), a.timeout ? "timeout" : "concede");
    return;
  }
  assert(s.phase !== "finished", "Game sudah selesai");

  if (s.pending.length) {
    assert(a.type === "resolvePrompt", "Masih menunggu keputusan");
    const i = s.pending.findIndex((x) => x.id === a.promptId);
    assert(i >= 0, "Keputusan itu sudah tidak ditunggu lagi");
    const prompt = s.pending[i];
    assert(prompt.player === p, "Keputusan itu milik lawan");
    assert(a.choice.kind === prompt.kind, "Jawaban tidak cocok dengan pertanyaannya");
    s.pending.splice(i, 1);
    switch (prompt.kind) {
      case "chooseFirst":
        return chooseFirst(ctx, p, (a.choice as { goFirst: boolean }).goFirst);
      case "mulliganDraw":
        return mulliganDraw(ctx, p, (a.choice as { count: number }).count, prompt.max);
      case "keepHand":
        return keepHand(ctx, p, (a.choice as { keep: boolean }).keep);
      case "promote":
        return promote(ctx, p, (a.choice as { benchIndex: number }).benchIndex);
      case "takePrize":
        return takePrize(ctx, p, (a.choice as { slots: number[] }).slots, prompt.count);
      default:
        return resolveEffectPrompt(ctx, prompt, a.choice);
    }
  }

  if (s.phase === "setup") {
    assert(a.type === "setup", "Taruh dulu Pokémon Arena dan Bangku-mu");
    return placeSetup(ctx, p, a.active, a.bench);
  }
  assert(s.phase === "playing", "Game belum bisa dimainkan sekarang");
  assert(s.current === p, "Bukan giliranmu");
  const again = s.flags.attackAgain;
  assert(again === undefined || a.type === "endTurn" || (a.type === "attack" && a.index === again), "Pakai serangan yang sama sekali lagi, atau akhiri giliranmu");
  switch (a.type) {
    case "playBasic": return playBasic(ctx, p, a.card);
    case "attachEnergy": return attachEnergy(ctx, p, a.card, a.target);
    case "playTrainer": return playTrainer(ctx, p, a.card);
    case "attachTool": return attachTool(ctx, p, a.card, a.target);
    case "useAbility": return activateAbility(ctx, p, a.pokemon, a.ability, a.picks);
    case "useHandAbility": return playFromHandAbility(ctx, p, a.card, a.ability);
    case "useStadium": return activateStadium(ctx, p);
    case "discardFossil": return discardFossil(ctx, p, a.pokemon);
    case "evolve": return evolve(ctx, p, a.card, a.target);
    case "retreat": return retreat(ctx, p, a.benchIndex, a.energy);
    case "attack": return attack(ctx, p, a.index);
    case "endTurn": return endTurn(ctx, p);
    default: throw new RuleError(`Aksi ${a.type} tidak bisa dilakukan sekarang`);
  }
}

/** Resolve card effects, then the scheduled step, until someone owes a decision. */
function drain(ctx: Ctx): void {
  const s = ctx.s;
  for (;;) {
    if (s.pending.length || s.phase === "finished") return;
    if (s.frames.length) {
      runFrames(ctx);
      continue;
    }
    if (enforceBenchLimit(ctx)) continue;
    if (!s.continuation) return;
    const next = s.continuation;
    s.continuation = null;
    if (next === "dealAfterChoice") dealOpeningHands(ctx);
    else if (next === "startGame") startGame(ctx);
    else if (next === "checkup") betweenTurns(ctx);
    else if (next === "promote") askPromotions(ctx);
    else if (next === "nextTurn") nextTurn(ctx);
    else if (next === "attackAgain") continueAttacking(ctx);
  }
}
