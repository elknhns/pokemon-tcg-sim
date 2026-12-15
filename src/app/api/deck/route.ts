/**
 * Resolves a pre-built deck id to its full CardDef[]. Used by online play so
 * both clients can fetch *both* decks (the heavy card database stays on the
 * server; only the ~60 resolved cards per deck cross the wire).
 *
 * GET /api/deck?id=charizard-ex
 */

import { PREBUILT_DECKS, getDeck } from "@/legacy/data/decks";
import { expandDeck } from "@/legacy/data/buildDeck";

export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id");
  if (!id || !PREBUILT_DECKS.some((d) => d.id === id)) {
    return Response.json({ error: "Unknown deck id" }, { status: 400 });
  }
  return Response.json({ id, cards: expandDeck(getDeck(id)) });
}
