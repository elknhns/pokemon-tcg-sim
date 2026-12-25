import type { Metadata } from "next";
import { PageFade } from "@/client/ui/PageFade";
import { Stats } from "@/client/ui/stats/Stats";

export const metadata: Metadata = { title: "Statistik deck · Mega Arena", description: "Seberapa sering tiap deck menang, dan lawan deck apa saja." };

export default function StatsPage() {
  return <PageFade><Stats /></PageFade>;
}
