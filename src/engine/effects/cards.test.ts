/**
 * One test (or more) per scripted card. Each builds a small board directly,
 * runs the real engine through applyAction, and checks the card's effect.
 */

import { describe, expect, it } from "vitest";
import { isBasicPokemon } from "../catalog";
import { canAttack } from "../combat";
import { cardOf, inPlay, newFlags, newInPlay, topCard } from "../core";
import { applyAction, createGame, eventsFor, legalActions, viewFor, type Action, type GameEvent, type GameState, type InPlay, type PlayerId, type Prompt } from "../index";
import { moveCards } from "./interpreter";
import { coverage } from "./coverage";
import { maxHp, retreatCost } from "./query";

// ------------------------------------------------------------ harness

const E: Record<string, string> = { R: "fire-energy", W: "water-energy", L: "lightning-energy", P: "psychic-energy", D: "darkness-energy" };
type MonSpec = string | { key: string; energy?: string; damage?: number; tool?: string; under?: string[]; fresh?: boolean };
interface SideSpec { active?: MonSpec; bench?: MonSpec[]; hand?: string[]; discard?: string[]; deck?: string[]; prizes?: number }

let serial = 0;
function mk(s: GameState, owner: PlayerId, key: string): string {
  const uid = `t${owner}-${key}-${serial++}`;
  s.cards[uid] = { uid, key, owner };
  return uid;
}
function mon(s: GameState, owner: PlayerId, spec: MonSpec): InPlay {
  const o = typeof spec === "string" ? { key: spec } : spec;
  const stack = [...(o.under ?? []), o.key].map((k) => mk(s, owner, k));
  const m = newInPlay(s, stack[0]);
  m.stack = stack;
  m.enteredTurn = o.fresh ? s.turn : 0;
  m.energy = [...(o.energy ?? "")].map((ch) => mk(s, owner, E[ch]));
  m.tool = o.tool ? mk(s, owner, o.tool) : null;
  m.damage = o.damage ?? 0;
  return m;
}

/** A playing game on player 0's 2nd turn (turn 3) with exactly these zones. Filler deck = Water Energy. */
function board(p0: SideSpec, p1: SideSpec = {}, turn = 3): GameState {
  let { state: s } = createGame({ decks: ["charizard", "sharpedo"], seed: 1 });
  s = act(s, s.pending[0].player, { type: "resolvePrompt", promptId: s.pending[0].id, choice: { kind: "chooseFirst", goFirst: s.pending[0].player === 0 } });
  for (const p of [0, 1] as PlayerId[]) {
    const basic = s.players[p].hand.find((u) => isBasicPokemon(cardOf(s, u)))!;
    s = act(s, p, { type: "setup", active: basic, bench: [] });
  }
  while (s.pending.length) s = act(s, s.pending[0].player, { type: "resolvePrompt", promptId: s.pending[0].id, choice: { kind: "mulliganDraw", count: 0 } });
  s.turn = turn;
  s.current = turn % 2 === 1 ? 0 : 1;
  s.flags = newFlags();
  s.effects = [];
  ([p0, p1] as SideSpec[]).forEach((spec, i) => {
    const p = i as PlayerId;
    const pl = s.players[p];
    pl.active = mon(s, p, spec.active ?? "mega-dragonite-ex");
    pl.bench = (spec.bench ?? []).map((b) => mon(s, p, b));
    pl.hand = (spec.hand ?? []).map((k) => mk(s, p, k));
    pl.discard = (spec.discard ?? []).map((k) => mk(s, p, k));
    pl.deck = (spec.deck ?? Array(20).fill("water-energy")).map((k: string) => mk(s, p, k));
    pl.prizes = Array.from({ length: spec.prizes ?? 6 }, () => mk(s, p, "water-energy"));
  });
  return s;
}

