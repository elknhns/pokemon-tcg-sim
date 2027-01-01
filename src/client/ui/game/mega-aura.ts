/**
 * Each Mega's aura: two colours of its own, pulsing out from the spot where its card is slammed
 * down (big as it comes into play, small each time it attacks). Imperative, like the card flights
 * and the shake: no re-render, and it keeps time with the slam it belongs to.
 */
import { arenaRight } from "./board-area";
import { card, isPokemon } from "@/engine/catalog";
import { TYPE_COLOR } from "./model";

export type Aura = readonly [string, string];

/**
 * The two colours of the glittering ribbons in each card's own art (not of the Pokémon itself): every Mega's run
 * from one to the other. By English name, without "Mega" and "ex", so every printing shares it.
 */
export const MEGA_AURA: Record<string, Aura> = {
  "Abomasnow": ["#19B4F0", "#B026E0"],
  "Absol": ["#FFE91A", "#4A35F0"],
  "Absol Z": ["#FF1F9C", "#19B4F0"],
  "Audino": ["#FFE91A", "#FF1F9C"],
  "Camerupt": ["#FF4A1C", "#C6F21B"],
  "Chandelure": ["#FF1F9C", "#19B4F0"],
  "Charizard X": ["#FF1F9C", "#7BE02A"],
  "Charizard Y": ["#FF4A1C", "#4A35F0"],
  "Clefable": ["#FFE91A", "#7CCBFF"],
  "Darkrai": ["#C6F21B", "#F4F7FF"],
  "Delphox": ["#12C99B", "#FFE91A"],
  "Diancie": ["#FF1F9C", "#A8E4FF"],
  "Dragalge": ["#FF1F9C", "#FF6A1A"],
  "Dragonite": ["#FF5CA8", "#12C99B"],
  "Eelektross": ["#FF6A1A", "#4A35F0"],
  "Emboar": ["#FFE91A", "#1E9BFF"],
  "Excadrill": ["#EFF51A", "#FF2D2D"],
  "Feraligatr": ["#12C99B", "#FF6A1A"],
  "Floette": ["#FF6A1A", "#12C99B"],
  "Froslass": ["#FFE91A", "#6A3BE8"],
  "Gallade": ["#1E9BFF", "#FFE91A"],
  "Garchomp Z": ["#C6F21B", "#FF6A1A"],
  "Gardevoir": ["#FFE91A", "#FF1F9C"],
  "Gengar": ["#FF2D2D", "#CCFF1A"],
  "Glimmora": ["#FF4A1C", "#4A35F0"],
  "Golisopod": ["#2FC93C", "#FF6A1A"],
  "Golurk": ["#FF2D2D", "#4A35F0"],
  "Greninja": ["#FF5A1F", "#4A35F0"],
  "Hawlucha": ["#FFE91A", "#1F6BFF"],
  "Heatran": ["#FFE91A", "#7A3BF0"],
  "Heracross": ["#FF2D2D", "#FFE91A"],
  "Kangaskhan": ["#FF5A1F", "#19B4F0"],
  "Latias": ["#FF2D2D", "#1F6BFF"],
  "Lopunny": ["#FF1F9C", "#FF6A1A"],
  "Lucario": ["#FF2D2D", "#19B4F0"],
  "Lucario Z": ["#2FC93C", "#FF2A5C"],
  "Malamar": ["#FF1F9C", "#C6F21B"],
  "Manectric": ["#FF1F9C", "#4A35F0"],
  "Mawile": ["#FF1F9C", "#12C99B"],
  "Meganium": ["#C6F21B", "#2FC93C"],
  "Pyroar": ["#19B4F0", "#FFE91A"],
  "Rayquaza": ["#FFE91A", "#1F6BFF"],
  "Scrafty": ["#FF2D2D", "#C6F21B"],
  "Sharpedo": ["#FFE91A", "#FF1F9C"],
  "Skarmory": ["#FF1F9C", "#FF6A1A"],
  "Slowbro": ["#FFE91A", "#7CCBFF"],
  "Starmie": ["#FF1F9C", "#C6F21B"],
  "Tatsugiri": ["#C6F21B", "#FF5CB8"],
  "Venusaur": ["#FFE91A", "#1E9BFF"],
  "Zeraora": ["#FF1F9C", "#2FC93C"],
  "Zygarde": ["#FF2D2D", "#4A35F0"],
};

/** A Mega's two colours; null for any other card. One not in the table yet (a new set) gets its type's colour and gold. */
export function auraOf(key: string | null): Aura | null {
  if (!key) return null;
  const c = card(key);
  if (!isPokemon(c) || !c.mega) return null;
  return MEGA_AURA[c.nameEn.replace(/^Mega /, "").replace(/ ex$/, "")] ?? [TYPE_COLOR[c.types[0]], "#F5C443"];
}

