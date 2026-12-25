/**
 * The icons of the installed app (src/app/manifest.ts), drawn from the brand ball: public/icons/app-*.png.
 *   npx tsx scripts/app-icons.ts
 * Maskable: Android cuts its own shape out of it, so the ball stays inside the middle 80%.
 */
import sharp from "sharp";

const ball = (ballShare: number, corner: number) => {
  const s = 512, k = (s * ballShare) / 28, o = (s - 28 * k) / 2;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}">
    <rect width="${s}" height="${s}" rx="${corner}" fill="#151B2E"/>
    <g transform="translate(${o} ${o}) scale(${k})" fill="#0B1020" stroke="#F5C443" stroke-width="2.5">
      <circle cx="14" cy="14" r="12"/><path d="M2 14h24"/><circle cx="14" cy="14" r="4"/>
    </g></svg>`);
};

async function main() {
  for (const [name, size, share, corner] of [["app-192", 192, 0.76, 112], ["app-512", 512, 0.76, 112], ["app-maskable", 512, 0.58, 0]] as const) {
    await sharp(ball(share, corner)).resize(size, size).png({ compressionLevel: 9 }).toFile(`public/icons/${name}.png`);
  }
}
main();
