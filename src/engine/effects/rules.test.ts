/**
 * C2 (DESIGN-card-platform §6): trigger Abilities on the event bus,
 * suppression layers, Stadiums, and lasting effects that end when a Pokémon
 * leaves the Active Spot. Test-only Stadium cards are added with
 * registerCards; Pokémon get test scripts for one test at a time.
 */

import { afterEach, describe, expect, it } from "vitest";
import type { TrainerData } from "@/data/card-data";
import { registerCards } from "../catalog";
import { legalActions, type GameState } from "../index";
import { invariants } from "../simulate";
import { SCRIPTS } from "./cards";
import { maxHp, retreatCost, suppressedBy } from "./query";
import { describeScript, validateScript } from "./registry";
import { act, attack, board, confirm, handUid, keys, mk, oppActive, rejected, restoreScripts, run, top, withScript } from "./testkit";
import type { AbilityDef, CardScript } from "./types";

const stadiumCard = (key: string, nameEn: string): TrainerData => ({
  key, tcgdexId: `test-${key}`, nameEn, nameId: nameEn, category: "Trainer", trainerType: "Stadium", aceSpec: false, effect: "(test)",
});
registerCards([
  stadiumCard("test-peak", "Test Peak"),
  stadiumCard("test-peak-2", "Test Peak"), // same name, different print
  stadiumCard("test-gym", "Test Gym"),
  stadiumCard("test-jammer", "Test Jammer"),
  stadiumCard("test-dragon-lock", "Test Dragon Lock"),
]);
const STADIUMS: Record<string, CardScript> = {
  // "Pokémon with a Rule Box in play (both yours and your opponent's) have no Abilities."
  "test-peak": { stadium: { modifiers: [{ mod: { mod: "suppress", what: "abilities", filter: { ruleBox: true } } }] } },
  "test-peak-2": { stadium: { modifiers: [{ mod: { mod: "suppress", what: "abilities", filter: { ruleBox: true } } }] } },
  // Basic Pokémon retreat for 1 less; once during each player's turn, draw a card.
  "test-gym": {
    stadium: {
      modifiers: [{ to: { stage: "Basic" }, mod: { mod: "retreatDelta", amount: -1 } }],
      activated: { cond: { deckCount: "self", gte: 1 }, steps: [{ op: "draw", n: 1 }] },
    },
  },
  "test-jammer": { stadium: { modifiers: [{ mod: { mod: "suppress", what: "tools" } }] } },
  "test-dragon-lock": { stadium: { modifiers: [{ mod: { mod: "suppress", what: "abilities", filter: { type: "Dragon" } } }] } },
};

afterEach(restoreScripts);
const useStadiums = () => Object.entries(STADIUMS).forEach(([k, v]) => withScript(k, v));
const trigger = (def: Omit<AbilityDef, "name" | "kind">): CardScript => ({ abilities: [{ name: "Test Trigger", kind: "trigger", ...def }] });
const atk = (...steps: NonNullable<CardScript["attacks"]>[number]["steps"]): CardScript => ({ attacks: { 0: { steps } } });

/** Invariants other than the 60-card count (test boards are smaller): no card twice, every card with its owner. */
const zoneProblems = (s: GameState) => invariants(s).filter((x) => !/owns \d+ cards/.test(x));

/** End player 0's turn: player 1 is next (turn 4). */
const passTurn = (s: GameState) => act(s, s.current, { type: "endTurn" });
/** Put a Stadium into play directly. */
function withStadium(s: GameState, key: string, owner: 0 | 1 = 0): GameState {
  s.stadium = mk(s, owner, key);
  return s;
}

// ----------------------------------------------------------------- triggers

