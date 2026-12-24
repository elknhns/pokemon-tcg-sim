/**
 * Main-phase actions of the turn player. Every function validates with
 * RuleError (→ { ok:false }) before mutating anything.
 */

import type { CardData } from "@/data/card-data";
import { card, isBasicPokemon, isEnergy, isFossil, isPokemon } from "./catalog";
import { finishTurn } from "./combat";
import {
  assert, cardOf, cardsOf, draw, endGame, findInPlay, inPlay, leaveActiveEffects, newFlags, newInPlay, pushPrompt, removeFromHand, toolsOf, topCard, type Ctx,
} from "./core";
import { optionsFor, pushFrame, putTool, stadiumOnBench } from "./effects/interpreter";
import { missingRequiredChoice } from "./effects/playability";
import { abilityDefs, anyHasMod, attachedProvides, benchLimit, cantRetreatReason, energyBlockedReason, evalCond, evolvesOnto, hasMod, immuneTo, isFossilMon, itemLockReason, keptConditions, matchCard, matchMon, playLockReason, retreatCost, scriptOf, stadiumCards, stadiumOf, suppressedBy, toolLimit } from "./effects/query";
import { energyFromHand, fireAll, fireTriggers, movedIn } from "./effects/triggers";
import type { AbilityDef, Step } from "./effects/types";
import { flipCoin } from "./rng";
import { other, type GameState, type InPlay, type PlayerId } from "./types";

/** Turn index of the player whose turn it is: 1 on their first turn. */
export const playerTurnNumber = (turn: number) => Math.ceil(turn / 2);

/** Remember the card played from hand this turn, by English name ("if you played Cynthia from your hand during this turn"). */
const played = (s: GameState, uid: string) => {
  (s.flags.played ??= []).push(cardOf(s, uid).nameEn);
  (s.flags.playedKeys ??= []).push(s.cards[uid].key);
};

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

/**
 * Quaking Fist: "whenever they try to use a Trainer card from their hand, they flip a coin. If tails, they discard
 * that Trainer card instead of using it." True when it was discarded. It doesn't count as played.
 */
function trainerFailed(ctx: Ctx, p: PlayerId, uid: string): boolean {
  const s = ctx.s;
  if (!s.effects.some((e) => e.kind === "trainerFlip" && e.player === p && e.turn === s.turn)) return false;
  const heads = flipCoin(s);
  ctx.ev.push({ t: "coin", player: p, heads, reason: "effect" });
  if (heads) return false;
  for (const u of [uid, otherHalf(s, p, uid)]) {
    if (!u) continue;
    removeFromHand(s.players[p], u);
    s.players[p].discard.push(u);
  }
  ctx.ev.push({ t: "trainerFailed", player: p, card: uid, key: s.cards[uid].key });
  return true;
}

/** Put a Basic Pokémon from the hand onto the Bench, or an Antique Fossil: an Item played as one. */
export function playBasic(ctx: Ctx, p: PlayerId, uid: string): void {
  const s = ctx.s;
  const pl = s.players[p];
  assert(pl.hand.includes(uid), "Kartu itu tidak ada di tanganmu");
  const fossil = isFossil(cardOf(s, uid));
  assert(fossil || isBasicPokemon(cardOf(s, uid)), "Hanya Pokémon Dasar yang bisa ditaruh di Bangku");
  assert(pl.bench.length < benchLimit(s, p), "Bangku-mu sudah penuh");
  const lock = playLockReason(s, p, uid);
  assert(!lock, lock ?? "");
  const items = fossil ? itemLockReason(s, p, false) : null;
  assert(!items, items ?? "");
  if (fossil && trainerFailed(ctx, p, uid)) return;
  removeFromHand(pl, uid);
  const mon = newInPlay(s, uid);
  pl.bench.push(mon);
  played(s, uid);
  ctx.ev.push({ t: "playBasic", player: p, card: uid });
  stadiumOnBench(ctx, p, mon);
  // "When you play this Pokémon from your hand onto your Bench, you may use this Ability."
  for (const def of abilityDefs(s, mon)) {
    if (def.kind !== "onBench" || abilityBlocked(s, p, mon, def)) continue;
    pushFrame(ctx, {
      player: p, kind: "ability", source: uid, thisId: mon.id,
      steps: [{ op: "confirm", label: `Use ${def.name}?`, use: def.name }, { op: "markUsed", keys: usageKeys(mon, def), announce: def.name }, ...(def.steps ?? [])],
    });
  }
}

