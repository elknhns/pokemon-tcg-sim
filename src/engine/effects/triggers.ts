/**
 * Event bus for trigger Abilities (DESIGN-card-platform §6.2). The rules
 * call `fireTriggers` where something happens (an evolution, an Energy
 * attachment, attack damage, a Knock Out, Pokémon Checkup); each matching
 * `kind: "trigger"` Ability on that Pokémon becomes an effect frame. Cards
 * declare triggers as data: no card has code of its own.
 *
 * Timing: a trigger never interrupts the effect that caused it. Fired while
 * an effect is resolving (attack damage, Rare Candy), its frame goes *under*
 * the running one, so it starts once that effect is done.
 */

import type { Ctx } from "../core";
import type { InPlay, PlayerId } from "../types";
import { pushFrame } from "./interpreter";
import { card } from "../catalog";
import { abilityDefs, activeTool, evalCond, suppressedBy } from "./query";
import type { AbilityDef, Step, TriggerEvent } from "./types";

/** Usage keys for a trigger: only limited when the card says so ("once per turn", a shared name). */
function triggerKeys(mon: InPlay, def: AbilityDef): string[] {
  return [...(def.oncePerTurn ? [`${mon.id}:${def.name}`] : []), ...(def.sharedLimit ? [`limit:${def.sharedLimit}`] : [])];
}

/**
 * Fire `event` on `mon` (owned by `owner`). `vars` are handed to the steps
 * (e.g. `attacker`). The Pokémon may just have left play (a Knock Out): its
 * Abilities still count, since they were in effect when it happened.
 */
export function fireTriggers(ctx: Ctx, event: TriggerEvent, mon: InPlay, owner: PlayerId, vars: Record<string, string[]> = {}): void {
  const s = ctx.s;
  if (s.phase !== "playing") return;
  // Frames go under the one resolving now (if any), each new one below the last, so they run in card order.
  const at = Math.max(0, s.frames.length - 1);
  fireToolTriggers(ctx, event, mon, owner, vars, at);
  const defs = abilityDefs(s, mon).filter((d) => d.kind === "trigger" && d.on === event && d.steps?.length);
  if (!defs.length || suppressedBy(s, mon, "abilities")) return;
  for (const def of defs) {
    const keys = triggerKeys(mon, def);
    if (keys.some((k) => s.flags.abilitiesUsed.includes(k))) continue;
    if (def.cond && !evalCond({ s, self: owner, thisId: mon.id }, def.cond)) continue;
    const steps: Step[] = [
      ...(def.optional ? [{ op: "confirm" as const, label: `Use ${def.name}?`, use: def.name }] : []),
      ...(keys.length ? [{ op: "markUsed" as const, keys }] : []),
      ...def.steps!,
    ];
    if (!def.optional) ctx.ev.push({ t: "ability", player: owner, pokemon: mon.id, name: def.name });
    pushFrame(ctx, { player: owner, kind: "ability", source: mon.stack[mon.stack.length - 1], thisId: mon.id, steps, vars: { ...vars } });
    s.frames.splice(at, 0, s.frames.pop()!);
  }
}

/**
 * The attached Tool's triggers ("If the Pokémon this card is attached to is
 * damaged by an attack…, draw 2 cards"), as an effect of that Tool card.
 * `discard`: the Tool is discarded once its steps are done.
 */
function fireToolTriggers(ctx: Ctx, event: TriggerEvent, mon: InPlay, owner: PlayerId, vars: Record<string, string[]>, at: number): void {
  const s = ctx.s;
  const t = activeTool(s, mon);
  for (const tr of t?.script.triggers ?? []) {
    if (tr.on !== event) continue;
    if (tr.cond && !evalCond({ s, self: owner, thisId: mon.id }, tr.cond)) continue;
    const name = card(t!.key).nameEn;
    const steps: Step[] = [
      ...(tr.optional ? [{ op: "confirm" as const, label: `Use ${name}?`, use: name }] : []),
      ...tr.steps,
      ...(tr.discard ? [{ op: "discardTools" as const, from: "this" as const }] : []),
    ];
    if (!tr.optional) ctx.ev.push({ t: "ability", player: owner, pokemon: mon.id, name, tool: t!.key });
    pushFrame(ctx, { player: owner, kind: "ability", source: t!.uid, thisId: mon.id, steps, vars: { ...vars } });
    s.frames.splice(at, 0, s.frames.pop()!);
  }
}