function act(s: GameState, p: PlayerId, a: Action): GameState {
  const r = applyAction(s, p, a);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function rejected(s: GameState, p: PlayerId, a: Action): string {
  const r = applyAction(s, p, a);
  if (r.ok) throw new Error(`expected ${a.type} to be rejected`);
  return r.error;
}

const keyOf = (s: GameState, uid: string) => s.cards[uid].key;
const keys = (s: GameState, uids: string[]) => uids.map((u) => keyOf(s, u)).sort();
const handUid = (s: GameState, p: PlayerId, key: string) => {
  const u = s.players[p].hand.find((x) => keyOf(s, x) === key);
  if (!u) throw new Error(`${key} not in hand`);
  return u;
};
const monOf = (s: GameState, p: PlayerId, key: string) => {
  const m = inPlay(s.players[p]).find((x) => topCard(s, x).key === key);
  if (!m) throw new Error(`${key} not in play`);
  return m;
};
const top = (s: GameState) => s.pending[0] as Prompt;

/** Answer the pending effectChoose with the options whose card key is listed (or exact uids). */
function pick(s: GameState, ...want: string[]): GameState {
  const pr = top(s);
  if (pr.kind !== "effectChoose") throw new Error(`expected effectChoose, got ${pr.kind}`);
  const picks: string[] = [];
  for (const w of want) {
    const nameOf = (o: string) => {
      const m = inPlay(s.players[s.cards[o].owner]).find((x) => x.id === o);
      return m ? topCard(s, m).key : keyOf(s, o);
    };
    const u = pr.options.find((o) => !picks.includes(o) && (o === w || nameOf(o) === w));
    if (!u) throw new Error(`option ${w} not offered`);
    picks.push(u);
  }
  return act(s, pr.player, { type: "resolvePrompt", promptId: pr.id, choice: { kind: "effectChoose", picks } });
}
const confirm = (s: GameState, yes: boolean) =>
  act(s, top(s).player, { type: "resolvePrompt", promptId: top(s).id, choice: { kind: "effectConfirm", yes } });
const number = (s: GameState, value: number) =>
  act(s, top(s).player, { type: "resolvePrompt", promptId: top(s).id, choice: { kind: "effectNumber", value } });

const play = (s: GameState, key: string, p: PlayerId = 0) => act(s, p, { type: "playTrainer", card: handUid(s, p, key) });
const ability = (s: GameState, key: string, p: PlayerId = 0) => act(s, p, { type: "useAbility", pokemon: monOf(s, p, key).id, ability: 0 });
const attack = (s: GameState, index: number, p: PlayerId = 0) => act(s, p, { type: "attack", index });
const oppActive = (s: GameState, p: PlayerId = 1) => s.players[p].active!;

// ------------------------------------------------------------- coverage

describe("coverage", () => {
  it("every card in the 4 decks is scripted or vanilla, none custom", () => {
    expect(coverage().filter((c) => c.status === "missing")).toEqual([]);
  });
});

// -------------------------------------------------------------- Pokémon

describe("Pokémon", () => {
  it("attack previews: counted energy, Weakness/defender reductions, coin flips and discards", () => {
    // Mega Symphonia: 50 × Psychic Energy on all your Pokémon (3 here) = 150; Diamond Coat −30.
    let s = board({ active: { key: "mega-gardevoir-ex", under: ["ralts", "kirlia"], energy: "PP" }, bench: [{ key: "ralts", energy: "P" }] }, { active: "mega-diancie-ex" });
    const g = s.players[0].active!;
    expect(viewFor(s, 0).attackPreview[g.id][1]).toEqual({ damage: 120, base: 150, more: false });
    s = attack(s, 1);
    expect(oppActive(s).damage).toBe(120); // the preview matches what the attack does
    // Kangaskhan: 200 + 50 per heads → "200+"; Charizard X: 90 × discarded → not known ahead.
    const k = board({ active: { key: "mega-kangaskhan-ex", energy: "WWW" } }, { active: "dratini" });
    expect(viewFor(k, 0).attackPreview[k.players[0].active!.id][0]).toMatchObject({ base: 200, more: true });
    const c = board({ active: { key: "mega-charizard-x-ex", under: ["charmander", "charmeleon"], energy: "RR" } });
    expect(viewFor(c, 0).attackPreview[c.players[0].active!.id][0]).toBeNull();
  });

  it("Hero's Cape + Diamond Coat: Mega Diancie ex survives Ryuno Glide at 70, and the view says 370 max HP", () => {
    let s = board({ active: { key: "mega-dragonite-ex", under: ["dratini", "dragonair"], energy: "WLL" } }, { active: { key: "mega-diancie-ex", tool: "heros-cape" }, bench: ["ralts"] });
    s = attack(s, 0);
    const d = oppActive(s);
    expect(d.damage).toBe(300);
    expect(viewFor(s, 0).maxHp[d.id]).toBe(370);
  });

  it("Mega Gardevoir ex — Overflowing Wishes: each Benched Pokémon's Energy pick names that Pokémon", () => {
    let s = board({ active: { key: "mega-gardevoir-ex", under: ["ralts", "kirlia"], energy: "P" }, bench: ["ralts", "munkidori"], deck: ["psychic-energy", "psychic-energy", "dawn"] });
    const [a, b] = s.players[0].bench.map((m) => m.id);
    s = attack(s, 0);
    expect(top(s)).toMatchObject({ kind: "effectChoose", about: a });
    s = pick(s, "psychic-energy");
    expect(top(s)).toMatchObject({ kind: "effectChoose", about: b });
    s = pick(s, "psychic-energy");
    expect(s.players[0].bench.map((m) => m.energy.length)).toEqual([1, 1]);
  });

  it("Carvanha — Reckless Charge: 30, and 10 to itself", () => {
    let s = board({ active: { key: "carvanha", energy: "D" } });
    s = attack(s, 0);
    expect(oppActive(s).damage).toBe(30);
    expect(s.players[0].active!.damage).toBe(10);
  });

  it("Charmander — Agile: no Retreat Cost only without Energy", () => {
    let s = board({ active: "charmander", bench: ["dratini"] });
    expect(retreatCost(s, 0, s.players[0].active!)).toBe(0);
    s = act(s, 0, { type: "retreat", benchIndex: 0, energy: [] });
    const s2 = board({ active: { key: "charmander", energy: "R" }, bench: ["dratini"] });
    expect(retreatCost(s2, 0, s2.players[0].active!)).toBe(2);
  });

  it("Dragonair — Evolutionary Guidance: needs Energy, searches an Evolution Pokémon", () => {
    const deck = ["dratini", "mega-dragonite-ex", "water-energy"];
    let s = board({ bench: [{ key: "dragonair", under: ["dratini"] }], deck });
    expect(rejected(s, 0, { type: "useAbility", pokemon: monOf(s, 0, "dragonair").id, ability: 0 })).toMatch(/belum bisa dipakai/);
    s = board({ bench: [{ key: "dragonair", under: ["dratini"], energy: "W" }], deck });
    s = ability(s, "dragonair");
    expect(keys(s, top(s).kind === "effectChoose" ? (top(s) as { options: string[] }).options : [])).toEqual(["mega-dragonite-ex"]);
    s = pick(s, "mega-dragonite-ex");
    expect(keys(s, s.players[0].hand)).toEqual(["mega-dragonite-ex"]);
    expect(rejected(s, 0, { type: "useAbility", pokemon: monOf(s, 0, "dragonair").id, ability: 0 })).toMatch(/sudah dipakai/);
  });

  it("Eelektrik — Dynamotor: Basic Lightning from discard to a Benched Pokémon", () => {
    let s = board({ active: { key: "eelektrik", under: ["tynamo"] }, bench: ["zeraora"], discard: ["lightning-energy", "fire-energy"] });
    s = ability(s, "eelektrik"); // single choices resolve automatically
    expect(keys(s, monOf(s, 0, "zeraora").energy)).toEqual(["lightning-energy"]);
    expect(keys(s, s.players[0].discard)).toEqual(["fire-energy"]);
  });

  it("Emolga — Minor Errand-Running: up to 2 Basic Energy from the deck", () => {
    let s = board({ active: { key: "emolga", energy: "W" }, deck: ["fire-energy", "dawn", "lightning-energy", "psychic-energy"] });
    s = attack(s, 0);
    s = pick(s, "fire-energy", "lightning-energy");
    expect(keys(s, s.players[0].hand)).toEqual(["fire-energy", "lightning-energy"]);
    expect(s.players[0].deck).toHaveLength(2);
  });

  it("Emolga — Sky Return: 30, then Emolga and its cards go to the hand", () => {
    let s = board({ active: { key: "emolga", energy: "L", tool: "air-balloon" }, bench: ["zeraora"] });
    s = attack(s, 1);
    expect(oppActive(s).damage).toBe(30);
    expect(keys(s, s.players[0].hand)).toEqual(["air-balloon", "emolga", "lightning-energy"]);
    expect(top(s)).toMatchObject({ kind: "promote", player: 0 });
  });

  it("Fezandipiti ex — Flip the Script: draw 3 only after a KO in the opponent's last turn, once per turn", () => {
    let s = board({ active: "fezandipiti-ex", bench: ["fezandipiti-ex"] });
    expect(legalActions(s, 0).some((a) => a.type === "useAbility")).toBe(false);
    s.koTurn[0] = s.turn - 1;
    s = ability(s, "fezandipiti-ex");
    expect(s.players[0].hand).toHaveLength(3);
    const benched = s.players[0].bench[0];
    expect(rejected(s, 0, { type: "useAbility", pokemon: benched.id, ability: 0 })).toMatch(/sudah dipakai/);
  });

  it("Fezandipiti ex — Cruel Arrow: 100 to any Pokémon, no Weakness on the Bench", () => {
    let s = board({ active: { key: "fezandipiti-ex", energy: "WWW" } }, { bench: ["meowth-ex"] });
    s = attack(s, 0);
    s = pick(s, "meowth-ex");
    expect(monOf(s, 1, "meowth-ex").damage).toBe(100);
    expect(oppActive(s).damage).toBe(0);
  });

  it("Frillish — Oceanic Gloom: the opponent can't play Items next turn", () => {
    let s = board({ active: { key: "frillish", energy: "P" } }, { hand: ["switch", "bosss-orders"], bench: ["dratini"] });
    s = attack(s, 0);
    expect(oppActive(s).damage).toBe(20);
    expect(rejected(s, 1, { type: "playTrainer", card: handUid(s, 1, "switch") })).toMatch(/Barang/);
  });

  it("Heatmor — Licking Catch: up to 3 Fire Pokémon / Basic Fire Energy", () => {
    let s = board({ active: { key: "heatmor", energy: "R" }, deck: ["charmander", "fire-energy", "dratini", "water-energy", "reshiram"] });
    s = attack(s, 0);
    expect(keys(s, (top(s) as { options: string[] }).options)).toEqual(["charmander", "fire-energy", "reshiram"]);
    s = pick(s, "charmander", "fire-energy", "reshiram");
    expect(keys(s, s.players[0].hand)).toEqual(["charmander", "fire-energy", "reshiram"]);
  });

  it("Jellicent ex — Oceanic Curse: blocks the opponent's Items and Tools while Active", () => {
    const s = board({ hand: ["switch", "air-balloon"], bench: ["dratini"] }, { active: { key: "jellicent-ex", under: ["frillish"] } });
    expect(rejected(s, 0, { type: "playTrainer", card: handUid(s, 0, "switch") })).toMatch(/memblokir/);
    expect(rejected(s, 0, { type: "attachTool", card: handUid(s, 0, "air-balloon"), target: s.players[0].active!.id })).toMatch(/Alat Pokémon/);
  });

  it("Jellicent ex — Power Press: +80 with 2 extra Energy", () => {
    let s = board({ active: { key: "jellicent-ex", under: ["frillish"], energy: "PW" } });
    s = attack(s, 0);
    expect(oppActive(s).damage).toBe(80);
    s = board({ active: { key: "jellicent-ex", under: ["frillish"], energy: "PWWW" } });
    s = attack(s, 0);
    expect(oppActive(s).damage).toBe(160);
  });

  it("Keldeo ex — Gale Thrust: 30, or 120 after moving to the Active Spot this turn", () => {
    let s = board({ active: { key: "keldeo-ex", energy: "WW" } });
    s = attack(s, 0);
    expect(oppActive(s).damage).toBe(30);
    s = board({ active: { key: "charmander" }, bench: [{ key: "keldeo-ex", energy: "WW" }] });
    s = act(s, 0, { type: "retreat", benchIndex: 0, energy: [] });
    s = attack(s, 0);
    expect(oppActive(s).damage).toBe(120);
  });

  it("Keldeo ex — Sonic Edge: ignores the defender's Diamond Coat", () => {
    let s = board({ active: { key: "keldeo-ex", energy: "WWW" } }, { active: "mega-diancie-ex" });
    s = attack(s, 1);
    expect(oppActive(s).damage).toBe(120);
  });

  it("Kirlia — Call Sign: up to 3 Pokémon", () => {
    let s = board({ active: { key: "kirlia", under: ["ralts"], energy: "P" }, deck: ["ralts", "dawn", "mega-gardevoir-ex", "latias-ex", "munkidori"] });
    s = attack(s, 0);
    s = pick(s, "ralts", "mega-gardevoir-ex", "munkidori");
    expect(keys(s, s.players[0].hand)).toEqual(["mega-gardevoir-ex", "munkidori", "ralts"]);
  });

  it("Latias ex — Skyliner: your Basic Pokémon have no Retreat Cost", () => {
    const s = board({ active: "mega-kangaskhan-ex", bench: ["latias-ex", { key: "kirlia", under: ["ralts"] }] });
    expect(retreatCost(s, 0, s.players[0].active!)).toBe(0);
    expect(retreatCost(s, 0, monOf(s, 0, "kirlia"))).toBe(1);
    const opp = board({}, { active: "mega-kangaskhan-ex", bench: ["latias-ex"] });
    expect(retreatCost(opp, 0, opp.players[0].active!)).toBe(2); // only your own Pokémon
  });

  it("Latias ex — Eon Blade: 200, then it can't attack during your next turn", () => {
    let s = board({ active: { key: "latias-ex", energy: "PPW" } });
    s = attack(s, 0);
    expect(oppActive(s).damage).toBe(200);
    s = act(s, 1, { type: "endTurn" });
    expect(canAttack(s, 0, 0)).toMatch(/tidak bisa menyerang/);
    s = act(s, 0, { type: "endTurn" });
    s = act(s, 1, { type: "endTurn" });
    expect(canAttack(s, 0, 0)).toBeNull();
  });

  it("Lillie's Clefairy ex — Fairy Zone + Full Moon Rondo: Dragons become weak to Psychic", () => {
    let s = board({ active: { key: "lillies-clefairy-ex", energy: "PW" }, bench: ["ralts"] }, { bench: ["dratini", "tatsugiri"] });
    s = attack(s, 0);
    expect(oppActive(s).damage).toBe((20 + 20 * 3) * 2); // Mega Dragonite ex has no printed Weakness
  });

  it("Mega Charizard X ex — Inferno X: 90 per Fire Energy discarded from any of your Pokémon", () => {
    let s = board({
      active: { key: "mega-charizard-x-ex", under: ["charmander", "charmeleon"], energy: "RR" },
      bench: [{ key: "oricorio-ex", energy: "RW" }],
    });
    s = attack(s, 0);
    expect((top(s) as { options: string[] }).options).toHaveLength(3);
    s = pick(s, ...(top(s) as { options: string[] }).options);
    expect(oppActive(s).damage).toBe(270);
    expect(keys(s, s.players[0].discard)).toEqual(["fire-energy", "fire-energy", "fire-energy"]);
    expect(keys(s, monOf(s, 0, "oricorio-ex").energy)).toEqual(["water-energy"]);
  });

  it("Mega Diancie ex — Diamond Coat −30 after W/R; Garland Ray 120 per discarded Energy", () => {
    let s = board({ active: { key: "mega-diancie-ex", energy: "PPP" } }, { active: { key: "mega-diancie-ex", energy: "PP" } });
    s = attack(s, 0);
    s = pick(s, ...(top(s) as { options: string[] }).options.slice(0, 2));
    expect(oppActive(s).damage).toBe(240 - 30);
    expect(s.players[0].active!.energy).toHaveLength(1);
  });

  it("Mega Dragonite ex — Sky Transport switches; Ryuno Glide discards 2 Energy", () => {
    let s = board({ active: "dratini", bench: [{ key: "mega-dragonite-ex", under: ["dratini", "dragonair"], energy: "WLLL" }] });
    s = ability(s, "mega-dragonite-ex");
    expect(topCard(s, s.players[0].active!).key).toBe("mega-dragonite-ex");
    s = attack(s, 0);
    expect(oppActive(s).damage).toBe(330);
    s = pick(s, "lightning-energy", "lightning-energy");
    expect(keys(s, s.players[0].active!.energy)).toEqual(["lightning-energy", "water-energy"]);
  });

  it("Mega Gardevoir ex — Overflowing Wishes: a Basic Psychic Energy for each Benched Pokémon", () => {
    let s = board({
      active: { key: "mega-gardevoir-ex", under: ["ralts", "kirlia"], energy: "P" },
      bench: ["ralts", "munkidori"],
      deck: ["psychic-energy", "psychic-energy", "water-energy"],
    });
    s = attack(s, 0);
    s = pick(s, "psychic-energy");
    s = pick(s, "psychic-energy");
    expect(s.players[0].bench.map((m) => keys(s, m.energy))).toEqual([["psychic-energy"], ["psychic-energy"]]);
  });

  it("Mega Gardevoir ex — Mega Symphonia: 50 per Psychic Energy on all your Pokémon", () => {
    let s = board({
      active: { key: "mega-gardevoir-ex", under: ["ralts", "kirlia"], energy: "PW" },
      bench: [{ key: "ralts", energy: "PP" }],
    });
    s.players[0].bench[0].energy.push(mk(s, 0, "telepathic-psychic-energy"));
    s = attack(s, 1);
    expect(oppActive(s).damage).toBe(50 * 4);
  });

  it("Mega Kangaskhan ex — Run Errand: Active only, 1 per turn; Rapid-Fire Combo flips until tails", () => {
    let s = board({ active: "mega-kangaskhan-ex", bench: ["mega-kangaskhan-ex"] });
    s = ability(s, "mega-kangaskhan-ex");
    expect(s.players[0].hand).toHaveLength(2);
    expect(rejected(s, 0, { type: "useAbility", pokemon: s.players[0].bench[0].id, ability: 0 })).toBeTruthy();

    s = board({ active: { key: "mega-kangaskhan-ex", energy: "WWW" } });
    const r = applyAction(s, 0, { type: "attack", index: 0 });
    if (!r.ok) throw new Error(r.error);
    const flips = r.events.filter((e) => e.t === "coin" && e.reason === "effect") as { heads: boolean }[];
    expect(flips.at(-1)!.heads).toBe(false);
    expect(r.state.players[1].active!.damage).toBe(200 + 50 * (flips.length - 1));
  });

  it("Mega Kangaskhan ex — Rapid-Fire Combo: tails first means 200; Maximum Belt adds 50 only vs an ex", () => {
    let tailsFirst = 0;
    for (let rng = 0; rng < 200; rng++) {
      for (const [opp, belt, bonus] of [["dratini", false, 0], ["mega-dragonite-ex", false, 0], ["mega-dragonite-ex", true, 50], ["dratini", true, 0]] as const) {
        const s = board({ active: { key: "mega-kangaskhan-ex", energy: "WWW", tool: belt ? "maximum-belt" : undefined } }, { active: opp });
        s.rng = rng * 7919;
        const r = applyAction(s, 0, { type: "attack", index: 0 });
        if (!r.ok) throw new Error(r.error);
        const heads = r.events.filter((e) => e.t === "coin" && e.reason === "effect" && e.heads).length;
        if (heads === 0) tailsFirst++;
        const dealt = r.events.find((e) => e.t === "damage" && e.target === s.players[1].active!.id) as { amount: number };
        expect(dealt.amount).toBe(200 + 50 * heads + bonus);
        // The log's breakdown: only sent when something changed the base amount.
        expect((dealt as { parts?: unknown }).parts).toEqual(bonus ? [{ k: "base", n: 200 + 50 * heads }, { k: "plus", n: 50, card: "maximum-belt" }] : undefined);
      }
    }
    expect(tailsFirst).toBeGreaterThan(0);
  });

  it("Mega Sharpedo ex — Greedy Fang draws 2; Hungry Jaws +150 when damaged", () => {
    let s = board({ active: { key: "mega-sharpedo-ex", under: ["carvanha"], energy: "DD" } });
    s = attack(s, 0);
    expect(oppActive(s).damage).toBe(70);
    expect(s.players[0].hand).toHaveLength(2);
    s = board({ active: { key: "mega-sharpedo-ex", under: ["carvanha"], energy: "DD", damage: 10 } });
    s = attack(s, 1);
    expect(oppActive(s).damage).toBe(270);
  });

  it("Meowth ex — Last-Ditch Catch: optional Supporter search when benched from hand, 1 Last-Ditch per turn", () => {
    let s = board({ hand: ["meowth-ex", "meowth-ex"], deck: ["dawn", "switch", "hilda"] });
    s = act(s, 0, { type: "playBasic", card: s.players[0].hand[0] });
    expect(top(s).kind).toBe("effectConfirm");
    s = confirm(s, true);
    s = pick(s, "hilda");
    expect(keys(s, s.players[0].hand)).toEqual(["hilda", "meowth-ex"]);
    s = act(s, 0, { type: "playBasic", card: handUid(s, 0, "meowth-ex") });
    expect(s.pending).toEqual([]); // second Last-Ditch this turn isn't offered

    let d = board({ hand: ["meowth-ex"], deck: ["dawn"] });
    d = act(d, 0, { type: "playBasic", card: d.players[0].hand[0] });
    d = confirm(d, false);
    expect(d.players[0].hand).toEqual([]);
  });

  it("Meowth ex — Tuck Tail: 60, then back to hand", () => {
    let s = board({ active: { key: "meowth-ex", energy: "WWW" }, bench: ["dratini"] });
    s = attack(s, 0);
    expect(oppActive(s).damage).toBe(60);
    expect(keys(s, s.players[0].hand)).toContain("meowth-ex");
  });

  it("Munkidori — Adrena-Brain moves up to 3 counters; Mind Bend confuses", () => {
    let s = board({ active: { key: "munkidori", energy: "D" }, bench: [{ key: "keldeo-ex", damage: 50 }] }, { bench: ["dratini"] });
    s = ability(s, "munkidori"); // Keldeo ex is the only damaged one → chosen automatically
    s = pick(s, "dratini");
    expect(top(s)).toMatchObject({ kind: "effectNumber", min: 1, max: 3 });
    s = number(s, 3);
    expect(monOf(s, 0, "keldeo-ex").damage).toBe(20);
    expect(monOf(s, 1, "dratini").damage).toBe(30);

    s = board({ active: { key: "munkidori", energy: "PW" } });
    s = attack(s, 0);
    expect(oppActive(s).conditions).toEqual(["Confused"]);
  });

  it("Munkidori — Adrena-Brain KOs mid-turn: prizes are taken and the opponent promotes", () => {
    let s = board({ active: { key: "munkidori", energy: "D", damage: 30 } }, { active: { key: "tynamo", damage: 10 }, bench: ["dratini"] });
    s = ability(s, "munkidori");
    s = pick(s, "tynamo");
    s = number(s, 3);
    expect(top(s)).toMatchObject({ kind: "takePrize", player: 0, count: 1 });
    expect(s.pending[1]).toMatchObject({ kind: "promote", player: 1 });
  });

  it("Oricorio ex — Excited Turbo: Fire to a Benched Fire Pokémon, as often as you like, needs a Fire Mega", () => {
    let s = board({ active: "oricorio-ex", bench: ["charmander"], hand: ["fire-energy", "fire-energy"] });
    expect(legalActions(s, 0).some((a) => a.type === "useAbility")).toBe(false);
    s = board({ active: "oricorio-ex", bench: ["charmander", { key: "mega-charizard-x-ex", under: ["charmander", "charmeleon"] }], hand: ["fire-energy", "fire-energy"] });
    s = ability(s, "oricorio-ex");
    s = pick(s, "fire-energy");
    s = pick(s, "charmander");
    s = ability(s, "oricorio-ex"); // last Fire Energy → chosen automatically
    s = pick(s, "mega-charizard-x-ex");
    expect(s.players[0].hand).toEqual([]);
    expect(monOf(s, 0, "mega-charizard-x-ex").energy).toHaveLength(1);
  });

  it("Oricorio ex — Excited Turbo by drag & drop: every (Energy, target) pair is a legal use, no prompts", () => {
    let s = board({ active: "oricorio-ex", bench: ["charmander", { key: "mega-charizard-x-ex", under: ["charmander", "charmeleon"] }], hand: ["fire-energy", "fire-energy", "water-energy"] });
    const drops = () => legalActions(s, 0).filter((a): a is Extract<Action, { type: "useAbility" }> => a.type === "useAbility" && !!a.picks);
    expect(drops()).toHaveLength(4); // 2 Fire × 2 Benched Fire Pokémon; Water isn't offered
    const mega = monOf(s, 0, "mega-charizard-x-ex").id;
    for (let i = 0; i < 2; i++) {
      s = act(s, 0, drops().find((a) => a.picks!.t[0] === mega)!);
      expect(s.pending).toEqual([]);
    }
    expect(monOf(s, 0, "mega-charizard-x-ex").energy).toHaveLength(2);
    expect(s.flags.energyAttached).toBe(false); // the normal once-per-turn attach is still free
    expect(drops()).toHaveLength(0);
    // A pick outside the options is refused.
    const bad = board({ active: "oricorio-ex", bench: ["charmander", { key: "mega-charizard-x-ex", under: ["charmander", "charmeleon"] }], hand: ["fire-energy", "water-energy"] });
    const ori = monOf(bad, 0, "oricorio-ex");
    expect(rejected(bad, 0, { type: "useAbility", pokemon: ori.id, ability: 0, picks: { e: [handUid(bad, 0, "water-energy")], t: [ori.id] } })).toBeTruthy();
  });

  it("Pecharunt ex — Subjugating Chains: switch in a Benched Darkness Pokémon, now Poisoned", () => {
    let s = board({ active: "pecharunt-ex", bench: ["pecharunt-ex", "carvanha"] });
    s = ability(s, "pecharunt-ex");
    expect(topCard(s, s.players[0].active!).key).toBe("carvanha");
    expect(s.players[0].active!.conditions).toEqual(["Poisoned"]);
    expect(legalActions(s, 0).some((a) => a.type === "useAbility")).toBe(false);
  });

  it("Pecharunt ex — Irritated Outburst: 60 per Prize your opponent has taken", () => {
    let s = board({ active: { key: "pecharunt-ex", energy: "DD" } }, { prizes: 4 });
    s = attack(s, 0);
    expect(oppActive(s).damage).toBe(120);
  });

  it("Ralts — Collect draws 1", () => {
    let s = board({ active: { key: "ralts", energy: "W" } });
    s = attack(s, 0);
    expect(s.players[0].hand).toHaveLength(1);
  });

  it("Reshiram — Burning Flare: 240 and 60 to itself", () => {
    let s = board({ active: { key: "reshiram", energy: "RRRR" } });
    s = attack(s, 1);
    expect(oppActive(s).damage).toBe(240);
    expect(s.players[0].active!.damage).toBe(60);
  });

  it("Seviper — Excited Power: +120 with a Darkness Mega ex in play", () => {
    let s = board({ active: { key: "seviper", energy: "DDD" } });
    s = attack(s, 0);
    expect(oppActive(s).damage).toBe(120);
    s = board({ active: { key: "seviper", energy: "DDD" }, bench: [{ key: "mega-sharpedo-ex", under: ["carvanha"] }] });
    s = attack(s, 0);
    expect(oppActive(s).damage).toBe(240);
  });

  it("Tatsugiri — Attract Customers: a Supporter from the top 6, Active only", () => {
    const deck = ["water-energy", "water-energy", "water-energy", "water-energy", "water-energy", "dawn", "hilda"];
    let s = board({ active: "tatsugiri", deck });
    s = ability(s, "tatsugiri"); // Hilda is 7th from the top: only Dawn is offered
    expect(top(s)).toMatchObject({ kind: "effectChoose", shown: s.players[0].deck.slice(0, 6) });
    s = pick(s, "dawn");
    expect(keys(s, s.players[0].hand)).toEqual(["dawn"]);
    // No Supporter in the top 6: the player still gets to see the 6 cards.
    let miss = board({ active: "tatsugiri", deck: ["water-energy", "water-energy", "water-energy", "water-energy", "water-energy", "water-energy", "dawn"] });
    miss = ability(miss, "tatsugiri");
    const seen = top(miss);
    expect(seen).toMatchObject({ kind: "effectChoose", options: [], min: 0, max: 0 });
    expect(seen.kind === "effectChoose" && seen.shown).toHaveLength(6);
    expect(viewFor(miss, 1).pending[0]).toMatchObject({ options: [], shown: [] }); // hidden from the opponent
    miss = pick(miss);
    expect(miss.players[0].hand).toEqual([]);
    expect(miss.pending).toEqual([]);
    const benched = board({ bench: ["tatsugiri"], deck });
    expect(rejected(benched, 0, { type: "useAbility", pokemon: benched.players[0].bench[0].id, ability: 0 })).toMatch(/belum bisa dipakai/);
  });

  it("Toxel — Call for Family: up to 2 Basic Pokémon onto the Bench", () => {
    let s = board({ active: { key: "toxel", energy: "D" }, deck: ["carvanha", "toxtricity", "seviper", "munkidori"] });
    s = attack(s, 0);
    s = pick(s, "carvanha", "munkidori");
    expect(s.players[0].bench.map((m) => topCard(s, m).key).sort()).toEqual(["carvanha", "munkidori"]);
  });

  it("Toxtricity — Sinister Surge: Darkness Energy to a Benched Darkness Pokémon + 2 counters", () => {
    let s = board({ active: { key: "toxtricity", under: ["toxel"] }, bench: ["carvanha", "keldeo-ex"], deck: ["darkness-energy", "water-energy"] });
    s = ability(s, "toxtricity");
    s = pick(s, "darkness-energy");
    const c = monOf(s, 0, "carvanha");
    expect(keys(s, c.energy)).toEqual(["darkness-energy"]);
    expect(c.damage).toBe(20);
  });

  it("Tynamo — Hold Still heals 10", () => {
    let s = board({ active: { key: "tynamo", energy: "W", damage: 30 } });
    s = attack(s, 0);
    expect(s.players[0].active!.damage).toBe(20);
  });

  it("Victini — V-Force: nothing with 4 or fewer Benched Pokémon", () => {
    let s = board({ active: { key: "victini", energy: "RR" }, bench: ["ralts", "ralts", "ralts", "ralts"] });
    s = attack(s, 0);
    expect(oppActive(s).damage).toBe(0);
    s = board({ active: { key: "victini", energy: "RR" }, bench: ["ralts", "ralts", "ralts", "ralts", "ralts"] });
    s = attack(s, 0);
    expect(oppActive(s).damage).toBe(120);
  });

  it("Zeraora — Thunder Raid: discard all Energy, 210 to a Benched Pokémon ex", () => {
    let s = board({ active: { key: "zeraora", energy: "LLL" } }, { bench: ["dratini", "mega-kangaskhan-ex"] });
    s = attack(s, 1);
    expect(monOf(s, 1, "mega-kangaskhan-ex").damage).toBe(210);
    expect(s.players[0].active!.energy).toEqual([]);
  });
});

// ------------------------------------------------------------- Trainers

describe("Trainers", () => {
  it("Supporters: one per turn, and not on the very first turn", () => {
    let s = board({ hand: ["hilda", "dawn"], deck: ["ralts"] });
    s = play(s, "hilda"); // nothing to find → resolves without a prompt
    expect(rejected(s, 0, { type: "playTrainer", card: handUid(s, 0, "dawn") })).toMatch(/sudah/);
    const t1 = board({ hand: ["dawn"] }, {}, 1);
    expect(rejected(t1, 0, { type: "playTrainer", card: handUid(t1, 0, "dawn") })).toMatch(/giliran pertama/);
  });

  it("Black Belt's Training: +40 to the opponent's Active ex this turn only", () => {
    let s = board({ active: { key: "carvanha", energy: "D" }, hand: ["black-belts-training"] });
    s = play(s, "black-belts-training");
    const r = applyAction(s, 0, { type: "attack", index: 0 });
    if (!r.ok) throw new Error(r.error);
    expect(r.events).toContainEqual(expect.objectContaining({ t: "damage", amount: 70, parts: [{ k: "base", n: 30 }, { k: "plus", n: 40, card: "black-belts-training" }] }));
    s = r.state;
    expect(oppActive(s).damage).toBe(70);
    s = board({ active: { key: "carvanha", energy: "D" }, hand: ["black-belts-training"] }, { active: "dratini" });
    s = play(s, "black-belts-training");
    s = attack(s, 0);
    expect(oppActive(s).damage).toBe(30);
  });

  it("Boss's Orders: switch in an opponent's Benched Pokémon", () => {
    let s = board({ hand: ["bosss-orders"] }, { bench: ["dratini", "keldeo-ex"] });
    s = play(s, "bosss-orders");
    s = pick(s, "keldeo-ex");
    expect(topCard(s, oppActive(s)).key).toBe("keldeo-ex");
    expect(rejected(board({ hand: ["bosss-orders"] }), 0, { type: "playTrainer", card: handUid(board({ hand: ["bosss-orders"] }), 0, "bosss-orders") })).toBeTruthy();
  });

  it("Buddy-Buddy Poffin: up to 2 Basic Pokémon with ≤70 HP to the Bench", () => {
    let s = board({ hand: ["buddy-buddy-poffin"], deck: ["ralts", "charmander", "tynamo", "keldeo-ex"] });
    s = play(s, "buddy-buddy-poffin");
    expect(keys(s, (top(s) as { options: string[] }).options)).toEqual(["ralts", "tynamo"]);
    s = pick(s, "ralts", "tynamo");
    expect(s.players[0].bench).toHaveLength(2);
  });

  it("Dawn: a Basic, a Stage 1 and a Stage 2 Pokémon", () => {
    let s = board({ hand: ["dawn"], deck: ["ralts", "kirlia", "mega-gardevoir-ex", "psychic-energy"] });
    s = play(s, "dawn");
    s = pick(s, "ralts");
    s = pick(s, "kirlia");
    s = pick(s, "mega-gardevoir-ex");
    expect(keys(s, s.players[0].hand)).toEqual(["kirlia", "mega-gardevoir-ex", "ralts"]);
  });

  it("Energy Recycler: up to 5 Basic Energy from discard into the deck", () => {
    let s = board({ hand: ["energy-recycler"], discard: ["fire-energy", "fire-energy", "dawn"], deck: [] });
    s = play(s, "energy-recycler");
    s = pick(s, "fire-energy", "fire-energy");
    expect(keys(s, s.players[0].deck)).toEqual(["fire-energy", "fire-energy"]);
    expect(keys(s, s.players[0].discard)).toEqual(["dawn", "energy-recycler"]);
  });

  it("Energy Retrieval: up to 2 Basic Energy from discard to hand", () => {
    let s = board({ hand: ["energy-retrieval"], discard: ["fire-energy", "water-energy", "lightning-energy"] });
    s = play(s, "energy-retrieval");
    s = pick(s, "fire-energy", "water-energy");
    expect(keys(s, s.players[0].hand)).toEqual(["fire-energy", "water-energy"]);
  });

  it("Firebreather: up to 7 Basic Fire Energy", () => {
    let s = board({ hand: ["firebreather"], deck: ["fire-energy", "water-energy", "fire-energy"] });
    s = play(s, "firebreather");
    s = pick(s, "fire-energy", "fire-energy");
    expect(keys(s, s.players[0].hand)).toEqual(["fire-energy", "fire-energy"]);
  });

  it("Hilda: an Evolution Pokémon and an Energy", () => {
    let s = board({ hand: ["hilda"], deck: ["ralts", "kirlia", "telepathic-psychic-energy"] });
    s = play(s, "hilda");
    expect(keys(s, (top(s) as { options: string[] }).options)).toEqual(["kirlia"]);
    s = pick(s, "kirlia");
    s = pick(s, "telepathic-psychic-energy");
    expect(keys(s, s.players[0].hand)).toEqual(["kirlia", "telepathic-psychic-energy"]);
  });

  it("Iris's Fighting Spirit: discard 1 other card, draw until 6", () => {
    expect(rejected(board({ hand: ["iriss-fighting-spirit"] }), 0, { type: "playTrainer", card: handUid(board({ hand: ["iriss-fighting-spirit"] }), 0, "iriss-fighting-spirit") })).toBeTruthy();
    let s = board({ hand: ["iriss-fighting-spirit", "dawn", "ralts"] });
    s = play(s, "iriss-fighting-spirit");
    s = pick(s, "dawn");
    expect(s.players[0].hand).toHaveLength(6);
  });

  it("Lillie's Determination: shuffle hand in, draw 8 at 6 Prizes, else 6", () => {
    let s = board({ hand: ["lillies-determination", "dawn", "ralts"] });
    s = play(s, "lillies-determination");
    expect(s.players[0].hand).toHaveLength(8);
    s = board({ hand: ["lillies-determination"], prizes: 5 });
    s = play(s, "lillies-determination");
    expect(s.players[0].hand).toHaveLength(6);
  });

  it("Naveen: may discard any number, then draw until 5", () => {
    let s = board({ hand: ["naveen", "dawn", "ralts", "kirlia", "hilda", "switch"] });
    s = play(s, "naveen");
    s = pick(s, "dawn", "ralts");
    expect(s.players[0].hand).toHaveLength(5);
    expect(keys(s, s.players[0].discard)).toEqual(["dawn", "naveen", "ralts"]);
  });

  it("Night Stretcher: a Pokémon or a Basic Energy from discard", () => {
    let s = board({ hand: ["night-stretcher"], discard: ["ralts", "dawn", "telepathic-psychic-energy", "psychic-energy"] });
    s = play(s, "night-stretcher");
    expect(keys(s, (top(s) as { options: string[] }).options)).toEqual(["psychic-energy", "ralts"]);
    s = pick(s, "ralts");
    expect(keys(s, s.players[0].hand)).toEqual(["ralts"]);
  });

  it("Poké Pad: a Pokémon without a Rule Box", () => {
    let s = board({ hand: ["poke-pad"], deck: ["keldeo-ex", "mega-diancie-ex", "ralts", "kirlia"] });
    s = play(s, "poke-pad");
    expect(keys(s, (top(s) as { options: string[] }).options)).toEqual(["kirlia", "ralts"]);
  });

  it("searches that say \"reveal\" show the found cards to the opponent", () => {
    let s = board({ hand: ["poke-pad"], deck: ["ralts", "kirlia"] });
    s = play(s, "poke-pad");
    const r = applyAction(s, 0, { type: "resolvePrompt", promptId: top(s).id, choice: { kind: "effectChoose", picks: [(top(s) as { options: string[] }).options.find((o) => keyOf(s, o) === "kirlia")!] } });
    if (!r.ok) throw new Error(r.error);
    const seen = eventsFor(r.events, 1).find((e) => e.t === "move");
    expect(seen).toMatchObject({ from: "deck", to: "hand", reveal: true, keys: ["kirlia"] });
  });

  it("a deck → hand move without \"reveal\" stays secret from the opponent", () => {
    const s = board({ deck: ["ralts", "kirlia"] });
    const ctx = { s, ev: [] as GameEvent[] };
    moveCards(ctx, [s.players[0].deck[0]], "hand");
    expect(ctx.ev[0]).toMatchObject({ hidden: true });
    expect(eventsFor(ctx.ev, 1)[0]).toMatchObject({ keys: ["?"] });
    expect(eventsFor(ctx.ev, 0)[0]).toMatchObject({ keys: ["ralts"] });
  });

  it("Precious Trolley: any number of Basic Pokémon to the Bench (up to space)", () => {
    let s = board({ hand: ["precious-trolley"], bench: ["ralts", "ralts"], deck: ["keldeo-ex", "latias-ex", "dratini", "munkidori", "kirlia"] });
    s = play(s, "precious-trolley");
    expect(top(s)).toMatchObject({ max: 3 });
    s = pick(s, "keldeo-ex", "latias-ex", "munkidori");
    expect(s.players[0].bench).toHaveLength(5);
  });

  it("Prime Catcher: gust, then switch your own Active", () => {
    let s = board({ hand: ["prime-catcher"], bench: ["latias-ex"] }, { bench: ["ralts", "keldeo-ex"] });
    s = play(s, "prime-catcher");
    s = pick(s, "ralts");
    expect(topCard(s, oppActive(s)).key).toBe("ralts");
    expect(topCard(s, s.players[0].active!).key).toBe("latias-ex");
  });

  it("Rare Candy: Basic → Stage 2, not on your first turn or a Basic put into play this turn", () => {
    let s = board({ active: "charmander", bench: [{ key: "charmander", fresh: true }], hand: ["rare-candy", "mega-charizard-x-ex"] });
    s = play(s, "rare-candy"); // only the older Charmander qualifies → auto
    expect(topCard(s, s.players[0].active!).key).toBe("mega-charizard-x-ex");
    expect(s.players[0].active!.stack).toHaveLength(2);
    const early = board({ active: "charmander", hand: ["rare-candy", "mega-charizard-x-ex"] }, {}, 1);
    expect(rejected(early, 0, { type: "playTrainer", card: handUid(early, 0, "rare-candy") })).toBeTruthy();
    const wrong = board({ active: "ralts", hand: ["rare-candy", "mega-charizard-x-ex"] });
    expect(rejected(wrong, 0, { type: "playTrainer", card: handUid(wrong, 0, "rare-candy") })).toBeTruthy();
  });

  it("Special Red Card: only at ≤3 opponent Prizes; their hand goes under the deck, they draw 3", () => {
    const blocked = board({ hand: ["special-red-card"] }, { prizes: 4 });
    expect(rejected(blocked, 0, { type: "playTrainer", card: handUid(blocked, 0, "special-red-card") })).toBeTruthy();
    let s = board({ hand: ["special-red-card"] }, { prizes: 3, hand: ["dawn", "hilda", "ralts", "kirlia"] });
    const r = applyAction(s, 0, { type: "playTrainer", card: handUid(s, 0, "special-red-card") });
    if (!r.ok) throw new Error(r.error);
    s = r.state;
    expect(s.players[1].hand).toHaveLength(3);
    expect(keys(s, s.players[1].deck.slice(-4))).toEqual(["dawn", "hilda", "kirlia", "ralts"]);
    const move = r.events.find((e) => e.t === "move")!;
    expect(move).toMatchObject({ hidden: true, player: 1 });
  });

  it("Switch", () => {
    let s = board({ hand: ["switch"], bench: ["latias-ex"] });
    s = play(s, "switch");
    expect(topCard(s, s.players[0].active!).key).toBe("latias-ex");
  });

  it("Ultra Ball: discard 2 other cards, then any Pokémon", () => {
    expect(rejected(board({ hand: ["ultra-ball", "dawn"] }), 0, { type: "playTrainer", card: handUid(board({ hand: ["ultra-ball", "dawn"] }), 0, "ultra-ball") })).toBeTruthy();
    let s = board({ hand: ["ultra-ball", "dawn", "ralts"], deck: ["mega-diancie-ex", "water-energy"] });
    s = play(s, "ultra-ball"); // must discard both → automatic
    s = pick(s, "mega-diancie-ex");
    expect(keys(s, s.players[0].hand)).toEqual(["mega-diancie-ex"]);
    expect(keys(s, s.players[0].discard)).toEqual(["dawn", "ralts", "ultra-ball"]);
  });

  it("Wondrous Patch: Basic Psychic Energy from discard to a Benched Psychic Pokémon", () => {
    let s = board({ hand: ["wondrous-patch"], bench: ["ralts", "dratini"], discard: ["psychic-energy"] });
    s = play(s, "wondrous-patch");
    expect(keys(s, monOf(s, 0, "ralts").energy)).toEqual(["psychic-energy"]);
  });
});

// ------------------------------------------------------- Tools & Energy

describe("Tools and Special Energy", () => {
  it("one Tool per Pokémon", () => {
    let s = board({ hand: ["air-balloon", "heros-cape"] });
    const target = s.players[0].active!.id;
    s = act(s, 0, { type: "attachTool", card: handUid(s, 0, "air-balloon"), target });
    expect(rejected(s, 0, { type: "attachTool", card: handUid(s, 0, "heros-cape"), target })).toMatch(/sudah/);
  });

  it("Air Balloon: Retreat Cost −2", () => {
    const s = board({ active: { key: "mega-kangaskhan-ex", tool: "air-balloon" } });
    expect(retreatCost(s, 0, s.players[0].active!)).toBe(1);
  });

  it("Hero's Cape: +100 HP", () => {
    let s = board({ active: { key: "reshiram", energy: "RRRR" } }, { active: { key: "keldeo-ex", tool: "heros-cape" } });
    expect(maxHp(s, oppActive(s))).toBe(310);
    s = attack(s, 1);
    expect(s.players[1].active).not.toBeNull(); // 240 < 310: survives
  });

  it("Maximum Belt: +50 to the opponent's Active ex only", () => {
    let s = board({ active: { key: "carvanha", energy: "D", tool: "maximum-belt" } });
    s = attack(s, 0);
    expect(oppActive(s).damage).toBe(80);
    s = board({ active: { key: "carvanha", energy: "D", tool: "maximum-belt" } }, { active: "dratini" });
    s = attack(s, 0);
    expect(oppActive(s).damage).toBe(30);
  });

  it("Punk Helmet: 4 counters on the attacker when its Darkness Active is damaged, even if KO'd", () => {
    let s = board({ active: { key: "reshiram", energy: "RRRR" } }, { active: { key: "carvanha", tool: "punk-helmet" }, bench: ["toxel"] });
    s = attack(s, 1);
    expect(s.players[0].active!.damage).toBe(60 + 40);
    expect(top(s)).toMatchObject({ kind: "takePrize", player: 0, count: 1 }); // Carvanha was KO'd
    let n = board({ active: { key: "reshiram", energy: "RRRR" } }, { active: { key: "dratini", tool: "punk-helmet" }, bench: ["toxel"] });
    n = attack(n, 1);
    expect(n.players[0].active!.damage).toBe(60); // not a Darkness Pokémon
  });

  it("Telepathic Psychic Energy: attaching it to a Psychic Pokémon benches up to 2 Basic Psychic Pokémon", () => {
    let s = board({ active: "ralts", hand: ["telepathic-psychic-energy"], deck: ["munkidori", "latias-ex", "dratini", "kirlia"] });
    s = act(s, 0, { type: "attachEnergy", card: s.players[0].hand[0], target: s.players[0].active!.id });
    expect(keys(s, (top(s) as { options: string[] }).options)).toEqual(["latias-ex", "munkidori"]);
    s = pick(s, "latias-ex", "munkidori");
    expect(s.players[0].bench).toHaveLength(2);
    let d = board({ active: "dratini", hand: ["telepathic-psychic-energy"], deck: ["munkidori"] });
    d = act(d, 0, { type: "attachEnergy", card: d.players[0].hand[0], target: d.players[0].active!.id });
    expect(d.pending).toEqual([]);
  });
});

// ------------------------------------------------------ protocol details

describe("effect protocol", () => {
  it("a waiting effect survives a JSON round-trip (server restart mid-choice)", () => {
    let s = board({ hand: ["dawn"], deck: ["ralts", "kirlia", "mega-gardevoir-ex"] });
    s = play(s, "dawn");
    s = JSON.parse(JSON.stringify(s));
    s = pick(s, "ralts");
    s = pick(s, "kirlia");
    s = pick(s, "mega-gardevoir-ex");
    expect(s.players[0].hand).toHaveLength(3);
  });

  it("the opponent sees that you're choosing, but not your deck options", () => {
    let s = board({ hand: ["dawn"], deck: ["ralts", "kirlia"] });
    s = play(s, "dawn");
    const mine = viewFor(s, 0).pending[0] as { options: string[] };
    const theirs = viewFor(s, 1).pending[0] as { options: string[] };
    expect(mine.options.length).toBeGreaterThan(0);
    expect(theirs.options).toEqual([]);
    expect(viewFor(s, 1).cards[mine.options[0]]).toBeUndefined();
    expect(viewFor(s, 0).cards[mine.options[0]]).toBe("ralts");
  });

  it("rejects answers outside the prompt's bounds", () => {
    let s = board({ hand: ["energy-retrieval"], discard: ["fire-energy", "water-energy", "lightning-energy"] });
    s = play(s, "energy-retrieval");
    const pr = top(s) as Extract<Prompt, { kind: "effectChoose" }>;
    expect(rejected(s, 0, { type: "resolvePrompt", promptId: pr.id, choice: { kind: "effectChoose", picks: pr.options } })).toMatch(/Pilih 1–2/);
    expect(rejected(s, 0, { type: "resolvePrompt", promptId: pr.id, choice: { kind: "effectChoose", picks: ["nope"] } })).toMatch(/tidak tersedia/);
    expect(rejected(s, 1, { type: "resolvePrompt", promptId: pr.id, choice: { kind: "effectChoose", picks: [pr.options[0]] } })).toMatch(/milik lawan/);
  });
});
