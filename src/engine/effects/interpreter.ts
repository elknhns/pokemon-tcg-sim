/**
 * Runs card effects (Step lists) against the game state. An effect lives in
 * GameState.frames while it resolves; when a step needs a decision it pushes
 * an effect prompt and the frame waits there. resolvePrompt writes the answer
 * into the frame's vars and drain() resumes it. Everything is plain data, so
 * an effect can pause across requests (or a server restart) mid-resolution.
 */

import { card, isPokemon, printedDamage } from "../catalog";
import { canPayCost, dealAttackDamage, finishTurn, previewSteps, resolveKnockOuts } from "../combat";
import { fireTriggers } from "./triggers";
import { assert, draw, findInPlay, inPlay, leaveActiveEffects, newInPlay, pushPrompt, removeFromHand, topCard, type Ctx } from "../core";
import { flipCoin, shuffle } from "../rng";
import {
  other, type Frame, type GameState, type InPlay, type PlayerId, type Prompt, type PromptChoice, type SpecialCondition,
} from "../types";
import {
  attachedProvides, attackEffectsBlocked, benchLimit, evalAmount, evalCond, findAnywhere, immuneTo, matchCard, matchData, matchMon, maxHp, monsIn, ownerOfMon, provides, rareCandyBasics, scriptOf, skipsFrom, stadiumOf, whoIs, zoneCards, type Env,
} from "./query";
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
      pl.discard = pl.discard.filter((x) => x !== e);
      me.energy.push(e);
      ctx.ev.push({ t: "attach", player: f.player, card: e, target: me.id });
    }
    finishTurn(ctx, f.player, true);
    return;
  }
  // Effects during the main phase can Knock Out Pokémon (e.g. moved damage counters).
  resolveKnockOuts(ctx, undefined, ctx.s.continuation === "promote");
  // "… their turn ends" (Lumiose City): once the effect is done, like ending the turn by hand.
  if (f.vars.__endTurn && ctx.s.phase === "playing" && ctx.s.current === f.player && !ctx.s.continuation) {
    finishTurn(ctx, f.player);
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
    f.vars[(step as Extract<Step, { op: "choose" }>).as] = [...picks];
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
    f.vars[(step as Extract<Step, { op: "chooseNumber" }>).as] = [String(v)];
  } else if (prompt.kind === "effectConfirm" && choice.kind === "effectConfirm") {
    if (!choice.yes) f.blocks = [];
  } else if (prompt.kind === "effectOption" && choice.kind === "effectOption") {
    assert(Number.isInteger(choice.index) && choice.index >= 0 && choice.index < prompt.options.length, "Pilihan itu tidak tersedia");
    const [key, i] = (f.vars.__options ?? [])[choice.index].split("#");
    delete f.vars.__options;
    runCopiedAttack(ctx, f, key, Number(i));
  } else {
    throw new Error("unreachable: prompt kind mismatch");
  }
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
    const options = env.frame?.vars[src.var] ?? [];
    return { options, zone: options.some((x) => findAnywhere(s, x)) ? "pokemon" : "hand" };
  }
  if ("evolutionOf" in src) {
    const base = src.evolutionOf === "this" ? (env.thisId ? findAnywhere(s, env.thisId) : undefined) : findAnywhere(s, env.frame?.vars[src.evolutionOf.var]?.[0] ?? "");
    const name = base ? topCard(s, base).nameEn : null;
    const zone = s.players[self][src.zone];
    const options = zone.filter((u) => { const c = card(s.cards[u].key); return !!name && isPokemon(c) && c.evolveFrom === name && matchCard(s, u, src.filter); });
    return { options, zone: src.zone, ...(src.zone === "deck" ? { shown: sortedForSearch(s, zone, new Set(options)) } : {}) };
  }
  if ("zone" in src) {
    const pl = s.players[whoIs(self, src.who)];
    const zone = zoneCards(pl, src);
    const options = zone.filter((u) => matchCard(s, u, src.filter));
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
    const not = src.exclude ? env.frame?.vars[src.exclude] ?? [] : [];
    return { options: monsIn(s, self, src.pokemon, env.thisId).filter((m) => !not.includes(m.id) && matchMon(s, m, src.filter)).map((m) => m.id), zone: "pokemon" };
  }
  if ("attachedTo" in src) {
    const mons = typeof src.attachedTo === "string"
      ? monsIn(s, self, src.attachedTo, env.thisId)
      : (env.frame?.vars[src.attachedTo.var] ?? []).map((id) => findAnywhere(s, id)).filter((m): m is InPlay => !!m);
    const kind = (e: string) => { const c = card(s.cards[e].key); return c.category === "Energy" ? c.energyType : null; };
    const energy = src.tools === true ? [] : mons.flatMap((m) => m.energy)
      .filter((e) => (!src.energy || provides(s, e).includes(src.energy)) && (!src.special || kind(e) === "Special") && (!src.basic || kind(e) === "Basic"));
    const tools = src.tools ? mons.flatMap((m) => (m.tool ? [m.tool] : [])) : [];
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
    if (m.tool === uid) {
      m.tool = null;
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
      // Only Basic Pokémon, and only while there is room.
      if (pl.bench.length >= benchLimit(s, owner) || !isPokemon(card(s.cards[uid].key))) continue;
      from = detach(s, uid);
      const mon = newInPlay(s, uid);
      pl.bench.push(mon);
      stadiumOnBench(ctx, owner, mon);
    } else {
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
    ...(((from === "hand" || from === "deck") && (to === "deck" || to === "deckBottom" || to === "deckTop")) || (from === "deck" && to === "hand" && !reveal) ? { hidden: true } : {}),
    ...(from === "deck" && to === "hand" && reveal ? { reveal: true } : {}),
  });
}