describe("trigger Abilities (event bus)", () => {
  it("evolvedInto: \"you may\" asks first, then runs", () => {
    withScript("charmeleon", trigger({ on: "evolvedInto", optional: true, steps: [{ op: "draw", n: 2 }] }));
    let s = board({ active: "charmander", hand: ["charmeleon"] });
    s = act(s, 0, { type: "evolve", card: handUid(s, 0, "charmeleon"), target: s.players[0].active!.id });
    expect(top(s)).toMatchObject({ kind: "effectConfirm", label: "Use Test Trigger?" });
    expect(confirm(s, true).players[0].hand).toHaveLength(2);
    expect(confirm(s, false).players[0].hand).toHaveLength(0);
  });

  it("evolvedInto fires for Rare Candy too, after Rare Candy is done", () => {
    withScript("mega-charizard-x-ex", { ...SCRIPTS["mega-charizard-x-ex"], ...trigger({ on: "evolvedInto", steps: [{ op: "draw", n: 1 }] }) });
    let s = board({ active: "charmander", hand: ["rare-candy", "mega-charizard-x-ex"] });
    const r = run(s, 0, { type: "playTrainer", card: handUid(s, 0, "rare-candy") });
    s = r.s;
    expect(s.players[0].hand).toHaveLength(1);
    expect(r.ev.map((e) => e.t).filter((t) => t === "evolve" || t === "ability" || t === "draw")).toEqual(["evolve", "ability", "draw"]);
  });

  it("energyAttached: the attached card is in `energy`", () => {
    withScript("dratini", trigger({ on: "energyAttached", steps: [{ op: "heal", target: "this", amount: 30 }, { op: "move", cards: { var: "energy" }, to: "hand" }] }));
    let s = board({ active: { key: "dratini", damage: 50 }, hand: ["water-energy"] });
    s = act(s, 0, { type: "attachEnergy", card: handUid(s, 0, "water-energy"), target: s.players[0].active!.id });
    expect(s.players[0].active!.damage).toBe(20);
    expect(keys(s, s.players[0].hand)).toEqual(["water-energy"]);
  });

  it("damagedByAttack: runs after the attack's own steps, with the attacker in `attacker`", () => {
    withScript("dratini", trigger({ on: "damagedByAttack", steps: [{ op: "placeCounters", target: { var: "attacker" }, n: 2 }] }));
    // If the trigger ran in the middle, the heal would undo its counters.
    withScript("keldeo-ex", atk({ op: "mainDamage", amount: 30 }, { op: "heal", target: "this", amount: 20 }));
    const s = attack(board({ active: { key: "keldeo-ex", energy: "WW" } }, { active: "dratini" }), 0);
    expect(oppActive(s).damage).toBe(30);
    expect(s.players[0].active!.damage).toBe(20);
  });

  it("knockedOut: only by the opponent's attack, and before Pokémon Checkup", () => {
    withScript("dratini", trigger({ on: "knockedOut", steps: [{ op: "draw", n: 2 }] }));
    withScript("keldeo-ex", atk({ op: "mainDamage", amount: 30 }));
    let s = board({ active: { key: "keldeo-ex", energy: "WW" } }, { active: { key: "dratini", damage: 70 }, bench: ["ralts"] });
    const r = run(s, 0, { type: "attack", index: 0 });
    s = r.s;
    expect(top(s)).toMatchObject({ kind: "takePrize", player: 0 });
    const order = r.ev.map((e) => e.t);
    expect(order.indexOf("ability")).toBeLessThan(order.indexOf("ko") + 1);
    const after = run(s, 0, { type: "resolvePrompt", promptId: top(s).id, choice: { kind: "takePrize", slots: [0] } });
    expect(after.s.players[1].hand).toHaveLength(2); // the trigger's draw…
    const t = after.ev.map((e) => e.t);
    expect(t.indexOf("draw")).toBeLessThan(t.indexOf("turnEnd")); // …came before Checkup
    expect(top(after.s)).toMatchObject({ kind: "promote", player: 1 });
    // A Knock Out from Poison during Checkup isn't "by an attack".
    const poisoned = board({}, { active: { key: "dratini", damage: 70 }, bench: ["ralts"] });
    poisoned.players[1].active!.conditions = ["Poisoned"];
    expect(passTurn(poisoned).players[1].hand.length).toBe(0);
  });

  it("checkup: fires between turns for both players' Pokémon", () => {
    withScript("dratini", trigger({ on: "checkup", steps: [{ op: "heal", target: "this", amount: 10 }] }));
    const s = passTurn(board({ active: { key: "dratini", damage: 30 } }, { active: { key: "dratini", damage: 30 } }));
    expect(s.players[0].active!.damage).toBe(20);
    expect(s.players[1].active!.damage).toBe(20);
    expect(s.current).toBe(1);
  });

  it("a suppressed Pokémon's triggers don't fire", () => {
    useStadiums();
    withScript("keldeo-ex", { ...trigger({ on: "energyAttached", steps: [{ op: "draw", n: 3 }] }) });
    let s = withStadium(board({ active: "keldeo-ex", hand: ["water-energy"] }), "test-peak");
    s = act(s, 0, { type: "attachEnergy", card: handUid(s, 0, "water-energy"), target: s.players[0].active!.id });
    expect(s.players[0].hand).toHaveLength(0);
  });
});

// -------------------------------------------------------------- suppression

