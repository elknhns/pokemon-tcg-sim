/**
 * Attacking, damage, Knock Outs, Prize cards, Pokémon Checkup and the
 * between-turns sequence. Card effects (M2) will hook into attack() and
 * damage calculation; M1 uses printed numbers only.
 */

import type { EnergyType } from "@/data/card-data";
import { card, energyProvides, isEnergy, printedDamage, prizeValue } from "./catalog";
import { assert, endGame, inPlay, pushPrompt, topCard, type Ctx } from "./core";
import { flipCoin } from "./rng";
import { other, type GameState, type InPlay, type PlayerId } from "./types";

/** Energy types provided by each Energy card attached to a Pokémon (one unit per card). */
export function attachedProvides(s: GameState, mon: InPlay): EnergyType[][] {
  return mon.energy.map((uid) => {
    const c = card(s.cards[uid].key);
    return isEnergy(c) ? energyProvides(c) : ["Colorless"];
  });
}

/**
 * Can these attached units pay `cost`? Each unit pays one symbol. Typed
 * symbols must be matched by a unit that provides that type; {C} by anything.
 * Units are bipartite-matched to typed symbols with augmenting paths, so a
 * multi-type unit is never wasted on a symbol another unit could cover.
 */
export function canPayCost(units: EnergyType[][], cost: EnergyType[]): boolean {
  if (units.length < cost.length) return false;
  const typed = cost.filter((t) => t !== "Colorless");
  const owner = new Array<number>(units.length).fill(-1); // unit → typed symbol index
  const tryAssign = (sym: number, seen: boolean[]): boolean => {
    for (let u = 0; u < units.length; u++) {
      if (seen[u] || !units[u].includes(typed[sym])) continue;
      seen[u] = true;
      if (owner[u] === -1 || tryAssign(owner[u], seen)) {
        owner[u] = sym;
        return true;
      }
    }
    return false;
  };
  for (let i = 0; i < typed.length; i++) {
    if (!tryAssign(i, new Array(units.length).fill(false))) return false;
  }
  return true; // the rest (≥ number of {C}) pay Colorless since units ≥ cost
}

export function canAttack(s: GameState, p: PlayerId, index: number): string | null {
  const active = s.players[p].active;
  if (!active) return "You have no Active Pokémon";
  if (s.turn === 1) return "The player going first can't attack on their first turn";
  if (active.conditions.some((c) => c === "Asleep" || c === "Paralyzed")) return "Asleep or Paralyzed Pokémon can't attack";
  const atk = topCard(s, active).attacks[index];
  if (!atk) return "No such attack";
  if (!canPayCost(attachedProvides(s, active), atk.cost)) return "Not enough Energy";
  return null;
}

/** Damage to the opponent's Active, applying Weakness then Resistance. */
export function damageAfterWR(s: GameState, attacker: InPlay, defender: InPlay, base: number) {
  if (base <= 0) return { amount: 0, weak: false, resisted: false };
  const types = topCard(s, attacker).types;
  const def = topCard(s, defender);
  let amount = base;
  const w = def.weaknesses.find((x) => types.includes(x.type));
  if (w) amount *= 2;
  const r = def.resistances.find((x) => types.includes(x.type));
  if (r) amount -= Math.abs(parseInt(r.value, 10) || 30);
  return { amount: Math.max(0, amount), weak: !!w, resisted: !!r };
}

export function attack(ctx: Ctx, p: PlayerId, index: number): void {
  const s = ctx.s;
  const why = canAttack(s, p, index);
  assert(!why, why ?? "");
  const attacker = s.players[p].active!;
  const atk = topCard(s, attacker).attacks[index];
  ctx.ev.push({ t: "attack", player: p, pokemon: attacker.id, index, name: atk.name });

  let fails = false;
  if (attacker.conditions.includes("Confused")) {
    const heads = flipCoin(s);
    ctx.ev.push({ t: "coin", player: p, heads, reason: "confusion" });
    if (!heads) {
      fails = true;
      attacker.damage += 30;
      ctx.ev.push({ t: "damage", target: attacker.id, amount: 30, weak: false, resisted: false });
    }
  }
  const defender = s.players[other(p)].active;
  if (!fails && defender) {
    const d = damageAfterWR(s, attacker, defender, printedDamage(atk.damage));
    if (d.amount > 0) {
      defender.damage += d.amount;
      ctx.ev.push({ t: "damage", target: defender.id, ...d });
    }
  }
  finishTurn(ctx, p);
}

