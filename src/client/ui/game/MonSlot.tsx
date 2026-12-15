"use client";
/**
 * A Pokémon in play: card art, remaining HP with a gauge (top right, no box),
 * Energy pips (bottom left), Tool and Special Condition badges. It's a drop
 * target for Energy / evolution / Tools and lights up when the card being
 * dragged (or picked) can go here.
 */
import { useDroppable } from "@dnd-kit/core";
import { AnimatePresence, motion } from "motion/react";
import type { InPlay, PlayerView, SpecialCondition } from "@/engine";
import { card } from "@/engine/catalog";
import { CardFace } from "./CardFace";
import { rectOf, type Rect } from "./ui-store";
import { energyIcon, energyPips, gaugeColor, hpLeft, monData, topUid } from "./model";

const COND: Record<SpecialCondition, { label: string; color: string }> = {
  Asleep: { label: "Tidur", color: "#60A5FA" },
  Burned: { label: "Terbakar", color: "#F97316" },
  Confused: { label: "Bingung", color: "#E879F9" },
  Paralyzed: { label: "Lumpuh", color: "#FACC15" },
  Poisoned: { label: "Racun", color: "#A855F7" },
};

export function MonSlot({ v, m, size, lit, picked, hits = [], onClick, label }: {
  v: PlayerView;
  m: InPlay;
  size: "active" | "bench";
  /** A valid target for what's being dragged / picked. */
  lit?: boolean;
  /** Its panel is open. */
  picked?: boolean;
  /** Damage just dealt to it (floating numbers). */
  hits?: { id: string; amount: number }[];
  /** Gets the slot's on-screen box, so a zoom can grow out of it. */
  onClick?: (from: Rect) => void;
  label?: string;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `mon:${m.id}`, disabled: !lit });
  const d = monData(v, m);
  const hp = hpLeft(v, m);
  const pct = Math.round((100 * hp) / d.hp);
  const w = size === "active" ? "var(--active-w)" : "var(--bench-w)";
  const big = size === "active";
  const ring = isOver ? "0 0 0 3px #fff, 0 0 26px rgba(255,255,255,.6)"
    : lit ? "0 0 0 3px #F5C443, 0 0 22px rgba(245,196,67,.55)"
    : picked ? "0 0 0 3px #7DD3FC" : "none"; // never undefined: motion keeps a removed style value

  return (
    <motion.button
      ref={setNodeRef}
      layoutId={m.id}
      type="button"
      onClick={(e) => { e.stopPropagation(); onClick?.(rectOf(e.currentTarget)); }}
      aria-label={label ?? `${d.nameId}, HP ${hp} dari ${d.hp}`}
      className="relative shrink-0 cursor-pointer rounded-[6%] outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
      style={{ width: w, boxShadow: ring }}
      animate={lit && !isOver ? { y: [0, -3, 0] } : { y: 0 }}
      transition={lit ? { repeat: Infinity, duration: 1.2 } : { duration: 0.2 }}
    >
      <CardFace cardKey={v.cards[topUid(m)]} width="100%" big={big} />

      <span className={`absolute z-10 flex flex-col items-stretch gap-0.5 ${big ? "-top-3 -right-2.5" : "-top-2.5 -right-2"}`}>
        <span className={`num-outline text-right font-normal tracking-tight ${big ? "text-[22px] md:text-[26px]" : "text-[15px] md:text-[17px]"}`}>{hp}</span>
        <span className={`rounded-full bg-[#0b1020]/85 shadow-[0_0_0_1px_#0b1020] ${big ? "h-[5px]" : "h-1"}`}>
          <span className="block h-full rounded-full" style={{ width: `${pct}%`, background: gaugeColor(pct) }} />
        </span>
      </span>

      <span className={`absolute -left-1 z-10 flex flex-wrap gap-px ${big ? "-bottom-2.5 max-w-[115%]" : "-bottom-2 max-w-[120%]"}`}>
        {energyPips(v, m).map((t, i) => (
          // eslint-disable-next-line @next/next/no-img-element -- tiny static icons, no optimisation needed
          <img key={i} src={energyIcon(t)} alt={t} className={`rounded-full shadow-[0_1px_3px_rgba(0,0,0,.6)] ${big ? "size-5 md:size-[22px]" : "size-3.5 md:size-4"}`} />
        ))}
      </span>

      {m.tool && (
        <span className="absolute top-1/2 -left-1.5 z-10 max-w-[90%] truncate rounded bg-sky-900/90 px-1 text-[9px] font-semibold text-sky-100 shadow">
          {card(v.cards[m.tool]).nameId}
        </span>
      )}
      {m.conditions.length > 0 && (
        <span className="absolute top-1 left-1 z-10 flex flex-col items-start gap-0.5">
          {m.conditions.map((c) => (
            <span key={c} className="rounded px-1 text-[9px] font-bold text-slate-950" style={{ background: COND[c].color }}>{COND[c].label}</span>
          ))}
        </span>
      )}

      <AnimatePresence>
        {hits.map((h) => (
          <motion.span key={h.id} className="num-outline pointer-events-none absolute inset-x-0 top-1/3 z-20 text-center text-3xl font-medium text-red-400"
            initial={{ opacity: 0, y: 8, scale: 0.6 }} animate={{ opacity: 1, y: -18, scale: 1 }} exit={{ opacity: 0, y: -40 }}
            transition={{ duration: 0.5 }}>
            -{h.amount}
          </motion.span>
        ))}
      </AnimatePresence>
    </motion.button>
  );
}
