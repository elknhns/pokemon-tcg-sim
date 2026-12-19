/**
 * Cards printed in Asia (and Indonesia) but not yet in English (C6): the English source has nothing for them,
 * so their data comes from Limitless' unofficial translation of the Japanese sets, as cards/asia.json.
 *
 * The English here feeds the drafting and checking tools; players read the Indonesian printing's own text.
 * An Indonesian printing only takes one of these when its HP, types, costs and damage agree, and the official
 * English card wins as soon as there is one (id-match.ts).
 */

import type { EnergyType } from "../src/data/card-data";
import { ASIA_ID, type TcgdexCard } from "../src/engine/platform/pool";

export const ASIA_SOURCE = (set: string) => `https://limitlesstcg.com/cards/jp/${set}?display=full&translate=en&show=all`;

/** Japanese set → the numbers to take ("all": the whole set is unreleased in English). */
export const ASIA_CARDS: Record<string, "all" | string[]> = {
  M7: "all",
  // Oshawott, Mega Tatsugiri ex, Lida, Mega Heatran ex, Lebanne, Sign of Victory
  MP: ["115", "139", "143", "169", "171", "NAN1"],
  MEE: ["9"], // Eevee ex
};

/** Where the unofficial translation differs from the official Indonesian card, the card wins: [its words, the card's]. */
const TEXT_FIXES: Record<string, [string, string]> = {
  "m7-003": ["if there is a Stadium in play", "if you have a Stadium in play"],
  "m7-073": ["discard the top 10 cards", "discard up to 10 cards from the top"],
  "mp-nan1": ["a Pokémon and put it into your deck", "a Pokémon, reveal it, and put it into your hand"],
};

const LETTER: Record<string, EnergyType> = {
  G: "Grass", R: "Fire", W: "Water", L: "Lightning", P: "Psychic", F: "Fighting", D: "Darkness", M: "Metal", N: "Dragon", C: "Colorless",
};

const text = (h: string) => h
  .replace(/<span class="ptcg-symbol">\s*([^<]*?)\s*<\/span>/g, (_, s: string) => `{${s}}`)
  .replace(/<[^>]+>/g, " ")
  .replace(/&amp;/g, "&").replace(/&#0?39;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, " ")
  .replace(/\[\s*([GRWLPFDMNC])\s*\]/g, "{$1}").replace(/Pokemon/g, "Pokémon").replace(/’/g, "'")
  .replace(/\s+/g, " ").replace(/ ([.,)])/g, "$1").trim();
const one = (h: string, re: RegExp) => h.match(re)?.[1] ?? "";

/** Every card of a Limitless "full" set page, in the shape TCGdex uses. */
export function parseLimitless(html: string, set: string): TcgdexCard[] {
  for (const [id, [from, to]] of Object.entries(TEXT_FIXES)) {
    if (!id.startsWith(`${set.toLowerCase()}-`)) continue;
    if (!html.includes(from)) throw new Error(`asia: the text to correct isn't on the ${set} page any more: "${from}"`);
    html = html.replace(from, to);
  }
  return html.split('<div class="card-text">').slice(1).map((b): TcgdexCard => {
    const no = one(b, /href="\/cards\/jp\/[^/"]+\/([^/"?]+)/);
    const [name, type, hp] = text(one(b, /<p class="card-text-title">([\s\S]*?)<\/p>/)).split(/ - /);
    const kind = text(one(b, /<p class="card-text-type">([\s\S]*?)<\/p>/)).split(/ - /);
    const base = { id: `${ASIA_ID}${set.toLowerCase()}-${no.padStart(3, "0")}`, localId: no, name, regulationMark: one(b, /([A-Z]) Regulation Mark/) };
    const attacks = [...b.matchAll(/<p class="card-text-attack-info">([\s\S]*?)<\/p>\s*(?:<p class="card-text-attack-effect">([\s\S]*?)<\/p>)?/g)].map((m) => {
      const info = text(m[1]).match(/^(?:\{([^}]*)\} )?(.*?)(?: (\d+[+×x-]?))?$/)!;
      return { name: info[2], cost: [...(info[1] ?? "")].flatMap((l) => LETTER[l] ?? []), damage: info[3], effect: text(m[2] ?? "") || undefined };
    });
    if (kind[0] === "Pokémon") {
      const wrr = text(one(b, /<p class="card-text-wrr">([\s\S]*?)<\/p>/));
      const typed = (k: string, value: string) => one(wrr, new RegExp(`${k}: ([A-Za-z ]*?)(?= Resistance:| Retreat:)`)).split(" ").filter((t) => t && t !== "none").map((t) => ({ type: t as EnergyType, value }));
      const ex = name.endsWith(" ex");
      return {
        ...base, category: "Pokemon", hp: Number.parseInt(hp), types: type.split("/").map((t) => t.trim() as EnergyType),
        stage: kind[1].replace(" ", ""), evolveFrom: one(` - ${kind.slice(2).join(" - ")}`, /Evolves from (.+)$/) || undefined, ...(ex ? { suffix: "ex" } : {}),
        abilities: [...b.matchAll(/<p class="card-text-ability-info">\s*Ability:([\s\S]*?)<\/p>\s*<p class="card-text-ability-effect">([\s\S]*?)<\/p>/g)]
          .map((m) => ({ name: text(m[1]), type: "Ability", effect: text(m[2]) })),
        attacks, weaknesses: typed("Weakness", "×2"), resistances: typed("Resistance", "-30"), retreat: Number(one(wrr, /Retreat: (\d+)/)),
      };
    }
    const body = text(one(b.slice(b.indexOf("card-text-type")), /<div class="card-text-section">([\s\S]*?)(?:<div class="card-text-attack"|<\/div>)/));
    const energy = /Energy/.test(kind[0]);
    return {
      ...base, category: energy ? "Energy" : "Trainer", effect: body, ...(attacks.length ? { attacks } : {}),
      ...(energy ? {} : { trainerType: /Tool/.test(kind[1]) ? "Tool" : kind[1], rarity: /ACE SPEC/i.test(b) ? "ACE SPEC Rare" : undefined }),
    };
  });
}
