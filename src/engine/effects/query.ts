/**
 * Read-only rule queries that card effects can change: filters, conditions,
 * amounts, and continuous modifiers (retreat cost, HP, damage, Item lock).
 * The rules call these instead of reading printed numbers directly.
 */

import type { AttackData, CardData, EnergyType, PokemonData } from "@/data/card-data";
import { allCards, card, energyProvides, isEnergy, isFossil, isPokemon, pokemonForm, printedDamage } from "../catalog";
import { BENCH_SIZE, inPlay, newInPlay, toolsOf, topCard, type Ctx } from "../core";
import { flipCoin } from "../rng";
import { canPayCost } from "../combat";
import { other, UNTIL_LEAVES, type DamagePart, type Frame, type GameState, type InPlay, type PlayerId, type SpecialCondition } from "../types";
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
  if (f.notAbilityName !== undefined && isPokemon(c) && c.abilities.some((a) => a.name === f.notAbilityName)) return false;
  if (f.notNameHas !== undefined && c.nameEn.includes(f.notNameHas)) return false;
  if (f.notType && isPokemon(c) && c.types.includes(f.notType)) return false;
  if (f.attackName !== undefined && !(isPokemon(c) && c.attacks.some((a) => a.name === f.attackName))) return false;
  if (f.resistance && !(isPokemon(c) && c.resistances.some((r) => r.type === f.resistance))) return false;
  if (f.freeToPlay && scriptOf(c.key)?.onlyBy) return false;
  if (f.aceSpec !== undefined && (c.category === "Trainer" && c.aceSpec) !== f.aceSpec) return false;
  if (f.stage || f.type || f.maxHp !== undefined || f.retreat !== undefined || f.ruleBox !== undefined || f.ex !== undefined || f.mega !== undefined) {
    if (!isPokemon(c)) return false;
    if (f.stage === "Evolution" ? c.stage === "Basic" : f.stage && c.stage !== f.stage) return false;
    if (f.type && !c.types.includes(f.type)) return false;
    if (f.maxHp !== undefined && c.hp > f.maxHp) return false;
    if (f.retreat !== undefined && c.retreat !== f.retreat) return false;
    const ex = c.suffix === "ex";
    if (f.ruleBox !== undefined && (ex || c.mega) !== f.ruleBox) return false;
    if (f.ex !== undefined && ex !== f.ex) return false;
    if (f.mega !== undefined && c.mega !== f.mega) return false;
  }
  if (f.trainerType && (c.category !== "Trainer" || c.trainerType !== f.trainerType)) return false;
  if (f.basicEnergy === false && isEnergy(c) && c.energyType === "Basic") return false;
  if (f.basicEnergy) {
    if (!isEnergy(c) || c.energyType !== "Basic") return false;
    if (typeof f.basicEnergy === "string" && !energyProvides(c).includes(f.basicEnergy)) return false;
  }
  return true;
}

/** Pokémon V, VSTAR, VMAX and V-UNION: the name ends in the suffix (none are in H/I/J, but effects still name them). */
const POKEMON_V = / (V|VSTAR|VMAX|V-UNION)$/;

export const matchCard = (s: GameState, uid: string, f: Filter = {}) => matchData(card(s.cards[uid].key), f)
  && (!f.namedLikeOpp || inPlay(s.players[other(s.cards[uid].owner)]).some((m) => topCard(s, m).nameEn === card(s.cards[uid].key).nameEn));

/** A card that went by as a Pokémon (a Knock Out, an attack): a fossil counts as the Pokémon it was. */
const asPokemon = (key: string): CardData => pokemonForm(card(key)) ?? card(key);

export function provides(s: GameState, energyUid: string): EnergyType[] {
  const c = card(s.cards[energyUid].key);
  return isEnergy(c) ? energyProvides(c) : ["Colorless"];
}

/** The Energy this attached card provides there, one entry per unit (Prism Energy: every type, on a Basic Pokémon). */
export function unitsOf(s: GameState, mon: InPlay, uid: string): EnergyType[][] {
  const own = scriptOf(s.cards[uid].key)?.energy?.provides?.find((x) => !x.if || matchMon(s, mon, x.if));
  return own ? own.units : [provides(s, uid)];
}

/** Pokémon whose types are being worked out right now. */
const readingTypes = new Set<string>();
/** The Pokémon's types: printed, unless an Ability says otherwise ("it is {G} and {R} type"). */
export function typesOf(s: GameState, mon: InPlay): EnergyType[] {
  const printed = topCard(s, mon).types;
  // Working out whether that Ability is on can itself ask for this Pokémon's types: that sees the printed ones.
  if (readingTypes.has(mon.id) || !rawAbilityMods(s, mon, "types").some((x) => x.m.mod === "types")) return printed;
  readingTypes.add(mon.id);
  try {
    const m = modsOf(s, mon, "types")[0];
    if (!m?.plusBench) return m?.types ?? printed;
    return [...new Set([...printed, ...m.types, ...s.players[ownerOfMon(s, mon)].bench.flatMap((b) => typesOf(s, b))])];
  } finally {
    readingTypes.delete(mon.id);
  }
}

