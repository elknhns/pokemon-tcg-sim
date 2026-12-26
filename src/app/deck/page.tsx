import type { Metadata } from "next";
import { PageFade } from "@/client/ui/PageFade";
import { DeckListPage } from "@/client/ui/builder/DeckList";
import { safeBack } from "@/client/ui/builder/links";

export const metadata: Metadata = { title: "Deck saya · Mega Arena", description: "Susun deck TCG Pokémon sendiri dari 2.000+ kartu berbahasa Indonesia." };

export default async function DeckPage({ searchParams }: { searchParams: Promise<{ back?: string | string[] }> }) {
  const { back } = await searchParams;
  return <PageFade><DeckListPage back={safeBack(back)} /></PageFade>;
}
