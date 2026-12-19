"use client";
/**
 * Fetch images before the screen that needs them. The loaded <img> objects are kept, so the browser
 * reuses them for the same URL without asking the server again.
 */
import { getImageProps } from "next/image";
import { useEffect, useState } from "react";

const kept = new Map<string, { img: HTMLImageElement; done: Promise<void> }>();

function load(id: string, set: (img: HTMLImageElement) => void): Promise<void> {
  const have = kept.get(id);
  if (have) return have.done;
  const img = new Image();
  set(img);
  // A broken image counts as done: nobody waits for art that won't come. It's tried again next time.
  const done = img.decode().catch(() => void kept.delete(id));
  kept.set(id, { img, done });
  return done;
}

/** An image drawn with next/image `fill` and these `sizes` (they must match, or another size is fetched). */
export const preloadImage = (src: string, sizes: string): Promise<void> =>
  load(`${sizes}|${src}`, (img) => {
    const { props } = getImageProps({ src, alt: "", fill: true, sizes });
    img.sizes = props.sizes ?? "";
    img.srcset = props.srcSet ?? "";
    img.src = props.src;
  });

/** An image used as it is (CSS backgrounds: the coins). */
export const preloadRaw = (src: string): Promise<void> => load(src, (img) => { img.src = src; });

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
