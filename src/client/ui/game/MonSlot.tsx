"use client";
/**
 * A Pokémon in play: card art, remaining HP with a gauge (top right, no box),
 * Energy pips (bottom left), Tool and Special Condition badges. It's a drop
 * target for Energy / evolution / Tools and lights up when the card being
 * dragged (or picked) can go here. Your Active Pokémon can itself be dragged
 * onto a Benched one to retreat (`drag`).
 */
import { Pic } from "@/client/ui/Pic";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import { AnimatePresence, animate, motion, useMotionValue, useTransform } from "motion/react";
import { useState, useEffect } from "react";
import type { InPlay, PlayerView, SpecialCondition } from "@/engine";
import type { EnergyType } from "@/data/card-data";
import { card } from "@/engine/catalog";
import { toolsOf } from "@/engine/core";
import { markDown } from "../preload";
import { artOf, SMALL_SIZES } from "./card-art";
import { CardFace } from "./CardFace";
import { OffBadge } from "./OffBadge";
import { rectOf, type Rect } from "./ui-store";
import { energyIcon, energyPips, gaugeColor, hpLeft, maxHpOf, monData, topUid } from "./model";

export const COND: Record<SpecialCondition, { label: string; color: string; ink: string }> = {
  Asleep: { label: "Tidur", color: "#3B82F6", ink: "#fff" },
  Burned: { label: "Terbakar", color: "#F97316", ink: "#fff" },
  Confused: { label: "Bingung", color: "#D946EF", ink: "#fff" },
  Paralyzed: { label: "Lumpuh", color: "#FACC15", ink: "#1E1B0B" },
  Poisoned: { label: "Racun", color: "#9333EA", ink: "#fff" },
};

