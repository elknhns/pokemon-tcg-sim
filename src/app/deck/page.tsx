import type { Metadata } from "next";
import { PageFade } from "@/client/ui/PageFade";
import { DeckBuilder } from "@/client/ui/builder/DeckBuilder";

export const metadata: Metadata = { title: "Deck saya · Mega Arena", description: "Susun deck TCG Pokémon sendiri dari 1.900+ kartu berbahasa Indonesia." };

/** `?back=/r/CODE`: where the back button goes (the page that opened the builder). Only paths on this site. */
const safeBack = (b: string | undefined) => (b && b.startsWith("/") && !b.startsWith("//") && !b.includes("\\") ? b : "/");

export default async function DeckPage({ searchParams }: { searchParams: Promise<{ back?: string }> }) {
  const { back } = await searchParams;
  return <PageFade><DeckBuilder back={safeBack(back)} /></PageFade>;
}
