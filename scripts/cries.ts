/**
 * Pokémon cries: which National Pokédex number each Pokémon card's name is,
 * and the cry file for every number the game can show.
 *
 *   npm run cries            build src/data/generated/dex.json, fetch missing cries
 *   npm run cries -- --map   only the name → number map
 *
 * Numbers come from TCGdex (`dexId`, cached by `pool ingest` in .cache/pool/http).
 * A printing without one borrows it from another printing of the same species
 * (name with "Mega", "ex", "Team Rocket's", regional forms … stripped), else
 * from PokeAPI's species list. Forms (Mega, Alolan, Rotom's appliances) use
 * their species' cry. Cries: PokeAPI/cries (`latest`; mostly Ogg Vorbis, a
 * few MP3, all named .ogg), kept raw in .cache/cries and converted with
 * ffmpeg-static to AAC (public/cries/<dex>.m4a): Safari can't decode Ogg Vorbis.
 * Every output's duration is checked against its source's.
 */

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { promisify } from "node:util";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import builtIn from "@/data/generated/cards.json";
import pack from "@/data/generated/cardpack.json";

const ROOT = path.resolve(__dirname, "..");
const HTTP = path.join(ROOT, ".cache/pool/http");
const OUT_MAP = path.join(ROOT, "src/data/generated/dex.json");
const OUT_CRIES = path.join(ROOT, "public/cries");
const RAW = path.join(ROOT, ".cache/cries");
const run = promisify(execFile);
/**
 * ffmpeg-static is an optional dependency (its binary download may fail on a build server, which must not
 * fail the install), so it's required here, at run time, rather than imported for the type-checker.
 */
function ffmpegPath(): string {
  let p: string | null = null;
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- optional dependency, resolved at run time
  try { p = require("ffmpeg-static") as string | null; } catch { /* not installed */ }
  if (!p) throw new Error("ffmpeg-static is not installed (npm install): needed to convert cries");
  return p;
}

/** Seconds, from ffmpeg's "Duration: 00:00:01.23" banner (it exits non-zero without an output: fine). */
async function duration(file: string): Promise<number> {
  const out = await run(ffmpegPath(), ["-hide_banner", "-i", file]).catch((e: { stderr?: string }) => ({ stderr: e.stderr ?? "" }));
  const m = out.stderr.match(/Duration: (\d+):(\d+):([\d.]+)/);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0;
}

/** Raw cry → AAC mono 64 kbps; the output must last as long as the source (±0.1 s). */
async function convert(n: number): Promise<string | null> {
  const src = path.join(RAW, `${n}.ogg`);
  const dst = path.join(OUT_CRIES, `${n}.m4a`);
  await run(ffmpegPath(), ["-hide_banner", "-loglevel", "error", "-y", "-i", src, "-vn", "-ac", "1", "-c:a", "aac", "-b:a", "64k", "-movflags", "+faststart", dst]);
  const [a, b] = await Promise.all([duration(src), duration(dst)]);
  return a > 0.1 && Math.abs(a - b) <= 0.1 ? null : `${n} (source ${a.toFixed(2)} s, output ${b.toFixed(2)} s)`;
}
const CRY_URL = (n: number) => `https://raw.githubusercontent.com/PokeAPI/cries/main/cries/pokemon/latest/${n}.ogg`;

