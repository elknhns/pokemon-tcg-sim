/**
 * Two bot settings against each other: how much stronger is one? Both play the same deck (a good matchup
 * would hide everything else), and every deal is played twice with seats swapped.
 *   npx tsx scripts/arena.ts '{"tries":300}' '{"tries":100}' [seconds] [firstSeed]
 *   To measure a change to the bot itself, give one side a copy of the old bot.ts. Judge by a run of 200 games or more
 *   (± 6): among several small runs, the best one is mostly luck.
 * Runs until the time is up and prints wins for the first one, with a 95% interval.
 */
import { spawn } from "node:child_process";
import { availableParallelism } from "node:os";
import { Bot, actorOf, type BotLimits } from "../src/bot/bot";
import { applyAction, createGame, DECK_IDS, legalActions, type PlayerId } from "../src/engine";

const [a = "{}", b = "{}", secs = "50", first = "1", child] = process.argv.slice(2);

function game(seed: number, limits: [BotLimits, BotLimits], ms: [number, number], moves: [number, number]): PlayerId | "draw" {
  let s = createGame({ decks: [DECK_IDS[seed % 4], DECK_IDS[seed % 4]], seed }).state;
  const bots = [new Bot(0, seed * 2 + 1, limits[0]), new Bot(1, seed * 2 + 2, limits[1])];
  for (let i = 0; i < 400 && s.phase !== "finished"; i++) {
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
    const end = Date.now() + Number(secs) * 1000;
    // Pairs only: a deal played once would favour whoever had the better deck.
    for (let seed = Number(first); Date.now() < end; seed++) {
      const t = [0, 0] as [number, number], n = [0, 0] as [number, number];
      const t2 = [0, 0] as [number, number], n2 = [0, 0] as [number, number];
      const one = game(seed, [A, B], t, n), two = game(seed, [B, A], t2, n2);
      const pts = (one === 0 ? 1 : one === "draw" ? 0.5 : 0) + (two === 1 ? 1 : two === "draw" ? 0.5 : 0);
      console.log(JSON.stringify({ deck: DECK_IDS[seed % 4], open: +(one === "draw") + +(two === "draw"), pts, msA: t[0] + t2[1], msB: t[1] + t2[0], nA: n[0] + n2[1], nB: n[1] + n2[0] }));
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
    console.log(`  ${DECK_IDS.map((d) => { const x = rows.filter((r) => r.deck === d); return `${d} ${Math.round(x.reduce((n, r) => n + r.pts, 0) / x.length * 50)}%`; }).join(" · ")} · unfinished ${sum((r) => r.open)}`);
  }
}
void main();
