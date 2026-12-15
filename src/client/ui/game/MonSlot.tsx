"use client";
/**
 * A Pokémon in play: card art, remaining HP with a gauge (top right, no box),
 * Energy pips (bottom left), Tool and Special Condition badges. It's a drop
 * target for Energy / evolution / Tools and lights up when the card being
 * dragged (or picked) can go here. Your Active Pokémon can itself be dragged
 * onto a Benched one to retreat (`drag`).
 */
import { useDraggable, useDroppable } from "@dnd-kit/core";
import { AnimatePresence, animate, motion, useMotionValue, useTransform } from "motion/react";
import { useEffect } from "react";
import type { InPlay, PlayerView, SpecialCondition } from "@/engine";
import { card } from "@/engine/catalog";
import { CardFace } from "./CardFace";
import { rectOf, type Rect } from "./ui-store";
import { cardArt, energyIcon, energyPips, gaugeColor, hpLeft, maxHpOf, monData, topUid } from "./model";

const COND: Record<SpecialCondition, { label: string; color: string }> = {
  Asleep: { label: "Tidur", color: "#60A5FA" },
  Burned: { label: "Terbakar", color: "#F97316" },
  Confused: { label: "Bingung", color: "#E879F9" },
  Paralyzed: { label: "Lumpuh", color: "#FACC15" },
  Poisoned: { label: "Racun", color: "#A855F7" },
};

