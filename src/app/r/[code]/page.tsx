"use client";
import { use } from "react";
import { PageFade } from "@/client/ui/PageFade";
import { RoomScreen } from "@/client/ui/RoomScreen";

export default function RoomPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params);
  return <PageFade><RoomScreen code={code.toUpperCase()} /></PageFade>;
}
