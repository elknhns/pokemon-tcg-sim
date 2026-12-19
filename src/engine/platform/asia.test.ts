import { describe, expect, it } from "vitest";
import { parseLimitless } from "../../../scripts/asia";
import { hasSourceText, fromTcgdex } from "./pool";

const card = (no: string, title: string, type: string, body: string) => `<div class="card-text">
<p class="card-text-title"><a href="/cards/jp/TST/${no}"><span class="card-text-name">${title.split(" - ")[0]}</span></a>${title.slice(title.indexOf(" - ") < 0 ? title.length : title.indexOf(" - "))}</p>
<p class="card-text-type">${type}</p>${body}<div class="regulation-mark">J Regulation Mark</div></div>`;

describe("Limitless pages → cards (cards/asia.json)", () => {
  const html = card("7", "Testachu ex - Lightning - 170 HP", "Pokémon - Stage 1 - Evolves from Testichu", `
    <p class="card-text-ability-info">Ability: Static Coat</p><p class="card-text-ability-effect">Attach a [L] Energy.</p>
    <p class="card-text-attack-info"><span class="ptcg-symbol">LLC</span> Big Bolt 180+</p><p class="card-text-attack-effect">Flip a coin.</p>
    <p class="card-text-wrr">Weakness: Fighting Resistance: none Retreat: 2</p>`)
    + card("80", "Test Training", "Trainer - Supporter", '<div class="card-text-section">Draw 2 cards.</div>');
  const [mon, sup] = parseLimitless(html, "TST");

  it("reads a Pokémon", () => {
    expect(mon).toMatchObject({
      localId: "7", name: "Testachu ex", hp: 170, types: ["Lightning"], stage: "Stage1", evolveFrom: "Testichu", suffix: "ex", regulationMark: "J", retreat: 2,
      abilities: [{ name: "Static Coat", effect: "Attach a {L} Energy." }],
      attacks: [{ name: "Big Bolt", cost: ["Lightning", "Lightning", "Colorless"], damage: "180+", effect: "Flip a coin." }],
      weaknesses: [{ type: "Fighting", value: "×2" }], resistances: [],
    });
  });

  it("reads a Trainer, with text to draft from", () => {
    expect(sup).toMatchObject({ category: "Trainer", trainerType: "Supporter", effect: "Draw 2 cards." });
    expect(hasSourceText(fromTcgdex(sup))).toBe(true);
  });

  it("stops when a text it corrects has changed on the page", () => {
    expect(() => parseLimitless(html, "M7")).toThrow(/isn't on the M7 page/);
  });
});