/** The glyph inside a condition's circle (24×24, drawn in its ink colour). */
function CondGlyph({ c, ink }: { c: SpecialCondition; ink: string }) {
  const line = { fill: "none", stroke: ink, strokeWidth: 2.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  return (
    <svg viewBox="0 0 24 24" className="size-[72%]" aria-hidden>
      {c === "Asleep" && <><path d="M4 10h6l-6 7h6" {...line} /><path d="M13 5h7l-7 8h7" {...line} /></>}
      {c === "Burned" && <path d="M12 2.5c.9 3.3 5.2 5.2 5.2 10.6a5.2 5.2 0 0 1-10.4 0c0-2.6 1.3-4.2 2.5-5.3.2 1.6 1 2.6 2 3C10.7 8.3 10.8 5.2 12 2.5z" fill={ink} />}
      {c === "Confused" && <path d="M12.6 12.4a1.7 1.7 0 1 1-2-2.3 3.4 3.4 0 1 1-3 4.6 5.2 5.2 0 1 1 6.6 3.7" {...line} strokeWidth={2.3} />}
      {c === "Paralyzed" && <path d="M13.5 2 5 13.6h6.2L10 22l9-11.8h-6.3z" fill={ink} />}
      {c === "Poisoned" && <><path d="M12 3.2s-5.6 6.9-5.6 10.9a5.6 5.6 0 0 0 11.2 0C17.6 10.1 12 3.2 12 3.2z" fill={ink} /><circle cx="18.6" cy="5.4" r="1.8" fill={ink} /><circle cx="5.2" cy="7" r="1.3" fill={ink} /></>}
    </svg>
  );
}

const PULSE_S = 1.8;

export function MonSlot({ v, m, size, lit, picked, chosen, tally = 0, dim, ability, ko, hits = [], pending = 0, onClick, label, reveal, faceDown, drag, promote }: {
  /** Picked for an effect being chosen on the board. */
  chosen?: boolean;
  /** Damage counters being handed out to it (not placed yet): shows as −10 per counter. */
  tally?: number;
  /** Not something the current on-board pick can choose: faded back. */
  dim?: boolean;
  /** Can be dragged onto a Benched Pokémon to retreat. */
  drag?: boolean;
  /** Benched, while a new Active is being chosen: can be dragged up into the empty Active Spot. */
  promote?: boolean;
  /** Setup just ended: it mounts face down and flips over. */
  reveal?: boolean;
  /** Still face down: an ex waiting for its entrance (debut.ts). */
  faceDown?: boolean;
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
  /** Damage already in the view that hasn't landed on screen yet (the attack's call is still playing): HP shows as before it. */
  pending?: number;
  /** Gets the slot's on-screen box, so a zoom can grow out of it. */
  onClick?: (from: Rect) => void;
  label?: string;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `mon:${m.id}`, disabled: !lit });
  const dnd = useDraggable({ id: `${promote ? "promote" : "retreat"}:${m.id}`, data: promote ? { promote: m.id } : { retreat: m.id }, disabled: !drag && !promote });
  const d = monData(v, m);
  const off = v.abilitiesOff?.[m.id];
  const max = maxHpOf(v, m);
  const hp = pending ? Math.max(0, max - Math.max(0, m.damage - pending)) : hpLeft(v, m);
  const pct = Math.round((100 * hp) / max);
  // HP drops when the hit lands, not before (an attack's impact, or a Punk Helmet's after it).
  const hpDelay = Math.max(0, ...hits.map((h) => h.delay ?? 0));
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
      {...(drag || promote ? { ...dnd.attributes, ...dnd.listeners } : {})}
      layoutId={m.id}
      type="button"
      onClick={(e) => { e.stopPropagation(); if (!faceDown) onClick?.(rectOf(e.currentTarget)); }}
      aria-label={faceDown ? "Kartu tertutup" : label ?? `${d.nameId}, HP ${hp} dari ${max}${m.conditions.length ? `, ${m.conditions.map((c) => COND[c].label).join(", ")}` : ""}`}
      className={`relative shrink-0 rounded-[6%] ${drag || promote ? "cursor-grab touch-none" : "cursor-pointer"} outline-none focus-visible:ring-2 focus-visible:ring-sky-300`}
      style={{ width: w, boxShadow: ring }}
      data-mon={m.id}
      animate={ko === "ko" ? { y: 0, x: [0, -7, 7, -5, 5, -2, 0], opacity: 1 }
        : ko === "gone" ? { y: 0, x: 0, opacity: 0 }
        : { y: lit && !isOver && !chosen ? [0, -3, 0] : chosen ? -4 : 0, x: 0, opacity: dnd.isDragging ? 0.35 : dim ? 0.45 : 1 }}
      transition={ko === "ko" ? { duration: 0.45 } : ko === "gone" ? { duration: 0.12 } : lit && !chosen ? { y: { repeat: Infinity, duration: 1.2 } } : { duration: 0.2 }}
    >
      {tally > 0 ? (
        <motion.span key={tally} aria-label={`−${tally * 10}`} initial={{ scale: 1.6 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 500, damping: 18 }}
          className={`num-outline absolute z-30 rounded-full bg-[#B91C1C] font-black text-white shadow-[0_2px_8px_rgba(0,0,0,.6)] ring-2 ring-white ${big ? "-bottom-3 left-1/2 -translate-x-1/2 px-2.5 py-0.5 text-lg" : "-bottom-2.5 left-1/2 -translate-x-1/2 px-1.5 text-sm"}`}>
          −{tally * 10}
        </motion.span>
      ) : chosen && (
        <span aria-hidden className={`absolute z-30 flex items-center justify-center rounded-full bg-[#F5C443] font-black text-slate-950 shadow-[0_2px_8px_rgba(0,0,0,.6)] ${big ? "-bottom-3 left-1/2 size-7 -translate-x-1/2 text-base" : "-bottom-2.5 left-1/2 size-5 -translate-x-1/2 text-xs"}`}>✓</span>
      )}
      <motion.div animate={{ filter: ko ? "grayscale(1) brightness(.5)" : "grayscale(0) brightness(1)" }} transition={{ duration: 0.4 }}>
        <motion.div className="relative" style={{ transformStyle: "preserve-3d", transformPerspective: 700 }}
          initial={reveal || faceDown ? { rotateY: 180 } : false} animate={{ rotateY: faceDown ? 180 : 0 }}
          transition={{ delay: big ? 0.25 : 0.45, duration: 0.6, ease: "easeInOut" }}>
          <div style={{ backfaceVisibility: "hidden" }}><CardFace cardKey={v.cards[topUid(m)]} width="100%" big={big} /></div>
          {(reveal || faceDown) && <div className={`card-back back-p${1 - v.you} absolute inset-0 rounded-[6%]`} style={{ backfaceVisibility: "hidden", transform: "rotateY(180deg)" }} />}
        </motion.div>
      </motion.div>

      {/* Fixed width (three digits) so the gauge doesn't jump as HP changes. */}
      {!faceDown && <span className={`absolute z-10 flex flex-col items-stretch gap-0.5 ${big ? "-top-3 -right-2.5" : "-top-2.5 -right-2"}`}>
        <span className={`num-outline inline-block w-[3ch] text-right font-normal tracking-tight tabular-nums ${big ? "text-[22px] md:text-[26px]" : "text-[15px] md:text-[17px]"}`}><TweenNum value={hp} delay={hpDelay} /></span>
        <span className={`rounded-full bg-[#0b1020]/85 shadow-[0_0_0_1px_#0b1020] ${big ? "h-[5px]" : "h-1"}`}>
          <span className="block h-full rounded-full transition-[width,background-color] duration-700 ease-out" style={{ width: `${pct}%`, background: gaugeColor(pct), transitionDelay: `${hpDelay}s` }} />
        </span>
      </span>}

      <EnergyRow types={energyPips(v, m)} uids={m.energy} units={v.energyUnits} big={big} />
      {off ? <OffBadge by={off} className={big ? "-top-2.5 -left-2.5 size-7" : "-top-2 -left-2 size-[22px]"} /> : ability && (
        <span title={ability === "ready" ? "Kemampuan bisa dipakai" : "Kemampuan sudah dipakai giliran ini"}
          className={`absolute z-20 flex items-center justify-center rounded-full font-bold shadow-[0_2px_6px_rgba(0,0,0,.6)] ${big ? "-top-2.5 -left-2.5 size-6 text-[13px]" : "-top-2 -left-2 size-[18px] text-[10px]"} ${ability === "ready" ? "bg-[#E11D48] text-white" : "bg-[#334155] text-slate-300"}`}>
          {ability === "ready" && <span className="absolute inset-0 animate-ping rounded-full bg-[#FB7185]/60" aria-hidden />}
          <span className="relative">{ability === "ready" ? "✦" : "✓"}</span>
        </span>
      )}
      {/* Middle left: Special Conditions, then the attached Tool. */}
      {((m.conditions.length > 0 && !ko) || m.tool) && (
        <span className={`absolute top-1/2 z-20 flex -translate-y-1/2 flex-col items-start gap-1 ${big ? "-left-3" : "-left-2.5"}`}>
          {!ko && m.conditions.map((c) => (
            <span key={c} title={COND[c].label} aria-label={COND[c].label} role="img"
              className={`flex items-center justify-center rounded-full ring-2 ring-white/90 shadow-[0_2px_6px_rgba(0,0,0,.6)] ${big ? "size-7 md:size-8" : "size-[18px] md:size-5"}`}
              style={{ background: COND[c].color }}>
              <CondGlyph c={c} ink={COND[c].ink} />
            </span>
          ))}
          {toolsOf(m).map((u) => <ToolThumb key={u} uid={u} cardKey={v.cards[u]} big={big} w={w} />)}
        </span>
      )}
      {m.conditions.length > 0 && !ko && (
        <>
          {/* The card breathes in its condition's colour (taking turns when it has more than one). */}
          {m.conditions.map((c, i) => (
            <motion.span key={`glow-${c}`} aria-hidden className="pointer-events-none absolute inset-0 z-[5] rounded-[6%]"
              style={{ background: `${COND[c].color}55`, boxShadow: `inset 0 0 18px 4px ${COND[c].color}, 0 0 14px 2px ${COND[c].color}aa`, opacity: 0 }}
              animate={{ opacity: [0, 0.9, 0] }}
              transition={{ duration: PULSE_S, repeat: Infinity, repeatDelay: PULSE_S * (m.conditions.length - 1), delay: i * PULSE_S, ease: "easeInOut" }} />
          ))}
        </>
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
          <motion.span key={h.id} className={`num-outline pointer-events-none absolute inset-x-0 top-1/3 z-20 text-center text-3xl font-medium ${h.amount ? "text-red-400" : "text-slate-200"}`}
            initial={{ opacity: 0, y: 8, scale: 0.6 }} animate={{ opacity: 1, y: -18, scale: [0.6, 1.25, 1] }} exit={{ opacity: 0, y: -40 }}
            transition={{ duration: 0.5, delay: h.delay ?? 0 }}>
            {h.amount ? `-${h.amount}` : "0"}
          </motion.span>
        ))}
      </AnimatePresence>
    </motion.button>
  );
}

