"use client";
/**
 * Card art, loaded before it's needed. Every small copy of a card (hand, board, flights) is the same file at the same
 * size, so one download does for all of them; the large one (Active, centre stage, spotlight) is `BIG_SIZES`.
 */
import { card, isPokemon } from "@/engine/catalog";
import { isDown, markDown, preloadImage, shownImage } from "../preload";
import { cardArt, energyIcon, TYPE_COLOR } from "./model";

/** 128px: the 384 px file (next.config.ts) is enough for it on the sharpest phones too. */
export const SMALL_SIZES = "128px", BIG_SIZES = "320px";

/**
 * The same card's English art on TCGdex, for when the official Indonesian site is down (it closes for maintenance, and
 * everything not in our cache goes with it). By its TCGdex number; not every card has a picture there (basic Energy).
 */
export function altArt(tcgdexId: string, big: boolean): string | null {
  const m = /^((sv|me)[\w.]*|30th)-(\w+)$/.exec(tcgdexId);
  return m && `https://assets.tcgdex.net/en/${m[2] ?? "me"}/${m[1]}/${m[3]}/${big ? "high" : "low"}.webp`;
}

/** The picture to draw a card with: its own, or where that didn't load the English one, or null (its tile). */
export function artOf(key: string, big = false): string | null {
  const own = cardArt(key, big);
  return [own, own && altArt(card(key).tcgdexId, big)].find((x) => x && !isDown(x)) ?? null;
}

/** The type's symbol, for an Energy card's tile. */
export function tileIcon(key: string): string | null {
  const d = card(key);
  return d.category === "Energy" && d.provides ? energyIcon(d.provides) : null;
}

/** Its name there: "Energi Dasar Daun", without the braces around the type. */
export const tileName = (key: string) => card(key).nameId.replace(/[{}]/g, "");

/** The colour of a card's tile: what it shows until its art is there. */
export function tileColor(key: string): string {
  const d = card(key);
  return isPokemon(d) ? TYPE_COLOR[d.types[0]] : d.category === "Energy" ? TYPE_COLOR[d.provides ?? "Colorless"] : "#DCE3F2";
}

/** A few at a time: a deck's worth at once would hold up the cards already on screen (and the card sites refuse bursts). */
const AT_ONCE = 4;
const queue: { key: string; big: boolean; src: string; sizes: string }[] = [];
const asked = new Set<string>();
let running = 0;
function next() {
  while (running < AT_ONCE && queue.length) {
    const { key, big, src, sizes } = queue.shift()!;
    running++;
    void preloadImage(src, sizes).then((ok) => {
      running--;
      // That one's site is down: the other picture, if there is one.
      if (!ok) warmCards([key], { big, soon: true });
      next();
    });
  }
}
/** Loads these cards' art in the background. `soon`: ahead of what's already waiting. */
export function warmCards(keys: Iterable<string | null | undefined>, { big = false, soon = false } = {}) {
  if (typeof Image === "undefined" || !Image.prototype.decode) return; // not in a browser
  const add: typeof queue = [];
  for (const k of new Set(keys)) {
    const src = k ? artOf(k, big) : null, sizes = big ? BIG_SIZES : SMALL_SIZES;
    if (!k || !src || asked.has(`${sizes}|${src}`)) continue;
    asked.add(`${sizes}|${src}`);
    add.push({ key: k, big, src, sizes });
  }
  if (soon) queue.unshift(...add); else queue.push(...add);
  next();
}

/** A card's face for a flight, filling its parent: its art (the same files the board uses) over its tile until that's there. */
export function flyingFace(key: string, big: boolean): HTMLElement {
  const face = document.createElement("div");
  face.style.cssText = `position:absolute;inset:0;border-radius:6%;overflow:hidden;container-type:inline-size;background:${tileColor(key)}`;
  const name = document.createElement("span");
  name.textContent = tileName(key);
  name.style.cssText = "display:block;padding:7cqw;font-size:13cqw;line-height:1.15;font-weight:700;color:#020617;overflow-wrap:break-word";
  face.appendChild(name);
  const small = artOf(key), large = big ? artOf(key, true) : null;
  for (const [src, sizes] of [[small, SMALL_SIZES], [large, BIG_SIZES]] as const) {
    if (!src) continue;
    const img = shownImage(src, sizes);
    img.style.cssText = "position:absolute;inset:0;width:100%;height:100%;object-fit:cover";
    const seen = () => { face.style.background = "none"; name.remove(); };
    if (img.complete && img.naturalWidth) seen();
    else { img.onload = seen; img.onerror = () => { markDown(src); img.remove(); }; }
    face.appendChild(img);
  }
  return face;
}
