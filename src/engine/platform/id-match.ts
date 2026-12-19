/**
 * Indonesian printings → pool cards (C5b). The card pack holds only cards
 * printed in Indonesia, shown with their Indonesian name, text and image;
 * their rules still come from the pool card (fid) with the same mechanics.
 *
 * Pokémon match by mechanics: HP, types, abilities, and every attack's cost
 * and damage, plus the name (Indonesian Pokémon names are the English ones,
 * owners written "Cramorant <Hop>" for "Hop's Cramorant"). Trainers and
 * Energy have translated names, so they go through a dictionary
 * (cards/id/names.json: Indonesian name → English name).
 */

import type { CardData, EnergyType, PokemonData } from "@/data/card-data";
import { ASIA_ID, statusOf, type PoolRecord } from "./pool";

export interface IdSkill { name: string; ability: boolean; cost: EnergyType[]; damage: string; effect: string }
/** One Indonesian printing, as scripts/id-cards.ts stores it in cards/id/<product>.json. */
export interface IdCard {
  id: number;
  product: string;
  name: string;
  kind: string;
  hp?: number;
  types: EnergyType[];
  skills: IdSkill[];
  weakness: { type: EnergyType; value: string }[];
  resistance: { type: EnergyType; value: string }[];
  retreat?: number;
  mark: string;
  collector: string;
  image: string;
}

/** Zero-width characters some source names carry ("Beri Payapa\u200c"). */
export const cleanName = (s: string) => s.replace(/[\u200b-\u200d\ufeff]/g, "").trim();

/** Rule boxes the official site lists like attacks (no cost, no damage). */
const RULE_BOXES = new Set(["Terastal"]);

/**
 * A printing's abilities and attacks, cleaned: zero-width characters gone,
 * "[Ability] X" read as an Ability, rule boxes dropped.
 */
export function skillsOf(c: IdCard): IdSkill[] {
  return c.skills.flatMap((s) => {
    const raw = cleanName(s.name);
    const ability = s.ability || raw.startsWith("[Ability]");
    const name = raw.replace(/^\[Ability\]\s*/, "");
    if (!ability && !s.cost.length && !s.damage && RULE_BOXES.has(name)) return [];
    if (!name && !s.cost.length && !s.damage && !s.effect.trim()) return []; // an empty row on the site
    return [{ ...s, name, ability }];
  });
}

/** A printing's identity across files: product + collector number. */
export const printingOf = (c: IdCard) => `${c.product} ${c.collector}`;

const normDmg = (d: string) => d.replace(/\s/g, "").replace(/x/gi, "×");
const costKey = (cost: EnergyType[]) => [...cost].sort().join(",");

/** Trainer names that differ in Indonesian (the rest — N, Lillie, Steven, Hop, Marnie — don't). */
const OWNER: Record<string, string> = { Mistika: "Iono", "Tim Roket": "Team Rocket", Dafin: "Larry", Arvin: "Arven" };

/** Forms written the same way as an owner: "Urshifu <Serangan Tunggal>" is "Single Strike Urshifu". */
const FORM: Record<string, string> = { "Serangan Tunggal": "Single Strike", "Serangan Beruntun": "Rapid Strike" };

/** "Cramorant <Hop>" → "Hop's Cramorant"; "Bellibolt <Mistika> ex" → "Iono's Bellibolt ex". */
export function enPokemonName(idName: string): string {
  const owner = idName.match(/^(.*?)\s*<([^>]+)>\s*(.*)$/);
  const who = owner && (FORM[owner[2]] ?? `${OWNER[owner[2]] ?? owner[2]}'s`);
  const base = owner ? `${who} ${owner[1]}${owner[3] ? ` ${owner[3]}` : ""}` : idName;
  return base.replace(/\s+/g, " ").trim();
}
const nameKey = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** Mechanics of a Pokémon, the same for an Indonesian printing and its pool card. */
function pokemonMechanics(hp: number, types: EnergyType[], abilities: number, attacks: { cost: EnergyType[]; damage: string }[]): string {
  return JSON.stringify([hp, [...types].sort(), abilities, attacks.map((a) => [costKey(a.cost), normDmg(a.damage)])]);
}

