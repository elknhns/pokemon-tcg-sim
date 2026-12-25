/**
 * Attacking, damage, Knock Outs, Prize cards, Pokémon Checkup and the
 * between-turns sequence. An attack's text runs as an effect frame (see
 * effects/interpreter); damage goes through dealAttackDamage.
 */

import type { EnergyType } from "@/data/card-data";
import { prizeValue } from "./catalog";
import { moveCards, pushFrame } from "./effects/interpreter";
import type { Step } from "./effects/types";
import { fireAll, fireTriggers, movedIn, runLater } from "./effects/triggers";
import {
  attachedProvides, attackerBonus, benchBonus, piercing, ownerOfMon, attacksOf, anyHasMod, bonusPrizes, cantAttackReason, damageShields, defenderReduction, evalCond, flipsToAttack, hangsOnChoice, hasMod, immuneTo, maxHp, peekAmount, poisonCounters, prizesFor, retaliation, scriptOf, survivor, typesOf, vulnerability, weaknessesOf, weaknessTimes, type Env,
} from "./effects/query";
import { assert, cardsOf, endGame, inPlay, pushPrompt, toolsOf, topCard, type Ctx } from "./core";
import { flipCoin } from "./rng";
import { other, type DamagePart, type GameState, type InPlay, type PlayerId } from "./types";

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
  if (!active) return "Kamu tidak punya Pokémon di Arena";
  if (active.conditions.some((c) => c === "Asleep" || c === "Paralyzed")) return "Pokémon yang Tertidur atau Lumpuh tidak bisa menyerang";
  const opt = attacksOf(s, active).find((a) => a.index === index);
  if (!opt) return "Serangan itu tidak ada";
  const atk = opt.data;
  if (s.turn === 1 && !opt.firstTurn && !hasMod(s, active, "firstTurnAttack")) return "Pemain yang jalan duluan tidak bisa menyerang di giliran pertamanya";
  if (opt.cond && !evalCond({ s, self: p, thisId: active.id }, opt.cond)) return `${atk.name} belum bisa dipakai sekarang`;
  const locked = cantAttackReason(s, active, atk.name);
  if (locked) return locked;
  if (!canPayCost(attachedProvides(s, active), atk.cost)) return "Energinya kurang";
  return null;
}

/**
 * Damage from an attack. Against the opponent's Active: attacker bonuses
 * (Tools, Abilities, Black Belt's Training) → Weakness ×2 → Resistance −30.
 * Benched targets skip all of that. Then the defender's own reductions
 * (Diamond Coat) and lasting shields from its attacks ("takes 30 less damage
 * during your opponent's next turn", "prevent all damage") unless the attack
 * ignores effects on the defender.
 */
