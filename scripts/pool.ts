/**
 * Card pool pipeline (C3, DESIGN §13.4). One command, several steps:
 *
 *   npm run pool -- ingest [setId…]        TCGdex → cards/<set>.json (keeps drafts)
 *   npm run pool -- asia                   cards not out in English yet → cards/asia.json (scripts/asia.ts)
 *   npm run pool -- prompt <setId> [size]  batch prompts for undrafted cards → .cache/pool/prompts/
 *   npm run pool -- redraft <regex> [size] partial/unsupported cards whose missing phrases match → prompts
 *   npm run pool -- check <drafts.json…>   dry run: L0–L3 on drafts, prints the render-back
 *   npm run pool -- import <drafts.json…>  accept LLM drafts, verify them, store them
 *   npm run pool -- verify [setId…]        re-run L0–L3 on every drafted card
 *   npm run pool -- review <fid> approve | reject <need…>   human verdict (L5)
 *   npm run pool -- report                 cards/REPORT.md: coverage + ranked primitive backlog
 *   npm run pool -- pack                   src/data/generated/cardpack.json: the playable cards (C4)
 *
 * Card scripts live once per functional id (fid): a reprint in a later set
 * reuses the script of the first printing that has one.
 */

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import sharp from "sharp";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { CardData, CardTag } from "@/data/card-data";
import cardsJson from "@/data/generated/cards.json";
import decksJson from "@/data/generated/decks.json";
import type { DeckData } from "@/data/card-data";
import { buildPack, halvesOf, packAliases, type CardPack } from "../src/engine/platform/cardpack";
import { idMatcher, type IdCard } from "../src/engine/platform/id-match";
import { SCRIPTS } from "../src/engine/effects/cards";
import { cardScriptSchema } from "../src/engine/effects/registry";
import type { CardScript } from "../src/engine/effects/types";
import {
  ASIA_ID, canonical, cardText, fidOf, fromTcgdex, hasSourceText, STANDARD_MARKS, statusOf, textUnits,
  type PoolRecord, type SetFile, type TcgdexCard,
} from "../src/engine/platform/pool";
import { ASIA_CARDS, ASIA_SOURCE, parseLimitless } from "./asia";

const ROOT = path.resolve(__dirname, "..");
const STORE = path.join(ROOT, "cards");
const CACHE = path.join(ROOT, ".cache/pool");
const TCGDEX = "https://api.tcgdex.net/v2/en";

/** Sets with H/I/J cards, oldest first (release order decides which printing holds a script). */
const DEFAULT_SETS = [
  "svp", "sv05", "sv06", "sv06.5", "sv07", "sv08", "sv08.5", "sv09", "sv10",
  "sv10.5w", "sv10.5b", "me01", "mep", "me02", "me02.5", "me03", "me04", "me05", "me06", "30th", "mee",
];

// ------------------------------------------------------------------ I/O

const fetchJson = async <T>(url: string): Promise<T> => JSON.parse(await fetchText(url)) as T;

async function fetchText(url: string): Promise<string> {
  const file = path.join(CACHE, "http", createHash("sha1").update(url).digest("hex"));
  try {
    return await readFile(file, "utf8");
  } catch {}
  let last: unknown;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
      const text = await res.text();
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, text);
      return text;
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
    }
  }
  throw last;
}

async function mapLimit<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  }));
  return out;
}

const setPath = (id: string) => path.join(STORE, `${id}.json`);

async function loadSet(id: string): Promise<SetFile | null> {
  if (!existsSync(setPath(id))) return null;
  return JSON.parse(await readFile(setPath(id), "utf8")) as SetFile;
}

async function saveSet(f: SetFile): Promise<void> {
  await mkdir(STORE, { recursive: true });
  for (const r of f.cards) r.status = statusOf(r);
  await writeFile(setPath(f.set.id), JSON.stringify(f, null, 1) + "\n");
}

/** Every stored set, in release order. */
async function loadAll(): Promise<SetFile[]> {
  if (!existsSync(STORE)) return [];
  const ids = (await readdir(STORE)).filter((f) => f.endsWith(".json") && !["tags.json", "text.json"].includes(f)).map((f) => f.slice(0, -5));
  const sets = (await Promise.all(ids.map(loadSet))).filter((f): f is SetFile => !!f);
  await applyTags(sets);
  const asia = (f: SetFile) => Number(f.set.id === "asia"); // last: the official card holds the script when both exist
  return sets.sort((a, b) => asia(a) - asia(b) || (a.set.releaseDate ?? "").localeCompare(b.set.releaseDate ?? "") || a.set.id.localeCompare(b.set.id));
}

/**
 * Printed tags (Tera, Ancient, Future) aren't on TCGdex: cards/tags.json lists
 * them by printing id (from pokemontcg.io's subtypes). A tag is part of the
 * card, so every printing of a tagged fid gets it (reprints in later sets too).
 */
async function applyTags(sets: SetFile[]) {
  const file = path.join(STORE, "tags.json");
  if (!existsSync(file)) return;
  const byPrinting = JSON.parse(await readFile(file, "utf8")) as Record<string, CardTag[]>;
  const byFid = new Map<string, CardTag[]>();
  for (const f of sets) for (const r of f.cards) if (byPrinting[r.id]) byFid.set(r.fid, byPrinting[r.id]);
  for (const f of sets) for (const r of f.cards) {
    const t = byFid.get(r.fid);
    if (t) r.data = { ...r.data, tags: t };
  }
}

