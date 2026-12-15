"use client";
import { use } from "react";
import { RoomScreen } from "@/client/ui/RoomScreen";

export default function RoomPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params);
  return <RoomScreen code={code.toUpperCase()} />;
}
