/**
 * General playability rule (DESIGN-card-platform §13.3.3): a Trainer can't
 * be played when a choice it *requires* has nothing to pick ("Switch your
 * Active Pokémon with 1 of your Benched Pokémon" with an empty Bench). Card
 * scripts then don't need a hand-written `cond` repeating their first step.
 *
 * Only the leading `choose` steps are checked: the ones that run before
 * anything changes the game (a move, a draw, a confirm, a branch…), so their
 * options right now are exactly what the player would be offered.
 */

import { other, type GameState, type PlayerId } from "../types";
import { optionsFor } from "./interpreter";
import { evalAmount, type Env } from "./query";
import type { Amount, Step } from "./types";

/** Steps that only read the game: a choice made in them changes nothing yet. */
const READ_ONLY: ReadonlySet<Step["op"]> = new Set(["choose", "distribute", "chooseNumber", "select"]);

/** Amounts that read earlier picks can't be known before the effect starts. */
const readsVars = (a: Amount) => /"(count|num|heads|counters)":/.test(JSON.stringify(a));

/**
 * The label of the first required choice that can't be made, or null.
 * `source` is the card being played: it's still in the hand, but it can't
 * pick itself (Ultra Ball discards 2 *other* cards). `thisId`: the Pokémon
 * whose Ability it is.
 */
export function missingRequiredChoice(s: GameState, p: PlayerId, steps: Step[], source: string, thisId: string | null = null): string | null {
  const env: Env = { s, self: p, thisId, source };
  for (const step of steps) {
    if (!READ_ONLY.has(step.op)) return null;
    if (step.op !== "choose" || step.random) continue;
    const need = readsVars(step.min) ? 0 : evalAmount(env, step.min);
    if (need < 1) continue;
    // A source built from an earlier pick (a var, Rare Candy's Stage 2 for the chosen Basic) isn't known yet.
    const f = step.from;
    if ("var" in f || "rareCandyStage2For" in f || ("attachedTo" in f && typeof f.attachedTo !== "string")
      || ("evolutionOf" in f && f.evolutionOf !== "this") || ("pokemon" in f && f.exclude)) continue;
    // What the opponent holds is a secret: the card stays playable, and finding nothing is part of playing it.
    if ("zone" in f && !("evolutionOf" in f) && f.zone === "hand" && f.who === "opp") {
      if (s.players[other(p)].hand.length) continue;
      return step.label;
    }
    const options = optionsFor(env, step.from).options.filter((u) => u !== source);
    const max = readsVars(step.max) ? Infinity : evalAmount(env, step.max);
    if (Math.min(options.length, max) < need) return step.label;
  }
  return null;
}
