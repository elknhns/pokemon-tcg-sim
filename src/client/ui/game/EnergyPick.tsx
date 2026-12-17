"use client";
/**
 * Choosing attached Energy (Mega Charizard X ex's discard, Ryuno Glide, …) or
 * Pokémon Tools (Tool Scrapper): every Pokémon holding a pickable card is shown with its pips, and
 * each pip is dragged off its Pokémon into the slot below (or tapped). The
 * slot shows what will go; tapping a pip in it puts it back.
 */
import { DndContext, PointerSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import type { Action, InPlay, PlayerView, Prompt } from "@/engine";
import { card, energyProvides, isEnergy } from "@/engine/catalog";
import { CardFace } from "./CardFace";
import { energyIcon, monData, topUid } from "./model";

type Resolve = (c: Extract<Action, { type: "resolvePrompt" }>["choice"]) => void;

export function EnergyPick({ v, pr, resolve }: { v: PlayerView; pr: Extract<Prompt, { kind: "effectChoose" }>; resolve: Resolve }) {
  const [picks, setPicks] = useState<string[]>([]);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 100, tolerance: 6 } }),
  );
  const can = new Set(pr.options);
  const attached = (m: InPlay) => [...(m.tool ? [m.tool] : []), ...m.energy];
  const mons = v.players.flatMap((pl, p) => [pl.active, ...pl.bench].filter((m): m is InPlay => !!m && attached(m).some((u) => can.has(u))).map((m) => ({ m, foe: p !== v.you })));
  const noun = pr.options.every((u) => isTool(v, u)) ? "Alat" : pr.options.some((u) => isTool(v, u)) ? "kartu" : "Energi";
  const ok = picks.length >= pr.min && picks.length <= pr.max;
  const take = (u: string) => setPicks((ps) => (ps.includes(u) ? ps : ps.length < pr.max ? [...ps, u] : pr.max === 1 ? [u] : ps));
  const putBack = (u: string) => setPicks((ps) => ps.filter((x) => x !== u));
  const onDragEnd = (e: DragEndEvent) => {
    const u = String(e.active.id);
    if (e.over?.id === "discard") take(u);
    else putBack(u);
  };

  return (
    <DndContext sensors={sensors} onDragEnd={onDragEnd}>
      <p className="text-xs text-slate-400">
        Seret {noun} dari Pokémon ke kotak di bawah (atau ketuk). {pr.min === pr.max ? `Pilih ${pr.min}` : `Pilih ${pr.min}–${pr.max === 99 ? "berapa saja" : pr.max}`} · terpilih {picks.length}
      </p>
      <div className="flex flex-col gap-2">
        {mons.map(({ m, foe }) => (
          <div key={m.id} className="flex items-center gap-3 rounded-2xl bg-[#0B1020]/50 p-2">
            <CardFace cardKey={v.cards[topUid(m)] ?? null} width={56} />
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <span className="truncate text-sm font-semibold">{monData(v, m).nameId}{foe ? " (lawan)" : ""}{m === v.players[foe ? 1 - v.you : v.you].active ? " · Arena" : " · Bangku"}</span>
              <div className="flex flex-wrap gap-1.5">
                {attached(m).filter((u) => can.has(u) || !isTool(v, u)).map((u) => (picks.includes(u) ? <span key={u} className="size-8 rounded-full border border-dashed border-slate-500/60" />
                  : <Pip key={u} v={v} uid={u} enabled={can.has(u)} onTap={() => take(u)} />))}
              </div>
            </div>
          </div>
        ))}
      </div>
      <Tray v={v} picks={picks} onTap={putBack} />
      <button type="button" disabled={!ok} className="h-12 flex-1 rounded-2xl bg-[#F5C443] text-sm font-bold text-slate-950 disabled:opacity-40"
        onClick={() => resolve({ kind: "effectChoose", picks })}>
        {picks.length === 0 && pr.min === 0 ? "Lewati" : `Buang ${picks.length} ${noun}`}
      </button>
    </DndContext>
  );
}

const isTool = (v: PlayerView, u: string) => { const d = v.cards[u] ? card(v.cards[u]) : null; return d?.category === "Trainer"; };

function pipType(v: PlayerView, u: string) {
  const d = v.cards[u] ? card(v.cards[u]) : null;
  return d && isEnergy(d) ? energyProvides(d)[0] : "Colorless";
}

function Pip({ v, uid, enabled, onTap }: { v: PlayerView; uid: string; enabled: boolean; onTap: () => void }) {
  const { setNodeRef, attributes, listeners, transform, isDragging } = useDraggable({ id: uid, disabled: !enabled });
  const t = pipType(v, uid);
  return (
    <button ref={setNodeRef} type="button" {...attributes} {...listeners} disabled={!enabled} onClick={onTap}
      aria-label={`${v.cards[uid] ? card(v.cards[uid]).nameId : "Energi"}${enabled ? "" : " (tidak bisa dipilih)"}`}
      className={`relative size-8 touch-none rounded-full ${enabled ? "cursor-grab shadow-[0_0_0_2px_#F5C443,0_2px_6px_rgba(0,0,0,.6)]" : "opacity-35"}`}
      style={{ transform: transform ? `translate(${transform.x}px,${transform.y}px)` : undefined, zIndex: isDragging ? 50 : undefined }}>
      {isTool(v, uid)
        ? <span className="pointer-events-none flex size-full items-center justify-center overflow-hidden rounded-full"><CardFace cardKey={v.cards[uid] ?? null} width={32} /></span>
        // eslint-disable-next-line @next/next/no-img-element -- tiny static icon
        : <img src={energyIcon(t)} alt="" className="size-full rounded-full" draggable={false} />}
    </button>
  );
}

function Tray({ v, picks, onTap }: { v: PlayerView; picks: string[]; onTap: (u: string) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: "discard" });
  return (
    <div ref={setNodeRef}
      className={`flex min-h-16 flex-wrap items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed p-2 transition ${isOver ? "border-white bg-white/10" : "border-rose-400/60 bg-rose-950/30"}`}>
      {picks.length === 0 && <span className="text-xs text-rose-200/80">Kartu yang dibuang</span>}
      <AnimatePresence>
        {picks.map((u) => (
          <motion.button key={u} type="button" onClick={() => onTap(u)} aria-label="Kembalikan Energi"
            initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.4, opacity: 0 }}
            className="size-8 rounded-full shadow-[0_2px_6px_rgba(0,0,0,.6)]">
            {isTool(v, u)
              ? <span className="pointer-events-none flex size-full items-center justify-center overflow-hidden rounded-full"><CardFace cardKey={v.cards[u] ?? null} width={32} /></span>
              // eslint-disable-next-line @next/next/no-img-element -- tiny static icon
              : <img src={energyIcon(pipType(v, u))} alt="" className="size-full rounded-full" />}
          </motion.button>
        ))}
      </AnimatePresence>
    </div>
  );
}
