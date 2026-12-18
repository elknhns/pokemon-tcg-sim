/**
 * M0 data pipeline: builds the 4 Deck Taktik Evolusi Mega decks.
 *
 *   npm run build:decks
 *
 * Inputs
 *   - src/data/decklists.ts (hand-authored: page order, qty, ID/EN names, fingerprints)
 *   - Official ID pages: asia.pokemon-card.com/id/archive/special/card/mat/
 *   - TCGdex EN API for mechanics
 *   - Official ID card-search detail pages for Indonesian attack/ability/rules text (scripts/id-text.ts)
 * Outputs (committed, so the app/server build is hermetic)
 *   - src/data/generated/cards.json   Record<cardKey, CardData>
 *   - src/data/generated/decks.json   DeckData[]
 *   - public/cards/id/<deck>/<no>.webp (+ -sm.webp)
 *   - public/coins/<deck>.png, public/icons/energy/<type>.png
 *
 * Network responses are cached in .cache/build-decks (gitignored); delete it
 * to force a refresh.
 */

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { DECKLISTS, type DecklistEntry } from "../src/data/decklists";
import type {
  AttackData, CardData, DeckData, EnergyType, PokemonData, TrainerData, EnergyData,
} from "../src/data/card-data";
import { applyIdText, findIdDetail, loadIdProduct } from "./id-text";
import { idStats, type IdCard } from "../src/engine/platform/id-match";

const ROOT = path.resolve(__dirname, "..");
const SITE = "https://asia.pokemon-card.com";
const MAT = `${SITE}/id/archive/special/card/mat`;
const TCGDEX = "https://api.tcgdex.net/v2/en";
const CACHE = path.join(ROOT, ".cache/build-decks");
const ENERGY_TYPES: EnergyType[] = [
  "Grass", "Fire", "Water", "Lightning", "Psychic", "Fighting", "Darkness", "Metal", "Dragon", "Colorless",
];

// ---------- network: cached, retried, low concurrency (TCGdex drops bursts) ----------

async function fetchCached(url: string): Promise<Buffer> {
  const file = path.join(CACHE, createHash("sha1").update(url).digest("hex"));
  try {
    return await readFile(file);
  } catch {}
  let lastErr: unknown;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
      const buf = Buffer.from(await res.arrayBuffer());
      await mkdir(CACHE, { recursive: true });
      await writeFile(file, buf);
      return buf;
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
    }
  }
  throw lastErr;
}
const fetchText = async (url: string) => (await fetchCached(url)).toString("utf8");
const fetchJson = async <T>(url: string): Promise<T> => JSON.parse(await fetchText(url));

async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: limit }, async () => {
      while (i < items.length) {
        const idx = i++;
        out[idx] = await fn(items[idx]);
      }
    }),
  );
  return out;
}

// ---------- official page scraping ----------

interface PageCard { no: string; src: string; qty: number }

/** The list lives in the page's RSC payload as {"src": ".../list/001_<hash>.png", "qty": 4}. */
function parseDeckPage(html: string): PageCard[] {
  const re = /(\/id\/archive\/special\/card\/mat\/images\/locale\/id\/deck\/\d{2}\/list\/(\d{3})_[0-9a-f]+\.png)\\",\\"qty\\":(\d+)/g;
  const seen = new Map<string, PageCard>();
  for (const m of html.matchAll(re)) seen.set(m[2], { src: m[1], no: m[2], qty: Number(m[3]) });
  return [...seen.values()].sort((a, b) => a.no.localeCompare(b.no));
}

// ---------- TCGdex resolution ----------

interface TcgdexBrief { id: string; name: string }
interface TcgdexCard {
  id: string; name: string; category: "Pokemon" | "Trainer" | "Energy";
  hp?: number; types?: EnergyType[]; stage?: string; evolveFrom?: string; suffix?: string;
  abilities?: { name: string; type: string; effect: string }[];
  attacks?: { name: string; cost?: EnergyType[]; damage?: string | number; effect?: string }[];
  weaknesses?: { type: EnergyType; value: string }[];
  resistances?: { type: EnergyType; value: string }[];
  retreat?: number; trainerType?: string; energyType?: string; effect?: string;
  rarity?: string; regulationMark?: string; set?: { id: string };
}

const normDmg = (d: string | number | undefined) => String(d ?? "").replace(/\s/g, "").replace(/x/gi, "×");

function matchesFingerprint(c: TcgdexCard, e: DecklistEntry): boolean {
  if (e.hp === undefined) return true;
  if (c.hp !== e.hp) return false;
  const dmg = (c.attacks ?? []).map((a) => normDmg(a.damage));
  return JSON.stringify(dmg) === JSON.stringify(e.dmg);
}

