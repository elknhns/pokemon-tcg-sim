/**
 * Main-phase actions of the turn player. Every function validates with
 * RuleError (→ { ok:false }) before mutating anything.
 */

import { isBasicPokemon, isEnergy, isPokemon } from "./catalog";
import { finishTurn } from "./combat";
import {
  assert, BENCH_SIZE, cardOf, draw, endGame, findInPlay, newFlags, newInPlay, removeFromHand, topCard, type Ctx,
} from "./core";
import { optionsFor, pushFrame } from "./effects/interpreter";
import { abilityDefs, evalCond, itemLockReason, matchMon, retreatCost, scriptOf } from "./effects/query";
import type { AbilityDef, Step } from "./effects/types";
import { other, type GameState, type InPlay, type PlayerId } from "./types";

/** Turn index of the player whose turn it is: 1 on their first turn. */
export const playerTurnNumber = (turn: number) => Math.ceil(turn / 2);

export function startTurn(ctx: Ctx): void {
  const s = ctx.s;
  s.flags = newFlags();
  s.effects = s.effects.filter((e) => e.turn >= s.turn);
  ctx.ev.push({ t: "turnStart", player: s.current, turn: s.turn });
  if (s.players[s.current].deck.length === 0) {
    endGame(ctx, other(s.current), "deckOut");
    return;
  }
  draw(ctx, s.current, 1);
}

export function nextTurn(ctx: Ctx): void {
  ctx.s.turn++;
  ctx.s.current = other(ctx.s.current);
  startTurn(ctx);
}

export function playBasic(ctx: Ctx, p: PlayerId, uid: string): void {
  const s = ctx.s;
  const pl = s.players[p];
  assert(pl.hand.includes(uid), "Card is not in your hand");
  assert(isBasicPokemon(cardOf(s, uid)), "Only Basic Pokémon can be put onto the Bench");
  assert(pl.bench.length < BENCH_SIZE, "Your Bench is full");
  removeFromHand(pl, uid);
  const mon = newInPlay(s, uid);
  pl.bench.push(mon);
  ctx.ev.push({ t: "playBasic", player: p, card: uid });
  // "When you play this Pokémon from your hand onto your Bench, you may use this Ability."
  for (const def of abilityDefs(s, mon)) {
    if (def.kind !== "onBench" || abilityBlocked(s, p, mon, def)) continue;
    pushFrame(ctx, {
      player: p, kind: "ability", source: uid, thisId: mon.id,
      steps: [{ op: "confirm", label: `Use ${def.name}?` }, { op: "markUsed", keys: usageKeys(mon, def) }, ...(def.steps ?? [])],
    });
  }
}

export function attachEnergy(ctx: Ctx, p: PlayerId, uid: string, targetId: string): void {
  const s = ctx.s;
  const pl = s.players[p];
  assert(!s.flags.energyAttached, "You already attached an Energy this turn");
  assert(pl.hand.includes(uid), "Card is not in your hand");
  assert(isEnergy(cardOf(s, uid)), "That card is not an Energy");
  const target = findInPlay(s, p, targetId);
  assert(target, "Choose one of your Pokémon");
  removeFromHand(pl, uid);
  target.energy.push(uid);
  s.flags.energyAttached = true;
  ctx.ev.push({ t: "attach", player: p, card: uid, target: targetId });
  const trigger = scriptOf(s.cards[uid].key)?.energy?.onAttachFromHand;
  if (trigger && (!trigger.if || matchMon(s, target, trigger.if))) {
    pushFrame(ctx, { player: p, kind: "energy", source: uid, thisId: target.id, steps: trigger.steps });
  }
}

export function canEvolve(ctx: Ctx | { s: Ctx["s"] }, p: PlayerId, uid: string, target: InPlay): boolean {
  const s = ctx.s;
  const evo = cardOf(s, uid);
  if (!isPokemon(evo) || evo.stage === "Basic") return false;
  if (playerTurnNumber(s.turn) <= 1) return false; // no evolving on your first turn
  if (target.enteredTurn >= s.turn || target.evolvedTurn >= s.turn) return false;
  return evo.evolveFrom === topCard(s, target).nameEn;
}