/** Move every Knocked Out Pokémon to the discard pile and award Prize cards; then check win conditions. */
export function resolveKnockOuts(ctx: Ctx): void {
  const s = ctx.s;
  for (const p of [0, 1] as PlayerId[]) {
    const pl = s.players[p];
    for (const mon of inPlay(pl)) {
      const top = topCard(s, mon);
      if (mon.damage < top.hp) continue;
      pl.discard.push(...mon.stack, ...mon.energy, ...(mon.tool ? [mon.tool] : []));
      if (pl.active === mon) pl.active = null;
      else pl.bench = pl.bench.filter((b) => b !== mon);
      ctx.ev.push({ t: "ko", player: p, pokemon: mon.id });
      const taker = s.players[other(p)];
      const taken = taker.prizes.splice(0, prizeValue(top));
      taker.hand.push(...taken);
      ctx.ev.push({ t: "prizeTaken", player: other(p), count: taken.length });
    }
  }
  checkWin(ctx);
}

function checkWin(ctx: Ctx): void {
  const s = ctx.s;
  if (s.phase !== "playing") return;
  const wins = ([0, 1] as PlayerId[]).map((p) => {
    if (s.players[p].prizes.length === 0) return "prizes" as const;
    if (inPlay(s.players[other(p)]).length === 0) return "noPokemon" as const;
    return null;
  });
  if (wins[0] && wins[1]) endGame(ctx, "draw", wins[0]); // simplification of Sudden Death
  else if (wins[0]) endGame(ctx, 0, wins[0]);
  else if (wins[1]) endGame(ctx, 1, wins[1]);
}

/** Pokémon Checkup (between turns), for both Active Pokémon. */
export function checkup(ctx: Ctx, endingPlayer: PlayerId): void {
  const s = ctx.s;
  for (const p of [0, 1] as PlayerId[]) {
    const mon = s.players[p].active;
    if (!mon) continue;
    const drop = (c: (typeof mon.conditions)[number]) => {
      mon.conditions = mon.conditions.filter((x) => x !== c);
      ctx.ev.push({ t: "condition", target: mon.id, condition: c, removed: true });
    };
    if (mon.conditions.includes("Poisoned")) {
      mon.damage += 10;
      ctx.ev.push({ t: "damage", target: mon.id, amount: 10, weak: false, resisted: false });
    }
    if (mon.conditions.includes("Burned")) {
      mon.damage += 20;
      ctx.ev.push({ t: "damage", target: mon.id, amount: 20, weak: false, resisted: false });
      const heads = flipCoin(s);
      ctx.ev.push({ t: "coin", player: p, heads, reason: "burn" });
      if (heads) drop("Burned");
    }
    if (mon.conditions.includes("Asleep")) {
      const heads = flipCoin(s);
      ctx.ev.push({ t: "coin", player: p, heads, reason: "sleep" });
      if (heads) drop("Asleep");
    }
    if (p === endingPlayer && mon.conditions.includes("Paralyzed")) drop("Paralyzed");
  }
}

/**
 * End of turn (after an attack or "end turn"): KOs → Checkup → KOs → each
 * player without an Active promotes one (prompts) → next turn.
 */
export function finishTurn(ctx: Ctx, p: PlayerId): void {
  const s = ctx.s;
  resolveKnockOuts(ctx);
  if (s.phase !== "playing") return;
  ctx.ev.push({ t: "turnEnd", player: p });
  checkup(ctx, p);
  resolveKnockOuts(ctx);
  if (s.phase !== "playing") return;
  // Opponent of the turn player chooses first, matching the physical game's flow.
  for (const q of [other(p), p]) {
    if (!s.players[q].active && s.players[q].bench.length) pushPrompt(ctx, { kind: "promote", player: q });
  }
  s.continuation = "nextTurn";
}

export function promote(ctx: Ctx, p: PlayerId, benchIndex: number): void {
  const pl = ctx.s.players[p];
  assert(!pl.active, "You already have an Active Pokémon");
  const mon = pl.bench[benchIndex];
  assert(mon, "Choose a Benched Pokémon");
  pl.bench.splice(benchIndex, 1);
  pl.active = mon;
  ctx.ev.push({ t: "promote", player: p, pokemon: mon.id });
}

