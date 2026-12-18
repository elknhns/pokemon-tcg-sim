"use client";
/**
 * Picking up to X cards (Emolga's Minor Errand-Running: "up to 2 Basic Energy"):
 * X empty slots across the top make it plain how many you may take. Tap a card,
 * or drag it into the slots, to fill the next one; tap a filled slot to put it
 * back. The button says what you're taking, and "saja" while slots are left.
 */
import { DndContext, MouseSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import type { Action, PlayerView, Prompt } from "@/engine";
import { card } from "@/engine/catalog";
import { CardFace } from "./CardFace";

type Choice = Extract<Action, { type: "resolvePrompt" }>["choice"];

export function SlotPick({ v, pr, resolve }: { v: PlayerView; pr: Extract<Prompt, { kind: "effectChoose" }>; resolve: (c: Choice) => void }) {
  const [picks, setPicks] = useState<string[]>([]);
  const slots = Math.min(pr.max, pr.options.length);
  // "Of different types" (distinct): a card with the same name as one already picked can't go in.
  const nameOf = (id: string) => (v.cards[id] ? card(v.cards[id]).nameEn : id);
  const add = (id: string) => setPicks((ps) => (ps.includes(id) || ps.length >= slots || (pr.distinct && ps.some((x) => nameOf(x) === nameOf(id))) ? ps : [...ps, id]));
  const remove = (id: string) => setPicks((ps) => ps.filter((x) => x !== id));
  // Mouse: drag once it moves. Touch: hold a moment to drag; a quick swipe scrolls the list instead
  // (the cards fill the list, so they must let the browser pan).
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
  );
  const onDragEnd = (e: DragEndEvent) => { if (e.over?.id === "slots") add(String(e.active.id)); };
  const full = picks.length === slots;
  const ok = picks.length >= pr.min && picks.length <= pr.max;
  const name = (id: string) => (v.cards[id] ? card(v.cards[id]).nameId : "?");
  const label = picks.length === 0 && pr.min === 0 ? "Lewati" : full ? `Ambil ${picks.length} kartu` : `Ambil ${picks.length} kartu saja`;

  return (
    <DndContext sensors={sensors} onDragEnd={onDragEnd}>
      <p className="shrink-0 text-sm text-slate-200">
        Kamu boleh ambil <b className="text-[#F5C443]">hingga {pr.max} kartu</b>. Ketuk atau seret kartu ke slot.
      </p>
      <Slots n={slots} picks={picks} v={v} onTap={remove} />
      <div className="-mx-1.5 grid min-h-0 shrink grid-cols-3 gap-2.5 overflow-y-auto p-1.5 sm:grid-cols-4">
        {(pr.shown ?? pr.options).map((id) => (
          <Pickable key={id} id={id} v={v} name={name(id)} can={pr.options.includes(id)} on={picks.includes(id)} full={full}
            onTap={() => (picks.includes(id) ? remove(id) : add(id))} />
        ))}
      </div>
      <button type="button" disabled={!ok}
        className={`h-12 shrink-0 rounded-2xl text-sm font-bold disabled:opacity-40 ${full || picks.length === 0 ? "bg-[#F5C443] text-slate-950" : "border border-[#F5C443]/60 text-[#F5C443]"}`}
        onClick={() => resolve({ kind: "effectChoose", picks })}>
        {label}
      </button>
    </DndContext>
  );
}

function Slots({ n, picks, v, onTap }: { n: number; picks: string[]; v: PlayerView; onTap: (id: string) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: "slots" });
  return (
    <div ref={setNodeRef} className={`flex shrink-0 items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-2 transition
      ${isOver ? "border-white bg-white/10" : "border-[#F5C443]/50 bg-[#F5C443]/5"}`}>
      {Array.from({ length: n }, (_, i) => {
        const id = picks[i];
        return (
          <div key={i} className="relative aspect-[63/88] w-[min(18vw,72px)] shrink-0">
            {/* The empty slot underneath, numbered; the next one to fill breathes. */}
            <motion.div className="absolute inset-0 flex items-center justify-center rounded-[6%] border-2 border-dashed border-[#F5C443]/60 text-lg font-bold text-[#F5C443]/70"
              animate={!id && i === picks.length ? { opacity: [0.55, 1, 0.55] } : { opacity: 0.55 }}
              transition={!id && i === picks.length ? { duration: 1.2, repeat: Infinity } : { duration: 0.2 }}>
              {i + 1}
            </motion.div>
            <AnimatePresence>
              {id && (
                <motion.button key={id} type="button" onClick={() => onTap(id)} aria-label={`Kembalikan ${v.cards[id] ? card(v.cards[id]).nameId : "kartu"}`}
                  className="absolute inset-0" initial={{ scale: 0.5, y: 30, opacity: 0 }} animate={{ scale: 1, y: 0, opacity: 1 }} exit={{ scale: 0.5, opacity: 0 }}
                  transition={{ type: "spring", stiffness: 420, damping: 26 }}>
                  <CardFace cardKey={v.cards[id] ?? null} width="100%" className="shadow-[0_4px_12px_rgba(0,0,0,.5)]" />
                </motion.button>
              )}
            </AnimatePresence>
          </div>
        );
      })}
    </div>
  );
}

function Pickable({ id, v, name, can, on, full, onTap }: { id: string; v: PlayerView; name: string; can: boolean; on: boolean; full: boolean; onTap: () => void }) {
  const { setNodeRef, attributes, listeners, transform, isDragging } = useDraggable({ id, disabled: !can || on || full });
  return (
    <button ref={setNodeRef} type="button" {...attributes} {...listeners} aria-pressed={on} disabled={!can} onClick={onTap}
      className={`flex touch-manipulation flex-col items-center gap-1 rounded-xl p-1 transition ${on ? "opacity-35" : can ? (full ? "opacity-60" : "cursor-grab") : "cursor-default opacity-40 grayscale"}`}
      style={{ transform: transform ? `translate(${transform.x}px,${transform.y}px)` : undefined, zIndex: isDragging ? 50 : undefined, position: "relative" }}>
      <CardFace cardKey={v.cards[id] ?? null} width="100%" />
      <span className="line-clamp-2 text-[11px] leading-tight">{on ? "Di slot" : name}</span>
    </button>
  );
}
