/**
 * Read-only rule queries that card effects can change: filters, conditions,
 * amounts, and continuous modifiers (retreat cost, HP, damage, Item lock).
 * The rules call these instead of reading printed numbers directly.
 */

import type { AttackData, CardData, EnergyType, PokemonData } from "@/data/card-data";
import { allCards, card, energyProvides, isEnergy, isPokemon, printedDamage } from "../catalog";
import { BENCH_SIZE, inPlay, topCard, type Ctx } from "../core";
import { flipCoin } from "../rng";
import { other, type DamagePart, type Frame, type GameState, type InPlay, type PlayerId, type SpecialCondition } from "../types";
import { SCRIPTS } from "./cards";
import type { AbilityDef, Amount, CardScript, CardSource, Cond, Filter, Modifier, PokemonScope, PokemonSource, Step, Who } from "./types";

// ------------------------------------------------------------------ filters

export function matchData(c: CardData, f: Filter): boolean {
  if (f.notKey && c.key === f.notKey) return false;
  if (f.anyOf && !f.anyOf.some((g) => matchData(c, g))) return false;
  if (f.category && c.category !== f.category) return false;
  if (f.name !== undefined && !(typeof f.name === "string" ? [f.name] : f.name).includes(c.nameEn)) return false;
  if (f.nameHas !== undefined && !c.nameEn.includes(f.nameHas)) return false;
  if (f.notName !== undefined && c.nameEn === f.notName) return false;
  if (f.hasAbility !== undefined && (isPokemon(c) && c.abilities.length > 0) !== f.hasAbility) return false;
  if (f.tag !== undefined && !(f.tag === "V" ? POKEMON_V.test(c.nameEn) : c.tags?.includes(f.tag))) return false;
  if (f.notTag !== undefined && (f.notTag === "V" ? POKEMON_V.test(c.nameEn) : c.tags?.includes(f.notTag))) return false;
  if (f.abilityName !== undefined && !(isPokemon(c) && c.abilities.some((a) => a.name === f.abilityName))) return false;
  if (f.selfKOAbility !== undefined && selfKO(c.key) !== f.selfKOAbility) return false;
  if (f.stage || f.type || f.maxHp !== undefined || f.ruleBox !== undefined || f.ex !== undefined || f.mega !== undefined) {
    if (!isPokemon(c)) return false;
    if (f.stage === "Evolution" ? c.stage === "Basic" : f.stage && c.stage !== f.stage) return false;
    if (f.type && !c.types.includes(f.type)) return false;
    if (f.maxHp !== undefined && c.hp > f.maxHp) return false;
    const ex = c.suffix === "ex";
    if (f.ruleBox !== undefined && (ex || c.mega) !== f.ruleBox) return false;
    if (f.ex !== undefined && ex !== f.ex) return false;
    if (f.mega !== undefined && c.mega !== f.mega) return false;
  }
  if (f.trainerType && (c.category !== "Trainer" || c.trainerType !== f.trainerType)) return false;
  if (f.basicEnergy) {
    if (!isEnergy(c) || c.energyType !== "Basic") return false;
    if (typeof f.basicEnergy === "string" && !energyProvides(c).includes(f.basicEnergy)) return false;
  }
  return true;
}

/** Pokémon V, VSTAR, VMAX and V-UNION: the name ends in the suffix (none are in H/I/J, but effects still name them). */
const POKEMON_V = / (V|VSTAR|VMAX|V-UNION)$/;

export const matchCard = (s: GameState, uid: string, f: Filter = {}) => matchData(card(s.cards[uid].key), f);

export function provides(s: GameState, energyUid: string): EnergyType[] {
  const c = card(s.cards[energyUid].key);
  return isEnergy(c) ? energyProvides(c) : ["Colorless"];
}

