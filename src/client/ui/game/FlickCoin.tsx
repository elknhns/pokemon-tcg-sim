"use client";
/**
 * A coin its player throws, like TCG Pocket's: flick it as softly or as hard as you like (a tap, Enter or Space
 * throws it too). Only the show changes, how high it goes, how long and how fast it spins: the result is the
 * server's, already decided. Left alone, it throws itself after AUTO_MS so the game never waits on it for long.
 */
import { motion, useMotionValue } from "motion/react";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { sfx } from "@/client/audio/sfx";
import type { CoinConfig } from "@/data/decklists";
import { CoinBack, CoinFace } from "../lobby/CoinFace";
import { flickPower, flightOf, TAP_POWER } from "./flick";

export const AUTO_MS = 6000;
export const FLICK_HINT = "Geser ke atas untuk melempar";

/** `onThrow`: thrown, and it lands `ms` from now. */
export function FlickCoin({ coin, size, heads, reduce, onThrow }: { coin: CoinConfig; size: number; heads: boolean; reduce: boolean; onThrow: (ms: number) => void }) {
  const [flight, setFlight] = useState<ReturnType<typeof flightOf> | null>(null);
  const x = useMotionValue(0), y = useMotionValue(0);
  const grab = useRef<{ x: number; y: number; trail: { x: number; y: number; t: number }[] } | null>(null);
  const thrown = useRef(false);
  const el = useRef<HTMLButtonElement>(null);
  const throwIt = (power: number) => {
    if (thrown.current) return;
    thrown.current = true;
    // As high as it goes without leaving the screen (it may be drawn larger than `size`).
    const r = el.current?.getBoundingClientRect(), k = r && r.width ? r.width / size : 1;
    const f = flightOf(power, reduce, r ? Math.max(0, (r.top + r.height / 2 - r.height * 0.85 - 8) / k) : undefined);
    setFlight(f);
    sfx("coinFlip");
    onThrow(f.ms);
  };
  const latest = useRef(throwIt);
  useEffect(() => { latest.current = throwIt; });
  useEffect(() => {
    const t = setTimeout(() => latest.current(TAP_POWER), AUTO_MS);
    return () => clearTimeout(t);
  }, []);

  const point = (e: PointerEvent) => ({ x: e.clientX, y: e.clientY, t: e.timeStamp });
  const drop = (e: PointerEvent) => {
    const g = grab.current;
    if (!g) return;
    grab.current = null;
    throwIt(flickPower([...g.trail, point(e)]));
  };
  return (
    <motion.button ref={el} type="button" autoFocus aria-label="Lempar koin" disabled={!!flight} data-flick={flight ? "thrown" : "ready"}
      className="pointer-events-auto relative block cursor-grab touch-none rounded-full outline-none select-none focus-visible:ring-4 focus-visible:ring-white/70 active:cursor-grabbing disabled:cursor-default"
      style={{ width: size, height: size, x, y, transformStyle: "preserve-3d", transformPerspective: 800 }}
      initial={reduce ? false : { scale: 0.4, opacity: 0 }}
      animate={flight
        ? { opacity: 1, x: [null, 0, 0], y: [null, -flight.height, 0], scale: [null, 1 + flight.power * 0.7, 1], rotateX: flight.spins * 360 + (heads ? 0 : 180) }
        : { opacity: 1, scale: reduce ? 1 : [1, 1.07, 1] }}
      transition={flight
        ? { duration: flight.ms / 1000, ease: "linear", y: { duration: flight.ms / 1000, times: [0, 0.48, 1], ease: ["easeOut", "easeIn"] }, x: { duration: flight.ms / 1000, times: [0, 0.48, 1] }, scale: { duration: flight.ms / 1000, times: [0, 0.48, 1], ease: ["easeOut", "easeIn"] } }
        : { opacity: { duration: 0.15 }, scale: { duration: 1.3, repeat: Infinity, ease: "easeInOut" } }}
      onPointerDown={(e) => {
        if (thrown.current) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        grab.current = { x: e.clientX, y: e.clientY, trail: [point(e)] };
      }}
      onPointerMove={(e) => {
        const g = grab.current;
        if (!g) return;
        g.trail = [...g.trail.slice(-24), point(e)];
        // It follows the finger, but on a short lead.
        x.set((e.clientX - g.x) * 0.6);
        y.set((e.clientY - g.y) * 0.6);
      }}
      onPointerUp={drop} onPointerCancel={drop}
      // A pointer has thrown it by now: this is the keyboard (or a screen reader).
      onClick={() => throwIt(TAP_POWER)}>
      <CoinFace coin={coin} size={size} style={{ position: "absolute", inset: 0, backfaceVisibility: "hidden" }} />
      <CoinBack size={size} style={{ position: "absolute", inset: 0, backfaceVisibility: "hidden", transform: "rotateX(180deg)" }} />
    </motion.button>
  );
}
