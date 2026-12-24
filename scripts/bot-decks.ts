/**
 * The computer with every tournament deck: does it finish its games, and does it know what the deck wants?
 *   npx tsx scripts/bot-decks.ts [seconds] [level]
 * Each deck plays the other tournament decks and the official ones, seats swapped, until the time is up. Prints per
 * deck its wins, turns, moves the engine refused, games left open, how it won or lost, and its most used attacks.
 * Wins are the bot's, not the deck's: a low number means the bot can't play it (or it's a hard deck), not that it's bad.
 */
import { spawn } from "node:child_process";
import { availableParallelism } from "node:os";
import { Bot, LEVELS, actorOf, type BotLevel } from "../src/bot/bot";
import packJson from "../src/data/generated/cardpack.json";
import { META_DECKS, metaList } from "../src/data/meta-decks";
import { applyAction, createGame, DECK_IDS, legalActions } from "../src/engine";
import type { DeckSpec } from "../src/engine/deck";
import { packIndex, pinDeck, registerPinned, type CardPack } from "../src/engine/platform/cardpack";

const [secs = "50", level = "medium", child, of = "1"] = process.argv.slice(2);

interface Row { decks: [string, string]; winner: 0 | 1 | "draw" | "open"; reason: string; turns: number; refused: number; crash?: string; attacks: [Record<string, number>, Record<string, number>]; slowest: number }

function play(a: [string, DeckSpec], b: [string, DeckSpec], seed: number): Row {
  const row: Row = { decks: [a[0], b[0]], winner: "open", reason: "open", turns: 0, refused: 0, attacks: [{}, {}], slowest: 0 };
  let s = createGame({ decks: [a[1], b[1]], seed }).state;
  const bots = [new Bot(0, seed * 2 + 1, LEVELS[level as BotLevel]), new Bot(1, seed * 2 + 2, LEVELS[level as BotLevel])];
  try {
    for (let i = 0; i < 900 && s.phase !== "finished"; i++) {
      const who = actorOf(s), t = performance.now();
      const act = bots[who].choose(s);
      row.slowest = Math.max(row.slowest, performance.now() - t);
      let r = applyAction(s, who, act);
      if (!r.ok) {
        row.refused++;
        r = applyAction(s, who, legalActions(s, who).find((x) => x.type !== "concede")!);
      }
      if (!r.ok) throw new Error(`no move works: ${JSON.stringify(act)}`);
      for (const e of r.events) if (e.t === "attack") row.attacks[e.player][e.name] = (row.attacks[e.player][e.name] ?? 0) + 1;
      s = r.state;
    }
  } catch (e) {
    row.crash = `${a[0]} vs ${b[0]} seed ${seed}: ${(e as Error).stack?.split("\n").slice(0, 3).join(" | ")}`;
  }
  row.turns = s.turn;
  if (s.phase === "finished") {
    row.winner = s.winner as Row["winner"];
    row.reason = String(s.winReason);
  }
  return row;
}

async function main() {
  if (child) {
    const pack = packJson as unknown as CardPack, index = packIndex(pack);
    const metas = META_DECKS.map((d): [string, DeckSpec] => {
      const { spec, defs } = pinDeck(pack, metaList(d), index);
      registerPinned(defs);
      return [d.id, spec];
    });
    const all: [string, DeckSpec][] = [...metas, ...DECK_IDS.map((id): [string, DeckSpec] => [id, id])];
    const pairs = metas.flatMap((a, i) => all.filter((_, j) => j > i).flatMap((b) => [[a, b], [b, a]] as const));
    const end = Date.now() + Number(secs) * 1000;
    // Every worker takes its own share of the pairs, shuffled by a fixed step so each deck comes up early.
    for (let k = Number(child) - 1; Date.now() < end; k += Number(of)) {
      const [a, b] = pairs[(k * 37) % pairs.length];
      console.log(JSON.stringify(play(a, b, 1000 + k)));
    }
    return;
  }
  const n = Math.max(1, Number(process.env.PROCS ?? availableParallelism() - 4));
  const rows: Row[] = [];
  await Promise.all(Array.from({ length: n }, (_, i) => new Promise<void>((done) => {
    const p = spawn(process.execPath, [...process.execArgv, process.argv[1], secs, level, String(i + 1), String(n)], { stdio: ["ignore", "pipe", "inherit"] });
    let buf = "";
    p.stdout.on("data", (d) => { buf += d; });
    p.on("close", () => { for (const l of buf.split("\n")) if (l) rows.push(JSON.parse(l)); done(); });
  })));
  console.log(`${rows.length} games, ${rows.filter((r) => r.winner === "open").length} open, ${rows.filter((r) => r.crash).length} crashed, ${rows.reduce((x, r) => x + r.refused, 0)} moves refused, slowest move ${Math.round(Math.max(...rows.map((r) => r.slowest)))} ms`);
  for (const r of rows) if (r.crash) console.log(`✗ ${r.crash}`);
  for (const id of [...META_DECKS.map((d) => d.id), ...DECK_IDS]) {
    const mine = rows.flatMap((r) => ([0, 1] as const).filter((p) => r.decks[p] === id).map((p) => ({ r, p })));
    const count = (xs: string[]) => Object.entries(xs.reduce<Record<string, number>>((m, x) => ({ ...m, [x]: (m[x] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(", ");
    const won = mine.filter(({ r, p }) => r.winner === p), lost = mine.filter(({ r, p }) => r.winner === 1 - p);
    const attacks: Record<string, number> = {};
    for (const { r, p } of mine) for (const [k, v] of Object.entries(r.attacks[p])) attacks[k] = (attacks[k] ?? 0) + v;
    const none = mine.filter(({ r, p }) => !Object.keys(r.attacks[p]).length).length;
    console.log(`${id.padEnd(11)} ${won.length}/${mine.length} won · ${(mine.reduce((x, { r }) => x + r.turns, 0) / mine.length).toFixed(0)} turns · never attacked ${none} · won by ${count(won.map(({ r }) => r.reason)) || "-"} · lost by ${count(lost.map(({ r }) => r.reason)) || "-"}\n            ${Object.entries(attacks).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${k} ${v}`).join(", ")}`);
  }
}
void main();
