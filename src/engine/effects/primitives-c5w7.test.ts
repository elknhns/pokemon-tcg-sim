/**
 * C5 wave 7: auras and conditions on any modifier, delayed effects, "you may …" in the middle of an attack,
 * "choose 1", attacks used twice (Festival Lead), Special Energy that depends on its Pokémon, and the triggers on
 * what happens to other Pokémon.
 */

import { afterEach, describe, expect, it } from "vitest";
import type { EnergyData, PokemonData, TrainerData } from "@/data/card-data";
import { registerCards } from "../catalog";
import { legalActions, type GameState } from "../index";
import { attackAmount } from "../combat";
import { attacksOf, maxHp, retreatCost, typesOf } from "./query";
import { validateScript } from "./registry";
import { act, attack, board, confirm, handUid, keys, mk, monOf, oppActive, pick, play, rejected, restoreScripts, run, top, withScript } from "./testkit";
import type { AbilityDef, CardScript, Modifier, Step } from "./types";

const poke = (key: string, o: Partial<PokemonData> = {}): PokemonData => ({
  key, tcgdexId: key, nameEn: key, nameId: key, category: "Pokemon", hp: 200, types: ["Colorless"], stage: "Basic", mega: false,
  abilities: [{ name: "Test", type: "Ability", effect: "(test)" }],
  attacks: [{ name: "Zap", cost: ["Colorless"], damage: "50" }, { name: "Rollout", cost: ["Fire", "Colorless"], damage: "30" }],
  weaknesses: [], resistances: [], retreat: 2, ...o,
});
const trainer = (key: string, trainerType: TrainerData["trainerType"]): TrainerData => ({
  key, tcgdexId: key, nameEn: key, nameId: key, category: "Trainer", trainerType, aceSpec: false, effect: "(test)",
});
const special: EnergyData = { key: "w7-energy", tcgdexId: "w7-energy", nameEn: "W7 Energy", nameId: "W7 Energy", category: "Energy", energyType: "Special", provides: "Colorless", effect: "(test)" };
registerCards([
  poke("w7-a"), poke("w7-b"), poke("w7-d"), poke("w7-fire", { types: ["Fire"], weaknesses: [{ type: "Water", value: "×2" }] }),
  poke("w7-s1", { stage: "Stage1", evolveFrom: "w7-a", attacks: [{ name: "Big", cost: [], damage: "10" }] }),
  poke("w7-other", { stage: "Stage1", evolveFrom: "Eevee", suffix: "ex" }),
  trainer("w7-item", "Item"), trainer("w7-supporter", "Supporter"), trainer("w7-stadium", "Stadium"), special,
]);

afterEach(restoreScripts);
const atk = (...steps: Step[]): CardScript => ({ attacks: { 0: { steps } } });
const passive = (...modifiers: Modifier[]): CardScript => ({ abilities: [{ name: "Test", kind: "passive", modifiers }] });
const trigger = (a: Omit<AbilityDef, "name" | "kind">): CardScript => ({ abilities: [{ name: "Test", kind: "trigger", ...a }] });
const option = (s: GameState, index: number) => act(s, top(s).player, { type: "resolvePrompt", promptId: top(s).id, choice: { kind: "effectOption", index } });
const end = (s: GameState) => act(s, s.current, { type: "endTurn" });
const hit = (n: number): Step => ({ op: "mainDamage", amount: n });
/** Player 0's w7-a (with Energy) against w7-d. */
const duel = (mine: Parameters<typeof board>[0] = {}, theirs: Parameters<typeof board>[1] = {}) =>
  board({ active: { key: "w7-a", energy: "RR" }, bench: ["w7-b"], ...mine }, { active: { key: "w7-d", energy: "RR" }, bench: ["w7-b"], ...theirs });
const attackIndexes = (s: GameState) => legalActions(s, s.current).flatMap((a) => (a.type === "attack" ? [a.index] : []));

