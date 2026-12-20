/**
 * The card pool (C3): every printing of the H/I/J sets, stored per set in
 * `cards/<setId>.json`, each with its draft script and verification state.
 *
 * Pure data + helpers; file I/O lives in scripts/pool.ts. A printing's
 * functional identity (`fid`) is its name plus a hash of every rules-relevant
 * field, so reprints and alt arts share one fid and one script.
 */

import type { CardData, EnergyType, PokemonData } from "@/data/card-data";
import type { CardScript } from "../effects/types";

/** A card's progress: `missing → drafted → verified → reviewed` (DESIGN §5). */
export type PoolStatus = "vanilla" | "missing" | "unsupported" | "drafted" | "verified" | "reviewed";

export interface VerifyResult {
  /** L0 schema + var refs + every text unit covered. Errors: the draft is unusable. */
  l0: string[];
  /** L1 smoke on a synthetic board: crashes, invariant breaks. Errors. */
  l1: string[];
  /** L2 render-back compared with the printed text. Warnings for review. */
  l2: string[];
  /** L3 properties derived from the text, checked on the L1 runs. Errors. */
  l3: string[];
  /** The script rendered back to English (what a reviewer reads, L5). */
  rendered: string[];
}

/** Printing ids of cards not out in English yet (scripts/asia.ts): stand-ins until the official card arrives. */
export const ASIA_ID = "asia-";

export interface PoolRecord {
  /** TCGdex printing id, e.g. "sv06.5-012". */
  id: string;
  /** Functional id = engine card key, shared by reprints. */
  fid: string;
  data: CardData;
  status: PoolStatus;
  /** Key of a hand-written script in effects/cards.ts that already covers this card. */
  builtin?: string;
  script?: CardScript;
  /** Where the script came from. */
  source?: "llm" | "manual";
  /** LLM verdict: "partial" means part of the text could not be expressed. */
  verdict?: "full" | "partial" | "unsupported";
  /** Primitives the card needs that the DSL lacks → the ranked backlog. */
  missing?: string[];
  note?: string;
  verify?: VerifyResult;
}

export interface SetFile {
  set: { id: string; name: string; releaseDate?: string };
  cards: PoolRecord[];
}

// ------------------------------------------------------------ TCGdex → data

export interface TcgdexCard {
  id: string; localId: string; name: string; category: "Pokemon" | "Trainer" | "Energy";
  rarity?: string; regulationMark?: string;
  hp?: number; types?: EnergyType[]; stage?: string; evolveFrom?: string; suffix?: string;
  abilities?: { name: string; type: string; effect: string }[];
  attacks?: { name: string; cost?: EnergyType[]; damage?: string | number; effect?: string }[];
  weaknesses?: { type: EnergyType; value: string }[];
  resistances?: { type: EnergyType; value: string }[];
  retreat?: number;
  trainerType?: string; energyType?: string; effect?: string;
}

const ENERGY_TYPES: EnergyType[] = ["Grass", "Fire", "Water", "Lightning", "Psychic", "Fighting", "Darkness", "Metal", "Dragon", "Colorless"];

export const slug = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const normDmg = (d: string | number | undefined) => String(d ?? "").replace(/\s/g, "").replace(/x/gi, "×");
const clean = (t: string | undefined) => (t ?? "").replace(/\s+/g, " ").trim();

/** FNV-1a, 32-bit, as 6 hex chars: short, stable, no crypto import (runs anywhere). */
export function hash6(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, "0").slice(0, 6);
}

