/**
 * Official Indonesian card text for build-decks.ts.
 *
 * Each Deck Taktik is its own product on asia.pokemon-card.com/id, listed at
 * card-search/list/?expansionCodes=<code> in deck-page order. Every card's
 * detail page carries the printed ID text: attacks/abilities as
 * `.skill` blocks (abilities are named "[Ability] <name>"), Trainer/Energy
 * rules as a single unnamed `.skill`. We match a product card to a decklist
 * entry by collector number ("012/023" ↔ no "012"; basic energy uses a type
 * code such as "FIR"), then copy text onto the TCGdex-derived CardData by
 * order, checking HP, attack count and damage so a mismatch fails the build.
 */

import type { CardData, EnergyType } from "../src/data/card-data";
import type { DecklistEntry } from "../src/data/decklists";

const SITE = "https://asia.pokemon-card.com";

export interface IdSkill {
  name: string;
  ability: boolean;
  damage: string;
  effect: string;
}

export interface IdDetail {
  url: string;
  name: string;
  hp?: number;
  /** "012/023", or a basic-energy type code like "FIR". */
  collector: string;
  skills: IdSkill[];
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (s: string) =>
  s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) =>
    e[0] === "#"
      ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1)))
      : (ENTITIES[e.toLowerCase()] ?? m));

/** Strip tags, decode entities, drop zero-width chars; keep line breaks, collapse other whitespace. */
export const cleanText = (html: string) =>
  decode(html.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]*>/g, ""))
    .replace(/[​-‍﻿]/g, "")
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");

const one = (html: string, re: RegExp) => html.match(re)?.[1];

export function parseIdDetail(html: string, url: string): IdDetail {
  const header = one(html, /<h1 class="pageHeader cardDetail">([\s\S]*?)<\/h1>/) ?? "";
  const name = cleanText(header.replace(/<span class="evolveMarker">[\s\S]*?<\/span>/, ""));
  const hp = one(html, /<span class="number">\s*(\d+)\s*<\/span>/);
  const collector = cleanText(one(html, /<span class="collectorNumber">([\s\S]*?)<\/span>/) ?? "");
  const skills: IdSkill[] = [];
  for (const m of html.matchAll(/<div class="skill">([\s\S]*?)<\/div>/g)) {
    const raw = cleanText(one(m[1], /<span class="skillName">([\s\S]*?)<\/span>/) ?? "");
    const ability = raw.startsWith("[Ability]");
    skills.push({
      name: ability ? raw.replace(/^\[Ability\]\s*/, "") : raw,
      ability,
      damage: cleanText(one(m[1], /<span class="skillDamage">([\s\S]*?)<\/span>/) ?? "").replace(/\s/g, ""),
      effect: cleanText(one(m[1], /<p class="skillEffect">([\s\S]*?)<\/p>/) ?? ""),
    });
  }
  return { url, name, hp: hp ? Number(hp) : undefined, collector, skills };
}

/** All cards of one product, following pagination. */
export async function loadIdProduct(
  code: string,
  fetchText: (url: string) => Promise<string>,
): Promise<IdDetail[]> {
  const listUrl = (page: number) => `${SITE}/id/card-search/list/?expansionCodes=${code}${page > 1 ? `&pageNo=${page}` : ""}`;
  const first = await fetchText(listUrl(1));
  const pages = Math.max(1, ...[...first.matchAll(/pageNo=(\d+)/g)].map((m) => Number(m[1])));
  const htmls = [first];
  for (let p = 2; p <= pages; p++) htmls.push(await fetchText(listUrl(p)));
  const links = [...new Set(htmls.flatMap((h) => [...h.matchAll(/\/id\/card-search\/detail\/\d+\//g)].map((m) => m[0])))];
  const out: IdDetail[] = [];
  for (const link of links) out.push(parseIdDetail(await fetchText(SITE + link), SITE + link)); // sequential: be polite
  return out;
}

const BASIC_ENERGY_CODE: Partial<Record<EnergyType, string>> = {
  Grass: "GRA", Fire: "FIR", Water: "WAT", Lightning: "LIG", Psychic: "PSY",
  Fighting: "FIG", Darkness: "DAR", Metal: "MET",
};

/** Loose name key: ignores "(Corvin)", punctuation like "<Lillie>", case; `{X}` symbols kept or dropped. */
const nameKeys = (s: string) => {
  const k = (t: string) => t.replace(/\([^)]*\)/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  return new Set([k(s), k(s.replace(/\{[^}]*\}/g, ""))]);
};
const sameName = (a: string, b: string) => [...nameKeys(a)].some((k) => nameKeys(b).has(k));

export function findIdDetail(details: IdDetail[], e: DecklistEntry, card: CardData): IdDetail | undefined {
  if (card.category === "Energy" && card.energyType === "Basic") {
    const code = card.provides && BASIC_ENERGY_CODE[card.provides];
    return details.find((d) => d.collector === code);
  }
  return details.find((d) => d.collector.split("/")[0] === e.no);
}

const normDmg = (d: string) => d.replace(/\s/g, "").replace(/x/gi, "×");

/** Copies ID text onto `card` in place; returns problems (empty = ok). */
export function applyIdText(card: CardData, d: IdDetail): string[] {
  const where = `${card.key} ← ${d.url}`;
  const problems: string[] = [];
  // Basic energy is matched by type code; its page names the type as a symbol ("Energi Dasar {Psychic}").
  const basicEnergy = card.category === "Energy" && card.energyType === "Basic";
  if (!basicEnergy && !sameName(d.name, card.nameId)) problems.push(`${where}: ID name "${d.name}" ≠ "${card.nameId}"`);

  if (card.category === "Pokemon") {
    if (d.hp !== card.hp) problems.push(`${where}: HP ${d.hp} ≠ ${card.hp}`);
    const abil = d.skills.filter((s) => s.ability);
    const atk = d.skills.filter((s) => !s.ability);
    if (abil.length !== card.abilities.length) problems.push(`${where}: ${abil.length} ID abilities ≠ ${card.abilities.length}`);
    if (atk.length !== card.attacks.length) problems.push(`${where}: ${atk.length} ID attacks ≠ ${card.attacks.length}`);
    atk.forEach((s, i) => {
      const a = card.attacks[i];
      if (a && normDmg(s.damage) !== a.damage) problems.push(`${where}: attack ${i} damage "${s.damage}" ≠ "${a.damage}"`);
    });
    if (problems.length) return problems;
    abil.forEach((s, i) => Object.assign(card.abilities[i], { nameId: s.name, effectId: s.effect }));
    atk.forEach((s, i) => Object.assign(card.attacks[i], { nameId: s.name, ...(s.effect ? { effectId: s.effect } : {}) }));
    return [];
  }

  const effect = d.skills.map((s) => s.effect).filter(Boolean).join("\n");
  if (Boolean(effect) !== Boolean(card.effect)) problems.push(`${where}: ID effect present=${!!effect}, EN present=${!!card.effect}`);
  if (problems.length) return problems;
  if (effect) card.effectId = effect;
  return [];
}
