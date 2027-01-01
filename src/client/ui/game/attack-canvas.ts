/**
 * An attack's shot and blast, drawn on one canvas in the hand of the arena and the Mega aura: flat, ragged shapes of
 * energy in two colours with a pale rim, all of it "on twos" (`FIRE_FPS`): the shot, the blast, its rings and bits move
 * from pose to pose together. Only the board's darkening and flash are smooth.
 * How big, how fast and how much of it there is goes by the hit's tier (`hitTier`), in clear steps:
 *  1 a flick; 2 a proper shot and a shockwave; 3 ribbons round the shot, the board darkens, the floor cracks;
 *  4 the lot: beams of light, aftershocks, and a third shockwave (a Mega's: in the Mega band's colours).
 * Tier 0 is a hit that did nothing. The type's own things (leaves, rocks, claws…) are drawn over it by AttackFx.
 */
import type { HitTier } from "@/client/audio/events";
import { crest, FIRE_FPS, lick, noise, wobble } from "./mega-aura";

/** How its edge is torn: tongues of fire, round lobes of water, spikes of electricity… */
type Edge = "flame" | "lobe" | "spike" | "wave" | "shard";
/** What flies off it (null: AttackFx has something better). */
type Bits = "lick" | "drop" | "bolt" | "spark" | "smoke" | "shard" | null;
/** `front` leads (and is outermost), `body` fills it, `core` is its heart, `rim` its outline. */
export interface Look { front: string; body: string; core: string; rim: string; edge: Edge; bits: Bits; head: "ball" | "blade" | "claws" | "none" }

type Pt = { x: number; y: number; w: number };
export interface Shot {
  /** Where it comes from; null: only the blast. */
  from: Pt | null;
  to: Pt;
  look: Look;
  tier: HitTier;
  /** From a Mega: its biggest hits send out a rainbow. */
  mega?: boolean;
  /** Ms from now until it sets off, and how long it flies. */
  at: number;
  travel: number;
}

type G = CanvasRenderingContext2D;
const TAU = Math.PI * 2;
/** By tier: how long the blast lasts, how far it reaches and how thick the shot is (in card widths), and how much flies off. */
const BLAST_MS = [360, 480, 640, 860, 1200] as const;
const REACH = [0.5, 0.85, 1.25, 1.8, 2.6] as const;
const GIRTH = [0.12, 0.14, 0.2, 0.28, 0.4] as const;
const TRAIL = [0.3, 0.38, 0.55, 0.75, 0.95] as const;
const LINES = [0, 7, 14, 22, 34] as const;
const BITS = [2, 5, 10, 16, 26] as const;
/** The Mega band's colours (MegaText), for the shockwave of a Mega's biggest hits. */
const MEGA = ["#D6127C", "#7A4FB0", "#0A8FD6", "#0FA67A", "#8CBF26"];

export const blastMs = (tier: HitTier) => BLAST_MS[tier];

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const out3 = (p: number) => 1 - (1 - p) ** 3;

const EDGE: Record<Edge, { n: number; sharp: number; len: number }> = {
  flame: { n: 13, sharp: 2.4, len: 1 },
  lobe: { n: 9, sharp: 0.9, len: 0.55 },
  spike: { n: 17, sharp: 5, len: 1.5 },
  wave: { n: 7, sharp: 1.3, len: 0.5 },
  shard: { n: 15, sharp: 3.4, len: 1.15 },
};