export function matchMon(s: GameState, mon: InPlay, f: Filter = {}): boolean {
  if (!matchData(topCard(s, mon), { ...f, anyOf: undefined, type: undefined, notType: undefined })) return false;
  if (f.anyOf && !f.anyOf.some((g) => matchMon(s, mon, g))) return false;
  if ((f.type || f.notType) && !((types) => (!f.type || types.includes(f.type)) && (!f.notType || !types.includes(f.notType)))(typesOf(s, mon))) return false;
  if (f.active !== undefined && s.players.some((pl) => pl.active === mon) !== f.active) return false;
  if (f.maxEnergy !== undefined && attachedProvides(s, mon).length > f.maxEnergy) return false;
  if (f.healedThisTurn && mon.healedTurn !== s.turn) return false;
  if (f.hasEnergy !== undefined) {
    if (f.hasEnergy === false && mon.energy.length) return false;
    if (f.hasEnergy === true && !mon.energy.length) return false;
    if (typeof f.hasEnergy === "string" && !mon.energy.some((e) => unitsOf(s, mon, e).flat().includes(f.hasEnergy as EnergyType))) return false;
  }
  if (f.hasBasicEnergy !== undefined && mon.energy.some((e) => matchCard(s, e, { basicEnergy: true })) !== f.hasBasicEnergy) return false;
  if (f.damaged !== undefined && (mon.damage > 0) !== f.damaged) return false;
  if (f.minEnergy !== undefined && attachedProvides(s, mon).length < f.minEnergy) return false;
  if (f.condition !== undefined && !(f.condition === true ? mon.conditions.length > 0 : mon.conditions.includes(f.condition))) return false;
  if (f.hasTool !== undefined && (typeof f.hasTool === "string" ? !toolsOf(mon).some((t) => card(s.cards[t].key).nameEn === f.hasTool) : toolsOf(mon).length > 0 !== f.hasTool)) return false;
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

/** A modifier, the card (and Ability) it comes from, and the Pokémon that has it. */
type Sourced = { m: Modifier; card: string; ability?: string; holder?: InPlay };

/** Every card of the Stadium in play: one, or both halves. */
export const stadiumCards = (s: GameState): string[] => [s.stadium, s.stadiumHalf].filter((u): u is string => !!u);

/** How many Pokémon this player may have on their Bench now (Area Zero Underdepths: 8 with a Tera Pokémon in play). */
export function benchLimit(s: GameState, p: PlayerId): number {
  const st = stadiumOf(s);
  const b = st ? scriptOf(st.key)?.stadium?.benchSize : undefined;
  return b && inPlay(s.players[p]).some((m) => matchMon(s, m, b.while)) ? b.n : BENCH_SIZE;
}

/** The Stadium in play, if any. (A two-card one: its left half; both cards are `stadiumCards`.) */
export function stadiumOf(s: GameState): { uid: string; key: string; owner: PlayerId } | null {
  const uid = s.stadium;
  if (!uid) return null;
  return { uid, key: s.cards[uid].key, owner: s.cards[uid].owner };
}

/** The kinds of modifier a script has on its Abilities and as a Tool: most have none, and they're asked for all the time. */
const kindsIn = new WeakMap<CardScript, { abilities: ReadonlySet<Kind>; tools: ReadonlySet<Kind> }>();
function hasKind(key: string, what: "abilities" | "tools", kind?: Kind): boolean {
  const script = scriptOf(key);
  if (!script) return false;
  let k = kindsIn.get(script);
  if (!k) {
    k = {
      abilities: new Set((script.abilities ?? []).flatMap((a) => (a.modifiers ?? []).map((m) => m.mod))),
      tools: new Set((script.tool?.modifiers ?? []).map((m) => m.mod)),
    };
    kindsIn.set(script, k);
  }
  return kind ? k[what].has(kind) : k[what].size > 0;
}
const NONE: Sourced[] = [];

/** Modifiers printed on this Pokémon's Abilities, whether or not they're turned off. With `kind`: none when it has none of that kind. */
function rawAbilityMods(s: GameState, mon: InPlay, kind?: Kind): Sourced[] {
  const { key } = s.cards[mon.stack[mon.stack.length - 1]];
  if (!hasKind(key, "abilities", kind)) return NONE;
  return abilityDefs(s, mon).flatMap((a) => (a.modifiers ?? []).map((m) => ({ m, card: key, ability: a.name, holder: mon })));
}

function rawToolMods(s: GameState, mon: InPlay, kind?: Kind): Sourced[] {
  if (!mon.tool && !mon.tool2) return NONE;
  if (!toolsOf(mon).some((uid) => hasKind(s.cards[uid].key, "tools", kind))) return NONE;
  return toolScripts(s, mon).flatMap((t) => (t.script.modifiers ?? []).map((m) => ({ m, card: t.key, holder: mon })));
}

interface ToolOn { key: string; uid: string; script: NonNullable<CardScript["tool"]> }
/** The attached Tools that have a script and work on this Pokémon (`holder`). Suppression is the caller's. */
function toolScripts(s: GameState, mon: InPlay): ToolOn[] {
  return toolsOf(mon).flatMap((uid) => {
    const key = s.cards[uid].key;
    const script = scriptOf(key)?.tool;
    return !script || (script.holder && !matchMon(s, mon, script.holder)) ? [] : [{ key, uid, script }];
  });
}

/** The attached Tools working now (with a script, fitting the holder, not suppressed). */
export const activeTools = (s: GameState, mon: InPlay): ToolOn[] => (!mon.tool || suppressedBy(s, mon, "tools") ? [] : toolScripts(s, mon));

/** How many Pokémon Tools this Pokémon may have (Rotom ex's Multi Adapter: 2). */
export const toolLimit = (s: GameState, mon: InPlay) => (hasMod(s, mon, "twoTools") ? 2 : 1);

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
    if (!rawAbilityMods(s, holder, "energyMultiply").some(({ m }) => m.mod === "energyMultiply") || suppressedBy(s, holder, "abilities")) continue;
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
    return Array.from({ length: times }, () => unitsOf(s, mon, uid)).flat();
  });
}

