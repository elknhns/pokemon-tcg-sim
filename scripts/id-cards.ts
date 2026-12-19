/**
 * Indonesian printings (C5b): every card of the Standard-era Indonesian
 * products on asia.pokemon-card.com/id, parsed from the official card-search
 * detail pages into cards/id/<product>.json.
 *
 *   npm run id-cards -- crawl [code…]   fetch + parse (cached in .cache/id-cards)
 *   npm run id-cards -- crawl SV5s SV6s  TCGdex products only (see TCGDEX_PRODUCTS)
 *
 * These files say which cards exist in Indonesia and carry their printed
 * Indonesian name, text and image. Mechanics still come from the pool
 * (cards/<set>.json), matched in scripts/pool.ts.
 */

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { EnergyType } from "../src/data/card-data";
import { readdir } from "node:fs/promises";
import { idMatcher, printingOf, type IdCard as MatchCard } from "../src/engine/platform/id-match";
import { canonical, type SetFile } from "../src/engine/platform/pool";
import { cleanText } from "./id-text";

const ROOT = path.resolve(__dirname, "..");
const SITE = "https://asia.pokemon-card.com";
const CACHE = path.join(ROOT, ".cache/id-cards");
export const ID_DIR = path.join(ROOT, "cards/id");

/**
 * Standard-era Indonesian products (regulation mark H on). Those TCGdex
 * already carries in Indonesian come from its API (structured, and no load
 * on the official site); the rest are crawled from the official site, one
 * page at a time. Tactic/starter boxes that only reprint booster cards
 * (SVT*, SVI, SVK, SVM) are left out.
 */
export const TCGDEX_PRODUCTS = ["SVHK", "SVHM", "SV7s", "SV8s", "SV8a", "SV9s"];
/** SV5s and SV6s are on TCGdex in Indonesian too, but without images: crawled instead. */
export const SITE_PRODUCTS = [
  "SV5s", "SV6s", "SV10s", "SV11s",
  "MA1", "MA2", "MA3", "MAAF", "MAAL", "MA4", "MA5", "MATH", "MATS", "MATK", "MATL", "MA6", "MA7", "M-P",
];
/** Release order, oldest first: the pack shows a card's printing from the newest product. */
export const PRODUCT_ORDER = [
  "SV5s", "SVHK", "SVHM", "SV6s", "SV7s", "SV8s", "SV8a", "SV9s", "SV10s", "SV11s",
  "M-P", "MA1", "MA2", "MA3", "MAAF", "MAAL", "MA4", "MA5", "MATH", "MATS", "MATK", "MATL", "MA6", "MA7",
];
const TCGDEX_ID = "https://api.tcgdex.net/v2/id";

export interface IdSkillFull { name: string; ability: boolean; cost: EnergyType[]; damage: string; effect: string }
export interface IdCard {
  /** Detail page id on the official site (stable per printing). */
  id: number;
  product: string;
  name: string;
  /** Stage marker for Pokémon ("basic", "Stage 1", "Stage 2", …); the section header for Trainers/Energy ("Item", "Supporter", …). */
  kind: string;
  hp?: number;
  types: EnergyType[];
  skills: IdSkillFull[];
  weakness: { type: EnergyType; value: string }[];
  resistance: { type: EnergyType; value: string }[];
  retreat?: number;
  mark: string;
  collector: string;
  image: string;
}
export interface IdProductFile { code: string; cards: IdCard[] }

// ---------- network: cached, retried, low concurrency ----------

let lastSiteFetch = 0;
/** Gap between uncached requests to the official site: it blocks bursts (HTTP 403). */
const SITE_GAP_MS = 1500;