describe("modifiers: auras and conditions", () => {
  it("aura own: every matching Pokémon of its owner, from the Bench too; noStack counts it once", () => {
    const sc = (noStack?: true) => passive({ mod: "damageDealt", amount: 20, aura: "own", on: { name: "w7-a" }, ...(noStack ? { noStack } : {}) });
    withScript("w7-b", sc());
    expect(oppActive(attack(duel({ bench: ["w7-b", "w7-b"] }, { bench: [] }), 0)).damage).toBe(90);
    withScript("w7-b", sc(true));
    expect(oppActive(attack(duel({ bench: ["w7-b", "w7-b"] }, { bench: [] }), 0)).damage).toBe(70);
    expect(oppActive(attack(duel({ bench: [] }), 0)).damage).toBe(50); // the opponent's w7-b doesn't help
  });

  it("aura opp with a condition: only while its holder is Active", () => {
    withScript("w7-d", passive({ mod: "retreatDelta", amount: 1, aura: "opp", on: { active: true }, if: { thisIs: "active" } }));
    const s = duel();
    expect(retreatCost(s, 0, s.players[0].active!)).toBe(3);
    expect(retreatCost(s, 0, s.players[0].bench[0])).toBe(2);
    const away = duel({}, { active: "w7-b", bench: ["w7-d"] });
    expect(retreatCost(away, 0, away.players[0].active!)).toBe(2);
  });

  it("amounts follow the holder: +HP for each Energy, damage reduction only from 100 up", () => {
    withScript("w7-a", passive({ mod: "hp", amount: { times: [20, { countEnergy: "this" }] } }));
    const s = duel();
    expect(maxHp(s, s.players[0].active!)).toBe(240);
    withScript("w7-d", passive({ mod: "damageTaken", amount: 50, atLeast: 100 }));
    withScript("w7-a", atk(hit(90)));
    expect(oppActive(attack(duel(), 0)).damage).toBe(90);
    withScript("w7-a", atk(hit(120)));
    expect(oppActive(attack(duel(), 0)).damage).toBe(70);
  });

  it("a condition on remaining HP next to an HP modifier doesn't loop", () => {
    withScript("w7-a", passive({ mod: "hp", amount: 50 }, { mod: "damageDealt", amount: 30, if: { thisMatches: { remainingHpLte: 100 } } }));
    expect(oppActive(attack(duel({ active: { key: "w7-a", energy: "RR", damage: 160 } }), 0)).damage).toBe(80);
  });

  it("attackCost: more from the opponent, 1 Energy of any type less, {C} less", () => {
    const cost = (s: GameState, i = 1) => attacksOf(s, s.players[0].active!)[i].data.cost;
    withScript("w7-d", passive({ mod: "attackCost", amount: 1, aura: "opp" }));
    expect(cost(duel())).toEqual(["Fire", "Colorless", "Colorless"]);
    expect(attackIndexes(duel())).toEqual([0]);
    restoreScripts();
    withScript("w7-a", passive({ mod: "attackCost", amount: -1, any: true }));
    expect(cost(duel({ active: { key: "w7-a", energy: "W" } }))).toEqual(["Colorless"]); // the {R} it can't pay
    expect(attackIndexes(duel({ active: { key: "w7-a", energy: "W" } }))).toEqual([0, 1]);
    withScript("w7-a", passive({ mod: "attackCost", amount: -1 }));
    expect(cost(duel())).toEqual(["Fire"]);
  });

  it("cantAttack unless, flipPrevent-proof pierce, types, evolvesAs and evolveEarly", () => {
    withScript("w7-a", passive({ mod: "cantAttack", if: { not: { benchCount: "self", gte: 2 } } }));
    expect(attackIndexes(duel())).toEqual([]);
    expect(attackIndexes(duel({ bench: ["w7-b", "w7-b"] }))).toEqual([0, 1]);

    withScript("w7-d", passive({ mod: "damageTaken", amount: 30 }));
    withScript("w7-a", passive({ mod: "pierce" }));
    expect(oppActive(attack(duel(), 0)).damage).toBe(50);

    withScript("w7-a", passive({ mod: "types", types: ["Water", "Fire"] }));
    const s = duel({}, { active: "w7-fire" });
    expect(typesOf(s, s.players[0].active!)).toEqual(["Water", "Fire"]);
    expect(attackAmount(s, 0, s.players[0].active!, oppActive(s), 50, false).amount).toBe(100);

    withScript("w7-a", passive({ mod: "evolveEarly" }, { mod: "evolvesAs", name: "Eevee", into: { ex: true } }));
    const e = duel({ active: { key: "w7-a", energy: "RR", fresh: true }, hand: ["w7-other", "w7-s1"] });
    expect(legalActions(e, 0).filter((a) => a.type === "evolve")).toHaveLength(2);
    restoreScripts();
    expect(legalActions(e, 0).filter((a) => a.type === "evolve")).toHaveLength(0);
  });

  it("protection: counters, Abilities and Trainer cards", () => {
    withScript("w7-a", atk({ op: "select", as: "t", from: { pokemon: "oppAll" } }, { op: "forEach", in: { var: "t" }, as: "m", do: [{ op: "placeCounters", target: { var: "m" }, n: 2 }] }));
    withScript("w7-d", passive({ mod: "preventCounters", aura: "own", on: { active: false } }));
    const s = attack(duel(), 0);
    expect([oppActive(s).damage, s.players[1].bench[0].damage]).toEqual([20, 0]);

    const gust: Step[] = [{ op: "choose", as: "t", from: { pokemon: "oppBench" }, min: 1, max: 1, label: "x" }, { op: "gust", target: { var: "t" } }];
    withScript("w7-item", { trainer: { steps: gust } });
    withScript("w7-d", passive({ mod: "preventTrainerEffects", only: "Item" }));
    expect(oppActive(play(duel({ hand: ["w7-item"] }), "w7-item")).stack.length).toBe(1);
    const kept = play(duel({ hand: ["w7-item"] }), "w7-item");
    expect(kept.cards[oppActive(kept).id].key).toBe("w7-d");
    withScript("w7-d", passive({ mod: "preventAbilityEffects" }));
    withScript("w7-a", { abilities: [{ name: "Test", kind: "activated", steps: [{ op: "condition", target: "oppActive", condition: "Poisoned" }] }] });
    const a = duel();
    expect(oppActive(act(a, 0, { type: "useAbility", pokemon: a.players[0].active!.id, ability: 0 })).conditions).toEqual([]);
  });

  it("playLock, noHeal, poisonMore, extraPrize and prizeDelta.from", () => {
    withScript("w7-item", { trainer: { steps: [{ op: "heal", target: "this", amount: 10 }] } });
    withScript("w7-d", passive({ mod: "playLock", cards: { trainerType: "Item" } }));
    const s = duel({ hand: ["w7-item"] });
    expect(rejected(s, 0, { type: "playTrainer", card: handUid(s, 0, "w7-item") })).toMatch(/memblokir/);

    withScript("w7-d", passive({ mod: "noHeal" }));
    withScript("w7-a", atk({ op: "choose", as: "t", from: { pokemon: "oppActive" }, min: 1, max: 1, label: "x" }, { op: "heal", target: { var: "t" }, amount: 30 }));
    expect(oppActive(attack(duel({}, { active: { key: "w7-d", damage: 50 } }), 0)).damage).toBe(50);

    withScript("w7-d", passive({ mod: "poisonMore", counters: 5 }));
    withScript("w7-a", atk({ op: "condition", target: "oppActive", condition: "Poisoned" }));
    expect(oppActive(attack(duel(), 0)).damage).toBe(60);

    const prizes = (a: CardScript, d: CardScript) => {
      withScript("w7-a", { ...atk(hit(200)), ...a });
      withScript("w7-d", d);
      const pr = top(attack(duel(), 0));
      return pr?.kind === "takePrize" ? pr.count : 0;
    };
    expect(prizes({}, {})).toBe(1);
    expect(prizes(passive({ mod: "extraPrize", amount: 1 }), {})).toBe(2);
    expect(prizes({}, passive({ mod: "prizeDelta", amount: -1, from: { name: "w7-a" } }))).toBe(0);
    expect(prizes({}, passive({ mod: "prizeDelta", amount: -1, from: { ex: true } }))).toBe(1);
  });

  it("previousAttacks and firstTurnAttack", () => {
    withScript("w7-s1", passive({ mod: "previousAttacks" }));
    const s = duel({ active: { key: "w7-s1", under: ["w7-a"], energy: "RR" } });
    expect(attackIndexes(s)).toEqual([0, 1, 2]);
    expect(oppActive(attack(s, 1)).damage).toBe(50);
    withScript("w7-a", passive({ mod: "firstTurnAttack" }));
    expect(attackIndexes(board({ active: { key: "w7-a", energy: "RR" } }, {}, 1))).toEqual([0, 1]);
  });
});