/** An attack's cost after effects that change it ("cost {C} less", "cost {C} more", "1 Energy less of any type"). */
function adjustCost(s: GameState, mon: InPlay, cost: EnergyType[], attack: string): EnergyType[] {
  let delta = 0;
  let free = 0;
  for (const m of modsOf(s, mon, "attackCost")) {
    if (m.attack && m.attack !== attack) continue;
    if (m.any) free -= m.amount;
    else delta += m.amount;
  }
  for (const e of s.effects) if (e.kind === "costMore" && e.mon === mon.id && e.turn === s.turn) delta += e.attack;
  let out = delta >= 0 ? [...cost, ...Array<EnergyType>(delta).fill("Colorless")] : lessCost(cost, "Colorless", -delta);
  for (; free > 0 && out.length; free--) {
    // The one that helps: a symbol whose absence makes the attack payable, else {C}, else the last.
    const units = attachedProvides(s, mon);
    const without = (i: number) => out.filter((_, j) => j !== i);
    let i = out.findIndex((_, k) => canPayCost(units, without(k)));
    if (i < 0) i = Math.max(out.lastIndexOf("Colorless"), 0);
    out = without(i);
  }
  return out;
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
  const granted: AttackOption[] = [];
  for (const t of activeTools(s, mon)) {
    const printed = card(t.key);
    if (printed.category !== "Trainer" || !t.script.attacks) continue;
    (printed.attacks ?? []).forEach((data, j) => {
      const def = t.script.attacks?.[j];
      granted.push({ index: own.length + granted.length, data, steps: def?.steps ?? [{ op: "mainDamage" as const, amount: printedDamage(data.damage) }], firstTurn: !!def?.firstTurn, tool: t.key });
    });
  }
  // Memory Helix: the printed attacks of the Pokémon it borrows from (their own, not what they borrow).
  const borrowed: AttackOption[] = [];
  // Memory Dive: the attacks of the cards it evolved from.
  if (mon.stack.length > 1 && hasMod(s, mon, "previousAttacks")) {
    for (const u of mon.stack.slice(0, -1)) {
      const c = card(s.cards[u].key);
      if (!isPokemon(c)) continue;
      c.attacks.forEach((data, i) => {
        const def = scriptOf(c.key)?.attacks?.[i];
        borrowed.push({
          index: own.length + granted.length + borrowed.length, data, from: c.key, fromIndex: i,
          steps: def?.steps ?? [{ op: "mainDamage" as const, amount: printedDamage(data.damage) }], firstTurn: !!def?.firstTurn, cond: def?.cond,
        });
      });
    }
  }
  for (const m of modsOf(s, mon, "borrowAttacks")) {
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
  return [...own, ...granted, ...borrowed].map((a) => ({ ...a, data: { ...a.data, cost: adjustCost(s, mon, a.data.cost, a.data.name) } }));
}

/** "Not Knocked Out, remaining HP becomes 10" (full HP only, or on a coin flip), and whether the Tool that did it is discarded. */
export function survivor(s: GameState, mon: InPlay): { card: string; discard: boolean; flip: boolean } | null {
  const x = sourcedMods(s, mon, "survive").find(({ m }) => m.flip || mon.damage === 0);
  return x ? { card: x.card, discard: !!x.m.discard, flip: !!x.m.flip } : null;
}

/** Is a modifier of this kind in effect on the Pokémon? */
export const hasMod = (s: GameState, mon: InPlay, mod: Modifier["mod"]) => modsOf(s, mon, mod).length > 0;

/** Does this Pokémon prevent the effects of an Item / Supporter the opponent plays? */
export const trainerProof = (s: GameState, mon: InPlay, type: string) =>
  (type === "Item" || type === "Supporter") && modsOf(s, mon, "preventTrainerEffects").some((m) => !m.only || m.only === type);

/** Can `evo` be put onto this Pokémon to evolve it, by name ("evolves from …")? */
export const evolvesOnto = (s: GameState, evo: CardData, mon: InPlay) => isPokemon(evo) && !!evo.evolveFrom && !scriptOf(evo.key)?.onlyBy && (
  evo.evolveFrom === topCard(s, mon).nameEn || modsOf(s, mon, "evolvesAs").some((m) => evo.evolveFrom === m.name && matchData(evo, m.into)));

/** The Stadium's modifiers that apply to this Pokémon. */
function stadiumMods(s: GameState, mon: InPlay, kind: Kind): Sourced[] {
  const st = stadiumOf(s);
  if (!st) return NONE;
  return (scriptOf(st.key)?.stadium?.modifiers ?? []).filter((x) => x.mod.mod === kind && matchMon(s, mon, x.to)).map((x) => ({ m: x.mod, card: st.key, holder: mon }));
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
    for (const { m, card: key } of rawToolMods(s, holder, "suppress")) {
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
      for (const { m, card: key } of rawAbilityMods(s, holder, "suppress")) {
        if (m.mod !== "suppress" || (m.whileActive && s.players[p].active !== holder)) continue;
        if (m.if && !evalCond({ s, self: p, thisId: holder.id }, m.if)) continue;
        if (what === "abilities" && p !== ownerOfMon(s, mon) && abilityProof(s, mon)) continue;
        if (!reaches(s, m, p, mon, what)) continue;
        if (layer1Suppressor(s, holder, "abilities")) continue;
        return key;
      }
    }
  }
  return null;
}

/** The Stadium in play turning Abilities off, and of which Pokémon (for the board's banner), or null. */
export function stadiumAbilityLock(s: GameState): { card: string; on: Filter } | null {
  const st = stadiumOf(s);
  for (const x of (st && scriptOf(st.key)?.stadium?.modifiers) || []) {
    if (x.mod.mod === "suppress" && x.mod.what === "abilities") return { card: st!.key, on: x.mod.filter ?? {} };
  }
  return null;
}

/** The card that would turn off this Pokémon card's Abilities if it came into play on the Bench now, or null. */
export function wouldSuppress(s: GameState, uid: string): string | null {
  const d = card(s.cards[uid].key);
  if (d.category !== "Pokemon" || !d.abilities.length) return null;
  // An Ability used by discarding the card from the hand doesn't need it in play.
  const defs = scriptOf(d.key)?.abilities ?? [];
  if (defs.length && defs.every((a) => a.kind === "fromHand")) return null;
  return suppressedBy(s, newInPlay(s, uid), "abilities");
}

