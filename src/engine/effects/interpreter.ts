/**
 * Runs card effects (Step lists) against the game state. An effect lives in
 * GameState.frames while it resolves; when a step needs a decision it pushes
 * an effect prompt and the frame waits there. resolvePrompt writes the answer
 * into the frame's vars and drain() resumes it. Everything is plain data, so
 * an effect can pause across requests (or a server restart) mid-resolution.
 */

import { card, isEnergy, isPokemon, pokemonForm, printedDamage } from "../catalog";
import { attackAgain, canPayCost, dealAttackDamage, finishTurn, previewSteps, prizeSlots, resolveKnockOuts, takeMorePrizes } from "../combat";
import { energyFromHand, fireTriggers, movedIn } from "./triggers";
import { assert, cardsOf, draw, findInPlay, inPlay, leaveActiveEffects, newInPlay, pushPrompt, removeFromHand, toolsOf, topCard, type Ctx } from "../core";
import { flipCoin, shuffle } from "../rng";
import {
  other, UNTIL_LEAVES, type ActiveEffect, type Frame, type GameState, type InPlay, type PlayerId, type Prompt, type PromptChoice, type SpecialCondition,
} from "../types";
import {
  anyHasMod, healTimes, keptConditions, sourceCards, sourceMons, toolLimit,
  attackIndexOf, attachedProvides, attackEffectsBlocked, benchLimit, evalAmount, evalCond, evolvesOnto, findAnywhere, hasMod, immuneTo, matchCard, matchData, matchMon, maxHp, monsIn, ownerOfMon, provides, rareCandyBasics, scriptOf, skipsFrom, stadiumCards, stadiumOf, trainerProof, whoIs, zoneCards, type Env,
} from "./query";
import { missingRequiredChoice } from "./playability";
import type { Destination, Source, Step } from "./types";

// ------------------------------------------------------------------ frames

export function pushFrame(
  ctx: Ctx,
  f: { player: PlayerId; kind: Frame["kind"]; source: string; thisId: string | null; steps: Step[]; vars?: Frame["vars"]; preset?: Frame["preset"] },
): void {
  ctx.s.frames.push({
    id: ctx.s.nextPromptId++, player: f.player, kind: f.kind, source: f.source, thisId: f.thisId,
    blocks: [{ steps: f.steps, pc: 0 }], vars: f.vars ?? {}, ...(f.preset ? { preset: { ...f.preset } } : {}),
  });
}

const envOf = (ctx: Ctx, f: Frame): Env => ({ s: ctx.s, self: f.player, thisId: f.thisId, frame: f, ctx });

/** Execute frames until one waits for a decision or all are done. */
export function runFrames(ctx: Ctx): void {
  const s = ctx.s;
  while (s.frames.length && !s.pending.length && s.phase !== "finished") {
    const f = s.frames[s.frames.length - 1];
    const b = f.blocks[f.blocks.length - 1];
    if (!b) {
      s.frames.pop();
      frameDone(ctx, f);
      continue;
    }
    if (b.pc >= b.steps.length) {
      if (b.loop && ++b.loop.i < b.loop.items.length) {
        f.vars[b.loop.as] = [b.loop.items[b.loop.i]];
        b.pc = 0;
      } else {
        f.blocks.pop();
      }
      continue;
    }
    // Advance first: a step that waits has its answer stored by resolveEffectPrompt.
    const step = b.steps[b.pc++];
    exec(ctx, f, step);
  }
}

function frameDone(ctx: Ctx, f: Frame): void {
  if (f.kind === "attack") {
    // "Attach this card from your discard pile to that Pokémon after attacking."
    const me = f.thisId ? findAnywhere(ctx.s, f.thisId) : undefined;
    for (const e of f.vars.__return ?? []) {
      const pl = ctx.s.players[ctx.s.cards[e].owner];
      if (!me || !pl.discard.includes(e)) continue;
      if (scriptOf(ctx.s.cards[e].key)?.energy?.returnAfterAttack === "hand") {
        moveCards(ctx, [e], "hand");
        continue;
      }
      pl.discard = pl.discard.filter((x) => x !== e);
      me.energy.push(e);
      ctx.ev.push({ t: "attach", player: f.player, card: e, target: me.id });
    }
    if (!attackAgain(ctx, f.player, me, Number(f.vars.__attack?.[0] ?? -1))) finishTurn(ctx, f.player, true);
    return;
  }
  // Effects during the main phase can Knock Out Pokémon (e.g. moved damage counters).
  resolveKnockOuts(ctx, undefined, ctx.s.continuation === "promote");
  // "… their turn ends" (Lumiose City): once the effect is done, like ending the turn by hand.
  // A delayed effect can end the opponent's turn (Hypno).
  if (f.vars.__endTurn && ctx.s.phase === "playing" && (ctx.s.current === f.player || f.kind === "later") && !ctx.s.continuation) {
    finishTurn(ctx, ctx.s.current);
    return;
  }
  // Between an attack and Checkup (a triggered effect): promoting waits for the usual step after Checkup.
  if (ctx.s.phase !== "playing" || ctx.s.continuation === "checkup") return;
  for (const q of [other(f.player), f.player]) {
    const pl = ctx.s.players[q];
    if (!pl.active && pl.bench.length && !ctx.s.pending.some((x) => x.kind === "promote" && x.player === q)) {
      pushPrompt(ctx, { kind: "promote", player: q });
    }
  }
}

// ---------------------------------------------------------------- prompts

/** The step a frame is waiting on (the one just before its program counter). */
function waitingStep(f: Frame): Step {
  const b = f.blocks[f.blocks.length - 1];
  return b.steps[b.pc - 1];
}