/** Adds a closed ragged outline around the origin to `path`: radius `r`, tongues up to about `len`. */
function ragged(path: Path2D, r: number, len: number, edge: Edge, seed: number, t: number) {
  const { n, sharp, len: long } = EDGE[edge], N = 240, round = edge === "lobe" || edge === "wave";
  // Fire and splinters come to a point; water and waves swell and dip.
  const swell = (u: number) => (round ? 1 - (2 * wobble(u * n, n, t * 3 + 1, seed + 1) - 1) ** 2 : crest(u, n, t * 3 + 1, seed + 1));
  for (let i = 0; i < N; i++) {
    const u = i / N;
    const h = swell(u) ** sharp * (0.45 + 0.8 * wobble(u * 5, 5, t * 2, seed + 5)) * long;
    const a = u * TAU + seed + (edge === "flame" ? h * 0.22 : 0), d = Math.max(0, r + len * h);
    path[i ? "lineTo" : "moveTo"](Math.cos(a) * d, Math.sin(a) * d);
  }
  path.closePath();
}

/** One long thin wedge of light, from `r1` to `r2` along `a`. */
function wedge(g: G, a: number, r1: number, r2: number, w: number) {
  const c = Math.cos(a), s = Math.sin(a), m = r1 + (r2 - r1) * 0.3;
  g.beginPath();
  g.moveTo(c * r1, s * r1);
  g.lineTo(c * m - s * w, s * m + c * w);
  g.lineTo(c * r2, s * r2);
  g.lineTo(c * m + s * w, s * m - c * w);
  g.closePath();
  g.fill();
}

/** A jagged line outwards along `a`. */
function jag(g: G, a: number, r1: number, r2: number, side: number, seed: number) {
  g.beginPath();
  for (let i = 0; i <= 6; i++) {
    const r = r1 + ((r2 - r1) * i) / 6, k = i && i < 6 ? (noise(seed, i) - 0.5) * side : 0;
    g[i ? "lineTo" : "moveTo"](Math.cos(a) * r - Math.sin(a) * k, Math.sin(a) * r + Math.cos(a) * k);
  }
}

/** One thing thrown out, `s` long, pointing along +x. */
function bit(g: G, kind: Exclude<Bits, null>, s: number, look: Look, k: number, pose: number) {
  g.fillStyle = k % 3 === 0 ? look.core : k % 3 === 1 ? look.body : look.front;
  switch (kind) {
    case "lick":
      lick(g, s, (noise(3, k) - 0.4) * 0.6); g.fill(); return;
    case "drop":
      g.beginPath(); g.moveTo(-s * 0.8, 0); g.quadraticCurveTo(0, -s * 0.12, s * 0.12, -s * 0.24);
      g.arc(s * 0.12, 0, s * 0.24, -Math.PI / 2, Math.PI / 2); g.quadraticCurveTo(0, s * 0.12, -s * 0.8, 0); g.fill();
      g.fillStyle = "#fff"; g.beginPath(); g.arc(s * 0.17, -s * 0.08, s * 0.06, 0, TAU); g.fill(); return;
    case "bolt":
      jag(g, 0, -s, s, s * 0.9, k * 7 + pose); g.lineWidth = s * 0.26; g.strokeStyle = look.front; g.stroke();
      g.lineWidth = s * 0.12; g.strokeStyle = look.core; g.stroke(); return;
    case "spark":
      g.beginPath();
      for (let i = 0; i < 8; i++) { const r = i % 2 ? s * 0.13 : s * 0.6; g[i ? "lineTo" : "moveTo"](Math.cos((i / 8) * TAU) * r, Math.sin((i / 8) * TAU) * r); }
      g.fill(); return;
    case "smoke":
      g.fillStyle = k % 2 ? look.body : look.front;
      g.beginPath(); g.arc(0, 0, s * 0.42, 0, TAU); g.arc(-s * 0.4, s * 0.12, s * 0.26, 0, TAU); g.arc(-s * 0.7, 0, s * 0.14, 0, TAU); g.fill(); return;
    case "shard":
      g.beginPath(); g.moveTo(-s * 0.6, 0); g.lineTo(s * 0.05, -s * 0.13); g.lineTo(s * 0.7, 0); g.lineTo(-s * 0.05, s * 0.15); g.closePath(); g.fill(); return;
  }
}