/** Card data for a TCGdex printing; `key` is the functional id. */
export function fromTcgdex(c: TcgdexCard): CardData {
  const base = { key: "", tcgdexId: c.id, nameEn: c.name, nameId: c.name, regulationMark: c.regulationMark };
  let d: CardData;
  if (c.category === "Pokemon") {
    d = {
      ...base, category: "Pokemon", hp: c.hp ?? 0, types: c.types ?? [],
      stage: (c.stage ?? "Basic") as PokemonData["stage"],
      ...(c.evolveFrom ? { evolveFrom: c.evolveFrom } : {}),
      ...(c.suffix ? { suffix: c.suffix } : {}),
      mega: c.suffix === "ex" && c.name.startsWith("Mega "),
      abilities: (c.abilities ?? []).map((a) => ({ name: a.name, type: a.type, effect: clean(a.effect) })),
      attacks: (c.attacks ?? []).map((a) => ({
        name: a.name, cost: a.cost ?? [], damage: normDmg(a.damage), ...(a.effect ? { effect: clean(a.effect) } : {}),
      })),
      weaknesses: c.weaknesses ?? [], resistances: c.resistances ?? [], retreat: c.retreat ?? 0,
    };
  } else if (c.category === "Trainer") {
    d = {
      ...base, category: "Trainer", trainerType: (c.trainerType ?? "Item") as "Item",
      aceSpec: /ace spec/i.test(c.rarity ?? ""), effect: clean(c.effect),
      // Technical Machines print an attack the holder can use.
      ...(c.attacks?.length ? {
        attacks: c.attacks.map((a) => ({ name: a.name, cost: a.cost ?? [], damage: normDmg(a.damage), ...(a.effect ? { effect: clean(a.effect) } : {}) })),
      } : {}),
    };
  } else {
    // TCGdex says "Normal" for basic and special Energy alike. Basic Energy is
    // "<Type> Energy" (or "Basic <Type> Energy") with no rules text; a Special
    // Energy whose text TCGdex lacks stays Special, with nothing to play yet.
    const basicType = !c.effect ? ENERGY_TYPES.find((t) => new RegExp(`^(Basic )?${t} Energy$`).test(c.name)) : undefined;
    d = {
      ...base, category: "Energy", energyType: basicType ? "Basic" : "Special",
      ...(basicType ? { nameEn: `${basicType} Energy`, provides: basicType } : { effect: clean(c.effect) }),
    };
  }
  d.key = fidOf(d); // from the source as it is, so a repair never changes a card's key
  return repairData(d);
}

/** What these evolve from, for sets TCGdex publishes without it (MA7 / me06 and 30th). By English name. */
const EVOLVES_FROM: Record<string, string> = {
  "Alolan Exeggutor": "Exeggcute", Cherrim: "Cherubi", Vivillon: "Spewpa", Ninetales: "Vulpix", Toxtricity: "Toxel", Azumarill: "Marill",
  Espeon: "Eevee", Umbreon: "Eevee", Jolteon: "Eevee", Chandelure: "Lampent", Cosmoem: "Cosmog", Lunala: "Cosmoem", Solgaleo: "Cosmoem",
  Lucario: "Riolu", Seismitoad: "Palpitoad", Lycanroc: "Rockruff", Nidorina: "Nidoran♀", Nidoqueen: "Nidorina", Zoroark: "Zorua",
  "Hisuian Zoroark": "Hisuian Zorua", Zweilous: "Deino", Hydreigon: "Zweilous", Ferrothorn: "Ferroseed", Gholdengo: "Gimmighoul",
  "Hakamo-o": "Jangmo-o", "Kommo-o": "Hakamo-o", Maushold: "Tandemaus", Masquerain: "Surskit", Cacturne: "Cacnea", Vespiquen: "Combee",
  Floragato: "Sprigatito", Dolliv: "Smoliv", Arboliva: "Dolliv", Arcanine: "Growlithe", Magmortar: "Magmar", Jellicent: "Frillish",
  Electivire: "Electabuzz", Pawmo: "Pawmi", Pawmot: "Pawmo", Kilowattrel: "Wattrel", Hypno: "Drowzee", Sandslash: "Sandshrew",
  Steelix: "Onix", Ariados: "Spinarak", Sharpedo: "Carvanha", Liepard: "Purrloin", Altaria: "Swablu", Fletchinder: "Fletchling",
};

