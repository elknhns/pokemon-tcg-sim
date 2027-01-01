/**
 * The icons, drawn from the brand mark (src/client/ui/mega-paths.ts): public/icons/app-*.png for the installed app
 * (src/app/manifest.ts), src/app/apple-icon.png, and for the browser tab src/app/icon.svg and favicon.ico.
 *   npx tsx scripts/app-icons.ts
 * Maskable: Android cuts its own shape out of it, so the mark stays inside the middle 80%.
 */
import { writeFileSync } from "node:fs";
import sharp from "sharp";
import { MARK_BARS, MARK_OUTLINE, MARK_STOPS, TAB_BARS } from "../src/client/ui/mega-paths";

const DEFS = `<defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="8" y1="8" x2="56" y2="56">${MARK_STOPS.map(([at, c]) => `<stop offset="${at}" stop-color="${c}"/>`).join("")}</linearGradient></defs>`;
const draw = (bars: string, outline: number) => `<g fill="none" stroke="url(#g)" stroke-linejoin="round"><path d="${bars}" stroke-width="6"/><path d="${MARK_OUTLINE}" stroke-width="${outline}"/></g>`;
const TAB_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <!-- Written by scripts/app-icons.ts -->
  ${DEFS}
  ${draw(TAB_BARS, 9.5)}
</svg>
`;

const mark = (share: number, corner: number) => {
  const s = 512, k = (s * share) / 64, o = (s - 64 * k) / 2;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}">
    ${DEFS}
    <rect width="${s}" height="${s}" rx="${corner}" fill="#151B2E"/>
    <g transform="translate(${o} ${o}) scale(${k})">${draw(MARK_BARS, 10.5)}</g></svg>`);
};

/** favicon.ico: PNGs in an ICO wrapper, from the tab icon. */
async function favicon() {
  const sizes = [16, 32, 48], svg = Buffer.from(TAB_ICON);
  const pngs = await Promise.all(sizes.map((n) => sharp(svg, { density: 300 }).resize(n, n).png().toBuffer()));
  const head = Buffer.alloc(6 + 16 * sizes.length);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
  let at = head.length;
  sizes.forEach((n, i) => {
    const e = 6 + 16 * i;
    head[e] = head[e + 1] = n; head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(pngs[i].length, e + 8); head.writeUInt32LE(at, e + 12); at += pngs[i].length;
  });
  writeFileSync("src/app/favicon.ico", Buffer.concat([head, ...pngs]));
}

async function main() {
  for (const [name, size, share, corner] of [["app-192", 192, 0.76, 112], ["app-512", 512, 0.76, 112], ["app-maskable", 512, 0.58, 0]] as const) {
    await sharp(mark(share, corner)).resize(size, size).png({ compressionLevel: 9 }).toFile(`public/icons/${name}.png`);
  }
  // iOS rounds the corners itself.
  await sharp(mark(0.76, 0)).resize(180, 180).png({ compressionLevel: 9 }).toFile("src/app/apple-icon.png");
  writeFileSync("src/app/icon.svg", TAB_ICON);
  await favicon();
}
main();
