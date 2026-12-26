import type { Metadata } from "next";
import { PageFade } from "@/client/ui/PageFade";
import { safeBack } from "@/client/ui/builder/links";
import { loadShare } from "@/server/load-share";
import { Practice } from "@/client/ui/practice/Practice";

export const metadata: Metadata = { title: "Lawan komputer · Mega Arena", description: "Latihan TCG Pokémon lawan komputer, dengan tiga tingkat kesulitan." };

/** `?deck=`: try this deck of yours from the editor (`?back=` is the editor's own way back). `?link=`: try a shared one. */
export default async function PracticePage({ searchParams }: { searchParams: Promise<{ deck?: string | string[]; link?: string | string[]; back?: string | string[] }> }) {
  const { deck, link, back } = await searchParams;
  // Can't be loaded: a normal game against the computer.
  const list = typeof link === "string" ? await loadShare(link).catch(() => null) : null;
  return <PageFade><Practice deckId={typeof deck === "string" ? deck : undefined} back={safeBack(back)} shared={list ? { id: link as string, list } : undefined} /></PageFade>;
}