/** The shot, `p` (0…1) of the way: a comet of energy, its tail torn and tapering behind it. */
function drawShot(g: G, { from, to, look, tier }: Shot & { from: Pt }, p: number, t: number, pose: number) {
  const dx = to.x - from.x, dy = to.y - from.y, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len;
  const R = from.w * GIRTH[tier], bow = Math.min(len * 0.12, from.w * 0.5) * (dx < 0 ? -1 : 1);
  const at = (u: number) => { const k = Math.sin(u * Math.PI) * bow; return [from.x + dx * u + nx * k, from.y + dy * u + ny * k] as const; };
  const head = p ** 1.6, tail = Math.max(0, head - TRAIL[tier] * Math.min(1, p * 2.2)), K = 18;
  const back: (readonly [number, number])[] = Array.from({ length: K + 1 }, (_, i) => at(tail + ((head - tail) * i) / K));
  const grow = Math.min(1, 0.35 + p * 1.6);

  const comet = (k: number, seed: number) => {
    const path = new Path2D();
    for (const side of [1, -1]) for (let j = 0; j <= K; j++) {
      const i = side > 0 ? j : K - j, s = i / K;
      const torn = 0.55 + 0.75 * noise(seed + pose * 3 + side, i) * (look.edge === "spike" ? 1.5 : 1);
      const w = R * k * grow * s ** 1.25 * (i === K ? 0.9 : torn) * side;
      path[side > 0 && !j ? "moveTo" : "lineTo"](back[i][0] + nx * w, back[i][1] + ny * w);
    }
    path.closePath();
    return path;
  };
  g.lineJoin = "round";
  const hull = comet(1, 1);
  g.strokeStyle = look.rim; g.lineWidth = Math.max(2, R * 0.16); g.stroke(hull);
  g.fillStyle = look.front; g.fill(hull);
  g.fillStyle = look.body; g.fill(comet(0.68, 5));
  g.fillStyle = look.core; g.fill(comet(0.32, 9));

  // Two ribbons winding round the bigger shots.
  if (tier >= 3) for (const side of [1, -1]) {
    for (let i = 1; i <= K; i++) {
      const w = (j: number) => Math.sin((j / K) * 9 - t * 22) * side * R * 1.75 * (j / K) ** 0.6 * grow;
      g.beginPath(); g.moveTo(back[i - 1][0] + nx * w(i - 1), back[i - 1][1] + ny * w(i - 1)); g.lineTo(back[i][0] + nx * w(i), back[i][1] + ny * w(i));
      g.lineCap = "round"; g.lineWidth = R * 0.3 * (i / K); g.strokeStyle = side > 0 ? look.core : look.body; g.stroke();
    }
  }

  // Bits shed along the way.
  if (look.bits) for (let k = 0; k < BITS[tier]; k++) {
    const u = noise(11, k) * 0.92, gone = head - u;
    if (gone < 0 || gone > 0.42) continue;
    const [x, y] = at(u), off = (noise(12, k) - 0.5) * R * (2 + gone * 9);
    g.save(); g.translate(x + nx * off, y + ny * off); g.rotate(Math.atan2(dy, dx) + (noise(13, k) - 0.5) * 1.4);
    bit(g, look.bits, R * 0.85 * (1 - gone / 0.42), look, k, pose); g.restore();
  }

  const [hx, hy] = back[K];
  g.save(); g.translate(hx, hy); g.rotate(Math.atan2(dy, dx));
  if (look.head === "ball") {
    const r = R * grow;
    // Its glow, then the ball in its layers.
    const glow = g.createRadialGradient(0, 0, r * 0.4, 0, 0, r * 3.2);
    glow.addColorStop(0, `${look.body}aa`); glow.addColorStop(1, `${look.body}00`);
    g.globalCompositeOperation = "lighter"; g.fillStyle = glow; g.beginPath(); g.arc(0, 0, r * 3.2, 0, TAU); g.fill(); g.globalCompositeOperation = "source-over";
    const ball = (k: number, tongue: number, c: string, rim?: boolean) => { const o = new Path2D(); ragged(o, r * k, r * tongue, look.edge, 2 + k, t); if (rim) { g.strokeStyle = look.rim; g.lineWidth = Math.max(2, r * 0.16); g.stroke(o); } g.fillStyle = c; g.fill(o); };
    ball(0.95, 0.55, look.front, true); ball(0.72, 0.4, look.body); ball(0.42, 0.22, look.core);
  } else if (look.head !== "none") {
    // A crescent of light, bent forwards; Dragon throws three, one behind the other.
    const n = look.head === "claws" ? 3 : 1, h = R * (n > 1 ? 2.5 : 3.4) * grow;
    for (let i = n - 1; i >= 0; i--) {
      const x = -i * R * 1.25, k = 1 - i * 0.16;
      const moon = (s: number) => { g.beginPath(); g.moveTo(x - h * 0.34 * s, -h * k * s); g.quadraticCurveTo(x + h * 0.62 * s, 0, x - h * 0.34 * s, h * k * s); g.quadraticCurveTo(x + h * 0.08 * s, 0, x - h * 0.34 * s, -h * k * s); g.closePath(); };
      moon(1); g.strokeStyle = look.rim; g.lineWidth = Math.max(2, R * 0.2); g.stroke(); g.fillStyle = look.front; g.fill();
      moon(0.8); g.fillStyle = look.body; g.fill();
      moon(0.5); g.fillStyle = look.core; g.fill();
    }
  }
  g.restore();
}