describe("suppression layers", () => {
  it("a Stadium turns off Rule Box Pokémon's Abilities: passive, activated and on-play", () => {
    useStadiums();
    const locked = board({ hand: ["poke-pad"] }, { active: { key: "jellicent-ex", under: ["frillish"] } });
    expect(rejected(locked, 0, { type: "playTrainer", card: handUid(locked, 0, "poke-pad") })).toMatch(/memblokir/);
    const open = withStadium(board({ hand: ["poke-pad"] }, { active: { key: "jellicent-ex", under: ["frillish"] } }), "test-peak", 1);
    expect(legalActions(open, 0)).toContainEqual({ type: "playTrainer", card: handUid(open, 0, "poke-pad") });
    // Run Errand (Mega Kangaskhan ex) can't be used; Dragonair (no Rule Box) still can.
    const s = withStadium(board({ active: "mega-kangaskhan-ex", bench: [{ key: "dragonair", under: ["dratini"], energy: "W" }] }), "test-peak");
    expect(rejected(s, 0, { type: "useAbility", pokemon: s.players[0].active!.id, ability: 0 })).toMatch(/dimatikan oleh Test Peak/);
    expect(legalActions(s, 0)).toContainEqual({ type: "useAbility", pokemon: s.players[0].bench[0].id, ability: 0 });
  });

  it("a Stadium turns off Tools", () => {
    useStadiums();
    const s = board({ active: { key: "dratini", tool: "heros-cape" } });
    expect(maxHp(s, s.players[0].active!)).toBe(180);
    withStadium(s, "test-jammer");
    expect(maxHp(s, s.players[0].active!)).toBe(80);
    expect(suppressedBy(s, s.players[0].active!, "tools")).toBe("test-jammer");
  });

  it("layer 2: a suppressing Ability works unless layer 1 turned it off", () => {
    useStadiums();
    withScript("dratini", { abilities: [{ name: "Test Lock", kind: "passive", modifiers: [{ mod: "suppress", what: "abilities", who: "opp", whileActive: true }] }] });
    const s = board({ active: "dratini", bench: ["dratini"], hand: ["poke-pad"] }, { active: { key: "jellicent-ex", under: ["frillish"] } });
    const curse = s.players[1].active!;
    expect(suppressedBy(s, curse, "abilities")).toBe("dratini"); // Oceanic Curse is off: Items are playable
    expect(legalActions(s, 0).some((a) => a.type === "playTrainer")).toBe(true);
    expect(suppressedBy(s, s.players[0].bench[0], "abilities")).toBeNull(); // "opp" only, and never its own side here
    // whileActive: from the Bench it does nothing.
    const benched = board({ active: "ralts", bench: ["dratini"] }, { active: { key: "jellicent-ex", under: ["frillish"] } });
    expect(suppressedBy(benched, benched.players[1].active!, "abilities")).toBeNull();
    // A Stadium that turns off Dragon Pokémon's Abilities turns the lock off, so the Curse is back.
    withStadium(s, "test-dragon-lock");
    expect(suppressedBy(s, curse, "abilities")).toBeNull();
    expect(legalActions(s, 0).some((a) => a.type === "playTrainer")).toBe(false);
  });

  it("an Ability never turns off its own Pokémon's Abilities", () => {
    withScript("dratini", { abilities: [{ name: "Test Lock", kind: "passive", modifiers: [{ mod: "suppress", what: "abilities" }] }] });
    const s = board({ active: "dratini", bench: ["ralts"] });
    expect(suppressedBy(s, s.players[0].active!, "abilities")).toBeNull();
    expect(suppressedBy(s, s.players[0].bench[0], "abilities")).toBe("dratini");
  });
});

// ----------------------------------------------------------------- Stadiums