/** "Prevent all effects of your opponent's Pokémon's Abilities done to this Pokémon" (read raw: it decides what suppresses what). */
const abilityProof = (s: GameState, mon: InPlay) =>
  rawAbilityMods(s, mon, "preventAbilityEffects").some(({ m }) => m.mod === "preventAbilityEffects") && !layer1Suppressor(s, mon, "abilities");

const SOURCES = ["abilities", "tools"] as const;
/** Is a modifier of this kind printed on this Pokémon's Abilities or Tools? */
const mayHave = (s: GameState, m: InPlay, kind: Kind): boolean => hasKind(s.cards[m.stack[m.stack.length - 1]].key, "abilities", kind)
  || (!!m.tool && hasKind(s.cards[m.tool].key, "tools", kind)) || (!!m.tool2 && hasKind(s.cards[m.tool2].key, "tools", kind));

/** Auras of the Pokémon in play (both sides) that reach `mon`. */
function auraMods(s: GameState, mon: InPlay, kind: Kind): Sourced[] {
  // Asked for constantly and nearly always about nothing: look before building anything.
  if (!s.players.some((pl) => (pl.active && mayHave(s, pl.active, kind)) || pl.bench.some((m) => mayHave(s, m, kind)))) return NONE;
  const owner = ownerOfMon(s, mon);
  const out: Sourced[] = [];
  const seen = new Set<string>(); // "doesn't stack": once per side, Ability and kind
  for (const p of [0, 1] as PlayerId[]) {
    for (const holder of inPlay(s.players[p])) {
      for (const what of SOURCES) {
        const raw = what === "abilities" ? rawAbilityMods(s, holder, kind) : rawToolMods(s, holder, kind);
        if (!raw.length) continue;
        const auras = raw.filter(({ m }) => m.mod === kind && m.aura && (m.aura === "all" || (m.aura === "own") === (p === owner)));
        if (!auras.length || suppressedBy(s, holder, what)) continue;
        for (const x of auras) {
          const key = `${p}:${x.ability ?? x.card}:${x.m.mod}`;
          if (x.m.noStack && seen.has(key)) continue;
          if (what === "abilities" && p !== owner && abilityProof(s, mon)) continue;
          if (!matchMon(s, mon, x.m.on) || !holds(s, x)) continue;
          seen.add(key);
          out.push(x);
        }
      }
    }
  }
  return out;
}

/** The modifier's own "as long as …", seen from the Pokémon that has it. */
const holds = (s: GameState, { m, holder }: Sourced) =>
  !m.if || (!!holder && evalCond({ s, self: ownerOfMon(s, holder), thisId: holder.id }, m.if));

/** Amount of a modifier, seen from the Pokémon that has it. */
const modAmount = (s: GameState, x: Sourced, a: Amount) =>
  (typeof a === "number" ? a : x.holder ? evalAmount({ s, self: ownerOfMon(s, x.holder), thisId: x.holder.id }, a) : 0);

type Kind = Modifier["mod"];
type Mod<K extends Kind> = Extract<Modifier, { mod: K }>;

/**
 * Modifiers of one kind in effect on this Pokémon: from its Abilities, Tool and Energy (unless turned off), the
 * Stadium, and other Pokémon's auras. Only that kind's conditions are worked out, so a condition may itself ask
 * about another kind (remaining HP, attached Energy) without going round in circles.
 */
function modsOf<K extends Kind>(s: GameState, mon: InPlay, kind: K): Mod<K>[] {
  return sourcedMods(s, mon, kind).map((x) => x.m);
}

/** The same, with the card (and Ability) each one comes from. */
function sourcedMods<K extends Kind>(s: GameState, mon: InPlay, kind: K): (Sourced & { m: Mod<K> })[] {
  const out: Sourced[] = [];
  for (const what of SOURCES) {
    const raw = what === "abilities" ? rawAbilityMods(s, mon, kind) : mon.tool ? rawToolMods(s, mon, kind) : NONE;
    if (!raw.length) continue;
    const mine = raw.filter((x) => x.m.mod === kind && !x.m.aura);
    if (mine.length && !suppressedBy(s, mon, what)) for (const x of mine) if (holds(s, x)) out.push(x);
  }
  for (const x of stadiumMods(s, mon, kind)) if (holds(s, x)) out.push(x);
  for (const x of energyMods(s, mon)) if (x.m.mod === kind && holds(s, x)) out.push(x);
  const auras = auraMods(s, mon, kind);
  if (auras.length) out.push(...auras);
  return out as (Sourced & { m: Mod<K> })[];
}

/** Modifiers of the Special Energy attached to this Pokémon (Rocky Fighting Energy, Magnetic Metal Energy…). */
function energyMods(s: GameState, mon: InPlay): Sourced[] {
  if (!mon.energy.some((e) => scriptOf(s.cards[e].key)?.energy?.modifiers)) return NONE;
  return mon.energy.flatMap((e) => {
    const key = s.cards[e].key;
    const sc = scriptOf(key)?.energy;
    if (!sc?.modifiers || (sc.holder && !matchMon(s, mon, sc.holder))) return [];
    return sc.modifiers.map((m) => ({ m, card: key, holder: mon }));
  });
}

/**
 * Prize cards the opponent takes when this Pokémon is Knocked Out by their attack, after Tools and Special
 * Energy that change it (Lillie's Pearl, Legacy Energy). Marks once-per-game effects as used when `use`.
 */
export function prizesFor(s: GameState, mon: InPlay, base: number, use = false, attacker?: InPlay | null): number {
  let n = base;
  const owner = ownerOfMon(s, mon);
  for (const { m, card: key } of sourcedMods(s, mon, "prizeDelta")) {
    if (m.from && !(attacker && matchMon(s, attacker, m.from))) continue;
    if (m.oncePerGame) {
      const k = `${owner}:${card(key).nameEn}`;
      if (s.usedOnce?.includes(k)) continue;
      if (use) (s.usedOnce ??= []).push(k);
    }
    n += m.amount;
  }
  return Math.max(0, n);
}