export function evolve(ctx: Ctx, p: PlayerId, uid: string, targetId: string): void {
  const s = ctx.s;
  const pl = s.players[p];
  assert(pl.hand.includes(uid), "Card is not in your hand");
  const target = findInPlay(s, p, targetId);
  assert(target, "Choose one of your Pokémon");
  assert(canEvolve(ctx, p, uid, target), "That Pokémon can't evolve into this card now");
  removeFromHand(pl, uid);
  target.stack.push(uid);
  target.evolvedTurn = s.turn;
  target.conditions = []; // evolving removes Special Conditions
  ctx.ev.push({ t: "evolve", player: p, card: uid, target: targetId });
}

export function retreat(ctx: Ctx, p: PlayerId, benchIndex: number, energy: string[]): void {
  const s = ctx.s;
  const pl = s.players[p];
  const active = pl.active;
  assert(active, "You have no Active Pokémon");
  assert(!s.flags.retreated, "You already retreated this turn");
  assert(!active.conditions.some((c) => c === "Asleep" || c === "Paralyzed"), "An Asleep or Paralyzed Pokémon can't retreat");
  const to = pl.bench[benchIndex];
  assert(to, "Choose a Benched Pokémon to switch in");
  const cost = retreatCost(s, p, active);
  assert(new Set(energy).size === energy.length, "Same Energy chosen twice");
  assert(energy.every((e) => active.energy.includes(e)), "Discard Energy attached to the retreating Pokémon");
  assert(energy.length === cost, `Retreat costs ${cost} Energy`);

  active.energy = active.energy.filter((e) => !energy.includes(e));
  pl.discard.push(...energy);
  active.conditions = []; // moving to the Bench removes Special Conditions
  pl.bench[benchIndex] = active;
  pl.active = to;
  to.movedToActiveTurn = s.turn;
  s.flags.retreated = true;
  ctx.ev.push({ t: "retreat", player: p, from: active.id, to: to.id, discarded: energy });
}

export function endTurn(ctx: Ctx, p: PlayerId): void {
  finishTurn(ctx, p);
}

// ------------------------------------------------------------- Trainers

/** Why player p can't play this Item/Supporter now, or null if they can. */
export function trainerBlocked(s: GameState, p: PlayerId, uid: string): string | null {
  if (!s.players[p].hand.includes(uid)) return "Card is not in your hand";
  const c = cardOf(s, uid);
  if (c.category !== "Trainer" || (c.trainerType !== "Item" && c.trainerType !== "Supporter")) return "That card is not an Item or Supporter";
  if (c.trainerType === "Item") {
    const lock = itemLockReason(s, p, false);
    if (lock) return lock;
  } else {
    if (s.flags.supporterPlayed) return "You already played a Supporter this turn";
    if (s.turn === 1) return "The player going first can't play a Supporter on their first turn";
  }
  const script = scriptOf(c.key)?.trainer;
  if (!script) return `${c.nameEn} is not implemented yet`;
  if (script.cond && !evalCond({ s, self: p, thisId: null, source: uid }, script.cond)) return `You can't use ${c.nameEn} right now`;
  return null;
}

export function playTrainer(ctx: Ctx, p: PlayerId, uid: string): void {
  const s = ctx.s;
  const why = trainerBlocked(s, p, uid);
  assert(!why, why ?? "");
  const c = cardOf(s, uid);
  const pl = s.players[p];
  removeFromHand(pl, uid);
  pl.discard.push(uid); // resolves from the discard pile side of the table; it can't affect itself
  if (c.category === "Trainer" && c.trainerType === "Supporter") s.flags.supporterPlayed = true;
  ctx.ev.push({ t: "playTrainer", player: p, card: uid, key: c.key });
  pushFrame(ctx, { player: p, kind: "trainer", source: uid, thisId: null, steps: scriptOf(c.key)!.trainer!.steps });
}