export function matchMon(s: GameState, mon: InPlay, f: Filter = {}): boolean {
  if (!matchData(topCard(s, mon), { ...f, hasEnergy: undefined, damaged: undefined })) return false;
  if (f.hasEnergy !== undefined) {
    if (f.hasEnergy === false && mon.energy.length) return false;
    if (f.hasEnergy === true && !mon.energy.length) return false;
    if (typeof f.hasEnergy === "string" && !mon.energy.some((e) => provides(s, e).includes(f.hasEnergy as EnergyType))) return false;
  }
  if (f.hasBasicEnergy !== undefined && mon.energy.some((e) => matchCard(s, e, { basicEnergy: true })) !== f.hasBasicEnergy) return false;
  if (f.damaged !== undefined && (mon.damage > 0) !== f.damaged) return false;
  if (f.minEnergy !== undefined && attachedProvides(s, mon).length < f.minEnergy) return false;
  if (f.condition !== undefined && !(f.condition === true ? mon.conditions.length > 0 : mon.conditions.includes(f.condition))) return false;
  if (f.hasTool !== undefined && !!mon.tool !== f.hasTool) return false;
  if (f.evolvedThisTurn !== undefined) {
    if (mon.stack.length < 2 || mon.evolvedTurn !== s.turn) return false;
    if (typeof f.evolvedThisTurn === "string" && card(s.cards[mon.stack[mon.stack.length - 2]].key).nameEn !== f.evolvedThisTurn) return false;
  }
  if (f.counters !== undefined && mon.damage / 10 !== f.counters) return false;
  if (f.remainingHpLte !== undefined && maxHp(s, mon) - mon.damage > f.remainingHpLte) return false;
  if (f.enteredThisTurn !== undefined && (mon.enteredTurn === s.turn) !== f.enteredThisTurn) return false;
  if (f.specialEnergy !== undefined) {
    const sp = mon.energy.filter((e) => { const c = card(s.cards[e].key); return c.category === "Energy" && c.energyType === "Special"; });
    const ok = typeof f.specialEnergy === "string" ? sp.some((e) => card(s.cards[e].key).nameEn === f.specialEnergy) : (sp.length > 0) === f.specialEnergy;
    if (!ok) return false;
  }
  return true;
}

// ------------------------------------------------------------------- scopes

/** Who a relative reference means, seen from `self`. */
export const whoIs = (self: PlayerId, w: Who = "self"): PlayerId => (w === "self" ? self : other(self));

export function monsIn(s: GameState, self: PlayerId, scope: PokemonScope, thisId: string | null): InPlay[] {
  const me = s.players[self];
  const opp = s.players[other(self)];
  switch (scope) {
    case "this": {
      const m = thisId ? findAnywhere(s, thisId) : undefined;
      return m ? [m] : [];
    }
    case "myActive": return me.active ? [me.active] : [];
    case "myBench": return me.bench;
    case "myAll": return inPlay(me);
    case "oppActive": return opp.active ? [opp.active] : [];
    case "oppBench": return opp.bench;
    case "oppAll": return inPlay(opp);
    case "all": return [...inPlay(me), ...inPlay(opp)];
  }
}

export function findAnywhere(s: GameState, id: string): InPlay | undefined {
  return inPlay(s.players[0]).find((m) => m.id === id) ?? inPlay(s.players[1]).find((m) => m.id === id);
}

export function ownerOfMon(s: GameState, mon: InPlay): PlayerId {
  return s.cards[mon.id].owner;
}

// ------------------------------------------------------- abilities & tools

export const scriptOf = (key: string) => SCRIPTS[key];

/** Add scripts beyond the hand-written ones (a pinned card pack, C4). A key that already exists is replaced. */
export function registerScripts(scripts: Record<string, CardScript>): void {
  Object.assign(SCRIPTS, scripts);
}

export function abilityDefs(s: GameState, mon: InPlay): AbilityDef[] {
  return scriptOf(topCard(s, mon).key)?.abilities ?? [];
}

type Sourced = { m: Modifier; card: string; ability?: string };

/** The Stadium in play, if any. */
/** How many Pokémon this player may have on their Bench now (Area Zero Underdepths: 8 with a Tera Pokémon in play). */
export function benchLimit(s: GameState, p: PlayerId): number {
  const st = stadiumOf(s);
  const b = st ? scriptOf(st.key)?.stadium?.benchSize : undefined;
  return b && inPlay(s.players[p]).some((m) => matchMon(s, m, b.while)) ? b.n : BENCH_SIZE;
}

export function stadiumOf(s: GameState): { uid: string; key: string; owner: PlayerId } | null {
  const uid = s.stadium;
  if (!uid) return null;
  return { uid, key: s.cards[uid].key, owner: s.cards[uid].owner };
}

/** Modifiers printed on this Pokémon's Abilities, whether or not they're turned off. */
function rawAbilityMods(s: GameState, mon: InPlay): Sourced[] {
  const key = topCard(s, mon).key;
  return abilityDefs(s, mon).flatMap((a) => (a.modifiers ?? []).map((m) => ({ m, card: key, ability: a.name })));
}

function rawToolMods(s: GameState, mon: InPlay): Sourced[] {
  const t = toolScript(s, mon);
  return (t?.script.modifiers ?? []).map((m) => ({ m, card: t!.key }));
}

/** The attached Tool's script, if it has one and works on this Pokémon (`holder`). Suppression is the caller's. */
export function toolScript(s: GameState, mon: InPlay): { key: string; uid: string; script: NonNullable<CardScript["tool"]> } | null {
  if (!mon.tool) return null;
  const key = s.cards[mon.tool].key;
  const script = scriptOf(key)?.tool;
  if (!script || (script.holder && !matchMon(s, mon, script.holder))) return null;
  return { key, uid: mon.tool, script };
}