/**
 * Prize cards `taker` takes on top of the usual for Knocking Out `mon` (their opponent's): an Ability of the
 * attacking Pokémon, or an effect in play this turn ("take 1 more Prize card"). `byDamage`: by an attack's damage.
 */
export function bonusPrizes(s: GameState, taker: PlayerId, mon: InPlay, byDamage: boolean, attacker: InPlay | null): number {
  let n = 0;
  const wasActive = s.players[other(taker)].active === mon;
  for (const e of s.effects) {
    if (e.kind !== "extraPrize" || e.player !== taker || e.turn !== s.turn) continue;
    if (e.mon ? e.mon === mon.id : byDamage && wasActive && attacker && matchMon(s, attacker, e.from)) n += e.amount;
  }
  if (byDamage && attacker) for (const m of modsOf(s, attacker, "extraPrize")) if (matchMon(s, mon, m.vs)) n += m.amount;
  return n;
}

export function maxHp(s: GameState, mon: InPlay): number {
  let hp = topCard(s, mon).hp;
  for (const x of sourcedMods(s, mon, "hp")) hp += modAmount(s, x, x.m.amount);
  return hp;
}

/** Damage counters Poison puts on this Pokémon during Pokémon Checkup. */
export const poisonCounters = (s: GameState, mon: InPlay) =>
  modsOf(s, mon, "poisonMore").reduce((n, m) => n + m.counters, mon.conditionCounters?.Poisoned ?? 1);

export function retreatCost(s: GameState, p: PlayerId, mon: InPlay): number {
  if (modsOf(s, mon, "retreatZero").some((m) => m.scope === "self")) return 0;
  for (const other_ of inPlay(s.players[p])) {
    for (const m of modsOf(s, other_, "retreatZero")) {
      if (m.scope === "ownPokemon" && matchMon(s, mon, m.filter)) return 0;
    }
  }
  let cost = topCard(s, mon).retreat;
  for (const m of modsOf(s, mon, "retreatDelta")) cost += m.amount;
  for (const e of s.effects) if (e.kind === "costMore" && e.mon === mon.id && e.turn === s.turn) cost += e.retreat;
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
    for (const m of modsOf(s, oppActive, "itemLock")) {
      if ((!tool || m.tools)) return `${topCard(s, oppActive).nameId} milik lawan memblokir kartu Barang${m.tools ? " dan Alat Pokémon" : ""}`;
    }
  }
  return null;
}

/** Is this lasting effect on `mon`: bound to it, or on all of its owner's Pokémon that match `team`? */
const onMon = (s: GameState, e: { player: PlayerId; turn: number; mon?: string; team?: Filter }, mon: InPlay) =>
  (e.turn === s.turn || e.turn === UNTIL_LEAVES) && (e.team ? ownerOfMon(s, mon) === e.player && matchMon(s, mon, e.team) : e.mon === mon.id);

/** Why player p can't play this card from their hand (`evolving`: onto a Pokémon), or null. */
export function playLockReason(s: GameState, p: PlayerId, uid: string, evolving = false): string | null {
  if (s.effects.some((e) => e.kind === "playLock" && e.player === p && e.turn === s.turn && (!e.evolve || evolving) && matchCard(s, uid, e.cards))) {
    return "Kamu tidak bisa memainkan kartu itu giliran ini";
  }
  for (const mon of inPlay(s.players[other(p)])) {
    if (modsOf(s, mon, "playLock").some((m) => matchCard(s, uid, m.cards))) return `${topCard(s, mon).nameId} milik lawan memblokir kartu itu`;
  }
  return null;
}

/** Why this Energy can't be attached from the hand to this Pokémon, or null. */
export function energyBlockedReason(s: GameState, uid: string, mon: InPlay): string | null {
  const only = scriptOf(s.cards[uid].key)?.energy?.attachTo;
  if (only && !matchMon(s, mon, only)) return "Energi ini tidak bisa dipasang pada Pokémon itu";
  const locked = playLockReason(s, s.cards[uid].owner, uid);
  if (locked) return locked;
  if (s.effects.some((e) => e.kind === "energyLock" && e.mon === mon.id && e.turn === s.turn)) return "Energi tidak bisa dipasang dari tangan pada Pokémon ini giliran ini";
  return null;
}

/** Is this Pokémon an Antique Fossil right now (not something that evolved from one)? */
export const isFossilMon = (s: GameState, mon: InPlay) => isFossil(card(s.cards[mon.stack[mon.stack.length - 1]].key));

export function cantRetreatReason(s: GameState, mon: InPlay): string | null {
  if (isFossilMon(s, mon)) return "Fosil tidak bisa Mundur";
  return s.effects.some((e) => e.kind === "cantRetreat" && onMon(s, e, mon))
    ? "Pokémon ini tidak bisa Mundur giliran ini"
    : null;
}

/** Why this Pokémon can't use an attack now (the attack named `attack`, or any), or null. Coin-flip locks don't stop it here. */
export function cantAttackReason(s: GameState, mon: InPlay, attack?: string): string | null {
  const lock = s.effects.find((e) => e.kind === "cantAttack" && onMon(s, e, mon) && !e.flip && (!e.attack || e.attack === attack));
  if (!lock || lock.kind !== "cantAttack") return hasMod(s, mon, "cantAttack") ? "Pokémon ini belum memenuhi syarat untuk menyerang" : null;
  return lock.attack ? `${lock.attack} tidak bisa dipakai giliran ini` : "Pokémon ini tidak bisa menyerang giliran ini";
}

/** "Must flip a coin to attack; if tails, the attack doesn't happen": how many coins, all of which must be heads. */
export const flipsToAttack = (s: GameState, mon: InPlay) =>
  s.effects.reduce((n, e) => (e.kind === "cantAttack" && onMon(s, e, mon) && e.flip ? n + e.flip : n), 0);

/**
 * The effects (not the damage) of an attack by `attacker`'s owner can't touch
 * `mon`: a "prevent all damage and effects" shield from its own attack, or a
 * card that prevents effects of attacks. Only the opponent's attacks.
 */