/**
 * Several printings can satisfy the fingerprint (reprints, alt arts). They are
 * mechanically identical, so any is correct, but the choice must be
 * deterministic so regenerated JSON doesn't churn.
 */
function pickPrinting(candidates: TcgdexCard[]): TcgdexCard {
  const megaEra = (c: TcgdexCard) => /^mee?\d/.test(c.id) || c.id.startsWith("mee-");
  return [...candidates].sort((a, b) =>
    Number(megaEra(b)) - Number(megaEra(a)) || // prefer Mega Evolution era wording
    (b.regulationMark ?? "").localeCompare(a.regulationMark ?? "") || // then newest regulation
    a.id.localeCompare(b.id), // then stable by id
  )[0];
}

async function resolveCard(e: DecklistEntry): Promise<TcgdexCard> {
  if (e.tcgdex) return fetchJson<TcgdexCard>(`${TCGDEX}/cards/${e.tcgdex}`);
  const briefs = await fetchJson<TcgdexBrief[]>(`${TCGDEX}/cards?name=eq:${encodeURIComponent(e.en)}`);
  if (!briefs.length) throw new Error(`TCGdex: no card named "${e.en}" (${e.no} ${e.nameId})`);
  const full = await mapLimit(briefs, 4, (b) => fetchJson<TcgdexCard>(`${TCGDEX}/cards/${b.id}`));
  const ok = full.filter((c) => matchesFingerprint(c, e));
  if (!ok.length) {
    const seen = full.map((c) => `${c.id} hp${c.hp} [${(c.attacks ?? []).map((a) => normDmg(a.damage)).join(",")}]`);
    throw new Error(`No printing of "${e.en}" matches hp${e.hp} [${e.dmg}]. Seen:\n  ${seen.join("\n  ")}`);
  }
  return pickPrinting(ok);
}

const slug = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function toCardData(c: TcgdexCard, e: DecklistEntry): CardData {
  const base = { key: slug(e.en), tcgdexId: c.id, nameEn: c.name, nameId: e.nameId, regulationMark: c.regulationMark };
  if (c.category === "Pokemon") {
    const attacks: AttackData[] = (c.attacks ?? []).map((a) => ({
      name: a.name, cost: a.cost ?? [], damage: normDmg(a.damage), ...(a.effect ? { effect: a.effect } : {}),
    }));
    const p: PokemonData = {
      ...base, category: "Pokemon", hp: c.hp!, types: c.types ?? [],
      stage: c.stage as PokemonData["stage"], evolveFrom: c.evolveFrom, suffix: c.suffix,
      mega: c.suffix === "ex" && c.name.startsWith("Mega "),
      abilities: c.abilities ?? [], attacks,
      weaknesses: c.weaknesses ?? [], resistances: c.resistances ?? [], retreat: c.retreat ?? 0,
    };
    return p;
  }
  if (c.category === "Trainer") {
    const tr: TrainerData = {
      ...base, category: "Trainer", trainerType: c.trainerType as TrainerData["trainerType"],
      aceSpec: /ace spec/i.test(c.rarity ?? ""), effect: c.effect ?? "",
    };
    return tr;
  }
  // TCGdex reports energyType "Normal" for basic *and* special energy, so derive
  // it: basic energy has no rules text.
  const basic = !c.effect;
  const en: EnergyData = {
    ...base, category: "Energy", energyType: basic ? "Basic" : "Special",
    ...(basic ? { provides: ENERGY_TYPES.find((t) => c.name.startsWith(t)) } : {}),
    ...(c.effect ? { effect: c.effect } : {}),
  };
  return en;
}

/** All Indonesian text of a card, for cross-deck consistency checks. */
const idTextOf = (c: CardData) =>
  JSON.stringify(c.category === "Pokemon"
    ? [...c.abilities, ...c.attacks].map((x) => [x.nameId, x.effectId])
    : c.effectId);

// ---------- images ----------

async function writeCardImages(src: string, deckId: string, no: string) {
  const buf = await fetchCached(SITE + src);
  const dir = path.join(ROOT, "public/cards/id", deckId);
  await mkdir(dir, { recursive: true });
  await sharp(buf).resize({ width: 680 }).webp({ quality: 82 }).toFile(path.join(dir, `${no}.webp`));
  await sharp(buf).resize({ width: 240 }).webp({ quality: 80 }).toFile(path.join(dir, `${no}-sm.webp`));
  return { image: `/cards/id/${deckId}/${no}.webp`, imageSmall: `/cards/id/${deckId}/${no}-sm.webp` };
}

// ---------- main ----------

