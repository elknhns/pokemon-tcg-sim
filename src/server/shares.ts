/**
 * Decks shared by link. Anyone can share one, without an account: only decks that can be played are kept,
 * the same one is kept once, and new ones are capped per hour, so the table can't be filled with anything else.
 *   POST /api/shares       {list}  → {id}
 *   GET  /api/shares/<id>          → {list}
 */
import packJson from "@/data/generated/cardpack.json";
import { cleanDeckList } from "@/engine/deck";
import { checkDeck, packIndex, type CardPack } from "@/engine/platform/cardpack";
import { isShareId, shareId } from "./share-id";

export interface ShareStore {
  /** The deck list's JSON. */
  share(id: string): Promise<string | null>;
  /** False (and nothing stored) when `max` were added after `since` already. */
  addShare(id: string, list: string, at: number, since: number, max: number): Promise<boolean>;
}

/** New decks per hour, from everyone together. */
export const SHARES_PER_HOUR = 300;
const BODY_MAX = 16 * 1024;

const pack = packJson as unknown as CardPack;
const index = packIndex(pack);
const json = (body: unknown, status = 200, cache = "no-store") =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": cache } });

export async function handleShare(req: Request, store: ShareStore, now: number): Promise<Response> {
  const path = new URL(req.url).pathname;
  if (req.method === "GET") {
    const id = path.replace(/^\/api\/shares\//, "");
    const list = isShareId(id) ? await store.share(id) : null;
    return list ? json({ list: JSON.parse(list) as unknown }) : json({ error: "Deck tidak ditemukan." }, 404);
  }
  if (req.method !== "POST" || path !== "/api/shares") return json({ error: "Tidak ditemukan" }, 404);
  // Asking for application/json means another site's form can't post here.
  const text = req.headers.get("Content-Type")?.startsWith("application/json") ? await req.text() : "";
  let raw: unknown = null;
  try {
    if (text.length <= BODY_MAX) raw = JSON.parse(text);
  } catch { /* not JSON: refused below */ }
  const list = cleanDeckList((raw as { list?: unknown } | null)?.list);
  if (!list) return json({ error: "Deck tidak valid." }, 400);
  if (checkDeck(pack, list, index).length) return json({ error: "Deck belum legal, jadi belum bisa dibagikan." }, 400);
  const body = JSON.stringify(list);
  const id = await shareId(body);
  if (!(await store.share(id)) && !(await store.addShare(id, body, now, now - 60 * 60_000, SHARES_PER_HOUR))) {
    return json({ error: "Terlalu banyak deck dibagikan saat ini. Coba lagi nanti." }, 429);
  }
  return json({ id });
}

/** For tests. */
export class MemoryShareStore implements ShareStore {
  rows = new Map<string, { list: string; at: number }>();
  async share(id: string) {
    return this.rows.get(id)?.list ?? null;
  }
  async addShare(id: string, list: string, at: number, since: number, max: number) {
    if ([...this.rows.values()].filter((r) => r.at > since).length >= max) return false;
    this.rows.set(id, { list, at });
    return true;
  }
}
