import type { Metadata } from "next";
import { PageFade } from "@/client/ui/PageFade";
import { Tutorial } from "@/client/ui/tutorial/Tutorial";

export const metadata: Metadata = { title: "Belajar bermain · Mega Arena", description: "Belajar TCG Pokémon sambil main: satu game pendek yang dipandu langkah demi langkah." };

export default function TutorialPage() {
  return <PageFade><Tutorial /></PageFade>;
}