/** Special Conditions this Pokémon can't be affected by (an `immuneConditions` modifier). */
export function immuneTo(s: GameState, mon: InPlay, c: SpecialCondition): boolean {
  return isFossilMon(s, mon) || modsOf(s, mon, "immuneConditions").some((m) => (!m.conditions || m.conditions.includes(c)));
}

export function attackEffectsBlocked(s: GameState, attackerOwner: PlayerId, mon: InPlay, attacker?: InPlay): boolean {
  if (ownerOfMon(s, mon) === attackerOwner) return false;
  const by = (from?: Filter) => !from || (!!attacker && matchMon(s, attacker, from));
  if (s.effects.some((e) => e.kind === "damageShield" && e.effects && onMon(s, e, mon) && by(e.from))) return true;
  return modsOf(s, mon, "preventAttackEffects").some((m) => by(m.from));
}

/** Weakness types, after effects like Fairy Zone that the attacker's side applies. */
export function weaknessesOf(s: GameState, defender: InPlay, attackerOwner: PlayerId): EnergyType[] {
  for (const e of [...s.effects].reverse()) {
    if (e.kind === "weakness" && e.mon === defender.id && e.turn >= s.turn) return e.to === "none" ? [] : [e.to];
  }
  for (const m of inPlay(s.players[attackerOwner])) {
    for (const mod of modsOf(s, m, "weaknessOverride")) {
      if (matchMon(s, defender, mod.filter) && !abilityProof(s, defender)) return [mod.to];
    }
  }
  return topCard(s, defender).weaknesses.map((w) => w.type);
}

/** Is a modifier of this kind in effect on any Pokémon in play (of `owner`, or of both players)? */
export const anyHasMod = (s: GameState, mod: Modifier["mod"], owner?: PlayerId) =>
  ([0, 1] as PlayerId[]).some((p) => (owner === undefined || owner === p) && inPlay(s.players[p]).some((m) => hasMod(s, m, mod)));

/** What Weakness multiplies damage by (Illumise: 3). */
export const weaknessTimes = (s: GameState) =>
  Math.max(2, ...[...inPlay(s.players[0]), ...inPlay(s.players[1])].flatMap((m) => modsOf(s, m, "weaknessTimes").map((x) => x.times)));

/** The Special Conditions a Pokémon keeps when it evolves or devolves: none, or Confused with Dizzying Valley. */
export function keptConditions(s: GameState, mon: InPlay): SpecialCondition[] {
  const st = stadiumOf(s);
  return st && scriptOf(st.key)?.stadium?.staysConfused ? mon.conditions.filter((c) => c === "Confused") : [];
}

/** Extra damage the attacker's attacks do to the opponent's Active (before W/R). */
export function attackerBonus(s: GameState, p: PlayerId, attacker: InPlay, defender: InPlay, attack?: string): DamagePart[] {
  const isEx = topCard(s, defender).suffix === "ex";
  const out: DamagePart[] = [];
  for (const x of sourcedMods(s, attacker, "damageDealt")) {
    const { m, card, ability } = x;
    if ((m.vsEx && !isEx) || !matchMon(s, defender, m.vs)) continue;
    const n = modAmount(s, x, m.amount);
    // Less damage (Intimidating Fang) shows as a reduction.
    if (n) out.push({ k: n > 0 ? "plus" : "minus", n: Math.abs(n), card, ...(ability ? { ability } : {}) });
  }
  for (const e of s.effects) {
    if (e.kind === "damageBoost" && e.player === p && e.turn === s.turn && (!e.vsEx || isEx) && (!e.from || matchMon(s, attacker, e.from))
      && (!e.vs || matchMon(s, defender, e.vs)) && (!e.mon || e.mon === attacker.id) && (!e.attack || e.attack === attack)) {
      out.push({ k: e.amount < 0 ? "minus" : "plus", n: Math.abs(e.amount), card: e.source ?? "" });
    }
    if (e.kind === "weaken" && e.mon === attacker.id && e.turn === s.turn) out.push({ k: "minus", n: e.amount, card: e.source ?? "" });
  }
  return out;
}

/** Extra damage this Pokémon's attacks do to the opponent's Benched Pokémon. */
export const benchBonus = (s: GameState, attacker: InPlay): DamagePart[] => sourcedMods(s, attacker, "benchDamageDealt")
  .map(({ m, card, ability }) => ({ k: "plus", n: m.amount, card, ...(ability ? { ability } : {}) }));

/** Do this Pokémon's attacks ignore effects on the opponent's Active Pokémon, and its Resistance? */
export const piercing = (s: GameState, attacker: InPlay) => {
  const mods = modsOf(s, attacker, "pierce");
  return { effects: mods.length > 0, resistance: mods.some((m) => m.resistance) };
};

/** How many times the damage an effect heals from this Pokémon (Legendary Trench: 2). */
export const healTimes = (s: GameState, mon: InPlay) => modsOf(s, mon, "healMore").reduce((n, m) => n * m.times, 1);

/** Damage reduction on the defending Pokémon (after W/R). */
export function defenderReduction(s: GameState, defender: InPlay, attacker?: InPlay): { k: "minus"; n: number; card: string; ability?: string; discard?: boolean; atLeast?: number }[] {
  const own = !!attacker && ownerOfMon(s, attacker) === ownerOfMon(s, defender);
  return sourcedMods(s, defender, "damageTaken").flatMap(({ m, card, ability }) => ((!m.from || (attacker && matchMon(s, attacker, m.from)))
    && !(own && (m.from || m.aura || m.oppOnly))
    ? [{ k: "minus" as const, n: m.amount, card, ...(ability ? { ability } : {}), ...(m.discard ? { discard: true } : {}), ...(m.atLeast ? { atLeast: m.atLeast } : {}) }]
    : [])).sort((a, b) => (a.atLeast ?? 0) - (b.atLeast ?? 0)); // "if that damage is 200 or more" looks at what's left
}

