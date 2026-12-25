"use client";
/**
 * The coach: a card at the top telling the step, a pulsing ring around what it's about, and for a card to be
 * dragged, a dot that keeps making the move. It steps aside while a card is open or being dragged.
 */
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import { TOLD, toldAt, YOU, type Spot, type Step } from "@/client/tutorial/script";
import type { PlayerView } from "@/engine";
import { useUi, type Rect } from "../game/ui-store";

type Told = Exclude<Step, { kind: "foe" }>;

/** The elements a spot covers right now: every hand card with that key, or the board part. */
function find(spot: Spot, v: PlayerView): Element[] {
  const all = (sel: string) => [...document.querySelectorAll(sel)];
  const me = v.players[YOU], foe = v.players[1 - YOU];
  if (typeof spot === "object") return (me.hand ?? []).filter((u) => v.cards[u] === spot.hand).flatMap((u) => all(`[data-card="${u}"]`)).slice(0, 1);
  if (spot === "myPrizes") return me.prizeSlots.flatMap((i) => all(`[data-prize="${YOU}:${i}"]`));
  if (spot === "myBench") return me.bench.flatMap((m) => all(`[data-mon="${m.id}"]`));
  const m = (spot === "myActive" ? me : foe).active;
  if (m) return all(`[data-mon="${m.id}"]`);
  // Setting up: the Active Spot first, then the Bench.
  return spot === "myActive" ? all(all('[data-setup-active="empty"]').length ? "[data-setup-active]" : "[data-bench-zone]") : [];
}

/** One box around them all, cut to what's on screen (hand cards run off the bottom edge). */
function boxOf(els: Element[]): Rect | null {
  const r = els.map((e) => e.getBoundingClientRect()).filter((b) => b.width > 0);
  if (!r.length) return null;
  const x = Math.min(...r.map((b) => b.left)), y = Math.min(...r.map((b) => b.top));
  const right = Math.max(...r.map((b) => b.right)), bottom = Math.min(innerHeight - 4, Math.max(...r.map((b) => b.bottom)));
  return { x, y, w: right - x, h: bottom - y };
}
const same = (a: Rect | null, b: Rect | null) => a === b || (!!a && !!b && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h);

/** Follows a spot around: cards spring to their place, the window is resized. */
function useBox(spot: Spot | undefined, v: PlayerView): Rect | null {
  const [box, setBox] = useState<Rect | null>(null);
  useEffect(() => {
    const look = () => { const b = spot ? boxOf(find(spot, v)) : null; setBox((old) => (same(old, b) ? old : b)); };
    look();
    const t = setInterval(look, 150);
    return () => clearInterval(t);
  }, [spot, v]);
  return box;
}

export function Coach({ at, step, view, nudge, onRead }: { at: number; step: Told; view: PlayerView; nudge: string | null; onRead: () => void }) {
  const aside = useUi((s) => !!s.zoom || !!s.dragging || !!s.draggingMon || s.logOpen);
  const reduce = useReducedMotion();
  const from = useBox(step.kind === "read" ? step.at : step.from, view);
  const to = useBox(step.kind === "do" ? step.to : undefined, view);
  // Talking about their side: the card goes to the bottom, off it.
  const low = step.kind === "read" && step.at === "foeActive";
  if (aside) return null;
  return (
    <>
      {[from, to].map((b, i) => b && (
        <motion.div key={i} aria-hidden className="pointer-events-none fixed z-[44] rounded-xl border-[3px] border-sky-300"
          style={{ left: b.x - 6, top: b.y - 6, width: b.w + 12, height: b.h + 12, boxShadow: "0 0 18px 2px rgba(125,211,252,.55)" }}
          initial={{ opacity: 0 }} animate={reduce ? { opacity: 1 } : { opacity: [0.35, 1, 0.35] }} transition={reduce ? { duration: 0.2 } : { duration: 1.6, repeat: Infinity, ease: "easeInOut" }} />
      ))}
      {from && to && !reduce && <Drag from={from} to={to} />}
      <motion.section aria-live="polite" aria-label="Panduan" initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}
        className={`fixed inset-x-2 ${low ? "bottom-3" : "top-11"} z-[46] mx-auto flex max-w-md flex-col gap-1.5 rounded-2xl bg-[#0F1A33] p-3.5 text-[#EEF1F8] shadow-[0_0_0_1.5px_#7DD3FC,0_14px_34px_rgba(0,0,0,.55)] md:gap-2 md:p-4 lg:right-auto lg:left-7 lg:mx-0 lg:w-[340px]`}>
        <div className="flex items-center justify-between text-xs text-[#A7B0C6]">
          <span>Langkah {toldAt(at)} dari {TOLD}</span>
          <Link href="/" className="-my-2 flex min-h-9 items-center px-1 font-semibold hover:text-[#F5C443]">Keluar</Link>
        </div>
        <h2 className="m-0 font-[family-name:var(--font-dmg)] text-base leading-tight font-bold md:text-lg">{step.title}</h2>
        <p className="m-0 text-[13px] leading-snug text-[#D5DBEA] md:text-sm">{step.text}</p>
        {nudge && <p role="alert" className="m-0 text-[13px] leading-snug font-semibold text-amber-300">{nudge}</p>}
        {step.kind === "read" && (
          <button type="button" autoFocus onClick={onRead} className="mt-0.5 h-11 rounded-xl bg-[#F5C443] font-bold text-[#1A1404]">Lanjut</button>
        )}
      </motion.section>
    </>
  );
}

/** A fingertip dragging from one box to the other, over and over. */
function Drag({ from, to }: { from: Rect; to: Rect }) {
  const a = { x: from.x + from.w / 2, y: from.y + from.h / 2 }, b = { x: to.x + to.w / 2, y: to.y + to.h / 2 };
  return (
    <motion.div key={`${Math.round(a.x)},${Math.round(b.y)}`} aria-hidden className="pointer-events-none fixed top-0 left-0 z-[45] -mt-4 -ml-4 size-8 rounded-full border-2 border-white bg-sky-300/70 shadow-[0_4px_14px_rgba(0,0,0,.5)]"
      animate={{ x: [a.x, a.x, b.x, b.x], y: [a.y, a.y, b.y, b.y], opacity: [0, 1, 1, 0], scale: [1.4, 1, 1, 1.4] }}
      transition={{ duration: 1.9, times: [0, 0.18, 0.8, 1], repeat: Infinity, repeatDelay: 0.5, ease: "easeInOut" }} />
  );
}
