/**
 * C5 wave 6: the primitives the Limitless meta decks needed. Picks with different names (Crispin),
 * damage boosts for some attackers only (Premium Power Pro, Gladion's Final Battle), using another
 * Pokémon's attack (N's Zoroark ex, Slowking, Mew ex), ending the turn (Lumiose City), fewer Prize cards
 * (Lillie's Pearl, Legacy Energy), Abilities used from the hand (Talonflame ex), Stadiums that react to
 * benching or allow evolving early or a bigger Bench (Risky Ruins, Forest of Vitality, Area Zero
 * Underdepths), an alternative attack cost (Kyurem), and Energy that comes back (Boomerang Energy).
 */

import { afterEach, describe, expect, it } from "vitest";
import type { PokemonData, TrainerData } from "@/data/card-data";
import { registerCards } from "../catalog";
import { legalActions, type GameState } from "../index";
import { validateScript } from "./registry";
import { act, attack, board, handUid, keys, mk, oppActive, pick, play, rejected, restoreScripts, top, withScript } from "./testkit";
import type { CardScript, Step } from "./types";

const stadiumCard = (key: string): TrainerData => ({
  key, tcgdexId: `test-${key}`, nameEn: key, nameId: key, category: "Trainer", trainerType: "Stadium", aceSpec: false, effect: "(test)",
});
/** A Pokémon with a printed Ability that Knocks Out itself, like Dusknoir's Cursed Blast. */
const blaster: PokemonData = {
  key: "test-w6-blast", tcgdexId: "test-w6-blast", nameEn: "Test Blaster", nameId: "Test Blaster", category: "Pokemon", hp: 100, types: ["Psychic"],
  stage: "Basic", mega: false, abilities: [{ name: "Cursed Blast", type: "Ability", effect: "(test)" }], attacks: [], weaknesses: [], resistances: [], retreat: 1,
};
registerCards([stadiumCard("test-w6-stadium"), blaster]);

afterEach(restoreScripts);
const atk = (...steps: Step[]): CardScript => ({ attacks: { 0: { steps } } });
const withStadium = (s: GameState, sc: CardScript): GameState => {
  withScript("test-w6-stadium", sc);
  s.stadium = mk(s, 0, "test-w6-stadium");
  return s;
};
const option = (s: GameState, index: number) => act(s, top(s).player, { type: "resolvePrompt", promptId: top(s).id, choice: { kind: "effectOption", index } });

describe("choose with different names", () => {
  const crispin = atk(
    { op: "choose", as: "e", from: { zone: "deck", filter: { basicEnergy: true } }, min: 0, max: 2, distinct: true, label: "x" },
    { op: "move", cards: { var: "e" }, to: "hand" },
  );

  it("two cards of the same name are refused; different names are fine", () => {
    withScript("dratini", crispin);
    const s1 = attack(board({ active: { key: "dratini", energy: "WL" }, deck: ["fire-energy", "fire-energy", "water-energy"] }), 0);
    const pr = top(s1);
    expect(pr.kind === "effectChoose" && pr.distinct).toBe(true);
    const fires = pr.kind === "effectChoose" ? pr.options.filter((u) => s1.cards[u].key === "fire-energy") : [];
    expect(rejected(s1, 0, { type: "resolvePrompt", promptId: pr.id, choice: { kind: "effectChoose", picks: fires } })).toMatch(/nama yang berbeda/);
    const s = pick(s1, "fire-energy", "water-energy");
    expect(keys(s, s.players[0].hand)).toEqual(["fire-energy", "water-energy"]);
  });

  it("the answers offered to bots never repeat a name", () => {
    withScript("dratini", crispin);
    const s1 = attack(board({ active: { key: "dratini", energy: "WL" }, deck: ["fire-energy", "fire-energy", "water-energy"] }), 0);
    const answers = legalActions(s1, 0).flatMap((a) => (a.type === "resolvePrompt" && a.choice.kind === "effectChoose" ? [a.choice.picks] : []));
    expect(answers.length).toBeGreaterThan(0);
    for (const picks of answers) expect(new Set(picks.map((u) => s1.cards[u].key)).size).toBe(picks.length);
  });
});