/** The Abilities printed on the Antique Fossils, which TCGdex leaves out: name, effect, then both in Indonesian. */
const FOSSILS: Record<string, [string, string, string, string]> = {
  "Antique Jaw Fossil": ["Intimidating Jaw", "As long as this Pokémon is in the Active Spot, attacks used by your opponent's Active Pokémon do 30 less damage (before applying Weakness and Resistance).",
    "Rahang Intimidasi", "Selama Pokémon ini ada di Arena Bertarung, kerusakan akibat serangan yang digunakan oleh Pokémon Bertarung lawan berkurang sejumlah 30."],
  "Antique Sail Fossil": ["Protective Sail", "Whenever your opponent plays a Supporter card from their hand, prevent all effects of that card done to this Pokémon.",
    "Perlindungan Sirip", "Saat lawan memainkan Supporter dari Kartu Pegangan, Pokémon ini tidak menerima efek dari Supporter tersebut."],
  "Antique Skull Fossil": ["Spiny Skull", "If this Pokémon is in the Active Spot and is damaged by an attack from your opponent's Pokémon (even if this Pokémon is Knocked Out), put 3 damage counters on the Attacking Pokémon.",
    "Duri Tengkorak", "Saat Pokémon ini ada di Arena Bertarung dan menerima kerusakan akibat serangan dari Pokémon lawan, letakkan 3 Token Kerusakan pada Pokémon yang telah menggunakan serangan."],
  "Antique Armor Fossil": ["Protective Armor", "As long as this Pokémon is in the Active Spot, all of your Pokémon take 10 less damage from attacks from your opponent's Pokémon (after applying Weakness and Resistance).",
    "Perlindungan Perisai", "Selama Pokémon ini ada di Arena Bertarung, kerusakan akibat serangan dari Pokémon lawan yang diterima semua Pokémon sendiri berkurang sejumlah 10."],
  "Antique Plume Fossil": ["Plume Protection", "As long as this Pokémon is on your Bench, prevent all damage done to this Pokémon by attacks from your opponent's Pokémon.",
    "Perlindungan Bulu", "Selama Pokémon ini ada di Cadangan, Pokémon ini tidak menerima kerusakan akibat serangan dari Pokémon lawan."],
  "Antique Cover Fossil": ["Protective Cover", "Prevent all effects of attacks used by your opponent's Pokémon done to this Pokémon. (Damage is not an effect.)",
    "Perlindungan Penutup", "Pokémon ini tidak menerima efek akibat serangan yang digunakan oleh Pokémon lawan."],
  "Antique Root Fossil": ["Primal Root", "As long as this Pokémon is in the Active Spot, attacks used by your opponent's Basic Pokémon cost {C} more.",
    // The Indonesian record has only the card text, so this Ability's name and text are ours.
    "Akar Purba", "Selama Pokémon ini ada di Arena Bertarung, Energi yang dibutuhkan untuk menggunakan serangan Pokémon Basic lawan bertambah 1 {Bening}."],
};

const SYMBOL_OF: Record<string, string> = {
  Grass: "G", Fire: "R", Water: "W", Lightning: "L", Psychic: "P", Fighting: "F", Darkness: "D", Metal: "M", Dragon: "N", Colorless: "C",
};
/** Energy symbols some sets have as HTML: `<span class="energy-symbol Fire" …>Fire</span>` → {R}. */
const plainSymbols = (t: string) => t.replace(/<span class="energy-symbol (\w+)"[^>]*>[^<]*<\/span>/g, (all, t: string) => (SYMBOL_OF[t] ? `{${SYMBOL_OF[t]}}` : all));

/**
 * Fix what the source gets wrong, in place: "EX" for "ex" (the rules only know "ex": Prize cards, Rule Box),
 * the missing "evolves from", and HTML in rules text.
 */
