/**
 * The picture shown when a link to the site is shared: src/app/opengraph-image.jpg.
 *   npx tsx scripts/og-image.ts      (on a Mac: the text uses its Avenir Next)
 * Kept under 300 KB: WhatsApp leaves bigger ones out.
 */
import sharp from "sharp";
import { statSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MegaMark } from "../src/client/ui/MegaMark";

const W = 1200, H = 630, OUT = "src/app/opengraph-image.jpg";
/** Back to front: card, centre x/y, height, tilt. */
const CARDS = [
  { src: "gardevoir/004", x: 742, y: 330, h: 372, turn: -13 },
  { src: "sharpedo/003", x: 1072, y: 330, h: 372, turn: 13 },
  { src: "dragonite/008", x: 995, y: 322, h: 405, turn: 6 },
  { src: "charizard/003", x: 880, y: 315, h: 450, turn: -4 },
];

async function main() {
  const text = (y: number, size: number, weight: number, fill: string, s: string) =>
    `<text x="64" y="${y}" font-family="Avenir Next" font-size="${size}" font-weight="${weight}" fill="${fill}">${s}</text>`;
  const back = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
    <defs><radialGradient id="g" cx="74%" cy="50%" r="60%"><stop offset="0" stop-color="#3B2F6B"/><stop offset=".5" stop-color="#1B2440"/><stop offset="1" stop-color="#0B1020"/></radialGradient></defs>
    <rect width="${W}" height="${H}" fill="url(#g)"/>
    <g transform="translate(60 82)">${renderToStaticMarkup(createElement(MegaMark, { size: 104 }))}</g>
    ${text(262, 78, 800, "#F5C443", "Mega Arena")}
    ${text(326, 40, 600, "#EEF1F8", "Main TCG Pokémon")}
    ${text(376, 40, 600, "#EEF1F8", "langsung di browser")}
    ${text(438, 27, 500, "#A7B0C6", "Gratis, tanpa pasang aplikasi")}
  </svg>`;
  const cards = await Promise.all(CARDS.map(async ({ src, x, y, h, turn }) => {
    const w = Math.round((h * 63) / 88), r = Math.round(w * 0.05);
    const mask = Buffer.from(`<svg width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${r}"/></svg>`);
    const flat = await sharp(`public/cards/id/${src}.webp`).resize(w, h, { fit: "fill" }).ensureAlpha().composite([{ input: mask, blend: "dest-in" }]).png().toBuffer();
    const { data, info } = await sharp(flat).rotate(turn, { background: "#0000" }).png().toBuffer({ resolveWithObject: true });
    return { input: data, left: Math.round(x - info.width / 2), top: Math.round(y - info.height / 2) };
  }));
  await sharp(Buffer.from(back)).composite(cards).jpeg({ quality: 84, mozjpeg: true }).toFile(OUT);
  console.log(OUT, `${Math.round(statSync(OUT).size / 1024)} KB`);
}
main();