export function resolveEffectPrompt(ctx: Ctx, prompt: Prompt, choice: PromptChoice): void {
  const f = ctx.s.frames[ctx.s.frames.length - 1];
  assert(f && "frame" in prompt && f.id === prompt.frame, "Efek itu sudah tidak berjalan");
  const step = waitingStep(f);
  if (prompt.kind === "effectChoose" && choice.kind === "effectChoose") {
    const picks = choice.picks;
    assert(Array.isArray(picks) && new Set(picks).size === picks.length, "Kartu yang sama dipilih dua kali");
    assert(picks.every((x) => prompt.options.includes(x)), "Pilihan itu tidak tersedia");
    assert(picks.length >= prompt.min && picks.length <= prompt.max,
      prompt.min === prompt.max ? `Pilih ${prompt.min}` : `Pilih ${prompt.min}–${prompt.max}`);
    if (prompt.distinct) assert(new Set(picks.map((u) => card(ctx.s.cards[u].key).nameEn)).size === picks.length, "Pilih kartu dengan nama yang berbeda");
    const st = step as Extract<Step, { op: "choose" }>;
    f.vars[st.as] = st.ordered ? [...picks].reverse() : [...picks]; // moved to the deckTop one by one: the last goes on top
  } else if (prompt.kind === "effectDistribute" && choice.kind === "effectDistribute") {
    const picks = choice.picks;
    assert(Array.isArray(picks) && picks.every((x) => prompt.options.includes(x)), "Pilihan itu tidak tersedia");
    assert(picks.length >= prompt.min && picks.length <= prompt.max,
      prompt.min === prompt.max ? `Taruh ${prompt.min} penanda kerusakan` : `Taruh ${prompt.min}–${prompt.max} penanda kerusakan`);
    assert(!prompt.maxTargets || new Set(picks).size <= prompt.maxTargets, `Paling banyak ${prompt.maxTargets} Pokémon`);
    f.vars[(step as Extract<Step, { op: "distribute" }>).as] = [...picks];
  } else if (prompt.kind === "effectNumber" && choice.kind === "effectNumber") {
    const v = choice.value;
    assert(Number.isInteger(v) && v >= prompt.min && v <= prompt.max, `Pilih angka dari ${prompt.min} sampai ${prompt.max}`);
    assert((v - prompt.min) % (prompt.step ?? 1) === 0, `Pilih kelipatan ${prompt.step}`);
    f.vars[(step as Extract<Step, { op: "chooseNumber" }>).as] = [String(v)];
  } else if (prompt.kind === "effectPrize" && choice.kind === "effectPrize") {
    assert(prompt.slots.includes(choice.slot), "Pilih kartu Hadiah yang masih tertutup");
    const pl = ctx.s.players[prompt.owner];
    f.vars[(step as Extract<Step, { op: "choosePrize" }>).as] = [pl.prizes[prizeSlots(pl).indexOf(choice.slot)]];
  } else if (prompt.kind === "effectConfirm" && choice.kind === "effectConfirm") {
    if (step.op === "flip") { // Backtrack Badge: ignore those coins and flip them all again
      if (!choice.yes) return;
      const badge = reflipKey(ctx.s, f);
      if (badge) ctx.s.flags.abilitiesUsed.push(badge);
      f.blocks[f.blocks.length - 1].pc--;
      return;
    }
    if (step.op === "may") {
      if (step.as) f.vars[step.as] = choice.yes ? ["1"] : [];
      const branch = choice.yes ? step.then : step.else;
      if (branch?.length) f.blocks.push({ steps: branch, pc: 0 });
    } else if (!choice.yes) f.blocks = [];
  } else if (prompt.kind === "effectOption" && choice.kind === "effectOption") {
    assert(Number.isInteger(choice.index) && choice.index >= 0 && choice.index < prompt.options.length, "Pilihan itu tidak tersedia");
    if (step.op === "oneOf") {
      f.blocks.push({ steps: openOptions(envOf(ctx, f), step)[choice.index].steps, pc: 0 });
      return;
    }
    const picked = (f.vars.__options ?? [])[choice.index];
    delete f.vars.__options;
    if (step.op === "cure") {
      const mon = targetOf(ctx.s, f, step.target);
      if (mon) removeCondition(ctx, mon, picked as SpecialCondition);
      return;
    }
    if (step.op === "lockAttack") {
      lockAttack(ctx, f, picked);
      return;
    }
    const [key, i] = picked.split("#");
    runCopiedAttack(ctx, f, key, Number(i));
  } else {
    throw new Error("unreachable: prompt kind mismatch");
  }
}

type OneOf = Extract<Step, { op: "oneOf" }>;
/** The options of a "Choose 1:" that can be chosen now. */
const openOptions = (env: Env, step: OneOf) => step.options.filter((o) => !o.if || evalCond(env, o.if));

/** "During your opponent's next turn, the Defending Pokémon can't use that attack." */
function lockAttack(ctx: Ctx, f: Frame, attack: string): void {
  const def = ctx.s.players[other(f.player)].active;
  if (def) ctx.s.effects.push({ kind: "cantAttack", player: other(f.player), turn: ctx.s.turn + 1, mon: def.id, attack });
}

const CONDITION_ID: Record<SpecialCondition, string> = { Asleep: "Tertidur", Burned: "Terbakar", Confused: "Bingung", Paralyzed: "Lumpuh", Poisoned: "Keracunan" };

/** The unused Backtrack Badge that lets this attack's coins be flipped again: its usage key for this turn. */
function reflipKey(s: GameState, f: Frame): string | null {
  const me = f.kind === "attack" && f.thisId ? findAnywhere(s, f.thisId) : undefined;
  if (!me || !hasMod(s, me, "reflip")) return null;
  return toolsOf(me).map((t) => `${t}:reflip`).find((k) => !s.flags.abilitiesUsed.includes(k)) ?? null;
}

function removeCondition(ctx: Ctx, mon: InPlay, c: SpecialCondition): void {
  mon.conditions = mon.conditions.filter((x) => x !== c);
  ctx.ev.push({ t: "condition", target: mon.id, condition: c, removed: true });
}

/** The Stadium's "whenever any player puts a Pokémon onto their Bench during their turn" (Risky Ruins). */
export function stadiumOnBench(ctx: Ctx, p: PlayerId, mon: InPlay): void {
  const s = ctx.s;
  if (s.phase !== "playing" || s.current !== p) return;
  const st = stadiumOf(s);
  const ob = st && scriptOf(st.key)?.stadium?.onBench;
  if (!st || !ob || !matchMon(s, mon, ob.to)) return;
  pushFrame(ctx, { player: p, kind: "stadium", source: st.uid, thisId: mon.id, steps: ob.steps });
}

/**
 * A Bench over the limit (Area Zero Underdepths left play, or its Tera Pokémon did): that player discards
 * Benched Pokémon down to the limit, the turn player first. True when it asked.
 */
export function enforceBenchLimit(ctx: Ctx): boolean {
  const s = ctx.s;
  if (s.phase !== "playing") return false;
  // "If this Ability goes away, discard Pokémon Tools from those Pokémon until only 1 remains on each."
  for (const p of [s.current, other(s.current)]) {
    const over = inPlay(s.players[p]).find((m) => toolsOf(m).length > toolLimit(s, m));
    if (!over) continue;
    pushFrame(ctx, {
      player: p, kind: "stadium", source: over.tool!, thisId: over.id, steps: [
        { op: "choose", as: "x", from: { attachedTo: "this", tools: true }, min: 1, max: 1, label: "Buang 1 Alat Pokémon (maksimal 1)" },
        { op: "move", cards: { var: "x" }, to: "discard" },
      ],
    });
    return true;
  }
  for (const p of [s.current, other(s.current)]) {
    const excess = s.players[p].bench.length - benchLimit(s, p);
    if (excess <= 0) continue;
    pushFrame(ctx, {
      player: p, kind: "stadium", source: s.stadium ?? s.players[p].bench[0].stack[0], thisId: null, steps: [
        { op: "choose", as: "x", from: { pokemon: "myBench" }, min: excess, max: excess, label: `Buang ${excess} Pokémon dari Bangku (maksimal ${benchLimit(s, p)})` },
        { op: "discardPokemon", target: { var: "x" } },
      ],
    });
    return true;
  }
  return false;
}

/** "Use it as this attack": the copied attack's steps run next, in this attack frame, for this Pokémon. */
function runCopiedAttack(ctx: Ctx, f: Frame, key: string, i: number): void {
  const c = card(key);
  if (!isPokemon(c) || !c.attacks[i]) return;
  ctx.ev.push({ t: "attack", player: f.player, pokemon: f.thisId ?? "", index: i, name: c.attacks[i].name });
  f.vars.__attackName = [c.attacks[i].name];
  const steps = scriptOf(key)?.attacks?.[i]?.steps ?? [{ op: "mainDamage" as const, amount: printedDamage(c.attacks[i].damage) }];
  f.blocks.push({ steps, pc: 0 });
}

// ---------------------------------------------------------------- sources

type Zone = Extract<Prompt, { kind: "effectChoose" }>["zone"];

/** A searched deck as the player sees it: what can be taken first, then the rest; like cards together (by name). */
function sortedForSearch(s: GameState, deck: string[], takeable: Set<string>): string[] {
  const name = (u: string) => card(s.cards[u].key).nameId;
  return [...deck].sort((a, b) => Number(takeable.has(b)) - Number(takeable.has(a)) || name(a).localeCompare(name(b)) || s.cards[a].key.localeCompare(s.cards[b].key));
}