/** fid → key of the hand-written script that covers the same card (or a vanilla built-in). */
function builtinByFid(): Map<string, string> {
  const m = new Map<string, string>();
  for (const c of Object.values(cardsJson) as unknown as CardData[]) {
    if (SCRIPTS[c.key] || !textUnits(c).length) m.set(fidOf(c), c.key);
  }
  return m;
}

// ------------------------------------------------------------------ ingest

async function ingest(ids: string[]) {
  const builtin = builtinByFid();
  const texts = await sourceTexts();
  for (const id of ids) {
    const set = await fetchJson<{ id: string; name: string; releaseDate?: string; cards: { id: string }[] }>(`${TCGDEX}/sets/${id}`);
    const full = await mapLimit(set.cards, 4, (b) => fetchJson<TcgdexCard>(`${TCGDEX}/cards/${b.id}`));
    const old = new Map((await loadSet(id))?.cards.map((r) => [r.id, r]) ?? []);
    const cards: PoolRecord[] = [];
    let skipped = 0;
    for (const c of full) {
      // Rules text from cards/text.json where TCGdex has none yet.
      const data = fromTcgdex(hasSourceText(fromTcgdex(c)) ? c : { ...c, ...texts[c.id] });
      const basicEnergy = data.category === "Energy" && data.energyType === "Basic";
      if (!basicEnergy && !STANDARD_MARKS.includes(c.regulationMark ?? "")) {
        skipped++;
        continue;
      }
      const prev = old.get(c.id);
      // Drafting state survives a re-ingest only while the card's rules are unchanged.
      const keep = prev && prev.fid === data.key
        ? { script: prev.script, source: prev.source, verdict: prev.verdict, missing: prev.missing, note: prev.note, verify: prev.verify, status: prev.status }
        : { status: "missing" as const };
      const b = builtin.get(data.key);
      // Same source as before: the stored data wins, it may hold corrections made by hand (Azurill's Ability).
      cards.push(clean({ id: c.id, fid: data.key, data: prev?.fid === data.key ? prev.data : data, ...keep, ...(b ? { builtin: b } : {}) }));
    }
    await saveSet({ set: { id: set.id, name: set.name, releaseDate: set.releaseDate }, cards });
    console.log(`${id}: ${cards.length} printings stored${skipped ? `, ${skipped} skipped (not H/I/J)` : ""}`);
  }
}

/** Official rules text TCGdex doesn't have yet, by printing id. Not needed (and not used) once it does. */
const sourceTexts = async (): Promise<Record<string, Partial<TcgdexCard>>> =>
  JSON.parse(await readFile(path.join(STORE, "text.json"), "utf8").catch(() => "{}"));

/** Cards Asia has and English doesn't yet: cards/asia.json, scripts kept like a re-ingest. */
async function asia() {
  const old = new Map((await loadSet("asia"))?.cards.map((r) => [r.id, r]) ?? []);
  const cards: PoolRecord[] = [];
  for (const [set, want] of Object.entries(ASIA_CARDS)) {
    for (const c of parseLimitless(await fetchText(ASIA_SOURCE(set)), set)) {
      if (want !== "all" && !want.includes(c.localId)) continue;
      const data = fromTcgdex(c);
      const prev = old.get(c.id);
      cards.push(clean({ ...(prev && prev.fid === data.key ? prev : { status: "missing" as const }), id: c.id, fid: data.key, data }));
    }
  }
  await saveSet({ set: { id: "asia", name: "Asia, not in English yet" }, cards });
  console.log(`asia: ${cards.length} cards (ids ${ASIA_ID}…)`);
}

/** Drop undefined fields so the JSON stays tidy. */
const clean = <T extends object>(o: T): T => JSON.parse(JSON.stringify(o)) as T;

// ------------------------------------------------------------------ prompt

/** Hand-written scripts shown to the drafter as examples: one of each shape. */
const GOLDEN = [
  "ultra-ball", "bosss-orders", "rare-candy", "lillies-determination", "night-stretcher",
  "heros-cape", "maximum-belt", "telepathic-psychic-energy",
  "mega-charizard-x-ex", "mega-gardevoir-ex", "fezandipiti-ex", "munkidori", "keldeo-ex", "mega-dragonite-ex", "pecharunt-ex", "jellicent-ex",
];

function goldenBlock(): string {
  return GOLDEN.filter((k) => SCRIPTS[k]).map((k) => {
    const c = (cardsJson as unknown as Record<string, CardData>)[k];
    return `### ${c.nameEn}\n${cardText(c).join("\n")}\n\`\`\`json\n${JSON.stringify(SCRIPTS[k])}\n\`\`\``;
  }).join("\n\n");
}

