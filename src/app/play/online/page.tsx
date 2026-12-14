import Link from "next/link";
import { OnlineRoom } from "@/legacy/components/game/OnlineRoom";
import type { DeckSummary } from "@/legacy/components/DeckSelect";
import { PREBUILT_DECKS } from "@/legacy/data/decks";

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function OnlinePlayPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const room = (first(params.room) ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const name = first(params.name) ?? "Player";

  // Deck choices happen in-room, so the room only needs the summaries to render
  // the picker; the full card lists are fetched from /api/deck once both lock in.
  const decks: DeckSummary[] = PREBUILT_DECKS.map((d) => ({
    id: d.id,
    name: d.name,
    description: d.description,
    theme: d.theme,
  }));

  return (
    <main className="flex flex-1 flex-col">
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2 text-sm">
        <Link href="/" className="text-amber-300 hover:underline">
          ← Lobby
        </Link>
        <span className="text-slate-400">Online · Room {room || "—"}</span>
      </div>
      {room ? (
        <OnlineRoom roomId={room} name={name} decks={decks} />
      ) : (
        <div className="flex flex-1 items-center justify-center text-sm text-slate-400">
          No Room ID provided.
        </div>
      )}
    </main>
  );
}
