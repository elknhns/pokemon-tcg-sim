import type { Metadata } from "next";
import { ReplayPage } from "@/client/ui/history/Replay";

export const metadata: Metadata = { title: "Replay · Mega Arena" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ReplayPage id={id} />;
}