/** Why this Antique Fossil can't be discarded from play, or null ("at any time during your turn, you may discard this card"). */
export function fossilDiscardBlocked(s: GameState, p: PlayerId, mon: InPlay | undefined): string | null {
  if (!mon || !isFossilMon(s, mon)) return "Pilih Fosil di arena-mu";
  // It would lose the game on the spot; nobody means to (and conceding is there for that).
  if (inPlay(s.players[p]).length < 2) return "Fosil ini satu-satunya Pokémon-mu di arena";
  return null;
}

/** The fossil and everything attached to it go to the discard pile: not a Knock Out, so no Prize cards. */
export function discardFossil(ctx: Ctx, p: PlayerId, monId: string): void {
  const s = ctx.s;
  const pl = s.players[p];
  const mon = findInPlay(s, p, monId);
  const why = fossilDiscardBlocked(s, p, mon);
  assert(!why, why ?? "");
  const cards = cardsOf(mon!);
  const active = pl.active === mon;
  if (active) pl.active = null;
  else pl.bench = pl.bench.filter((b) => b !== mon);
  leaveActiveEffects(s, monId);
  pl.discard.push(...cards);
  ctx.ev.push({ t: "move", player: p, cards, keys: cards.map((u) => s.cards[u].key), from: "inPlay", to: "discard" });
  if (active) pushPrompt(ctx, { kind: "promote", player: p });
}

export function attachEnergy(ctx: Ctx, p: PlayerId, uid: string, targetId: string): void {
  const s = ctx.s;
  const pl = s.players[p];
  assert(!s.flags.energyAttached, "Kamu sudah memasang Energi giliran ini");
  assert(pl.hand.includes(uid), "Kartu itu tidak ada di tanganmu");
  assert(isEnergy(cardOf(s, uid)), "Kartu itu bukan Energi");
  const target = findInPlay(s, p, targetId);
  assert(target, "Pilih salah satu Pokémon-mu");
  const no = energyBlockedReason(s, uid, target);
  assert(!no, no ?? "");
  removeFromHand(pl, uid);
  target.energy.push(uid);
  s.flags.energyAttached = true;
  ctx.ev.push({ t: "attach", player: p, card: uid, target: targetId });
  // A Special Energy that makes its Pokémon immune ("recovers from all Special Conditions"): at once.
  dropImmune(ctx, target);
  energyFromHand(ctx, p, uid, target);
}

export function canEvolve(ctx: Ctx | { s: Ctx["s"] }, p: PlayerId, uid: string, target: InPlay): boolean {
  const s = ctx.s;
  const evo = cardOf(s, uid);
  if (!isPokemon(evo) || evo.stage === "Basic") return false;
  if (!evolvesOnto(s, evo, target) || target.noEvolveTurn === s.turn || playLockReason(s, p, uid, true)) return false;
  if (hasMod(s, target, "evolveEarly")) return true; // "can evolve during your first turn or the turn you play it"
  if (playerTurnNumber(s.turn) <= 1) return false; // no evolving on your first turn
  // Forest of Vitality: matching Pokémon may evolve during the turn they were played.
  const st = stadiumOf(s);
  const same = st ? scriptOf(st.key)?.stadium?.evolveSameTurn : undefined;
  const sameTurnOk = !!same && matchCard(s, uid, same) && matchMon(s, target, same);
  return sameTurnOk || (target.enteredTurn < s.turn && target.evolvedTurn < s.turn);
}

