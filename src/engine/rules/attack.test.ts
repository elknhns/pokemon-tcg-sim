import { describe, expect, it } from "vitest";
import { computeDamage, parseDamage } from "./attack";

describe("parseDamage", () => {
  it("extracts the base number and modifiers", () => {
    expect(parseDamage("120")).toEqual({ base: 120, hasPlus: false, hasTimes: false });
    expect(parseDamage("120+")).toEqual({ base: 120, hasPlus: true, hasTimes: false });
    expect(parseDamage("20×")).toEqual({ base: 20, hasPlus: false, hasTimes: true });
    expect(parseDamage("")).toEqual({ base: 0, hasPlus: false, hasTimes: false });
  });
});

describe("computeDamage", () => {
  it("doubles damage for Weakness", () => {
    const r = computeDamage({
      base: 60,
      attackerTypes: ["Fire"],
      defenderWeaknesses: [{ type: "Fire", value: "×2" }],
      defenderResistances: [],
    });
    expect(r.final).toBe(120);
    expect(r.weaknessApplied).toBe(true);
  });

  it("subtracts Resistance", () => {
    const r = computeDamage({
      base: 60,
      attackerTypes: ["Water"],
      defenderWeaknesses: [],
      defenderResistances: [{ type: "Water", value: "-30" }],
    });
    expect(r.final).toBe(30);
    expect(r.resistanceApplied).toBe(true);
  });

  it("applies Weakness before Resistance", () => {
    const r = computeDamage({
      base: 50,
      attackerTypes: ["Fire"],
      defenderWeaknesses: [{ type: "Fire", value: "×2" }],
      defenderResistances: [{ type: "Fire", value: "-30" }],
    });
    expect(r.final).toBe(70); // 50 ×2 = 100, then -30
  });

  it("never goes negative", () => {
    const r = computeDamage({
      base: 10,
      attackerTypes: ["Water"],
      defenderWeaknesses: [],
      defenderResistances: [{ type: "Water", value: "-30" }],
    });
    expect(r.final).toBe(0);
  });

  it("skips Weakness/Resistance for 0 base or when disabled", () => {
    expect(
      computeDamage({
        base: 0,
        attackerTypes: ["Fire"],
        defenderWeaknesses: [{ type: "Fire", value: "×2" }],
        defenderResistances: [],
      }).final,
    ).toBe(0);
    expect(
      computeDamage({
        base: 60,
        attackerTypes: ["Fire"],
        defenderWeaknesses: [{ type: "Fire", value: "×2" }],
        defenderResistances: [],
        applyWeaknessResistance: false,
      }).final,
    ).toBe(60);
  });
});