export function dealAttackDamage(
  ctx: Ctx, p: PlayerId, attacker: InPlay, target: InPlay, base: number, ignoreDefenderEffects: boolean, wr: WrOptions = {},
): void {
  const s = ctx.s;
  // Nothing got through: said out loud, so the attack still plays and shows its 0.
  const nothing = (parts?: DamagePart[]) => { ctx.ev.push({ t: "damage", target: target.id, amount: 0, weak: false, resisted: false, ...(parts && parts.length > 1 ? { parts } : {}) }); };
  if (base <= 0) return nothing();
  const { amount: dealt, weak, resisted, parts, spentTool } = attackAmount(s, p, attacker, target, base, ignoreDefenderEffects, wr);
  // A Tool that reduced the damage and says "discard this card" goes once it did (Berries).
  if (spentTool) discardTool(ctx, target, spentTool);
  if (dealt <= 0) return nothing(parts);
  // "If any damage is done to this Pokémon by attacks, flip a coin. If heads, prevent that damage."
  if (!ignoreDefenderEffects && hasMod(s, target, "flipPrevent") && coin(ctx, other(p))) return nothing();
  let amount = dealt;
  // "Has full HP and would be Knocked Out … it is not Knocked Out, and its remaining HP becomes 10."
  const hp = maxHp(s, target);
  const keep = target.damage < hp && target.damage + amount >= hp ? survivor(s, target) : null;
  if (keep && (!keep.flip || coin(ctx, other(p)))) {
    amount = hp - 10 - target.damage;
    if (keep.discard) discardTool(ctx, target, keep.card);
  }
  if (target.damage < hp && target.damage + amount >= hp) target.koByDamage = true;
  target.damage += amount;
  target.lastHit = { turn: s.turn, amount: amount + (target.lastHit?.turn === s.turn ? target.lastHit.amount : 0) };
  ctx.ev.push({ t: "damage", target: target.id, amount, weak, resisted, ...(parts.length > 1 ? { parts } : {}) });
  if (ownerOfMon(s, target) !== other(p)) return;
  const active = s.players[other(p)].active === target;
  if (active) fireTriggers(ctx, "damagedByAttack", target, other(p), { attacker: [attacker.id], damage: [String(amount)] });
  for (const r of retaliation(s, target, amount, active)) {
    attacker.damage += r.counters * 10;
    ctx.ev.push({
      t: "damage", target: attacker.id, amount: r.counters * 10, weak: false, resisted: false,
      source: { card: r.card, from: target.id, ...(r.ability ? { ability: r.ability } : {}) },
    });
    if (r.discard) discardTool(ctx, target, r.card);
  }
}

/** Flip a coin for an effect of player p's card. */
function coin(ctx: Ctx, p: PlayerId): boolean {
  const heads = flipCoin(ctx.s);
  ctx.ev.push({ t: "coin", player: p, heads, reason: "effect" });
  return heads;
}

/** Discard the Tool with this card key attached to `mon`, if it's there (its own rule said so). */
function discardTool(ctx: Ctx, mon: InPlay, key: string): void {
  const uid = toolsOf(mon).find((t) => ctx.s.cards[t].key === key);
  if (uid) moveCards(ctx, [uid], "discard");
}

/** "This attack's damage isn't affected by Weakness / Resistance." */
export interface WrOptions {
  ignoreWeakness?: boolean;
  ignoreResistance?: boolean;
  /** The attack's name, for effects on that attack alone ("during your next turn, its Rollout does 60 more damage"). */
  attack?: string;
}