async function fetchText(url: string): Promise<string> {
  const file = path.join(CACHE, createHash("sha1").update(url).digest("hex"));
  try {
    return await readFile(file, "utf8");
  } catch {}
  if (url.startsWith(SITE)) {
    const wait = lastSiteFetch + SITE_GAP_MS - Date.now();
    lastSiteFetch = Date.now() + Math.max(0, wait);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  }
  let lastErr: unknown;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(url);
      if (res.status === 403) throw Object.assign(new Error(`HTTP 403 (blocked) ${url}`), { fatal: true });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
      const text = await res.text();
      await mkdir(CACHE, { recursive: true });
      await writeFile(file, text);
      return text;
    } catch (e) {
      if ((e as { fatal?: boolean }).fatal) throw e; // blocked: stop, don't retry into it
      lastErr = e;
      await new Promise((r) => setTimeout(r, 800 * 2 ** attempt));
    }
  }
  throw lastErr;
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: limit }, async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx]);
    }
  }));
  return out;
}

// ---------- parsing ----------

const one = (html: string, re: RegExp) => html.match(re)?.[1];
const ENERGY_IMG = /various_images\/energy\/(\w+)\.png/g;
const energies = (html: string) => [...html.matchAll(ENERGY_IMG)].map((m) => m[1] as EnergyType);

export function parseDetail(html: string, id: number, product: string): IdCard {
  const header = one(html, /<h1 class="pageHeader cardDetail">([\s\S]*?)<\/h1>/) ?? "";
  const marker = cleanText(one(header, /<span class="evolveMarker">([\s\S]*?)<\/span>/) ?? "");
  const name = cleanText(header.replace(/<span class="evolveMarker">[\s\S]*?<\/span>/, ""));
  const hp = one(html, /<span class="number">\s*(\d+)\s*<\/span>/);
  const main = one(html, /<p class="mainInfomation">([\s\S]*?)<\/p>/) ?? "";
  const info = one(html, /<section class="cardInformationColumn">([\s\S]*?)<\/section>/) ?? "";
  const section = cleanText(one(info, /<h3 class="commonHeader">([\s\S]*?)<\/h3>/) ?? "");
  const skills: IdSkillFull[] = [];
  for (const m of info.matchAll(/<div class="skill">([\s\S]*?)<\/div>/g)) {
    const raw = cleanText(one(m[1], /<span class="skillName">([\s\S]*?)<\/span>/) ?? "");
    const ability = raw.startsWith("[Ability]");
    skills.push({
      name: ability ? raw.replace(/^\[Ability\]\s*/, "") : raw,
      ability,
      cost: energies(one(m[1], /<span class="skillCost">([\s\S]*?)<\/span>/) ?? ""),
      damage: cleanText(one(m[1], /<span class="skillDamage">([\s\S]*?)<\/span>/) ?? "").replace(/\s/g, ""),
      effect: cleanText(one(m[1], /<p class="skillEffect">([\s\S]*?)<\/p>/) ?? ""),
    });
  }
  const cell = (cls: string) => one(html, new RegExp(`<td class="${cls}">([\\s\\S]*?)<\\/td>`)) ?? "";
  const typed = (h: string) => {
    const types = energies(h);
    const value = cleanText(h).replace(/^-+$/, "");
    return types.map((type) => ({ type, value }));
  };
  const escape = cell("escape");
  return {
    id, product, name,
    kind: hp ? marker : section,
    ...(hp ? { hp: Number(hp) } : {}),
    types: energies(main),
    skills,
    weakness: typed(cell("weakpoint")),
    resistance: typed(cell("resist")),
    ...(hp ? { retreat: energies(escape).length } : {}),
    mark: cleanText(one(html, /<span class="alpha">([\s\S]*?)<\/span>/) ?? ""),
    collector: cleanText(one(html, /<span class="collectorNumber">([\s\S]*?)<\/span>/) ?? ""),
    image: one(html, /<div class="cardImage">\s*<img src="([^"]+)"/) ?? "",
  };
}

// ---------- TCGdex (Indonesian) ----------

interface TcgdexIdCard {
  id: string; localId: string; name: string; category: string; image?: string; hp?: number; types?: EnergyType[];
  stage?: string; abilities?: { name: string; effect: string }[];
  attacks?: { name: string; cost?: EnergyType[]; damage?: string | number; effect?: string }[];
  weaknesses?: { type: EnergyType; value?: string }[]; resistances?: { type: EnergyType; value?: string }[];
  retreat?: number; regulationMark?: string; trainerType?: string; energyType?: string; effect?: string;
  set: { cardCount: { official: number } };
}