/** The attached Tool, when it's working now (has a script, fits the holder, not suppressed). */
export const activeTool = (s: GameState, mon: InPlay) => (suppressedBy(s, mon, "tools") ? null : toolScript(s, mon));

/** One attack this Pokémon can use: its own (printed), then those its Tool grants. `index` is what the attack action names. */
export interface AttackOption { index: number; data: AttackData; steps: Step[]; firstTurn: boolean; cond?: Cond; tool?: string; /** Borrowed from another Pokémon (Memory Helix): that card's key and attack index. */ from?: string; fromIndex?: number }

/** Does this card have an Ability that Knocks Out the Pokémon itself ("If you placed any, this Pokémon is Knocked Out")? */
const selfKO = (key: string) => (scriptOf(key)?.abilities ?? []).some((a) => /"op":"knockOut","target":"this"/.test(JSON.stringify(a)));

/** `n` fewer `type` symbols in `cost` ({C} less for each Prize card taken). */
function lessCost(cost: EnergyType[], type: EnergyType, n: number): EnergyType[] {
  const out = [...cost];
  for (let k = 0; k < n; k++) {
    const i = out.lastIndexOf(type);
    if (i < 0) break;
    out.splice(i, 1);
  }
  return out;
}

/**
 * How many units each Energy attached to `owner`'s Pokémon provides, by filter: the largest `times`
 * among the energyMultiply Abilities in play that work (Meganium's Wild Growth doesn't stack).
 */
export function energyMultipliers(s: GameState, owner: PlayerId): { energy: Filter; times: number }[] {
  const out: { energy: Filter; times: number }[] = [];
  for (const holder of inPlay(s.players[owner])) {
    if (suppressedBy(s, holder, "abilities")) continue;
    for (const { m } of rawAbilityMods(s, holder)) if (m.mod === "energyMultiply") out.push({ energy: m.energy, times: m.times });
  }
  return out;
}

/**
 * The Energy attached to a Pokémon, one entry per unit (the types it provides): a card counts twice while
 * Wild Growth doubles it. "For each Energy attached", "3 or more Energy" and costs count units, not cards.
 */
export function attachedProvides(s: GameState, mon: InPlay, uids: string[] = mon.energy): EnergyType[][] {
  const multi = energyMultipliers(s, ownerOfMon(s, mon));
  return uids.flatMap((uid) => {
    const times = Math.max(1, ...multi.filter((m) => matchCard(s, uid, m.energy)).map((m) => m.times));
    return Array.from({ length: times }, () => provides(s, uid));
  });
}

export function attacksOf(s: GameState, mon: InPlay): AttackOption[] {
  const top = topCard(s, mon);
  const own = top.attacks.map((data, i) => {
    const def = scriptOf(top.key)?.attacks?.[i];
    const env = { s, self: ownerOfMon(s, mon), thisId: mon.id };
    if (def?.altCost && !(def.altCost.ability && suppressedBy(s, mon, "abilities")) && evalCond(env, def.altCost.if)) data = { ...data, cost: def.altCost.cost };
    const less = def?.costLess;
    if (less && !(less.ability && suppressedBy(s, mon, "abilities"))) data = { ...data, cost: lessCost(data.cost, less.type, evalAmount(env, less.per)) };
    return { index: i, data, steps: def?.steps ?? [{ op: "mainDamage" as const, amount: printedDamage(data.damage) }], firstTurn: !!def?.firstTurn, cond: def?.cond };
  });
  const t = activeTool(s, mon);
  const printed = t ? card(t.key) : null;
  const granted = printed?.category === "Trainer" && t?.script.attacks
    ? (printed.attacks ?? []).map((data, j) => {
      const def = t.script.attacks?.[j];
      return { index: own.length + j, data, steps: def?.steps ?? [{ op: "mainDamage" as const, amount: printedDamage(data.damage) }], firstTurn: !!def?.firstTurn, tool: t.key };
    })
    : [];
  // Memory Helix: the printed attacks of the Pokémon it borrows from (their own, not what they borrow).
  const borrowed: AttackOption[] = [];
  for (const m of modsOf(s, mon)) {
    if (m.mod !== "borrowAttacks") continue;
    for (const o of monsIn(s, ownerOfMon(s, mon), m.from, mon.id)) {
      if (o === mon) continue;
      const c = topCard(s, o);
      c.attacks.forEach((data, i) => {
        if (borrowed.some((b) => b.from === c.key && b.data.name === data.name)) return;
        const def = scriptOf(c.key)?.attacks?.[i];
        borrowed.push({
          index: own.length + granted.length + borrowed.length, data, from: c.key, fromIndex: i,
          steps: def?.steps ?? [{ op: "mainDamage" as const, amount: printedDamage(data.damage) }], firstTurn: !!def?.firstTurn, cond: def?.cond,
        });
      });
    }
  }
  return [...own, ...granted, ...borrowed];
}