export function optionsFor(env: Env, src: Source): { options: string[]; zone: Zone; shown?: string[] } {
  const { s, self } = env;
  if ("var" in src) {
    const options = (env.frame?.vars[src.var] ?? []).filter((x) => {
      if (!src.filter) return true;
      const mon = findAnywhere(s, x);
      return mon ? matchMon(s, mon, src.filter) : !!s.cards[x] && matchCard(s, x, src.filter);
    });
    return { options, zone: options.some((x) => findAnywhere(s, x)) ? "pokemon" : "hand" };
  }
  if ("evolutionOf" in src) {
    const base = src.evolutionOf === "this" ? (env.thisId ? findAnywhere(s, env.thisId) : undefined) : findAnywhere(s, env.frame?.vars[src.evolutionOf.var]?.[0] ?? "");
    const zone = s.players[self][src.zone];
    const options = zone.filter((u) => { const c = card(s.cards[u].key); return !!base && evolvesOnto(s, c, base) && matchCard(s, u, src.filter); });
    return { options, zone: src.zone, ...(src.zone === "deck" ? { shown: sortedForSearch(s, zone, new Set(options)) } : {}) };
  }
  if ("zone" in src) {
    const pl = s.players[whoIs(self, src.who)];
    const zone = zoneCards(env, pl, src);
    const options = sourceCards(env, src, zone);
    const looked = src.zone === "deckTop" || src.zone === "deckBottom";
    return {
      options,
      zone: looked ? "deck" : src.zone as Zone,
      // Looking at the top (bottom) of the deck: the player sees those cards, even the ones they can't take.
      ...(looked ? { shown: [...zone] } : {}),
      // Looking at the opponent's hand ("your opponent reveals their hand"): every card is shown.
      ...(src.zone === "hand" && whoIs(self, src.who) !== self ? { shown: [...zone] } : {}),
      // Searching the whole deck: the player sees all of it (to work out what's in the Prize cards), but can
      // only take what the effect allows. Sorted, not in deck order: the search shows what's there, not where.
      ...(src.zone === "deck" ? { shown: sortedForSearch(s, zone, new Set(options)) } : {}),
    };
  }
  if ("pokemon" in src) {
    return { options: sourceMons(env, src).map((m) => m.id), zone: "pokemon" };
  }
  if ("attachedTo" in src) {
    const mons = (typeof src.attachedTo === "string"
      ? monsIn(s, self, src.attachedTo, env.thisId)
      : (env.frame?.vars[src.attachedTo.var] ?? []).map((id) => findAnywhere(s, id)).filter((m): m is InPlay => !!m))
      .filter((m) => !src.notThis || m.id !== env.thisId);
    const kind = (e: string) => { const c = card(s.cards[e].key); return c.category === "Energy" ? c.energyType : null; };
    const energy = src.tools === true ? [] : mons.flatMap((m) => m.energy)
      .filter((e) => (!src.energy || provides(s, e).includes(src.energy)) && (!src.special || kind(e) === "Special") && (!src.basic || kind(e) === "Basic"));
    const tools = src.tools ? mons.flatMap(toolsOf) : [];
    return { options: [...tools, ...energy], zone: "energy" };
  }

  if ("rareCandyBasic" in src) return { options: rareCandyBasics(s, self).map((m) => m.id), zone: "pokemon" };
  if ("rareCandyStage2For" in src) {
    const basic = findAnywhere(s, env.frame?.vars[src.rareCandyStage2For]?.[0] ?? "");
    const top = basic ? topCard(s, basic) : null;
    return {
      options: top ? s.players[self].hand.filter((u) => skipsFrom(card(s.cards[u].key), top)) : [],
      zone: "hand",
    };
  }
  throw new Error(`Unknown source ${JSON.stringify(src)}`);
}

// ------------------------------------------------------------ card moves

type Place = "hand" | "deck" | "discard" | "prizes" | "energy" | "tool";

/** Take a card out of wherever it is (zones, or attached to a Pokémon). */
function detach(s: GameState, uid: string): Place {
  const pl = s.players[s.cards[uid].owner];
  for (const z of ["hand", "deck", "discard", "prizes"] as const) {
    const i = pl[z].indexOf(uid);
    if (i >= 0) {
      pl[z].splice(i, 1);
      return z;
    }
  }
  for (const m of inPlay(pl)) {
    const i = m.energy.indexOf(uid);
    if (i >= 0) {
      m.energy.splice(i, 1);
      return "energy";
    }
    if (toolsOf(m).includes(uid)) {
      [m.tool, m.tool2] = [...toolsOf(m).filter((t) => t !== uid), null, null];
      return "tool";
    }
  }
  throw new Error(`Card ${uid} is not in a movable zone`);
}

export function moveCards(ctx: Ctx, uids: string[], to: Destination, reveal = false): void {
  const s = ctx.s;
  if (!uids.length) return;
  const owner = s.cards[uids[0]].owner;
  // Cards always go to their owner's zones: a pick from both sides (Tool Scrapper) moves as one batch per player.
  const others = uids.filter((u) => s.cards[u].owner !== owner);
  if (others.length) {
    moveCards(ctx, uids.filter((u) => s.cards[u].owner === owner), to, reveal);
    moveCards(ctx, others, to, reveal);
    return;
  }
  const pl = s.players[owner];
  let from: Place = "hand";
  const moved: string[] = [];
  for (const uid of uids) {
    if (to === "bench") {
      // Only Pokémon (a fossil is one in play), and only while there is room.
      if (pl.bench.length >= benchLimit(s, owner) || !pokemonForm(card(s.cards[uid].key)) || scriptOf(s.cards[uid].key)?.onlyBy) continue;
      from = detach(s, uid);
      const mon = newInPlay(s, uid);
      pl.bench.push(mon);
      stadiumOnBench(ctx, owner, mon);
    } else {
      // "This card can't be put into your hand or deck from the discard pile."
      if (to !== "discard" && pl.discard.includes(uid) && scriptOf(s.cards[uid].key)?.staysInDiscard) continue;
      from = detach(s, uid);
      if (to === "deck" || to === "deckBottom") pl.deck.push(uid);
      else if (to === "deckTop") pl.deck.unshift(uid);
      else pl[to].push(uid);
    }
    moved.push(uid);
  }
  if (!moved.length) return;
  ctx.ev.push({
    t: "move", player: owner, cards: moved, keys: moved.map((u) => s.cards[u].key), from, to,
    // Hand → deck, deck → deck (looked at, then put on top or under it), and deck → hand unless the
    // card says "reveal", are secret from the opponent.
    ...((((from === "hand" && !reveal) || from === "deck") && (to === "deck" || to === "deckBottom" || to === "deckTop")) || (from === "deck" && to === "hand" && !reveal) ? { hidden: true } : {}),
    ...(from === "deck" && to === "hand" && reveal ? { reveal: true } : {}),
  });
}

function shuffleDeck(ctx: Ctx, p: PlayerId): void {
  shuffle(ctx.s, ctx.s.players[p].deck);
  ctx.ev.push({ t: "shuffle", player: p });
}

