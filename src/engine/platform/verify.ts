/**
 * Verification of a drafted card script (DESIGN §5), levels L0–L3:
 *
 * - L0 schema: the script fits the DSL, every `{var}` is bound before use,
 *   and every piece of printed text has a script part.
 * - L1 smoke: each attack / Ability / Trainer / Tool / Stadium / Energy runs
 *   on a synthetic board through the real engine, with three answer policies,
 *   plus short random playouts. No throw, no rejected legal action, rule
 *   invariants hold, no card appears or vanishes.
 * - L2 render-back: the script described in English (registry `describe`)
 *   against the printed text: numbers and key words that don't come back.
 *   Warnings for the reviewer, not errors.
 * - L3 properties: sentences we can recognise make assertions about the L1
 *   run ("Draw 2 cards" → a draw of ≥ 2; "is now Poisoned" → a condition
 *   event; printed damage → the opponent's Active is damaged).
 */

import type { CardData, EnergyType } from "@/data/card-data";
import { allCards, registerCards } from "../catalog";
import { cardsOf, inPlay } from "../core";
import { SCRIPTS } from "../effects/cards";
import { stadiumCards } from "../effects/query";
import { describeScript, validateScript } from "../effects/registry";
import type { CardScript } from "../effects/types";
import { applyAction, legalActions, type Action, type GameEvent, type GameState, type PlayerId } from "../index";
import { invariants } from "../simulate";
import { board, mk } from "../effects/testkit";
import { uncoveredUnits, type VerifyResult } from "./pool";

// ------------------------------------------------------------------ L0

/** Keys whose string value names a var (as opposed to binding one with `as`). */
const VAR_KEYS = new Set(["var", "varNotEmpty", "rareCandyStage2For", "heads", "count", "num", "counters"]);
/** Vars a trigger frame starts with (effects/triggers.ts). */
const IMPLICIT_VARS = new Set(["attacker", "energy", "mon", "promoted", "attached", "stack", "damage", "defending"]);

/** `{var}` references that nothing bound earlier (pre-order walk = execution order). */
export function unboundVars(sc: CardScript): string[] {
  const out: string[] = [];
  const walk = (node: unknown, bound: Set<string>) => {
    if (Array.isArray(node)) {
      for (const n of node) walk(n, bound); // a step's `as` stays bound for later steps
      return;
    }
    if (!node || typeof node !== "object") return;
    const o = node as Record<string, unknown>;
    // forEach: `in` is read first, then `as` is bound for the body.
    if (o.op === "forEach") {
      walk(o.in, bound);
      walk(o.do, new Set([...bound, String(o.as)]));
      return;
    }
    for (const [k, v] of Object.entries(o)) {
      if (k === "as") continue;
      if (VAR_KEYS.has(k) && typeof v === "string" && !bound.has(v) && !IMPLICIT_VARS.has(v)) out.push(v);
      else walk(v, bound);
    }
    // Other steps bind `as` for the rest of the frame, after they run.
    if (typeof o.as === "string") bound.add(o.as);
  };
  // Each script part is its own frame: bindings don't carry across parts.
  const parts: unknown[] = [
    ...Object.values(sc.attacks ?? {}), ...(sc.abilities ?? []), sc.trainer, sc.tool, sc.energy, sc.stadium,
  ].filter(Boolean);
  for (const p of parts) walk(p, new Set());
  return [...new Set(out)];
}

/**
 * A `confirm` answered "no" ends the whole frame (interpreter: `f.blocks = []`),
 * not just its block. Nested inside an `if`/`forEach` with steps after that
 * block, "no" would also skip those steps: never what "you may" means.
 */
export function confirmsEndingTooMuch(sc: CardScript): string[] {
  const out: string[] = [];
  const walk = (steps: unknown, label: string, outerAfter: boolean) => {
    if (!Array.isArray(steps)) return;
    steps.forEach((st: Record<string, unknown>, i) => {
      const after = outerAfter || i < steps.length - 1;
      if (st.op === "confirm" && outerAfter) out.push(label);
      for (const k of ["then", "else", "do"]) walk(st[k], label, after);
      for (const o of Array.isArray(st.options) ? st.options : []) walk(o.steps, label, after);
    });
  };
  for (const [i, a] of Object.entries(sc.attacks ?? {})) walk(a.steps, `attack ${i}`, false);
  for (const a of sc.abilities ?? []) walk(a.steps, `ability ${a.name}`, false);
  walk(sc.trainer?.steps, "trainer", false);
  walk(sc.stadium?.activated?.steps, "stadium", false);
  walk(sc.energy?.onAttachFromHand?.steps, "energy", false);
  return [...new Set(out)].map((l) => `${l}: a nested confirm answered "no" ends the whole effect, skipping the steps after its block`);
}