const INSTRUCTIONS = `You translate Pokémon TCG card text into a JSON effect DSL for a game engine.

For every card below, output one object:
  { "fid": string, "verdict": "full" | "partial" | "unsupported", "script": CardScript | null, "missing": string[], "note"?: string }

Rules:
- "script" must validate against the JSON Schema below. Use only primitives that exist there.
- Attacks are keyed by their index ("0", "1") as printed. An attack with only printed damage and no text needs no entry. Printed damage is NOT dealt automatically when an attack has a script: include a mainDamage step (amount = the printed number) unless the text replaces it.
- Abilities are matched by exact name. Trainer text → "trainer" (Item/Supporter), "tool" (Pokémon Tool), "stadium" (Stadium); Special Energy → "energy".
- Keep the text order where it matters (damage before "discard 2 Energy from this Pokémon").
- "Search your deck … Then, shuffle your deck" needs an explicit shuffleDeck step only where the examples use one.
- Trainers that can't be played without a target are handled by the engine (a leading choose with min ≥ 1 blocks play). Don't add a cond for that.
- verdict "full" only when every sentence of the card is expressed exactly. If any part needs a primitive that doesn't exist, use "partial" (script covers the rest) or "unsupported" (script null), and list each missing capability in "missing" as a short generic phrase, e.g. "evolve from deck", "prevent damage from Basic Pokémon next turn", "attack copies another attack". Never approximate a missing rule with the "closest" primitive: say partial instead.
- Tags: Filter "tag" is "Tera", "Ancient", "Future" (printed tags; the card header shows a card's own tags in [brackets]) or "V" (Pokémon V / VSTAR / VMAX). The Tera rule itself ("as long as this Pokémon is on your Bench, prevent all damage done to it by attacks") is built into the engine: don't script it, and it isn't a text unit. "Your Tera Pokémon" = { pokemon: "myAll", filter: { tag: "Tera" } }.
- In-play filters: "condition" (a Special Condition, or true for any: "if your opponent's Active Pokémon is Poisoned" = cond { has: { pokemon: "oppActive", filter: { condition: "Poisoned" } } }), "hasTool" (has a Pokémon Tool attached), "evolvedThisTurn" (true, or the exact name of the Pokémon it evolved from: "if this Pokémon evolved from Staryu during this turn" = thisMatches { evolvedThisTurn: "Staryu" }). Counting Tools on your Pokémon = countPokemon with { hasTool: true } (one Tool per Pokémon).
- Amount { retreatCost: scope }: the current Retreat Cost of that Pokémon ("30 damage for each {C} in your opponent's Active Pokémon's Retreat Cost" = times [30, { retreatCost: "oppActive" }]).
- cure: "recovers from all Special Conditions" (or only "conditions"). discardTools: "discard all Pokémon Tools from your opponent's Active Pokémon" (from a scope, or every Pokémon in a var; "as" stores the discarded Tools: "if you discarded a Pokémon Tool this way" = varNotEmpty). Choosing individual Tools attached to Pokémon is still missing.
- Modifier immuneConditions: "this Pokémon can't be affected by any Special Conditions" (or "conditions": ["Asleep"] for "can't be Asleep"). Only for the Pokémon that has the Ability/Tool.
- Pokémon Tools: "tool" has "holder" (a Filter: "The {N} Pokémon / Team Rocket's Pokémon this card is attached to" — everything on the Tool only works while the holder matches), "modifiers", "triggers" and "attacks".
  - damageTaken "from" (only attacks from the opponent's Pokémon matching it: Berries = { type: "Fire" }, Sacred Charm = { hasAbility: true }) and "discard": true ("…, and discard this card": Berries). counterOnDamaged "discard": true ("If you placed any damage counters in this way, discard this card": Deluxe Bomb). Modifier survive (+ "discard": Survival Brace; also as a passive Ability "if this Pokémon has full HP and would be Knocked Out…").
  - triggers: { on: "damagedByAttack" (holder in the Active Spot damaged by an opponent's attack, even if Knocked Out) | "knockedOut" (Knocked Out by damage from an opponent's attack) | "endOfTurn" (at the end of your turn), cond?, optional?, steps, discard? }. Steps run as the holder ("this"); var "attacker" = the Attacking Pokémon. "discard": true = then discard this Tool. Example Lucky Helmet: { on: "damagedByAttack", steps: [{ op: "draw", n: 2 }] }.
  - "attacks": the attack printed on the Tool (shown as [tool attack 0]) → { "0": { steps } }: the holder can use it (Technical Machines; Core Memory = holder { name: "Mega Zygarde ex" }). "Discard it at the end of your turn" = trigger { on: "endOfTurn", steps: [], discard: true }. Inside the attack, "this Pokémon" = the holder.
  - Trigger Ability events now include "endOfTurn" too.
- Attached cards: source { attachedTo, tools: true } = the Pokémon Tools attached; tools: "also" = Tools and Energy ("a Pokémon Tool or Special Energy" = { tools: "also", special: true }); special: true = only Special Energy. Discard the chosen ones with move to "discard".
- Filter "hasAbility": the Pokémon has an Ability. Filter "notName": "except any {Name}" (notKey is a card key, not a name). "Prevent all damage from attacks of …" as a passive = damageTaken amount 999 with "from".
- An attack entry can have "firstTurn": true: "You can use this attack during your first turn even if you go first.", and "cond": the attack can only be used when it holds ("You can use this attack only if you go second, and only during your first turn" = cond { all: [{ goingSecond: true }, { myFirstTurn: true }] }; "can't be used during your first turn" = { not: { myFirstTurn: true } }).
- First turn: Cond myFirstTurn (it is your first turn), goingSecond (you went second); Trainer "firstTurnOk": true = a Supporter the player going first may play during their first turn. Abilities can use the same conds. Modifier evolveEarly = "can evolve during your first turn or the turn you play it"; firstTurnAttack = "if you go first, this Pokémon can attack during your first turn".
- Cond playedThisTurn: "<English card name>" = "if you played <Name> from your hand during this turn" (Trainers, Stadiums, Pokémon played or evolved from hand).
- returnPokemon { target, to: "hand" | "deck" }: "put this Pokémon and all attached cards into your hand" / "shuffle <the chosen Pokémon> and all attached cards into your (its owner's) deck" (the deck is shuffled; a missing Active is replaced afterwards). Works on the opponent's Pokémon too.
- knockOut { target: "this" | "oppActive" | var } = "Knock Out that Pokémon" (Prizes as usual). setRemainingHp { target, hp } = "put damage counters on it until its remaining HP is <hp>". Filters "counters" (exactly N damage counters) and "remainingHpLte" (remaining HP N or less): "Knock Out each of your opponent's Pokémon that has 50 HP or less remaining" = select { pokemon: "oppAll", filter: { remainingHpLte: 50 } } + forEach knockOut.
- Evolving by an effect: source { evolutionOf: "this" | var, zone: "deck" | "hand", filter? } = the cards there that evolve from that Pokémon; step evolve { target, card: var } puts the chosen card on it ("Search your deck for a card that evolves from this Pokémon and put it onto this Pokémon to evolve it" = choose from evolutionOf "this", zone "deck", min 0, max 1 → evolve → shuffleDeck). Rules on the card about when it can be used ("you can't use it during your first turn") are conds you add yourself.
- Filter "enteredThisTurn" (in-play): put into play during this turn ("a Basic Pokémon that was put into play this turn" = true; "can't be used on a Pokémon put into play this turn" = false).
- devolve { target, to: "hand" | "deck" }: "Devolve your opponent's Active Pokémon by putting the highest Stage Evolution card on it into your opponent's hand" (Basic Pokémon are unaffected; leftover damage can Knock it Out).
- Special Energy: Filter "specialEnergy" (true = has any Special Energy attached, false = none, "<English name>" = has that Special Energy attached, e.g. "Team Rocket's Energy"). A Special Energy card's continuous effect on the Pokémon it is attached to = "energy": { "modifiers": [...], "holder"?: Filter } (Magnetic Metal Energy = holder { type: "Metal" } + retreatZero scope "self"; Mist Energy = preventAttackEffects; Bubbly = immuneConditions). What it provides = "energy": { "provides": [{ if?: Filter, units: [[types]…] }…] }, first match wins (Prism = [{ if: { stage: "Basic" }, units: [all types] }, { units: [["Colorless"]] }]); "attachTo" = only to matching Pokémon; "discardAtEndOfTurn"; "returnAfterAttack".
- Cond prizesCompare: "more" | "fewer" | "same" = you have more / fewer / the same number of Prize cards remaining as your opponent ("if you have more Prize cards remaining than your opponent" = "more").
- The bottom of the deck: source zone "deckBottom" with "count" ("look at the bottom 7 cards of your deck"). move "shuffled": true = in random order ("shuffle the other cards and put them on the bottom of your deck" = move … to "deck", shuffled: true).
- Names: Filter "name" matches exact card names (one or a list, e.g. ["Pikachu", "Pikachu ex"]); "nameHas" matches a substring ("Team Rocket's", "Hop's", "Rotom"). Use them for search-by-name, count-by-name and "if X is in play".
- move "to": "deck" puts cards on the BOTTOM of the deck; "deckTop" puts them on top.
- choose: "min" may be an Amount ("discard as many Energy as heads": min = max = { heads }). "random": true picks max cards at random without asking anyone: "discard a random card from your opponent's hand". To reveal the opponent's hand, choose from { zone: "hand", who: "opp" } (the chooser sees the cards).
- "This Pokémon can't use <attack> during your next turn" → addEffect cantAttack { duration: "myNextTurn", attack: "<exact attack name>" }. "The Defending Pokémon can't attack during your opponent's next turn" → cantAttack { duration: "oppNextTurn", target: "oppActive" }; "… your opponent flips a coin, if tails that attack does nothing" → same plus "flip": true.
- "Prevent all effects of attacks (except damage) done to this Pokémon": passive (Ability/Tool, always on) → modifier preventAttackEffects; "during your opponent's next turn" from an attack → damageShield with "effects": true (amount 0 when only effects are prevented, N for "prevent N damage and all effects", no amount for "prevent all damage and effects"). Effects of Abilities are a different thing: modifier preventAbilityEffects (Trainer cards: preventTrainerEffects).
- "The Defending Pokémon's attacks do N less damage during your opponent's next turn" → weaken. "The Defending Pokémon takes N more damage from attacks during your next turn" → vulnerable { target: "oppActive" }; "this Pokémon takes N more damage during your opponent's next turn" → vulnerable { target: "this" }.
- mainDamage "ignoreWeakness" / "ignoreResistance": "This attack's damage isn't affected by Weakness or Resistance".
- "Heal all damage" → heal with amount 999.
- "confirm": answering no ends the WHOLE effect (every later step, not just the enclosing block). Only use it where "you may" covers everything after it. An optional extra in the middle of an attack = step may { label, as?, then?, else? } ("You may do 120 more damage" = may as "y", then mainDamage plus [base, { ifThen: { varNotEmpty: "y" }, then: 120, else: 0 }]). "Choose 1: …" = oneOf { label, options: [{ label, if?, steps }] }.
- Any modifier can have "if" (a Cond: "as long as this Pokémon is in the Active Spot" = { thisIs: "active" }) and reach other Pokémon with "aura": "own" | "opp" | "all" + "on" (a Filter) ("your Basic {C} Pokémon take 60 less damage" = damageTaken 60, aura "own", on { stage: "Basic", type: "Colorless" }); "noStack": true = "the effect doesn't stack". Write "can't … as long as this is on the Bench" as if { not: { thisIs: "active" } }.
- addEffect later { on: "endOfTurn" | "energyAttached", turn: "self" | "opp", steps }: "At the end of your opponent's next turn, …"; var "defending" = the Defending Pokémon.
- Costs: attacks[i].costLess { type, per: Amount, ability? } and altCost { if, cost, ability? } for "attacks cost {C} less for each …" / "this attack can be used for {D} if …". When an Ability says so, also add that Ability as { name, kind: "passive", modifiers: [] }.
- "Put them back in any order" = choose all of them from deckTop with "ordered": true, then move to "deckTop" (the first pick ends up on top). "Look at" without taking = choose with min 0, max 0. A card source's "count" may be an Amount ({ heads: "f" }).
- "Move any amount of Energy between your Pokémon" = select myAll + forEach: choose attachedTo "myAll" (min 0, max 99, "about": the Pokémon) → attach to it.
- Trigger events on other Pokémon: allyEnergyAttached, oppEnergyAttached, oppEvolved (var "mon"), oppMovedToBench (vars "mon", "promoted"), movedToActive, movedToBench, allyMovedToActive. knockedOut has vars "attacker", "attached" (its Energy, now in the discard pile) and "stack" (its own cards).
- Every "label" is Indonesian, shown to the player: no English card, Ability or attack names, no {L}-style symbols. Words: Active Pokémon = "Pokémon Arena", Bench = "Bangku", deck = "deck" ("deck-mu", "deck lawan"), discard pile = "Trash", Item = "Barang", Supporter, Stadium = "Stadion", Pokémon Tool = "Alat Pokémon", damage = "kerusakan", heal = "pulihkan", Rule Box = "Peraturan", Tera = "Terastal", Ancient = "Purba", Future = "Futur", Team Rocket's = "Tim Roket". Types: Rumput, Api, Air, Listrik, Psikis, Petarung, Kegelapan, Logam, Naga, Tak berwarna ("Energi Listrik Dasar"). Trainers' names without "'s" (Arven = Arvin, Larry = Dafin, Iono = Mistika).
- Output ONLY a JSON array of these objects, nothing else.`;

