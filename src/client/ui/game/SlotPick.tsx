"use client";
/**
 * Picking cards from a list (a deck search, the Trash, a discard from your hand, putting cards back in order): drag
 * them into the slots, which show how many go in. A tap reads a card; its detail can pick it too. One card needs no
 * button: dropping it is the choice. Dragging a card back out, or its detail, undoes a pick.
 */
import { DndContext, DragOverlay, MouseSensor, PointerSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent, type DragStartEvent, type PointerSensorOptions } from "@dnd-kit/core";
import { AnimatePresence, motion } from "motion/react";
import { useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import type { Action, PlayerView, Prompt } from "@/engine";
import { card } from "@/engine/catalog";
import { AboutBanner } from "./AboutBanner";
import { CardFace } from "./CardFace";
import { dragRect, isTap, readCard } from "./read-card";
import { rectOf, type Rect, type ZoomPick } from "./ui-store";

type Choice = Extract<Action, { type: "resolvePrompt" }>["choice"];
/** More slots than this don't fit a row: then only the filled ones and the next show, smaller. */
const ROW = 6;

/** A finger on a card in a slot drags it at once: nothing scrolls there, so there's no swipe to tell apart. */
class PlacedSensor extends PointerSensor {
  static activators = [{
    eventName: "onPointerDown" as const,
    handler: ({ nativeEvent: event }: PointerEvent, { onActivation }: PointerSensorOptions) => {
      if (!event.isPrimary || event.pointerType === "mouse" || !(event.target as Element).closest("[data-placed-pick]")) return false;
      onActivation?.({ event });
      return true;
    },
  }];
}

export function SlotPick({ v, pr, resolve }: { v: PlayerView; pr: Extract<Prompt, { kind: "effectChoose" }>; resolve: (c: Choice) => void }) {
  const [picks, setPicks] = useState<string[]>([]);
  const [dragging, setDragging] = useState<string | null>(null);
  const slots = Math.min(pr.max, pr.options.length);
  const exact = pr.min >= slots;
  const one = slots === 1;
  const verb = /buang/i.test(pr.label) ? "Buang" : pr.zone === "deck" || pr.zone === "discard" ? "Ambil" : "Pilih";
  // "Of different types" (distinct): a card with the same name as one already picked can't go in.
  const nameEn = (id: string) => (v.cards[id] ? card(v.cards[id]).nameEn : id);
  const clash = (ps: string[], id: string) => !!pr.distinct && ps.some((x) => nameEn(x) === nameEn(id));
  const add = (id: string) => {
    if (!pr.options.includes(id)) return;
    if (one) return resolve({ kind: "effectChoose", picks: [id] });
    setPicks((ps) => (ps.includes(id) || ps.length >= slots || clash(ps, id) ? ps : [...ps, id]));
  };
  const remove = (id: string) => setPicks((ps) => ps.filter((x) => x !== id));
  const pickOf = (id: string): ZoomPick =>
    !pr.options.includes(id) ? { label: "Kartu ini tidak bisa dipilih sekarang." }
      : picks.includes(id) ? { label: "Batalkan pilihan", run: () => remove(id) }
      : picks.length >= slots ? { label: "Slot sudah penuh. Keluarkan satu kartu dulu." }
      : clash(picks, id) ? { label: "Kartu dengan nama yang sama sudah dipilih." }
      : { label: `${verb} kartu ini`, run: () => add(id) };
  // Nothing to read on a face-down card: there a tap picks.
  const open = (id: string, from?: Rect) => (v.cards[id] ? readCard(v.cards[id], from, pickOf(id)) : picks.includes(id) ? remove(id) : add(id));

  // Mouse: drag once it moves. Touch: hold a moment to drag; a quick swipe scrolls the list instead
  // (the cards fill the list, so they must let the browser pan).
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
    useSensor(PlacedSensor, { activationConstraint: { distance: 6 } }),
  );
  const onDragEnd = (e: DragEndEvent) => {
    setDragging(null);
    const id = String(e.active.data.current?.id);
    if (isTap(e)) return open(id, dragRect(e));
    if (e.over?.id === "slots") add(id);
    else if (e.active.data.current?.placed) remove(id);
  };
  const full = picks.length === slots;
  const ok = picks.length >= Math.min(pr.min, slots) && picks.length <= pr.max;
  const none = picks.length === 0 && pr.min === 0;

  return (
    <DndContext sensors={sensors} autoScroll={false} onDragStart={(e: DragStartEvent) => setDragging(String(e.active.data.current?.id))} onDragEnd={onDragEnd} onDragCancel={() => setDragging(null)}>
      {pr.about && <AboutBanner v={v} id={pr.about} />}
      <p className="shrink-0 text-sm text-slate-200">
        <span className="pointer-coarse:hidden">Seret</span><span className="hidden pointer-coarse:inline">Tahan, lalu seret</span>{" "}
        <b className="text-[#F5C443]">{exact ? `${slots} kartu` : one ? "1 kartu" : `hingga ${slots} kartu`}</b> ke slot{pr.ordered ? ", nomor 1 paling atas" : ""}. Ketuk kartu untuk membacanya.
      </p>
      <Slots n={slots} picks={picks} v={v} dragging={dragging} onOpen={open} />
      <div className="-mx-1.5 grid min-h-0 shrink grid-cols-3 gap-2.5 overflow-y-auto p-1.5 sm:grid-cols-4" data-pick-list>
        {(pr.shown ?? pr.options).map((id) => (
          <Pickable key={id} id={id} v={v} can={pr.options.includes(id)} on={picks.includes(id)} full={full} dragging={dragging === id} onOpen={open} />
        ))}
      </div>
      {!(one && exact) && (
        <button type="button" disabled={!ok}
          className={`h-12 shrink-0 rounded-2xl text-sm font-bold disabled:opacity-40 ${full || none || exact ? "bg-[#F5C443] text-slate-950" : "border border-[#F5C443]/60 text-[#F5C443]"}`}
          onClick={() => resolve({ kind: "effectChoose", picks })}>
          {none ? "Lewati" : pr.ordered ? "Selesai" : `${verb} ${picks.length} kartu${full || exact ? "" : " saja"}`}
        </button>
      )}
      {createPortal(
        <DragOverlay dropAnimation={null}>{dragging && <CardFace cardKey={v.cards[dragging] ?? null} width="100%" className="rotate-3 shadow-2xl" />}</DragOverlay>,
        document.body,
      )}
    </DndContext>
  );
}

