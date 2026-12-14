/**
 * Main-phase actions of the turn player. Every function validates with
 * RuleError (→ { ok:false }) before mutating anything.
 */

import { isBasicPokemon, isEnergy, isPokemon } from "./catalog";
import { finishTurn } from "./combat";
import {
  assert, BENCH_SIZE, cardOf, draw, endGame, findInPlay, newInPlay, removeFromHand, topCard, type Ctx,
} from "./core";
import { other, type InPlay, type PlayerId } from "./types";

/** Turn index of the player whose turn it is: 1 on their first turn. */
export const playerTurnNumber = (turn: number) => Math.ceil(turn / 2);

export function startTurn(ctx: Ctx): void {
  const s = ctx.s;
  s.flags = { energyAttached: false, supporterPlayed: false, retreated: false };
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
  pl.bench.push(newInPlay(s, uid));
  ctx.ev.push({ t: "playBasic", player: p, card: uid });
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
  const cost = topCard(s, active).retreat;
  assert(new Set(energy).size === energy.length, "Same Energy chosen twice");
  assert(energy.every((e) => active.energy.includes(e)), "Discard Energy attached to the retreating Pokémon");
  assert(energy.length === cost, `Retreat costs ${cost} Energy`);

  active.energy = active.energy.filter((e) => !energy.includes(e));
  pl.discard.push(...energy);
  active.conditions = []; // moving to the Bench removes Special Conditions
  pl.bench[benchIndex] = active;
  pl.active = to;
  s.flags.retreated = true;
  ctx.ev.push({ t: "retreat", player: p, from: active.id, to: to.id, discarded: energy });
}

export function endTurn(ctx: Ctx, p: PlayerId): void {
  finishTurn(ctx, p);
}