/** The damage an attack doing `base` deals to `target` (pure: used by the attack and by its preview). */
export function attackAmount(
  s: GameState, p: PlayerId, attacker: InPlay, target: InPlay, base: number, ignoreDefenderEffects: boolean, wr: WrOptions = {},
): { amount: number; weak: boolean; resisted: boolean; parts: DamagePart[]; /** Card key of a Tool that reduced it and is then discarded. */ spentTool?: string } {
  const isActive = s.players[other(p)].active === target;
  // Tera rule: "As long as this Pokémon is on your Bench, prevent all damage done to it by attacks (both yours and your opponent's)."
  if (onBench(s, target) && topCard(s, target).tags?.includes("Tera")) return { amount: 0, weak: false, resisted: false, parts: [{ k: "base", n: base }, { k: "minus", n: base, card: topCard(s, target).key }] };
  let amount = base;
  let weak = false;
  let resisted = false;
  let spentTool: string | undefined;
  const pierce = isActive ? piercing(s, attacker) : null;
  const ignore = ignoreDefenderEffects || !!pierce?.effects;
  const parts: DamagePart[] = [{ k: "base", n: base }];
  if (isActive) {
    for (const b of attackerBonus(s, p, attacker, target, wr.attack)) {
      if (b.k === "plus") amount += b.n;
      if (b.k === "minus") amount -= b.n;
      parts.push(b);
    }
    amount = Math.max(0, amount);
    const types = typesOf(s, attacker);
    if (!wr.ignoreWeakness && weaknessesOf(s, target, p).some((t) => types.includes(t))) {
      const times = weaknessTimes(s);
      amount *= times;
      weak = true;
      parts.push({ k: "weak", ...(times !== 2 ? { times } : {}) });
    }
    const r = wr.ignoreResistance || pierce?.resistance ? undefined : topCard(s, target).resistances.find((x) => types.includes(x.type));
    if (r) {
      const n = Math.abs(parseInt(r.value, 10) || 30);
      amount -= n;
      resisted = true;
      parts.push({ k: "resist", n });
    }
  } else if (ownerOfMon(s, target) !== p) {
    for (const b of benchBonus(s, attacker)) {
      if (b.k === "plus") amount += b.n;
      parts.push(b);
    }
  }
  for (const v of vulnerability(s, target)) {
    amount += v.amount;
    parts.push({ k: "plus", n: v.amount, card: v.card });
  }
  if (!ignore) {
    for (const { discard, atLeast, ...m } of defenderReduction(s, target, attacker)) {
      if (atLeast !== undefined && amount < atLeast) continue;
      amount -= m.n;
      parts.push(m);
      if (discard && toolsOf(target).some((t) => s.cards[t].key === m.card)) spentTool = m.card;
    }
    const shields = damageShields(s, target, attacker);
    for (const sh of shields) {
      if (!sh.amount) continue; // undefined = prevent all (below); 0 = effects only
      amount -= sh.amount;
      parts.push({ k: "minus", n: sh.amount, card: sh.card });
    }
    const prevent = shields.find((sh) => sh.amount === undefined && (sh.upTo === undefined || amount <= sh.upTo));
    if (prevent && amount > 0) {
      parts.push({ k: "minus", n: amount, card: prevent.card });
      amount = 0;
    }
  }
  return { amount: Math.max(0, amount), weak, resisted, parts, ...(spentTool ? { spentTool } : {}) };
}

export interface AttackPreview {
  /** Damage to the opponent's Active after bonuses, Weakness, Resistance and its reductions. */
  damage: number;
  /** The attack's own amount before any of that ("normal" damage). */
  base: number;
  /** Part of it depends on a choice or coin flips: at least this much. */
  more: boolean;
  /** The defender flips a coin against it ("if heads, prevent that damage"): what's left of the damage on heads. */
  flip?: number;
}

/**
 * What each attack of `mon` would do to the opponent's Active right now, or
 * null when it can't be known ahead (it depends on what you discard, a
 * number you pick, or it hits a Benched Pokémon).
 */
export function previewAttacks(s: GameState, p: PlayerId, mon: InPlay): (AttackPreview | null)[] {
  return attacksOf(s, mon).map(({ steps, data, index }) => previewSteps(s, p, mon, steps, index, data.name));
}

/**
 * What an attack's steps would do to the opponent's Active if `mon` used them with its attack `index` (they may
 * be another Pokémon's, borrowed).
 */
export function previewSteps(s: GameState, p: PlayerId, mon: InPlay, steps: Step[], index: number, attack?: string): AttackPreview | null {
  const target = s.players[other(p)].active;
  if (!target) return null;
  const at = steps.findIndex((x) => x.op === "mainDamage");
  const step = steps[at];
  if (!step || step.op !== "mainDamage" || step.target) return null;
  const before = steps.slice(0, at);
  const known: Record<string, InPlay> = {};
  for (const x of before) {
    if (x.op !== "select" || !("pokemon" in x.from) || x.from.filter) continue;
    if (x.from.pokemon === "this") known[x.as] = mon;
    else if (x.from.pokemon === "oppActive") known[x.as] = target;
  }
  const env = { s, self: p, thisId: mon.id, attackIndex: index, known };
  const base = peekAmount(env, step.amount);
  if (!base) return null;
  if (before.some((x) => doesNothing(env, mon, x, before))) return { damage: 0, base: base.n, more: false };
  // Energy attached to this Pokémon first (Gorebyss) can only add to it.
  const more = base.more || before.some((x) => x.op === "attach" && x.to === "this");
  const { amount } = attackAmount(s, p, mon, target, base.n, !!step.ignoreDefenderEffects, { ...step, attack });
  if (base.n <= 0 || amount <= 0) return { damage: 0, base: base.n, more };
  // What the defender does once the damage is known, as in dealAttackDamage.
  const hp = maxHp(s, target);
  const keep = target.damage < hp && target.damage + amount >= hp ? survivor(s, target) : null;
  const kept = hp - 10 - target.damage;
  const damage = keep && !keep.flip ? kept : amount;
  const flip = !step.ignoreDefenderEffects && hasMod(s, target, "flipPrevent") ? 0 : keep?.flip ? kept : undefined;
  return { damage, base: base.n, more, ...(flip !== undefined ? { flip } : {}) };
}