const TRAINER_KIND: Record<string, string> = { Item: "Item", Supporter: "Supporter", Stadium: "Stadium", Tool: "Pokémon Tool" };

export function fromTcgdexId(c: TcgdexIdCard, product: string): IdCard {
  const pokemon = c.hp !== undefined;
  const text = (e?: string) => (e ?? "").trim();
  return {
    id: 0, product, name: c.name,
    kind: pokemon ? (c.stage === "Basic" ? "basic" : (c.stage ?? "").replace(/^Stage(\d)$/, "Stage $1"))
      : c.category === "Energy" ? (c.energyType === "Normal" || c.energyType === "Basic" ? "Energi Dasar" : "Energi Spesial")
      : (TRAINER_KIND[c.trainerType ?? ""] ?? c.trainerType ?? "Trainer"),
    ...(pokemon ? { hp: c.hp } : {}),
    types: c.types ?? [],
    skills: [
      ...(c.abilities ?? []).map((a) => ({ name: a.name, ability: true, cost: [], damage: "", effect: text(a.effect) })),
      ...(c.attacks ?? []).map((a) => ({ name: a.name, ability: false, cost: a.cost ?? [], damage: String(a.damage ?? "").replace(/\s/g, ""), effect: text(a.effect) })),
      ...(!pokemon ? [{ name: "", ability: false, cost: [], damage: "", effect: text(c.effect) }] : []),
    ],
    weakness: (c.weaknesses ?? []).map((w) => ({ type: w.type, value: w.value ?? "" })),
    resistance: (c.resistances ?? []).map((w) => ({ type: w.type, value: w.value ?? "" })),
    ...(pokemon ? { retreat: c.retreat ?? 0 } : {}),
    mark: c.regulationMark ?? "",
    collector: `${c.localId}/${String(c.set.cardCount.official).padStart(3, "0")}`,
    image: c.image ? `${c.image}/high.webp` : "",
  };
}

async function tcgdexProduct(code: string): Promise<IdProductFile> {
  const set = JSON.parse(await fetchText(`${TCGDEX_ID}/sets/${code}`)) as { cards: { id: string }[] };
  const cards = await mapLimit(set.cards, 3, async (b) => fromTcgdexId(JSON.parse(await fetchText(`${TCGDEX_ID}/cards/${encodeURIComponent(b.id)}`)), code));
  return { code, cards };
}

// ---------- crawl ----------

