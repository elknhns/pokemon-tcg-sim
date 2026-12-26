/**
 * What each Special Condition looks like on a Pokémon at Pokémon Checkup, seen from above and drawn "on twos" like the
 * Mega auras: solid shapes, 12 poses a second. Poison oozes out from under the card and bubbles, a burn licks around
 * its edge, sleep breathes a cloud and Zs, confusion turns a spiral with stars around it, paralysis crackles.
 * Imperative: a canvas put into the Pokémon's slot, over the card but under its HP, badges and damage numbers.
 * Each call returns what takes it away again.
 */
import type { SpecialCondition } from "@/engine";
import { FIRE_FPS, crest, lick, noise, softLight, wobble, type Spot } from "./mega-aura";

/** Deep, main, light, and the light it throws on the board. */
const INK: Record<SpecialCondition, [string, string, string, string]> = {
  Poisoned: ["#581C87", "#9333EA", "#D8B4FE", "#A23BFF"],
  Burned: ["#E11D0C", "#FF7A1A", "#FFE45C", "#FF6A1F"],
  Asleep: ["#1D4ED8", "#60A5FA", "#DBEAFE", "#3B82F6"],
  Confused: ["#A21CAF", "#E879F9", "#FAE8FF", "#E040FB"],
  Paralyzed: ["#A16207", "#FACC15", "#FEF9C3", "#FFD91F"],
};
const TAU = Math.PI * 2;
type G = CanvasRenderingContext2D;

/** A closed outline around the card's edge, `off(u)` px out from it at `u` (0…1 of the way round). Corners count as longer than they are: they fan out. */
function around(g: G, w: number, h: number, off: (u: number) => number) {
  const r = w * 0.1, sx = w - 2 * r, sy = h - 2 * r, arc = (Math.PI / 2) * (r + w * 0.2), total = 2 * (sx + sy + 2 * arc);
  // Each side, then the corner after it: where it starts, which way it runs.
  const sides = [[-sx / 2, -h / 2, 0, sx], [w / 2, -sy / 2, 1, sy], [sx / 2, h / 2, 2, sx], [-w / 2, sy / 2, 3, sy]] as const;
  const N = 360;
  g.beginPath();
  for (let i = 0; i < N; i++) {
    let d = (i / N) * total;
    for (const [x, y, q, len] of sides) {
      const a = (q * Math.PI) / 2, o = off(i / N);
      if (d <= len) {
        g.lineTo(x + Math.cos(a) * d + Math.sin(a) * o, y + Math.sin(a) * d - Math.cos(a) * o);
        break;
      }
      d -= len;
      if (d <= arc) {
        const n = a - Math.PI / 2 + (d / arc) * (Math.PI / 2), cx = [1, 1, -1, -1][q] * (sx / 2), cy = [-1, 1, 1, -1][q] * (sy / 2);
        g.lineTo(cx + Math.cos(n) * (r + o), cy + Math.sin(n) * (r + o));
        break;
      }
      d -= arc;
    }
  }
  g.closePath();
}
const fill = (g: G, c: string) => { g.fillStyle = c; g.fill(); };
const dot = (g: G, x: number, y: number, r: number, c: string) => { g.beginPath(); g.arc(x, y, Math.max(0, r), 0, TAU); fill(g, c); };
/** Leaves the card itself in view: what was drawn so far only shows around it. */
function clearCard(g: G, w: number, h: number) {
  g.globalCompositeOperation = "destination-out";
  g.beginPath(); g.roundRect(-w * 0.47, -h * 0.47, w * 0.94, h * 0.94, w * 0.05); g.fill();
  g.globalCompositeOperation = "source-over";
}

/** One pose. `t`: seconds in. `e`: how much of it is there, 0…1 (it swells up and dies down). */
type Draw = (g: G, w: number, h: number, t: number, e: number) => void;

