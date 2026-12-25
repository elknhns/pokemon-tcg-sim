import type { Metadata } from "next";
import { PageFade } from "@/client/ui/PageFade";
import { Tutorial } from "@/client/ui/tutorial/Tutorial";

export const metadata: Metadata = { title: "Belajar bermain · Mega Arena" };

export default function TutorialPage() {
  return <PageFade><Tutorial /></PageFade>;
}
