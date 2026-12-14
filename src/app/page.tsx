import { DeckSelect, type DeckSummary } from "@/legacy/components/DeckSelect";
import { OnlineLobby } from "@/legacy/components/OnlineLobby";
import { PREBUILT_DECKS } from "@/legacy/data/decks";

export default function HomePage() {
  const decks: DeckSummary[] = PREBUILT_DECKS.map((d) => ({
    id: d.id,
    name: d.name,
    description: d.description,
    theme: d.theme,
  }));

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-10 px-4 py-12">
      <header className="flex flex-col gap-2 text-center">
        <h1 className="text-3xl font-bold tracking-tight text-amber-300">
          Pokémon TCG Simulator
        </h1>
        <p className="text-sm text-slate-400">
          Standard format · Regulation G &amp; H · Pick a deck for each player and battle.
        </p>
      </header>

      <section className="flex flex-col gap-4">
        <h2 className="text-center text-sm font-semibold uppercase tracking-widest text-slate-500">
          Local game (hot-seat)
        </h2>
        <DeckSelect decks={decks} />
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="text-center text-sm font-semibold uppercase tracking-widest text-slate-500">
          Online (PvP)
        </h2>
        <OnlineLobby />
      </section>
    </main>
  );
}
