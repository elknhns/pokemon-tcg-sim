import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageFade } from "@/client/ui/PageFade";
import { SharedDeckPage } from "@/client/ui/builder/SharedDeck";
import { loadShare } from "@/server/load-share";

type Props = { params: Promise<{ id: string }> };

/** What a friend sees in the chat; the picture is opengraph-image.tsx. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const list = await loadShare((await params).id.toLowerCase()).catch(() => null);
  return {
    title: list ? `Deck ${list.name} · Mega Arena` : "Deck · Mega Arena",
    description: "Lihat 60 kartunya, salin jadi deckmu, atau langsung coba lawan komputer. Gratis, tanpa akun.",
    robots: { index: false }, // the name is whatever a player typed
  };
}

export default async function SharedPage({ params }: Props) {
  const id = (await params).id.toLowerCase();
  const list = await loadShare(id);
  if (!list) notFound();
  return <PageFade><SharedDeckPage id={id} list={list} /></PageFade>;
}