/** The blast, `ms` after it lands, around the target: it bursts at once, then burns out from the middle, so the card shows again first. */
function drawBlast(g: G, { to, look, tier, mega }: Shot, ms: number, t: number, pose: number, reach: number) {
  const p = ms / BLAST_MS[tier], R = reach;
  if (p >= 1) return;
  g.save(); g.translate(to.x, to.y); g.lineJoin = "round"; g.lineCap = "round";

  // The floor gives way under the big ones: cracks with light in them.
  if (tier >= 3) {
    g.globalAlpha = clamp((0.85 - p) * 2);
    const n = tier === 4 ? 11 : 7;
    for (let k = 0; k < n; k++) {
      const a = ((k + noise(41, k) * 0.7) / n) * TAU, far = R * (0.75 + noise(42, k) * 0.5) * out3(clamp(p * 5));
      // From the card's edge, never over the card.
      if (far < to.w * 0.8) continue;
      jag(g, a, to.w * 0.75, far, R * 0.26, k + 50);
      g.strokeStyle = "#0B0714"; g.lineWidth = R * 0.055; g.stroke();
      g.strokeStyle = look.body; g.lineWidth = R * 0.024; g.stroke();
    }
    g.globalAlpha = 1;
  }

  // Shockwaves: thin rings running out ahead of everything. A Mega's biggest hit adds the Mega band's rainbow.
  const wave = (delay: number, far: number, thick: number, rainbow = false) => {
    const q = clamp((ms - delay) / (BLAST_MS[tier] * 0.7));
    if (q <= 0 || q >= 1) return;
    const r = R * (0.3 + far * out3(q)), w = R * thick * (1 - q);
    let ink: string | CanvasGradient = look.body;
    if (rainbow) { const m = g.createLinearGradient(-r, 0, r, 0); MEGA.forEach((c, i) => m.addColorStop(i / (MEGA.length - 1), c)); ink = m; }
    g.beginPath(); g.arc(0, 0, r, 0, TAU);
    g.strokeStyle = look.rim; g.lineWidth = w + Math.max(2, w * 0.35); g.stroke();
    g.strokeStyle = ink; g.lineWidth = w; g.stroke();
  };
  if (tier >= 2) wave(0, 1.15, 0.13);
  if (tier >= 3) wave(110, 1.35, 0.1);
  if (tier === 4) wave(200, 1.6, 0.2, mega);

  // Beams of light turning slowly through the biggest.
  if (tier === 4 && p < 0.6) {
    g.globalCompositeOperation = "lighter"; g.globalAlpha = 0.5 * (1 - p / 0.6);
    for (let k = 0; k < 8; k++) { g.fillStyle = k % 2 ? look.body : look.front; wedge(g, (k / 8) * TAU + 0.3 + p * 0.5, R * 0.1, R * (1.7 + (k % 2) * 0.5) * out3(clamp(p * 4)), R * 0.13); }
    g.globalCompositeOperation = "source-over"; g.globalAlpha = 1;
  }

  // Lines of speed, thrown outwards.
  for (let k = 0; k < LINES[tier]; k++) {
    const q = clamp(p * 1.7 - noise(21, k) * 0.25);
    if (q <= 0 || q >= 1) continue;
    const a = ((k + noise(22, k) * 0.8) / LINES[tier]) * TAU, far = R * (0.85 + noise(23, k) * 0.6);
    g.fillStyle = k % 2 ? look.core : look.body;
    wedge(g, a, far * out3(q) * 0.55 + R * 0.2 * q, far * out3(q) + R * 0.1, R * 0.026 * (1 - q));
  }

  // The burst: ragged shells of its two colours, eaten away from the middle.
  const burst = (r0: number, q: number, seed: number) => {
    if (q <= 0 || q >= 1) return;
    const r = r0 * out3(clamp(q * 1.25)), tongue = r0 * 0.42 * Math.min(1, 0.4 + q * 3) * (1 - q * 0.45), hole = r0 * 1.25 * clamp((q - 0.12) / 0.88) ** 1.25;
    const shell = (k: number, l: number, s: number, c: string, rim?: boolean) => {
      const o = new Path2D(); ragged(o, r * k, tongue * l, look.edge, seed + s, t);
      if (hole > r * k + tongue * l * 0.9) return;
      const cut = new Path2D(); ragged(cut, hole * 0.72, hole * 0.34, look.edge, seed + 6, t);
      // Everything but the hole: a big square with the hole left out, as the clip.
      const keep = new Path2D(); keep.rect(-r0 * 4, -r0 * 4, r0 * 8, r0 * 8); keep.addPath(cut);
      g.save(); g.clip(keep, "evenodd");
      if (rim) { g.strokeStyle = look.rim; g.lineWidth = Math.max(2, r0 * 0.05); g.stroke(o); }
      g.fillStyle = c; g.fill(o); g.restore();
    };
    shell(0.66, 1, 1, look.front, true);
    shell(0.5, 0.85, 3, look.body);
    if (q < 0.5) shell(0.27, 0.6, 5, look.core);
  };
  burst(R, p, 0);
  // Aftershocks around it.
  if (tier === 4) for (let k = 0; k < 4; k++) {
    const a = 0.7 + k * 1.7, d = R * 0.72;
    g.save(); g.translate(Math.cos(a) * d, Math.sin(a) * d); burst(R * 0.36, clamp((ms - 170 - k * 75) / 480), 20 + k * 3); g.restore();
  }

  if (look.bits) for (let k = 0; k < BITS[tier]; k++) {
    const q = clamp(p * 1.25 - noise(31, k) * 0.2);
    if (q <= 0 || q >= 1) continue;
    const a = ((k + noise(32, k) * 0.9) / BITS[tier]) * TAU + q * (look.edge === "wave" ? 0.7 : 0.15), d = R * (0.55 + noise(33, k) * 0.75) * out3(q);
    g.save(); g.rotate(a); g.translate(d, 0); bit(g, look.bits, R * (0.13 + noise(34, k) * 0.12) * (1 - q) ** 0.7 * Math.min(1, q * 5) * (look.bits === "bolt" ? 0.7 : 1), look, k, pose); g.restore();
  }

  // The moment it lands: one hard white star, for the first pose.
  if (tier && ms < 1000 / FIRE_FPS) {
    const n = 5 + tier;
    for (const [c, s] of [[look.rim, 1], ["#fff", 0.72]] as const) {
      g.fillStyle = c; g.beginPath();
      for (let i = 0; i < n * 2; i++) { const r = R * s * (i % 2 ? 0.2 : 0.62 + noise(51, i) * 0.38), a = (i / (n * 2)) * TAU + 0.2; g[i ? "lineTo" : "moveTo"](Math.cos(a) * r, Math.sin(a) * r); }
      g.closePath(); g.fill();
    }
  }
  g.restore();
}