describe("steps", () => {
  it("may: no skips only its own part, and the damage reads the answer", () => {
    withScript("w7-a", atk(
      { op: "may", label: "x", as: "y", then: [{ op: "draw", n: 1 }], else: [{ op: "draw", n: 3 }] },
      { op: "mainDamage", amount: { plus: [50, { ifThen: { varNotEmpty: "y" }, then: 70, else: 0 }] } },
    ));
    const s0 = duel();
    const yes = confirm(attack(s0, 0), true);
    const no = confirm(attack(s0, 0), false);
    expect([oppActive(yes).damage, yes.players[0].hand.length]).toEqual([120, 1]);
    expect([oppActive(no).damage, no.players[0].hand.length]).toEqual([50, 3]);
  });

  it("oneOf: only options that hold are offered; the last one left runs by itself", () => {
    const sc = (gte: number) => atk({ op: "oneOf", label: "x", options: [{ label: "hit", steps: [hit(10)] }, { label: "big", if: { benchCount: "self", gte }, steps: [hit(80)] }] });
    withScript("w7-a", sc(1));
    expect(oppActive(option(attack(duel(), 0), 1)).damage).toBe(80);
    withScript("w7-a", sc(4));
    expect(oppActive(attack(duel(), 0)).damage).toBe(10);
  });

  it("lockAttack: that attack is off during the opponent's next turn only", () => {
    withScript("w7-a", atk({ op: "lockAttack" }));
    const s = option(attack(duel(), 0), 1);
    expect(attackIndexes(s)).toEqual([0]);
    expect(attackIndexes(end(end(s)))).toEqual([0, 1]);
  });

  it("takePrize, dealt and condition counters", () => {
    withScript("w7-a", atk(hit(60), { op: "heal", target: "this", amount: { dealt: true } }, { op: "condition", target: "oppActive", condition: "Poisoned", counters: 8 }, { op: "takePrize", n: 1 }));
    const s1 = attack(duel({ active: { key: "w7-a", energy: "RR", damage: 100 } }), 0);
    expect(s1.players[0].active!.damage).toBe(40);
    expect(top(s1)).toMatchObject({ kind: "takePrize", player: 0, count: 1 });
    const s = act(s1, 0, { type: "resolvePrompt", promptId: top(s1).id, choice: { kind: "takePrize", slots: [0] } });
    expect(s.players[0].prizes).toHaveLength(5);
    expect(oppActive(s).damage).toBe(140);
  });

  it("takePrize: taking the last one wins", () => {
    withScript("w7-a", atk({ op: "takePrize", n: 1 }));
    expect(attack(duel({ prizes: 1 }), 0)).toMatchObject({ phase: "finished", winner: 0, winReason: "prizes" });
  });

  it("cure one: the player picks which Special Condition", () => {
    withScript("w7-supporter", { trainer: { steps: [{ op: "choose", as: "t", from: { pokemon: "myActive" }, min: 1, max: 1, label: "x" }, { op: "cure", target: { var: "t" }, one: true }] } });
    const s0 = duel({ hand: ["w7-supporter"] });
    s0.players[0].active!.conditions = ["Poisoned", "Asleep"];
    expect(option(play(s0, "w7-supporter"), 1).players[0].active!.conditions).toEqual(["Poisoned"]);
  });

  it("exclude reaches the Pokémon holding a chosen Energy; returnPokemon.discardAttached", () => {
    withScript("w7-a", atk({ op: "choose", as: "e", from: { attachedTo: "this" }, min: 1, max: 1, label: "x" }, { op: "choose", as: "t", from: { pokemon: "myAll", exclude: "e" }, min: 0, max: 1, label: "x" }, { op: "attach", cards: { var: "e" }, to: { var: "t" } }));
    const s1 = pick(attack(duel(), 0), "fire-energy");
    const pr = top(s1);
    expect(pr.kind === "effectChoose" && pr.options).toEqual([s1.players[0].bench[0].id]);
    withScript("w7-a", atk({ op: "returnPokemon", target: "this", to: "hand", discardAttached: true }));
    const s = attack(duel(), 0);
    expect(keys(s, s.players[0].hand)).toEqual(["w7-a"]);
    expect(keys(s, s.players[0].discard)).toEqual(["fire-energy", "fire-energy"]);
  });
});