export function evolve(ctx: Ctx, p: PlayerId, uid: string, targetId: string): void {
  const s = ctx.s;
  const pl = s.players[p];
  assert(pl.hand.includes(uid), "Kartu itu tidak ada di tanganmu");
  const target = findInPlay(s, p, targetId);
  assert(target, "Pilih salah satu Pokémon-mu");
  assert(canEvolve(ctx, p, uid, target), "Pokémon itu tidak bisa berevolusi menjadi kartu ini sekarang");
  removeFromHand(pl, uid);
  target.stack.push(uid);
  target.evolvedTurn = s.turn;
  target.conditions = keptConditions(s, target); // evolving removes Special Conditions
  leaveActiveEffects(s, target.id);
  played(s, uid);
  ctx.ev.push({ t: "evolve", player: p, card: uid, target: targetId });
  fireTriggers(ctx, "evolvedInto", target, p);
  fireAll(ctx, "oppEvolved", other(p), { mon: [target.id] });
}

export function retreat(ctx: Ctx, p: PlayerId, benchIndex: number, energy: string[]): void {
  const s = ctx.s;
  const pl = s.players[p];
  const active = pl.active;
  assert(active, "Kamu tidak punya Pokémon di Arena");
  assert(!s.flags.retreated, "Kamu sudah Mundur giliran ini");
  assert(!active.conditions.some((c) => c === "Asleep" || c === "Paralyzed"), "Pokémon yang Tertidur atau Lumpuh tidak bisa Mundur");
  const stuck = cantRetreatReason(s, active);
  assert(!stuck, stuck ?? "");
  const to = pl.bench[benchIndex];
  assert(to, "Pilih Pokémon di Bangku untuk maju ke Arena");
  const cost = retreatCost(s, p, active);
  assert(new Set(energy).size === energy.length, "Energi yang sama dipilih dua kali");
  assert(energy.every((e) => active.energy.includes(e)), "Buang Energi yang terpasang pada Pokémon yang Mundur");
  // Paid in units (a doubled Energy pays for two), with no card more than needed.
  const paid = (uids: string[]) => attachedProvides(s, active, uids).length;
  assert(paid(energy) >= cost && energy.every((e) => paid(energy.filter((x) => x !== e)) < cost), `Biaya Mundur ${cost} Energi`);

  // Goodra's Slimy Sliding: tails, and nothing happens, but the turn's retreat is used.
  if (anyHasMod(s, "retreatFlip", other(p))) {
    const heads = flipCoin(s);
    ctx.ev.push({ t: "coin", player: p, heads, reason: "effect" });
    if (!heads) {
      s.flags.retreated = true;
      ctx.ev.push({ t: "retreatFailed", player: p, pokemon: active.id });
      return;
    }
  }
  active.energy = active.energy.filter((e) => !energy.includes(e));
  pl.discard.push(...energy);
  active.conditions = []; // moving to the Bench removes Special Conditions
  leaveActiveEffects(s, active.id);
  pl.bench[benchIndex] = active;
  pl.active = to;
  to.movedToActiveTurn = s.turn;
  s.flags.retreated = true;
  ctx.ev.push({ t: "retreat", player: p, from: active.id, to: to.id, discarded: energy });
  movedIn(ctx, p, to, active);
}

export function endTurn(ctx: Ctx, p: PlayerId): void {
  finishTurn(ctx, p);
}

// ------------------------------------------------------------- Trainers

/** Why player p can't play this Item/Supporter now, or null if they can. */
export function trainerBlocked(s: GameState, p: PlayerId, uid: string): string | null {
  if (!s.players[p].hand.includes(uid)) return "Kartu itu tidak ada di tanganmu";
  const c = cardOf(s, uid);
  const no = playLockReason(s, p, uid);
  if (no) return no;
  if (c.category === "Trainer" && c.trainerType === "Stadium") return stadiumBlocked(s, p, uid);
  if (c.category !== "Trainer" || (c.trainerType !== "Item" && c.trainerType !== "Supporter")) return "Kartu itu bukan Barang, Supporter, atau Stadion";
  if (c.trainerType === "Item") {
    const lock = itemLockReason(s, p, false);
    if (lock) return lock;
  } else {
    if (s.flags.supporterPlayed) return "Kamu sudah memainkan Supporter giliran ini";
  }
  const script = scriptOf(c.key)?.trainer;
  if (c.trainerType === "Supporter" && s.turn === 1 && !script?.firstTurnOk) return "Pemain yang jalan duluan tidak bisa memainkan Supporter di giliran pertamanya";
  if (!script) return `${c.nameId} belum didukung`;
  if (script.cond && !evalCond({ s, self: p, thisId: null, source: uid }, script.cond)) return `${c.nameId} belum bisa dipakai sekarang`;
  // General rule: not when a choice the card requires has nothing to pick.
  if (missingRequiredChoice(s, p, script.steps, uid)) return `${c.nameId} belum bisa dipakai sekarang`;
  return null;
}