/** "Not Knocked Out, remaining HP becomes 10" (full HP only), and whether the Tool that did it is discarded. */
export function survivor(s: GameState, mon: InPlay): { card: string; discard: boolean } | null {
  const x = sourcedMods(s, mon).find(({ m }) => m.mod === "survive");
  return x && x.m.mod === "survive" ? { card: x.card, discard: !!x.m.discard } : null;
}

/** The Stadium's modifiers that apply to this Pokémon. */
function stadiumMods(s: GameState, mon: InPlay): Sourced[] {
  const st = stadiumOf(s);
  if (!st) return [];
  return (scriptOf(st.key)?.stadium?.modifiers ?? []).filter((x) => matchMon(s, mon, x.to)).map((x) => ({ m: x.mod, card: st.key }));
}

/** Does a suppress modifier from a card owned by `owner` reach `mon`? */
function reaches(s: GameState, m: Extract<Modifier, { mod: "suppress" }>, owner: PlayerId, mon: InPlay, what: "abilities" | "tools"): boolean {
  if (m.what !== what) return false;
  const who = m.who ?? "both";
  if (who !== "both" && (ownerOfMon(s, mon) === owner) !== (who === "self")) return false;
  return matchMon(s, mon, m.filter);
}

/** Layer 1: suppression from the Stadium and from Tools (which no Ability can turn off first). */
function layer1Suppressor(s: GameState, mon: InPlay, what: "abilities" | "tools"): string | null {
  const st = stadiumOf(s);
  if (st) {
    for (const x of scriptOf(st.key)?.stadium?.modifiers ?? []) {
      if (x.mod.mod === "suppress" && reaches(s, x.mod, st.owner, mon, what)) return st.key;
    }
  }
  for (const holder of [...inPlay(s.players[0]), ...inPlay(s.players[1])]) {
    if (holder === mon && what === "tools") continue; // a Tool never turns off Tools on its own Pokémon
    for (const { m, card: key } of rawToolMods(s, holder)) {
      if (m.mod === "suppress" && reaches(s, m, ownerOfMon(s, holder), mon, what)) return key;
    }
  }
  return null;
}

/**
 * The card that turns off this Pokémon's Abilities (or its Tool), or null.
 * Layer 1 (Stadium, Tools) first; then Abilities that suppress, counted only
 * when layer 1 left their own Abilities on. Not a fixpoint on purpose: two
 * suppressing Abilities don't turn each other off.
 */
export function suppressedBy(s: GameState, mon: InPlay, what: "abilities" | "tools"): string | null {
  const l1 = layer1Suppressor(s, mon, what);
  if (l1) return l1;
  for (const p of [0, 1] as PlayerId[]) {
    for (const holder of inPlay(s.players[p])) {
      if (holder === mon && what === "abilities") continue; // an Ability never turns off its own Pokémon's Abilities
      for (const { m, card: key } of rawAbilityMods(s, holder)) {
        if (m.mod !== "suppress" || (m.whileActive && s.players[p].active !== holder)) continue;
        if (!reaches(s, m, p, mon, what)) continue;
        if (layer1Suppressor(s, holder, "abilities")) continue;
        return key;
      }
    }
  }
  return null;
}

/** Modifiers in effect on this Pokémon: its Abilities and Tool (unless turned off), and the Stadium's. */
function modsOf(s: GameState, mon: InPlay): Modifier[] {
  return sourcedMods(s, mon).map((x) => x.m);
}

/** The same, with the card (and Ability) each one comes from. */
function sourcedMods(s: GameState, mon: InPlay): Sourced[] {
  return [
    ...(suppressedBy(s, mon, "abilities") ? [] : rawAbilityMods(s, mon)),
    ...(mon.tool && !suppressedBy(s, mon, "tools") ? rawToolMods(s, mon) : []),
    ...stadiumMods(s, mon),
    ...energyMods(s, mon),
  ];
}

/** Modifiers of the Special Energy attached to this Pokémon (Rocky Fighting Energy, Magnetic Metal Energy…). */
function energyMods(s: GameState, mon: InPlay): Sourced[] {
  return mon.energy.flatMap((e) => {
    const key = s.cards[e].key;
    const sc = scriptOf(key)?.energy;
    if (!sc?.modifiers || (sc.holder && !matchMon(s, mon, sc.holder))) return [];
    return sc.modifiers.map((m) => ({ m, card: key }));
  });
}

