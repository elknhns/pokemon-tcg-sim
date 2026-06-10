import { describe, expect, it } from "vitest";
import { canPayCost } from "./energy";
import type { EnergyType } from "../types";

const E = (...types: EnergyType[]): EnergyType[][] => types.map((t) => [t]);

describe("canPayCost", () => {
  it("pays a single specific cost with the matching energy", () => {
    expect(canPayCost(E("Fire"), ["Fire"])).toBe(true);
  });

  it("rejects a specific cost without the matching type", () => {
    expect(canPayCost(E("Water"), ["Fire"])).toBe(false);
  });

  it("pays Colorless with any energy", () => {
    expect(canPayCost(E("Water"), ["Colorless"])).toBe(true);
    expect(canPayCost(E("Fire", "Water"), ["Colorless", "Colorless"])).toBe(true);
  });

  it("pays mixed specific + Colorless costs", () => {
    expect(canPayCost(E("Fire", "Water"), ["Fire", "Colorless"])).toBe(true);
  });

  it("does not double-count a single energy for two requirements", () => {
    expect(canPayCost(E("Fire"), ["Fire", "Colorless"])).toBe(false);
    expect(canPayCost(E("Fire"), ["Fire", "Fire"])).toBe(false);
  });

  it("requires enough energy for the full cost", () => {
    expect(canPayCost(E("Fire", "Fire"), ["Fire", "Fire", "Colorless"])).toBe(false);
    expect(canPayCost(E("Fire", "Fire", "Water"), ["Fire", "Fire", "Colorless"])).toBe(true);
  });

  it("handles a multi-type energy via matching", () => {
    // One energy provides both Fire and Water; cost needs Fire + Water → fails (one card).
    const rainbow: EnergyType[][] = [["Fire", "Water"]];
    expect(canPayCost(rainbow, ["Fire"])).toBe(true);
    expect(canPayCost(rainbow, ["Fire", "Water"])).toBe(false);
    expect(canPayCost([["Fire", "Water"], ["Fire", "Water"]], ["Fire", "Water"])).toBe(true);
  });
});
