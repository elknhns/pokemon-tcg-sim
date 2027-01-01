/**
 * The arena's two textures, drawn from noise (no outside art): `npx tsx scripts/arena-textures.ts`
 *  - turf.webp: a seamless tile of grass, light and dark blades on clear, so the floor's colour stays in CSS
 *  - storm.webp: a ring of swirling cloud, white on clear, tinted in the browser with a Mega's colours (Arena.tsx)
 */
import { mkdirSync } from "node:fs";
import sharp from "sharp";

const OUT = "public/arena";
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const smooth = (t: number) => t * t * (3 - 2 * t);

/** Value noise on a grid of `nx` × `ny` cells that wraps at both edges. */
function noise(nx: number, ny: number) {
  const g = Float32Array.from({ length: nx * ny }, rnd);
  const at = (x: number, y: number) => g[(((y % ny) + ny) % ny) * nx + (((x % nx) + nx) % nx)];
  /** `u`, `v`: 0..1 across the tile. */
  return (u: number, v: number) => {
    const x = u * nx, y = v * ny, xi = Math.floor(x), yi = Math.floor(y), a = smooth(x - xi), b = smooth(y - yi);
    return (at(xi, yi) * (1 - a) + at(xi + 1, yi) * a) * (1 - b) + (at(xi, yi + 1) * (1 - a) + at(xi + 1, yi + 1) * a) * b;
  };
}

async function turf(n = 384) {
  // Blades are much taller than wide; the broad noise makes worn and lush patches.
  const blade = noise(192, 40), blade2 = noise(128, 24), clump = noise(24, 16), patch = noise(5, 5);
  const px = Buffer.alloc(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = x / n, v = y / n;
    const l = (blade(u, v) - 0.5) * 0.9 + (blade2(u, v) - 0.5) * 0.6 + (clump(u, v) - 0.5) * 0.45 + (patch(u, v) - 0.5) * 0.5;
    const i = (y * n + x) * 4, c = l > 0 ? 255 : 0;
    px[i] = c ? 150 : 0; px[i + 1] = c; px[i + 2] = c ? 110 : 0;
    px[i + 3] = Math.min(255, Math.abs(l) * (c ? 90 : 210));
  }
  await sharp(px, { raw: { width: n, height: n, channels: 4 } }).webp({ quality: 60, alphaQuality: 70 }).toFile(`${OUT}/turf.webp`);
}

async function storm(n = 768) {
  const o = [noise(7, 5), noise(15, 11), noise(31, 23), noise(63, 47)], w = noise(4, 5);
  const px = Buffer.alloc(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const dx = (x + 0.5) / n * 2 - 1, dy = (y + 0.5) / n * 2 - 1, r = Math.hypot(dx, dy);
    // Noise around the ring (angle wraps) and out from the middle, sheared by the radius: that's the swirl.
    const v = r * 1.15, a = Math.atan2(dy, dx) / (2 * Math.PI) + 0.5 + r * 0.42 + (w(Math.atan2(dy, dx) / (2 * Math.PI) + 0.5, v) - 0.5) * 0.09;
    const f = o.reduce((s, q, k) => s + q(a, v) / 2 ** k, 0) / 1.875;
    const cloud = smooth(Math.max(0, Math.min(1, (f - 0.3) / 0.36)));
    const ring = smooth(Math.max(0, Math.min(1, (r - 0.34) / 0.3))) * smooth(Math.max(0, Math.min(1, (1 - r) / 0.2)));
    const i = (y * n + x) * 4, lit = 150 + 105 * smooth(Math.max(0, Math.min(1, (f - 0.45) / 0.3)));
    px[i] = px[i + 1] = px[i + 2] = lit; px[i + 3] = 255 * cloud * ring;
  }
  await sharp(px, { raw: { width: n, height: n, channels: 4 } }).webp({ quality: 55, alphaQuality: 60 }).toFile(`${OUT}/storm.webp`);
}

mkdirSync(OUT, { recursive: true });
Promise.all([turf(), storm()]);