function Slots({ n, picks, v, dragging, onOpen }: { n: number; picks: string[]; v: PlayerView; dragging: string | null; onOpen: (id: string, from: Rect) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: "slots" });
  const many = n > ROW;
  return (
    <div ref={setNodeRef} data-pick-slots className={`flex shrink-0 flex-wrap items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-2 transition ${many ? "max-h-36 overflow-y-auto" : ""}
      ${isOver ? "border-white bg-white/10" : dragging ? "border-[#F5C443] bg-[#F5C443]/15" : "border-[#F5C443]/50 bg-[#F5C443]/5"}`}>
      {Array.from({ length: many ? Math.min(n, picks.length + 1) : n }, (_, i) => {
        const id = picks[i];
        const next = !id && i === picks.length;
        return (
          <div key={i} className="relative aspect-[63/88] shrink-0" style={{ width: many ? 44 : `min(${Math.min(18, 78 / n)}vw, 72px)` }}>
            {/* The empty slot underneath, numbered; the next one to fill breathes. */}
            <motion.div className="absolute inset-0 flex items-center justify-center rounded-[6%] border-2 border-dashed border-[#F5C443]/60 text-lg font-bold text-[#F5C443]/70"
              animate={next ? { opacity: [0.55, 1, 0.55] } : { opacity: 0.55 }}
              transition={next ? { duration: 1.2, repeat: Infinity } : { duration: 0.2 }}>
              {i + 1}
            </motion.div>
            <AnimatePresence>
              {id && (
                <motion.div key={id} className="absolute inset-0" initial={{ scale: 0.5, y: 30, opacity: 0 }} animate={{ scale: 1, y: 0, opacity: dragging === id ? 0.3 : 1 }} exit={{ scale: 0.5, opacity: 0 }}
                  transition={{ type: "spring", stiffness: 420, damping: 26 }}>
                  <Placed id={id} v={v} onOpen={onOpen} />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      })}
    </div>
  );
}

const nameOf = (v: PlayerView, id: string) => (v.cards[id] ? card(v.cards[id]).nameId : "Kartu tertutup");

function Placed({ id, v, onOpen }: { id: string; v: PlayerView; onOpen: (id: string, from: Rect) => void }) {
  const { setNodeRef, attributes, listeners } = useDraggable({ id: `slot:${id}`, data: { id, placed: true } });
  return (
    <button ref={setNodeRef} type="button" {...attributes} {...listeners} data-placed-pick onClick={(e) => onOpen(id, rectOf(e.currentTarget))} aria-label={`${nameOf(v, id)}, terpilih`}
      className="block w-full cursor-grab touch-none rounded-[6%]">
      <CardFace cardKey={v.cards[id] ?? null} width="100%" className="shadow-[0_4px_12px_rgba(0,0,0,.5)]" />
    </button>
  );
}

function Pickable({ id, v, can, on, full, dragging, onOpen }: {
  id: string; v: PlayerView; can: boolean; on: boolean; full: boolean; dragging: boolean; onOpen: (id: string, from: Rect) => void;
}) {
  const { setNodeRef, attributes, listeners } = useDraggable({ id, data: { id }, disabled: !can || on || full });
  return (
    <button ref={setNodeRef} type="button" {...attributes} {...listeners} aria-disabled={undefined} onClick={(e) => onOpen(id, rectOf(e.currentTarget.firstElementChild ?? e.currentTarget))} aria-label={nameOf(v, id)}
      data-pick={can ? "yes" : "no"}
      className={`flex touch-manipulation flex-col items-center gap-1 rounded-xl p-1 transition select-none [-webkit-touch-callout:none] ${on || dragging ? "opacity-35" : can ? (full ? "opacity-60" : "cursor-grab") : "cursor-pointer opacity-40 grayscale"}`}>
      <CardFace cardKey={v.cards[id] ?? null} width="100%" />
      <span className="line-clamp-2 text-[11px] leading-tight">{on ? "Di slot" : nameOf(v, id)}</span>
    </button>
  );
}