/**
 * Prize cards the opponent takes when this Pokémon is Knocked Out by their attack, after Tools and Special
 * Energy that change it (Lillie's Pearl, Legacy Energy). Marks once-per-game effects as used when `use`.
 */
export function prizesFor(s: GameState, mon: InPlay, base: number, use = false): number {
  let n = base;
  const owner = ownerOfMon(s, mon);
  for (const { m, card: key } of sourcedMods(s, mon)) {
    if (m.mod !== "prizeDelta") continue;
    if (m.oncePerGame) {
      const k = `${owner}:${card(key).nameEn}`;
      if (s.usedOnce?.includes(k)) continue;
      if (use) (s.usedOnce ??= []).push(k);
    }
    n += m.amount;
  }
  return Math.max(0, n);
}

export function maxHp(s: GameState, mon: InPlay): number {
  let hp = topCard(s, mon).hp;
  for (const m of modsOf(s, mon)) if (m.mod === "hp") hp += m.amount;
  return hp;
}

export function retreatCost(s: GameState, p: PlayerId, mon: InPlay): number {
  const env = { s, self: p, thisId: mon.id };
  for (const m of modsOf(s, mon)) {
    if (m.mod === "retreatZero" && m.scope === "self" && (!m.if || evalCond(env, m.if))) return 0;
  }
  for (const other_ of inPlay(s.players[p])) {
    for (const m of modsOf(s, other_)) {
      if (m.mod === "retreatZero" && m.scope === "ownPokemon" && matchMon(s, mon, m.filter)) return 0;
    }
  }
  let cost = topCard(s, mon).retreat;
  for (const m of modsOf(s, mon)) if (m.mod === "retreatDelta") cost += m.amount;
  return Math.max(0, cost);
}

/** Can player p play Item (or Tool) cards right now? Returns the reason if not. */
export function itemLockReason(s: GameState, p: PlayerId, tool: boolean): string | null {
  // An attack's lock (Frillish's Oceanic Gloom) names Item cards only; Pokémon Tools are their own Trainer type.
  if (!tool && s.effects.some((e) => e.kind === "itemLock" && e.player === p && e.turn === s.turn)) {
    return "Kamu tidak bisa memainkan kartu Barang giliran ini";
  }
  const oppActive = s.players[other(p)].active;
  if (oppActive) {
    for (const m of modsOf(s, oppActive)) {
      if (m.mod === "itemLock" && (!tool || m.tools)) return `${topCard(s, oppActive).nameId} milik lawan memblokir kartu Barang${m.tools ? " dan Alat Pokémon" : ""}`;
    }
  }
  return null;
}

export function cantRetreatReason(s: GameState, mon: InPlay): string | null {
  return s.effects.some((e) => e.kind === "cantRetreat" && e.mon === mon.id && e.turn === s.turn)
    ? "Pokémon ini tidak bisa Mundur giliran ini"
    : null;
}

/** Why this Pokémon can't use an attack now (the attack named `attack`, or any), or null. Coin-flip locks don't stop it here. */
export function cantAttackReason(s: GameState, mon: InPlay, attack?: string): string | null {
  const lock = s.effects.find((e) => e.kind === "cantAttack" && e.mon === mon.id && e.turn === s.turn && !e.flip && (!e.attack || e.attack === attack));
  if (!lock || lock.kind !== "cantAttack") return null;
  return lock.attack ? `${lock.attack} tidak bisa dipakai giliran ini` : "Pokémon ini tidak bisa menyerang giliran ini";
}

/** "Must flip a coin to attack; if tails, the attack doesn't happen" is on this Pokémon now. */
export const mustFlipToAttack = (s: GameState, mon: InPlay) =>
  s.effects.some((e) => e.kind === "cantAttack" && e.mon === mon.id && e.turn === s.turn && e.flip);

/**
 * The effects (not the damage) of an attack by `attacker`'s owner can't touch
 * `mon`: a "prevent all damage and effects" shield from its own attack, or a
 * card that prevents effects of attacks. Only the opponent's attacks.
 */
/** Special Conditions this Pokémon can't be affected by (an `immuneConditions` modifier). */
export function immuneTo(s: GameState, mon: InPlay, c: SpecialCondition): boolean {
  return modsOf(s, mon).some((m) => m.mod === "immuneConditions" && (!m.conditions || m.conditions.includes(c)));
}

export function attackEffectsBlocked(s: GameState, attackerOwner: PlayerId, mon: InPlay): boolean {
  if (ownerOfMon(s, mon) === attackerOwner) return false;
  if (s.effects.some((e) => e.kind === "damageShield" && e.effects && e.mon === mon.id && e.turn === s.turn)) return true;
  return modsOf(s, mon).some((m) => m.mod === "preventAttackEffects");
}

