/**
 * The problems players ran into (src/server/reports.ts), read from the accounts database with your wrangler login.
 *   npm run reports                 the list, latest first
 *   npm run reports -- show 12      one report: stack, device, cards on the board
 *   npm run reports -- replay 12    play its last action again on this code, to see the bug or that it's gone
 * Add --local for the local worker's database.
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { applyAction, legalActions, type GameState, type PlayerId } from "@/engine";
import { inPlay } from "@/engine/core";
import { registerPinned } from "@/engine/platform/cardpack";
import type { Report } from "@/server/reports";

const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const where = process.argv.includes("--local") ? "--local" : "--remote";
const [command = "list", id = ""] = args;

function sql<T>(query: string): T[] {
  const out = execFileSync("npx", ["wrangler", "d1", "execute", "DB", where, "--json", "--config", "party/wrangler.jsonc", "--command", query],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "inherit"] });
  return (JSON.parse(out.slice(out.indexOf("["))) as { results: T[] }[])[0].results;
}
const when = (t: number) => new Date(t).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" });

function load(): Report {
  if (!/^\d+$/.test(id)) throw new Error("Which one? Give its number from the list.");
  const [row] = sql<{ sample: string }>(`SELECT hex(sample) AS sample FROM error_reports WHERE rowid = ${id}`);
  if (!row) throw new Error(`No report ${id}`);
  return JSON.parse(gunzipSync(Buffer.from(row.sample, "hex")).toString()) as Report;
}

function boardLines(s: GameState): string[] {
  const name = (uid: string) => s.cards[uid].key;
  return [`turn ${s.turn}, ${s.phase}, player ${s.current} to move${s.pending.length ? `, waiting for ${s.pending.map((p) => `${p.kind} (player ${p.player})`).join(", ")}` : ""}`,
    ...s.players.map((p, i) => `player ${i}: ${inPlay(p).map((m) => `${name(m.stack.at(-1)!)}${m.damage ? ` -${m.damage}` : ""}`).join(", ") || "no Pokémon"} | hand ${p.hand.length}, deck ${p.deck.length}, prizes ${p.prizes.length}`)];
}

if (command === "list") {
  const rows = sql<{ n: number; kind: string; build: string; message: string; count: number; last_at: number }>(
    "SELECT rowid AS n, kind, build, message, count, last_at FROM error_reports ORDER BY last_at DESC LIMIT 50");
  if (!rows.length) console.log("No problems reported.");
  for (const r of rows) console.log(`${String(r.n).padStart(4)}  ${when(r.last_at)}  ${String(r.count).padStart(4)}×  ${r.kind.padEnd(7)}  ${r.build}  ${r.message.slice(0, 140)}`);
} else {
  const r = load();
  if (r.pinned) registerPinned(r.pinned);
  if (command === "show") {
    console.log(`${r.kind}: ${r.message}\n${[r.path, r.device].filter(Boolean).join(" · ")}\n`);
    if (r.action) console.log(`player ${r.player ?? "?"} did ${JSON.stringify(r.action)}`);
    if (r.state) console.log(boardLines(r.state).join("\n"));
    if (r.stack) console.log(`\n${r.stack}`);
    const file = join(tmpdir(), `tcg-report-${id}.json`);
    writeFileSync(file, JSON.stringify(r, null, 1));
    console.log(`\nAll of it: ${file}`);
  } else if (command === "replay") {
    if (!r.state) throw new Error("This report has no game to replay (an online page only knows its own view).");
    console.log(boardLines(r.state).join("\n"));
    if (r.action && r.player !== undefined) {
      console.log(`\nplayer ${r.player} does ${JSON.stringify(r.action)}`);
      const res = applyAction(r.state, r.player, r.action); // throws again if it isn't fixed: the stack has this code's lines
      if (!res.ok) console.log(`Turned down: ${res.error}`);
      else console.log(["It works:", ...boardLines(res.state), `player 0 can do ${legalActions(res.state, 0).length} things, player 1 ${legalActions(res.state, 1).length}`].join("\n"));
    } else for (const p of [0, 1] as PlayerId[]) console.log(`player ${p} can do ${legalActions(r.state, p).length} things`);
  } else throw new Error(`Unknown command ${command}`);
}
