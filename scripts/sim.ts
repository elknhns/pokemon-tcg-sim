/**
 * Plays random-policy games (all card effects on) for every deck
 * pairing and prints a summary. Usage: npm run sim [-- gamesPerPair]
 */

import type { DeckId } from "../src/data/card-data";
import { playRandomGame } from "../src/engine/simulate";

const DECKS: DeckId[] = ["charizard", "gardevoir", "sharpedo", "dragonite"];
const games = Number(process.argv[2] ?? 20);

let failures = 0;
const used: Record<string, number> = {};
console.log(`pairing                 games  avgTurns  p0win  p1win  draw  reasons`);
for (const a of DECKS) {
  for (const b of DECKS) {
    const reasons: Record<string, number> = {};
    let turns = 0;
    const wins = { 0: 0, 1: 0, draw: 0 };
    for (let i = 1; i <= games; i++) {
      const r = playRandomGame({ decks: [a, b], seed: i * 7919 });
      if (r.violations.length || r.state.phase !== "finished") {
        failures++;
        console.error(`✗ ${a} vs ${b} seed ${i * 7919}:`, r.violations[0] ?? "did not finish");
        continue;
      }
      turns += r.turns;
      for (const [k, v] of Object.entries(r.used)) used[k] = (used[k] ?? 0) + v;
      wins[r.state.winner!]++;
      reasons[r.state.winReason!] = (reasons[r.state.winReason!] ?? 0) + 1;
    }
    const label = `${a} vs ${b}`.padEnd(22);
    const reasonText = Object.entries(reasons).map(([k, v]) => `${k}:${v}`).join(" ");
    console.log(`${label}  ${String(games).padStart(5)}  ${(turns / games).toFixed(1).padStart(8)}  ${String(wins[0]).padStart(5)}  ${String(wins[1]).padStart(5)}  ${String(wins.draw).padStart(4)}  ${reasonText}`);
  }
}
const rows = Object.entries(used).sort((x, y) => y[1] - x[1]);
console.log(`\ncard text used (${rows.length} distinct):`);
console.log(rows.map(([k, v]) => `${k}:${v}`).join("  "));
process.exit(failures ? 1 : 0);
