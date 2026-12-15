import Link from "next/link";
import { GameClient } from "@/legacy/components/game/GameClient";
import { PREBUILT_DECKS, getDeck } from "@/legacy/data/decks";
import { expandDeck } from "@/legacy/data/buildDeck";

const DEFAULT = PREBUILT_DECKS[0].id;

function resolveDeckId(value: string | string[] | undefined): string {
  const id = Array.isArray(value) ? value[0] : value;
  return id && PREBUILT_DECKS.some((d) => d.id === id) ? id : DEFAULT;
}

export default async function PlayPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const deck1 = getDeck(resolveDeckId(params.p1));
  const deck2 = getDeck(resolveDeckId(params.p2));

  // Resolve the full card definitions on the server; only these ~120 cards are
  // sent to the client (not the ~2k-card database).
  const p1Cards = expandDeck(deck1);
  const p2Cards = expandDeck(deck2);

  // Seed generated once on the server so SSR and client hydration match.
  const seed = Math.floor(Math.random() * 1_000_000_000);

  return (
    <main className="flex flex-1 flex-col">
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2 text-sm">
        <Link href="/" className="text-amber-300 hover:underline">
          ← Decks
        </Link>
        <span className="text-slate-400">
          {deck1.name} vs {deck2.name}
        </span>
      </div>
      <GameClient
        p1Cards={p1Cards}
        p2Cards={p2Cards}
        names={[deck1.name, deck2.name]}
        seed={seed}
      />
    </main>
  );
}