/** "Team Rocket's Mewtwo ex" → "mewtwo"; "Mega Charizard X ex" → "charizard"; "Alolan Exeggutor" → "exeggutor". */
export function species(name: string): string {
  let n = name.normalize("NFD").replace(/[̀-ͯ]/g, "");
  n = n.replace(/^(Mega|Radiant|Shining|Dark|Light|Origin Forme|Origin|Ancient|Bloodmoon|Single Strike|Rapid Strike)\s+/i, "");
  n = n.replace(/^[A-Z][\w.-]*(\s[A-Z][\w.-]*)?['’]s\s+/, ""); // Team Rocket's, Iono's, N's, Cynthia's, Hop's …
  n = n.replace(/^(Alolan|Galarian|Hisuian|Paldean)\s+/i, "");
  n = n.replace(/^(Cornerstone|Wellspring|Hearthflame|Teal) Mask\s+/i, "");
  n = n.replace(/^(Heat|Wash|Frost|Fan|Mow)\s+(?=Rotom)/i, "");
  n = n.replace(/\s+(ex|EX|GX|V|VSTAR|VMAX|V-UNION|δ|◇|☆)$/u, "");
  n = n.replace(/\s+[XYZ]$/, ""); // Mega Charizard X, Mega Lucario Z
  return n.toLowerCase().replace(/♀/g, "-f").replace(/♂/g, "-m").replace(/['’.:]/g, "").replace(/\s+/g, "-");
}

async function tcgdexNumbers(): Promise<{ byName: Map<string, number>; bySpecies: Map<string, number> }> {
  const byName = new Map<string, number>();
  const bySpecies = new Map<string, number>();
  for (const f of await readdir(HTTP)) {
    let d: { category?: string; name?: string; dexId?: number[] };
    try { d = JSON.parse(await readFile(path.join(HTTP, f), "utf8")); } catch { continue; }
    if (d?.category !== "Pokemon" || !d.name || !d.dexId?.length) continue;
    byName.set(d.name, d.dexId[0]);
    if (d.dexId.length === 1) bySpecies.set(species(d.name), d.dexId[0]);
  }
  return { byName, bySpecies };
}

async function pokeapiSpecies(): Promise<Map<string, number>> {
  const res = await fetch("https://pokeapi.co/api/v2/pokemon-species?limit=2000");
  const json = (await res.json()) as { results: { name: string; url: string }[] };
  return new Map(json.results.map((r) => [r.name, Number(r.url.match(/\/(\d+)\/?$/)![1])]));
}

async function main() {
  const onlyMap = process.argv.includes("--map");
  const names = new Set<string>();
  for (const c of (pack as { cards: { data: { category: string; nameEn: string } }[] }).cards) if (c.data.category === "Pokemon") names.add(c.data.nameEn);
  for (const c of Object.values(builtIn as Record<string, { category: string; nameEn: string }>)) if (c.category === "Pokemon") names.add(c.nameEn);

  const { byName, bySpecies } = await tcgdexNumbers();
  let api: Map<string, number> | null = null;
  const map: Record<string, number> = {};
  const unknown: string[] = [];
  for (const name of [...names].sort()) {
    let n = byName.get(name) ?? bySpecies.get(species(name));
    if (n === undefined) {
      api ??= await pokeapiSpecies();
      n = api.get(species(name));
    }
    if (n === undefined) unknown.push(name);
    else map[name] = n;
  }
  await writeFile(OUT_MAP, JSON.stringify(map, null, 0) + "\n");
  console.log(`dex.json: ${Object.keys(map).length} names → ${new Set(Object.values(map)).size} species${unknown.length ? `; no number for: ${unknown.join(", ")}` : ""}`);
  if (onlyMap) return;

  await mkdir(OUT_CRIES, { recursive: true });
  await mkdir(RAW, { recursive: true });
  const want = [...new Set(Object.values(map))].sort((a, b) => a - b);
  let fetched = 0, converted = 0;
  const failed: number[] = [];
  const bad: string[] = [];
  const queue = want.filter((n) => !existsSync(path.join(OUT_CRIES, `${n}.m4a`)));
  const worker = async () => {
    for (let n = queue.shift(); n !== undefined; n = queue.shift()) {
      const raw = path.join(RAW, `${n}.ogg`);
      if (!existsSync(raw)) {
        const res = await fetch(CRY_URL(n));
        if (!res.ok) { failed.push(n); continue; }
        await writeFile(raw, Buffer.from(await res.arrayBuffer()));
        fetched++;
      }
      const err = await convert(n);
      if (err) bad.push(err);
      else converted++;
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  console.log(`cries: ${want.length} needed, ${fetched} fetched, ${converted} converted${failed.length ? `; missing upstream: ${failed.join(", ")}` : ""}${bad.length ? `; BAD: ${bad.join(", ")}` : ""}`);
  if (bad.length) process.exitCode = 1;
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