/**
 * One key for every printing of "the same card" under the rules: the same English name and, for a
 * Pokémon, the same mechanics. Reprints with new wording get their own fid but share this key, so an
 * English list's "Meganium MEG 10" finds the Indonesian printing matched to its reprint.
 */
export function sameCardKey(d: CardData): string {
  const name = nameKey(d.nameEn);
  if (d.category === "Pokemon") return `${name}|${pokemonMechanics(d.hp, d.types, d.abilities.length, d.attacks)}`;
  return `${name}|${d.category}|${d.category === "Trainer" ? d.trainerType : ""}`;
}

const TRAINER_TYPE: Record<string, string> = { Item: "Item", Supporter: "Supporter", Stadium: "Stadium", "Pokémon Tool": "Tool" };

/** The official English cards among these; a stand-in (scripts/asia.ts) only when there's none. */
const official = (rs: PoolRecord[]) => {
  const real = rs.filter((r) => !r.id.startsWith(ASIA_ID));
  return real.length ? real : rs;
};

export interface IdMatch { fid?: string; why?: string }

/**
 * Reprints whose English wording changed get their own fid, but they are the
 * same card: take the official decks' own card, then the most usable one
 * (reviewed > verified > vanilla > the rest), then the first by fid so the
 * choice is stable.
 */
const RANK = ["reviewed", "verified", "vanilla", "drafted", "unsupported", "missing"];
function best(cands: PoolRecord[]): string | undefined {
  return [...cands].sort((a, b) =>
    Number(!!b.builtin) - Number(!!a.builtin) // the official decks' own card first
    || RANK.indexOf(statusOf(a)) - RANK.indexOf(statusOf(b)) || a.fid.localeCompare(b.fid))[0]?.fid;
}
/** Every candidate is the same card under one English name (a reprint with new wording). */
const oneCard = (cands: PoolRecord[]) => new Set(cands.map((r) => r.data.nameEn)).size === 1;

/** The numbers in some rules text, in order ("Heal 20 damage" → "20"), tags and Energy symbols aside. */
const skillDigits = (texts: string[]) => texts.map((t) => (t.replace(/<[^>]*>/g, "").match(/\d+/g) ?? []).join(",")).join("|");
/** A Pokémon's skill names in order: a reprint keeps them, a different card with the same numbers doesn't. */
const skillNames = (d: CardData) => (d.category === "Pokemon" ? [...d.abilities.map((a) => a.name), ...d.attacks.map((a) => a.name)] : []);
const idSkillNames = (c: IdCard) => { const s = skillsOf(c); return [...s.filter((x) => x.ability), ...s.filter((x) => !x.ability)].map((x) => nameKey(x.name)); };

/**
 * Index pool records (canonical, one per fid) for matching.
 * Returns a function from an Indonesian printing to its fid, or the reason
 * there is none.
 *
 * Two pool cards can share a name and every number yet be different cards (Pikachu's Thunder Shock and
 * Spark: both LC, 20). Given every Indonesian printing, the matcher first learns how each English attack and
 * Ability name is translated, from the printings only one card fits, then uses that to tell such cards apart.
 */