const poison: Draw = (g, w, h, t, e) => {
  const [deep, main, light] = INK.Poisoned;
  // Round lobes, each swelling at its own pace.
  const ooze = (n: number, base: number, size: number, seed: number) => (u: number) => {
    const k = Math.floor(u * n), f = 2 * (u * n - k) - 1;
    return w * e * (base + size * (0.45 + 0.55 * wobble(k + 0.5, n, t * 2.6, seed)) * Math.sqrt(1 - f * f));
  };
  around(g, w, h, ooze(19, 0.03, 0.1, 3)); fill(g, deep);
  around(g, w, h, ooze(23, 0.01, 0.075, 8)); fill(g, main);
  around(g, w, h, ooze(17, 0, 0.03, 5)); fill(g, light);
  clearCard(g, w, h);
  // Bubbles rising towards you out of the ooze and over the card: they grow, then pop into a ring.
  for (let k = 0; k < 8; k++) {
    const life = 0.42 + noise(k, 2) * 0.2, age = t - noise(k, 1) * 0.75;
    if (age < 0) continue;
    const q = age / life, a = ((k + noise(k, 3)) / 8) * TAU, d = 0.25 + 0.5 * noise(k, 4);
    const x = Math.cos(a) * w * d * 0.8, y = Math.sin(a) * h * d * 0.8, r = w * (0.03 + noise(k, 5) * 0.04);
    if (q < 0.75) {
      const s = r * Math.min(1, q * 1.9);
      dot(g, x, y, s, deep); dot(g, x, y, s * 0.82, main); dot(g, x - s * 0.3, y - s * 0.32, s * 0.28, light);
    } else if (q < 1.15) {
      const z = (q - 0.75) / 0.4;
      g.strokeStyle = light; g.lineWidth = w * 0.022 * (1 - z) + 0.5;
      g.beginPath(); g.arc(x, y, r * (1 + z * 0.7), 0, TAU); g.stroke();
      for (let i = 0; i < 5; i++) dot(g, x + Math.cos(i * 1.256 + k) * r * (1.2 + z), y + Math.sin(i * 1.256 + k) * r * (1.2 + z), r * 0.17 * (1 - z), main);
    }
  }
};

const burn: Draw = (g, w, h, t, e) => {
  const [deep, main, light] = INK.Burned;
  const fire = (n: number, size: number, seed: number) => (u: number) =>
    w * e * (0.02 + size * (crest(u, n, t * 3.4, seed) ** 1.7 * (0.35 + 0.9 * wobble(u * 8, 8, t * 2.4, seed + 5)) + crest(u, n * 2, t * 5, seed + 2) ** 3 * 0.2));
  around(g, w, h, fire(26, 0.1, 1)); fill(g, deep);
  around(g, w, h, fire(26, 0.065, 1)); fill(g, main);
  around(g, w, h, fire(26, 0.02, 1)); fill(g, light);
  clearCard(g, w, h);
  // Tongues creeping in over the card's edge, and embers flung off.
  for (let k = 0; k < 9; k++) {
    const a = ((k + noise(k, 7) * 0.7) / 9) * TAU, s = w * (0.06 + noise(k, 8) * 0.05) * e * (0.7 + 0.5 * wobble(k + 0.5, 9, t * 5, 4));
    g.save();
    g.translate(Math.cos(a) * w * 0.47, Math.sin(a) * h * 0.47); g.rotate(a + Math.sin(t * 10 + k) * 0.35);
    lick(g, s, 0.2); fill(g, main); g.scale(0.55, 0.55); lick(g, s, 0.2); fill(g, light);
    g.restore();
  }
  for (let k = 0; k < 9; k++) {
    const q = (t * (0.9 + noise(k, 9) * 0.8) + noise(k, 10)) % 1, a = ((k + noise(k, 11)) / 9) * TAU;
    dot(g, Math.cos(a) * w * (0.5 + q * 0.18), Math.sin(a) * (h * 0.5 + w * q * 0.18), w * 0.02 * (1 - q) * e, k % 2 ? light : main);
  }
};

