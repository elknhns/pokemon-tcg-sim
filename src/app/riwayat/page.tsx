import type { Metadata } from "next";
import { PageFade } from "@/client/ui/PageFade";
import { History } from "@/client/ui/history/History";

export const metadata: Metadata = { title: "Riwayat · Mega Arena" };

export default function HistoryPage() {
  return <PageFade><History /></PageFade>;
}