async function prompt(setId: string, size: number) {
  const sets = await loadAll();
  const canon = canonical(sets);
  const f = sets.find((s) => s.set.id === setId);
  if (!f) throw new Error(`No stored set ${setId}: run ingest first`);
  // Only the printing that is canonical for its fid, with text, no script yet.
  const all = f.cards.filter((r) => canon.get(r.fid) === r && !r.builtin && !r.script && !r.verdict && textUnits(r.data).length);
  const todo = all.filter((r) => hasSourceText(r.data));
  if (all.length > todo.length) console.log(`skipped ${all.length - todo.length} card(s) with no text in the source: re-ingest later`);
  await writePrompts(setId, todo, size);
}

/**
 * Cards drafted as partial/unsupported whose `missing` phrases match
 * `pattern` (case-insensitive): after new primitives land, these get a fresh
 * draft. Each card carries its old phrases as a hint.
 */
async function redraft(pattern: string, size: number) {
  if (!pattern) throw new Error("redraft needs a pattern for the missing phrases");
  const re = new RegExp(pattern, "i");
  const sets = await loadAll();
  // The pack holds only cards printed in Indonesia (C5b): redraft those first.
  const printed = existsSync(path.join(ROOT, "cards/id")) ? await indonesianPrintings(sets) : undefined;
  const todo = [...canonical(sets).values()].filter(
    (r) => !r.builtin && r.verdict && r.verdict !== "full" && hasSourceText(r.data) && r.missing?.some((m) => re.test(m)) && (!printed || printed.has(r.fid)),
  );
  await writePrompts("redraft", todo, size, (r) => `(previous draft was missing: ${r.missing!.join("; ")})`);
}