/** A soft light, bright in the middle and falling off the way a bloom does. `c` is #RRGGBB. */
export const softLight = (c: string) => `radial-gradient(closest-side, ${c}f2, ${c}a6 18%, ${c}59 40%, ${c}1f 68%, ${c}00)`;
/** Where the card lands (page pixels). */
export interface Spot { x: number; y: number; w: number; h: number }

const TAU = Math.PI * 2;
/** The same "random" numbers every time: 0…1 for each pair. */
export const noise = (a: number, b: number) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };

/** Smooth noise, 0…1: around a circle of `n` cells (`x` wraps) and changing with `y`. */
export function wobble(x: number, n: number, y: number, seed: number) {
  const xi = Math.floor(x), yi = Math.floor(y), u = x - xi, v = y - yi, su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
  const c = (i: number, j: number) => noise(((i % n) + n) % n + seed * 17, j + seed);
  const top = c(xi, yi) * (1 - su) + c(xi + 1, yi) * su, low = c(xi, yi + 1) * (1 - su) + c(xi + 1, yi + 1) * su;
  return top * (1 - sv) + low * sv;
}

/** Folded noise around a circle of `cells`, sharp where it crosses the middle: the crests of flames. `u`: 0…1 of the way round. */
export const crest = (u: number, cells: number, y: number, seed: number) => 1 - Math.abs(2 * wobble(u * cells, cells, y, seed) - 1);

/**
 * A closed outline of fire around the centre, seen from above: sharp crests over round hollows, big tongues and small
 * ones at random, each leaning its own way and leaping as `t` (seconds) goes on. `len` is about the longest tongue.
 */
function flames(g: CanvasRenderingContext2D, r: number, len: number, n: number, seed: number, t: number) {
  const N = 420;
  g.beginPath();
  for (let i = 0; i < N; i++) {
    const u = i / N;
    const h = crest(u, n, t * 3.2 + 1, seed + 1) ** 2.6 * (0.35 + 0.9 * wobble(u * 7, 7, t * 2, seed + 5)) + crest(u, n * 2, t * 5 + 3, seed + 3) ** 3 * 0.22;
    const a = u * TAU + seed + h * (0.1 + 0.34 * wobble(u * 5, 5, t, seed + 9));
    const d = r + len * h;
    g[i ? "lineTo" : "moveTo"](Math.cos(a) * d, Math.sin(a) * d);
  }
  g.closePath();
}

/** One lick of flame along +x, from its round root to its curling tip, `s` long. */
export function lick(g: CanvasRenderingContext2D, s: number, curl: number) {
  g.beginPath();
  g.moveTo(-s * 0.45, 0);
  g.bezierCurveTo(-s * 0.4, s * 0.3, s * 0.12, s * 0.26, s * 0.55, s * curl);
  g.bezierCurveTo(s * 0.25, s * 0.06, s * 0.2, -s * 0.2, -s * 0.1, -s * 0.22);
  g.bezierCurveTo(-s * 0.32, -s * 0.23, -s * 0.46, -s * 0.12, -s * 0.45, 0);
  g.closePath();
}

const rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
/** `k` of the way from one colour to another. */
const mix = (a: string, b: string, k: number) => { const q = rgb(b); return `rgb(${rgb(a).map((v, i) => Math.round(v + (q[i] - v) * k)).join()})`; };

/**
 * A sea of fire in the aura's two colours, solid like the ribbons on the card: it bursts from under the card and
 * rolls outwards, the second colour at its front and the first behind it, then burns away from the middle, so the
 * board shows again soonest where the card is. `p` runs 0…1.
 */
function drawSea(g: CanvasRenderingContext2D, [a, b]: Aura, reach: number, card: Spot, p: number, t: number, big: boolean) {
  const out = reach * (1 - (1 - p) ** 2.6), len = reach * (0.46 - 0.18 * p) * Math.min(1, 0.35 + p * 3), n = big ? 21 : 14;
  g.lineJoin = "round";
  // Licks scattered over the sea (`from`…`to` of the way out), rolling outwards with it.
  const licks = (count: number, from: number, to: number, size: number, seed: number, color: (k: number) => string) => {
    for (let k = 0; k < count; k++) {
      const s = reach * size * (0.55 + noise(seed + 1, k) * 0.9) * Math.max(0, 1 - p * 0.75);
      g.save();
      g.rotate(((k + noise(seed, k) * 0.9) / count) * TAU + t * 0.25);
      g.translate(out * (from + (to - from) * noise(seed + 2, k)), 0);
      g.rotate((noise(seed + 3, k) - 0.35) * 0.9 + Math.sin(t * 9 + k) * 0.12);
      lick(g, s, (noise(seed + 4, k) - 0.4) * 0.6);
      g.fillStyle = color(k); g.fill();
      g.restore();
    }
  };
  const band = (r: number, l: number, seed: number, color: string) => { flames(g, out * r, l, n, seed, t); g.fillStyle = color; g.fill(); };
  // Torn off the front, flying ahead.
  licks(big ? 26 : 13, 1.05, 1.42, 0.13, 21, (k) => (k % 3 ? b : a));
  // From the front inwards: the second colour (edged in white, like the card's ribbons), then the first and its bright heart.
  flames(g, out * 0.8, len, n, 1.3, t);
  g.strokeStyle = "#fff"; g.lineWidth = big ? 5 : 3; g.stroke();
  g.fillStyle = b; g.fill();
  licks(big ? 22 : 11, 0.72, 0.95, 0.24, 31, () => mix(b, "#ffffff", 0.3));
  // A pale rim where the two meet, never a blend of them: that makes a third, muddy colour.
  band(0.59, len * 0.9, 4.1, mix(a, "#ffffff", 0.6));
  band(0.55, len * 0.88, 4.1, a);
  licks(big ? 20 : 9, 0.5, 0.78, 0.22, 41, (k) => (k % 2 ? b : mix(a, "#ffffff", 0.45)));
  band(0.26, len * 0.6, 7.7, mix(a, "#ffffff", 0.6));
  g.globalCompositeOperation = "destination-out";
  // Burnt out from the middle, faster and faster, until it catches the front.
  flames(g, reach * 1.32 * p ** 1.9, reach * 0.42 * Math.min(1, p * 2), n - 3, 6.2, t);
  g.fill();
  // Never over the card itself (a little inside its edge: it's squashed for a moment as it lands).
  g.beginPath(); g.roundRect(-card.w * 0.46, -card.h * 0.46, card.w * 0.92, card.h * 0.92, card.w * 0.05); g.fill();
  g.globalCompositeOperation = "source-over";
}