export function l0(sc: unknown): string[] {
  const errors = validateScript(sc);
  if (errors.length) return errors.slice(0, 8);
  return unboundVars(sc as CardScript).map((v) => `var "${v}" is used before anything binds it`);
}

// ------------------------------------------------------------------ L1 board

const ENERGY_KEY: Record<EnergyType, string> = {
  Grass: "grass-energy", Fire: "fire-energy", Water: "water-energy", Lightning: "lightning-energy", Psychic: "psychic-energy",
  Fighting: "fighting-energy", Darkness: "darkness-energy", Metal: "metal-energy", Dragon: "fire-energy", Colorless: "water-energy",
};

/** Basic Energy the generated set lacks, so every attack cost can be paid. */
function ensureEnergy() {
  const have = new Set(allCards().map((c) => c.key));
  const add: CardData[] = (["Grass", "Fighting", "Metal"] as EnergyType[])
    .filter((t) => !have.has(ENERGY_KEY[t]))
    .map((t) => ({ key: ENERGY_KEY[t], tcgdexId: "", nameEn: `${t} Energy`, nameId: `Energi ${t}`, category: "Energy", energyType: "Basic", provides: t }));
  if (add.length) registerCards(add);
}

const DECK = [
  "charmander", "ralts", "dratini", "tynamo", "carvanha", "charmeleon", "kirlia", "dragonair",
  "fire-energy", "water-energy", "psychic-energy", "lightning-energy", "darkness-energy", "grass-energy", "fighting-energy", "metal-energy",
  "ultra-ball", "switch", "dawn", "heros-cape",
];

/**
 * Player 0 on turn 3 with the card under test: as the Active (Pokémon, with
 * Energy for every attack and some damage), in hand (Trainer / Energy), and
 * twice in the deck. Both sides have damaged Benched Pokémon with Energy,
 * cards in hand, deck and discard, so most effects have something to act on.
 */
function smokeBoard(c: CardData): GameState {
  const energyFor = c.category === "Pokemon"
    ? c.attacks.flatMap((a) => a.cost).slice(0, 8).map((t) => ENERGY_KEY[t])
    : [];
  const hand = ["fire-energy", "ultra-ball", "dratini", "charmeleon", "switch", "water-energy"];
  hand.unshift(c.key);
  const s = board(
    {
      active: c.category === "Pokemon" || c.category === "Trainer" && c.fossil ? { key: c.key, damage: 30 } : { key: "mega-gardevoir-ex", damage: 30 },
      bench: [{ key: "charmander", energy: "R", damage: 20 }, { key: "ralts", energy: "P" }, { key: "dragonair", under: ["dratini"], energy: "RW", damage: 40 }],
      hand,
      discard: ["fire-energy", "psychic-energy", "water-energy", "charmander", "ultra-ball", "dawn"],
      deck: [c.key, ...DECK, c.key],
    },
    {
      active: { key: "mega-charizard-x-ex", energy: "RR", damage: 20 },
      bench: [{ key: "ralts", damage: 10 }, { key: "carvanha", energy: "D" }, ...(c.category === "Pokemon" || (c.category === "Trainer" && c.fossil) ? [c.key] : [])],
      hand: ["fire-energy", "switch", "dratini"],
      discard: ["fire-energy", "ralts"],
      deck: DECK,
    },
  );
  const me = s.players[0].active!;
  if (c.category === "Pokemon") me.energy = energyFor.map((k) => mk(s, 0, k));
  return s;
}

/** Every card each player holds anywhere, to catch cards appearing or vanishing. */
function holdings(s: GameState, p: PlayerId): number {
  const pl = s.players[p];
  const field = inPlay(pl).flatMap(cardsOf);
  const stadium = stadiumCards(s).filter((u) => s.cards[u].owner === p).length;
  return pl.deck.length + pl.hand.length + pl.discard.length + pl.prizes.length + field.length + stadium;
}