describe("damage boosts for some attackers", () => {
  it("damageBoost.from: only attacks by matching Pokémon get the bonus", () => {
    const vs = () => board({ active: { key: "dratini", energy: "WL" } }, { active: "keldeo-ex" });
    withScript("dratini", atk({ op: "addEffect", effect: { kind: "damageBoost", amount: 50, duration: "thisTurn", from: { type: "Fire" } } }, { op: "mainDamage", amount: 30 }));
    expect(oppActive(attack(vs(), 0)).damage).toBe(30);
    withScript("dratini", atk({ op: "addEffect", effect: { kind: "damageBoost", amount: 50, duration: "thisTurn", from: { ruleBox: false } } }, { op: "mainDamage", amount: 30 }));
    expect(oppActive(attack(vs(), 0)).damage).toBe(80);
  });
});

describe("using another Pokémon's attack", () => {
  it("useAttackOf: one attack to pick resolves at once, as this Pokémon's attack", () => {
    withScript("dratini", atk({ op: "choose", as: "b", from: { pokemon: "myBench" }, min: 1, max: 1, label: "x" }, { op: "useAttackOf", from: { var: "b" } }));
    const s = attack(board({ active: { key: "dratini", energy: "WL" }, bench: ["charmander"] }, { active: "keldeo-ex" }), 0);
    expect(oppActive(s).damage).toBe(20); // Charmander's Live Coal
    expect(s.players[0].active!.energy).toHaveLength(2); // nothing paid: "use it as this attack"
  });

  it("several attacks: the player picks one (effectOption)", () => {
    withScript("dratini", atk({ op: "choose", as: "b", from: { pokemon: "myBench" }, min: 1, max: 1, label: "x" }, { op: "useAttackOf", from: { var: "b" } }));
    const s1 = attack(board({ active: { key: "dratini", energy: "WL" }, bench: ["ralts"] }, { active: "keldeo-ex" }), 0);
    const pr = top(s1);
    expect(pr.kind === "effectOption" && pr.options).toHaveLength(2);
    expect(oppActive(option(s1, 1)).damage).toBe(10); // Ralts's Headbutt
  });

  it("Night Joker: every Benched N's attack in one list, each with its damage as this Pokémon would do it", () => {
    // Used by a Darkness Pokémon against one weak to Darkness: Charmander's Live Coal (20) shows as 40.
    withScript("carvanha", atk({ op: "select", as: "b", from: { pokemon: "myBench" } }, { op: "useAttackOf", from: { var: "b" } }));
    const s1 = attack(board({ active: { key: "carvanha", energy: "D" }, bench: ["charmander", "ralts"] }, { active: "frillish" }), 0);
    const pr = top(s1);
    if (pr.kind !== "effectOption") throw new Error(pr.kind);
    expect(pr.attacks?.map((a) => a.key)).toEqual(["charmander", "ralts", "ralts"]);
    expect(pr.attacks?.[0]).toMatchObject({ key: "charmander", index: 0, damage: 40, base: 20 });
    expect(oppActive(option(s1, 0)).damage).toBe(40);
  });

  it("filter: the discarded top card must be a Pokémon without a Rule Box (Slowking)", () => {
    withScript("dratini", atk(
      { op: "select", as: "t", from: { zone: "deckTop", count: 1 } },
      { op: "move", cards: { var: "t" }, to: "discard" },
      { op: "useAttackOf", from: { var: "t" }, filter: { category: "Pokemon", ruleBox: false } },
    ));
    const hit = attack(board({ active: { key: "dratini", energy: "WL" }, deck: ["charmander", "water-energy"] }, { active: "keldeo-ex" }), 0);
    expect(oppActive(hit).damage).toBe(20);
    const miss = attack(board({ active: { key: "dratini", energy: "WL" }, deck: ["mega-kangaskhan-ex", "water-energy"] }, { active: "keldeo-ex" }), 0);
    expect(oppActive(miss).damage).toBe(0);
    expect(keys(miss, miss.players[0].discard)).toContain("mega-kangaskhan-ex");
  });

  it("borrowAttacks: the Benched Pokémon's attacks are this Pokémon's, if it has the Energy", () => {
    withScript("mega-kangaskhan-ex", { abilities: [{ name: "Run Errand", kind: "passive", modifiers: [{ mod: "borrowAttacks", from: "myBench" }] }] });
    const s0 = board({ active: { key: "mega-kangaskhan-ex", energy: "R" }, bench: ["charmander", "victini"] }, { active: "keldeo-ex" });
    const attacks = legalActions(s0, 0).flatMap((a) => (a.type === "attack" ? [a.index] : []));
    expect(attacks).toEqual([1]); // Live Coal (R); not Rapid-Fire Combo (CCC) nor V-Force (RR)
    expect(oppActive(attack(s0, 1)).damage).toBe(20);
  });
});

