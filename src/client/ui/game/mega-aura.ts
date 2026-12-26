/**
 * Each Mega's aura: two colours of its own, pulsing out from the spot where its card is slammed
 * down (big as it comes into play, small each time it attacks). Imperative, like the card flights
 * and the shake: no re-render, and it keeps time with the slam it belongs to.
 */
import { card, isPokemon } from "@/engine/catalog";
import { TYPE_COLOR } from "./model";

export type Aura = readonly [string, string];

/** Picked from each card's own art. By English name, without "Mega" and "ex", so every printing shares it. */
export const MEGA_AURA: Record<string, Aura> = {
  "Abomasnow": ["#7DD3FC", "#C084FC"],
  "Absol": ["#60A5FA", "#FDE047"],
  "Absol Z": ["#FB3B7F", "#6D8BFF"],
  "Audino": ["#FFB3D1", "#FDE68A"],
  "Camerupt": ["#FF6B2C", "#A3E635"],
  "Chandelure": ["#A78BFA", "#FDE047"],
  "Charizard X": ["#38A8FF", "#FF8A2A"],
  "Charizard Y": ["#FF5722", "#FFC42E"],
  "Clefable": ["#FF9EC8", "#5EEAD4"],
  "Darkrai": ["#9F7BFF", "#A3F545"],
  "Delphox": ["#FF5A36", "#C77DFF"],
  "Diancie": ["#FF8AD0", "#BFE3FF"],
  "Dragalge": ["#F0529C", "#4ADE80"],
  "Dragonite": ["#FFB347", "#67E8F9"],
  "Eelektross": ["#FF5E3A", "#8B7BFF"],
  "Emboar": ["#FF3D2E", "#FFD23F"],
  "Excadrill": ["#CBD5E1", "#F43F5E"],
  "Feraligatr": ["#FF4D4D", "#38BDF8"],
  "Floette": ["#FF7AAE", "#8FA2FF"],
  "Froslass": ["#BDE8FF", "#FF5C6C"],
  "Gallade": ["#4ADE80", "#FF6FA8"],
  "Garchomp Z": ["#FF7A3D", "#9A7BFF"],
  "Gardevoir": ["#FF7EC3", "#5EE68A"],
  "Gengar": ["#9B5CFF", "#FF3EA5"],
  "Glimmora": ["#6C7BFF", "#2EE6D6"],
  "Golisopod": ["#B9C6D8", "#B65CFF"],
  "Golurk": ["#5EC8E5", "#FFC14D"],
  "Greninja": ["#3B9DFF", "#FF5D7A"],
  "Hawlucha": ["#FF5340", "#FFE24D"],
  "Heatran": ["#FF9124", "#D5DCE8"],
  "Heracross": ["#4C8DFF", "#FFD84A"],
  "Kangaskhan": ["#E8A66A", "#6FB7FF"],
  "Latias": ["#A78BFF", "#FFDD55"],
  "Lopunny": ["#D9A273", "#FF5CA8"],
  "Lucario": ["#3FA0FF", "#FF4B4B"],
  "Lucario Z": ["#45D6F5", "#FF6BD0"],
  "Malamar": ["#5C8BFF", "#FF73E0"],
  "Manectric": ["#FFE13A", "#4FB4FF"],
  "Mawile": ["#FF5FA2", "#C9B8FF"],
  "Meganium": ["#8BE04E", "#FF86B8"],
  "Pyroar": ["#FF6A2B", "#FFE08A"],
  "Rayquaza": ["#2EDC82", "#FFC93C"],
  "Scrafty": ["#FF7043", "#7FB2D9"],
  "Sharpedo": ["#4F9DFF", "#FFB02E"],
  "Skarmory": ["#FFCB3D", "#5AA2FF"],
  "Slowbro": ["#FF9BB3", "#C9F27B"],
  "Starmie": ["#A06BFF", "#FFB84A"],
  "Tatsugiri": ["#FF7A4A", "#FFE866"],
  "Venusaur": ["#45D3B8", "#FF6F91"],
  "Zeraora": ["#6FE3FF", "#FFF07A"],
  "Zygarde": ["#7BEA3C", "#FF5FB0"],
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
/** A shockwave: a glowing band with a white-hot line in it, hollow in the middle. */
const wave = (c: string) => `radial-gradient(closest-side, ${c}00 58%, ${c}40 70%, ${c} 83%, color-mix(in srgb, ${c} 45%, #fff) 88%, ${c} 92%, ${c}00)`;

/** Where the card lands (page pixels). */
export interface Spot { x: number; y: number; w: number; h: number }

/**
 * The pulse, `delay` ms from now. `small` stays around the card, under the copy that lands (z 58) and over the
 * board; `big` sweeps over the board, over what's left of the ex backdrop (z 60). Every light is an element of
 * its own on <body>: a blend only reaches what's in the same stacking context.
 */
export function megaPulse(key: string | null, at: Spot, size: "small" | "big", delay = 0) {
  const aura = auraOf(key);
  if (!aura || typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const [a, b] = aura, big = size === "big";
  const cx = at.x + at.w / 2, cy = at.y + at.h / 2;
  const reach = big ? Math.max(at.w * 5, Math.min(Math.max(innerWidth, innerHeight) * 0.9, 900)) : at.w * 3.4;
  const light = (px: number, background: string, frames: Keyframe[], ms: number, wait = 0) => {
    const el = document.createElement("div");
    el.setAttribute("aria-hidden", "true");
    el.dataset.aura = "";
    el.style.cssText = `position:fixed;left:${cx - px / 2}px;top:${cy - px / 2}px;width:${px}px;height:${px}px;border-radius:50%;pointer-events:none;mix-blend-mode:screen;opacity:0;z-index:${big ? 60 : 57}`;
    el.style.background = background;
    document.body.appendChild(el);
    // Its first keyframe is what shows while it waits: always unlit.
    const run = el.animate(frames, { duration: ms, delay: delay + wait, fill: "both" });
    run.onfinish = run.oncancel = () => el.remove();
  };
  const glow = (peak: number): Keyframe[] => [
    { opacity: 0, transform: "scale(.4)", easing: "ease-out" },
    { opacity: peak, transform: "scale(1)", offset: 0.12, easing: "ease-out" },
    { opacity: 0, transform: "scale(1.12)" },
  ];
  const spread: Keyframe[] = [
    { opacity: 0, transform: "scale(.16)" },
    { opacity: 1, transform: "scale(.2)", offset: 0.04, easing: "cubic-bezier(.15,.7,.3,1)" },
    { opacity: 0.5, offset: 0.5 },
    { opacity: 0, transform: "scale(1)" },
  ];
  // The light of the impact: white at the card, the second colour wide around it, the first inside.
  light(at.w * (big ? 5.2 : 3.6), softLight(b), glow(big ? 0.9 : 0.7), big ? 760 : 460);
  light(at.w * (big ? 3.4 : 2.5), softLight(a), glow(1), big ? 620 : 380);
  light(at.w * (big ? 2.2 : 1.7), softLight("#ffffff"), glow(big ? 0.9 : 0.6), big ? 300 : 220);
  // Two pulses, one of each colour; the big one ends on an echo of the first. Each stops short of the one before:
  // where two colours overlap they add up to white.
  light(reach, wave(a), spread, big ? 760 : 460);
  light(reach * 0.76, wave(b), spread, big ? 860 : 500, big ? 130 : 90);
  if (!big) return;
  light(reach * 0.5, wave(a), spread, 760, 280);
  // Sparks of both colours, thrown out evenly all around (the board is seen from above: nothing falls).
  for (let k = 0; k < 18; k++) {
    const t = (k / 18) * Math.PI * 2 + (k % 2) * 0.12, r = at.w * (1.7 + ((k * 5) % 7) * 0.22);
    const to = `translate(${(Math.cos(t) * r).toFixed(1)}px,${(Math.sin(t) * r).toFixed(1)}px)`;
    const c = k % 2 ? b : a;
    light(16 + (k % 3) * 7, `radial-gradient(closest-side, #fff 22%, ${c} 42%, ${c}00)`, [
      { opacity: 0, transform: "translate(0,0) scale(.6)" },
      { opacity: 1, offset: 0.05, transform: "translate(0,0) scale(1)", easing: "cubic-bezier(.1,.7,.3,1)" },
      { opacity: 1, offset: 0.6 },
      { opacity: 0, transform: `${to} scale(.2)` },
    ], 640 + (k % 4) * 70);
  }
}