type Policy = (opts: Action[], rnd: () => number) => Action;
const POLICIES: Policy[] = [
  (o) => o[0],
  (o) => o[o.length - 1],
  (o, rnd) => o[Math.floor(rnd() * o.length)],
];

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Run { before: GameState; after: GameState; events: GameEvent[]; rejected?: string; error?: string }

/** Apply one action, then answer every prompt it raises with `policy`. */
function drive(start: GameState, p: PlayerId, action: Action, policy: Policy, seed: number): Run {
  const rnd = rng(seed);
  const before = structuredClone(start);
  const counts = [holdings(start, 0), holdings(start, 1)];
  const events: GameEvent[] = [];
  let s = start;
  const check = (what: string): string | undefined => {
    const bad = invariants(s).filter((x) => !/owns \d+ cards/.test(x));
    for (const q of [0, 1] as PlayerId[]) if (holdings(s, q) !== counts[q]) bad.push(`p${q} holds ${holdings(s, q)} cards, had ${counts[q]}`);
    return bad.length ? `${what}: ${bad.join("; ")}` : undefined;
  };
  try {
    const r = applyAction(s, p, action);
    if (!r.ok) return { before, after: s, events, rejected: r.error };
    s = r.state;
    events.push(...r.events);
    for (let i = 0; s.pending.length && s.phase !== "finished"; i++) {
      if (i > 60) return { before, after: s, events, error: "prompts never stop" };
      const pr = s.pending[0];
      const opts = legalActions(s, pr.player).filter((a) => a.type === "resolvePrompt" && a.promptId === pr.id);
      if (!opts.length) return { before, after: s, events, error: `${pr.kind} prompt has no legal answer` };
      const res = applyAction(s, pr.player, policy(opts, rnd));
      if (!res.ok) return { before, after: s, events, error: `legal answer rejected: ${res.error}` };
      s = res.state;
      events.push(...res.events);
      const bad = check(`after ${pr.kind}`);
      if (bad) return { before, after: s, events, error: bad };
    }
    return { before, after: s, events, error: check("after the effect") };
  } catch (e) {
    return { before, after: s, events, error: `threw: ${(e as Error).message}` };
  }
}

/** Short random game from the smoke board: passives, triggers and Stadiums get exercised here. */
function playout(start: GameState, seed: number, steps = 40): string | undefined {
  const rnd = rng(seed);
  let s = start;
  const counts = [holdings(s, 0), holdings(s, 1)];
  try {
    for (let i = 0; i < steps && s.phase !== "finished"; i++) {
      const actor = s.pending[0]?.player ?? s.current;
      const opts = legalActions(s, actor).filter((a) => a.type !== "concede");
      const pref = opts.filter((a) => a.type !== "endTurn");
      const a = pref.length && rnd() < 0.85 ? pref[Math.floor(rnd() * pref.length)] : opts.find((x) => x.type === "endTurn") ?? opts[0];
      if (!a) return "no legal action";
      const r = applyAction(s, actor, a);
      if (!r.ok) return `legal ${a.type} rejected: ${r.error}`;
      s = r.state;
      const bad = invariants(s).filter((x) => !/owns \d+ cards/.test(x));
      for (const q of [0, 1] as PlayerId[]) if (holdings(s, q) !== counts[q]) bad.push(`p${q} holds ${holdings(s, q)} cards, had ${counts[q]}`);
      if (bad.length) return `after ${a.type}: ${bad.join("; ")}`;
    }
  } catch (e) {
    return `threw: ${(e as Error).message}`;
  }
}

/** One piece of the card to run: its label, printed text and the action that uses it. */
interface Unit { label: string; text: string; damage?: string; action: (s: GameState) => Action | null }

