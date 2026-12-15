import { describe, expect, it } from "vitest";
import { damageParts } from "./describe";

describe("damageParts", () => {
  it("reads a Tool bonus by its Indonesian card name", () => {
    expect(damageParts([{ k: "base", n: 200 }, { k: "plus", n: 50, card: "maximum-belt" }])).toBe("200 + 50 Sabuk Maksimum");
  });

  it("names Abilities, Weakness, Resistance and reductions in the order they apply", () => {
    expect(damageParts([
      { k: "base", n: 120 },
      { k: "plus", n: 120, card: "seviper", ability: "Excited Power" },
      { k: "weak" },
      { k: "resist", n: 30 },
      { k: "minus", n: 30, card: "mega-diancie-ex", ability: "Diamond Coat" },
    ])).toBe("120 + 120 Excite Power ×2 Kelemahan − 30 Resistansi − 30 Diamond Coat");
  });

  it("falls back when an older effect has no source card", () => {
    expect(damageParts([{ k: "base", n: 60 }, { k: "plus", n: 40, card: "" }])).toBe("60 + 40 efek kartu");
  });
});