/** Weakness types, after effects like Fairy Zone that the attacker's side applies. */
export function weaknessesOf(s: GameState, defender: InPlay, attackerOwner: PlayerId): EnergyType[] {
  for (const m of inPlay(s.players[attackerOwner])) {
    for (const mod of modsOf(s, m)) {
      if (mod.mod === "weaknessOverride" && matchMon(s, defender, mod.filter)) return [mod.to];
    }
  }
  return topCard(s, defender).weaknesses.map((w) => w.type);
}

/** Extra damage the attacker's attacks do to the opponent's Active (before W/R). */
export function attackerBonus(s: GameState, p: PlayerId, attacker: InPlay, defender: InPlay): DamagePart[] {
  const isEx = topCard(s, defender).suffix === "ex";
  const out: DamagePart[] = [];
  for (const { m, card, ability } of sourcedMods(s, attacker)) {
    if (m.mod !== "damageDealt") continue;
    if (m.vsEx && !isEx) continue;
    if (m.if && !evalCond({ s, self: p, thisId: attacker.id }, m.if)) continue;
    out.push({ k: "plus", n: m.amount, card, ...(ability ? { ability } : {}) });
  }
  for (const e of s.effects) {
    if (e.kind === "damageBoost" && e.player === p && e.turn === s.turn && (!e.vsEx || isEx) && (!e.from || matchMon(s, attacker, e.from))) {
      out.push({ k: "plus", n: e.amount, card: e.source ?? "" });
    }
    if (e.kind === "weaken" && e.mon === attacker.id && e.turn === s.turn) out.push({ k: "minus", n: e.amount, card: e.source ?? "" });
  }
  return out;
}

/** Damage reduction on the defending Pokémon (after W/R). */
export function defenderReduction(s: GameState, defender: InPlay, attacker?: InPlay): (DamagePart & { discard?: boolean })[] {
  return sourcedMods(s, defender).flatMap(({ m, card, ability }) => (m.mod === "damageTaken" && (!m.from || (attacker && matchMon(s, attacker, m.from)))
    ? [{ k: "minus" as const, n: m.amount, card, ...(ability ? { ability } : {}), ...(m.discard ? { discard: true } : {}) }]
    : []));
}

/**
 * Lasting shields on the defending Pokémon against this attacker (after
 * W/R): a reduction (`amount`) or full prevention (no amount).
 */
export function damageShields(s: GameState, defender: InPlay, attacker: InPlay): { amount?: number; card: string }[] {
  return s.effects.flatMap((e) =>
    e.kind === "damageShield" && e.mon === defender.id && e.turn === s.turn && (!e.from || matchMon(s, attacker, e.from))
      ? [{ ...(e.amount !== undefined ? { amount: e.amount } : {}), card: e.source ?? "" }]
      : []);
}

/** Extra damage this Pokémon takes from attacks now (after W/R), per card that caused it. */
export function vulnerability(s: GameState, defender: InPlay): { amount: number; card: string }[] {
  return s.effects.flatMap((e) => (e.kind === "vulnerable" && e.mon === defender.id && e.turn === s.turn ? [{ amount: e.amount, card: e.source ?? "" }] : []));
}

/** Counters placed on the attacker when this Pokémon is damaged in the Active Spot (Punk Helmet), per card that places them. */
export function retaliation(s: GameState, defender: InPlay): { counters: number; card: string; ability?: string; discard?: boolean }[] {
  return sourcedMods(s, defender).flatMap(({ m, card, ability }) =>
    m.mod === "counterOnDamaged" && matchMon(s, defender, m.filter)
      ? [{ counters: m.counters, card, ...(ability ? { ability } : {}), ...(m.discard ? { discard: true } : {}) }]
      : []);
}

// --------------------------------------------------- conditions & amounts

export interface Env {
  s: GameState;
  self: PlayerId;
  thisId: string | null;
  frame?: Frame;
  /** The Trainer card being played (excluded from hand counts). */
  source?: string;
  ctx?: Ctx;
}

const cmp = (n: number, o: { eq?: number; lte?: number; gte?: number; lt?: number }) =>
  (o.eq === undefined || n === o.eq) && (o.lte === undefined || n <= o.lte) &&
  (o.gte === undefined || n >= o.gte) && (o.lt === undefined || n < o.lt);