function unitsOf(c: CardData, sc: CardScript): Unit[] {
  const out: Unit[] = [];
  const handCard = (s: GameState) => s.players[0].hand.find((u) => s.cards[u].key === c.key);
  if (c.category === "Pokemon") {
    for (const i of Object.keys(sc.attacks ?? {})) {
      const a = c.attacks[Number(i)];
      if (!a) continue;
      out.push({ label: `attack ${a.name}`, text: a.effect ?? "", damage: a.damage, action: () => ({ type: "attack", index: Number(i) }) });
    }
    c.abilities.forEach((a, i) => {
      const def = sc.abilities?.find((d) => d.name === a.name);
      if (def?.kind === "activated") {
        out.push({ label: `ability ${a.name}`, text: a.effect, action: (s) => ({ type: "useAbility", pokemon: s.players[0].active!.id, ability: i }) });
      } else if (def?.kind === "onBench" && c.stage === "Basic") {
        // "When you play this Pokémon from your hand onto your Bench": play it from hand.
        out.push({ label: `ability ${a.name}`, text: a.effect, action: (s) => { const u = handCard(s); return u ? { type: "playBasic", card: u } : null; } });
      }
    });
  } else if (c.category === "Trainer") {
    out.push({
      label: `${c.trainerType} text`, text: c.effect,
      action: (s) => {
        const u = handCard(s);
        if (!u) return null;
        if (c.fossil) return { type: "playBasic", card: u };
        return c.trainerType === "Tool" ? { type: "attachTool", card: u, target: s.players[0].active!.id } : { type: "playTrainer", card: u };
      },
    });
  } else if (c.energyType === "Special") {
    out.push({ label: "energy text", text: c.effect ?? "", action: (s) => { const u = handCard(s); return u ? { type: "attachEnergy", card: u, target: s.players[0].active!.id } : null; } });
  }
  return out;
}

// ------------------------------------------------------------------ L2

/** Numbers in printed text, minus energy costs like {R}. */
const numbersIn = (t: string) => [...t.replace(/\{[A-Z]\}/g, "").matchAll(/\b(\d+)\b/g)].map((m) => m[1]);

const KEYWORDS: [RegExp, RegExp, string][] = [
  [/\bcoin\b/i, /coin|flip|heads/i, "coin flip"],
  [/\bBench/i, /bench/i, "Bench"],
  [/\bdiscard/i, /discard/i, "discard"],
  [/\bshuffle/i, /shuffle/i, "shuffle"],
  [/\bheal/i, /heal/i, "heal"],
  [/\bdraw\b/i, /draw/i, "draw"],
  [/\bAsleep\b/, /asleep/i, "Asleep"],
  [/\bBurned\b/, /burn/i, "Burned"],
  [/\bConfused\b/, /confus/i, "Confused"],
  [/\bParalyzed\b/, /paralyz/i, "Paralyzed"],
  [/\bPoisoned\b/, /poison/i, "Poisoned"],
  [/\bswitch\b/i, /switch/i, "switch"],
  [/\bprize/i, /prize/i, "Prize"],
];

export function l2(c: CardData, sc: CardScript, rendered: string[]): string[] {
  const warn: string[] = [];
  const said = rendered.join(" ");
  const texts: string[] = c.category === "Pokemon"
    ? [...c.abilities.map((a) => a.effect), ...c.attacks.map((a, i) => (sc.attacks?.[i] ? `${a.effect ?? ""} ${/[+×]$/.test(a.damage) ? a.damage.slice(0, -1) : ""}` : ""))]
    : c.category === "Trainer" && c.fossil ? c.fossil.abilities.map((a) => a.effect) : [c.effect ?? ""];
  const all = texts.join(" ");
  // Each number in the text should come back; damage counters "10 damage" ×n are rendered as-is.
  for (const n of new Set(numbersIn(all))) if (!new RegExp(`\\b${n}\\b`).test(said)) warn.push(`"${n}" from the text is not in the render`);
  for (const [inText, inRender, name] of KEYWORDS) if (inText.test(all) && !inRender.test(said)) warn.push(`text mentions ${name}, render doesn't`);
  for (const u of uncoveredUnits(c, sc)) warn.push(`no script for ${u}`);
  return warn;
}

// ------------------------------------------------------------------ L3

const UNCERTAIN = /\bflip\b|\bcoin\b|\bIf\b|\bif\b|\bmay\b|\bup to\b|\bChoose\b|\bchoose\b|\bdoesn't\b|\bfor each\b|\bunless\b/;