export function playTrainer(ctx: Ctx, p: PlayerId, uid: string): void {
  const s = ctx.s;
  const why = trainerBlocked(s, p, uid);
  assert(!why, why ?? "");
  const c = cardOf(s, uid);
  const pl = s.players[p];
  if (trainerFailed(ctx, p, uid)) return;
  if (c.category === "Trainer" && c.trainerType === "Stadium") {
    playStadium(ctx, p, uid);
    return;
  }
  played(s, uid);
  removeFromHand(pl, uid);
  pl.discard.push(uid); // resolves from the discard pile side of the table; it can't affect itself
  if (c.category === "Trainer" && c.trainerType === "Supporter") s.flags.supporterPlayed = true;
  ctx.ev.push({ t: "playTrainer", player: p, card: uid, key: c.key });
  pushFrame(ctx, { player: p, kind: "trainer", source: uid, thisId: null, steps: scriptOf(c.key)!.trainer!.steps });
}

// -------------------------------------------------------------- Stadiums

const halfOf = (s: GameState, uid: string) => {
  const c = cardOf(s, uid);
  return c.category === "Trainer" ? c.half : undefined;
};

/** For half of a two-card Stadium in the hand: a card there that's its other half. */
function otherHalf(s: GameState, p: PlayerId, uid: string): string | undefined {
  const half = halfOf(s, uid);
  return half && s.players[p].hand.find((u) => cardOf(s, u).nameEn === cardOf(s, uid).nameEn && halfOf(s, u) && halfOf(s, u) !== half);
}

/** One Stadium per turn, not one with the same name as the Stadium in play. Item lock doesn't stop it. */
function stadiumBlocked(s: GameState, p: PlayerId, uid: string): string | null {
  const c = cardOf(s, uid);
  const st = stadiumOf(s);
  const over = scriptOf(c.key)?.stadium?.over;
  if (over && (!st || card(st.key).nameEn !== over)) return `${c.nameId} hanya bisa menggantikan Stadion tertentu di arena (baca teks kartunya)`;
  if (s.flags.stadiumPlayed && !over) return "Kamu sudah memainkan Stadion giliran ini";
  if (st && card(st.key).nameEn === c.nameEn) return "Stadion dengan nama yang sama sudah ada di arena";
  if (!scriptOf(c.key)?.stadium) return `${c.nameId} belum didukung`;
  if (halfOf(s, uid) && !otherHalf(s, p, uid)) return `${c.nameId} harus dimainkan sepasang: belahan satunya belum ada di tanganmu`;
  return null;
}

/** The new Stadium goes into play; the one it replaces goes to its owner's discard pile. */
function playStadium(ctx: Ctx, p: PlayerId, uid: string): void {
  const s = ctx.s;
  const pair = otherHalf(s, p, uid);
  if (pair && halfOf(s, uid) === "right") return playStadium(ctx, p, pair); // from the left half, whichever was picked
  played(s, uid);
  removeFromHand(s.players[p], uid);
  if (pair) removeFromHand(s.players[p], pair);
  const old = s.stadium ?? null;
  if (old) s.players[s.cards[old].owner].discard.push(...stadiumCards(s));
  s.stadium = uid;
  s.stadiumHalf = pair ?? null;
  s.flags.stadiumPlayed = true;
  ctx.ev.push({ t: "stadium", player: p, card: uid, key: s.cards[uid].key, ...(old ? { replaced: old } : {}) });
  // A Stadium that makes Pokémon immune (Festival Grounds): they recover at once.
  for (const mon of [...inPlay(s.players[0]), ...inPlay(s.players[1])]) dropImmune(ctx, mon);
}

