"use client";
import { motion } from "motion/react";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Two halves split off the pile, swing out and riffle back in, twice.
 * `lift`: the pile grows while it's shuffled, so a small deck on the board is
 * still easy to notice (1 = stay in place). `shift`: px the riffle slides
 * sideways while lifted (to stay on screen when the pile sits at an edge).
 */
export function Riffle({ delay, lift = 1, shift = 0 }: { delay: number; lift?: number; shift?: number }) {
  const t = { duration: 0.9, delay, times: [0, 0.22, 0.45, 0.67, 1], ease: "easeInOut" as const };
  const half = (dir: 1 | -1) => (
    <motion.div className="card-back absolute inset-0 rounded-[5px] shadow-[0_4px_10px_rgba(0,0,0,.5)]"
      initial={false}
      animate={{ x: ["0%", `${dir * SWING * 100}%`, "0%", `${dir * 60}%`, "0%"], y: ["0%", "-8%", "0%", "-6%", "0%"], rotate: [0, dir * 10, 0, dir * 8, 0] }}
      transition={t} />
  );
  return (
    <motion.div className="pointer-events-none absolute inset-0 z-[5]" aria-hidden
      initial={false} animate={{ scale: [1, lift, lift, 1], x: [0, shift, shift, 0] }} transition={{ duration: 0.9, delay, times: [0, 0.12, 0.85, 1] }}>
      {half(-1)}
      {half(1)}
    </motion.div>
  );
}

/** How far a half swings out, in pile widths. */
const SWING = 0.7;
const MARGIN = 6;

/**
 * The board's deck riffle. It is drawn in a fixed layer over the pile's spot
 * rather than inside the pile: the pile sits in the mat grid, so the bench rows
 * that come later in the DOM covered it, and a pile at the screen edge had its
 * outer half swing off screen.
 */
export function BoardRiffle({ delay, lift }: { delay: number; lift: number }) {
  const anchor = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number; shift: number } | null>(null);

  useLayoutEffect(() => {
    const pile = anchor.current?.parentElement;
    if (!pile) return;
    const r = pile.getBoundingClientRect();
    // Half-span of the lifted riffle from its centre: a half's offset plus half its width, both scaled.
    const span = lift * (SWING * r.width + r.width / 2);
    const c = r.left + r.width / 2;
    const lo = span + MARGIN, hi = window.innerWidth - span - MARGIN;
    const to = lo > hi ? window.innerWidth / 2 : Math.min(Math.max(c, lo), hi);
    setBox({ x: r.left, y: r.top, w: r.width, h: r.height, shift: to - c });
    // Fixed boxes don't follow a scroll: drop the layer once the riffle is over.
    const done = setTimeout(() => setBox(null), (delay + 1) * 1000);
    return () => clearTimeout(done);
  }, [lift, delay]);

  return (
    <span ref={anchor} className="hidden">
      {box && createPortal(
        <div className="pointer-events-none fixed z-[45]" style={{ left: box.x, top: box.y, width: box.w, height: box.h }}>
          <Riffle delay={delay} lift={lift} shift={box.shift} />
        </div>,
        document.body,
      )}
    </span>
  );
}