describe("lasting effects", () => {
  it("damageBoost on this Pokémon's named attack during your next turn", () => {
    withScript("w7-a", atk(hit(10), { op: "addEffect", effect: { kind: "damageBoost", amount: 60, duration: "myNextTurn", self: true, attack: "Zap" } }));
    const s = end(attack(duel(), 0));
    expect(oppActive(attack(s, 0)).damage).toBe(80);
    expect(oppActive(attack(s, 1)).damage).toBe(40);
  });

  it("damageShield: a team, and only up to an amount", () => {
    withScript("w7-a", atk({ op: "addEffect", effect: { kind: "damageShield", duration: "oppNextTurn", team: { name: "w7-a" }, upTo: 60 } }));
    expect(attack(attack(duel(), 0), 0, 1).players[0].active!.damage).toBe(0);
    withScript("w7-d", atk(hit(70)));
    expect(attack(attack(duel(), 0), 0, 1).players[0].active!.damage).toBe(70);
  });

  it("cantAttack: a team during the opponent's turn, and until it leaves the Active Spot", () => {
    withScript("w7-a", atk({ op: "addEffect", effect: { kind: "cantAttack", duration: "oppNextTurn", team: { maxEnergy: 2 } } }));
    expect(attackIndexes(attack(duel(), 0))).toEqual([]);
    expect(attackIndexes(attack(duel({}, { active: { key: "w7-d", energy: "RRR" } }), 0))).toEqual([0, 1]);
    withScript("w7-a", atk({ op: "addEffect", effect: { kind: "cantAttack", duration: "untilLeaves" } }));
    const s = end(end(end(attack(duel(), 0))));
    expect(s.current).toBe(0);
    expect(attackIndexes(s)).toEqual([]);
    const back = act(s, 0, { type: "retreat", benchIndex: 0, energy: s.players[0].active!.energy });
    expect(back.effects).toEqual([]);
  });

  it("weakness, retaliate, costMore, energyLock and playLock", () => {
    withScript("w7-fire", atk({ op: "addEffect", effect: { kind: "weakness", target: "this", to: "none" } }, { op: "addEffect", effect: { kind: "retaliate", counters: "damage" } }));
    withScript("w7-d", passive({ mod: "types", types: ["Water"] }));
    const s = attack(attack(duel({ active: { key: "w7-fire", energy: "RR" } }), 0), 0, 1);
    expect(s.players[0].active!.damage).toBe(50);
    expect(oppActive(s).damage).toBe(50);

    restoreScripts();
    withScript("w7-stadium", { stadium: {} });
    withScript("w7-a", atk(
      { op: "addEffect", effect: { kind: "costMore", attack: 1, retreat: 1 } }, { op: "addEffect", effect: { kind: "energyLock" } },
      { op: "addEffect", effect: { kind: "playLock", cards: { trainerType: "Stadium" } } },
    ));
    const l = attack(duel({}, { active: { key: "w7-d", energy: "RR" }, hand: ["fire-energy", "w7-stadium"] }), 0);
    expect(attackIndexes(l)).toEqual([0]);
    expect(retreatCost(l, 1, oppActive(l))).toBe(3);
    const targets = legalActions(l, 1).flatMap((a) => (a.type === "attachEnergy" ? [a.target] : []));
    expect(new Set(targets)).toEqual(new Set([l.players[1].bench[0].id])); // only the Benched one
    expect(legalActions(l, 1).some((a) => a.type === "playTrainer")).toBe(false);
  });

  it("later: at the end of the opponent's next turn, unless the Defending Pokémon left the Active Spot", () => {
    withScript("w7-a", atk({ op: "addEffect", effect: { kind: "later", on: "endOfTurn", turn: "opp", steps: [{ op: "placeCounters", target: { var: "defending" }, n: 9 }] } }));
    const s = attack(duel(), 0);
    expect(oppActive(s).damage).toBe(0);
    const done = end(s);
    expect(oppActive(done).damage).toBe(90);
    expect(done.current).toBe(0);
    expect(end(end(done)).players[1].active!.damage).toBe(90); // once
    const left = end(act(s, 1, { type: "retreat", benchIndex: 0, energy: oppActive(s).energy }));
    expect([...left.players[1].bench, oppActive(left)].map((m) => m.damage)).toEqual([0, 0]);
  });

  it("later: a Knock Out at the end of the turn gives a Prize and a new Active before the next turn", () => {
    withScript("w7-a", atk({ op: "addEffect", effect: { kind: "later", on: "endOfTurn", turn: "opp", steps: [{ op: "knockOut", target: { var: "defending" } }] } }));
    let s = end(attack(duel(), 0));
    expect(top(s).kind).toBe("takePrize");
    s = act(s, 0, { type: "resolvePrompt", promptId: top(s).id, choice: { kind: "takePrize", slots: [0] } });
    expect(top(s)).toMatchObject({ kind: "promote", player: 1 });
    s = act(s, 1, { type: "resolvePrompt", promptId: top(s).id, choice: { kind: "promote", benchIndex: 0 } });
    expect([s.current, s.turn]).toEqual([0, 5]);
  });

  it("later on an Energy attached, and extraPrize on the Defending Pokémon", () => {
    withScript("w7-a", atk({ op: "addEffect", effect: { kind: "later", on: "energyAttached", turn: "opp", steps: [{ op: "placeCounters", target: { var: "defending" }, n: 8 }] } }, { op: "addEffect", effect: { kind: "extraPrize", amount: 2, defending: true } }));
    const s0 = attack(duel({}, { active: { key: "w7-d", energy: "RR" }, hand: ["fire-energy"] }), 0);
    const s1 = act(s0, 1, { type: "attachEnergy", card: handUid(s0, 1, "fire-energy"), target: oppActive(s0).id });
    expect(oppActive(s1).damage).toBe(80);
    withScript("w7-a", atk(hit(200)));
    expect(top(attack(end(s1), 0))).toMatchObject({ kind: "takePrize", count: 3 });
  });
});

