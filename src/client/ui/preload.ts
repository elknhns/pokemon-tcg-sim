"use client";
/**
 * Fetch images before the screen that needs them. The loaded <img> objects are kept, so the browser
 * reuses them for the same URL without asking the server again.
 */
import { getImageProps } from "next/image";
import { useEffect, useState } from "react";

const kept = new Map<string, { img: HTMLImageElement; done: Promise<boolean>; ready: boolean }>();

/** Pictures that didn't load on this page (their site is down): drawn from elsewhere (card-art.ts) for a while, then tried again. */
const down = new Map<string, number>();
const DOWN_MS = 5 * 60_000;
export const markDown = (src: string) => void down.set(src, Date.now());
export const isDown = (src: string) => Date.now() - (down.get(src) ?? -Infinity) < DOWN_MS;

/** Pictures to use instead of others when those are down. */
export const standIns = new Map<string, string>();
/** TCGdex's pictures are already small WebP files that browsers keep for a year: no need to spend Vercel's monthly resizes on them. */
export const isDirect = (src: unknown) => typeof src === "string" && src.startsWith("https://assets.tcgdex.net/");

function load(id: string, set: (img: HTMLImageElement) => void): Promise<boolean> {
  const have = kept.get(id);
  if (have) return have.done;
  const img = new Image();
  set(img);
  // A broken image counts as done: nobody waits for art that won't come. It's tried again next time.
  const done = img.decode().then(() => { kept.get(id)!.ready = true; return true; }, () => { kept.delete(id); return false; });
  kept.set(id, { img, done, ready: false });
  return done;
}

/** An image drawn with next/image `fill` and these `sizes` (they must match, or another size is fetched). */
export const preloadImage = (src: string, sizes: string): Promise<boolean> => load(`${sizes}|${src}`, (img) => fill(img, src, sizes)).then((ok) => { if (!ok) markDown(src); return ok; });
function fill(img: HTMLImageElement, src: string, sizes: string) {
  const { props } = getImageProps({ src, alt: "", fill: true, sizes, unoptimized: isDirect(src) });
  img.sizes = props.sizes ?? "";
  img.srcset = props.srcSet ?? "";
  img.src = props.src;
}

/** It's loaded and decoded: drawing it again is instant. */
export const isLoaded = (src: string, sizes: string) => !!kept.get(`${sizes}|${src}`)?.ready;

/** A new <img> of it, drawn at once if it's already loaded (`decoding: sync`, or it would be blank for a frame). */
export function shownImage(src: string, sizes: string): HTMLImageElement {
  const img = new Image();
  img.alt = "";
  img.draggable = false;
  img.decoding = "sync";
  fill(img, src, sizes);
  return img;
}

/** An image used as it is (CSS backgrounds: the coins). */
export const preloadRaw = (src: string): Promise<boolean> => load(src, (img) => { img.src = src; });

/** True once `work` has finished, or after `capMs`: a slow image delays a screen a little, never blocks it. */
export function useReady(work: () => Promise<unknown>, capMs: number): boolean {
  const [ready, setReady] = useState(false);
  const [run] = useState(() => work);
  useEffect(() => {
    let live = true;
    const done = () => { if (live) setReady(true); };
    const t = setTimeout(done, capMs);
    run().then(done, done);
    return () => { live = false; clearTimeout(t); };
  }, [run, capMs]);
  return ready;
}
