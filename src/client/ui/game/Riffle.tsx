"use client";
import { motion } from "motion/react";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Two halves split off the pile, swing out and riffle back in (`passes` times).
 * `lift`: the pile grows while it's shuffled, so a small deck on the board is
 * still easy to notice (1 = stay in place). `shift`: px the riffle slides
 * sideways while lifted (to stay on screen when the pile sits at an edge).
 */
export function Riffle({ delay, lift = 1, shift = 0, duration = 0.9, passes = 2, glow = false }: {
  delay: number; lift?: number; shift?: number; duration?: number; passes?: number; glow?: boolean;
}) {
  // Out and back in, each pass a little narrower than the last.
  const out = Array.from({ length: passes }, (_, i) => 1 - i * 0.15);
  const times = Array.from({ length: passes * 2 + 1 }, (_, i) => i / (passes * 2));
  const t = { duration, delay, times, ease: "easeInOut" as const };
  const half = (dir: 1 | -1) => (
    <motion.div className="card-back absolute inset-0 rounded-[5px] shadow-[0_4px_10px_rgba(0,0,0,.5)]"
      initial={false}
      animate={{
        x: ["0%", ...out.flatMap((k) => [`${dir * SWING * k * 100}%`, "0%"])],
        y: ["0%", ...out.flatMap((k) => [`${-8 * k}%`, "0%"])],
        rotate: [0, ...out.flatMap((k) => [dir * 10 * k, 0])],
      }}
      transition={t} />
  );
  return (
    <motion.div className="pointer-events-none absolute inset-0 z-[5]" aria-hidden
      initial={false} animate={{ scale: [1, lift, lift, 1], x: [0, shift, shift, 0] }} transition={{ duration, delay, times: [0, 0.1, 0.88, 1] }}>
      {glow && (
        <motion.div className="absolute -inset-[35%] rounded-full bg-[radial-gradient(closest-side,rgba(245,196,67,.45),transparent)]"
          initial={{ opacity: 0 }} animate={{ opacity: [0, 1, 1, 0] }} transition={{ duration, delay, times: [0, 0.12, 0.85, 1] }} />
      )}
      {half(-1)}
      {half(1)}
    </motion.div>
  );
}

/** How far a half swings out, in pile widths. */
const SWING = 0.7;
const MARGIN = 6;
/** The board's riffle: longer and bigger than the opening's, so a shuffle mid-game (after a deck search) is hard to miss. */
export const BOARD_RIFFLE_S = 1.5;
const BOARD_LIFT = 2;

/**
 * The board's deck riffle, with a "shuffling" label under it. It is drawn in a
 * fixed layer over the pile's spot rather than inside the pile: the pile sits in
 * the mat grid, so the bench rows that come later in the DOM covered it, and a
 * pile at the screen edge had its outer half swing off screen.
 */
export function BoardRiffle({ delay, mine }: { delay: number; mine: boolean }) {
  const anchor = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number; shift: number; labelX: number } | null>(null);

  useLayoutEffect(() => {
    const pile = anchor.current?.parentElement;
    if (!pile) return;
    const r = pile.getBoundingClientRect();
    // Half-span of the lifted riffle from its centre: a half's offset plus half its width, both scaled.
    const span = BOARD_LIFT * (SWING * r.width + r.width / 2);
    const c = r.left + r.width / 2;
    const lo = span + MARGIN, hi = window.innerWidth - span - MARGIN;
    const to = lo > hi ? window.innerWidth / 2 : Math.min(Math.max(c, lo), hi);
    // The label is wider than the pile: keep it on screen too.
    const labelX = Math.min(Math.max(to, 70), window.innerWidth - 70);
    setBox({ x: r.left, y: r.top, w: r.width, h: r.height, shift: to - c, labelX });
    // Fixed boxes don't follow a scroll: drop the layer once the riffle is over.
    const done = setTimeout(() => setBox(null), (delay + BOARD_RIFFLE_S + 0.1) * 1000);
    return () => clearTimeout(done);
  }, [delay]);

  return (
    <span ref={anchor} className="hidden">
      {box && createPortal(
        <>
          <div className="pointer-events-none fixed z-[45]" style={{ left: box.x, top: box.y, width: box.w, height: box.h }}>
            <Riffle delay={delay} lift={BOARD_LIFT} shift={box.shift} duration={BOARD_RIFFLE_S} passes={3} glow />
          </div>
          <motion.span className="pointer-events-none fixed z-[46] -translate-x-1/2 rounded-full bg-[#0B1020]/90 px-2.5 py-1 text-[11px] font-bold whitespace-nowrap text-[#F5C443] shadow-[0_4px_12px_rgba(0,0,0,.5)] ring-1 ring-[#F5C443]/40"
            style={{ left: box.labelX, top: box.y + box.h / 2 + (box.h * BOARD_LIFT) / 2 + 6 }}
            initial={{ opacity: 0 }} animate={{ opacity: [0, 1, 1, 0] }}
            transition={{ duration: BOARD_RIFFLE_S, delay, times: [0, 0.12, 0.85, 1] }}>
            {mine ? "Mengocok deck…" : "Lawan mengocok deck…"}
          </motion.span>
        </>,
        document.body,
      )}
    </span>
  );
}