/** `by`: the player attaching; only their own cards count as "attached from your hand" (Xatu attaches the opponent's). */
function attachCards(ctx: Ctx, uids: string[], target: InPlay, by?: PlayerId): void {
  const s = ctx.s;
  for (const uid of uids) {
    const owner = s.cards[uid].owner;
    if (!isEnergy(card(s.cards[uid].key))) {
      // A Pokémon Tool found by an effect (Farfetch'd): one per Pokémon.
      if (toolsOf(target).length >= toolLimit(s, target)) continue;
      detach(s, uid);
      putTool(target, uid);
      ctx.ev.push({ t: "attachTool", player: owner, card: uid, target: target.id });
      continue;
    }
    const from = detach(s, uid);
    target.energy.push(uid);
    ctx.ev.push({ t: "attach", player: owner, card: uid, target: target.id });
    if (from === "hand" && (by ?? owner) === owner) energyFromHand(ctx, owner, uid, target);
  }
}

/** Attach a Tool in the first free place. */
export function putTool(mon: InPlay, uid: string): void {
  if (mon.tool) mon.tool2 = uid;
  else mon.tool = uid;
}

/**
 * Switch the top card of `mon` for `uid`. Nothing on the Pokémon changes; when it was its only card, the
 * Pokémon's id (its first card's uid) does, and everything that refers to it follows.
 */
function swapCard(ctx: Ctx, mon: InPlay, uid: string, to: "deck" | "discard"): void {
  const s = ctx.s;
  const p = ownerOfMon(s, mon);
  if (s.cards[uid].owner !== p) return;
  detach(s, uid);
  const old = mon.stack.pop()!;
  mon.stack.push(uid);
  s.players[p][to].push(old);
  const from = mon.id;
  if (mon.stack.length === 1) renameMon(s, mon, uid);
  ctx.ev.push({ t: "swap", player: p, from, to: mon.id, card: uid, key: s.cards[uid].key, old, oldKey: s.cards[old].key });
  for (const c of mon.conditions.filter((x) => immuneTo(s, mon, x))) removeCondition(ctx, mon, c);
}

function renameMon(s: GameState, mon: InPlay, to: string): void {
  const from = mon.id;
  mon.id = to;
  const is = (x: string) => (x === from ? to : x);
  s.effects = s.effects.map((e) => ({
    ...e, ...("mon" in e && e.mon ? { mon: is(e.mon) } : {}), ...("by" in e && e.by ? { by: is(e.by) } : {}), ...("from" in e && typeof e.from === "string" ? { from: is(e.from) } : {}),
  }) as ActiveEffect);
  s.flags.abilitiesUsed = s.flags.abilitiesUsed.map((k) => (k.startsWith(`${from}:`) ? to + k.slice(from.length) : k));
  s.attackLog = s.attackLog?.map((x) => ({ ...x, mon: is(x.mon) }));
  for (const f of s.frames) {
    if (f.thisId) f.thisId = is(f.thisId);
    for (const k of Object.keys(f.vars)) f.vars[k] = f.vars[k].map(is);
    for (const b of f.blocks) if (b.loop) b.loop.items = b.loop.items.map(is);
  }
}

/**
 * "If this Pokémon is discarded from your deck by an effect of an attack or Ability from your opponent's Pokémon, or
 * by an effect of your opponent's Item or Supporter cards", during their turn (Ferrothorn's Startling Drop).
 */
function fireMilled(ctx: Ctx, f: Frame, uids: string[]): void {
  const s = ctx.s;
  const source = card(s.cards[f.source].key);
  const counts = isPokemon(source) || (source.category === "Trainer" && (source.trainerType === "Item" || source.trainerType === "Supporter"));
  if (s.current !== f.player || !counts || s.phase !== "playing") return;
  const at = Math.max(0, s.frames.length - 1);
  for (const uid of uids) {
    const { key, owner } = s.cards[uid];
    if (owner === f.player || !s.players[owner].discard.includes(uid)) continue;
    for (const def of scriptOf(key)?.abilities ?? []) {
      if (def.kind !== "trigger" || def.on !== "milled" || !def.steps) continue;
      ctx.ev.push({ t: "ability", player: owner, pokemon: "", name: def.name, key });
      pushFrame(ctx, { player: owner, kind: "ability", source: uid, thisId: null, steps: def.steps });
      s.frames.splice(at, 0, s.frames.pop()!);
    }
  }
}

/** Swap player p's Active with one of their Benched Pokémon. */
export function switchIn(ctx: Ctx, p: PlayerId, benchId: string): void {
  const s = ctx.s;
  const pl = s.players[p];
  const i = pl.bench.findIndex((m) => m.id === benchId);
  if (i < 0) return;
  const incoming = pl.bench[i];
  const outgoing = pl.active;
  if (outgoing) {
    outgoing.conditions = []; // going to the Bench removes Special Conditions
    leaveActiveEffects(s, outgoing.id);
    pl.bench[i] = outgoing;
  } else {
    pl.bench.splice(i, 1);
  }
  pl.active = incoming;
  incoming.movedToActiveTurn = s.turn;
  ctx.ev.push({ t: "switch", player: p, from: outgoing?.id ?? "", to: incoming.id });
  movedIn(ctx, p, incoming, outgoing);
}

const ROTATING: SpecialCondition[] = ["Asleep", "Confused", "Paralyzed"];
export function applyCondition(ctx: Ctx, mon: InPlay, c: SpecialCondition, counters?: number): void {
  if (immuneTo(ctx.s, mon, c)) return;
  // Asleep / Confused / Paralyzed replace each other; Poisoned and Burned stack with them.
  if (ROTATING.includes(c)) mon.conditions = mon.conditions.filter((x) => !ROTATING.includes(x));
  if (!mon.conditions.includes(c)) mon.conditions.push(c);
  if (counters !== undefined) (mon.conditionCounters ??= {})[c] = counters;
  else if (mon.conditionCounters) delete mon.conditionCounters[c];
  ctx.ev.push({ t: "condition", target: mon.id, condition: c, removed: false });
}

function addCounters(ctx: Ctx, mon: InPlay, n: number): void {
  if (n <= 0) return;
  mon.damage += n * 10;
  ctx.ev.push({ t: "damage", target: mon.id, amount: n * 10, weak: false, resisted: false });
}

// ------------------------------------------------------------------ steps

function monVar(f: Frame, s: GameState, ref: "this" | { var: string }): InPlay | undefined {
  const id = ref === "this" ? f.thisId : f.vars[ref.var]?.[0];
  return id ? findAnywhere(s, id) : undefined;
}

const targetOf = (s: GameState, f: Frame, t: "this" | "oppActive" | { var: string }) =>
  (t === "oppActive" ? s.players[other(f.player)].active ?? undefined : monVar(f, s, t));

/** This effect can't touch that Pokémon of the opponent's (it prevents effects of attacks, Abilities, or Trainer cards). */
function shielded(s: GameState, f: Frame, mon: InPlay | undefined | null): boolean {
  if (!mon || ownerOfMon(s, mon) === f.player) return false;
  if (f.kind === "attack") return attackEffectsBlocked(s, f.player, mon, f.thisId ? findAnywhere(s, f.thisId) : undefined);
  const source = card(s.cards[f.source].key);
  if (f.kind === "ability") return isPokemon(source) && hasMod(s, mon, "preventAbilityEffects");
  return f.kind === "trainer" && source.category === "Trainer" && trainerProof(s, mon, source.trainerType);
}

/** Damage counters from the opponent's attacks and Abilities can't be placed on it (Battle Cage). */
const counterProof = (s: GameState, f: Frame, mon: InPlay) => ownerOfMon(s, mon) !== f.player
  && (f.kind === "attack" || f.kind === "ability") && isPokemon(card(s.cards[f.source].key)) && hasMod(s, mon, "preventCounters");

