import type { Metadata } from "next";
import { PageFade } from "@/client/ui/PageFade";
import { Practice } from "@/client/ui/practice/Practice";

export const metadata: Metadata = { title: "Lawan komputer · Mega Arena" };

export default function PracticePage() {
  return <PageFade><Practice /></PageFade>;
}
