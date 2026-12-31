"use client";
/**
 * Choosing attached Energy (Mega Charizard X ex's discard, Ryuno Glide, …) or
 * Pokémon Tools (Tool Scrapper): every Pokémon holding a pickable card is shown with its pips, and
 * each pip is dragged off its Pokémon into the slot below. The slot shows what will go; dragging a pip out of it
 * puts it back. A tap reads the card, and its detail can pick it too.
 */
import { toolsOf } from "@/engine/core";
import { DndContext, DragOverlay, PointerSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from "@dnd-kit/core";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { createPortal } from "react-dom";
import type { Action, InPlay, PlayerView, Prompt } from "@/engine";
import { card, energyProvides, isEnergy } from "@/engine/catalog";
import { AboutBanner } from "./AboutBanner";
import { CardFace } from "./CardFace";
import { EnergyPlus } from "./MonSlot";
import { energyIcon, monData, topUid } from "./model";
import { dragRect, isTap, ReadCard, readCard } from "./read-card";
import { rectOf, type Rect } from "./ui-store";

type Resolve = (c: Extract<Action, { type: "resolvePrompt" }>["choice"]) => void;

export function EnergyPick({ v, pr, resolve }: { v: PlayerView; pr: Extract<Prompt, { kind: "effectChoose" }>; resolve: Resolve }) {
  const [picks, setPicks] = useState<string[]>([]);
  const [dragging, setDragging] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 100, tolerance: 6 } }),
  );
  const can = new Set(pr.options);
  const attached = (m: InPlay) => [...toolsOf(m), ...m.energy];
  // Energy already on the Pokémon it would go to isn't offered, unless something must be picked.
  const there = (m: InPlay) => m.id === pr.about && pr.min === 0;
  const free = pr.options.length - v.players.flatMap((pl) => [pl.active, ...pl.bench]).reduce((n, m) => n + (m && there(m) ? attached(m).filter((u) => can.has(u)).length : 0), 0);
  const max = Math.min(pr.max, free);
  const mons = v.players.flatMap((pl, p) => [pl.active, ...pl.bench].filter((m): m is InPlay => !!m && !there(m) && attached(m).some((u) => can.has(u))).map((m) => ({ m, foe: p !== v.you })));
  const noun = pr.options.every((u) => isTool(v, u)) ? "Alat" : pr.options.some((u) => isTool(v, u)) ? "kartu" : "Energi";
  // "Buang 2 Energi" discards them; other effects move them to another Pokémon or to the hand.
  const verb = /buang/i.test(pr.label) ? "Buang" : "Pilih";
  const ok = picks.length >= pr.min && picks.length <= max;
  // One to pick: dropping it is the choice.
  const take = (u: string) => (max === 1 ? resolve({ kind: "effectChoose", picks: [u] }) : setPicks((ps) => (ps.includes(u) ? ps : ps.length < max ? [...ps, u] : ps)));
  const putBack = (u: string) => setPicks((ps) => ps.filter((x) => x !== u));
  const open = (u: string, from?: Rect) => readCard(v.cards[u], from, picks.includes(u) ? { label: "Batalkan pilihan", run: () => putBack(u) }
    : !can.has(u) ? { label: "Kartu ini tidak bisa dipilih sekarang." }
    : picks.length >= max ? { label: `Sudah ${max} terpilih. Keluarkan satu dulu.` }
    : { label: `${verb} ${isTool(v, u) ? "Alat" : "Energi"} ini`, run: () => take(u) });
  const onDragEnd = (e: DragEndEvent) => {
    setDragging(null);
    const u = String(e.active.id);
    if (isTap(e)) return open(u, dragRect(e));
    if (e.over?.id === "discard") take(u);
    else putBack(u);
  };

  return (
    <DndContext sensors={sensors} autoScroll={false} onDragStart={(e: DragStartEvent) => setDragging(String(e.active.id))} onDragEnd={onDragEnd} onDragCancel={() => setDragging(null)}>
      {pr.about && <AboutBanner v={v} id={pr.about} />}
      <p className="text-xs text-slate-400">
        {max === 0 ? `Tidak ada ${noun} lain yang bisa dipindahkan.` : <>Seret {noun} dari Pokémon ke kotak di bawah. Pilih {pr.min === max ? max : `${pr.min}–${max}`} · terpilih {picks.length}</>}
      </p>
      <div className="flex flex-col gap-2">
        {mons.map(({ m, foe }) => (
          <div key={m.id} className="flex items-center gap-3 rounded-2xl bg-[#0B1020]/50 p-2">
            <ReadCard cardKey={v.cards[topUid(m)]} width={56} />
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <span className="truncate text-sm font-semibold">{monData(v, m).nameId}{foe ? " (lawan)" : ""}{m === v.players[foe ? 1 - v.you : v.you].active ? " · Arena" : " · Bangku"}</span>
              <div className="flex flex-wrap gap-1.5">
                {attached(m).filter((u) => can.has(u) || !isTool(v, u)).map((u) => (picks.includes(u) ? <span key={u} className="size-8 rounded-full border border-dashed border-slate-500/60" />
                  : <Pip key={u} v={v} uid={u} enabled={can.has(u)} onOpen={open} />))}
              </div>
            </div>
          </div>
        ))}
      </div>
      <Tray v={v} picks={picks} onOpen={open} empty={verb === "Buang" ? "Kartu yang dibuang" : "Kartu yang dipilih"} />
      {!(max === 1 && pr.min === 1) && (
        <button type="button" disabled={!ok} className="h-12 shrink-0 rounded-2xl bg-[#F5C443] text-sm font-bold text-slate-950 disabled:opacity-40"
          onClick={() => resolve({ kind: "effectChoose", picks })}>
          {picks.length === 0 && pr.min === 0 ? "Lewati" : `${verb} ${picks.length} ${noun}`}
        </button>
      )}
      {createPortal(<DragOverlay dropAnimation={null}>{dragging && <Face v={v} uid={dragging} />}</DragOverlay>, document.body)}
    </DndContext>
  );
}