describe("conditions and amounts", () => {
  it("compare, usedLastTurn, attackKO, koDuringOpponentsLastTurn with a filter", () => {
    withScript("w7-a", atk({ op: "mainDamage", amount: { ifThen: { compare: [{ handSize: "self" }, { handSize: "opp" }], is: "same" }, then: 90, else: 10 } }));
    expect(oppActive(attack(duel({ hand: ["w7-a"] }, { hand: ["w7-a"] }), 0)).damage).toBe(90);
    expect(oppActive(attack(duel({ hand: ["w7-a"] }), 0)).damage).toBe(10);

    withScript("w7-a", atk({ op: "mainDamage", amount: { ifThen: { usedLastTurn: "Zap", by: "this" }, then: 70, else: 20 } }));
    const once = end(attack(duel(), 0));
    expect(oppActive(attack(once, 0)).damage).toBe(90);
    expect(oppActive(attack(end(end(once)), 0)).damage).toBe(40);

    withScript("w7-a", atk(hit(200), { op: "if", cond: { attackKO: true }, then: [{ op: "draw", n: 2 }] }));
    expect(attack(duel(), 0).players[0].hand).toHaveLength(2);
    expect(attack(duel({}, { active: "mega-charizard-x-ex" }), 0).players[0].hand).toHaveLength(0);

    withScript("w7-b", atk({ op: "mainDamage", amount: { ifThen: { koDuringOpponentsLastTurn: true, filter: { name: "w7-a" } }, then: 100, else: 10 } }));
    let s = attack(end(duel({ bench: [{ key: "w7-b", energy: "R" }] }, { active: { key: "w7-a", energy: "RR" } })), 0, 1);
    s = act(s, 1, { type: "resolvePrompt", promptId: top(s).id, choice: { kind: "takePrize", slots: [0] } });
    s = act(s, 0, { type: "resolvePrompt", promptId: top(s).id, choice: { kind: "promote", benchIndex: 0 } });
    expect(oppActive(attack(s, 0)).damage).toBe(100);
  });

  it("countCounters, countCards, energyTypes and damagedLastTurn", () => {
    withScript("w7-a", atk({ op: "mainDamage", amount: { plus: [{ times: [10, { countCounters: "myBench" }] }, { countCards: { zone: "discard", filter: { basicEnergy: true } } }, { times: [20, { energyTypes: "myAll" }] }] } }));
    const s = attack(duel({ active: { key: "w7-a", energy: "RW" }, bench: [{ key: "w7-b", damage: 30, energy: "R" }], discard: ["fire-energy"] }), 0);
    expect(oppActive(s).damage).toBe(30 + 1 + 40);
    withScript("w7-a", atk({ op: "mainDamage", amount: { damagedLastTurn: true } }));
    const s1 = attack(end(duel()), 0, 1);
    expect(oppActive(attack(s1, 0)).damage).toBe(50);
  });
});