async function main() {
  const errors: string[] = [];
  const cards: Record<string, CardData> = {};
  const decks: DeckData[] = [];

  const home = await fetchText(`${MAT}/`);

  for (const deck of DECKLISTS) {
    const page = parseDeckPage(await fetchText(`${MAT}/deck_${deck.page}/`));
    if (page.length !== deck.entries.length) {
      errors.push(`${deck.id}: page has ${page.length} entries, decklist has ${deck.entries.length}`);
    }
    const idDetails = await loadIdProduct(deck.idProduct, fetchText);
    // The same product from the card pool's Indonesian data: it has each card's Weakness, Resistance and Retreat.
    const idCards = (JSON.parse(await readFile(path.join(ROOT, "cards/id", `${deck.idProduct}.json`), "utf8")) as { cards: IdCard[] }).cards;
    const entries: DeckData["entries"] = [];
    await mapLimit(deck.entries, 3, async (e) => {
      const pc = page.find((x) => x.no === e.no);
      if (!pc) return void errors.push(`${deck.id} ${e.no}: not on page`);
      if (pc.qty !== e.qty) errors.push(`${deck.id} ${e.no} ${e.nameId}: qty ${e.qty} ≠ page ×${pc.qty}`);
      try {
        const data = toCardData(await resolveCard(e), e);
        const idDetail = findIdDetail(idDetails, e, data);
        if (!idDetail) errors.push(`${deck.id} ${e.no} ${e.nameId}: not in ID product ${deck.idProduct}`);
        else errors.push(...applyIdText(data, idDetail));
        if (data.category === "Pokemon") {
          const printed = idCards.find((c) => c.collector.split("/")[0] === e.no && c.hp === data.hp);
          if (printed) Object.assign(data, idStats(printed));
          else errors.push(`${deck.id} ${e.no} ${e.nameId}: no Weakness data in cards/id/${deck.idProduct}.json`);
        }
        const prev = cards[data.key];
        if (prev && prev.tcgdexId !== data.tcgdexId) {
          errors.push(`key clash "${data.key}": ${prev.tcgdexId} vs ${data.tcgdexId}`);
        }
        if (prev && idTextOf(prev) !== idTextOf(data)) {
          console.warn(`! ${data.key}: ID text differs between decks; keeping ${deck.id}'s`);
        }
        cards[data.key] = data;
        entries.push({ no: e.no, cardKey: data.key, qty: e.qty, ...(await writeCardImages(pc.src, deck.id, e.no)) });
      } catch (err) {
        errors.push(`${deck.id} ${e.no}: ${(err as Error).message}`);
      }
    });
    entries.sort((a, b) => a.no.localeCompare(b.no));
    decks.push({ id: deck.id, nameId: deck.nameId, entries });

    // Coin art: official key visual (hash in filename changes, so read it from the page).
    const kv = home.match(new RegExp(`/id/archive/special/card/mat/images/home/kv/${deck.kv}_[0-9a-f]+\\.png`));
    if (!kv) errors.push(`${deck.id}: key visual "${deck.kv}" not found on home page`);
    else {
      await mkdir(path.join(ROOT, "public/coins"), { recursive: true });
      await sharp(await fetchCached(SITE + kv[0])).resize({ width: 480 }).png({ compressionLevel: 9 })
        .toFile(path.join(ROOT, "public", deck.coin.art));
    }
    console.log(`✓ ${deck.id}: ${entries.length} entries`);
  }

  await mkdir(path.join(ROOT, "public/icons/energy"), { recursive: true });
  for (const t of ENERGY_TYPES) {
    try {
      const buf = await fetchCached(`${SITE}/various_images/energy/${t}.png`);
      await sharp(buf).resize({ width: 96 }).png({ compressionLevel: 9 })
        .toFile(path.join(ROOT, "public/icons/energy", `${t.toLowerCase()}.png`));
    } catch (err) {
      errors.push(`energy icon ${t}: ${(err as Error).message}`);
    }
  }

  if (errors.length) {
    console.error(`\n✗ ${errors.length} problem(s):\n- ${errors.join("\n- ")}`);
    process.exit(1);
  }
  const out = path.join(ROOT, "src/data/generated");
  await mkdir(out, { recursive: true });
  const sortedCards = Object.fromEntries(Object.entries(cards).sort(([a], [b]) => a.localeCompare(b)));
  await writeFile(path.join(out, "cards.json"), JSON.stringify(sortedCards, null, 2) + "\n");
  await writeFile(path.join(out, "decks.json"), JSON.stringify(decks, null, 2) + "\n");
  console.log(`\nWrote ${Object.keys(cards).length} cards, ${decks.length} decks.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
