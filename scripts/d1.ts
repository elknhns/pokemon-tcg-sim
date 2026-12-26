/** The accounts database from a script, with your wrangler login. `--local`: the local worker's. */
import { execFileSync } from "node:child_process";

const where = process.argv.includes("--local") ? "--local" : "--remote";
/** The arguments without the flags. */
export const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));

export function sql<T>(query: string): T[] {
  const out = execFileSync("npx", ["wrangler", "d1", "execute", "DB", where, "--json", "--config", "party/wrangler.jsonc", "--command", query],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "inherit"] });
  return (JSON.parse(out.slice(out.indexOf("["))) as { results: T[] }[])[0].results;
}
export const when = (t: number) => new Date(t).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" });