export function evalCond(env: Env, c: Cond): boolean {
  const { s, self } = env;
  if ("all" in c) return c.all.every((x) => evalCond(env, x));
  if ("not" in c) return !evalCond(env, c.not);
  if ("prizesLeft" in c) return cmp(s.players[whoIs(self, c.prizesLeft)].prizes.length, c);
  if ("benchCount" in c) return cmp(s.players[whoIs(self, c.benchCount)].bench.length, c);
  if ("handCount" in c) {
    const hand = s.players[whoIs(self, c.handCount)].hand.filter((u) => u !== env.source);
    return cmp(hand.length, c);
  }
  if ("has" in c) return countSource(env, c.has) >= (c.gte ?? 1);
  if ("deckCount" in c) return s.players[whoIs(self, c.deckCount)].deck.length >= c.gte;
  if ("inPlay" in c) return inPlay(s.players[whoIs(self, c.inPlay)]).some((m) => matchMon(s, m, c.filter));
  if ("varMatches" in c) {
    const id = env.frame?.vars[c.varMatches]?.[0];
    if (!id) return false;
    const mon = findAnywhere(s, id);
    return mon ? matchMon(s, mon, c.filter) : !!s.cards[id] && matchCard(s, id, c.filter);
  }
  if ("isActive" in c) {
    const id = env.frame?.vars[c.isActive]?.[0];
    return !!id && [s.players[0].active?.id, s.players[1].active?.id].includes(id);
  }
  const me = env.thisId ? findAnywhere(s, env.thisId) : undefined;
  if ("thisIs" in c) return !!me && s.players[self].active === me;
  if ("thisMatches" in c) return !!me && matchMon(s, me, c.thisMatches);
  if ("thisMovedToActiveTurn" in c) return !!me && me.movedToActiveTurn === s.turn;
  if ("thisExtraEnergy" in c) {
    if (!me || !env.frame) return false;
    const atk = attacksOf(s, me).find((a) => a.index === attackIndexOf(env.frame!))?.data;
    return attachedProvides(s, me).length - (atk?.cost.length ?? 0) >= c.thisExtraEnergy;
  }
  if ("koDuringOpponentsLastTurn" in c) {
    const at = c.koDuringOpponentsLastTurn === "any" ? s.koTurn : s.koByAttackTurn ?? s.koTurn;
    return s.turn > 1 && at[self] === s.turn - 1;
  }
  if ("varNotEmpty" in c) return (env.frame?.vars[c.varNotEmpty]?.length ?? 0) > 0;
  if ("heads" in c) return cmp(Number(env.frame?.vars[c.heads]?.[0] ?? 0), c);
  if ("canRareCandy" in c) return rareCandyBasics(s, self).length > 0;
  if ("stadiumInPlay" in c) {
    const st = stadiumOf(s);
    return !!st && (c.stadiumInPlay === true || st.owner === whoIs(self, c.stadiumInPlay));
  }
  if ("prizesCompare" in c) {
    const mine = s.players[self].prizes.length, theirs = s.players[other(self)].prizes.length;
    return c.prizesCompare === "more" ? mine > theirs : c.prizesCompare === "fewer" ? mine < theirs : mine === theirs;
  }
  if ("myFirstTurn" in c) return s.current === self && Math.ceil(s.turn / 2) <= 1;
  if ("goingSecond" in c) return s.first !== null && s.first !== self;
  if ("playedThisTurn" in c) return s.current === self && (s.flags.played ?? []).includes(c.playedThisTurn);
  throw new Error(`Unknown condition ${JSON.stringify(c)}`);
}

/** The cards of a zone source: the top / bottom `count` of the deck for deckTop / deckBottom. */
export function zoneCards(pl: { deck: string[]; hand: string[]; discard: string[] }, src: CardSource): string[] {
  if (src.zone === "deckTop") return pl.deck.slice(0, src.count ?? 1);
  if (src.zone === "deckBottom") return pl.deck.slice(-(src.count ?? 1));
  return pl[src.zone];
}

/** Attack frames store their attack index in vars.__attack. */
export const attackIndexOf = (f: Frame) => Number(f.vars.__attack?.[0] ?? -1);

function countSource(env: Env, src: CardSource | PokemonSource): number {
  const { s, self } = env;
  if ("pokemon" in src) {
    const not = src.exclude ? env.frame?.vars[src.exclude] ?? [] : [];
    return monsIn(s, self, src.pokemon, env.thisId).filter((m) => !not.includes(m.id) && matchMon(s, m, src.filter)).length;
  }
  const pl = s.players[whoIs(self, src.who)];
  const zone = zoneCards(pl, src);
  return zone.filter((u) => u !== env.source && matchCard(s, u, src.filter)).length;
}

