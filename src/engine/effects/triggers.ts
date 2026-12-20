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

import { inPlay, type Ctx } from "../core";
import { other, type Frame, type InPlay, type PlayerId } from "../types";
import { pushFrame } from "./interpreter";
import { card } from "../catalog";
import { abilityDefs, activeTools, evalCond, matchMon, scriptOf, suppressedBy } from "./query";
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
export function fireTriggers(ctx: Ctx, event: TriggerEvent, mon: InPlay, owner: PlayerId, vars: Record<string, string[]> = {}, seen?: Set<string>): void {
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
    if (def.noStack && seen?.has(def.name)) continue;
    if (def.cond && !evalCond({ s, self: owner, thisId: mon.id, frame: { vars } as Frame }, def.cond)) continue;
    seen?.add(def.name);
    const steps: Step[] = [
      ...(def.optional ? [{ op: "confirm" as const, label: `Use ${def.name}?`, use: def.name }] : []),
      // An optional one is announced to both players once its owner says yes.
      ...(keys.length || def.optional ? [{ op: "markUsed" as const, keys, ...(def.optional ? { announce: def.name } : {}) }] : []),
      ...def.steps!,
    ];
    if (!def.optional) ctx.ev.push({ t: "ability", player: owner, pokemon: mon.id, name: def.name });
    pushFrame(ctx, { player: owner, kind: "ability", source: mon.stack[mon.stack.length - 1], thisId: mon.id, steps, vars: { ...vars } });
    s.frames.splice(at, 0, s.frames.pop()!);
  }
}

/** Fire `event` on every Pokémon `owner` has in play ("doesn't stack": once per Ability). */
export function fireAll(ctx: Ctx, event: TriggerEvent, owner: PlayerId, vars?: Record<string, string[]>, except?: InPlay): void {
  const seen = new Set<string>();
  for (const mon of inPlay(ctx.s.players[owner])) if (mon !== except) fireTriggers(ctx, event, mon, owner, vars, seen);
}

/**
 * Player p's `incoming` moved from the Bench to the Active Spot, and `outgoing` (if any) to the Bench. Triggers
 * only during p's own turn: that's what these Abilities say ("once during your turn, when this Pokémon moves …").
 */
export function movedIn(ctx: Ctx, p: PlayerId, incoming: InPlay, outgoing: InPlay | null): void {
  const s = ctx.s;
  if (s.phase !== "playing" || s.current !== p || s.continuation === "nextTurn") return;
  fireTriggers(ctx, "movedToActive", incoming, p);
  fireAll(ctx, "allyMovedToActive", p, { mon: [incoming.id] }, incoming);
  if (!outgoing) return;
  fireTriggers(ctx, "movedToBench", outgoing, p);
  fireAll(ctx, "oppMovedToBench", other(p), { mon: [outgoing.id], promoted: [incoming.id] });
}

/** Delayed effects due now: at the end of this turn, or on an Energy attached to `mon`. */
export function runLater(ctx: Ctx, on: "endOfTurn" | "energyAttached", mon?: InPlay): void {
  const s = ctx.s;
  const due = s.effects.flatMap((e) => (e.kind === "later" && e.on === on && e.turn === s.turn && (on === "endOfTurn" || e.mon === mon?.id) ? [e] : []));
  if (on === "endOfTurn") s.effects = s.effects.filter((e) => !due.includes(e as (typeof due)[number]));
  const at = Math.max(0, s.frames.length - 1);
  for (const e of due) {
    pushFrame(ctx, { player: e.player, kind: "later", source: e.source, thisId: e.from || null, steps: e.steps, vars: e.mon ? { defending: [e.mon] } : {} });
    s.frames.splice(at, 0, s.frames.pop()!);
  }
}

/**
 * Player p attached Energy `uid` from their hand to `target`: for the turn's attachment and by an effect alike
 * ("whenever you attach an Energy card from your hand"). The Energy's own text comes first, then the Abilities.
 */
export function energyFromHand(ctx: Ctx, p: PlayerId, uid: string, target: InPlay): void {
  const s = ctx.s;
  const own = scriptOf(s.cards[uid].key)?.energy?.onAttachFromHand;
  if (own && (!own.if || matchMon(s, target, own.if))) {
    const at = Math.max(0, s.frames.length - 1);
    pushFrame(ctx, { player: p, kind: "energy", source: uid, thisId: target.id, steps: own.steps });
    s.frames.splice(at, 0, s.frames.pop()!);
  }
  fireTriggers(ctx, "energyAttached", target, p, { energy: [uid] });
  fireAll(ctx, "allyEnergyAttached", p, { mon: [target.id], energy: [uid] });
  fireAll(ctx, "oppEnergyAttached", other(p), { mon: [target.id], energy: [uid] });
  runLater(ctx, "energyAttached", target);
}

/**
 * The attached Tool's triggers ("If the Pokémon this card is attached to is
 * damaged by an attack…, draw 2 cards"), as an effect of that Tool card.
 * `discard`: the Tool is discarded once its steps are done.
 */
function fireToolTriggers(ctx: Ctx, event: TriggerEvent, mon: InPlay, owner: PlayerId, vars: Record<string, string[]>, at: number): void {
  const s = ctx.s;
  for (const t of activeTools(s, mon)) for (const tr of t.script.triggers ?? []) {
    if (tr.on !== event) continue;
    if (tr.cond && !evalCond({ s, self: owner, thisId: mon.id, frame: { vars } as Frame }, tr.cond)) continue;
    const name = card(t.key).nameEn;
    const steps: Step[] = [
      ...(tr.optional ? [{ op: "confirm" as const, label: `Use ${name}?`, use: name }] : []),
      ...tr.steps,
      ...(tr.discard ? [{ op: "move" as const, cards: { var: "__tool" }, to: "discard" as const }] : []),
    ];
    if (!tr.optional) ctx.ev.push({ t: "ability", player: owner, pokemon: mon.id, name, tool: t.key });
    pushFrame(ctx, { player: owner, kind: "ability", source: t.uid, thisId: mon.id, steps, vars: { ...vars, __tool: [t.uid] } });
    s.frames.splice(at, 0, s.frames.pop()!);
  }
}