/** The Special Conditions this Pokémon is now immune to go away. */
function dropImmune(ctx: Ctx, mon: InPlay): void {
  for (const c of mon.conditions.filter((x) => immuneTo(ctx.s, mon, x))) {
    mon.conditions = mon.conditions.filter((x) => x !== c);
    ctx.ev.push({ t: "condition", target: mon.id, condition: c, removed: true });
  }
}

/** Why player p can't use the Stadium's "once during each player's turn" effect now, or null. */
export function stadiumUseBlocked(s: GameState, p: PlayerId): string | null {
  const st = stadiumOf(s);
  if (!st) return "Tidak ada Stadion di arena";
  const act = scriptOf(st.key)?.stadium?.activated;
  const name = card(st.key).nameId;
  if (!act) return `${name} tidak punya efek yang bisa dipakai`;
  if (s.flags.stadiumUsed) return `${name} sudah dipakai giliran ini`;
  if (act.cond && !evalCond({ s, self: p, thisId: null }, act.cond)) return `${name} belum bisa dipakai sekarang`;
  if (missingRequiredChoice(s, p, act.steps, st.uid)) return `${name} belum bisa dipakai sekarang`;
  return null;
}

export function activateStadium(ctx: Ctx, p: PlayerId): void {
  const s = ctx.s;
  const why = stadiumUseBlocked(s, p);
  assert(!why, why ?? "");
  const st = stadiumOf(s)!;
  s.flags.stadiumUsed = true;
  ctx.ev.push({ t: "useStadium", player: p, card: st.uid, key: st.key });
  pushFrame(ctx, { player: p, kind: "stadium", source: st.uid, thisId: null, steps: scriptOf(st.key)!.stadium!.activated!.steps });
}

export function toolBlocked(s: GameState, p: PlayerId, uid: string, target: InPlay | undefined): string | null {
  if (!s.players[p].hand.includes(uid)) return "Kartu itu tidak ada di tanganmu";
  const c = cardOf(s, uid);
  if (c.category !== "Trainer" || c.trainerType !== "Tool") return "Kartu itu bukan Alat Pokémon";
  const lock = itemLockReason(s, p, true) ?? playLockReason(s, p, uid);
  if (lock) return lock;
  if (!target) return "Pilih salah satu Pokémon-mu";
  if (toolsOf(target).length >= toolLimit(s, target)) return "Pokémon itu sudah memasang Alat Pokémon";
  return null;
}

export function attachTool(ctx: Ctx, p: PlayerId, uid: string, targetId: string): void {
  const s = ctx.s;
  const target = findInPlay(s, p, targetId);
  const why = toolBlocked(s, p, uid, target);
  assert(!why, why ?? "");
  if (trainerFailed(ctx, p, uid)) return;
  removeFromHand(s.players[p], uid);
  putTool(target!, uid);
  ctx.ev.push({ t: "attachTool", player: p, card: uid, target: targetId });
}

// ------------------------------------------------------------- Abilities

function usageKeys(mon: InPlay, def: AbilityDef): string[] {
  const keys = def.oncePerTurn === false ? [] : [`${mon.id}:${def.name}`];
  if (def.sharedLimit) keys.push(`limit:${def.sharedLimit}`);
  return keys;
}

/** Once-per-turn limits and the Ability's own condition. */
/** The Ability's official Indonesian name, for messages (falls back to English). */
function abilityName(s: GameState, mon: InPlay, def: AbilityDef): string {
  return topCard(s, mon).abilities.find((a) => a.name === def.name)?.nameId ?? def.name;
}

function abilityBlocked(s: GameState, p: PlayerId, mon: InPlay, def: AbilityDef): string | null {
  const off = suppressedBy(s, mon, "abilities");
  if (off) return `${abilityName(s, mon, def)} tidak berfungsi: Kemampuan dimatikan oleh ${card(off).nameId}`;
  if (usageKeys(mon, def).some((k) => s.flags.abilitiesUsed.includes(k))) return `${abilityName(s, mon, def)} sudah dipakai giliran ini`;
  if (def.cond && !evalCond({ s, self: p, thisId: mon.id }, def.cond)) return `${abilityName(s, mon, def)} belum bisa dipakai sekarang`;
  return null;
}