async function crawlProduct(code: string): Promise<IdProductFile> {
  const listUrl = (page: number) => `${SITE}/id/card-search/list/?expansionCodes=${code}${page > 1 ? `&pageNo=${page}` : ""}`;
  // The pager shows only a window of page links: walk pages until one adds nothing new.
  const ids: number[] = [];
  for (let page = 1; page < 200; page++) {
    const found = [...(await fetchText(listUrl(page))).matchAll(/\/id\/card-search\/detail\/(\d+)\//g)].map((m) => Number(m[1]));
    const fresh = found.filter((id) => !ids.includes(id));
    if (!fresh.length) break;
    ids.push(...fresh);
  }
  const cards = await mapLimit(ids, 1, async (id) => parseDetail(await fetchText(`${SITE}/id/card-search/detail/${id}/`), id, code));
  cards.sort((a, b) => a.collector.localeCompare(b.collector, "en", { numeric: true }) || a.id - b.id);
  return { code, cards };
}

async function crawl(codes: string[]) {
  await mkdir(ID_DIR, { recursive: true });
  for (const code of codes) {
    const f = TCGDEX_PRODUCTS.includes(code) ? await tcgdexProduct(code) : await crawlProduct(code);
    await writeFile(path.join(ID_DIR, `${code}.json`), JSON.stringify(f, null, 1) + "\n");
    const marks = new Map<string, number>();
    for (const c of f.cards) marks.set(c.mark, (marks.get(c.mark) ?? 0) + 1);
    console.log(`${code.padEnd(6)} ${String(f.cards.length).padStart(4)} cards  marks ${[...marks].map(([m, n]) => `${m || "?"}:${n}`).join(" ")}`);
  }
}

// ---------- match ----------

export const NAMES_FILE = path.join(ID_DIR, "names.json");

/** Printings whose source has a mistake, by product and number: what to correct when they're read. */
const ID_FIXES: Record<string, (c: IdCard) => Partial<IdCard>> = {
  // TCGdex has these Psychic cards of SV8s with an older Water card's type, Weakness and HP, and Smoochum's attack as an Ability.
  "SV8s 071/182": () => ({ hp: 60, types: ["Psychic"], weakness: [{ type: "Metal", value: "×2" }] }),
  "SV8s 072/182": () => ({ types: ["Psychic"], weakness: [{ type: "Metal", value: "×2" }] }),
  "SV8s 073/182": (c) => ({ skills: c.skills.map((s) => ({ ...s, ability: false })) }),
  // The owner without its <brackets>.
  "MA4 174/123": () => ({ name: "Clefairy <Lillie> ex" }),
};

export async function loadIdProducts(): Promise<IdProductFile[]> {
  const files = (await readdir(ID_DIR)).filter((f) => f.endsWith(".json") && f !== "names.json");
  const products = await Promise.all(files.map(async (f) => JSON.parse(await readFile(path.join(ID_DIR, f), "utf8")) as IdProductFile));
  for (const f of products) for (const c of f.cards) Object.assign(c, ID_FIXES[`${f.code} ${c.collector}`]?.(c));
  return products;
}
export async function loadPool(): Promise<SetFile[]> {
  const dir = path.join(ROOT, "cards");
  const files = (await readdir(dir)).filter((f) => f.endsWith(".json") && !["tags.json", "text.json"].includes(f));
  return Promise.all(files.map(async (f) => JSON.parse(await readFile(path.join(dir, f), "utf8")) as SetFile));
}
export const loadNames = async (): Promise<Record<string, string>> =>
  JSON.parse(await readFile(NAMES_FILE, "utf8").catch(() => "{}"));

async function match() {
  const products = await loadIdProducts();
  const match = idMatcher(canonical(await loadPool()).values(), await loadNames(), products.flatMap((f) => f.cards as MatchCard[]));
  const misses = new Map<string, string[]>();
  let ok = 0, n = 0;
  const perProduct: string[] = [];
  for (const f of products) {
    let miss = 0;
    for (const c of f.cards as MatchCard[]) {
      n++;
      const m = match(c);
      if (m.fid) ok++;
      else miss++;
      if (!m.fid || m.why) {
        const k = `${c.hp !== undefined ? "Pokémon" : c.kind}: ${m.fid ? "~ " : ""}${m.why}`;
        misses.set(k, [...(misses.get(k) ?? []), `${c.name} (${printingOf(c)})`]);
      }
    }
    perProduct.push(`${f.code}:${miss}/${f.cards.length}`);
  }
  console.log(`${ok}/${n} Indonesian printings matched a pool card`);
  console.log(`unmatched per product: ${perProduct.join("  ")}`);
  for (const [k, v] of [...misses].sort((a, b) => b[1].length - a[1].length)) console.log(`\n${v.length}× ${k}\n  ${v.slice(0, 12).join("; ")}${v.length > 12 ? " …" : ""}`);
}

if (require.main === module) {
  const [cmd, ...args] = process.argv.slice(2);
  if (cmd === "crawl") crawl(args.length ? args : [...TCGDEX_PRODUCTS, ...SITE_PRODUCTS]).catch((e) => { console.error(e); process.exit(1); });
  else if (cmd === "match") match().catch((e) => { console.error(e); process.exit(1); });
  else console.log("usage: npm run id-cards -- crawl [code…] | match");
}
