import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageFade } from "@/client/ui/PageFade";
import { DeckEditorPage } from "@/client/ui/builder/DeckEditor";
import { listHref, safeBack } from "@/client/ui/builder/links";

export const metadata: Metadata = { title: "Ubah deck · Mega Arena" };

/** `?id=`: a deck in this browser, or a new id for a new one. */
export default async function DeckEditPage({ searchParams }: { searchParams: Promise<{ id?: string | string[]; back?: string | string[] }> }) {
  const { id, back } = await searchParams;
  if (typeof id !== "string" || !/^[\w-]{1,64}$/.test(id)) redirect(listHref(safeBack(back)));
  return <PageFade><DeckEditorPage key={id} id={id} back={safeBack(back)} /></PageFade>;
}