/** Is `step` an "If …, this attack does nothing" that already holds? One that hangs on a choice still to come doesn't count. */
function doesNothing(env: Env, mon: InPlay, step: Step, before: Step[]): boolean {
  if (step.op !== "if" || step.then[0]?.op !== "stop") return false;
  const { cond } = step;
  // "Discard all Pokémon Tools from this Pokémon. If you can't …" (Melmetal).
  if ("not" in cond && "varNotEmpty" in cond.not) {
    const v = cond.not.varNotEmpty;
    return !toolsOf(mon).length && before.some((x) => x.op === "discardTools" && x.from === "this" && x.as === v);
  }
  return !hangsOnChoice(cond) && evalCond(env, cond);
}

export function attack(ctx: Ctx, p: PlayerId, index: number): void {
  const s = ctx.s;
  const why = canAttack(s, p, index);
  assert(!why, why ?? "");
  const attacker = s.players[p].active!;
  const opt = attacksOf(s, attacker).find((a) => a.index === index)!;
  const atk = opt.data;
  ctx.ev.push({ t: "attack", player: p, pokemon: attacker.id, index, name: atk.name });

  // "The Defending Pokémon must flip a coin to attack; if tails, that attack doesn't happen."
  if (s.flags.attackAgain !== undefined) {
    delete s.flags.attackAgain;
    s.flags.attackedAgain = true;
  }
  for (let i = flipsToAttack(s, attacker); i > 0; i--) {
    if (!coin(ctx, p)) {
      finishTurn(ctx, p);
      return;
    }
  }
  if (attacker.conditions.includes("Confused")) {
    const heads = flipCoin(s);
    ctx.ev.push({ t: "coin", player: p, heads, reason: "confusion" });
    if (!heads) {
      const hurt = 10 * (attacker.conditionCounters?.Confused ?? 3);
      attacker.damage += hurt;
      ctx.ev.push({ t: "damage", target: attacker.id, amount: hurt, weak: false, resisted: false, confusion: true });
      finishTurn(ctx, p);
      return;
    }
  }
  const steps = opt.steps;
  s.attackLog = [...(s.attackLog ?? []).filter((x) => x.turn >= s.turn - 2), { turn: s.turn, player: p, mon: attacker.id, key: topCard(s, attacker).key, name: atk.name }];
  pushFrame(ctx, {
    player: p, kind: "attack", source: attacker.stack[attacker.stack.length - 1], thisId: attacker.id,
    steps, vars: { __attack: [String(index)], __attackName: [atk.name] },
  });
  // runFrames (from drain) resolves the steps, then finishTurn.
}

/**
 * "This Pokémon may use an attack it has twice": after the first one, Knock Outs, Prizes and the new Active
 * come first, then the player may use that attack again or end their turn. False: the turn ends as usual.
 */
export function attackAgain(ctx: Ctx, p: PlayerId, attacker: InPlay | undefined, index: number): boolean {
  const s = ctx.s;
  if (!attacker || s.flags.attackedAgain || s.players[p].active !== attacker || !hasMod(s, attacker, "attackTwice")) return false;
  if (index >= topCard(s, attacker).attacks.length) return false; // a Tool's attack isn't one it has
  resolveKnockOuts(ctx, p);
  if (s.phase !== "playing") return true;
  s.flags.attackAgain = index;
  s.continuation = "attackAgain";
  return true;
}

