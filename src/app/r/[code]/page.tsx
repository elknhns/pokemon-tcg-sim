import type { Metadata } from "next";
import { PageFade } from "@/client/ui/PageFade";
import { RoomScreen } from "@/client/ui/RoomScreen";
import { isCode } from "@/server/room-code";

type Props = { params: Promise<{ code: string }> };

/** What a friend sees in the chat when the link is shared. Only a real code is repeated: anyone can write a link. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const code = (await params).code.toUpperCase();
  return {
    title: isCode(code) ? `Ayo main! Room ${code} · Mega Arena` : "Ayo main! · Mega Arena",
    description: "Kamu diajak main TCG Pokémon. Buka linknya, pilih deck, lalu langsung tanding. Gratis, tanpa akun.",
  };
}

export default async function RoomPage({ params }: Props) {
  const { code } = await params;
  return <PageFade><RoomScreen code={code.toUpperCase()} /></PageFade>;
}