describe("triggers", () => {
  it("movedToActive and allyMovedToActive: on a retreat during your turn, not when promoted between turns", () => {
    withScript("w7-b", trigger({ on: "movedToActive", steps: [{ op: "draw", n: 1 }] }));
    const s = duel();
    expect(act(s, 0, { type: "retreat", benchIndex: 0, energy: s.players[0].active!.energy }).players[0].hand).toHaveLength(1);
    withScript("w7-d", atk(hit(200)));
    let k = attack(end(duel()), 0, 1);
    k = act(k, 1, { type: "resolvePrompt", promptId: top(k).id, choice: { kind: "takePrize", slots: [0] } });
    k = act(k, 0, { type: "resolvePrompt", promptId: top(k).id, choice: { kind: "promote", benchIndex: 0 } });
    expect(k.players[0].hand).toHaveLength(1); // just the turn's draw
  });

  it("oppMovedToBench, oppEnergyAttached and oppEvolved watch the opponent", () => {
    withScript("w7-d", trigger({ on: "oppMovedToBench", steps: [{ op: "placeCounters", target: { var: "promoted" }, n: 3 }] }));
    const s = duel();
    expect(act(s, 0, { type: "retreat", benchIndex: 0, energy: s.players[0].active!.energy }).players[0].active!.damage).toBe(30);
    withScript("w7-d", trigger({ on: "oppEnergyAttached", steps: [{ op: "placeCounters", target: { var: "mon" }, n: 2 }] }));
    const e = duel({ hand: ["fire-energy"] });
    expect(act(e, 0, { type: "attachEnergy", card: handUid(e, 0, "fire-energy"), target: e.players[0].active!.id }).players[0].active!.damage).toBe(20);
    withScript("w7-d", trigger({ on: "oppEvolved", noStack: true, steps: [{ op: "placeCounters", target: { var: "mon" }, n: 4 }] }));
    const v = duel({ hand: ["w7-s1"] }, { bench: ["w7-d"] });
    expect(act(v, 0, { type: "evolve", card: handUid(v, 0, "w7-s1"), target: v.players[0].active!.id }).players[0].active!.damage).toBe(40);
  });

  it("knockedOut: its Energy can be moved from the discard pile", () => {
    withScript("w7-d", trigger({ on: "knockedOut", steps: [{ op: "choose", as: "t", from: { pokemon: "myBench" }, min: 1, max: 1, label: "x" }, { op: "attach", cards: { var: "attached" }, to: { var: "t" } }] }));
    withScript("w7-a", atk(hit(200)));
    let s = attack(duel(), 0);
    s = act(s, 0, { type: "resolvePrompt", promptId: top(s).id, choice: { kind: "takePrize", slots: [0] } });
    expect(monOf(s, 1, "w7-b").energy).toHaveLength(2);
    expect(keys(s, s.players[1].discard)).toEqual(["w7-d"]);
  });
});

