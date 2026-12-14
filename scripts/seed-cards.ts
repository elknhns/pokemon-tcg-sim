/**
 * Fetches all Regulation G + H card data from the pokemontcg.io API and writes
 * a normalized snapshot to src/data/cards.generated.json.
 *
 * Usage:
 *   npm run seed:cards
 *
 * Optional: set POKEMONTCG_API_KEY for higher rate limits.
 *
 * The normalized shape matches src/engine/types.ts CardDef so the game engine
 * can consume it directly. We snapshot to disk (rather than hitting the API at
 * runtime) so games are offline-capable and deploy as static data on Vercel.
 */

import { writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import type {
  CardDef,
  EnergyType,
  PokemonStage,
  TrainerType,
} from "../src/legacy/engine/types";

// Scarlet & Violet sets that carry Regulation mark G or H, plus basic energies.
const SET_IDS = [
  "sv1", // Scarlet & Violet
  "sv2", // Paldea Evolved
  "sv3", // Obsidian Flames
  "sv3pt5", // 151
  "sv4", // Paradox Rift
  "sv4pt5", // Paldean Fates
  "sv5", // Temporal Forces
  "sv6", // Twilight Masquerade
  "sv6pt5", // Shrouded Fable
  "sve", // Scarlet & Violet Energies (basic energy)
];

const API = "https://api.pokemontcg.io/v2/cards";
const PAGE_SIZE = 250;

// Basic energies are named e.g. "Basic Fire Energy" or "Fire Energy"; detect the
// type word in the name. (Dragon/Colorless have no basic energy card.)
const BASIC_ENERGY_TYPES: EnergyType[] = [
  "Grass",
  "Fire",
  "Water",
  "Lightning",
  "Psychic",
  "Fighting",
  "Darkness",
  "Metal",
];

function basicEnergyTypeFromName(name: string): EnergyType | null {
  return BASIC_ENERGY_TYPES.find((t) => name.includes(t)) ?? null;
}

interface ApiCard {
  id: string;
  name: string;
  supertype: string;
  subtypes?: string[];
  hp?: string;
  types?: string[];
  evolvesFrom?: string;
  abilities?: { name: string; type: string; text: string }[];
  attacks?: {
    name: string;
    cost?: string[];
    convertedEnergyCost?: number;
    damage?: string;
    text?: string;
  }[];
  weaknesses?: { type: string; value: string }[];
  resistances?: { type: string; value: string }[];
  retreatCost?: string[];
  convertedRetreatCost?: number;
  rules?: string[];
  regulationMark?: string;
  number: string;
  set: { id: string };
  images: { small: string; large: string };
}

function stageFromSubtypes(subtypes: string[]): PokemonStage {
  if (subtypes.includes("Stage 2")) return "Stage 2";
  if (subtypes.includes("Stage 1")) return "Stage 1";
  return "Basic";
}

function trainerTypeFromSubtypes(subtypes: string[]): TrainerType {
  if (subtypes.includes("Supporter")) return "Supporter";
  if (subtypes.includes("Stadium")) return "Stadium";
  if (subtypes.some((s) => s.includes("Tool"))) return "Pokémon Tool";
  return "Item";
}

function normalize(card: ApiCard): CardDef | null {
  const base = {
    id: card.id,
    name: card.name,
    setId: card.set.id,
    number: card.number,
    regulationMark: card.regulationMark,
    images: card.images,
  };

  if (card.supertype === "Pokémon") {
    const subtypes = card.subtypes ?? [];
    return {
      ...base,
      supertype: "Pokémon",
      subtypes,
      stage: stageFromSubtypes(subtypes),
      hp: Number(card.hp ?? 0),
      types: (card.types ?? []) as EnergyType[],
      evolvesFrom: card.evolvesFrom,
      abilities: (card.abilities ?? []).map((a) => ({
        name: a.name,
        kind: a.type,
        text: a.text,
      })),
      attacks: (card.attacks ?? []).map((a) => ({
        name: a.name,
        cost: (a.cost ?? []) as EnergyType[],
        convertedEnergyCost: a.convertedEnergyCost ?? (a.cost?.length ?? 0),
        damage: a.damage ?? "",
        text: a.text ?? "",
      })),
      weaknesses: (card.weaknesses ?? []) as { type: EnergyType; value: string }[],
      resistances: (card.resistances ?? []) as { type: EnergyType; value: string }[],
      retreatCost: card.convertedRetreatCost ?? (card.retreatCost?.length ?? 0),
      rules: card.rules ?? [],
      isEx: subtypes.includes("ex") || card.name.toLowerCase().endsWith(" ex"),
    };
  }

  if (card.supertype === "Trainer") {
    return {
      ...base,
      supertype: "Trainer",
      trainerType: trainerTypeFromSubtypes(card.subtypes ?? []),
      rules: card.rules ?? [],
    };
  }

  if (card.supertype === "Energy") {
    const isBasic = (card.subtypes ?? []).includes("Basic");
    const mapped = isBasic ? basicEnergyTypeFromName(card.name) : null;
    return {
      ...base,
      supertype: "Energy",
      energyKind: isBasic ? "Basic" : "Special",
      provides: mapped ? [mapped] : [],
      rules: card.rules ?? [],
    };
  }

  return null;
}

async function fetchSet(setId: string, apiKey?: string): Promise<ApiCard[]> {
  const headers: Record<string, string> = {};
  if (apiKey) headers["X-Api-Key"] = apiKey;

  const out: ApiCard[] = [];
  let page = 1;
  for (;;) {
    const url = `${API}?q=set.id:${setId}&pageSize=${PAGE_SIZE}&page=${page}`;
    const res = await fetch(url, { headers });
    if (!res.ok) {
      throw new Error(`Failed ${setId} p${page}: ${res.status} ${res.statusText}`);
    }
    const json = (await res.json()) as { data: ApiCard[]; totalCount: number };
    out.push(...json.data);
    if (out.length >= json.totalCount || json.data.length === 0) break;
    page++;
  }
  return out;
}

async function main() {
  const apiKey = process.env.POKEMONTCG_API_KEY;
  console.log(`Seeding ${SET_IDS.length} sets${apiKey ? " (with API key)" : ""}…`);

  const all: CardDef[] = [];
  for (const setId of SET_IDS) {
    try {
      const cards = await fetchSet(setId, apiKey);
      const normalized = cards.map(normalize).filter((c): c is CardDef => c !== null);
      all.push(...normalized);
      console.log(`  ${setId}: ${normalized.length} cards`);
    } catch (err) {
      console.error(`  ${setId}: ERROR — ${(err as Error).message}`);
    }
  }

  const outDir = path.resolve(process.cwd(), "src/legacy/data");
  await mkdir(outDir, { recursive: true });
  const outPath = path.join(outDir, "cards.generated.json");
  await writeFile(outPath, JSON.stringify(all, null, 0));
  console.log(`Wrote ${all.length} cards → ${path.relative(process.cwd(), outPath)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
