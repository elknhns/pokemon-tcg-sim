/** The picture a shared deck's link shows in a chat: its main card, two more of its Pokémon, and its name. */
import { ImageResponse } from "next/og";
import sharp from "sharp";
import packJson from "@/data/generated/cardpack.json";
import { coverOf, type DeckList } from "@/engine/deck";
import { packIndex, type CardPack } from "@/engine/platform/cardpack";
import { loadShare } from "@/server/load-share";

export const alt = "Kartu utama deck yang dibagikan";
export const size = { width: 1200, height: 630 };
export const contentType = "image/jpeg";

const index = packIndex(packJson as unknown as CardPack);
const SITE = process.env.VERCEL_ENV ? "https://pokemon-tcg-sim-id.vercel.app" : `http://localhost:${process.env.PORT ?? 3000}`;

/** Through the site's own image route: art comes from several places, and that one keeps copies. */
async function art(key: string): Promise<string | null> {
  const src = index.get(key)?.art?.image;
  if (!src) return null;
  try {
    const res = await fetch(`${SITE}/_next/image?url=${encodeURIComponent(src)}&w=640&q=75`, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return null;
    // The renderer reads no WebP.
    const jpeg = await sharp(await res.arrayBuffer()).resize(380).jpeg({ quality: 90 }).toBuffer();
    return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
  } catch {
    return null;
  }
}

/** The main card, then the deck's biggest other Pokémon. */
function faces(list: DeckList): string[] {
  const mon = (k: string) => { const d = index.get(k)?.data; return d?.category === "Pokemon" ? d : undefined; };
  const cover = coverOf(list, (k) => !!mon(k));
  const names = new Set([cover && index.get(cover)?.data.nameEn]);
  const rest = list.cards.map((c) => c.key).filter((k) => mon(k)).sort((a, b) => mon(b)!.hp - mon(a)!.hp)
    .filter((k) => !names.has(mon(k)!.nameEn) && names.add(mon(k)!.nameEn));
  return [...(cover ? [cover] : []), ...rest].slice(0, 3);
}

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const list = await loadShare((await params).id.toLowerCase()).catch(() => null);
  const wanted = list ? faces(list) : [];
  const cards = await Promise.all(wanted.map(art));
  const card = (src: string | null | undefined, w: number, left: number, top: number, turn: number) => src && (
    // eslint-disable-next-line jsx-a11y/alt-text -- drawn into a picture, not a page
    <img src={src} width={w} height={(w * 88) / 63} style={{ position: "absolute", left, top, borderRadius: w * 0.05, transform: `rotate(${turn}deg)`, boxShadow: "0 12px 40px rgba(0,0,0,.6)" }} />
  );
  const png = await new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", background: "radial-gradient(circle at 74% 50%, #3B2F6B 0%, #1B2440 50%, #0B1020 100%)", color: "#EEF1F8" }}>
      <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", width: 560, paddingLeft: 64, gap: 18 }}>
        <div style={{ fontSize: 30, color: "#A7B0C6" }}>Mega Arena</div>
        <div style={{ fontSize: (list?.name.length ?? 0) > 16 ? 60 : 76, lineHeight: 1.08, color: "#F5C443", wordBreak: "break-word" }}>{list?.name ?? "Deck TCG Pokémon"}</div>
        <div style={{ fontSize: 32, lineHeight: 1.35 }}>Lihat 60 kartunya, salin, atau langsung coba</div>
      </div>
      {card(cards[2], 270, 905, 140, 12)}
      {card(cards[1], 270, 610, 140, -12)}
      {card(cards[0], 345, 722, 74, 0)}
    </div>, size).arrayBuffer();
  // Under 300 KB, or WhatsApp leaves it out: a PNG of card art isn't.
  const jpeg = await sharp(png).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
  // The deck never changes. One drawn without its cards is tried again soon.
  const whole = list && cards.every(Boolean);
  return new Response(new Uint8Array(jpeg), { headers: { "Content-Type": contentType, "Cache-Control": whole ? "public, max-age=86400, s-maxage=604800" : "public, max-age=60" } });
}
