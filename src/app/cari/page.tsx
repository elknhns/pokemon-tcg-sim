import type { Metadata } from "next";
import { FindOpponent } from "@/client/ui/find/FindOpponent";
import { PageFade } from "@/client/ui/PageFade";

export const metadata: Metadata = { title: "Cari lawan · Mega Arena" };

export default function FindPage() {
  return <PageFade><FindOpponent /></PageFade>;
}