describe("turn and Prize card effects", () => {
  it("endTurn: a Stadium's effect ends the player's turn once it's done", () => {
    const s0 = withStadium(board({}), { stadium: { activated: { steps: [{ op: "draw", n: 1 }, { op: "endTurn" }] } } });
    const s = act(s0, 0, { type: "useStadium" });
    expect(s.players[0].hand).toHaveLength(1);
    expect(s.current).toBe(1);
  });

  it("prizeDelta: the attacker takes 1 fewer Prize card; oncePerGame only works once", () => {
    withScript("dratini", atk({ op: "mainDamage", amount: 400 })); // "by damage from an attack"
    withScript("heros-cape", { tool: { modifiers: [{ mod: "prizeDelta", amount: -1 }] } });
    const vs = () => board({ active: { key: "dratini", energy: "WL" } }, { active: { key: "keldeo-ex", tool: "heros-cape" }, bench: ["ralts"] });
    const s = attack(vs(), 0);
    expect(top(s).kind === "takePrize" && top(s)).toMatchObject({ count: 1 });

    withScript("heros-cape", { tool: { modifiers: [{ mod: "prizeDelta", amount: -1, oncePerGame: true }] } });
    const used = vs();
    used.usedOnce = ["1:Hero's Cape"];
    expect(top(attack(used, 0))).toMatchObject({ kind: "takePrize", count: 2 });
  });
});

describe("Abilities used from the hand", () => {
  const dive: CardScript = { abilities: [{ name: "Agile", kind: "fromHand", cond: { inPlay: "self", filter: { type: "Dragon" } } }] };

  it("fromHand: puts the card onto the Bench while its condition holds, once per turn", () => {
    withScript("charmander", dive);
    const s0 = board({ hand: ["charmander"] });
    const uid = handUid(s0, 0, "charmander");
    expect(legalActions(s0, 0)).toContainEqual({ type: "useHandAbility", card: uid, ability: 0 });
    const s = act(s0, 0, { type: "useHandAbility", card: uid, ability: 0 });
    expect(keys(s, s.players[0].bench.map((m) => m.stack[0]))).toEqual(["charmander"]);
    expect(s.players[0].hand).toHaveLength(0);
  });

  it("fromHand: not without the condition", () => {
    withScript("charmander", dive);
    const s0 = board({ active: "keldeo-ex", hand: ["charmander"] });
    expect(rejected(s0, 0, { type: "useHandAbility", card: handUid(s0, 0, "charmander"), ability: 0 })).toMatch(/belum bisa/);
  });
});

describe("Stadium rules", () => {
  it("onBench: counters on each matching Pokémon put onto the Bench during its owner's turn", () => {
    const s0 = withStadium(board({ hand: ["charmander", "ralts"] }), { stadium: { onBench: { to: { stage: "Basic", type: "Fire" }, steps: [{ op: "placeCounters", target: "this", n: 2 }] } } });
    let s = act(s0, 0, { type: "playBasic", card: handUid(s0, 0, "charmander") });
    s = act(s, 0, { type: "playBasic", card: handUid(s, 0, "ralts") });
    expect(s.players[0].bench.map((m) => m.damage)).toEqual([20, 0]);
  });

  it("evolveSameTurn: matching Pokémon can evolve on the turn they were played", () => {
    const fresh = () => board({ bench: [{ key: "charmander", fresh: true }], hand: ["charmeleon"] });
    const evolve = (s: GameState) => ({ type: "evolve" as const, card: handUid(s, 0, "charmeleon"), target: s.players[0].bench[0].id });
    const plain = fresh();
    expect(rejected(plain, 0, evolve(plain))).toMatch(/tidak bisa berevolusi/);
    const forest = withStadium(fresh(), { stadium: { evolveSameTurn: { type: "Fire" } } });
    expect(act(forest, 0, evolve(forest)).players[0].bench[0].stack).toHaveLength(2);
  });

  it("benchSize: up to 8 while the condition holds; once it doesn't, discard down to 5", () => {
    const area: CardScript = { stadium: { benchSize: { n: 8, while: { type: "Fire" } } } };
    const big = withStadium(board({ active: "charmander", bench: Array(5).fill("ralts"), hand: ["ralts"] }), area);
    const s6 = act(big, 0, { type: "playBasic", card: handUid(big, 0, "ralts") });
    expect(s6.players[0].bench).toHaveLength(6);

    const over = withStadium(board({ active: "keldeo-ex", bench: Array(6).fill("ralts") }), area);
    const asked = act(over, 0, { type: "endTurn" });
    expect(top(asked)).toMatchObject({ kind: "effectChoose", player: 0, min: 1, max: 1 });
    const s = pick(asked, "ralts");
    expect(s.players[0].bench).toHaveLength(5);
    expect(keys(s, s.players[0].discard)).toContain("ralts");
  });
});