/** More Energy than this on one Pokémon: one pip per type with its count, not a pip each. */
const GROUP_OVER = 5;

/**
 * The Energy along the card's bottom edge: a pip each, or grouped by type once there are many.
 * Every Energy card keeps an element with its uid (`data-energy`) for a flight to land on:
 * grouped, that's a see-through layer over its type's chip.
 */
function EnergyRow({ types, uids, units, big }: { types: EnergyType[]; uids: string[]; units?: Record<string, number>; big: boolean }) {
  const pip = `rounded-full shadow-[0_1px_3px_rgba(0,0,0,.6)] ${big ? "size-5 md:size-[22px]" : "size-3.5 md:size-4"}`;
  const groups: { t: EnergyType; uids: string[] }[] = [];
  if (types.length > GROUP_OVER) {
    types.forEach((t, i) => {
      const g = groups.find((x) => x.t === t);
      if (g) g.uids.push(uids[i]); else groups.push({ t, uids: [uids[i]] });
    });
  }
  return (
    <span className={`absolute -left-1 z-10 flex flex-wrap gap-px ${big ? "-bottom-2.5 max-w-[115%]" : "-bottom-2 max-w-[120%]"}`}>
      {groups.length ? groups.map((g) => (
        // The count rides the pip's corner, so four types still fit along a card.
        <span key={g.t} className={`relative ${big ? "mr-2.5" : "mr-2"}`} aria-label={`${g.uids.length} Energi ${g.t}`}>
          {/* eslint-disable-next-line @next/next/no-img-element -- tiny static icons, no optimisation needed */}
          <img src={energyIcon(g.t)} alt="" className={`block ${pip}`} />
          {g.uids.some((u) => units?.[u]) && <EnergyPlus big={big} />}
          <span className={`num-outline absolute leading-none font-medium tabular-nums ${big ? "-right-2.5 -bottom-1 text-[15px] md:text-base" : "-right-2 -bottom-0.5 text-[11px] md:text-xs"}`}>{g.uids.length}</span>
          {g.uids.map((u) => <span key={u} data-energy={u} aria-hidden className="pointer-events-none absolute inset-0" />)}
        </span>
      )) : types.map((t, i) => (
        <span key={i} className="relative" {...(units?.[uids[i]] ? { title: `Dihitung ${units[uids[i]]} Energi` } : {})}>
          {/* eslint-disable-next-line @next/next/no-img-element -- tiny static icons, no optimisation needed */}
          <img src={energyIcon(t)} alt={t} data-energy={uids[i]} className={`block ${pip}`} />
          {units?.[uids[i]] && <EnergyPlus big={big} />}
        </span>
      ))}
    </span>
  );
}