/** The Pokémon a card is attached to, if any. */
function holderOf(s: GameState, uid: string): InPlay | undefined {
  for (const p of [0, 1] as PlayerId[]) {
    for (const m of inPlay(s.players[p])) if (m.energy.includes(uid) || toolsOf(m).includes(uid)) return m;
  }
  return undefined;
}

/** Energy that comes back when its Pokémon's own attack discards it (Nitro Fire: only from a {R} Pokémon). */
function returns(s: GameState, me: InPlay, e: string): boolean {
  const en = scriptOf(s.cards[e].key)?.energy;
  return !!en?.returnAfterAttack && (!en.holder || matchMon(s, me, en.holder));
}

function exec(ctx: Ctx, f: Frame, step: Step): void {
  // Boomerang Energy: note the attacker's Energy that comes back if this attack's effect discards it.
  const me = f.kind === "attack" && f.thisId ? findAnywhere(ctx.s, f.thisId) : undefined;
  const returning = me ? me.energy.filter((e) => returns(ctx.s, me, e)) : [];
  run(ctx, f, step);
  for (const e of returning) {
    if (ctx.s.players[ctx.s.cards[e].owner].discard.includes(e) && !f.vars.__return?.includes(e)) (f.vars.__return ??= []).push(e);
  }
}