/** The "from your hand" Ability at `index` of this card, if it is one. */
export function handAbilityDef(c: CardData, index: number): AbilityDef | undefined {
  const name = isPokemon(c) ? c.abilities[index]?.name : undefined;
  return name === undefined ? undefined : scriptOf(c.key)?.abilities?.find((d) => d.name === name && d.kind === "fromHand");
}

/** Why the "from your hand" Ability at `index` of this hand card can't be used now, or null. */
export function handAbilityBlocked(s: GameState, p: PlayerId, uid: string, index: number): string | null {
  const pl = s.players[p];
  if (!pl.hand.includes(uid)) return "Kartu itu tidak ada di tanganmu";
  const c = cardOf(s, uid);
  const data = isPokemon(c) ? c.abilities[index] : undefined;
  const def = handAbilityDef(c, index);
  if (!data || !def) return "Kemampuan itu tidak bisa dipakai dari tangan";
  const name = data.nameId ?? data.name;
  if (!def.discard && pl.bench.length >= benchLimit(s, p)) return "Bangku-mu sudah penuh";
  if (s.flags.abilitiesUsed.includes(`${uid}:${def.name}`)) return `${name} sudah dipakai giliran ini`;
  if (def.cond && !evalCond({ s, self: p, thisId: null, source: uid }, def.cond)) return `${name} belum bisa dipakai sekarang`;
  return null;
}

export function playFromHandAbility(ctx: Ctx, p: PlayerId, uid: string, index: number): void {
  const s = ctx.s;
  const why = handAbilityBlocked(s, p, uid, index);
  assert(!why, why ?? "");
  const c = cardOf(s, uid);
  const def = handAbilityDef(c, index)!;
  const pl = s.players[p];
  s.flags.abilitiesUsed.push(`${uid}:${def.name}`);
  removeFromHand(pl, uid);
  if (def.discard) {
    pl.discard.push(uid);
    ctx.ev.push({ t: "ability", player: p, pokemon: "", name: def.name, key: c.key });
    ctx.ev.push({ t: "move", player: p, cards: [uid], keys: [c.key], from: "hand", to: "discard" });
    if (def.steps?.length) pushFrame(ctx, { player: p, kind: "ability", source: uid, thisId: null, steps: def.steps });
    return;
  }
  const mon = newInPlay(s, uid);
  pl.bench.push(mon);
  ctx.ev.push({ t: "ability", player: p, pokemon: mon.id, name: def.name });
  ctx.ev.push({ t: "playBasic", player: p, card: uid });
  stadiumOnBench(ctx, p, mon);
  if (def.steps?.length) pushFrame(ctx, { player: p, kind: "ability", source: uid, thisId: mon.id, steps: def.steps });
}

/** Why the Ability at `index` on this Pokémon can't be used now, or null. */
export function abilityUseBlocked(s: GameState, p: PlayerId, mon: InPlay | undefined, index: number): string | null {
  if (!mon) return "Pilih salah satu Pokémon-mu";
  const data = topCard(s, mon).abilities[index];
  if (!data) return "Kemampuan itu tidak ada";
  const def = abilityDefs(s, mon).find((d) => d.name === data.name);
  if (!def) return `${data.nameId ?? data.name} belum didukung`;
  if (def.kind !== "activated") return `${data.nameId ?? data.name} tidak bisa dipakai dengan cara ini`;
  const off = abilityBlocked(s, p, mon, def);
  if (off) return off;
  if (anyHasMod(s, "countersStay") && JSON.stringify(def.steps ?? []).includes('"op":"moveCounters"')) return "Penanda kerusakan tidak bisa dipindahkan sekarang";
  // Same rule as for Trainers: a cost or a target it needs, and there is none.
  return missingRequiredChoice(s, p, def.steps ?? [], "", mon.id) ? `${data.nameId ?? data.name} belum bisa dipakai sekarang` : null;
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