export function MonSlot({ v, m, size, lit, picked, chosen, dim, ability, ko, hits = [], onClick, label, reveal, drag }: {
  /** Picked for an effect being chosen on the board. */
  chosen?: boolean;
  /** Not something the current on-board pick can choose: faded back. */
  dim?: boolean;
  /** Can be dragged onto a Benched Pokémon to retreat. */
  drag?: boolean;
  /** Setup just ended: it mounts face down and flips over. */
  reveal?: boolean;
  v: PlayerView;
  m: InPlay;
  size: "active" | "bench";
  /** A valid target for what's being dragged / picked. */
  lit?: boolean;
  /** Its panel is open. */
  picked?: boolean;
  /** Your turn: an Ability it can use now, or one it already used this turn. */
  ability?: "ready" | "used" | null;
  /** Knock Out sequence: "ko" greys it out with a stamp, "gone" hides it (its cards are flying to the Trash). */
  ko?: "ko" | "gone";
  /** Damage just dealt to it (floating numbers); `delay` (s) lets an attack's hit land first. */
  hits?: { id: string; amount: number; delay?: number }[];
  /** Gets the slot's on-screen box, so a zoom can grow out of it. */
  onClick?: (from: Rect) => void;
  label?: string;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `mon:${m.id}`, disabled: !lit });
  const dnd = useDraggable({ id: `retreat:${m.id}`, data: { retreat: m.id }, disabled: !drag });
  const d = monData(v, m);
  const hp = hpLeft(v, m);
  const max = maxHpOf(v, m);
  const pct = Math.round((100 * hp) / max);
  const w = size === "active" ? "var(--active-w)" : "var(--bench-w)";
  const big = size === "active";
  const ring = chosen ? "0 0 0 3px #fff, 0 0 0 6px #F5C443, 0 0 26px rgba(245,196,67,.7)"
    : isOver ? "0 0 0 3px #fff, 0 0 26px rgba(255,255,255,.6)"
    : lit ? "0 0 0 3px #F5C443, 0 0 22px rgba(245,196,67,.55)"
    : picked ? "0 0 0 3px #7DD3FC"
    : ability === "ready" ? "0 0 0 2px #FB7185, 0 0 16px rgba(251,113,133,.55)" : "none"; // never undefined: motion keeps a removed style value

  return (
    <motion.button
      ref={(el) => { setNodeRef(el); dnd.setNodeRef(el); }}
      {...(drag ? { ...dnd.attributes, ...dnd.listeners } : {})}
      layoutId={m.id}
      type="button"
      onClick={(e) => { e.stopPropagation(); onClick?.(rectOf(e.currentTarget)); }}
      aria-label={label ?? `${d.nameId}, HP ${hp} dari ${max}`}
      className="relative shrink-0 cursor-pointer rounded-[6%] outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
      style={{ width: w, boxShadow: ring }}
      data-mon={m.id}
      animate={ko === "ko" ? { y: 0, x: [0, -7, 7, -5, 5, -2, 0], opacity: 1 }
        : ko === "gone" ? { y: 0, x: 0, opacity: 0 }
        : { y: lit && !isOver && !chosen ? [0, -3, 0] : chosen ? -4 : 0, x: 0, opacity: dnd.isDragging ? 0.35 : dim ? 0.45 : 1 }}
      transition={ko === "ko" ? { duration: 0.45 } : ko === "gone" ? { duration: 0.12 } : lit && !chosen ? { y: { repeat: Infinity, duration: 1.2 } } : { duration: 0.2 }}
    >
      {chosen && (
        <span aria-hidden className={`absolute z-30 flex items-center justify-center rounded-full bg-[#F5C443] font-black text-slate-950 shadow-[0_2px_8px_rgba(0,0,0,.6)] ${big ? "-bottom-3 left-1/2 size-7 -translate-x-1/2 text-base" : "-bottom-2.5 left-1/2 size-5 -translate-x-1/2 text-xs"}`}>✓</span>
      )}
      <motion.div animate={{ filter: ko ? "grayscale(1) brightness(.5)" : "grayscale(0) brightness(1)" }} transition={{ duration: 0.4 }}>
        <motion.div className="relative" style={{ transformStyle: "preserve-3d", transformPerspective: 700 }}
          initial={reveal ? { rotateY: 180 } : false} animate={{ rotateY: 0 }}
          transition={{ delay: big ? 0.25 : 0.45, duration: 0.6, ease: "easeInOut" }}>
          <div style={{ backfaceVisibility: "hidden" }}><CardFace cardKey={v.cards[topUid(m)]} width="100%" big={big} /></div>
          {reveal && <div className="card-back absolute inset-0 rounded-[6%]" style={{ backfaceVisibility: "hidden", transform: "rotateY(180deg)" }} />}
        </motion.div>
      </motion.div>

      {/* Fixed width (three digits) so the gauge doesn't jump as HP changes. */}
      <span className={`absolute z-10 flex flex-col items-stretch gap-0.5 ${big ? "-top-3 -right-2.5" : "-top-2.5 -right-2"}`}>
        <span className={`num-outline inline-block w-[3ch] text-right font-normal tracking-tight tabular-nums ${big ? "text-[22px] md:text-[26px]" : "text-[15px] md:text-[17px]"}`}><TweenNum value={hp} /></span>
        <span className={`rounded-full bg-[#0b1020]/85 shadow-[0_0_0_1px_#0b1020] ${big ? "h-[5px]" : "h-1"}`}>
          <span className="block h-full rounded-full transition-[width,background-color] duration-700 ease-out" style={{ width: `${pct}%`, background: gaugeColor(pct) }} />
        </span>
      </span>

      <span className={`absolute -left-1 z-10 flex flex-wrap gap-px ${big ? "-bottom-2.5 max-w-[115%]" : "-bottom-2 max-w-[120%]"}`}>
        {energyPips(v, m).map((t, i) => (
          // eslint-disable-next-line @next/next/no-img-element -- tiny static icons, no optimisation needed
          <img key={i} src={energyIcon(t)} alt={t} className={`rounded-full shadow-[0_1px_3px_rgba(0,0,0,.6)] ${big ? "size-5 md:size-[22px]" : "size-3.5 md:size-4"}`} />
        ))}
      </span>

      {m.tool && <ToolThumb cardKey={v.cards[m.tool]} big={big} />}
      {ability && (
        <span title={ability === "ready" ? "Kemampuan bisa dipakai" : "Kemampuan sudah dipakai giliran ini"}
          className={`absolute z-20 flex items-center justify-center rounded-full font-bold shadow-[0_2px_6px_rgba(0,0,0,.6)] ${big ? "-top-2.5 -left-2.5 size-6 text-[13px]" : "-top-2 -left-2 size-[18px] text-[10px]"} ${ability === "ready" ? "bg-[#E11D48] text-white" : "bg-[#334155] text-slate-300"}`}>
          {ability === "ready" && <span className="absolute inset-0 animate-ping rounded-full bg-[#FB7185]/60" aria-hidden />}
          <span className="relative">{ability === "ready" ? "✦" : "✓"}</span>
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
        {ko === "ko" && (
          <motion.span key="ko" aria-hidden className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center"
            initial={{ scale: 2.4, opacity: 0, rotate: -18 }} animate={{ scale: 1, opacity: 1, rotate: -12 }} exit={{ opacity: 0 }}
            transition={{ type: "spring", stiffness: 420, damping: 18 }}>
            <span className={`rounded-lg border-[3px] border-[#EF4444] bg-[#0B1020]/70 px-2 font-[family-name:var(--font-num)] font-bold tracking-wider text-[#EF4444] shadow-[0_0_24px_rgba(239,68,68,.6)] ${big ? "text-4xl" : "text-xl"}`}>KO</span>
          </motion.span>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {hits.map((h) => (
          <motion.span key={h.id} className="num-outline pointer-events-none absolute inset-x-0 top-1/3 z-20 text-center text-3xl font-medium text-red-400"
            initial={{ opacity: 0, y: 8, scale: 0.6 }} animate={{ opacity: 1, y: -18, scale: [0.6, 1.25, 1] }} exit={{ opacity: 0, y: -40 }}
            transition={{ duration: 0.5, delay: h.delay ?? 0 }}>
            -{h.amount}
          </motion.span>
        ))}
      </AnimatePresence>
    </motion.button>
  );
}

/**
 * An attached Tool as a cropped strip of its card art tucked under the
 * Pokémon's bottom-right corner (as TCG Live / Pocket show it). The full card
 * is in the zoom / detail panel.
 */
function ToolThumb({ cardKey, big }: { cardKey: string; big: boolean }) {
  const art = cardArt(cardKey);
  const name = card(cardKey).nameId;
  return (
    <span title={name} aria-label={`Alat: ${name}`} data-tool
      className={`absolute z-10 overflow-hidden rounded-[4px] bg-sky-900 shadow-[0_2px_6px_rgba(0,0,0,.65)] ring-[1.5px] ring-white/85 ${big ? "-right-2 -bottom-2.5 h-[22px] w-[46%] md:h-[26px]" : "-right-1.5 -bottom-2 h-[15px] w-[50%] md:h-[17px]"}`}
      style={art ? { backgroundImage: `url("${art}")`, backgroundSize: "100% auto", backgroundPosition: "center 30%" } : undefined}>
      {!art && <span className="block truncate px-0.5 text-[8px] leading-[15px] font-semibold text-sky-100">{name}</span>}
    </span>
  );
}

/** A number that counts to its new value (HP going down, or back up when healed). */
function TweenNum({ value }: { value: number }) {
  const mv = useMotionValue(value);
  const shown = useTransform(mv, (x) => Math.round(x));
  useEffect(() => {
    const c = animate(mv, value, { duration: 0.7, ease: "easeOut" });
    return () => c.stop();
  }, [mv, value]);
  return <motion.span>{shown}</motion.span>;
}