export function repairData<T extends CardData>(d: T): T {
  if (d.category === "Pokemon") {
    if (d.suffix === "EX" && d.nameEn.endsWith(" ex")) d.suffix = "ex";
    d.mega = d.suffix === "ex" && d.nameEn.startsWith("Mega ");
    if (d.stage !== "Basic" && !d.evolveFrom && EVOLVES_FROM[d.nameEn]) d.evolveFrom = EVOLVES_FROM[d.nameEn];
    if (d.nameEn === "Talonflame ex") d.evolveFrom = "Fletchinder"; // TCGdex says Fletchling, its Basic
    for (const x of [...d.attacks, ...d.abilities]) if (x.effect) x.effect = plainSymbols(x.effect);
  } else if (d.effect) d.effect = plainSymbols(d.effect);
  if (d.category === "Trainer" && FOSSILS[d.nameEn]) {
    const [name, effect, nameId, effectId] = FOSSILS[d.nameEn];
    d.fossil = { hp: 60, abilities: [{ name, type: "Ability", effect, nameId, effectId }] };
  }
  return d;
}

/** Everything that makes two printings play the same, minus ids/art. */
function rulesFingerprint(d: CardData): unknown {
  if (d.category === "Pokemon") {
    return [d.hp, d.types, d.stage, d.evolveFrom ?? "", d.suffix ?? "", d.retreat, d.weaknesses, d.resistances,
      d.abilities.map((a) => [a.name, a.type, a.effect]), d.attacks.map((a) => [a.name, a.cost, a.damage, a.effect ?? ""])];
  }
  if (d.category === "Trainer") return [d.trainerType, d.aceSpec, d.effect];
  return [d.energyType, d.provides ?? "", d.effect ?? ""];
}

/** Functional id: "fire-energy" for basic Energy, else "<name>-<hash6>". */
export function fidOf(d: CardData): string {
  if (d.category === "Energy" && d.energyType === "Basic") return slug(d.nameEn);
  // Whitespace-insensitive, so text from build-decks and from ingest agree.
  const text = JSON.stringify(rulesFingerprint(d), (_, v) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : v));
  return `${slug(d.nameEn)}-${hash6(text)}`;
}

// ------------------------------------------------------------ text units

/**
 * The pieces of printed text that need a script (plan §4): each Ability, each
 * attack with effect text or a +/× damage, the Trainer / Tool / Stadium text,
 * and a Special Energy's text. Labels match what coverage reports.
 */
export function textUnits(c: CardData): { label: string; covered: (sc: CardScript | undefined) => boolean }[] {
  const out: { label: string; covered: (sc: CardScript | undefined) => boolean }[] = [];
  if (c.category === "Pokemon") {
    for (const a of c.abilities) out.push({ label: `ability ${a.name}`, covered: (sc) => !!sc?.abilities?.some((d) => d.name === a.name) });
    c.attacks.forEach((a, i) => {
      if (!a.effect && !/[+×]$/.test(a.damage)) return;
      out.push({ label: `attack ${a.name}`, covered: (sc) => !!sc?.attacks?.[i] });
    });
  } else if (c.category === "Trainer") {
    const t = c.trainerType;
    // Playing a fossil is the rules' business; its Ability is the card's.
    if (c.fossil) return c.fossil.abilities.map((a) => ({ label: `ability ${a.name}`, covered: (sc) => !!sc?.abilities?.some((d) => d.name === a.name) }));
    out.push({
      label: `${t} text`,
      covered: (sc) => (t === "Tool" ? !!sc?.tool : t === "Stadium" ? !!sc?.stadium : !!sc?.trainer),
    });
    (c.attacks ?? []).forEach((a, i) => {
      if (!a.effect && !/[+×]$/.test(a.damage)) return;
      out.push({ label: `tool attack ${a.name}`, covered: (sc) => !!sc?.tool?.attacks?.[i] });
    });
  } else if (c.energyType === "Special") {
    out.push({ label: "energy text", covered: (sc) => !!sc?.energy });
  }
  return out;
}