describe("attackTwice (Festival Lead)", () => {
  const lead = (n: number): CardScript => ({ ...atk(hit(n)), ...passive({ mod: "attackTwice", if: { stadiumIs: { name: "w7-stadium" } } }) });
  const fest = (s: GameState) => { s.stadium = mk(s, 0, "w7-stadium"); return s; };

  it("the same attack again, or the end of the turn; nothing else in between", () => {
    withScript("w7-a", lead(50));
    expect(attack(duel(), 0).current).toBe(1); // no Stadium: once
    const s1 = attack(fest(duel({ hand: ["fire-energy"] })), 0);
    expect(legalActions(s1, 0).map((a) => a.type)).toEqual(["attack", "endTurn", "concede"]);
    expect(rejected(s1, 0, { type: "attachEnergy", card: handUid(s1, 0, "fire-energy"), target: s1.players[0].active!.id })).toMatch(/sekali lagi/);
    expect(end(s1).current).toBe(1);
    const s2 = attack(s1, 0);
    expect([oppActive(s2).damage, s2.current]).toEqual([100, 1]);
  });

  it("after a Knock Out: the Prize and the new Active come first", () => {
    withScript("w7-a", lead(200));
    let s = attack(fest(duel()), 0);
    s = act(s, 0, { type: "resolvePrompt", promptId: top(s).id, choice: { kind: "takePrize", slots: [0] } });
    s = act(s, 1, { type: "resolvePrompt", promptId: top(s).id, choice: { kind: "promote", benchIndex: 0 } });
    expect(s.current).toBe(0);
    expect(attack(s, 0)).toMatchObject({ phase: "finished", winReason: "noPokemon" });
  });
});

