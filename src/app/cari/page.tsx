import type { Metadata } from "next";
import { FindOpponent } from "@/client/ui/find/FindOpponent";
import { PageFade } from "@/client/ui/PageFade";

export const metadata: Metadata = { title: "Cari lawan · Mega Arena", description: "Ketuk sekali, dan kamu langsung dipertemukan dengan pemain lain yang sedang mencari lawan." };

export default function FindPage() {
  return <PageFade><FindOpponent /></PageFade>;
}
