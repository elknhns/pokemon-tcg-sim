/** C3 card pool: identity of printings, text units, status, and the L0–L3 verifier. */

import { describe, expect, it } from "vitest";
import type { CardData, PokemonData, TrainerData } from "@/data/card-data";
import cardsJson from "@/data/generated/cards.json";
import { SCRIPTS } from "../effects/cards";
import type { CardScript } from "../effects/types";
import { fidOf, fromTcgdex, statusOf, uncoveredUnits, type PoolRecord, type TcgdexCard } from "./pool";
import { unboundVars, verifyCard } from "./verify";

const CARDS = cardsJson as unknown as Record<string, CardData>;

const tc = (over: Partial<TcgdexCard>): TcgdexCard => ({
  id: "sv99-001", localId: "001", name: "Testmon", category: "Pokemon", regulationMark: "H",
  hp: 120, types: ["Lightning"], stage: "Basic", retreat: 1,
  attacks: [{ name: "Zap", cost: ["Lightning"], damage: 30 }],
  ...over,
});

/** A Basic Lightning Pokémon with one attack of this text, registered under a fresh key. */
function mon(effect: string, damage = ""): PokemonData {
  const d = fromTcgdex(tc({ attacks: [{ name: "Test Attack", cost: ["Lightning"], damage, effect }] })) as PokemonData;
  return d;
}

const errors = (v: ReturnType<typeof verifyCard>) => [...v.l0, ...v.l1, ...v.l3];

describe("functional identity", () => {
  it("reprints share a fid; whitespace in text doesn't matter", () => {
    const a = fromTcgdex(tc({ id: "sv99-001", attacks: [{ name: "Zap", cost: ["Lightning"], damage: 30, effect: "Draw a card." }] }));
    const b = fromTcgdex(tc({ id: "sv100-201", attacks: [{ name: "Zap", cost: ["Lightning"], damage: "30", effect: "Draw  a\ncard." }] }));
    expect(a.key).toBe(b.key);
    expect(a.key).toMatch(/^testmon-[0-9a-f]{6}$/);
  });

  it("different rules → different fid", () => {
    expect(fromTcgdex(tc({ hp: 120 })).key).not.toBe(fromTcgdex(tc({ hp: 130 })).key);
  });

  it("basic Energy is keyed by name, matching the generated set", () => {
    expect(fromTcgdex({ id: "x-1", localId: "1", name: "Fire Energy", category: "Energy" }).key).toBe("fire-energy");
  });

  it("the hand-written cards get the same fid from their own data (links pool → built-in scripts)", () => {
    const ub = CARDS["ultra-ball"] as TrainerData;
    const viaIngest = fromTcgdex({ id: "sv01-196", localId: "196", name: ub.nameEn, category: "Trainer", trainerType: "Item", effect: ub.effect });
    expect(viaIngest.key).toBe(fidOf(ub));
  });

  it("maps TCGdex shapes: ACE SPEC, Special Energy, Mega ex", () => {
    const t = fromTcgdex({ id: "a-1", localId: "1", name: "Prime Gear", category: "Trainer", trainerType: "Item", rarity: "ACE SPEC Rare", effect: "x" });
    expect(t).toMatchObject({ category: "Trainer", aceSpec: true });
    const e = fromTcgdex({ id: "a-2", localId: "2", name: "Odd Energy", category: "Energy", energyType: "Normal", effect: "Provides {C}." });
    expect(e).toMatchObject({ category: "Energy", energyType: "Special" });
    expect(fromTcgdex(tc({ name: "Mega Testmon ex", suffix: "ex" }))).toMatchObject({ mega: true });
  });
});

describe("repairing what the source gets wrong", () => {
  it('"EX" becomes "ex" (with mega), without changing the key', () => {
    const raw = fromTcgdex(tc({ name: "Mega Testmon ex", suffix: "EX" })) as PokemonData;
    expect(raw).toMatchObject({ suffix: "ex", mega: true });
    expect(raw.key).not.toBe(fromTcgdex(tc({ name: "Mega Testmon ex", suffix: "ex" })).key);
  });

  it("fills a missing evolveFrom and turns HTML Energy symbols into {R}", () => {
    const d = fromTcgdex(tc({ name: "Arboliva", stage: "Stage2", attacks: [{ name: "Zap", cost: ["Grass"], effect: 'Discard a <span class="energy-symbol Fire" title="Fire">Fire</span> Energy.' }] })) as PokemonData;
    expect(d.evolveFrom).toBe("Dolliv");
    expect(d.attacks[0].effect).toBe("Discard a {R} Energy.");
  });
});

