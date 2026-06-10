import { DeckSelect, type DeckSummary } from "@/components/DeckSelect";
import { PREBUILT_DECKS } from "@/data/decks";

export default function HomePage() {
  const decks: DeckSummary[] = PREBUILT_DECKS.map((d) => ({
    id: d.id,
    name: d.name,
    description: d.description,
    theme: d.theme,
  }));

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-8 px-4 py-12">
      <header className="flex flex-col gap-2 text-center">
        <h1 className="text-3xl font-bold tracking-tight text-amber-300">
          Pokémon TCG Simulator
        </h1>
        <p className="text-sm text-slate-400">
          Standard format · Regulation G &amp; H · Pick a deck for each player and battle.
        </p>
      </header>
      <DeckSelect decks={decks} />
    </main>
  );
}