function shuffleDeck(ctx: Ctx, p: PlayerId): void {
  shuffle(ctx.s, ctx.s.players[p].deck);
  ctx.ev.push({ t: "shuffle", player: p });
}

function attachCards(ctx: Ctx, uids: string[], target: InPlay): void {
  for (const uid of uids) {
    detach(ctx.s, uid);
    target.energy.push(uid);
    ctx.ev.push({ t: "attach", player: ctx.s.cards[uid].owner, card: uid, target: target.id });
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
}

const ROTATING: SpecialCondition[] = ["Asleep", "Confused", "Paralyzed"];
export function applyCondition(ctx: Ctx, mon: InPlay, c: SpecialCondition): void {
  if (immuneTo(ctx.s, mon, c)) return;
  // Asleep / Confused / Paralyzed replace each other; Poisoned and Burned stack with them.
  if (ROTATING.includes(c)) mon.conditions = mon.conditions.filter((x) => !ROTATING.includes(x));
  if (!mon.conditions.includes(c)) mon.conditions.push(c);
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

/** An attack's effect can't touch this opponent's Pokémon (it prevents effects of attacks). */
const shielded = (s: GameState, f: Frame, mon: InPlay | undefined | null) => !!mon && f.kind === "attack" && attackEffectsBlocked(s, f.player, mon);

/** The Pokémon a card is attached to, if any. */
function holderOf(s: GameState, uid: string): InPlay | undefined {
  for (const p of [0, 1] as PlayerId[]) {
    for (const m of inPlay(s.players[p])) if (m.energy.includes(uid) || m.tool === uid) return m;
  }
  return undefined;
}

function exec(ctx: Ctx, f: Frame, step: Step): void {
  // Boomerang Energy: note the attacker's Energy that comes back if this attack's effect discards it.
  const me = f.kind === "attack" && f.thisId ? findAnywhere(ctx.s, f.thisId) : undefined;
  const returning = me ? me.energy.filter((e) => scriptOf(ctx.s.cards[e].key)?.energy?.returnAfterAttack) : [];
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
      if (min === max) {
        f.vars[step.as] = [String(max)];
        return;
      }
      pushPrompt(ctx, { kind: "effectNumber", player: p, frame: f.id, label: step.label, min, max });
      return;
    }
    case "confirm":
      pushPrompt(ctx, { kind: "effectConfirm", player: p, frame: f.id, label: step.label, ...(step.use ? { use: step.use, source: f.source } : {}) });
      return;
    case "move": {
      const uids = "var" in step.cards ? (f.vars[step.cards.var] ?? []) : optionsFor(env, step.cards).options;
      // Energy or a Tool on a Pokémon that prevents effects of attacks stays where it is.
      const moving = uids.filter((u) => !shielded(s, f, holderOf(s, u)));
      if (step.shuffled) shuffle(s, moving);
      moveCards(ctx, moving, step.to, step.reveal);
      return;
    }
    case "draw":
      draw(ctx, whoIs(p, step.who), evalAmount(env, step.n));
      return;
    case "drawUntil": {
      const q = whoIs(p, step.who);
      draw(ctx, q, Math.max(0, step.n - s.players[q].hand.length));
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
      if (target) attachCards(ctx, [...(f.vars[step.cards.var] ?? [])], target);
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
      if (attacker && target) {
        dealAttackDamage(ctx, p, attacker, target, evalAmount(env, step.amount), !!step.ignoreDefenderEffects, step);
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
        if (mon && !shielded(s, f, mon)) addCounters(ctx, mon, n * ids.filter((x) => x === id).length);
      }
      return;
    }
    case "moveCounters": {
      const from = monVar(f, s, step.from);
      const to = monVar(f, s, step.to);
      if (!from || !to || shielded(s, f, to)) return;
      const n = Math.min(evalAmount(env, step.n), from.damage / 10);
      if (n <= 0) return;
      from.damage -= n * 10;
      ctx.ev.push({ t: "heal", target: from.id, amount: n * 10 });
      addCounters(ctx, to, n);
      return;
    }
    case "heal": {
      const mon = monVar(f, s, step.target);
      if (!mon) return;
      const n = Math.min(evalAmount(env, step.amount), mon.damage);
      if (n > 0) {
        mon.damage -= n;
        ctx.ev.push({ t: "heal", target: mon.id, amount: n });
      }
      return;
    }
    case "cure": {
      const mon = step.target === "oppActive" ? s.players[other(p)].active ?? undefined : monVar(f, s, step.target);
      if (!mon) return;
      for (const c of mon.conditions.filter((x) => !step.conditions || step.conditions.includes(x))) {
        mon.conditions = mon.conditions.filter((x) => x !== c);
        ctx.ev.push({ t: "condition", target: mon.id, condition: c, removed: true });
      }
      return;
    }
    case "discardTools": {
      const mons = typeof step.from === "string"
        ? monsIn(s, p, step.from, f.thisId)
        : (f.vars[step.from.var] ?? []).map((id) => findAnywhere(s, id)).filter((m): m is InPlay => !!m);
      const tools = mons.filter((m) => !shielded(s, f, m)).map((m) => m.tool).filter((t): t is string => !!t);
      for (const owner of [0, 1] as PlayerId[]) moveCards(ctx, tools.filter((t) => s.cards[t].owner === owner), "discard");
      if (step.as) f.vars[step.as] = tools;
      return;
    }
    case "condition": {
      const mon = step.target === "oppActive" ? s.players[other(p)].active ?? undefined : monVar(f, s, step.target);
      if (mon && !shielded(s, f, mon)) applyCondition(ctx, mon, step.condition);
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
      if (shielded(s, f, me)) return;
      const pl = s.players[q];
      if (pl.active === me) pl.active = null;
      else pl.bench = pl.bench.filter((m) => m !== me);
      leaveActiveEffects(s, me.id);
      const cards = [...me.stack, ...me.energy, ...(me.tool ? [me.tool] : [])];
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
      if (!isPokemon(c) || c.evolveFrom !== topCard(s, mon).nameEn) return;
      detach(s, uid);
      mon.stack.push(uid);
      mon.evolvedTurn = s.turn;
      mon.conditions = [];
      leaveActiveEffects(s, mon.id);
      ctx.ev.push({ t: "evolve", player: ownerOfMon(s, mon), card: uid, target: mon.id });
      return;
    }
    case "devolve": {
      const mon = step.target === "oppActive" ? s.players[other(p)].active ?? undefined : monVar(f, s, step.target);
      if (!mon || mon.stack.length < 2 || shielded(s, f, mon)) return;
      const q = ownerOfMon(s, mon);
      const uid = mon.stack.pop()!;
      mon.noEvolveTurn = s.turn; // "That Pokémon can't evolve this turn."
      mon.conditions = [];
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
      basic.conditions = [];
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
      if (e.kind === "damageBoost") s.effects.push({ kind: "damageBoost", player: p, turn: s.turn, amount: e.amount, vsEx: e.vsEx, ...(e.from ? { from: e.from } : {}), source });
      else if (e.kind === "itemLock") s.effects.push({ kind: "itemLock", player: other(p), turn: s.turn + 1 });
      else if (e.kind === "damageShield") {
        if (f.thisId) {
          s.effects.push({
            kind: "damageShield", player: p, turn: s.turn + 1, mon: f.thisId,
            ...(e.amount !== undefined ? { amount: e.amount } : {}), ...(e.from ? { from: e.from } : {}), ...(e.effects ? { effects: true as const } : {}), source,
          });
        }
      } else if (e.kind === "cantRetreat") {
        if (onDef) s.effects.push({ kind: "cantRetreat", player: other(p), turn: s.turn + 1, mon: onDef.id });
      } else if (e.kind === "weaken") {
        if (onDef) s.effects.push({ kind: "weaken", player: other(p), turn: s.turn + 1, mon: onDef.id, amount: e.amount, source });
      } else if (e.kind === "vulnerable") {
        if (e.target === "this" && f.thisId) s.effects.push({ kind: "vulnerable", player: p, turn: s.turn + 1, mon: f.thisId, amount: e.amount, source });
        else if (e.target === "oppActive" && onDef) s.effects.push({ kind: "vulnerable", player: other(p), turn: s.turn + 2, mon: onDef.id, amount: e.amount, source });
      } else if (e.target === "oppActive") {
        if (onDef) s.effects.push({ kind: "cantAttack", player: other(p), turn: s.turn + 1, mon: onDef.id, ...(e.attack ? { attack: e.attack } : {}), ...(e.flip ? { flip: true as const } : {}) });
      } else if (f.thisId) {
        s.effects.push({ kind: "cantAttack", player: p, turn: s.turn + 2, mon: f.thisId, ...(e.attack ? { attack: e.attack } : {}) });
      }
      return;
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
      s.stadium = null;
      s.players[owner].discard.push(uid);
      ctx.ev.push({ t: "stadiumDiscarded", player: owner, card: uid, key: s.cards[uid].key });
      return;
    }
    case "stop":
      f.blocks = [];
      return;
    case "discardPokemon": {
      for (const id of f.vars[step.target.var] ?? []) {
        const mon = findAnywhere(s, id);
        if (!mon) continue;
        const q = ownerOfMon(s, mon);
        const pl = s.players[q];
        const cards = [...mon.stack, ...mon.energy, ...(mon.tool ? [mon.tool] : [])];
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
        const pv = me ? previewSteps(s, p, me, steps) : null;
        return { key: o.key, index: o.i, ...(pv ? { damage: pv.damage, base: pv.base, more: pv.more } : {}) };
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
