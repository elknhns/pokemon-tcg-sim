/**
 * Meta decks against the card pack: `npm run meta [file]`. With `--write` they become the ready-made decks
 * players can pick (src/data/generated/meta-decks.json; names and descriptions: src/data/meta-decks.ts).
 *
 * Reads decklists ("## Name" then PTCGL lines, default cards/meta/limitless-2026-12.txt),
 * imports each the way the deck builder does (textToDeck) and reports, per deck, whether it
 * is legal with the pack, and for every card it can't place why: its pool status, or not
 * printed in Indonesia. Ends with the missing cards ranked by how many meta decks use them.
 */
import fs from "node:fs";
import path from "node:path";
import packJson from "../src/data/generated/cardpack.json";
import { sortedEntries, textToDeck, PTCGL_SETS } from "../src/client/ui/builder/deck-text";
import { checkDeck, packIndex, type CardPack } from "../src/engine/platform/cardpack";
import { canonical, statusOf, type SetFile } from "../src/engine/platform/pool";
import { idMatcher, sameCardKey, type IdCard } from "../src/engine/platform/id-match";
import { loadIdProducts, loadNames } from "./id-cards";

const ROOT = path.resolve(__dirname, "..");
const file = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? path.join(ROOT, "cards/meta/limitless-2026-12.txt");
const pack = packJson as unknown as CardPack;
const sets: SetFile[] = fs.readdirSync(path.join(ROOT, "cards")).filter((f) => /^[\w.]+\.json$/.test(f) && !["tags.json", "text.json"].includes(f))
  .map((f) => JSON.parse(fs.readFileSync(path.join(ROOT, "cards", f), "utf8")) as SetFile);
const byId = new Map(sets.flatMap((s) => s.cards.map((r) => [r.id, r] as const)));
const best = canonical(sets);

export interface MetaDeck { name: string; text: string }
export function readMeta(text: string): MetaDeck[] {
  const out: MetaDeck[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith("## ")) out.push({ name: line.slice(3).trim(), text: "" });
    else if (!line.startsWith("#") && out.length) out[out.length - 1].text += line + "\n";
  }
  return out;
}

/**
 * Why a line didn't import: the pool card behind its set and number. When an Indonesian printing
 * exists for the same card (often matched to a reprint with its own fid), the status shown is that
 * card's, since it's the one the pack would carry.
 */
function why(line: string, printed: Map<string, string>): { what: string; fid?: string; id?: boolean } {
  const m = line.match(/^\d+\s+(.*?)\s+([A-Za-z0-9.-]+)\s+(\d+)$/);
  const set = m && PTCGL_SETS[m[2].toLowerCase()];
  if (!m || !set) return { what: "set not in pool" };
  const r = byId.get(`${set}-${m[3].padStart(3, "0")}`);
  if (!r) return { what: `no ${set}-${m[3]} in pool` };
  const sibling = printed.get(sameCardKey(best.get(r.fid)!.data));
  const fid = sibling ?? r.fid;
  const status = statusOf(best.get(fid)!);
  const playable = ["reviewed", "verified", "vanilla"].includes(status);
  return { what: playable && !sibling ? "playable, not printed in Indonesia" : status, fid, id: !!sibling };
}

/** Indonesian printings by same-card key → the fid the pack builds them from. */
async function printedCards(): Promise<Map<string, string>> {
  const products = await loadIdProducts();
  const match = idMatcher(best.values(), await loadNames(), products.flatMap((f) => f.cards as IdCard[]));
  const out = new Map<string, string>();
  for (const f of products) for (const c of f.cards as IdCard[]) {
    const fid = match(c).fid;
    if (fid) out.set(sameCardKey(best.get(fid)!.data), fid);
  }
  return out;
}

/** Every list with its cards' names and art, so the deck pick can show them without loading the card pack. */
function write(decks: MetaDeck[]) {
  const index = packIndex(pack);
  const out = Object.fromEntries(decks.map((d) => {
    const { cards, unknown } = textToDeck(d.text, pack.cards);
    const problems = [...unknown, ...checkDeck(pack, { name: d.name, cards }, index)];
    if (problems.length) throw new Error(`${d.name}: ${problems.join("; ")}`);
    return [d.name, sortedEntries({ name: d.name, cards }, index).map(({ key, qty, c }) => ({ key, qty, name: c.data.nameId, small: c.art?.small ?? c.art?.image ?? "" }))];
  }));
  fs.writeFileSync(path.join(ROOT, "src/data/generated/meta-decks.json"), `{\n${Object.entries(out).map(([k, v]) => `${JSON.stringify(k)}: [\n${v.map((c) => JSON.stringify(c)).join(",\n")}\n]`).join(",\n")}\n}\n`);
  console.log(`Wrote ${decks.length} decks.`);
}

if (require.main === module) void main();

async function main() {
  const decks = readMeta(fs.readFileSync(file, "utf8"));
  if (process.argv.includes("--write")) return write(decks);
  const printed = await printedCards();
  const need = new Map<string, { name: string; what: string; id: boolean; decks: Set<string>; copies: number }>();
  for (const d of decks) {
    const r = textToDeck(d.text, pack.cards);
    const problems = checkDeck(pack, { name: d.name, cards: r.cards });
    console.log(`${r.unknown.length || problems.length ? "✗" : "✓"} ${d.name}: ${r.unknown.length} cards missing${problems.length ? `, ${problems[0]}` : ""}`);
    for (const line of r.unknown) {
      const w = why(line, printed);
      const name = line.replace(/^\d+\s+/, "");
      const k = w.fid ?? name;
      const e = need.get(k) ?? { name, what: w.what, id: !!w.id, decks: new Set(), copies: 0 };
      e.decks.add(d.name);
      e.copies += Number(line.match(/^\d+/)![0]);
      need.set(k, e);
    }
  }
  console.log("\nMissing, by decks using it:");
  for (const [fid, e] of [...need].sort((a, b) => b[1].decks.size - a[1].decks.size || b[1].copies - a[1].copies)) {
    const id = !fid.includes("-") ? "" : e.id ? "ID ✓" : "ID ✗ (not printed in Indonesia)";
    console.log(`  ${e.decks.size}×  ${e.name.padEnd(36)} ${e.what.padEnd(36)} ${id.padEnd(32)} ${fid}`);
  }
}
