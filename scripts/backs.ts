/**
 * Uploaded card backs that players reported, read from the accounts database with your wrangler login.
 *   npm run backs                 the ones to look at, most reported first
 *   npm run backs -- show 3       save the picture to a file, to look at it
 *   npm run backs -- delete 3     delete the picture for good; decks that use it get the standard back
 *   npm run backs -- ok 3         nothing wrong with it: take it off the list, also when it's reported again
 * Add --local for the local worker's database.
 */
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { args, sql, when } from "./d1";

const [command = "list", n = ""] = args;

if (command === "list") {
  const rows = sql<{ n: number; count: number; last_at: number; username: string; pictures: number }>(
    `SELECT r.rowid AS n, r.count, r.last_at, u.username, (SELECT COUNT(*) FROM card_backs WHERE user_id = u.id) AS pictures
     FROM back_reports r JOIN card_backs b ON b.id = r.back JOIN users u ON u.id = b.user_id
     WHERE r.reviewed_at IS NULL ORDER BY r.count DESC, r.last_at DESC LIMIT 50`);
  if (!rows.length) console.log("No reported pictures.");
  for (const r of rows) console.log(`${String(r.n).padStart(4)}  ${when(r.last_at)}  ${String(r.count).padStart(4)}×  ${r.username} (${r.pictures} pictures)`);
} else {
  if (!/^\d+$/.test(n)) throw new Error("Which one? Give its number from the list.");
  const [row] = sql<{ back: string; image: string; username: string }>(
    `SELECT r.back, hex(b.image) AS image, u.username FROM back_reports r JOIN card_backs b ON b.id = r.back JOIN users u ON u.id = b.user_id WHERE r.rowid = ${n}`);
  if (!row || !/^u-[0-9a-f]{32}$/.test(row.back)) throw new Error(`No reported picture ${n}`);
  if (command === "show") {
    const file = join(tmpdir(), `tcg-back-${n}.jpg`);
    writeFileSync(file, Buffer.from(row.image, "hex"));
    console.log(`By ${row.username}: ${file}`);
  } else if (command === "delete") {
    sql(`DELETE FROM card_backs WHERE id = '${row.back}'`);
    console.log(`Deleted ${row.username}'s picture. Browsers that already loaded it can show it for up to a day.`);
  } else if (command === "ok") {
    sql(`UPDATE back_reports SET reviewed_at = ${Date.now()} WHERE back = '${row.back}'`);
    console.log("Off the list.");
  } else throw new Error(`Unknown command ${command}`);
}