/**
 * The fire is drawn "on twos", as in Spider-Verse: 12 poses a second, each held, so it looks hand-drawn. The card,
 * the glow and the board keep moving smoothly around it.
 */
export const FIRE_FPS = 12;

/**
 * The aura, `delay` ms from now: a glow under it and the sea of fire. `small` stays around the card, under the copy
 * that lands (z 58) and over the board; `big` sweeps over the board, over what's left of the ex backdrop (z 60).
 */
export function megaPulse(key: string | null, at: Spot, size: "small" | "big", delay = 0, fps = FIRE_FPS) {
  const aura = auraOf(key);
  if (!aura || typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const big = size === "big", z = big ? 60 : 57, ms = big ? 1050 : 620;
  const cx = at.x + at.w / 2, cy = at.y + at.h / 2;
  const reach = big ? Math.max(at.w * 2.8, Math.min(Math.max(innerWidth, innerHeight) * 0.46, 560)) : at.w * 1.55;
  const edge = arenaRight();
  const place = (el: HTMLElement, px: number) => {
    el.setAttribute("aria-hidden", "true");
    el.dataset.aura = "";
    el.style.cssText = `position:fixed;left:${cx - px / 2}px;top:${cy - px / 2}px;width:${px}px;height:${px}px;pointer-events:none;z-index:${z}`;
    // Its light and fire end with the arena: the log beside it stays readable.
    const over = cx + px / 2 - edge;
    if (over > 0) el.style.clipPath = `inset(0 ${over}px 0 0)`;
    document.body.appendChild(el);
  };
  // The light it throws on the board. On <body>, by itself: a blend only reaches what's in the same stacking context.
  const glow = (px: number, c: string, peak: number, dur: number) => {
    const el = document.createElement("div");
    place(el, px);
    Object.assign(el.style, { borderRadius: "50%", mixBlendMode: "screen", opacity: "0", background: softLight(c) });
    // Its first keyframe is what shows while it waits: always unlit.
    const run = el.animate([
      { opacity: 0, transform: "scale(.4)", easing: "ease-out" },
      { opacity: peak, transform: "scale(1)", offset: 0.2, easing: "ease-in-out" },
      { opacity: 0, transform: "scale(1.1)" },
    ], { duration: dur, delay, fill: "both" });
    run.onfinish = run.oncancel = () => el.remove();
  };
  glow(reach * 3, aura[1], big ? 0.55 : 0.45, ms);
  glow(reach * 1.9, aura[0], 0.35, ms * 0.6);

  // The fire. Sharp on phones, but never more than about 3 million pixels to fill.
  const px = reach * 3.1, el = document.createElement("canvas");
  const scale = Math.min(devicePixelRatio || 1, 2, 1750 / px);
  const g = el.getContext("2d");
  if (!g) return;
  const start = performance.now() + delay;
  let drawn = -1;
  const frame = (now: number) => {
    const t = now - start, pose = Math.floor((t * fps) / 1000);
    if (t >= ms) return el.remove();
    if (t >= 0 && pose !== drawn) {
      drawn = pose;
      // The middle of the time it's held: the first pose already bursts out, rather than holding on nothing.
      const held = Math.min(((pose + 0.5) * 1000) / fps, ms);
      if (!el.isConnected) { place(el, px); el.width = el.height = Math.round(px * scale); }
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, el.width, el.height);
      g.setTransform(scale, 0, 0, scale, (px / 2) * scale, (px / 2) * scale);
      drawSea(g, aura, reach, at, held / ms, held / 1000, big);
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
