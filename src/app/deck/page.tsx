import type { Metadata } from "next";
import { DeckBuilder } from "@/client/ui/builder/DeckBuilder";

export const metadata: Metadata = { title: "Deck saya · Mega Arena" };

export default function DeckPage() {
  return <DeckBuilder />;
}