async function writePrompts(name: string, todo: PoolRecord[], size: number, hint?: (r: PoolRecord) => string) {
  const schema = JSON.stringify(cardScriptSchema());
  const dir = path.join(CACHE, "prompts");
  await mkdir(dir, { recursive: true });
  const files: string[] = [];
  for (let i = 0; i < todo.length; i += size) {
    const batch = todo.slice(i, i + size);
    const cards = batch.map((r) => [`### fid: ${r.fid}`, ...cardText(r.data), ...(hint ? [hint(r)] : [])].join("\n")).join("\n\n");
    const body = `${INSTRUCTIONS}\n\n## JSON Schema (CardScript)\n\n${schema}\n\n## Examples (hand-written, verified)\n\n${goldenBlock()}\n\n## Cards to translate (${batch.length})\n\n${cards}\n`;
    const file = path.join(dir, `${name}-${String(i / size + 1).padStart(2, "0")}.md`);
    await writeFile(file, body);
    files.push(file);
  }
  console.log(`${todo.length} cards to draft in ${files.length} batch(es):\n${files.join("\n")}`);
}

// ------------------------------------------------------------------ verify / import

interface Draft { fid: string; verdict: "full" | "partial" | "unsupported"; script: CardScript | null; missing?: string[]; note?: string }

async function verifyRecords(sets: SetFile[], only?: Set<string>) {
  const { verifyCard } = await import("../src/engine/platform/verify");
  let n = 0;
  for (const f of sets) {
    for (const r of f.cards) {
      if (!r.script || r.builtin || (only && !only.has(r.fid))) continue;
      r.verify = verifyCard(r.data, r.script);
      r.status = statusOf(r);
      n++;
    }
  }
  return n;
}