function l3(u: Unit, r: Run): string[] {
  if (r.rejected || r.error) return [];
  const t = u.text;
  const errs: string[] = [];
  const meBefore = r.before.players[0].active;
  const oppActive = r.before.players[1].active!.id;
  const oppBench = new Set(r.before.players[1].bench.map((m) => m.id));
  const ev = r.events;
  const sure = !UNCERTAIN.test(t);
  const num = (x: string) => (x === "a" || x === "an" ? 1 : Number(x));

  const draw = t.match(/\bdraw (\d+|a) cards?\b/i);
  // "Draw 3 cards from the bottom of your deck" is a move, not a draw from the top.
  if (draw && sure && !/until|from the bottom/i.test(t)) {
    const n = num(draw[1]);
    const drawn = ev.filter((e) => e.t === "draw" && e.player === 0).reduce((k, e) => k + (e as { cards: string[] }).cards.length, 0);
    if (drawn < n) errs.push(`"draw ${draw[1]}": player drew ${drawn}`);
  }
  if (sure && /Search your deck/i.test(t) && /shuffle your deck/i.test(t) && !ev.some((e) => e.t === "shuffle" && e.player === 0)) {
    errs.push(`"search … shuffle your deck": no shuffle`);
  }
  const heal = t.match(/^Heal (\d+) damage from (?:this Pokémon|your Active Pokémon)/);
  if (heal && sure && !ev.some((e) => e.t === "heal")) errs.push(`"heal ${heal[1]}": nothing healed`);
  const cond = t.match(/Your opponent's Active Pokémon is now (Asleep|Burned|Confused|Paralyzed|Poisoned)\./);
  if (cond && sure && !ev.some((e) => e.t === "ko")) {
    const ok = ev.some((e) => e.t === "condition" && e.target === oppActive && e.condition === cond[1] && !e.removed);
    if (!ok) errs.push(`"is now ${cond[1]}": no such condition`);
  }
  const self = t.match(/This Pokémon also does (\d+) damage to itself/);
  if (self && sure && meBefore && !ev.some((e) => e.t === "damage" && e.target === meBefore.id && e.amount === Number(self[1]))) {
    errs.push(`"${self[1]} damage to itself": not dealt`);
  }
  const snipe = t.match(/(\d+) damage to (1|each|2) of your opponent's Benched Pokémon(?!\s*ex\b)/);
  if (snipe && sure && oppBench.size && !ev.some((e) => e.t === "damage" && oppBench.has(e.target))) {
    errs.push(`"${snipe[1]} damage to … Benched": no Benched Pokémon damaged`);
  }
  const discardE = t.match(/^Discard (\d+|an|all) (?:\{\w\} )?Energy from this Pokémon/);
  if (discardE && meBefore) {
    const after = [...inPlay(r.after.players[0])].find((m) => m.id === meBefore.id);
    if (after && after.energy.length >= meBefore.energy.length) errs.push(`"discard ${discardE[1]} Energy from this Pokémon": none discarded`);
  }
  // Printed damage: the attack hits the opponent's Active (unless the text makes it conditional).
  if (u.damage && /^\d+$/.test(u.damage) && Number(u.damage) > 0 && sure && !/prevent|Defending|Bench/i.test(t)) {
    if (!ev.some((e) => e.t === "damage" && e.target === oppActive && !e.confusion)) errs.push(`printed ${u.damage} damage: the opponent's Active took none`);
  }
  return errs;
}

// ------------------------------------------------------------------ all levels

/** Run L0–L3 on one card with a candidate script. Leaves engine state as it found it. */
export function verifyCard(c: CardData, sc: CardScript): VerifyResult {
  const res: VerifyResult = { l0: l0(sc), l1: [], l2: [], l3: [], rendered: [] };
  if (res.l0.length) return res;
  res.l3.push(...confirmsEndingTooMuch(sc));
  res.rendered = describeScript(sc);
  res.l2 = l2(c, sc, res.rendered);

  ensureEnergy();
  registerCards([c]);
  const saved = SCRIPTS[c.key];
  SCRIPTS[c.key] = sc;
  try {
    for (const u of unitsOf(c, sc)) {
      POLICIES.forEach((policy, i) => {
        const s = smokeBoard(c);
        const a = u.action(s);
        if (!a) return;
        const r = drive(s, 0, a, policy, 7 + i);
        if (r.error) res.l1.push(`${u.label} (policy ${i}): ${r.error}`);
        else if (r.rejected && i === 0) res.l2.push(`${u.label} could not run on the smoke board: ${r.rejected}`);
        if (i === 0) res.l3.push(...l3(u, r).map((x) => `${u.label}: ${x}`));
      });
    }
    for (const seed of [1, 2, 3]) {
      const err = playout(smokeBoard(c), seed);
      if (err) res.l1.push(`playout ${seed}: ${err}`);
    }
  } finally {
    if (saved) SCRIPTS[c.key] = saved;
    else delete SCRIPTS[c.key];
  }
  res.l1 = [...new Set(res.l1)];
  return res;
}