describe("attack costs and Energy", () => {
  it("altCost: the attack costs less while its condition holds", () => {
    withScript("dratini", { attacks: { 0: { altCost: { if: { has: { zone: "discard", who: "opp", filter: { name: "Ralts" } } }, cost: ["Colorless"] }, steps: [{ op: "mainDamage", amount: 30 }] } } });
    const s0 = board({ active: { key: "dratini", energy: "R" } }, { active: "keldeo-ex" });
    expect(rejected(s0, 0, { type: "attack", index: 0 })).toMatch(/Energinya kurang/);
    const s = attack(board({ active: { key: "dratini", energy: "R" } }, { active: "keldeo-ex", discard: ["ralts"] }), 0);
    expect(oppActive(s).damage).toBe(30);
  });

  it("returnAfterAttack: discarded by its Pokémon's attack, it's attached again afterwards", () => {
    withScript("telepathic-psychic-energy", { energy: { returnAfterAttack: true } });
    withScript("dratini", atk({ op: "mainDamage", amount: 30 }, { op: "discardAllEnergy", from: "this" }));
    const s0 = board({ active: { key: "dratini", energy: "WL" } }, { active: "keldeo-ex" });
    s0.players[0].active!.energy.push(mk(s0, 0, "telepathic-psychic-energy"));
    const s = attack(s0, 0);
    expect(keys(s, s.players[0].active!.energy)).toEqual(["telepathic-psychic-energy"]);
    expect(keys(s, s.players[0].discard)).toEqual(["lightning-energy", "water-energy"]);
  });
});

describe("the last 4 meta decks (Meganium, Psyduck, Bloodmoon Ursaluna ex)", () => {
  it("energyMultiply: each matching Energy pays for 2 symbols while the Ability works", () => {
    withScript("victini", atk({ op: "mainDamage", amount: 30 })); // printed cost RR
    const vs = () => board({ active: { key: "victini", energy: "R" }, bench: ["ralts"] }, { active: "keldeo-ex" });
    expect(rejected(vs(), 0, { type: "attack", index: 0 })).toMatch(/Energinya kurang/);
    withScript("ralts", { abilities: [{ name: "Wild Growth", kind: "passive", modifiers: [{ mod: "energyMultiply", energy: { basicEnergy: "Fire" }, times: 2 }] }] });
    expect(oppActive(attack(vs(), 0)).damage).toBe(30); // RR paid by 1 Fire Energy
    const water = board({ active: { key: "victini", energy: "W" }, bench: ["ralts"] }, { active: "keldeo-ex" });
    expect(rejected(water, 0, { type: "attack", index: 0 })).toMatch(/Energinya kurang/);
  });

  it("selfKOAbility: Damp turns off Abilities that Knock Out their own Pokémon, on both sides", () => {
    withScript("test-w6-blast", { abilities: [{ name: "Cursed Blast", kind: "activated", steps: [{ op: "draw", n: 1 }, { op: "knockOut", target: "this" }] }] });
    const canBlast = (s: GameState) => legalActions(s, 0).some((a) => a.type === "useAbility" && a.pokemon === s.players[0].bench[0].id);
    expect(canBlast(board({ bench: ["test-w6-blast"] }, { active: "charmander" }))).toBe(true);
    withScript("charmander", { abilities: [{ name: "Damp", kind: "passive", modifiers: [{ mod: "suppress", what: "abilities", who: "both", filter: { selfKOAbility: true } }] }] });
    expect(canBlast(board({ bench: ["test-w6-blast"] }, { active: "charmander" }))).toBe(false); // the opponent's Damp
    expect(canBlast(board({ active: "charmander", bench: ["test-w6-blast"] }))).toBe(false); // and your own
  });

  it("costLess: {C} less for each Prize card the opponent has taken, while the Ability works", () => {
    withScript("mega-kangaskhan-ex", { abilities: [{ name: "Seasoned Skill", kind: "passive", modifiers: [] }], attacks: { 0: { costLess: { type: "Colorless", per: { prizesTaken: "opp" }, ability: "Seasoned Skill" }, steps: [{ op: "mainDamage", amount: 30 }] } } });
    const at = (prizes: number) => board({ active: { key: "mega-kangaskhan-ex", energy: "R" } }, { active: "keldeo-ex", prizes });
    expect(rejected(at(5), 0, { type: "attack", index: 0 })).toMatch(/Energinya kurang/); // CCC − 1
    expect(oppActive(attack(at(4), 0)).damage).toBe(30); // CCC − 2 = C
  });
});