async function importDrafts(files: string[]) {
  const sets = await loadAll();
  const canon = canonical(sets);
  const touched = new Set<string>();
  const dirty = new Set<SetFile>();
  for (const file of files) {
    const drafts = JSON.parse(await readFile(file, "utf8")) as Draft[];
    for (const d of drafts) {
      const r = canon.get(d.fid);
      if (!r) {
        console.warn(`  ? unknown fid ${d.fid} (${file})`);
        continue;
      }
      if (r.builtin || !hasSourceText(r.data)) continue; // nothing to translate yet
      r.script = d.script ?? undefined;
      r.verdict = d.verdict;
      r.missing = d.missing?.length ? d.missing : undefined;
      r.note = d.note || undefined;
      r.source = "llm";
      if (r.status === "reviewed") r.status = "drafted"; // a new draft needs a new review
      touched.add(d.fid);
      dirty.add(sets.find((s) => s.cards.includes(r))!);
    }
  }
  await verifyRecords(sets, touched);
  for (const f of dirty) await saveSet(f);
  console.log(`imported ${touched.size} drafts into ${[...dirty].map((f) => f.set.id).join(", ")}`);
  printSummary(sets.filter((f) => dirty.has(f)), touched);
}

/** Dry run for a drafter: L0–L3 on a drafts file, nothing stored. */
async function checkDrafts(files: string[]) {
  const { verifyCard } = await import("../src/engine/platform/verify");
  const canon = canonical(await loadAll());
  let bad = 0;
  for (const file of files) {
    for (const d of JSON.parse(await readFile(file, "utf8")) as Draft[]) {
      const r = canon.get(d.fid);
      if (!r) {
        console.log(`✗ ${d.fid}: unknown fid`);
        bad++;
        continue;
      }
      if (!d.script) {
        console.log(`· ${d.fid} [${d.verdict}] no script — needs: ${(d.missing ?? []).join("; ")}`);
        continue;
      }
      const v = verifyCard(r.data, d.script);
      const errs = [...v.l0.map((x) => `L0 ${x}`), ...v.l1.map((x) => `L1 ${x}`), ...v.l3.map((x) => `L3 ${x}`)];
      if (errs.length) bad++;
      console.log(`${errs.length ? "✗" : v.l2.length ? "~" : "✓"} ${d.fid} [${d.verdict}]`);
      for (const x of [...errs, ...v.l2.map((w) => `L2 ${w}`)]) console.log(`    ${x}`);
      console.log(`    render: ${v.rendered.join(" | ")}`);
    }
  }
  console.log(bad ? `\n${bad} draft(s) with errors` : "\nno errors");
  process.exitCode = bad ? 1 : 0;
}

async function verifyCmd(ids: string[]) {
  const all = await loadAll();
  const sets = ids.length ? all.filter((f) => ids.includes(f.set.id)) : all;
  const n = await verifyRecords(sets);
  for (const f of sets) await saveSet(f);
  console.log(`verified ${n} scripted cards`);
  printSummary(sets);
}

function printSummary(sets: SetFile[], only?: Set<string>) {
  for (const f of sets) {
    for (const r of f.cards) {
      if (!r.verify || (only && !only.has(r.fid))) continue;
      const v = r.verify;
      const errs = [...v.l0.map((x) => `L0 ${x}`), ...v.l1.map((x) => `L1 ${x}`), ...v.l3.map((x) => `L3 ${x}`)];
      const warns = v.l2.map((x) => `L2 ${x}`);
      if (!errs.length && !warns.length) continue;
      console.log(`  ${errs.length ? "✗" : "~"} ${r.fid} [${r.verdict}]`);
      for (const e of [...errs, ...warns].slice(0, 6)) console.log(`      ${e}`);
    }
  }
}

/**
 * L5, the human step: `review <fid> approve` marks a verified/drafted script
 * as reviewed (legal for the deck builder); `review <fid> reject <need…>`
 * sends it back as partial, with what it needs in `missing`. `review @file
 * approve` approves every fid listed in the file.
 */
async function review(fid: string, verdict: string, needs: string[]) {
  const sets = await loadAll();
  // `review @file approve`: a whole audited group at once, one fid per line.
  if (fid.startsWith("@")) {
    if (verdict !== "approve") throw new Error("a list can only be approved");
    const canon = canonical(sets);
    const fids = (await readFile(fid.slice(1), "utf8")).split(/\s+/).filter(Boolean);
    const records = fids.map((f) => canon.get(f));
    const bad = fids.filter((_, i) => !records[i]?.script || !["verified", "reviewed"].includes(statusOf(records[i]!)));
    if (bad.length) throw new Error(`Not verified: ${bad.join(", ")}`);
    for (const r of records) r!.status = "reviewed";
    for (const f of sets) if (f.cards.some((r) => records.includes(r))) await saveSet(f);
    console.log(`reviewed ${fids.length} cards`);
    return;
  }
  const r = canonical(sets).get(fid);
  if (!r?.script) throw new Error(`No drafted script for ${fid}`);
  if (verdict === "approve") {
    r.status = "reviewed";
  } else if (verdict === "reject") {
    r.verdict = "partial";
    r.status = "drafted";
    r.missing = [...new Set([...(r.missing ?? []), ...needs])];
    if (needs.length) r.note = `review: ${needs.join("; ")}`;
  } else throw new Error(`review verdict must be approve or reject, got ${verdict}`);
  await saveSet(sets.find((f) => f.cards.includes(r))!);
  console.log(`${fid}: ${statusOf(r)}${r.missing ? ` (needs: ${r.missing.join("; ")})` : ""}`);
}

// ------------------------------------------------------------------ report