export function idMatcher(records: Iterable<PoolRecord>, names: Record<string, string>, printings?: Iterable<IdCard>): (c: IdCard) => IdMatch {
  const pokemon = new Map<string, PoolRecord[]>();
  const byName = new Map<string, PoolRecord[]>();
  for (const r of records) {
    const d = r.data;
    const push = <K>(m: Map<K, PoolRecord[]>, k: K) => m.set(k, [...(m.get(k) ?? []), r]);
    if (d.category === "Pokemon") push(pokemon, pokemonMechanics(d.hp, d.types, d.abilities.length, d.attacks));
    push(byName, nameKey(d.nameEn));
  }
  /** English skill name → its Indonesian names, learned from unambiguous printings. */
  const vocab = new Map<string, Set<string>>();
  // Two pool cards are one card when their skills have the same names (a reprint with new wording) or the same
  // text (Psyduck's vanilla Ram / Collision); a different name and text is a different card (Thunder Shock / Spark).
  const named = (r: PoolRecord) => skillNames(r.data).join("|");
  const texts = (r: PoolRecord) => (r.data.category === "Pokemon" ? [...r.data.abilities, ...r.data.attacks].map((x) => (x.effect ?? "").replace(/\s+/g, " ").trim()).join("|") : "");
  const oneSkillSet = (rs: PoolRecord[]) => rs.every((r) => named(r) === named(rs[0]) || texts(r) === texts(rs[0]));
  const candidates = (c: IdCard): PoolRecord[] => {
    const skills = skillsOf(c);
    const attacks = skills.filter((s) => !s.ability);
    const cands = pokemon.get(pokemonMechanics(c.hp!, c.types, skills.length - attacks.length, attacks)) ?? [];
    const en = nameKey(enPokemonName(c.name));
    return official(cands.filter((r) => nameKey(r.data.nameEn) === en));
  };
  for (const c of printings ?? []) {
    if (c.hp === undefined) continue;
    const named = candidates(c);
    if (!named.length || !oneSkillSet(named)) continue;
    const ids = idSkillNames(c);
    skillNames(named[0].data).forEach((n, i) => ids[i] && vocab.set(n, (vocab.get(n) ?? new Set()).add(ids[i])));
  }
  /** Same name and numbers but different skills: keep the cards whose skill names translate to the printing's. */
  const bySkills = (pick: PoolRecord[], c: IdCard): PoolRecord[] => {
    if (oneSkillSet(pick)) return pick;
    const ids = idSkillNames(c);
    const fits = pick.filter((r) => skillNames(r.data).every((n, i) => vocab.get(n)?.has(ids[i])));
    if (fits.length) return fits;
    // Otherwise by elimination: drop the cards with a skill whose known translations aren't the printing's.
    const left = pick.filter((r) => skillNames(r.data).every((n, i) => !vocab.has(n) || vocab.get(n)!.has(ids[i])));
    if (left.length === 1) return left;
    // Last, the numbers in the skills' text, which don't need translating (Peer At has none, Store Up's "up to 2").
    const want = skillDigits(skillsOf(c).map((x) => x.effect));
    const same = (left.length ? left : pick).filter((r) => r.data.category === "Pokemon"
      && skillDigits([...r.data.abilities, ...r.data.attacks].map((x) => x.effect ?? "")) === want);
    return same.length ? same : left.length ? left : pick; // nothing tells them apart: left ambiguous below
  };

  return (c) => {
    if (c.hp !== undefined) {
      const skills = skillsOf(c);
      const attacks = skills.filter((s) => !s.ability);
      const cands = pokemon.get(pokemonMechanics(c.hp, c.types, skills.length - attacks.length, attacks)) ?? [];
      const en = nameKey(enPokemonName(c.name));
      const named = official(cands.filter((r) => nameKey(r.data.nameEn) === en));
      // A translated form name ("Ogerpon Topeng Teal ex" = "Teal Mask Ogerpon ex") still names the species;
      // same mechanics under an unrelated name (Xatu vs Brambleghast) is a coincidence, not a match.
      const words = new Set(c.name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 4));
      // An owner is part of the card ("Cynthia's Gible" ≠ "Gible"): only an owned Indonesian name may match one.
      const owned = /<[^>]+>/.test(c.name);
      const species = cands.filter((r) => /'s /.test(r.data.nameEn) === owned
        && r.data.nameEn.toLowerCase().split(/[^\p{L}\p{N}]+/u).some((w) => words.has(w)));
      const pick = bySkills(named.length ? named : species, c);
      if (!pick.length) return { why: cands.length ? `same mechanics, other name: ${cands[0].data.nameEn}` : "no pool card with these mechanics" };
      if (!oneCard(pick) || !oneSkillSet(pick)) return { why: `ambiguous: ${[...new Set(pick.map((r) => r.fid))].join(", ")}` };
      return { fid: best(pick), ...(named.length ? {} : { why: `name differs: ${pick[0].data.nameEn}` }) };
    }
    if (c.kind === "Energi Dasar") {
      const type = c.name.match(/\{([^}]+)\}/)?.[1] ?? c.name.split(/\s+/).pop() ?? "";
      const en = BASIC_ENERGY[type];
      const r = en && byName.get(nameKey(en))?.find((x) => x.data.category === "Energy" && x.data.energyType === "Basic");
      return r ? { fid: r.fid } : { why: `basic Energy "${type}" not in the pool` };
    }
    const en = names[cleanName(c.name)];
    if (!en) return { why: "no English name in cards/id/names.json" };
    const want = TRAINER_TYPE[c.kind];
    const energy = c.kind.startsWith("Energi") || (!c.kind && c.name.startsWith("Energi"));
    const cands = official((byName.get(nameKey(en)) ?? []).filter((r) =>
      energy ? r.data.category === "Energy" : r.data.category === "Trainer" && (!want || r.data.trainerType === want)));
    return cands.length ? { fid: best(cands) } : { why: `"${en}" (${c.kind}) not in the pool` };
  };
}