/** Between the two attacks: promote where needed, then the turn goes on if the attack can be used again. */
export function continueAttacking(ctx: Ctx): void {
  const s = ctx.s;
  const open = ([0, 1] as PlayerId[]).filter((q) => !s.players[q].active && s.players[q].bench.length);
  if (open.length) {
    for (const q of open) pushPrompt(ctx, { kind: "promote", player: q });
    s.continuation = "attackAgain";
    return;
  }
  const index = s.flags.attackAgain;
  if (index !== undefined && !canAttack(s, s.current, index) && hasMod(s, s.players[s.current].active!, "attackTwice")) return;
  delete s.flags.attackAgain;
  finishTurn(ctx, s.current, true);
}

/**
 * Move every Knocked Out Pokémon to the discard pile and award Prize cards; then check win conditions.
 * `attackBy`: the player whose attack just ended — their opponent's Pokémon whose HP ran out from its damage
 * were "Knocked Out by damage from an attack" (damage counters it placed don't count as damage).
 * `checkup`: between turns, so not "during" either player's turn.
 */
export function resolveKnockOuts(ctx: Ctx, attackBy?: PlayerId, checkup = false): void {
  const s = ctx.s;
  // Read before anything leaves play: Pokémon Knocked Out together still see each other go.
  const coinPrize = ([0, 1] as PlayerId[]).map((p) => anyHasMod(s, "koCoinPrize", p));
  if (attackBy !== undefined) {
    const hurt = other(attackBy);
    for (const mon of inPlay(s.players[hurt])) {
      if (mon.koByDamage && mon.damage >= maxHp(s, mon)) fireAll(ctx, "allyKnockedOut", hurt, { mon: [mon.id], attached: [...mon.energy] });
    }
  }
  for (const p of [0, 1] as PlayerId[]) {
    const pl = s.players[p];
    for (const mon of inPlay(pl)) {
      const top = topCard(s, mon);
      if (mon.damage < maxHp(s, mon)) continue;
      const byDamage = attackBy === other(p) && !!mon.koByDamage;
      if (byDamage) {
        const attacker = s.players[other(p)].active;
        fireTriggers(ctx, "knockedOut", mon, p, { ...(attacker ? { attacker: [attacker.id] } : {}), attached: [...mon.energy], stack: [...mon.stack] });
      }
      const by = s.players[other(p)].active;
      // Read while it's still in play: its Tool and Energy can change how many Prize cards it's worth.
      const none = hasMod(s, mon, "noPrizes");
      const prizes = none ? 0
        : (byDamage ? prizesFor(s, mon, prizeValue(top), true, by) : prizeValue(top)) + bonusPrizes(s, other(p), mon, byDamage, by)
          // Togekiss's Wonder Kiss: "when your opponent's Active Pokémon is Knocked Out, flip a coin".
          + (pl.active === mon && coinPrize[other(p)] && coin(ctx, other(p)) ? 1 : 0);
      if (!checkup) {
        s.koTurn[p] = s.turn;
        s.kos = [...(s.kos ?? []).filter((k) => k.turn >= s.turn - 1), { turn: s.turn, player: p, key: top.key, byAttack: byDamage }];
      }
      if (byDamage) (s.koByAttackTurn ??= [-1, -1])[p] = s.turn;
      pl.discard.push(...cardsOf(mon));
      if (pl.active === mon) pl.active = null;
      else pl.bench = pl.bench.filter((b) => b !== mon);
      ctx.ev.push({ t: "ko", player: p, pokemon: mon.id });
      owePrizes(ctx, other(p), prizes, checkup);
    }
  }
  checkWin(ctx);
}