/** On an Energy that counts as more than one (Meganium's Wild Growth): a "+" on its top right corner. */
export function EnergyPlus({ big }: { big: boolean }) {
  return (
    <span role="img" aria-label="dihitung lebih dari 1 Energi" className={`absolute z-10 flex items-center justify-center rounded-full bg-white shadow-[0_0_0_1px_#0b1020] ${big ? "-top-1 -right-1 size-3 md:size-[13px]" : "-top-[3px] -right-[3px] size-[9px] md:size-2.5"}`}>
      <svg viewBox="0 0 10 10" className="size-full" aria-hidden><path d="M5 2v6M2 5h6" stroke="#15803D" strokeWidth="2.2" strokeLinecap="round" /></svg>
    </span>
  );
}

/**
 * An attached Tool as a cropped strip of its card art, sticking out of the Pokémon's left edge at mid height
 * (under any Special Conditions); the bottom edge is the Energy's. The full card is in the zoom / detail panel.
 */
function ToolThumb({ uid, cardKey, big, w }: { uid: string; cardKey: string; big: boolean; w: string }) {
  const [, setFailed] = useState("");
  const art = artOf(cardKey);
  const name = card(cardKey).nameId;
  return (
    <span title={name} aria-label={`Alat: ${name}`} data-tool={uid}
      className={`relative block overflow-hidden rounded-[4px] bg-sky-900 shadow-[0_2px_6px_rgba(0,0,0,.65)] ring-[1.5px] ring-white/85 ${big ? "h-[22px] md:h-[26px]" : "h-[15px] md:h-[17px]"}`}
      style={{ width: `calc(${w} * ${big ? 0.46 : 0.5})` }}>
      {art && <Pic src={art} alt="" fill sizes={SMALL_SIZES} loading="eager" onError={() => { markDown(art); setFailed(art); }} draggable={false} className="object-cover object-[center_30%]" />}
      {!art && <span className="block truncate px-0.5 text-[8px] leading-[15px] font-semibold text-sky-100">{name}</span>}
    </span>
  );
}

/** A number that counts to its new value (HP going down, or back up when healed). */
function TweenNum({ value, delay = 0 }: { value: number; delay?: number }) {
  const mv = useMotionValue(value);
  const shown = useTransform(mv, (x) => Math.round(x));
  useEffect(() => {
    const c = animate(mv, value, { duration: 0.7, ease: "easeOut", delay });
    return () => c.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new delay alone isn't a new value to count to
  }, [mv, value]);
  return <motion.span>{shown}</motion.span>;
}