/** Indonesian type names in basic Energy card names ("Energi Dasar {Kegelapan}"). */
const BASIC_ENERGY: Record<string, string> = {
  Rumput: "Grass Energy", Daun: "Grass Energy", Api: "Fire Energy", Air: "Water Energy", Listrik: "Lightning Energy", Psikis: "Psychic Energy",
  Petarung: "Fighting Energy", Kegelapan: "Darkness Energy", Logam: "Metal Energy",
  Grass: "Grass Energy", Fire: "Fire Energy", Water: "Water Energy", Lightning: "Lightning Energy", Psychic: "Psychic Energy",
  Fighting: "Fighting Energy", Darkness: "Darkness Energy", Metal: "Metal Energy",
};

/**
 * A Pokémon's Weakness, Resistance and Retreat cost as printed on its Indonesian card. The English
 * source leaves them out for some sets (White Flare / Black Bolt, some promos), and a card with no
 * Weakness would take normal damage from the type it's weak to.
 */
export function idStats(c: IdCard): Pick<PokemonData, "weaknesses" | "resistances"> & { retreat?: number } {
  return {
    weaknesses: c.weakness.map((w) => ({ type: w.type, value: w.value })),
    resistances: c.resistance.map((r) => ({ type: r.type, value: r.value })),
    ...(c.retreat !== undefined ? { retreat: c.retreat } : {}),
  };
}

/**
 * The pool card's data with the Indonesian printing's words: name, and
 * attack/ability names and text by position (the mechanics already match),
 * plus its printed Weakness, Resistance and Retreat cost (idStats).
 */
export function withIdText(d: CardData, c: IdCard): CardData {
  const nameId = cleanName(c.name);
  if (d.category === "Pokemon") {
    const abil = skillsOf(c).filter((s) => s.ability);
    const atk = skillsOf(c).filter((s) => !s.ability);
    return {
      ...d, nameId, ...idStats(c),
      abilities: d.abilities.map((a, i) => (abil[i] ? { ...a, nameId: abil[i].name, effectId: abil[i].effect } : a)),
      attacks: d.attacks.map((a, i) => (atk[i] ? { ...a, nameId: atk[i].name, ...(atk[i].effect ? { effectId: atk[i].effect } : {}) } : a)),
    };
  }
  const effectId = c.skills.map((s) => s.effect).filter(Boolean).join("\n");
  return { ...d, nameId, ...(effectId ? { effectId } : {}) };
}
