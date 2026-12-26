"use client";
import { motion } from "motion/react";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { sfxLater } from "@/client/audio/sfx";
import type { PlayerId } from "@/engine";

/**
 * An overhand shuffle: the pile is held at a slant, and packets are drawn out
 * from under it one after another, carried up and dropped back on top. Then the
 * pile is straightened and knocked square.
 *
 * Plain Web Animations (compositor-run transforms, opacity and blur), so a busy
 * main thread (the board re-rendering after a deck search) can't stall it. The
 * timeline is in fractions of `duration`; `packetTimes` gives the same moments
 * to the sound, so each packet's tap lands with its card.
 *
 * `lift`: the pile grows while it's shuffled, so a small deck on the board is
 * still easy to notice (1 = stay in place). `shift`: px it slides sideways while
 * lifted (to stay on screen when the pile sits at an edge). `side`: which way the
 * packets swing out (1 = right). `sound`: play the packet taps (off for the
 * second of two piles shuffling together).
 */
export function DeckShuffle({ delay, lift = 1, shift = 0, side = 1, duration = 0.9, packets = 4, glow = false, sound = true }: {
  delay: number; lift?: number; shift?: number; side?: 1 | -1; duration?: number; packets?: number; glow?: boolean; sound?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const glowRef = useRef<HTMLDivElement>(null);
  const pile = useRef<HTMLDivElement>(null);
  // Every packet is drawn twice, under the pile and over it: it shows as the first on its way out and as the second
  // on its way back (switching opacity stays on the compositor, a changing z-index wouldn't).
  const under = useRef<(HTMLDivElement | null)[]>([]);
  const over = useRef<(HTMLDivElement | null)[]>([]);

  useLayoutEffect(() => {
    const ms = duration * 1000;
    const timing = { duration: ms, delay: delay * 1000, fill: "both" as const };
    const times = packetTimes(packets);
    const held = (tilt: number, y = 0) => `translate(${shift}px, ${y}%) scale(${lift}) rotate(${tilt * side}deg)`;
    const rest = "translate(0px, 0%) scale(1) rotate(0deg)";
    const anims: (Animation | undefined)[] = [
      box.current?.animate([
        { transform: rest, offset: 0, easing: "ease-in-out" }, { transform: held(TILT), offset: HELD },
        { transform: held(TILT), offset: DONE, easing: "ease-out" },
        // Straightened and lifted a little, then knocked down square.
        { transform: held(0, -7), offset: (DONE + SQUARED) / 2, easing: "ease-in" }, { transform: held(0), offset: SQUARED, easing: "ease-in-out" },
        { transform: rest, offset: 1 },
      ], timing),
      glowRef.current?.animate([
        { opacity: 0, offset: 0 }, { opacity: 1, offset: HELD }, { opacity: 1, offset: DONE }, { opacity: 0, offset: 1 },
      ], timing),
      // The pile gives a little under every packet that lands.
      pile.current?.animate([
        { transform: "translateY(0%)", offset: 0 },
        ...times.flatMap(({ land }) => [
          { transform: "translateY(0%)", offset: land - 0.004 },
          { transform: "translateY(2.5%)", offset: land + 0.012 },
          { transform: "translateY(0%)", offset: land + 0.04 },
        ]),
        { transform: "translateY(0%)", offset: 1 },
      ], timing),
    ];
    times.forEach(({ lift: l, land }, i) => {
      const top = l + (land - l) * 0.5;
      // No two packets quite alike.
      const wide = i % 2 ? 40 : 30, high = i % 3 === 1 ? -66 : -74, turn = i % 2 ? 17 : 11;
      const home = "translate(0%, 0%) rotate(0deg) scale(1)";
      const out = `translate(${wide * side}%, ${high}%) rotate(${turn * side}deg) scale(1.08)`;
      const path = (shown: (o: number) => number): Keyframe[] => [
        { transform: home, filter: "blur(0px)", opacity: shown(0), offset: 0 },
        { transform: home, filter: "blur(0px)", opacity: shown(l), offset: l, easing: "cubic-bezier(.3,.1,.4,1)" },
        { transform: out, filter: `blur(${BLUR}px)`, opacity: shown(l), offset: top - 0.0005 },
        { transform: out, filter: `blur(${BLUR}px)`, opacity: shown(top), offset: top, easing: "cubic-bezier(.6,0,.9,.6)" },
        { transform: home, filter: "blur(0px)", opacity: shown(top), offset: land },
        { transform: home, filter: "blur(0px)", opacity: 0, offset: land + 0.001 },
        { transform: home, filter: "blur(0px)", opacity: 0, offset: 1 },
      ];
      anims.push(under.current[i]?.animate(path((o) => (o >= l && o < top ? 1 : 0)), timing));
      anims.push(over.current[i]?.animate(path((o) => (o >= top ? 1 : 0)), timing));
    });
    const stops = sound
      ? [
          ...times.map(({ land }) => sfxLater("shuffle", delay * 1000 + land * ms - TAP_LEAD_MS)),
          sfxLater("shuffleSquare", delay * 1000 + SQUARED * ms - 40),
        ]
      : [];
    return () => { anims.forEach((a) => a?.cancel()); stops.forEach((s) => s()); };
  }, [delay, lift, shift, side, duration, packets, sound]);

  const card = "card-back absolute inset-0 rounded-[5px] will-change-transform";
  const packet = (refs: typeof under) => Array.from({ length: packets }, (_, i) => (
    <div key={i} ref={(el) => { refs.current[i] = el; }}
      className={`${card} opacity-0 shadow-[0_8px_14px_rgba(0,0,0,.55),0_1.5px_0_#0b1020,0_3px_0_#1a2340]`} />
  ));
  return (
    <div ref={box} className="pointer-events-none absolute inset-0 z-[5] will-change-transform" aria-hidden>
      {glow && (
        <div ref={glowRef} className="absolute -inset-[35%] rounded-full bg-[radial-gradient(closest-side,rgba(245,196,67,.45),transparent)] opacity-0" />
      )}
      {packet(under)}
      <div ref={pile} className="absolute inset-0 will-change-transform">
        {Array.from({ length: LAYERS }, (_, j) => (
          <div key={j} className={`${card} shadow-[0_3px_6px_rgba(0,0,0,.45)]`} style={{ translate: `${j * 1.5}px ${j * 2}px`, zIndex: LAYERS - j }} />
        ))}
      </div>
      {packet(over)}
    </div>
  );
}

/** Card layers drawn for the pile's thickness. */
const LAYERS = 3;
/** The slant the pile is held at (degrees), away from the side the packets swing out to. */
const TILT = -9;
/** A packet's motion blur at its fastest (px, before the pile's `lift`). */
const BLUR = 0.6;
/** Timeline (fractions of the duration): pile in hand, packets from…to, all back on, knocked square. */
const HELD = 0.1, FIRST = 0.08, LAST = 0.82, DONE = 0.84, SQUARED = 0.93;
/** Each packet's sound starts this much before it lands: its slide, then the tap on landing. */
const TAP_LEAD_MS = 70;

/** When each packet is drawn out and lands (fractions of the duration): the next leaves as one comes down, with a little swing. */
export function packetTimes(n: number): { lift: number; land: number }[] {
  const travel = Math.min(0.3, 1.1 / n);
  const span = LAST - travel - FIRST;
  return Array.from({ length: n }, (_, i) => {
    const swing = n > 1 && i % 2 && i < n - 1 ? 0.012 : 0;
    const lift = FIRST + (n > 1 ? (span * i) / (n - 1) : 0) + swing;
    return { lift, land: lift + travel };
  });
}

const MARGIN = 6;
/** The board's shuffle: longer and bigger than the opening's, so a shuffle mid-game (after a deck search) is hard to miss. */
export const BOARD_SHUFFLE_S = 1.5;
const BOARD_LIFT = 2;
const BOARD_PACKETS = 6;

/**
 * The board's deck shuffle, with a "shuffling" label under it. It is drawn in a
 * fixed layer over the pile's spot rather than inside the pile: the pile sits in
 * the mat grid, so the bench rows that come later in the DOM covered it, and a
 * pile at the screen edge had its outer half go off screen.
 *
 * `delay` counts from when it mounts: a later change (what it waited for is over) must not start it again.
 */
export function BoardShuffle({ delay: wait, who, mine, sound }: { delay: number; who: PlayerId; mine: boolean; sound: boolean }) {
  const [delay] = useState(wait);
  const anchor = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number; shift: number; side: 1 | -1; labelX: number } | null>(null);

  useLayoutEffect(() => {
    const pile = anchor.current?.parentElement;
    if (!pile) return;
    const r = pile.getBoundingClientRect();
    // Packets swing out towards the middle of the screen; the slanted pile itself needs less room on the other side.
    const c = r.left + r.width / 2;
    const side = c > window.innerWidth / 2 ? -1 : 1;
    const near = BOARD_LIFT * r.width * 0.68, far = BOARD_LIFT * r.width * 1.15;
    const lo = (side > 0 ? near : far) + MARGIN, hi = window.innerWidth - (side > 0 ? far : near) - MARGIN;
    const to = lo > hi ? window.innerWidth / 2 : Math.min(Math.max(c, lo), hi);
    // The label is wider than the pile: keep it on screen too.
    const labelX = Math.min(Math.max(to, 70), window.innerWidth - 70);
    setBox({ x: r.left, y: r.top, w: r.width, h: r.height, shift: to - c, side, labelX });
    // The shuffle is the deck while it plays: the real pile (and its count) steps out for exactly
    // that window. A Web Animation rather than state, so it lines up even when the main thread is busy.
    const away = pile.animate([{ opacity: 0 }, { opacity: 0 }], { duration: BOARD_SHUFFLE_S * 1000, delay: delay * 1000 });
    // Fixed boxes don't follow a scroll: drop the layer once the shuffle is over.
    const done = setTimeout(() => setBox(null), (delay + BOARD_SHUFFLE_S + 0.1) * 1000);
    return () => { clearTimeout(done); away.cancel(); };
  }, [delay]);

  return (
    <span ref={anchor} className="hidden">
      {box && createPortal(
        <>
          <div className={`back-p${who} pointer-events-none fixed z-[45]`} style={{ left: box.x, top: box.y, width: box.w, height: box.h }}>
            <DeckShuffle delay={delay} lift={BOARD_LIFT} shift={box.shift} side={box.side} duration={BOARD_SHUFFLE_S} packets={BOARD_PACKETS} glow sound={sound} />
          </div>
          <motion.span className="pointer-events-none fixed z-[46] -translate-x-1/2 rounded-full bg-[#0B1020]/90 px-2.5 py-1 text-[11px] font-bold whitespace-nowrap text-[#F5C443] shadow-[0_4px_12px_rgba(0,0,0,.5)] ring-1 ring-[#F5C443]/40"
            style={{ left: box.labelX, top: box.y + box.h / 2 + (box.h * BOARD_LIFT) / 2 + 6 }}
            initial={{ opacity: 0 }} animate={{ opacity: [0, 1, 1, 0] }}
            transition={{ duration: BOARD_SHUFFLE_S, delay, times: [0, 0.12, 0.85, 1] }}>
            {mine ? "Mengocok deck…" : "Lawan mengocok deck…"}
          </motion.span>
        </>,
        document.body,
      )}
    </span>
  );
}
