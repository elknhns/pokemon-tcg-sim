/**
 * Bridges the card registry to the engine and drives the effect queue.
 *
 * Effects can chain: an effect may push follow-up effects onto
 * `state.effectQueue` (e.g. Rare Candy enqueues the evolved Pokémon's onEvolve
 * so Charizard ex's Infernal Reign still triggers). `pump` runs queued effects
 * until one needs player input (sets `pendingChoice`) or the queue drains.
 *
 * Effects never import the card database, keeping the client bundle small.
 */

import type {
  ChoicePayload,
  EffectTrigger,
  GameState,
  PlayerId,
  QueuedEffect,
} from "./types";
import type { AttackFn, EffectFn } from "./effects";
import type { Rng } from "./rng";
import { cardImpl } from "@/cards/registry";

function effectFor(trigger: EffectTrigger, defId: string): EffectFn | undefined {
  const impl = cardImpl(defId);
  if (!impl) return undefined;
  if (trigger === "play") return impl.onPlay;
  if (trigger === "ability") return impl.ability;
  return impl.onEvolve;
}

interface StepArgs {
  trigger: EffectTrigger;
  sourceUid: string;
  defId: string;
  player: PlayerId;
  step: number;
  selection: string[];
  payload: ChoicePayload;
}

/** Run one effect step. Sets state.pendingChoice, or clears it when done. */
function runStep(state: GameState, a: StepArgs, rng: Rng): void {
  const fn = effectFor(a.trigger, a.defId);
  if (!fn) {
    state.pendingChoice = null;
    return;
  }
  let { step, selection, payload } = a;
  for (;;) {
    const res = fn({ state, player: a.player, sourceUid: a.sourceUid, step, selection, payload, rng });
    if (!("choice" in res)) {
      state.pendingChoice = null;
      return;
    }
    const c = res.choice;
    if (c.candidates.length === 0 && c.min === 0) {
      step += 1;
      selection = [];
      payload = c.payload ?? {};
      continue; // auto-resolve an optional choice with nothing to pick
    }
    state.pendingChoice = {
      sourceCardId: a.defId,
      sourceUid: a.sourceUid,
      player: a.player,
      trigger: a.trigger,
      step: step + 1,
      prompt: c.prompt,
      zone: c.zone,
      candidates: c.candidates,
      displayCandidates: c.displayCandidates,
      min: c.min,
      max: c.max,
      payload: c.payload ?? {},
    };
    return;
  }
}

/** Run queued effects until one needs input or the queue is empty. */
export function pump(state: GameState, rng: Rng): void {
  while (!state.pendingChoice && state.effectQueue.length > 0) {
    const q = state.effectQueue.shift()!;
    runStep(
      state,
      { ...q, step: 0, selection: [], payload: {} },
      rng,
    );
  }
}

/** Enqueue effects and start running them. */
export function beginEffects(state: GameState, starts: QueuedEffect[], rng: Rng): void {
  state.effectQueue.push(...starts);
  pump(state, rng);
}

/** Resume the current pending choice with the player's selection. */
export function resolvePending(state: GameState, selection: string[], rng: Rng): void {
  const pending = state.pendingChoice;
  if (!pending) return;
  state.pendingChoice = null;
  runStep(
    state,
    {
      trigger: pending.trigger,
      sourceUid: pending.sourceUid,
      defId: pending.sourceCardId,
      player: pending.player,
      step: pending.step,
      selection,
      payload: pending.payload,
    },
    rng,
  );
  pump(state, rng);
}

/** Base damage for an attack if the card defines a custom formula, else null. */
export function attackBaseDamage(
  state: GameState,
  defId: string,
  attackName: string,
  attackerUid: string,
  player: PlayerId,
  rng: Rng,
): number | null {
  const fn: AttackFn | undefined = cardImpl(defId)?.attacks?.[attackName];
  return fn ? fn({ state, attackerUid, player, rng }) : null;
}
