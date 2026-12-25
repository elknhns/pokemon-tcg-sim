import type { Metadata } from "next";
import { PageFade } from "@/client/ui/PageFade";
import { Practice } from "@/client/ui/practice/Practice";

export const metadata: Metadata = { title: "Lawan komputer · Mega Arena", description: "Latihan TCG Pokémon lawan komputer, dengan tiga tingkat kesulitan." };

export default function PracticePage() {
  return <PageFade><Practice /></PageFade>;
}