/**
 * False when the source (TCGdex) has no rules text for a card that must have
 * some (new sets arrive with Trainer text missing). Such cards can't be drafted
 * until a re-ingest brings the text.
 */
export const hasSourceText = (c: CardData) =>
  c.category === "Trainer" ? !!c.effect.trim()
    : c.category === "Pokemon" ? c.attacks.length + c.abilities.length > 0
    : c.energyType === "Basic" || !!c.effect?.trim();

/** Text units the script leaves out. */
export const uncoveredUnits = (c: CardData, sc: CardScript | undefined) =>
  textUnits(c).filter((u) => !u.covered(sc)).map((u) => u.label);

const tagText = (c: CardData) => (c.tags?.length ? ` [${c.tags.join(", ")}]` : "");

/** The printed text a drafter / reviewer reads, one line per unit. */
export function cardText(c: CardData): string[] {
  if (c.category === "Pokemon") {
    const head = `${c.nameEn} — ${c.stage}${c.evolveFrom ? ` (evolves from ${c.evolveFrom})` : ""}${c.suffix ? ` ${c.suffix}` : ""}${tagText(c)}, ${c.hp} HP, ${c.types.join("/")}`;
    return [
      head,
      ...c.abilities.map((a) => `[${a.type}] ${a.name}: ${a.effect}`),
      ...c.attacks.map((a, i) => `[attack ${i}] ${a.name} {${a.cost.map((t) => t[0]).join("")}} ${a.damage}${a.effect ? `: ${a.effect}` : ""}`),
      `weakness ${c.weaknesses.map((w) => `${w.type}${w.value}`).join(",") || "-"}; resistance ${c.resistances.map((w) => `${w.type}${w.value}`).join(",") || "-"}; retreat ${c.retreat}`,
    ];
  }
  if (c.category === "Trainer") {
    return [
      `${c.nameEn} — ${c.trainerType}${c.aceSpec ? " (ACE SPEC)" : ""}${tagText(c)}`, c.effect,
      ...(c.attacks ?? []).map((a, i) => `[tool attack ${i}] ${a.name} {${a.cost.map((t) => t[0]).join("")}} ${a.damage}${a.effect ? `: ${a.effect}` : ""}`),
    ];
  }
  return [`${c.nameEn} — ${c.energyType} Energy`, ...(c.effect ? [c.effect] : [])];
}

// ------------------------------------------------------------ the pool

/** Pool status for a record from its parts (verification decides drafted vs verified). */
export function statusOf(r: PoolRecord): PoolStatus {
  if (!hasSourceText(r.data)) return "missing"; // the source lacks the text: nothing to judge
  if (!textUnits(r.data).length) return "vanilla";
  if (r.builtin) return "reviewed";
  if (r.status === "reviewed" && r.script) return "reviewed";
  if (!r.script) return r.verdict ? "unsupported" : "missing"; // drafted, but nothing expressible
  const v = r.verify;
  const clean = v && !v.l0.length && !v.l1.length && !v.l3.length && !uncoveredUnits(r.data, r.script).length;
  return clean && r.verdict === "full" ? "verified" : "drafted";
}

/**
 * One entry per fid across all sets: the record holding a script (or the first
 * printing). Reprints in later sets don't need drafting again.
 */
export function canonical(sets: SetFile[]): Map<string, PoolRecord> {
  const out = new Map<string, PoolRecord>();
  for (const f of sets) {
    for (const r of f.cards) {
      const have = out.get(r.fid);
      if (!have || (!have.script && !have.builtin && (r.script || r.builtin))) out.set(r.fid, r);
    }
  }
  return out;
}

/** Regulation marks still legal in Standard (H/I/J, 2026). */
export const STANDARD_MARKS = ["H", "I", "J"];