describe("text units and status", () => {
  it("lists uncovered text; Stadiums need a stadium part", () => {
    const st = fromTcgdex({ id: "s-1", localId: "1", name: "Test Town", category: "Trainer", trainerType: "Stadium", effect: "x" });
    expect(uncoveredUnits(st, { trainer: { steps: [] } })).toEqual(["Stadium text"]);
    expect(uncoveredUnits(st, { stadium: {} })).toEqual([]);
  });

  it("verified needs a clean verification and a full verdict", () => {
    const data = mon("Draw a card.", "30");
    const script: CardScript = { attacks: { 0: { steps: [{ op: "mainDamage", amount: 30 }, { op: "draw", n: 1 }] } } };
    const r: PoolRecord = { id: "x", fid: data.key, data, status: "missing", script, verdict: "full", verify: verifyCard(data, script) };
    expect(statusOf(r)).toBe("verified");
    expect(statusOf({ ...r, verdict: "partial" })).toBe("drafted");
    expect(statusOf({ ...r, script: undefined, verify: undefined, verdict: undefined })).toBe("missing");
    expect(statusOf({ ...r, script: undefined, verdict: "unsupported" })).toBe("unsupported");
    expect(statusOf({ ...r, builtin: "x" })).toBe("reviewed");
  });
});

describe("L0", () => {
  it("catches a var used before it is bound, and accepts forEach's own var", () => {
    expect(unboundVars({ trainer: { steps: [{ op: "move", cards: { var: "x" }, to: "hand" }] } })).toEqual(["x"]);
    expect(unboundVars({
      trainer: { steps: [
        { op: "choose", as: "bench", from: { pokemon: "myBench" }, min: 0, max: 5, label: "" },
        { op: "forEach", in: { var: "bench" }, as: "t", do: [{ op: "rawDamage", target: { var: "t" }, amount: 10 }] },
      ] },
    })).toEqual([]);
  });

  it("schema errors stop the other levels", () => {
    const v = verifyCard(mon("Draw a card."), { attacks: { 0: { steps: [{ op: "teleport" }] } } } as unknown as CardScript);
    expect(v.l0.length).toBeGreaterThan(0);
    expect(v.rendered).toEqual([]);
  });
});

describe("L1–L3 on the hand-written scripts (calibration: no false alarms)", () => {
  it("every scripted card in the 4 decks verifies without errors", () => {
    const bad: string[] = [];
    for (const c of Object.values(CARDS)) {
      if (!SCRIPTS[c.key]) continue;
      const e = errors(verifyCard(c, SCRIPTS[c.key]));
      if (e.length) bad.push(`${c.key}: ${e.join("; ")}`);
    }
    expect(bad).toEqual([]);
  });

  it("leaves SCRIPTS as it found it", () => {
    const before = SCRIPTS["ultra-ball"];
    verifyCard(CARDS["ultra-ball"], { trainer: { steps: [] } });
    expect(SCRIPTS["ultra-ball"]).toBe(before);
  });
});

describe("L3 catches wrong drafts", () => {
  it("draws too few", () => {
    const v = verifyCard(mon("Draw 2 cards."), { attacks: { 0: { steps: [{ op: "draw", n: 1 }] } } });
    expect(v.l3.join()).toMatch(/draw 2/);
  });

  it("bench damage written as damage to the Active (the spike's Blizzard mistake)", () => {
    const text = "This attack does 30 damage to 1 of your opponent's Benched Pokémon. (Don't apply Weakness and Resistance for Benched Pokémon.)";
    const wrong = verifyCard(mon(text), { attacks: { 0: { steps: [{ op: "mainDamage", amount: 30 }] } } });
    expect(wrong.l3.join()).toMatch(/Benched/);
    const right = verifyCard(mon(text), {
      attacks: { 0: { steps: [
        { op: "choose", as: "t", from: { pokemon: "oppBench" }, min: 1, max: 1, label: "" },
        { op: "benchDamage", targets: { var: "t" }, amount: 30 },
      ] } },
    });
    expect(errors(right)).toEqual([]);
  });

  it("forgets the printed damage", () => {
    const v = verifyCard(mon("Your opponent's Active Pokémon is now Poisoned.", "40"), {
      attacks: { 0: { steps: [{ op: "addCondition", target: "oppActive", condition: "Poisoned" }] } },
    } as unknown as CardScript);
    expect([...v.l0, ...v.l3].join()).toMatch(/printed 40|addCondition|op/);
  });

  it("L2 flags a number that doesn't come back", () => {
    const v = verifyCard(mon("Heal 30 damage from this Pokémon."), { attacks: { 0: { steps: [{ op: "heal", target: "this", amount: 20 }] } } } as unknown as CardScript);
    expect([...v.l0, ...v.l2].join()).toMatch(/"30"|heal|op/);
  });
});