/**
 * Lasting shields on the defending Pokémon against this attacker (after
 * W/R): a reduction (`amount`) or full prevention (no amount).
 */
export function damageShields(s: GameState, defender: InPlay, attacker: InPlay): { amount?: number; upTo?: number; card: string }[] {
  return s.effects.flatMap((e) =>
    e.kind === "damageShield" && onMon(s, e, defender) && (!e.from || matchMon(s, attacker, e.from)) && !(e.team && ownerOfMon(s, attacker) === e.player)
      ? [{ ...(e.amount !== undefined ? { amount: e.amount } : {}), ...(e.upTo !== undefined ? { upTo: e.upTo } : {}), card: e.source ?? "" }]
      : []);
}

/** Extra damage this Pokémon takes from attacks now (after W/R), per card that caused it. */
export function vulnerability(s: GameState, defender: InPlay): { amount: number; card: string }[] {
  return s.effects.flatMap((e) => (e.kind === "vulnerable" && e.mon === defender.id && e.turn === s.turn ? [{ amount: e.amount, card: e.source ?? "" }] : []));
}

/**
 * Counters placed on the attacker when this Pokémon takes `damage`, per card that places them: in the Active Spot
 * (Punk Helmet), or anywhere for an attack's "if this Pokémon is damaged by an attack" and `anywhere` modifiers.
 */
export function retaliation(s: GameState, defender: InPlay, damage: number, active: boolean): { counters: number; card: string; ability?: string; discard?: boolean }[] {
  const lasting = s.effects.flatMap((e) => (e.kind === "retaliate" && e.mon === defender.id && e.turn === s.turn
    ? [{ counters: e.counters === "damage" ? damage / 10 : e.counters, card: e.source }] : []));
  return [...lasting, ...sourcedMods(s, defender, "counterOnDamaged").flatMap((x) => {
    const { m, card, ability } = x;
    if (!(active || m.anywhere) || !matchMon(s, defender, m.filter)) return [];
    const counters = modAmount(s, x, m.counters);
    return counters > 0 ? [{ counters, card, ...(ability ? { ability } : {}), ...(m.discard ? { discard: true } : {}) }] : [];
  })];
}

// --------------------------------------------------- conditions & amounts

/** "Another of your Pokémon": not the one in variable `exclude`, nor the one the card in it is attached to. */
export function excludes(env: Env, exclude: string | undefined, m: InPlay): boolean {
  const not = exclude ? env.frame?.vars[exclude] ?? [] : [];
  return not.some((x) => x === m.id || m.energy.includes(x) || toolsOf(m).includes(x));
}

export interface Env {
  s: GameState;
  self: PlayerId;
  thisId: string | null;
  frame?: Frame;
  /** Previewing an attack before it's used (no frame yet): which one. */
  attackIndex?: number;
  /** Previewing: the Pokémon its `select` steps will name ("me", "the opponent's Active"), already known. */
  known?: Record<string, InPlay>;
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
    const index = env.frame ? attackIndexOf(env.frame) : env.attackIndex;
    if (!me || index === undefined) return false;
    const atk = attacksOf(s, me).find((a) => a.index === index)?.data;
    return attachedProvides(s, me).length - (atk?.cost.length ?? 0) >= c.thisExtraEnergy;
  }
  if ("koDuringOpponentsLastTurn" in c) {
    const any = c.koDuringOpponentsLastTurn === "any";
    if (c.filter) return (s.kos ?? []).some((k) => k.player === self && k.turn === s.turn - 1 && (any || k.byAttack) && matchData(asPokemon(k.key), c.filter!));
    const at = any ? s.koTurn : s.koByAttackTurn ?? s.koTurn;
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
  if ("compare" in c) {
    const [a, b] = c.compare.map((x) => evalAmount(env, x));
    return { same: a === b, different: a !== b, more: a > b, fewer: a < b, atLeast: a >= b, atMost: a <= b }[c.is];
  }
  if ("usedLastTurn" in c) {
    return (s.attackLog ?? []).some((x) => x.player === self && x.turn === s.turn - 2 && (c.usedLastTurn === true || x.name === c.usedLastTurn)
      && (c.by === "any" || (x.mon === env.thisId) === (c.by === "this")) && (!c.filter || matchData(asPokemon(x.key), c.filter)));
  }
  if ("playedMatching" in c) return s.current === self && (s.flags.playedKeys ?? []).some((k) => matchData(card(k), c.playedMatching));
  if ("stadiumIs" in c) return !!s.stadium && matchCard(s, s.stadium, c.stadiumIs);
  if ("weakToOppActive" in c) {
    const foe = me ? s.players[other(ownerOfMon(s, me))].active : null;
    if (!me || !foe) return false;
    const types = typesOf(s, foe);
    return weaknessesOf(s, me, ownerOfMon(s, foe)).some((t) => types.includes(t));
  }
  if ("faceDownPrizes" in c) {
    const pl = s.players[whoIs(self, c.faceDownPrizes)];
    return pl.prizes.some((u) => !pl.prizesUp?.includes(u));
  }
  if ("attackKO" in c) return !!s.players[other(self)].active?.koByDamage;
  throw new Error(`Unknown condition ${JSON.stringify(c)}`);
}

/** The cards of a zone source: the top / bottom `count` of the deck for deckTop / deckBottom. */
export function zoneCards(env: Env, pl: { deck: string[]; hand: string[]; discard: string[] }, src: CardSource): string[] {
  if (src.zone === "deckTop") return pl.deck.slice(0, evalAmount(env, src.count ?? 1));
  if (src.zone === "deckBottom") return pl.deck.slice(Math.max(0, pl.deck.length - evalAmount(env, src.count ?? 1)));
  return pl[src.zone];
}

/** Attack frames store their attack index in vars.__attack. */
export const attackIndexOf = (f: Frame) => Number(f.vars.__attack?.[0] ?? -1);