describe("Stadiums", () => {
  it("played from hand: one per turn, replaces the old one (to its owner's discard), not the same name, not stopped by Item lock", () => {
    useStadiums();
    let s = board({ hand: ["test-gym", "test-peak"] }, { active: { key: "jellicent-ex", under: ["frillish"] }, hand: ["test-peak-2", "test-peak"] });
    const r = run(s, 0, { type: "playTrainer", card: handUid(s, 0, "test-gym") });
    s = r.s;
    expect(s.stadium && s.cards[s.stadium].key).toBe("test-gym");
    expect(r.ev).toContainEqual(expect.objectContaining({ t: "stadium", player: 0, key: "test-gym" }));
    expect(rejected(s, 0, { type: "playTrainer", card: handUid(s, 0, "test-peak") })).toMatch(/sudah memainkan Stadion/);
    s = passTurn(s);
    s = act(s, 1, { type: "playTrainer", card: handUid(s, 1, "test-peak") });
    expect(keys(s, s.players[0].discard)).toContain("test-gym");
    expect(s.cards[s.stadium!].owner).toBe(1);
    s.flags.stadiumPlayed = false;
    expect(rejected(s, 1, { type: "playTrainer", card: handUid(s, 1, "test-peak-2") })).toMatch(/nama yang sama/);
    expect(zoneProblems(s)).toEqual([]);
  });

  it("modifiers apply to every matching Pokémon in play, both players'", () => {
    useStadiums();
    const s = withStadium(board({ active: "dratini", bench: [{ key: "dragonair", under: ["dratini"] }] }, { active: "dratini" }), "test-gym", 1);
    expect(retreatCost(s, 0, s.players[0].active!)).toBe(1);
    expect(retreatCost(s, 1, s.players[1].active!)).toBe(1);
    expect(retreatCost(s, 0, s.players[0].bench[0])).toBe(2); // Dragonair isn't Basic
  });

  it("\"once during each player's turn\": each player may use it on their own turn", () => {
    useStadiums();
    let s = withStadium(board({}), "test-gym", 1);
    expect(legalActions(s, 0)).toContainEqual({ type: "useStadium" });
    s = act(s, 0, { type: "useStadium" });
    expect(s.players[0].hand).toHaveLength(1);
    expect(rejected(s, 0, { type: "useStadium" })).toMatch(/sudah dipakai/);
    s = passTurn(s);
    expect(legalActions(s, 1)).toContainEqual({ type: "useStadium" });
    expect(rejected(withStadium(board({}), "test-peak"), 0, { type: "useStadium" })).toMatch(/tidak punya efek/);
  });

  it("an effect can discard the Stadium in play", () => {
    useStadiums();
    withScript("keldeo-ex", atk({ op: "if", cond: { stadiumInPlay: "opp" }, then: [{ op: "discardStadium" }] }, { op: "mainDamage", amount: 10 }));
    const mine = attack(withStadium(board({ active: { key: "keldeo-ex", energy: "WW" } }), "test-gym", 0), 0);
    expect(mine.stadium).not.toBeNull(); // only the opponent's
    const theirs = attack(withStadium(board({ active: { key: "keldeo-ex", energy: "WW" } }), "test-gym", 1), 0);
    expect(theirs.stadium).toBeNull();
    expect(keys(theirs, theirs.players[1].discard)).toContain("test-gym");
    expect(zoneProblems(theirs)).toEqual([]);
  });

  it("renders back to text and fits the schema", () => {
    expect(validateScript(STADIUMS["test-gym"])).toEqual([]);
    expect(describeScript(STADIUMS["test-gym"])).toEqual([
      "Stadium: Each Basic Pokémon in play (both yours and your opponent's): this Pokémon's Retreat Cost is 1 less. " +
      "Once during each player's turn, that player may use this card if your deck has at least 1 card: Draw 1 card.",
    ]);
    expect(describeScript(STADIUMS["test-peak"])).toEqual(["Stadium: Each player's Pokémon that has a Rule Box in play have no Abilities."]);
    expect(describeScript(trigger({ on: "knockedOut", steps: [{ op: "placeCounters", target: { var: "attacker" }, n: 3 }] }))).toEqual([
      "Ability Test Trigger: If this Pokémon is Knocked Out by damage from an attack from your opponent's Pokémon. Put 3 damage counters on the Attacking Pokémon.",
    ]);
  });
});

// ---------------------------------------------------------- lasting effects

describe("effects on the Active Pokémon", () => {
  it("cantRetreat: the Defending Pokémon can't retreat during its owner's next turn", () => {
    withScript("keldeo-ex", atk({ op: "mainDamage", amount: 10 }, { op: "addEffect", effect: { kind: "cantRetreat", target: "oppActive", duration: "oppNextTurn" } }));
    let s = attack(board({ active: { key: "keldeo-ex", energy: "WW" } }, { active: { key: "ralts", energy: "P" }, bench: ["dratini"] }), 0);
    expect(s.current).toBe(1);
    const ralts = s.players[1].active!;
    expect(rejected(s, 1, { type: "retreat", benchIndex: 0, energy: [...ralts.energy] })).toMatch(/tidak bisa Mundur/);
    expect(legalActions(s, 1).some((a) => a.type === "retreat")).toBe(false);
    s = passTurn(passTurn(s)); // turn 6: over
    expect(legalActions(s, 1).some((a) => a.type === "retreat")).toBe(true);
  });

  it("can't-attack and can't-retreat effects end when the Pokémon leaves the Active Spot", () => {
    const s = board({ active: { key: "ralts", energy: "P" }, bench: ["dratini"] });
    const ralts = s.players[0].active!;
    s.effects.push({ kind: "cantAttack", player: 0, turn: 5, mon: ralts.id }, { kind: "damageShield", player: 0, turn: 4, mon: ralts.id });
    expect(act(s, 0, { type: "retreat", benchIndex: 0, energy: [...ralts.energy] }).effects).toEqual([]);
  });
});