async function report() {
  const sets = await loadAll();
  const canon = [...canonical(sets).values()];
  const legal = canon.filter((r) => r.data.category === "Energy" || STANDARD_MARKS.includes(r.data.regulationMark ?? ""));
  const order = ["reviewed", "verified", "drafted", "vanilla", "unsupported", "missing"] as const;
  const count = (rs: PoolRecord[]) => Object.fromEntries(order.map((s) => [s, rs.filter((r) => statusOf(r) === s).length]));
  const playable = (rs: PoolRecord[]) => rs.filter((r) => ["reviewed", "verified", "vanilla"].includes(statusOf(r))).length;
  const row = (label: string, rs: PoolRecord[]) => {
    const c = count(rs);
    return `| ${label} | ${rs.length} | ${order.map((s) => c[s]).join(" | ")} | **${playable(rs)}** (${rs.length ? Math.round((100 * playable(rs)) / rs.length) : 0}%) |`;
  };
  const head = `| | cards | ${order.join(" | ")} | playable |\n|---|---|${order.map(() => "---").join("|")}|---|`;

  const lines: string[] = [
    "# Card pool report",
    "",
    "Generated by `npm run pool -- report`. Counts are distinct cards (reprints share one script).",
    "Playable = reviewed + verified (L0–L3 clean, verdict full) + vanilla.",
    "",
    "## Standard (H/I/J)",
    "",
    head,
    row("all", legal),
    ...(["Pokemon", "Trainer", "Energy"] as const).map((cat) => row(cat, legal.filter((r) => r.data.category === cat))),
    ...STANDARD_MARKS.map((m) => row(`mark ${m}`, legal.filter((r) => r.data.regulationMark === m))),
    "",
    "## Per set (first printing of each card)",
    "",
    head,
    ...sets.map((f) => row(`${f.set.id} ${f.set.name}`, canon.filter((r) => f.cards.includes(r)))),
    "",
  ];

  // Backlog: every drafted/unsupported card's `missing`, ranked by how many cards wait on it.
  const backlog = (rs: PoolRecord[]) => {
    const need = new Map<string, Set<string>>();
    for (const r of rs) for (const m of r.missing ?? []) {
      const k = m.toLowerCase().replace(/\s+/g, " ").trim();
      if (!need.has(k)) need.set(k, new Set());
      need.get(k)!.add(r.data.nameEn);
    }
    return [...need.entries()].sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0]));
  };
  const ranked = backlog(legal);

  // The deck builder's pack holds only cards printed in Indonesia: that's the backlog that matters first.
  if (existsSync(path.join(ROOT, "cards/id"))) {
    const printed = await indonesianPrintings(sets);
    const id = legal.filter((r) => printed.has(r.fid));
    const waiting = id.filter((r) => !["reviewed", "verified", "vanilla"].includes(statusOf(r)));
    const rankedId = backlog(waiting);
    lines.push(
      "## Printed in Indonesia (the pack)",
      "",
      head,
      row("all", id),
      ...(["Pokemon", "Trainer", "Energy"] as const).map((cat) => row(cat, id.filter((r) => r.data.category === cat))),
      "",
      `### Primitive backlog, Indonesian printings (${waiting.length} cards not playable)`,
      "",
      "| # | needs | cards | examples |",
      "|---|---|---|---|",
      ...rankedId.map(([k, names], i) => `| ${i + 1} | ${k} | ${names.size} | ${[...names].slice(0, 4).join(", ")} |`),
      "",
    );
  }
  const drafted = legal.filter((r) => r.script || r.verdict).length;
  lines.push(
    "## Primitive backlog",
    "",
    `From the \`missing\` lists of ${drafted} drafted cards; ranked by cards waiting (meta weight comes later). Phrases are the drafter's, unmerged.`,
    "",
    "| # | needs | cards | examples |",
    "|---|---|---|---|",
    ...ranked.map(([k, names], i) => `| ${i + 1} | ${k} | ${names.size} | ${[...names].slice(0, 4).join(", ")} |`),
    "",
  );

  const noText = legal.filter((r) => !hasSourceText(r.data));
  lines.push("## No text in the source", "", noText.length
    ? `${noText.length} card(s) have no rules text on TCGdex yet (counted as missing; re-ingest to pick it up): ${noText.map((r) => r.data.nameEn).join(", ")}.`
    : "(none)", "");

  // Verification flags a reviewer should look at.
  const flagged = legal.filter((r) => r.verify && (r.verify.l0.length || r.verify.l1.length || r.verify.l3.length));
  lines.push("## Failing verification", "", ...(flagged.length ? flagged.map((r) => {
    const v = r.verify!;
    return `- **${r.data.nameEn}** \`${r.fid}\`: ${[...v.l0.map((x) => `L0 ${x}`), ...v.l1.map((x) => `L1 ${x}`), ...v.l3.map((x) => `L3 ${x}`)].slice(0, 3).join("; ")}`;
  }) : ["(none)"]), "");

  await writeFile(path.join(STORE, "REPORT.md"), lines.join("\n"));
  console.log(lines.slice(0, 16).join("\n"));
  console.log(`… written to cards/REPORT.md`);
}

// ------------------------------------------------------------------ pack

const PACK = path.join(ROOT, "src/data/generated/cardpack.json");

/** TCGdex printing id → image base URL, from the ingest cache (some printings have no art). */
async function printingImages(): Promise<Map<string, string>> {
  const dir = path.join(CACHE, "http");
  const out = new Map<string, string>();
  if (!existsSync(dir)) return out;
  for (const f of await readdir(dir)) {
    const txt = await readFile(path.join(dir, f), "utf8");
    if (!txt.includes('"image"')) continue;
    try {
      const c = JSON.parse(txt) as { id?: string; image?: string };
      if (c.id && c.image) out.set(c.id, c.image);
    } catch { /* not a card */ }
  }
  return out;
}