/** A solid "Z", `s` high. */
function zed(g: G, s: number) {
  g.beginPath();
  ([[-0.42, -0.5], [0.45, -0.5], [0.45, -0.27], [-0.08, 0.26], [0.45, 0.26], [0.45, 0.5], [-0.46, 0.5], [-0.46, 0.27], [0.08, -0.26], [-0.42, -0.26]] as const).forEach(([x, y]) => g.lineTo(x * s, y * s));
  g.closePath();
}
const sleep: Draw = (g, w, h, t, e) => {
  const [deep, main, light] = INK.Asleep;
  // One slow breath: the cloud swells and settles.
  const breath = 0.8 + 0.2 * Math.sin(t * 4.2);
  const cloud = (n: number, base: number, size: number, seed: number) => (u: number) => {
    const k = Math.floor(u * n), f = 2 * (u * n - k) - 1;
    return w * e * breath * (base + size * (0.6 + 0.4 * noise(k, seed)) * Math.sqrt(1 - f * f));
  };
  around(g, w, h, cloud(13, 0.035, 0.095, 2)); fill(g, deep);
  around(g, w, h, cloud(13, 0.01, 0.08, 2)); fill(g, main);
  around(g, w, h, cloud(16, 0, 0.03, 6)); fill(g, light);
  clearCard(g, w, h);
  // Zs drift off the card, growing as they come nearer.
  for (let k = 0; k < 6; k++) {
    const q = (t - k * 0.24) / 1.05;
    if (q <= 0 || q >= 1) continue;
    const side = k % 2 ? -1 : 1, s = w * (0.08 + q * 0.15) * Math.min(1, (1 - q) * 5);
    g.save();
    g.translate(side * w * (0.05 + q * 0.34) + Math.sin(q * 7 + k) * w * 0.05, h * (0.14 - q * 0.5)); g.rotate(side * 0.28 + Math.sin(t * 5 + k) * 0.12);
    zed(g, s); g.lineJoin = "round"; g.strokeStyle = deep; g.lineWidth = s * 0.26; g.stroke(); fill(g, k % 3 === 1 ? light : "#fff");
    g.restore();
  }
};

function star(g: G, r: number) {
  g.beginPath();
  for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU - Math.PI / 2, d = i % 2 ? r * 0.45 : r; g.lineTo(Math.cos(a) * d, Math.sin(a) * d); }
  g.closePath();
}
const confuse: Draw = (g, w, h, t, e) => {
  const [deep, main, light] = INK.Confused;
  // A wavering ring that never sits still.
  const ring = (base: number, size: number, k: number) => (u: number) => w * e * (base + size * (0.5 + 0.5 * Math.sin(u * TAU * 7 + t * 9 * k)));
  around(g, w, h, ring(0.03, 0.085, 1)); fill(g, deep);
  around(g, w, h, ring(0.01, 0.06, -1)); fill(g, main);
  clearCard(g, w, h);
  // Two arms of a solid spiral turning over the card, thick outside and thin in the middle.
  g.lineCap = "round";
  for (const [ink, wide] of [[deep, 0.045], [light, 0.022]] as const) for (const arm of [0, Math.PI]) {
    g.strokeStyle = ink;
    for (let i = 0; i < 44; i++) {
      const p = (k: number) => { const q = k / 44, a = arm + q * TAU * 1.35 - t * 7, d = w * 0.27 * q * e; return [Math.cos(a) * d, Math.sin(a) * d] as const; };
      g.lineWidth = w * wide * (0.3 + (i / 44) * 0.9);
      g.beginPath(); g.moveTo(...p(i)); g.lineTo(...p(i + 1)); g.stroke();
    }
  }
  // Stars circling it.
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * TAU + t * 3.6, s = w * 0.055 * e * (0.8 + 0.35 * Math.sin(t * 11 + k * 2));
    g.save();
    g.translate(Math.cos(a) * w * 0.55, Math.sin(a) * h * 0.53); g.rotate(t * 4 + k);
    star(g, s * 1.4); fill(g, deep); star(g, s); fill(g, k % 2 ? "#FDE047" : "#fff");
    g.restore();
  }
};