/** Plays the shots on `el` (which fills the window), then clears it. Returns a stop. */
export function playShots(el: HTMLCanvasElement, shots: Shot[]): () => void {
  const g = el.getContext("2d"), w = innerWidth, h = innerHeight;
  if (!g || !shots.length) return () => {};
  // Sharp, but never more than about 2.2 million pixels to fill: a phone has to keep up.
  const scale = Math.min(devicePixelRatio || 1, 2, Math.sqrt(2.2e6 / (w * h)));
  el.width = Math.round(w * scale); el.height = Math.round(h * scale);
  // In pixels, not "100%": while the board jolts, its transform makes it what a fixed layer is sized by.
  el.style.width = `${w}px`; el.style.height = `${h}px`;
  const born = performance.now(), end = Math.max(...shots.map((s) => s.at + s.travel + BLAST_MS[s.tier]));
  const widest = Math.min(Math.max(w, h) * 0.42, Math.min(w, h) * 0.72);
  let id = 0, blank = true;
  const frame = (now: number) => {
    const ms = Math.max(0, now - born);
    if (!blank) { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, el.width, el.height); blank = true; }
    if (ms >= end) return;
    g.setTransform(scale, 0, 0, scale, 0, 0);
    // The board darkens as a big one flies, and flashes in its colour as it lands (one soft flash, gone in a moment).
    let dark = 0, flash = 0, tint = "";
    for (const s of shots) {
      if (s.tier < 3) continue;
      const u = (ms - s.at) / s.travel, after = ms - s.at - s.travel, big = s.tier === 4;
      if (u > 0 && u < 1) dark = Math.max(dark, (big ? 0.5 : 0.28) * Math.min(1, u * 2));
      else if (after >= 0 && after < 420) { dark = Math.max(dark, (big ? 0.5 : 0.28) * (1 - after / 420)); if (after < 180) { flash = (big ? 0.38 : 0.18) * (1 - after / 180); tint = s.look.body; } }
    }
    if (dark) { g.globalAlpha = dark; g.fillStyle = "#05060F"; g.fillRect(0, 0, w, h); blank = false; }
    if (flash) { g.globalAlpha = flash; g.fillStyle = tint; g.fillRect(0, 0, w, h); }
    g.globalAlpha = 1;
    for (const s of shots) {
      const t = ms - s.at;
      if (t < 0) continue;
      // The blast counts its poses from the moment it lands, so it's there at once.
      const landed = t >= s.travel, since = landed ? t - s.travel : t;
      const pose = Math.floor((since * FIRE_FPS) / 1000), at = ((pose + 0.5) * 1000) / FIRE_FPS, sec = at / 1000;
      blank = false;
      if (!landed) { if (s.from) drawShot(g, s as Shot & { from: Pt }, Math.min(1, at / s.travel), sec, pose); }
      else drawBlast(g, s, at, sec, pose, Math.min(s.to.w * REACH[s.tier], widest));
    }
    id = requestAnimationFrame(frame);
  };
  id = requestAnimationFrame(frame);
  return () => { cancelAnimationFrame(id); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, el.width, el.height); };
}
