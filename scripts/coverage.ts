/** Prints card-effect coverage for the 4 decks; exits 1 if anything is missing. `npm run coverage:cards` */
import { coverage } from "../src/engine/effects/coverage";

const rows = coverage().sort((a, b) => a.status.localeCompare(b.status) || a.key.localeCompare(b.key));
for (const r of rows) {
  const mark = r.status === "implemented" ? "✓" : r.status === "vanilla" ? "·" : "✗";
  console.log(`${mark} ${r.status.padEnd(11)} ${r.key}${r.missing.length ? `  — ${r.missing.join(", ")}` : ""}`);
}
const done = rows.filter((r) => r.status !== "missing").length;
console.log(`\n${done}/${rows.length} cards covered (${rows.filter((r) => r.status === "implemented").length} scripted, ${rows.filter((r) => r.status === "vanilla").length} vanilla, 0 custom)`);
process.exit(done === rows.length ? 0 : 1);