const paralyze: Draw = (g, w, h, t, e) => {
  const [deep, main, light] = INK.Paralyzed;
  const pose = Math.round(t * FIRE_FPS);
  // A jagged charge around the edge, a new shape every pose.
  const spikes = (n: number, size: number, seed: number) => (u: number) => {
    const k = Math.floor(u * n), f = u * n - k;
    return w * e * (0.015 + size * (0.25 + noise(k + seed, pose)) * (1 - Math.abs(2 * f - 1)) ** 1.5);
  };
  around(g, w, h, spikes(30, 0.11, 1)); fill(g, deep);
  around(g, w, h, spikes(30, 0.075, 1)); fill(g, main);
  clearCard(g, w, h);
  // Bolts leaping across the card from edge to edge.
  g.lineJoin = "miter"; g.lineCap = "round";
  const bolts = Array.from({ length: 2 }, (_, k) => {
    const a = noise(k, pose) * TAU, b = a + Math.PI * (0.7 + 0.6 * noise(k + 4, pose));
    const [x0, y0, x1, y1] = [Math.cos(a) * w * 0.5, Math.sin(a) * h * 0.5, Math.cos(b) * w * 0.5, Math.sin(b) * h * 0.5];
    const len = Math.hypot(x1 - x0, y1 - y0) || 1;
    return Array.from({ length: 8 }, (_, i) => {
      const q = i / 7, j = i && i < 7 ? (noise(k * 9 + i, pose + 3) - 0.5) * w * 0.34 : 0;
      return [x0 + (x1 - x0) * q - ((y1 - y0) / len) * j, y0 + (y1 - y0) * q + ((x1 - x0) / len) * j] as const;
    });
  });
  for (const [ink, wide] of [[deep, 0.045], [main, 0.029], ["#fff", 0.011]] as const) for (const b of bolts) {
    g.beginPath(); b.forEach(([x, y]) => g.lineTo(x, y));
    g.strokeStyle = ink; g.lineWidth = w * wide * e; g.stroke();
  }
  // Sparks.
  for (let k = 0; k < 8; k++) {
    const a = ((k + noise(k, pose)) / 8) * TAU, d = 0.55 + noise(k + 20, pose) * 0.12;
    g.save(); g.translate(Math.cos(a) * w * d, Math.sin(a) * h * d * 0.95); g.rotate(a);
    g.fillStyle = k % 2 ? light : main; g.fillRect(-w * 0.03 * e, -w * 0.008, w * 0.06 * e, w * 0.016);
    g.restore();
  }
};

/** How strong the cure's burst and the light on the board are. All five frame the card and no more: they come up at every checkup. */
const REACH = 0.5;

const DRAW: Record<SpecialCondition, Draw> = { Poisoned: poison, Burned: burn, Asleep: sleep, Confused: confuse, Paralyzed: paralyze };

/** Recovered: the condition breaks off the card in pieces of its own colour and a clean white ring runs out. `p`: 0…1. */
function drawCure(g: G, w: number, h: number, c: SpecialCondition, p: number) {
  const [deep, main, light] = INK[c], out = (1 - (1 - p) ** 2.4) * REACH, thin = (1 - p) * REACH;
  around(g, w, h, () => w * 0.52 * out); fill(g, "#fff");
  g.globalCompositeOperation = "destination-out";
  around(g, w, h, () => w * (0.52 * out - 0.11 * thin)); g.fill();
  g.globalCompositeOperation = "source-over";
  for (let k = 0; k < 22; k++) {
    const a = ((k + noise(k, 13) * 0.8) / 22) * TAU, d = 0.5 + out * (0.25 + noise(k, 14) * 0.45), s = w * (0.09 + noise(k, 15) * 0.08) * Math.sqrt(thin);
    g.save(); g.translate(Math.cos(a) * w * d, Math.sin(a) * (h * 0.5 + w * (d - 0.5))); g.rotate(a + p * 4 + k);
    g.beginPath(); g.moveTo(s, 0); g.lineTo(-s * 0.6, s * 0.7); g.lineTo(-s * 0.4, -s * 0.8); g.closePath(); fill(g, [deep, main, light][k % 3]);
    g.restore();
  }
}

/** Waiting for a coin to be thrown: how long it has waited so far (ms), once it does. */
export type Waited = () => number;