describe("Special Energy and the discard pile", () => {
  it("provides by Pokémon, attachTo, and discardAtEndOfTurn", () => {
    withScript("w7-energy", { energy: { provides: [{ if: { name: "w7-a" }, units: [["Fire", "Water"], ["Colorless"]] }, { units: [["Colorless"]] }], attachTo: { stage: "Basic" }, discardAtEndOfTurn: true } });
    const s0 = duel({ active: "w7-a", bench: [{ key: "w7-s1", under: ["w7-a"] }], hand: ["w7-energy"] });
    const targets = legalActions(s0, 0).flatMap((a) => (a.type === "attachEnergy" ? [a.target] : []));
    expect(targets).toEqual([s0.players[0].active!.id]);
    const s1 = act(s0, 0, { type: "attachEnergy", card: handUid(s0, 0, "w7-energy"), target: targets[0] });
    expect(attackIndexes(s1)).toEqual([0, 1]); // {R} + {C} from one card
    expect(keys(end(s1), end(s1).players[0].discard)).toEqual(["w7-energy"]);
  });

  it("returnAfterAttack to the hand; staysInDiscard", () => {
    withScript("w7-energy", { energy: { returnAfterAttack: "hand" } });
    withScript("w7-a", atk(hit(10), { op: "discardAllEnergy", from: "this" }));
    const s0 = duel();
    s0.players[0].active!.energy.push(mk(s0, 0, "w7-energy"));
    expect(keys(attack(s0, 0), attack(s0, 0).players[0].hand)).toEqual(["w7-energy"]);
    withScript("w7-item", { staysInDiscard: true });
    withScript("w7-supporter", { trainer: { steps: [{ op: "select", as: "x", from: { zone: "discard" } }, { op: "move", cards: { var: "x" }, to: "hand" }] } });
    const s = play(duel({ hand: ["w7-supporter"], discard: ["w7-item", "fire-energy"] }), "w7-supporter");
    expect(keys(s, s.players[0].hand)).toEqual(["fire-energy", "w7-supporter"]);
  });
});

describe("coins", () => {
  it("flipPrevent and survive on a flip follow the coin", () => {
    withScript("w7-d", passive({ mod: "flipPrevent" }));
    for (let seed = 1; seed < 9; seed++) {
      const s0 = duel();
      s0.rng = seed;
      const r = run(s0, 0, { type: "attack", index: 0 });
      const coin = r.ev.find((e) => e.t === "coin");
      expect(oppActive(r.s).damage).toBe(coin?.t === "coin" && coin.heads ? 0 : 50);
    }
    withScript("w7-d", passive({ mod: "survive", flip: true }));
    withScript("w7-a", atk(hit(200)));
    for (let seed = 1; seed < 9; seed++) {
      const s0 = duel({}, { active: { key: "w7-d", damage: 50 } });
      s0.rng = seed;
      const r = run(s0, 0, { type: "attack", index: 0 });
      const coin = r.ev.find((e) => e.t === "coin");
      expect(r.s.players[1].active?.damage).toBe(coin?.t === "coin" && coin.heads ? 190 : undefined);
    }
  });
});

describe("schema", () => {
  it("reach works on every modifier; unknown keys still fail", () => {
    expect(validateScript(passive({ mod: "weaknessOverride", filter: {}, to: "Fire", aura: "own", on: { ex: true }, if: { thisIs: "active" }, noStack: true }))).toEqual([]);
    expect(validateScript({ abilities: [{ name: "x", kind: "passive", modifiers: [{ mod: "hp", amount: 10, bogus: 1 }] }] })).not.toEqual([]);
  });
});