/**
 * The taker picks their Prize cards face down; merges with a prize prompt still open.
 * When they're owed every Prize they have left there's nothing to pick: they take them all.
 */
function owePrizes(ctx: Ctx, taker: PlayerId, n: number, checkup = false): void {
  const s = ctx.s;
  const pl = s.players[taker];
  if (!pl.prizes.length || n <= 0) return;
  // "Each Prize card your opponent took during their last turn": Pokémon Checkup isn't during a turn.
  if (!checkup) s.prizeLog = [...(s.prizeLog ?? []).filter((x) => x.turn >= s.turn - 2), { turn: s.turn, player: taker, count: Math.min(n, pl.prizes.length) }];
  const open = ctx.s.pending.find((x) => x.kind === "takePrize" && x.player === taker);
  const owed = n + (open && open.kind === "takePrize" ? open.count : 0);
  if (owed >= pl.prizes.length) {
    if (open) ctx.s.pending = ctx.s.pending.filter((x) => x !== open);
    grantPrizes(ctx, taker, prizeSlots(pl));
  } else if (open && open.kind === "takePrize") open.count += n;
  else pushPrompt(ctx, { kind: "takePrize", player: taker, count: n });
}

/** Prize cards taken by an effect, not for a Knock Out ("Take a Prize card"). */
export function takeMorePrizes(ctx: Ctx, takers: PlayerId[], n: number): void {
  for (const p of takers) owePrizes(ctx, p, n);
  checkWin(ctx);
}

/** Slots (0-5) that still hold a Prize card, in the same order as `prizes`. */
export function prizeSlots(pl: { prizes: string[]; prizeHoles?: number[] }): number[] {
  const holes = new Set(pl.prizeHoles ?? []);
  const out: number[] = [];
  for (let i = 0; out.length < pl.prizes.length && i < 64; i++) if (!holes.has(i)) out.push(i);
  return out;
}

export function takePrize(ctx: Ctx, p: PlayerId, slots: number[], owed: number): void {
  const pl = ctx.s.players[p];
  const open = prizeSlots(pl);
  const need = Math.min(owed, pl.prizes.length);
  assert(slots.length === need, `Pilih ${need} kartu Hadiah`);
  assert(new Set(slots).size === slots.length && slots.every((x) => open.includes(x)), "Pilih kartu Hadiah yang masih ada");
  grantPrizes(ctx, p, slots);
  checkWin(ctx);
}

/** Prize cards from these (closed) slots go to the hand. */
function grantPrizes(ctx: Ctx, p: PlayerId, slots: number[]): void {
  const pl = ctx.s.players[p];
  const open = prizeSlots(pl);
  const idx = slots.map((x) => open.indexOf(x));
  const cards = idx.map((i) => pl.prizes[i]);
  pl.prizes = pl.prizes.filter((_, i) => !idx.includes(i));
  pl.prizeHoles = [...(pl.prizeHoles ?? []), ...slots];
  pl.hand.push(...cards);
  const faceUp = cards.filter((u) => pl.prizesUp?.includes(u));
  if (faceUp.length) pl.prizesUp = pl.prizesUp!.filter((u) => !faceUp.includes(u));
  ctx.ev.push({ t: "prizeTaken", player: p, count: cards.length, slots, cards, keys: cards.map((u) => ctx.s.cards[u].key), ...(faceUp.length ? { faceUp } : {}) });
}

/**
 * A player wins by taking their last Prize card or when their opponent has no Pokémon left in play. When both do at
 * once, whoever met more of those conditions wins; as many each is a tie (tournaments then play a tiebreaker game).
 */
function checkWin(ctx: Ctx): void {
  const s = ctx.s;
  if (s.phase !== "playing") return;
  const [a, b] = ([0, 1] as PlayerId[]).map((p) => [
    ...(s.players[p].prizes.length === 0 ? ["prizes" as const] : []),
    ...(inPlay(s.players[other(p)]).length === 0 ? ["noPokemon" as const] : []),
  ]);
  if (!a.length && !b.length) return;
  endGame(ctx, a.length === b.length ? "draw" : a.length > b.length ? 0 : 1, (a.length >= b.length ? a : b)[0]);
}

