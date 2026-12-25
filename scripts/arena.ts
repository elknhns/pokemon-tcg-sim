/**
 * Two bot settings against each other: how much stronger is one? Both play the same deck (a good matchup
 * would hide everything else), and every deal is played twice with seats swapped.
 *   npx tsx scripts/arena.ts '{"tries":300}' '{"tries":100}' [seconds] [firstSeed]
 *   To measure a change to the bot itself: FOE_BOT=/path/to/old/bot.ts, which the second one then plays with (keep the
 *   copy anywhere; its "@/" imports need --tsconfig). DECKS=festival,alakazam picks the decks (official or tournament).
 *   Judge by a run of 200 games or more (± 6): among several small runs, the best one is mostly luck.
 * Runs until the time is up and prints wins for the first one, with a 95% interval.
 */
import { spawn } from "node:child_process";
import { availableParallelism } from "node:os";
import { Bot, actorOf, type BotLimits } from "../src/bot/bot";
import packJson from "../src/data/generated/cardpack.json";
import { META_DECKS, metaList } from "../src/data/meta-decks";
import { applyAction, createGame, DECK_IDS, legalActions, type PlayerId } from "../src/engine";
import type { DeckSpec } from "../src/engine/deck";
import { pinDeck, registerPinned, type CardPack } from "../src/engine/platform/cardpack";

const [a = "{}", b = "{}", secs = "50", first = "1", child] = process.argv.slice(2);

const DECKS = process.env.DECKS?.split(",") ?? [...DECK_IDS];
const specs: Record<string, DeckSpec> = Object.fromEntries(DECK_IDS.map((id) => [id, id]));
const deckAt = (seed: number) => DECKS[seed % DECKS.length];

type BotClass = typeof Bot;
function game(seed: number, limits: [BotLimits, BotLimits], kinds: [BotClass, BotClass], ms: [number, number], moves: [number, number]): PlayerId | "draw" {
  let s = createGame({ decks: [specs[deckAt(seed)], specs[deckAt(seed)]], seed }).state;
  const bots = [new kinds[0](0, seed * 2 + 1, limits[0]), new kinds[1](1, seed * 2 + 2, limits[1])];
  for (let i = 0; i < 900 && s.phase !== "finished"; i++) {
    const who = actorOf(s), t = performance.now();
    const act = bots[who].choose(s);
    ms[who] += performance.now() - t; moves[who]++;
    let r = applyAction(s, who, act);
    if (!r.ok) r = applyAction(s, who, legalActions(s, who).find((x) => x.type !== "concede")!);
    if (!r.ok) return "draw";
    s = r.state;
  }
  return s.phase === "finished" && s.winner !== null && s.winner !== undefined ? s.winner : "draw";
}

async function main() {
  if (child) {
    const A = JSON.parse(a) as BotLimits, B = JSON.parse(b) as BotLimits;
    const Foe = process.env.FOE_BOT ? ((await import(process.env.FOE_BOT)) as { Bot: BotClass }).Bot : Bot;
    for (const d of META_DECKS) {
      if (!DECKS.includes(d.id)) continue;
      const { spec, defs } = pinDeck(packJson as unknown as CardPack, metaList(d));
      registerPinned(defs);
      specs[d.id] = spec;
    }
    const end = Date.now() + Number(secs) * 1000;
    // Pairs only: a deal played once would favour whoever had the better deck.
    for (let seed = Number(first); Date.now() < end; seed++) {
      const t = [0, 0] as [number, number], n = [0, 0] as [number, number];
      const t2 = [0, 0] as [number, number], n2 = [0, 0] as [number, number];
      const one = game(seed, [A, B], [Bot, Foe], t, n), two = game(seed, [B, A], [Foe, Bot], t2, n2);
      const pts = (one === 0 ? 1 : one === "draw" ? 0.5 : 0) + (two === 1 ? 1 : two === "draw" ? 0.5 : 0);
      console.log(JSON.stringify({ deck: deckAt(seed), open: +(one === "draw") + +(two === "draw"), pts, msA: t[0] + t2[1], msB: t[1] + t2[0], nA: n[0] + n2[1], nB: n[1] + n2[0] }));
    }
  } else {
    const rows: { deck: string; open: number; pts: number; msA: number; msB: number; nA: number; nB: number }[] = [];
    await Promise.all(Array.from({ length: Math.max(1, Number(process.env.PROCS ?? availableParallelism() - 3)) }, (_, i) => new Promise<void>((done) => {
      const p = spawn(process.execPath, [...process.execArgv, process.argv[1], a, b, secs, String(Number(first) + i * 10_001), "child"], { stdio: ["ignore", "pipe", "inherit"] });
      let buf = "";
      p.stdout.on("data", (d) => { buf += d; });
      p.on("close", () => { for (const l of buf.split("\n")) if (l) rows.push(JSON.parse(l)); done(); });
    })));
    const sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((n, r) => n + f(r), 0);
    const mean = sum((r) => r.pts) / rows.length / 2;
    const sd = Math.sqrt(sum((r) => (r.pts / 2 - mean) ** 2) / Math.max(1, rows.length - 1) / rows.length);
    console.log(`${a}\n  vs ${b}\n  wins ${(mean * 100).toFixed(1)}% ± ${(196 * sd).toFixed(1)} in ${rows.length * 2} games · ms per move ${(sum((r) => r.msA) / sum((r) => r.nA)).toFixed(0)} vs ${(sum((r) => r.msB) / sum((r) => r.nB)).toFixed(0)}`);
    console.log(`  ${DECKS.map((d) => { const x = rows.filter((r) => r.deck === d); return `${d} ${Math.round(x.reduce((n, r) => n + r.pts, 0) / x.length * 50)}% of ${x.length * 2}`; }).join(" · ")} · unfinished ${sum((r) => r.open)}`);
  }
}
void main();