function run(ctx: Ctx, f: Frame, step: Step): void {
  const s = ctx.s;
  const env = envOf(ctx, f);
  const p = f.player;
  switch (step.op) {
    case "choose": {
      const { options, zone, shown } = optionsFor(env, step.from);
      const max = Math.min(evalAmount(env, step.max), options.length);
      const min = Math.min(evalAmount(env, step.min), max);
      if (step.random) {
        const pool = [...options];
        shuffle(s, pool);
        f.vars[step.as] = pool.slice(0, max);
        return;
      }
      const given = f.preset?.[step.as];
      if (given) {
        assert(given.length >= min && given.length <= max && new Set(given).size === given.length && given.every((u) => options.includes(u)),
          `Pilihan tidak valid untuk "${step.label}"`);
        assert(!step.distinct || new Set(given.map((u) => card(s.cards[u].key).nameEn)).size === given.length, "Pilih kartu dengan nama yang berbeda");
        f.vars[step.as] = [...given];
        delete f.preset![step.as];
        return;
      }
      // A deck or Trash with nothing the effect can use: both players are told, not just left wondering.
      if (!options.length && (zone === "deck" || zone === "discard")) {
        const owner = "zone" in step.from && !("evolutionOf" in step.from) ? whoIs(p, step.from.who) : p;
        ctx.ev.push({ t: "nothingFound", player: p, owner, zone });
      }
      const looked = !!shown?.length; // the cards were looked at: show them even when none can be taken
      const sameNames = step.distinct && new Set(options.map((u) => card(s.cards[u].key).nameEn)).size < options.length;
      if (!looked && !sameNames && (max <= 0 || (min === max && max === options.length))) {
        f.vars[step.as] = options.slice(0, max); // nothing to decide
        return;
      }
      pushPrompt(ctx, {
        kind: "effectChoose", player: whoIs(p, step.chooser), frame: f.id, label: step.label, zone, options, min, max,
        ...(looked ? { shown } : {}),
        ...(step.about && f.vars[step.about.var]?.[0] ? { about: f.vars[step.about.var][0] } : {}),
        ...(step.distinct ? { distinct: true } : {}),
        ...(step.ordered ? { ordered: true } : {}),
      });
      return;
    }
    case "select":
      f.vars[step.as] = optionsFor(env, step.from).options;
      return;
    case "distribute": {
      const { options } = optionsFor(env, step.from);
      const max = options.length ? evalAmount(env, step.max) : 0;
      const min = Math.min(evalAmount(env, step.min), max);
      if (max <= 0) {
        f.vars[step.as] = [];
        return;
      }
      if (options.length === 1 && min === max) {
        f.vars[step.as] = Array(max).fill(options[0]); // one place for them all: nothing to decide
        return;
      }
      pushPrompt(ctx, { kind: "effectDistribute", player: p, frame: f.id, label: step.label, options, min, max, ...(step.maxTargets ? { maxTargets: step.maxTargets } : {}) });
      return;
    }
    case "chooseNumber": {
      const max = evalAmount(env, step.max);
      const min = Math.min(step.min, max);
      const about = step.about && f.vars[step.about.var]?.[0];
      if (min === max) {
        f.vars[step.as] = [String(max)];
        return;
      }
      pushPrompt(ctx, {
        kind: "effectNumber", player: whoIs(p, step.chooser), frame: f.id, min, max, ...(step.step ? { step: step.step } : {}),
        label: about ? step.label.replace("{name}", card(s.cards[about].key).nameId) : step.label,
      });
      return;
    }
    case "confirm":
      pushPrompt(ctx, { kind: "effectConfirm", player: p, frame: f.id, label: step.label, ...(step.use ? { use: step.use, source: f.source } : {}) });
      return;
    case "move": {
      const uids = "var" in step.cards ? (f.vars[step.cards.var] ?? []) : optionsFor(env, step.cards).options;
      // Energy or a Tool on a Pokémon that prevents effects of attacks stays where it is.
      const moving = uids.filter((u) => {
        const on = holderOf(s, u);
        if (step.to === "hand" && on && hasMod(s, on, "noReturn")) return false;
        return !shielded(s, f, on) && !(step.to === "discard" && s.players[s.cards[u].owner].discard.includes(u));
      });
      if (step.shuffled) shuffle(s, moving);
      const milled = step.to === "discard" ? moving.filter((u) => s.players[s.cards[u].owner].deck.includes(u)) : [];
      moveCards(ctx, moving, step.to, step.reveal);
      fireMilled(ctx, f, milled);
      return;
    }
    case "reveal": {
      const uids = f.vars[step.cards.var] ?? [];
      if (uids.length) ctx.ev.push({ t: "reveal", player: s.cards[uids[0]].owner, cards: [...uids], keys: uids.map((u) => s.cards[u].key) });
      return;
    }
    case "returnThis":
      if (s.players[p].discard.includes(f.source)) moveCards(ctx, [f.source], "hand");
      return;
    case "draw":
      draw(ctx, whoIs(p, step.who), evalAmount(env, step.n));
      return;
    case "may":
      pushPrompt(ctx, {
        kind: "effectConfirm", player: whoIs(p, step.chooser), frame: f.id, label: step.label,
        ...(step.show ? { show: step.show.flatMap((v) => f.vars[v.var] ?? []) } : {}),
      });
      return;
    case "oneOf": {
      const open = openOptions(env, step);
      if (open.length === 1) f.blocks.push({ steps: open[0].steps, pc: 0 });
      else if (open.length) pushPrompt(ctx, { kind: "effectOption", player: p, frame: f.id, label: step.label, options: open.map((o) => o.label) });
      return;
    }
    case "lockAttack": {
      const def = s.players[other(p)].active;
      if (!def || shielded(s, f, def)) return;
      const c = topCard(s, def);
      const names = [...new Set(c.attacks.map((a) => a.name))];
      if (names.length <= 1) {
        if (names.length) lockAttack(ctx, f, names[0]);
        return;
      }
      f.vars.__options = names;
      pushPrompt(ctx, {
        kind: "effectOption", player: p, frame: f.id, label: "Pilih serangan yang dikunci giliran depan", options: names,
        attacks: names.map((n) => ({ key: c.key, index: c.attacks.findIndex((a) => a.name === n) })),
      });
      return;
    }
    case "takePrize":
      takeMorePrizes(ctx, step.both ? [p, other(p)] : [whoIs(p, step.who)], step.n);
      return;
    case "choosePrize": {
      const q = whoIs(p, step.who);
      const pl = s.players[q];
      const slots = prizeSlots(pl).filter((_, i) => !pl.prizesUp?.includes(pl.prizes[i]));
      f.vars[step.as] = [];
      if (slots.length) pushPrompt(ctx, { kind: "effectPrize", player: p, frame: f.id, label: step.label, owner: q, slots });
      return;
    }
    case "turnPrizeUp":
    case "lookPrize": {
      const uid = f.vars[step.card.var]?.[0];
      if (!uid) return;
      const { owner, key } = s.cards[uid];
      const pl = s.players[owner];
      const slot = prizeSlots(pl)[pl.prizes.indexOf(uid)];
      if (slot === undefined) return;
      if (step.op === "lookPrize") ctx.ev.push({ t: "prizeLook", player: p, owner, slot, card: uid, key });
      else {
        pl.prizesUp = [...(pl.prizesUp ?? []), uid];
        ctx.ev.push({ t: "prizeUp", player: owner, slot, card: uid, key });
      }
      return;
    }
    case "swapPrize": {
      const taken = f.vars[step.prize.var]?.[0], uid = f.vars[step.hand.var]?.[0];
      if (!taken || !uid) return;
      const pl = s.players[s.cards[taken].owner];
      const i = pl.prizes.indexOf(taken), h = pl.hand.indexOf(uid);
      if (i < 0 || h < 0) return;
      const slot = prizeSlots(pl)[i];
      pl.prizes[i] = uid;
      pl.hand[h] = taken;
      pl.prizesUp = [...(pl.prizesUp ?? []).filter((u) => u !== taken), uid];
      ctx.ev.push({ t: "prizeSwap", player: s.cards[taken].owner, slot, taken, takenKey: s.cards[taken].key, card: uid, key: s.cards[uid].key });
      return;
    }
    case "renewPrizes": {
      const pl = s.players[p];
      const n = pl.prizes.length;
      shuffle(s, pl.prizes);
      pl.deck.push(...pl.prizes);
      pl.prizes = pl.deck.splice(0, n);
      pl.prizesUp = [];
      ctx.ev.push({ t: "prizesRenewed", player: p, count: n });
      return;
    }
    case "swapCard": {
      const mon = monVar(f, s, step.target);
      const uid = f.vars[step.card.var]?.[0];
      if (mon && uid) swapCard(ctx, mon, uid, step.to);
      return;
    }
    case "useSupporter": {
      const uid = f.vars[step.from.var]?.[0];
      const c = uid ? card(s.cards[uid].key) : null;
      const sc = c?.category === "Trainer" && c.trainerType === "Supporter" ? scriptOf(c.key)?.trainer : undefined;
      if (!uid || !c || !sc) return;
      // "Play this card only if …" and a choice it needs hold for its effect too: else nothing happens.
      if (sc.cond && !evalCond({ s, self: p, thisId: null, source: uid }, sc.cond)) return;
      if (missingRequiredChoice(s, p, sc.steps, uid)) return;
      ctx.ev.push({ t: "copySupporter", player: p, key: c.key });
      f.blocks.push({ steps: sc.steps, pc: 0 });
      return;
    }
    case "sayName": {
      const uid = f.vars[step.card.var]?.[0];
      if (uid) ctx.ev.push({ t: "named", player: p, name: card(s.cards[uid].key).nameId });
      return;
    }
    case "drawUntil": {
      const q = whoIs(p, step.who);
      draw(ctx, q, Math.max(0, evalAmount(env, step.n) - s.players[q].hand.length));
      return;
    }
    case "shuffleDeck":
      shuffleDeck(ctx, whoIs(p, step.who));
      return;
    case "shuffleHandIntoDeck": {
      const q = whoIs(p, step.who);
      const hand = [...s.players[q].hand];
      if (step.bottom) shuffle(s, hand); // random order, then under the deck
      moveCards(ctx, hand, step.bottom ? "deckBottom" : "deck");
      if (!step.bottom) shuffleDeck(ctx, q);
      if (step.as) f.vars[step.as] = hand;
      return;
    }
    case "attach": {
      const target = monVar(f, s, step.to);
      // Moving Energy to or from a Pokémon that prevents effects does nothing.
      if (target && !shielded(s, f, target)) attachCards(ctx, (f.vars[step.cards.var] ?? []).filter((u) => !shielded(s, f, holderOf(s, u))), target, p);
      return;
    }
    case "discardAllEnergy": {
      const me = monVar(f, s, "this");
      if (me) moveCards(ctx, [...me.energy], "discard");
      return;
    }
    case "mainDamage": {
      const attacker = monVar(f, s, "this");
      const target = step.target ? monVar(f, s, step.target) : s.players[other(p)].active ?? undefined;
      if (attacker && target && step.amount !== 0) { // 0 printed: an attack without damage
        const before = target.damage;
        dealAttackDamage(ctx, p, attacker, target, evalAmount(env, step.amount), !!step.ignoreDefenderEffects, { ...step, attack: f.vars.__attackName?.[0] });
        f.vars.__dealt = [String(target.damage - before)];
      }
      return;
    }
    case "benchDamage": {
      const attacker = monVar(f, s, "this");
      if (!attacker) return;
      const n = evalAmount(env, step.amount);
      const ids = typeof step.targets === "string" ? optionsFor(env, { pokemon: step.targets }).options : (f.vars[step.targets.var] ?? []);
      for (const id of ids) {
        const mon = findAnywhere(s, id);
        if (mon && s.players[ownerOfMon(s, mon)].bench.includes(mon)) dealAttackDamage(ctx, p, attacker, mon, n, false);
      }
      return;
    }
    case "flip": {
      const n = step.untilTails ? Infinity : evalAmount(env, step.count ?? 1);
      let heads = 0;
      for (let i = 0; i < n && i < 100; i++) {
        const h = flipCoin(s);
        ctx.ev.push({ t: "coin", player: p, heads: h, reason: "effect" });
        if (h) heads++;
        else if (step.untilTails) break;
      }
      f.vars[step.as] = [String(heads)];
      if (reflipKey(s, f)) pushPrompt(ctx, { kind: "effectConfirm", player: p, frame: f.id, label: `Hasilnya ${heads} sisi depan. Abaikan dan lempar ulang semua koin?` });
      return;
    }
    case "rawDamage": {
      const mon = monVar(f, s, step.target);
      const n = evalAmount(env, step.amount);
      if (mon && n > 0) {
        mon.damage += n;
        ctx.ev.push({ t: "damage", target: mon.id, amount: n, weak: false, resisted: false });
      }
      return;
    }
    case "placeCounters": {
      // On a var: n per entry, so a Pokémon listed twice (distribute) gets 2n, in one hit.
      const ids = step.target === "this" ? (f.thisId ? [f.thisId] : []) : (f.vars[step.target.var] ?? []);
      const n = evalAmount(env, step.n);
      for (const id of new Set(ids)) {
        const mon = findAnywhere(s, id);
        if (mon && !shielded(s, f, mon) && !counterProof(s, f, mon)) addCounters(ctx, mon, n * ids.filter((x) => x === id).length);
      }
      return;
    }
    case "moveCounters": {
      const from = monVar(f, s, step.from);
      const to = monVar(f, s, step.to);
      if (!from || !to || shielded(s, f, to) || counterProof(s, f, to) || anyHasMod(s, "countersStay")) return;
      const n = Math.min(evalAmount(env, step.n), from.damage / 10);
      if (n <= 0) return;
      from.damage -= n * 10;
      ctx.ev.push({ t: "heal", target: from.id, amount: n * 10 });
      addCounters(ctx, to, n);
      return;
    }
    case "heal": {
      const mon = monVar(f, s, step.target);
      if (!mon || hasMod(s, mon, "noHeal")) return;
      const n = Math.min(evalAmount(env, step.amount) * healTimes(s, mon), mon.damage);
      if (n > 0) {
        mon.healedTurn = s.turn;
        mon.damage -= n;
        ctx.ev.push({ t: "heal", target: mon.id, amount: n });
      }
      return;
    }
    case "cure": {
      const mon = targetOf(s, f, step.target);
      if (!mon) return;
      const has = mon.conditions.filter((x) => !step.conditions || step.conditions.includes(x));
      if (step.one && has.length > 1) {
        f.vars.__options = has;
        pushPrompt(ctx, { kind: "effectOption", player: p, frame: f.id, label: "Pulihkan dari Kondisi Khusus yang mana?", options: has.map((c) => CONDITION_ID[c]) });
        return;
      }
      for (const c of has) removeCondition(ctx, mon, c);
      return;
    }
    case "discardTools": {
      const mons = typeof step.from === "string"
        ? monsIn(s, p, step.from, f.thisId)
        : (f.vars[step.from.var] ?? []).map((id) => findAnywhere(s, id)).filter((m): m is InPlay => !!m);
      const tools = mons.filter((m) => !shielded(s, f, m)).flatMap(toolsOf);
      for (const owner of [0, 1] as PlayerId[]) moveCards(ctx, tools.filter((t) => s.cards[t].owner === owner), "discard");
      if (step.as) f.vars[step.as] = tools;
      return;
    }
    case "condition": {
      const mon = step.target === "oppActive" ? s.players[other(p)].active ?? undefined : monVar(f, s, step.target);
      if (mon && !shielded(s, f, mon)) applyCondition(ctx, mon, step.condition, step.counters);
      return;
    }
    case "switchActive": {
      const id = f.vars[step.with.var]?.[0];
      if (id) switchIn(ctx, p, id);
      return;
    }
    case "gust": {
      const id = f.vars[step.target.var]?.[0];
      // An attack can't move a Pokémon that prevents effects of attacks, in either direction.
      if (!id || shielded(s, f, findAnywhere(s, id)) || shielded(s, f, s.players[other(p)].active)) return;
      switchIn(ctx, other(p), id);
      return;
    }
    case "returnToHand":
      exec(ctx, f, { op: "returnPokemon", target: step.target, to: "hand" });
      return;
    case "returnPokemon": {
      const me = monVar(f, s, step.target);
      if (!me) return;
      const q = ownerOfMon(s, me);
      if (shielded(s, f, me) || (step.to === "hand" && hasMod(s, me, "noReturn"))) return;
      const pl = s.players[q];
      if (pl.active === me) pl.active = null;
      else pl.bench = pl.bench.filter((m) => m !== me);
      leaveActiveEffects(s, me.id);
      const attached = [...me.energy, ...toolsOf(me)];
      const cards = step.discardAttached ? me.stack : [...me.stack, ...attached];
      if (step.discardAttached && attached.length) {
        pl.discard.push(...attached);
        ctx.ev.push({ t: "move", player: q, cards: attached, keys: attached.map((u) => s.cards[u].key), from: "inPlay", to: "discard" });
      }
      if (step.to === "hand") pl.hand.push(...cards);
      else pl.deck.push(...cards);
      ctx.ev.push({ t: "move", player: q, cards, keys: cards.map((u) => s.cards[u].key), from: "inPlay", to: step.to });
      if (step.to === "deck") shuffleDeck(ctx, q);
      return;
    }
    case "evolve": {
      const mon = monVar(f, s, step.target);
      const uid = f.vars[step.card.var]?.[0];
      if (!mon || !uid) return;
      const c = card(s.cards[uid].key);
      if (!evolvesOnto(s, c, mon)) return;
      detach(s, uid);
      mon.stack.push(uid);
      mon.evolvedTurn = s.turn;
      mon.conditions = keptConditions(s, mon);
      leaveActiveEffects(s, mon.id);
      ctx.ev.push({ t: "evolve", player: ownerOfMon(s, mon), card: uid, target: mon.id });
      return;
    }
    case "devolve": {
      const mon = step.target === "oppActive" ? s.players[other(p)].active ?? undefined : monVar(f, s, step.target);
      if (!mon || mon.stack.length < 2 || shielded(s, f, mon) || (step.to === "hand" && hasMod(s, mon, "noReturn"))) return;
      const q = ownerOfMon(s, mon);
      const uid = mon.stack.pop()!;
      mon.noEvolveTurn = s.turn; // "That Pokémon can't evolve this turn."
      mon.conditions = keptConditions(s, mon);
      leaveActiveEffects(s, mon.id);
      s.players[q][step.to === "hand" ? "hand" : "deck"].push(uid);
      ctx.ev.push({ t: "move", player: q, cards: [uid], keys: [s.cards[uid].key], from: "inPlay", to: step.to });
      if (step.to === "deck") shuffleDeck(ctx, q);
      return;
    }
    case "knockOut":
    case "setRemainingHp": {
      const mon = step.target === "oppActive" ? s.players[other(p)].active ?? undefined : monVar(f, s, step.target);
      if (!mon || shielded(s, f, mon)) return;
      const left = step.op === "knockOut" ? 0 : step.hp;
      const n = Math.ceil((maxHp(s, mon) - left - mon.damage) / 10);
      if (n > 0) addCounters(ctx, mon, n);
      return;
    }
    case "evolveSkip": {
      const basic = monVar(f, s, step.basic);
      const st2 = f.vars[step.stage2.var]?.[0];
      if (!basic || !st2 || !findInPlay(s, p, basic.id)) return;
      removeFromHand(s.players[p], st2);
      basic.stack.push(st2);
      basic.evolvedTurn = s.turn;
      basic.conditions = keptConditions(s, basic);
      leaveActiveEffects(s, basic.id);
      ctx.ev.push({ t: "evolve", player: p, card: st2, target: basic.id });
      fireTriggers(ctx, "evolvedInto", basic, p);
      return;
    }
    case "addEffect": {
      const e = step.effect;
      const source = s.cards[f.source]?.key;
      const def = s.players[other(p)].active;
      // Effects on the Defending Pokémon don't land when it prevents effects of attacks.
      const onDef = def && !shielded(s, f, def) ? def : null;
      const add = (x: ActiveEffect) => void s.effects.push(x);
      const foe = other(p);
      const me = f.thisId;
      switch (e.kind) {
        case "damageBoost":
          if (e.self && !me) return;
          return add({
            kind: "damageBoost", player: p, turn: e.duration === "myNextTurn" ? s.turn + 2 : s.turn, amount: evalAmount(env, e.amount), vsEx: e.vsEx,
            ...(e.from ? { from: e.from } : {}), ...(e.vs ? { vs: e.vs } : {}), ...(e.self ? { mon: me! } : {}), ...(e.attack ? { attack: e.attack } : {}), source,
          });
        case "itemLock": return add({ kind: "itemLock", player: foe, turn: s.turn + 1 });
        case "damageShield": {
          const on = e.target ? f.vars[e.target.var]?.[0] : me;
          if (!on && !e.team) return;
          return add({
            kind: "damageShield", player: p, turn: s.turn + 1, ...(e.team ? { team: e.team } : { mon: on! }), ...(e.whileActive && me ? { by: me } : {}),
            ...(e.amount !== undefined ? { amount: e.amount } : {}), ...(e.upTo !== undefined ? { upTo: e.upTo } : {}),
            ...(e.from ? { from: e.from } : {}), ...(e.effects ? { effects: true as const } : {}), source,
          });
        }
        case "cantRetreat":
          if (e.target === "this") return me ? add({ kind: "cantRetreat", player: p, turn: s.turn + 2, mon: me }) : undefined;
          if (e.team) return add({ kind: "cantRetreat", player: foe, turn: s.turn + 1, team: e.team });
          return onDef ? add({ kind: "cantRetreat", player: foe, turn: s.turn + 1, mon: onDef.id }) : undefined;
        case "weaken": return onDef ? add({ kind: "weaken", player: foe, turn: s.turn + 1, mon: onDef.id, amount: e.amount, source }) : undefined;
        case "vulnerable":
          if (e.target === "this") return me ? add({ kind: "vulnerable", player: p, turn: s.turn + 1, mon: me, amount: e.amount, source }) : undefined;
          return onDef ? add({ kind: "vulnerable", player: foe, turn: s.turn + 2, mon: onDef.id, amount: e.amount, source }) : undefined;
        case "cantAttack": {
          const opts = { ...(e.attack ? { attack: e.attack } : {}), ...(e.flip ? { flip: Number(e.flip) } : {}) };
          if (e.team) return add({ kind: "cantAttack", player: e.duration === "myNextTurn" ? p : foe, turn: s.turn + (e.duration === "myNextTurn" ? 2 : 1), team: e.team, ...opts });
          if (e.target === "oppActive") return onDef ? add({ kind: "cantAttack", player: foe, turn: s.turn + 1, mon: onDef.id, ...opts }) : undefined;
          return me ? add({ kind: "cantAttack", player: p, turn: e.duration === "untilLeaves" ? UNTIL_LEAVES : s.turn + 2, mon: me, ...opts }) : undefined;
        }
        case "weakness":
          if (e.target === "this") return me ? add({ kind: "weakness", player: p, turn: s.turn + 1, mon: me, to: e.to }) : undefined;
          return onDef ? add({ kind: "weakness", player: foe, turn: s.turn + 2, mon: onDef.id, to: e.to }) : undefined;
        case "retaliate": return me ? add({ kind: "retaliate", player: p, turn: s.turn + 1, mon: me, counters: e.counters, source: source ?? "" }) : undefined;
        case "later": {
          const base = { kind: "later" as const, player: p, on: e.on, steps: e.steps, from: me ?? "", source: f.source };
          if (e.turn === "self") return add({ ...base, turn: s.turn });
          return onDef ? add({ ...base, turn: s.turn + 1, mon: onDef.id }) : undefined;
        }
        case "extraPrize":
          if (e.defending) return onDef ? add({ kind: "extraPrize", player: p, turn: s.turn + 2, amount: e.amount, mon: onDef.id }) : undefined;
          return add({ kind: "extraPrize", player: p, turn: s.turn, amount: e.amount, ...(e.from ? { from: e.from } : {}) });
        case "playLock": return add({ kind: "playLock", player: foe, turn: s.turn + 1, cards: e.cards, ...(e.evolve ? { evolve: true as const } : {}) });
        case "energyLock": return onDef ? add({ kind: "energyLock", player: foe, turn: s.turn + 1, mon: onDef.id }) : undefined;
        case "trainerFlip": return add({ kind: "trainerFlip", player: foe, turn: s.turn + 1, source });
        case "costMore": return onDef ? add({ kind: "costMore", player: foe, turn: s.turn + 1, mon: onDef.id, attack: e.attack, retreat: e.retreat }) : undefined;
      }
    }
    case "if": {
      const branch = evalCond(env, step.cond) ? step.then : step.else;
      if (branch?.length) f.blocks.push({ steps: branch, pc: 0 });
      return;
    }
    case "forEach": {
      const items = [...(f.vars[step.in.var] ?? [])];
      if (!items.length) return;
      f.vars[step.as] = [items[0]];
      f.blocks.push({ steps: step.do, pc: 0, loop: { items, i: 0, as: step.as } });
      return;
    }
    case "discardStadium": {
      const uid = s.stadium;
      if (!uid) return;
      const owner = s.cards[uid].owner;
      s.players[owner].discard.push(...stadiumCards(s));
      s.stadium = null;
      s.stadiumHalf = null;
      ctx.ev.push({ t: "stadiumDiscarded", player: owner, card: uid, key: s.cards[uid].key });
      return;
    }
    case "stop":
      f.blocks = [];
      return;
    case "discardPokemon": {
      for (const id of f.vars[step.target.var] ?? []) {
        const mon = findAnywhere(s, id);
        if (!mon || shielded(s, f, mon)) continue;
        const q = ownerOfMon(s, mon);
        const pl = s.players[q];
        const cards = cardsOf(mon);
        if (pl.active === mon) pl.active = null;
        else pl.bench = pl.bench.filter((b) => b !== mon);
        leaveActiveEffects(s, mon.id);
        pl.discard.push(...cards);
        ctx.ev.push({ t: "move", player: q, cards, keys: cards.map((u) => s.cards[u].key), from: "inPlay", to: "discard" });
      }
      return;
    }
    case "endTurn":
      f.vars.__endTurn = ["1"];
      return;
    case "useAttackOf": {
      const me = f.thisId ? findAnywhere(s, f.thisId) : undefined;
      const units = me ? attachedProvides(s, me) : [];
      const opts: { key: string; i: number; label: string }[] = [];
      for (const id of f.vars[step.from.var] ?? []) {
        const mon = findAnywhere(s, id);
        const c = mon ? topCard(s, mon) : s.cards[id] ? card(s.cards[id].key) : null;
        if (!c || !isPokemon(c) || (step.filter && !matchData(c, step.filter))) continue;
        c.attacks.forEach((a, i) => {
          if (step.needEnergy && !canPayCost(units, a.cost)) return;
          if (!opts.some((o) => o.key === c.key && o.i === i)) opts.push({ key: c.key, i, label: `${a.name}${a.damage ? ` (${a.damage})` : ""} · ${c.nameId}` });
        });
      }
      if (!opts.length) return;
      if (opts.length === 1) return runCopiedAttack(ctx, f, opts[0].key, opts[0].i);
      f.vars.__options = opts.map((o) => `${o.key}#${o.i}`);
      // Each one as an attack: what it would do to the opponent's Active, used by this Pokémon.
      const attacks = opts.map((o) => {
        const c = card(o.key);
        const steps = scriptOf(o.key)?.attacks?.[o.i]?.steps ?? (isPokemon(c) ? [{ op: "mainDamage" as const, amount: printedDamage(c.attacks[o.i].damage) }] : []);
        const pv = me ? previewSteps(s, p, me, steps, attackIndexOf(f), isPokemon(c) ? c.attacks[o.i].name : undefined) : null;
        return { key: o.key, index: o.i, ...(pv ? { damage: pv.damage, base: pv.base, more: pv.more, ...(pv.flip !== undefined ? { flip: pv.flip } : {}) } : {}) };
      });
      pushPrompt(ctx, { kind: "effectOption", player: p, frame: f.id, label: "Pilih serangan yang dipakai", options: opts.map((o) => o.label), attacks });
      return;
    }
    case "markUsed":
      s.flags.abilitiesUsed.push(...step.keys);
      if (step.announce && f.thisId) ctx.ev.push({ t: "ability", player: f.player, pokemon: f.thisId, name: step.announce });
      return;
  }
}
