/** A shared deck, for pages rendered on the server. */
import { cache } from "react";
import { cleanDeckList, type DeckList } from "@/engine/deck";
import { PARTY_ORIGIN } from "@/party-origin";
import { isShareId } from "./share-id";

/** Null when there's no such deck; throws when the server can't be asked. Asked once per page view, title and page together. */
export const loadShare = cache(async (id: string): Promise<DeckList | null> => {
  if (!isShareId(id)) return null;
  const res = await fetch(`${PARTY_ORIGIN}/api/shares/${id}`, { cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Shared deck: the server answered ${res.status}`);
  return cleanDeckList(((await res.json()) as { list?: unknown }).list);
});
