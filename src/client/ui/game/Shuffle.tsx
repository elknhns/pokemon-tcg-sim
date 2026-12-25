"use client";
import { motion } from "motion/react";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { sfxLater } from "@/client/audio/sfx";

/**
 * A Hindu shuffle, seen from above: the pile splits into the hand it's held in
 * (left) and the hand it's dropped into (right); small packets are lifted off
 * the left pile one after another and dropped on the right one, which grows
 * as the left one thins; then the new pile squares up back in the middle.
 *
 * Plain Web Animations (compositor-run transforms and opacity), so a busy main
 * thread (the board re-rendering after a deck search) can't stall it. The
 * timeline is in fractions of `duration`; `packetTimes` gives the same moments
 * to the sound, so each packet's tap lands with its card.
 *
 * `lift`: the pile grows while it's shuffled, so a small deck on the board is
 * still easy to notice (1 = stay in place). `shift`: px it slides sideways while
 * lifted (to stay on screen when the pile sits at an edge). `sound`: play the
 * packet taps (off for the second of two piles shuffling together).
 */
export function DeckShuffle({ delay, lift = 1, shift = 0, duration = 0.9, packets = 4, glow = false, sound = true }: {
  delay: number; lift?: number; shift?: number; duration?: number; packets?: number; glow?: boolean; sound?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const glowRef = useRef<HTMLDivElement>(null);
  const from = useRef<HTMLDivElement>(null);
  const to = useRef<HTMLDivElement>(null);
  const packetRefs = useRef<(HTMLDivElement | null)[]>([]);
  const fromLayers = useRef<(HTMLDivElement | null)[]>([]);
  const toLayers = useRef<(HTMLDivElement | null)[]>([]);

  useLayoutEffect(() => {
    const ms = duration * 1000;
    const timing = { duration: ms, delay: delay * 1000, fill: "both" as const };
    const ease = "ease-in-out";
    const times = packetTimes(packets);
    const x = (k: number) => `translateX(${k * HALF * 100}%)`;
    const rest = "translateX(0px) scale(1)", up = `translateX(${shift}px) scale(${lift})`;
    const anims: (Animation | undefined)[] = [
      box.current?.animate([
        { transform: rest, offset: 0, easing: ease }, { transform: up, offset: SPLIT },
        { transform: up, offset: MERGE, easing: ease }, { transform: rest, offset: 1 },
      ], timing),
      glowRef.current?.animate([
        { opacity: 0, offset: 0 }, { opacity: 1, offset: SPLIT }, { opacity: 1, offset: MERGE }, { opacity: 0, offset: 1 },
      ], timing),
      // The held pile steps left as it splits; the receiving pile sits right, then slides back to the middle.
      from.current?.animate([
        { transform: x(0), offset: 0, easing: ease }, { transform: x(-1), offset: SPLIT }, { transform: x(-1), offset: 1 },
      ], timing),
      to.current?.animate([
        { transform: x(1), offset: 0 }, { transform: x(1), offset: MERGE, easing: ease }, { transform: x(0), offset: SQUARED },
        { transform: x(0), offset: 1 },
      ], timing),
    ];
    // Each packet: hidden on the held pile until lifted, arcs over, and is part of the receiving pile once it lands.
    times.forEach(({ lift: l, land }, i) => {
      const mid = (l + land) / 2;
      const tilt = i % 2 ? -7 : 7;
      anims.push(packetRefs.current[i]?.animate([
        { transform: `${x(-1)} translateY(0%) rotate(0deg)`, opacity: 0, offset: 0 },
        { transform: `${x(-1)} translateY(0%) rotate(0deg)`, opacity: 0, offset: l },
        { transform: `${x(-1)} translateY(-4%) rotate(0deg)`, opacity: 1, offset: Math.min(l + 0.005, mid), easing: "ease-out" },
        { transform: `${x(0)} translateY(-22%) rotate(${tilt}deg)`, opacity: 1, offset: mid, easing: "ease-in" },
        { transform: `${x(1)} translateY(0%) rotate(0deg)`, opacity: 1, offset: land },
        { transform: `${x(1)} translateY(0%) rotate(0deg)`, opacity: 0, offset: Math.min(1, land + 0.005) },
        { transform: `${x(1)} translateY(0%) rotate(0deg)`, opacity: 0, offset: 1 },
      ], timing));
    });
    // Thickness: the held pile loses a layer as packets leave; the receiving hand starts empty and gains one as they land.
    const step = (shown: (o: number) => boolean, at: number[]) => {
      const frames: Keyframe[] = [{ opacity: shown(0) ? 1 : 0, offset: 0 }];
      for (const o of at) {
        frames.push({ opacity: shown(o - 0.0001) ? 1 : 0, offset: o - 0.0001 }, { opacity: shown(o) ? 1 : 0, offset: o });
      }
      frames.push({ opacity: shown(1) ? 1 : 0, offset: 1 });
      return frames;
    };
    const lifts = times.map((t) => t.lift), lands = times.map((t) => t.land);
    for (let j = 0; j < LAYERS; j++) {
      // Layer j (0 = top) of the held pile is there while more than j·N/LAYERS packets are left on it.
      const leftAt = (o: number) => times.length - lifts.filter((l) => l <= o).length;
      anims.push(fromLayers.current[j]?.animate(step((o) => o < SPLIT || leftAt(o) > (j * packets) / LAYERS, lifts), timing));
      const landedAt = (o: number) => lands.filter((l) => l <= o).length;
      anims.push(toLayers.current[j]?.animate(step((o) => landedAt(o) > (j * packets) / LAYERS || o >= MERGE, lands), timing));
    }
    const stops = sound
      ? [
          ...times.map(({ land }) => sfxLater("shuffle", delay * 1000 + land * ms - TAP_LEAD_MS)),
          sfxLater("shuffleSquare", delay * 1000 + SQUARED * ms - 40),
        ]
      : [];
    return () => { anims.forEach((a) => a?.cancel()); stops.forEach((s) => s()); };
  }, [delay, lift, shift, duration, packets, sound]);

  const card = "card-back absolute inset-0 rounded-[5px] will-change-transform";
  const pile = (refs: typeof fromLayers) => Array.from({ length: LAYERS }, (_, j) => (
    <div key={j} ref={(el) => { refs.current[j] = el; }} className={`${card} shadow-[0_3px_6px_rgba(0,0,0,.45)]`}
      style={{ translate: `${j * 1.5}px ${j * 2}px`, zIndex: LAYERS - j }} />
  ));
  return (
    <div ref={box} className="pointer-events-none absolute inset-0 z-[5] will-change-transform" aria-hidden>
      {glow && (
        <div ref={glowRef} className="absolute -inset-[35%] rounded-full bg-[radial-gradient(closest-side,rgba(245,196,67,.45),transparent)] opacity-0" />
      )}
      <div ref={to} className="absolute inset-0 will-change-transform">{pile(toLayers)}</div>
      <div ref={from} className="absolute inset-0 will-change-transform">{pile(fromLayers)}</div>
      {Array.from({ length: packets }, (_, i) => (
        <div key={i} ref={(el) => { packetRefs.current[i] = el; }}
          className={`${card} z-10 opacity-0 shadow-[0_8px_14px_rgba(0,0,0,.55),0_1.5px_0_#0b1020,0_3px_0_#1a2340]`} />
      ))}
    </div>
  );
}

/** How far each half sits from the middle, in pile widths. */
const HALF = 0.58;
/** Card layers drawn for each pile's thickness. */
const LAYERS = 3;
/** Timeline (fractions of the duration): split done, packets from…to, back together, squared up. */
const SPLIT = 0.1, FIRST = 0.13, LAST = 0.8, MERGE = 0.84, SQUARED = 0.93;
/** One packet's flight, as a fraction of the duration. */
const TRAVEL = 0.12;
/** Each packet's sound starts this much before it lands: its slide, then the tap on landing. */
const TAP_LEAD_MS = 70;

/** When each packet is lifted and lands (fractions of the duration), evenly spread with a little swing. */
export function packetTimes(n: number): { lift: number; land: number }[] {
  const span = LAST - TRAVEL - FIRST;
  return Array.from({ length: n }, (_, i) => {
    const swing = n > 1 && i % 2 ? 0.012 : 0;
    const lift = FIRST + (n > 1 ? (span * i) / (n - 1) : 0) + swing;
    return { lift, land: lift + TRAVEL };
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
export function BoardShuffle({ delay: wait, mine, sound }: { delay: number; mine: boolean; sound: boolean }) {
  const [delay] = useState(wait);
  const anchor = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number; shift: number; labelX: number } | null>(null);

  useLayoutEffect(() => {
    const pile = anchor.current?.parentElement;
    if (!pile) return;
    const r = pile.getBoundingClientRect();
    // Half-span of the lifted shuffle from its centre: a half's offset plus half its width (and a packet's tilt), scaled.
    const span = BOARD_LIFT * (HALF * r.width + r.width * 0.6);
    const c = r.left + r.width / 2;
    const lo = span + MARGIN, hi = window.innerWidth - span - MARGIN;
    const to = lo > hi ? window.innerWidth / 2 : Math.min(Math.max(c, lo), hi);
    // The label is wider than the pile: keep it on screen too.
    const labelX = Math.min(Math.max(to, 70), window.innerWidth - 70);
    setBox({ x: r.left, y: r.top, w: r.width, h: r.height, shift: to - c, labelX });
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
          <div className="pointer-events-none fixed z-[45]" style={{ left: box.x, top: box.y, width: box.w, height: box.h }}>
            <DeckShuffle delay={delay} lift={BOARD_LIFT} shift={box.shift} duration={BOARD_SHUFFLE_S} packets={BOARD_PACKETS} glow sound={sound} />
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
