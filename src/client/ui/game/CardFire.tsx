"use client";
/** A Mega's card catching fire in its own two colours while `lit`, and burning out after. Nothing for any other card. */
import { useEffect, useMemo, useRef } from "react";
import { drawCardFire } from "./card-fire";
import { auraOf, type Aura } from "./mega-aura";

/** Room for the flames around the card, in card widths: at each side, and above. */
const SIDE = 0.4;
const ABOVE = 0.8;
/** Card height / width. */
const HEIGHT = 88 / 63;
/** How long each drawing of the fire is held: short enough to flow, long enough to look drawn by hand. */
const POSE_MS = 60;
/** From nothing to full fire. */
const CATCH_MS = 260;
/** How long new flames still come up, smaller and smaller, once it isn't lit; the last ones then burn away. */
const FADE_MS = 500;
/** The longest a flame or spark lives (s): how far back its heat is asked for. */
const LIFE = 2;

/** Goes inside the card's own (positioned) element, over its face: small flames climb onto the card too. */
export function CardFire({ cardKey, lit }: { cardKey: string | null; lit: boolean }) {
  const aura = useMemo(() => auraOf(cardKey), [cardKey]);
  return aura && <Fire aura={aura} lit={lit} />;
}

function Fire({ aura, lit }: { aura: Aura; lit: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  /** Its heat, 0…1, over the last `LIFE` seconds, newest last: kept between hovers, so it catches again from where it was. */
  const past = useRef<{ t: number; heat: number }[]>([]);

  useEffect(() => {
    const el = canvas.current;
    const g = el?.getContext("2d");
    if (!el || !g || (!lit && !past.current.length)) return;
    const draw = (t: number) => {
      const scale = Math.min(devicePixelRatio || 1, 2);
      const card = el.parentElement!.offsetWidth * scale;
      const width = Math.round(card * (1 + SIDE * 2)), height = Math.round(card * (HEIGHT + ABOVE));
      if (el.width !== width || el.height !== height) { el.width = width; el.height = height; }
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, width, height);
      if (!past.current.length) return;
      g.setTransform(card, 0, 0, card, card * SIDE, card * ABOVE);
      drawCardFire(g, aura, HEIGHT, t, (s) => past.current.reduce((m, p, i, all) => (p.t >= t - s || i === all.length - 1 ? Math.max(m, p.heat) : m), 0));
    };
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      past.current = lit ? [{ t: 1, heat: 1 }] : [];
      draw(1);
      return;
    }
    let frame = 0, pose = -1, last = performance.now();
    const tick = (now: number) => {
      const next = Math.floor(now / POSE_MS);
      if (next !== pose) {
        pose = next;
        const ms = Math.max(now - last, POSE_MS), t = (pose * POSE_MS) / 1000;
        last = now;
        const heat = Math.min(1, Math.max(0, (past.current.at(-1)?.heat ?? 0) + (lit ? ms / CATCH_MS : -ms / FADE_MS)));
        past.current = [...past.current.filter((p) => p.t >= t - LIFE), { t, heat }];
        if (past.current.every((p) => !p.heat)) past.current = [];
        draw(t);
        if (!past.current.length) return; // burnt out: nothing runs until it's lit again
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [aura, lit]);

  return (
    <canvas ref={canvas} aria-hidden className="pointer-events-none absolute max-w-none"
      style={{ left: `${-SIDE * 100}%`, bottom: 0, width: `${(1 + SIDE * 2) * 100}%`, aspectRatio: `${1 + SIDE * 2} / ${HEIGHT + ABOVE}` }} />
  );
}