const onBench = (s: GameState, mon: InPlay) => s.players.some((pl) => pl.bench.includes(mon));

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
    for (const c of mon.conditions.filter((x) => immuneTo(s, mon, x))) drop(c); // immunity gained after the condition
    if (mon.conditions.includes("Poisoned")) {
      const hurt = 10 * poisonCounters(s, mon);
      mon.damage += hurt;
      ctx.ev.push({ t: "damage", target: mon.id, amount: hurt, weak: false, resisted: false });
    }
    if (mon.conditions.includes("Burned")) {
      const hurt = 10 * (mon.conditionCounters?.Burned ?? 2);
      mon.damage += hurt;
      ctx.ev.push({ t: "damage", target: mon.id, amount: hurt, weak: false, resisted: false });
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
  for (const p of [endingPlayer, other(endingPlayer)]) fireAll(ctx, "checkup", p);
}

/**
 * End of turn (after an attack or "end turn"): KOs → Checkup → KOs → Prizes
 * → each player without an Active promotes one (prompts) → next turn.
 * `attacked`: the turn ended with this player's attack (its Knock Outs fire
 * "knockedOut" triggers, which resolve before Checkup).
 */
export function finishTurn(ctx: Ctx, p: PlayerId, attacked = false): void {
  const s = ctx.s;
  // "At the end of your turn": the turn player's Abilities and Tools (TM discards, Powerglass).
  if (s.phase === "playing") {
    fireAll(ctx, "endOfTurn", p);
    runLater(ctx, "endOfTurn"); // "At the end of your opponent's next turn, …"
    // Ignition Energy: "discard it at the end of your turn".
    moveCards(ctx, inPlay(s.players[p]).flatMap((m) => m.energy).filter((e) => scriptOf(s.cards[e].key)?.energy?.discardAtEndOfTurn), "discard");
  }
  resolveKnockOuts(ctx, attacked ? p : undefined);
  if (s.phase !== "playing") return;
  if (s.frames.length) {
    s.continuation = "checkup"; // triggered effects first; drain() comes back here
    return;
  }
  betweenTurns(ctx);
}

/** Pokémon Checkup and what follows it, for the turn player's turn that just ended. */
export function betweenTurns(ctx: Ctx): void {
  const s = ctx.s;
  const p = s.current;
  ctx.ev.push({ t: "turnEnd", player: p });
  checkup(ctx, p);
  resolveKnockOuts(ctx, undefined, true);
  if (s.phase !== "playing") return;
  // Promotion waits until the Prize cards are taken: the last one ends the game,
  // and then there's nothing to promote. A continuation only runs once no prompt is open.
  s.continuation = "promote";
}

/** After Prizes: each player without an Active picks one from the Bench, then the next turn starts. */
export function askPromotions(ctx: Ctx): void {
  const s = ctx.s;
  const p = s.current;
  // Opponent of the turn player chooses first, matching the physical game's flow.
  for (const q of [other(p), p]) {
    if (!s.players[q].active && s.players[q].bench.length) pushPrompt(ctx, { kind: "promote", player: q });
  }
  s.continuation = "nextTurn";
}

export function promote(ctx: Ctx, p: PlayerId, benchIndex: number): void {
  const pl = ctx.s.players[p];
  assert(!pl.active, "Kamu sudah punya Pokémon di Arena");
  const mon = pl.bench[benchIndex];
  assert(mon, "Pilih Pokémon di Bangku");
  pl.bench.splice(benchIndex, 1);
  pl.active = mon;
  mon.movedToActiveTurn = ctx.s.turn;
  ctx.ev.push({ t: "promote", player: p, pokemon: mon.id });
  movedIn(ctx, p, mon, null);
}

