"use client";
/**
 * Picker-wheel number choice (mulligan bonus draws, "choose a number" effects):
 * a vertical drum you scroll / swipe; the number in the centre band is the
 * pick. Items tilt and fade with their distance from the centre. Tap a number
 * to roll to it, or use ↑ ↓ on the keyboard.
 */
import { useState } from "react";

const ITEM = 52; // px per row
const ROWS = 5; // visible rows (odd: one sits in the centre)

export function NumberWheel({ min, max, initial, unit, step = 1, onPick }: {
  min: number;
  max: number;
  initial: number;
  /** Fixed label at the right of the centre band, e.g. "kartu". */
  unit?: string;
  /** Only every `step`-th number from `min` (HP: 10). */
  step?: number;
  onPick: (n: number) => void;
}) {
  const values = Array.from({ length: Math.floor((max - min) / step) + 1 }, (_, i) => min + i * step);
  const [top, setTop] = useState(((initial - min) / step) * ITEM);
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const index = Math.max(0, Math.min(values.length - 1, Math.round(top / ITEM)));
  const value = values[index];
  const go = (i: number) => el?.scrollTo({ top: Math.max(0, Math.min(values.length - 1, i)) * ITEM, behavior: "smooth" });

  return (
    <div className="flex flex-col items-center gap-4">
      <div className="relative w-48" style={{ height: ITEM * ROWS }}>
        {/* Centre band; the unit sits in it, so the numbers never move sideways. */}
        <div className="pointer-events-none absolute inset-x-0 flex items-center justify-end rounded-2xl border border-[#F5C443]/60 bg-[#F5C443]/10 pr-4"
          style={{ top: ITEM * ((ROWS - 1) / 2), height: ITEM }}>
          {unit && <span className="text-sm font-semibold text-[#A7B0C6]">{unit}</span>}
        </div>
        <div
          ref={(node) => {
            if (node && node !== el) { node.scrollTop = ((initial - min) / step) * ITEM; setEl(node); }
          }}
          role="spinbutton" tabIndex={0} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value} aria-label="Pilih jumlah"
          onScroll={(e) => setTop(e.currentTarget.scrollTop)}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp") { e.preventDefault(); go(index - 1); }
            if (e.key === "ArrowDown") { e.preventDefault(); go(index + 1); }
            if (e.key === "Enter") onPick(value);
          }}
          className="relative h-full snap-y snap-mandatory overflow-y-auto overscroll-contain rounded-2xl outline-none [scrollbar-width:none] focus-visible:ring-2 focus-visible:ring-sky-300 [&::-webkit-scrollbar]:hidden"
          style={{ perspective: 500, maskImage: "linear-gradient(transparent, #000 30%, #000 70%, transparent)" }}>
          <div style={{ height: ITEM * ((ROWS - 1) / 2) }} />
          {values.map((n, i) => {
            const d = (i * ITEM - top) / ITEM; // rows from the centre
            const a = Math.min(Math.abs(d), 3);
            return (
              <button key={n} type="button" tabIndex={-1} onClick={() => go(i)}
                className="flex w-full snap-center items-center justify-center"
                style={{ height: ITEM, transform: `rotateX(${-d * 18}deg) scale(${1 - a * 0.12})`, opacity: 1 - a * 0.28 }}>
                <span className={`num-outline font-[family-name:var(--font-num)] text-4xl font-medium ${i === index ? "text-[#F5C443]" : "text-[#EEF1F8]"}`}>{n}</span>
              </button>
            );
          })}
          <div style={{ height: ITEM * ((ROWS - 1) / 2) }} />
        </div>
      </div>
      <button type="button" onClick={() => onPick(value)}
        className="h-12 w-full rounded-2xl bg-[#F5C443] text-base font-bold text-slate-950">
        OK
      </button>
    </div>
  );
}