const isTool = (v: PlayerView, u: string) => { const d = v.cards[u] ? card(v.cards[u]) : null; return d?.category === "Trainer"; };

function pipType(v: PlayerView, u: string) {
  const d = v.cards[u] ? card(v.cards[u]) : null;
  return d && isEnergy(d) ? energyProvides(d)[0] : "Colorless";
}

/** Energy as its symbol, a Tool as its card in a circle. */
function Face({ v, uid }: { v: PlayerView; uid: string }) {
  return isTool(v, uid)
    ? <span className="pointer-events-none flex size-8 items-center justify-center overflow-hidden rounded-full"><CardFace cardKey={v.cards[uid] ?? null} width={32} /></span>
    // eslint-disable-next-line @next/next/no-img-element -- tiny static icon
    : <img src={energyIcon(pipType(v, uid))} alt="" className="size-8 rounded-full" draggable={false} />;
}

function Pip({ v, uid, enabled, onOpen }: { v: PlayerView; uid: string; enabled: boolean; onOpen: (u: string, from: Rect) => void }) {
  const { setNodeRef, attributes, listeners, isDragging } = useDraggable({ id: uid, disabled: !enabled });
  return (
    <button ref={setNodeRef} type="button" {...attributes} {...listeners} aria-disabled={undefined} onClick={(e) => onOpen(uid, rectOf(e.currentTarget))} data-pip={enabled ? "yes" : "no"}
      aria-label={`${v.cards[uid] ? card(v.cards[uid]).nameId : "Energi"}${enabled ? "" : " (tidak bisa dipilih)"}`}
      className={`relative size-8 touch-none rounded-full ${isDragging ? "opacity-30" : ""} ${enabled ? "cursor-grab shadow-[0_0_0_2px_#F5C443,0_2px_6px_rgba(0,0,0,.6)]" : "opacity-35"}`}>
      <Face v={v} uid={uid} />
      {v.energyUnits?.[uid] && <EnergyPlus big />}
    </button>
  );
}

function Tray({ v, picks, onOpen, empty }: { v: PlayerView; picks: string[]; onOpen: (u: string, from: Rect) => void; empty: string }) {
  const { setNodeRef, isOver } = useDroppable({ id: "discard" });
  return (
    <div ref={setNodeRef} data-pick-slots
      className={`flex min-h-16 flex-wrap items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed p-2 transition ${isOver ? "border-white bg-white/10" : "border-rose-400/60 bg-rose-950/30"}`}>
      {picks.length === 0 && <span className="text-xs text-rose-200/80">{empty}</span>}
      <AnimatePresence>
        {picks.map((u) => (
          <motion.div key={u} initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.4, opacity: 0 }}>
            <Pip v={v} uid={u} enabled onOpen={onOpen} />
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