/** The Pokémon in play a source names. */
export function sourceMons(env: Env, src: PokemonSource): InPlay[] {
  const { s } = env;
  const mons = monsIn(s, env.self, src.pokemon, env.thisId)
    .filter((m) => !(src.notThis && m.id === env.thisId) && !excludes(env, src.exclude, m) && matchMon(s, m, src.filter));
  if (!src.leastHp || !mons.length) return mons;
  const left = (m: InPlay) => maxHp(s, m) - m.damage;
  const least = Math.min(...mons.map(left));
  return mons.filter((m) => left(m) === least);
}

/** The cards of `zone` a source names. */
export function sourceCards(env: Env, src: CardSource, zone: string[]): string[] {
  const { s } = env;
  const me = env.thisId ? findAnywhere(s, env.thisId) : undefined;
  const types = src.typeOfThisEnergy
    ? new Set((me?.energy ?? []).filter((e) => matchCard(s, e, { basicEnergy: true })).flatMap((e) => provides(s, e))) : null;
  return zone.filter((u) => {
    const c = card(s.cards[u].key);
    return matchCard(s, u, src.filter) && (!types || (isPokemon(c) && c.types.some((t) => types.has(t))));
  });
}

function countSource(env: Env, src: CardSource | PokemonSource): number {
  if ("pokemon" in src) return sourceMons(env, src).length;
  const zone = zoneCards(env, env.s.players[whoIs(env.self, src.who)], src);
  return sourceCards(env, src, zone).filter((u) => u !== env.source).length;
}

export function evalAmount(env: Env, a: Amount): number {
  const { s, self } = env;
  if (typeof a === "number") return a;
  if ("count" in a) return (env.frame?.vars[a.count] ?? []).filter((u) => !a.filter || matchCard(s, u, a.filter)).length;
  if ("handSize" in a) return s.players[whoIs(self, a.handSize)].hand.filter((u) => u !== env.source).length;
  if ("countCards" in a) return countSource(env, a.countCards);
  if ("countCounters" in a) return monsIn(s, self, a.countCounters, env.thisId).filter((m) => matchMon(s, m, a.filter)).reduce((n, m) => n + m.damage / 10, 0);
  if ("energyTypes" in a) {
    const basics = monsIn(s, self, a.energyTypes, env.thisId).flatMap((m) => m.energy).filter((e) => matchCard(s, e, { basicEnergy: true }));
    return new Set(basics.flatMap((e) => provides(s, e))).size;
  }
  if ("dealt" in a) return Number(env.frame?.vars.__dealt?.[0] ?? 0);
  if ("damagedLastTurn" in a) {
    const hit = env.thisId ? findAnywhere(s, env.thisId)?.lastHit : undefined;
    return hit && hit.turn === s.turn - 1 ? hit.amount : 0;
  }
  if ("prizesTakenLastTurn" in a) {
    const who = whoIs(self, a.prizesTakenLastTurn);
    // Their last turn: the one before this, or during their own turn the one before the opponent's.
    const turn = s.turn - (s.current === who ? 2 : 1);
    return (s.prizeLog ?? []).filter((x) => x.player === who && x.turn === turn).reduce((n, x) => n + x.count, 0);
  }
  if ("pokemonTypes" in a) {
    return new Set((env.frame?.vars[a.pokemonTypes] ?? []).flatMap((u) => { const c = card(s.cards[u].key); return isPokemon(c) ? c.types : []; })).size;
  }
  if ("hpOf" in a) {
    const uid = env.frame?.vars[a.hpOf]?.[0];
    const c = uid ? card(s.cards[uid].key) : null;
    return c && isPokemon(c) ? c.hp : 0;
  }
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
    return monsIn(s, self, a.countEnergy, env.thisId).filter((m) => matchMon(s, m, a.filter))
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

/** A condition about a choice, a count or a coin of the effect itself: unknown before it's used. */
export const hangsOnChoice = (c: Cond) => /"(varNotEmpty|varMatches|isActive|heads|num|count)":/.test(JSON.stringify(c));

/**
 * An Amount worked out ahead of time, for showing an attack's damage before
 * it's used. Parts that depend on a choice or a coin (a discarded count, a
 * picked number, flips) aren't known yet: a sum keeps its known parts and is
 * marked `more` ("200+"); anything else unknown gives null.
 */
export function peekAmount(env: Env, a: Amount): { n: number; more: boolean } | null {
  if (typeof a === "number") return { n: a, more: false };
  if ("counters" in a) {
    const m = env.known?.[a.counters];
    return m ? { n: m.damage / 10, more: false } : null;
  }
  if ("count" in a || "num" in a || "flipsUntilTails" in a || "heads" in a || "dealt" in a || "pokemonTypes" in a || "hpOf" in a) return null;
  if ("plus" in a) {
    const parts = a.plus.map((x) => peekAmount(env, x));
    if (parts.every((x) => !x)) return null;
    return { n: parts.reduce((t, x) => t + (x?.n ?? 0), 0), more: parts.some((x) => !x || x.more) };
  }
  if ("minus" in a) {
    const [x, y] = a.minus.map((v) => peekAmount(env, v));
    return x && y && !x.more && !y.more ? { n: Math.max(0, x.n - y.n), more: false } : null;
  }
  if ("times" in a || "min" in a) {
    const parts = ("times" in a ? a.times : a.min).map((x) => peekAmount(env, x));
    if (parts.some((x) => !x || x.more)) return null;
    const ns = parts.map((x) => x!.n);
    return { n: "times" in a ? ns[0] * ns[1] : Math.min(...ns), more: false };
  }
  if ("ifThen" in a) {
    // It hangs on a choice or a coin ("you may … If you do, 120 more damage"): at least the smaller of the two.
    if (hangsOnChoice(a.ifThen)) {
      const parts = [a.then, a.else].map((x) => peekAmount(env, x));
      return parts.some((x) => !x) ? null : { n: Math.min(...parts.map((x) => x!.n)), more: true };
    }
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