export function evalAmount(env: Env, a: Amount): number {
  const { s, self } = env;
  if (typeof a === "number") return a;
  if ("count" in a) return env.frame?.vars[a.count]?.length ?? 0;
  if ("min" in a) return Math.min(...a.min.map((x) => evalAmount(env, x)));
  if ("times" in a) return evalAmount(env, a.times[0]) * evalAmount(env, a.times[1]);
  if ("plus" in a) return a.plus.reduce<number>((n, x) => n + evalAmount(env, x), 0);
  if ("minus" in a) return Math.max(0, evalAmount(env, a.minus[0]) - evalAmount(env, a.minus[1]));
  if ("num" in a) return Number(env.frame?.vars[a.num]?.[0] ?? 0);
  if ("heads" in a) return Number(env.frame?.vars[a.heads]?.[0] ?? 0);
  if ("benchSpace" in a) return Math.max(0, benchLimit(s, whoIs(self, a.benchSpace)) - s.players[whoIs(self, a.benchSpace)].bench.length);
  if ("counters" in a) {
    const id = env.frame?.vars[a.counters]?.[0];
    const m = id ? findAnywhere(s, id) : undefined;
    return m ? m.damage / 10 : 0;
  }
  if ("countPokemon" in a) return monsIn(s, self, a.countPokemon, env.thisId).filter((m) => matchMon(s, m, a.filter)).length;
  if ("countEnergy" in a) {
    // A unit that provides several types (Legacy Energy) counts once.
    const types = a.energy === undefined ? null : [a.energy].flat();
    return monsIn(s, self, a.countEnergy, env.thisId)
      .flatMap((m) => attachedProvides(s, m))
      .filter((unit) => !types || types.some((t) => unit.includes(t))).length;
  }
  if ("prizesTaken" in a) return 6 - s.players[whoIs(self, a.prizesTaken)].prizes.length;
  if ("retreatCost" in a) {
    const m = monsIn(s, self, a.retreatCost, env.thisId)[0];
    return m ? retreatCost(s, ownerOfMon(s, m), m) : 0;
  }
  if ("flipsUntilTails" in a) {
    let heads = 0;
    for (;;) {
      const h = flipCoin(s);
      env.ctx?.ev.push({ t: "coin", player: self, heads: h, reason: "effect" });
      if (!h) return heads;
      heads++;
      if (heads > 100) return heads; // a fair coin never gets here; guards a broken RNG
    }
  }
  if ("ifThen" in a) return evalAmount(env, evalCond(env, a.ifThen) ? a.then : a.else);
  throw new Error(`Unknown amount ${JSON.stringify(a)}`);
}

/**
 * An Amount worked out ahead of time, for showing an attack's damage before
 * it's used. Parts that depend on a choice or a coin (a discarded count, a
 * picked number, flips) aren't known yet: a sum keeps its known parts and is
 * marked `more` ("200+"); anything else unknown gives null.
 */
export function peekAmount(env: Env, a: Amount): { n: number; more: boolean } | null {
  if (typeof a === "number") return { n: a, more: false };
  if ("count" in a || "num" in a || "counters" in a || "flipsUntilTails" in a || "heads" in a) return null;
  if ("plus" in a) {
    const parts = a.plus.map((x) => peekAmount(env, x));
    if (parts.every((x) => !x)) return null;
    return { n: parts.reduce((t, x) => t + (x?.n ?? 0), 0), more: parts.some((x) => !x || x.more) };
  }
  if ("minus" in a) return null;
  if ("times" in a || "min" in a) {
    const parts = ("times" in a ? a.times : a.min).map((x) => peekAmount(env, x));
    if (parts.some((x) => !x || x.more)) return null;
    const ns = parts.map((x) => x!.n);
    return { n: "times" in a ? ns[0] * ns[1] : Math.min(...ns), more: false };
  }
  if ("ifThen" in a) {
    try {
      return peekAmount(env, evalCond(env, a.ifThen) ? a.then : a.else);
    } catch {
      return null;
    }
  }
  return { n: evalAmount(env, a), more: false };
}

// --------------------------------------------------------------- Rare Candy

const byName = (name: string) => allCards().filter((c): c is PokemonData => isPokemon(c) && c.nameEn === name);

/** Does Stage 2 `stage2` evolve (via its Stage 1) from Basic `basic`? */
export function skipsFrom(stage2: CardData, basic: PokemonData): boolean {
  if (!isPokemon(stage2) || stage2.stage !== "Stage2" || !stage2.evolveFrom) return false;
  return byName(stage2.evolveFrom).some((s1) => s1.evolveFrom === basic.nameEn);
}

/** Your Basic Pokémon that Rare Candy can evolve right now (not first turn, not put into play this turn). */
export function rareCandyBasics(s: GameState, p: PlayerId): InPlay[] {
  if (Math.ceil(s.turn / 2) <= 1) return [];
  const hand = s.players[p].hand;
  return inPlay(s.players[p]).filter((m) => {
    const top = topCard(s, m);
    if (top.stage !== "Basic" || m.enteredTurn >= s.turn) return false;
    return hand.some((u) => skipsFrom(card(s.cards[u].key), top));
  });
}