describe("small pieces", () => {
  it("minus and heal by an amount (Tasty Rice Ball counts the others in the discard pile)", () => {
    withScript("dratini", atk(
      { op: "select", as: "r", from: { zone: "discard", filter: { name: "Ralts" } } },
      { op: "heal", target: "this", amount: { plus: [10, { times: [10, { minus: [{ count: "r" }, 1] }] }] } },
    ));
    const s = attack(board({ active: { key: "dratini", energy: "WL", damage: 50 }, discard: ["ralts", "ralts", "ralts"] }), 0);
    expect(s.players[0].active!.damage).toBe(20);
  });

  it("exclude, Basic Energy only (Energy Switch)", () => {
    withScript("switch", { trainer: { steps: [
      { op: "choose", as: "src", from: { pokemon: "myAll", filter: { hasEnergy: true } }, min: 1, max: 1, label: "x" },
      { op: "choose", as: "e", from: { attachedTo: { var: "src" }, basic: true }, min: 1, max: 1, label: "x" },
      { op: "choose", as: "to", from: { pokemon: "myAll", exclude: "src" }, min: 1, max: 1, label: "x" },
      { op: "attach", cards: { var: "e" }, to: { var: "to" } },
    ] } });
    const s0 = board({ active: { key: "dratini", energy: "W" }, bench: ["ralts"], hand: ["switch"] });
    s0.players[0].active!.energy.push(mk(s0, 0, "telepathic-psychic-energy"));
    const s = play(s0, "switch");
    expect(keys(s, s.players[0].bench[0].energy)).toEqual(["water-energy"]);
    expect(keys(s, s.players[0].active!.energy)).toEqual(["telepathic-psychic-energy"]);
  });

  it("cards picked from both sides go to each owner's discard pile (Tool Scrapper)", () => {
    withScript("switch", { trainer: { steps: [
      { op: "choose", as: "t", from: { attachedTo: "all", tools: true }, min: 0, max: 2, label: "x" },
      { op: "move", cards: { var: "t" }, to: "discard" },
    ] } });
    const s = pick(play(board({ active: { key: "dratini", tool: "heros-cape" }, hand: ["switch"] }, { active: { key: "keldeo-ex", tool: "maximum-belt" } }), "switch"), "heros-cape", "maximum-belt");
    expect(keys(s, s.players[0].discard)).toEqual(["heros-cape", "switch"]);
    expect(keys(s, s.players[1].discard)).toEqual(["maximum-belt"]);
  });

  it("minEnergy, isActive and varMatches", () => {
    withScript("dratini", atk(
      { op: "choose", as: "t", from: { pokemon: "myAll", filter: { minEnergy: 2 } }, min: 1, max: 1, label: "x" },
      { op: "if", cond: { all: [{ isActive: "t" }, { varMatches: "t", filter: { type: "Dragon" } }] }, then: [{ op: "mainDamage", amount: 40 }] },
    ));
    const s = attack(board({ active: { key: "dratini", energy: "WL" }, bench: [{ key: "ralts", energy: "P" }] }, { active: "keldeo-ex" }), 0);
    expect(oppActive(s).damage).toBe(40);
  });

  it("every script of this wave fits the schema", () => {
    const scripts: CardScript[] = [
      { abilities: [{ name: "x", kind: "fromHand", cond: { myFirstTurn: true } }] },
      { stadium: { onBench: { steps: [{ op: "placeCounters", target: "this", n: 2 }] }, evolveSameTurn: { type: "Grass" }, benchSize: { n: 8, while: { tag: "Tera" } } } },
      { energy: { returnAfterAttack: true, modifiers: [{ mod: "prizeDelta", amount: -1, oncePerGame: true }] } },
      { abilities: [{ name: "x", kind: "passive", modifiers: [{ mod: "borrowAttacks", from: "myBench" }] }] },
      { attacks: { 0: { altCost: { if: { goingSecond: true }, cost: [] }, steps: [{ op: "useAttackOf", from: { var: "t" }, filter: { ruleBox: false } }, { op: "endTurn" }] } } },
      { trainer: { steps: [{ op: "choose", as: "t", from: { attachedTo: "all", tools: true }, min: 0, max: 2, label: "x" }, { op: "discardPokemon", target: { var: "t" } }] } },
    ];
    for (const sc of scripts) expect(validateScript(sc)).toEqual([]);
  });
});