export function toolBlocked(s: GameState, p: PlayerId, uid: string, target: InPlay | undefined): string | null {
  if (!s.players[p].hand.includes(uid)) return "Card is not in your hand";
  const c = cardOf(s, uid);
  if (c.category !== "Trainer" || c.trainerType !== "Tool") return "That card is not a Pokémon Tool";
  const lock = itemLockReason(s, p, true);
  if (lock) return lock;
  if (!target) return "Choose one of your Pokémon";
  if (target.tool) return "That Pokémon already has a Tool attached";
  return null;
}

export function attachTool(ctx: Ctx, p: PlayerId, uid: string, targetId: string): void {
  const s = ctx.s;
  const target = findInPlay(s, p, targetId);
  const why = toolBlocked(s, p, uid, target);
  assert(!why, why ?? "");
  removeFromHand(s.players[p], uid);
  target!.tool = uid;
  ctx.ev.push({ t: "attachTool", player: p, card: uid, target: targetId });
}

// ------------------------------------------------------------- Abilities

function usageKeys(mon: InPlay, def: AbilityDef): string[] {
  const keys = def.oncePerTurn === false ? [] : [`${mon.id}:${def.name}`];
  if (def.sharedLimit) keys.push(`limit:${def.sharedLimit}`);
  return keys;
}

/** Once-per-turn limits and the Ability's own condition. */
function abilityBlocked(s: GameState, p: PlayerId, mon: InPlay, def: AbilityDef): string | null {
  if (usageKeys(mon, def).some((k) => s.flags.abilitiesUsed.includes(k))) return `${def.name} was already used this turn`;
  if (def.cond && !evalCond({ s, self: p, thisId: mon.id }, def.cond)) return `You can't use ${def.name} right now`;
  return null;
}

/** Why the Ability at `index` on this Pokémon can't be used now, or null. */
export function abilityUseBlocked(s: GameState, p: PlayerId, mon: InPlay | undefined, index: number): string | null {
  if (!mon) return "Choose one of your Pokémon";
  const data = topCard(s, mon).abilities[index];
  if (!data) return "No such Ability";
  const def = abilityDefs(s, mon).find((d) => d.name === data.name);
  if (!def) return `${data.name} is not implemented yet`;
  if (def.kind !== "activated") return `${data.name} can't be used this way`;
  return abilityBlocked(s, p, mon, def);
}

/**
 * For a "quick" Ability: every (hand card, target) answer pair, as `picks`.
 * Each becomes its own legal useAbility, so the UI can offer it as a drop.
 */
export function quickPicks(s: GameState, p: PlayerId, mon: InPlay, index: number): Record<string, string[]>[] {
  const data = topCard(s, mon).abilities[index];
  const def = data && abilityDefs(s, mon).find((d) => d.name === data.name);
  if (!def?.quick || !def.steps) return [];
  const choose = (as: string) => def.steps!.find((x): x is Extract<Step, { op: "choose" }> => x.op === "choose" && x.as === as);
  const cs = choose(def.quick.card), ts = choose(def.quick.target);
  if (!cs || !ts) return [];
  const env = { s, self: p, thisId: mon.id };
  const cards = optionsFor(env, cs.from).options, targets = optionsFor(env, ts.from).options;
  return cards.flatMap((c) => targets.map((t) => ({ [cs.as]: [c], [ts.as]: [t] })));
}

export function activateAbility(ctx: Ctx, p: PlayerId, monId: string, index: number, picks?: Record<string, string[]>): void {
  const s = ctx.s;
  const mon = findInPlay(s, p, monId);
  const why = abilityUseBlocked(s, p, mon, index);
  assert(!why, why ?? "");
  const def = abilityDefs(s, mon!).find((d) => d.name === topCard(s, mon!).abilities[index].name)!;
  s.flags.abilitiesUsed.push(...usageKeys(mon!, def));
  ctx.ev.push({ t: "ability", player: p, pokemon: monId, name: def.name });
  pushFrame(ctx, { player: p, kind: "ability", source: mon!.stack[mon!.stack.length - 1], thisId: monId, steps: def.steps ?? [], preset: picks });
}