/**
 * fid → the Indonesian printing the pack shows: a regular one (number within
 * the set count, not a secret rare) from the newest product.
 */
async function indonesianPrintings(sets: SetFile[]): Promise<Map<string, IdCard>> {
  const { loadIdProducts, loadNames, PRODUCT_ORDER: order } = await import("./id-cards");
  const products = await loadIdProducts();
  const match = idMatcher(canonical(sets).values(), await loadNames(), products.flatMap((f) => f.cards as IdCard[]));
  const secret = (c: IdCard) => { const [n, of] = c.collector.split("/").map(Number); return !(n <= of); };
  // Regular before secret rare, then the newer product.
  const better = (a: IdCard, b: IdCard) => secret(a) !== secret(b) ? !secret(a) : order.indexOf(a.product) > order.indexOf(b.product);
  const out = new Map<string, IdCard>();
  for (const f of products) {
    for (const c of f.cards as IdCard[]) {
      const fid = match(c).fid;
      if (!fid) continue;
      const had = out.get(fid);
      if (!had || better(c, had)) out.set(fid, c);
    }
  }
  return out;
}

/** The site shows a two-card Stadium as one wide picture: cut it down the middle, once, into public/cards/pair. */
async function cutHalves(cards: IdCard[]) {
  const dir = path.join(ROOT, "public/cards/pair");
  await mkdir(dir, { recursive: true });
  for (const c of cards) {
    if (existsSync(path.join(dir, `${c.id}-right-sm.webp`))) continue;
    const res = await fetch(c.image, { headers: { "User-Agent": "Mozilla/5.0" } });
    if (!res.ok) throw new Error(`${c.image}: ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    const { width = 0, height = 0 } = await sharp(buf).metadata();
    const w = Math.floor(width / 2);
    for (const half of ["left", "right"] as const) {
      const cut = () => sharp(buf).extract({ left: half === "left" ? 0 : width - w, top: 0, width: w, height });
      await cut().webp({ quality: 85 }).toFile(path.join(dir, `${c.id}-${half}.webp`));
      await cut().resize({ width: 240 }).webp({ quality: 80 }).toFile(path.join(dir, `${c.id}-${half}-sm.webp`));
    }
    await new Promise((ok) => setTimeout(ok, 1500)); // the site blocks bursts
  }
}

async function pack() {
  const sets = await loadAll();
  const printed = existsSync(path.join(ROOT, "cards/id")) ? await indonesianPrintings(sets) : undefined;
  const images = await printingImages();
  const builtin = new Map<string, { image: string; small: string }>();
  for (const d of decksJson as unknown as DeckData[]) {
    for (const e of d.entries) if (!builtin.has(e.cardKey)) builtin.set(e.cardKey, { image: e.image, small: e.imageSmall });
  }
  const p = buildPack(sets, {
    marks: STANDARD_MARKS,
    builtinArt: (key) => builtin.get(key),
    printingArt: (id) => {
      const base = images.get(id);
      return base ? { image: `${base}/high.webp`, small: `${base}/low.webp` } : undefined;
    },
    printed,
    // TCGdex serves two sizes; the official site one PNG (next/image resizes it).
    printedArt: (c) => !c.image ? undefined
      : c.image.endsWith("/high.webp") ? { image: c.image, small: c.image.replace(/\/high\.webp$/, "/low.webp") }
      : { image: c.image, small: c.image },
    halfArt: (c, half) => ({ image: `/cards/pair/${c.id}-${half}.webp`, small: `/cards/pair/${c.id}-${half}-sm.webp` }),
  });
  if (printed) await cutHalves([...printed.values()].filter((c) => halvesOf(c)));
  const prev = existsSync(PACK) ? (JSON.parse(await readFile(PACK, "utf8")) as CardPack) : undefined;
  const aliases = packAliases(prev, p);
  if (Object.keys(aliases).length) p.aliases = aliases;
  await writeFile(PACK, JSON.stringify(p) + "\n");
  const by = (s: string) => p.cards.filter((c) => c.status === s).length;
  const noArt = p.cards.filter((c) => !c.art).length;
  if (printed) console.log(`Indonesian printings: ${printed.size} pool cards printed in Indonesia`);
  console.log(`card pack ${p.version}: ${p.cards.length} cards (${by("reviewed")} reviewed, ${by("verified")} verified, ${by("vanilla")} vanilla), ${noArt} without art → ${path.relative(ROOT, PACK)}`);
}

// ------------------------------------------------------------------ main

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  if (cmd === "ingest") return ingest(args.length ? args : DEFAULT_SETS);
  if (cmd === "asia") return asia();
  if (cmd === "prompt") return prompt(args[0], Number(args[1] ?? 25));
  if (cmd === "redraft") return redraft(args[0], Number(args[1] ?? 25));
  if (cmd === "import") return importDrafts(args);
  if (cmd === "check") return checkDrafts(args);
  if (cmd === "verify") return verifyCmd(args);
  if (cmd === "report") return report();
  if (cmd === "review") return review(args[0], args[1], args.slice(2));
  if (cmd === "pack") return pack();
  console.log("usage: npm run pool -- ingest [set…] | asia | prompt <set> [size] | redraft <pattern> [size] | check <file…> | import <file…> | verify [set…] | review <fid> approve|reject <need…> | report | pack");
  process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
