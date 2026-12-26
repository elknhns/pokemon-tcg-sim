import type { Metadata } from "next";
import { PageFade } from "@/client/ui/PageFade";
import { safeBack } from "@/client/ui/builder/links";
import { Practice } from "@/client/ui/practice/Practice";

export const metadata: Metadata = { title: "Lawan komputer · Mega Arena", description: "Latihan TCG Pokémon lawan komputer, dengan tiga tingkat kesulitan." };

/** `?deck=`: try this deck of yours from the editor (`?back=` is the editor's own way back). */
export default async function PracticePage({ searchParams }: { searchParams: Promise<{ deck?: string | string[]; back?: string | string[] }> }) {
  const { deck, back } = await searchParams;
  return <PageFade><Practice deckId={typeof deck === "string" ? deck : undefined} back={safeBack(back)} /></PageFade>;
}