/** Draws on a canvas in `slot`, around its card (`at`), `ms` long from `delay` (plus what it `waited`), a pose at a time. `left`: seconds to go. */
function flipbook(slot: HTMLElement, at: Spot, ms: number, delay: number, draw: (g: G, t: number, p: number, left: number) => void, waited: Waited = () => 0) {
  const px = Math.max(at.w, at.h) * 2.1, el = document.createElement("canvas"), scale = Math.min(devicePixelRatio || 1, 2);
  const g = el.getContext("2d"), start = performance.now() + delay;
  let drawn = -1, id = 0;
  const frame = (now: number) => {
    const t = now - start, pose = Math.floor((t * FIRE_FPS) / 1000);
    const end = ms + waited();
    if (!g || t >= end) return el.remove();
    if (t >= 0 && pose !== drawn) {
      drawn = pose;
      const held = Math.min(((pose + 0.5) * 1000) / FIRE_FPS, end);
      if (!el.isConnected) {
        el.setAttribute("aria-hidden", "true");
        el.dataset.condition = "";
        el.style.cssText = `position:absolute;left:${(at.w - px) / 2}px;top:${(at.h - px) / 2}px;width:${px}px;height:${px}px;max-width:none;pointer-events:none;z-index:6`;
        slot.appendChild(el);
        el.width = el.height = Math.round(px * scale);
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, el.width, el.height);
      g.setTransform(scale, 0, 0, scale, (px / 2) * scale, (px / 2) * scale);
      draw(g, held / 1000, held / end, (end - held) / 1000);
    }
    id = requestAnimationFrame(frame);
  };
  id = requestAnimationFrame(frame);
  return () => { cancelAnimationFrame(id); el.remove(); };
}

/** The condition on the Pokémon in `slot` (on screen at `at`), from `delay` ms on for `ms`; `cure` (ms, on the same clock): when it breaks off instead. `waited`: it goes on for that much longer. */
export function conditionFx(c: SpecialCondition, slot: HTMLElement, at: Spot, delay: number, ms: number, cure?: number, waited?: Waited): () => void {
  const live = cure === undefined ? ms : cure - delay;
  const stops = [flipbook(slot, at, live, delay, (g, t, _, left) => {
    DRAW[c](g, at.w, at.h, t, Math.min(1, 0.45 + t * 4) * (cure === undefined ? Math.min(1, 0.15 + left * 4) : 1));
  }, waited)];
  if (cure !== undefined && !waited) stops.push(cureFx(c, slot, at, cure));
  // The light it throws on the board: on <body>, since a blend only reaches its own stacking context.
  const glow = document.createElement("div"), size = at.h * (1 + 1.6 * REACH);
  glow.setAttribute("aria-hidden", "true");
  glow.dataset.condition = "";
  Object.assign(glow.style, {
    position: "fixed", left: `${at.x + at.w / 2 - size / 2}px`, top: `${at.y + at.h / 2 - size / 2}px`, width: `${size}px`, height: `${size}px`, pointerEvents: "none", zIndex: "43",
    borderRadius: "50%", mixBlendMode: "screen", opacity: "0", background: softLight(INK[c][3]),
  });
  const lit = glow.animate([
    { opacity: 0, transform: "scale(.5)", easing: "ease-out" }, { opacity: 0.6 * REACH, transform: "scale(1)", offset: 0.22 },
    { opacity: 0.4 * REACH, transform: "scale(.94)", offset: 0.6 }, { opacity: 0, transform: "scale(1.05)" },
  ], { duration: live + 200, delay, fill: "both" });
  lit.onfinish = () => glow.remove();
  stops.push(() => { lit.cancel(); glow.remove(); });
  return () => stops.forEach((f) => f());
}

/** It breaks off, `delay` ms from now (conditionFx does this itself, except for one that waits: it can't tell when). */
export const cureFx = (c: SpecialCondition, slot: HTMLElement, at: Spot, delay: number) => flipbook(slot, at, 460, delay, (g, _, p) => drawCure(g, at.w, at.h, c, p));
