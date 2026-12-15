"use client";
/**
 * Opening-hand mulligans, shown to both players: the hand with no Basic
 * Pokémon is turned face up, goes back into the deck, the deck is shuffled
 * and a new hand is dealt (face down; the next mulligan flips it over, the
 * last one flies into its owner's hand). Later mulligans play faster. It
 * blocks the board while it runs; the game screen holds prompts until onDone.
 */
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { LogEntry } from "@/client/net/room-client";
import type { PlayerId, PlayerView } from "@/engine";
import { CardFace } from "./CardFace";
import { Riffle } from "./Riffle";

export interface MulliganBatch { at: number; list: { p: PlayerId; keys: string[]; n: number }[] }

export function mulliganBatch(log: LogEntry[], version: number): MulliganBatch | null {
  const list: MulliganBatch["list"] = [];
  for (const { e, v } of log) {
    if (v.version !== version || e.t !== "mulligan") continue;
    list.push({ p: e.player, keys: e.keys, n: list.filter((x) => x.p === e.player).length + 1 });
  }
  return list.length ? { at: version, list } : null;
}

type Phase = "show" | "gather" | "shuffle" | "deal" | "out";
interface Seg { m: number; phase: Phase; ms: number }

function timeline(b: MulliganBatch, reduce: boolean): Seg[] {
  if (reduce) return b.list.map((_, m) => ({ m, phase: "show", ms: 1300 }));
  return b.list.flatMap((x, m) => {
    const fast = x.n > 1;
    const last = b.list[m + 1]?.p !== x.p;
    return [
      { m, phase: "show", ms: fast ? 1100 : 1700 },
      { m, phase: "gather", ms: 450 },
      { m, phase: "shuffle", ms: 950 },
      { m, phase: "deal", ms: 550 },
      ...(last ? [{ m, phase: "out" as const, ms: 650 }] : []),
    ];
  });
}

export function MulliganHost({ batch, v, names, onDone }: { batch: MulliganBatch; v: PlayerView; names: [string, string]; onDone: () => void }) {
  const reduce = !!useReducedMotion();
  const segs = useMemo(() => timeline(batch, reduce), [batch, reduce]);
  const [i, setI] = useState(0);
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; });
  useEffect(() => {
    let at = 0;
    const t = segs.map((s, k) => { const id = setTimeout(() => setI(k), at); at += s.ms; return id; });
    t.push(setTimeout(() => done.current(), at));
    return () => t.forEach(clearTimeout);
  }, [segs]);

  const seg = segs[Math.min(i, segs.length - 1)];
  const mull = batch.list[seg.m];
  const who = mull.p === v.you ? "Kamu" : names[mull.p];
  const mid = (mull.keys.length - 1) / 2;
  const faceUp = seg.phase === "show";
  const title = seg.phase === "show" ? `${who} mulligan${mull.n > 1 ? ` (ke-${mull.n})` : ""}`
    : seg.phase === "deal" || seg.phase === "out" ? `${who} ambil ${mull.keys.length} kartu baru` : "Kembali ke deck · dikocok";
  const towardHand = mull.p === v.you ? "75vh" : "-75vh";

  const pos = (k: number) => {
    const fan = { x: `${-50 + (k - mid) * 72}%`, y: "0%", rotate: (k - mid) * 4, opacity: 1 };
    switch (seg.phase) {
      case "show": case "deal": return fan;
      case "gather": case "shuffle": return { x: "-50%", y: `${-k * 1.2}%`, rotate: 0, opacity: 1 };
      case "out": return { x: "-50%", y: towardHand, rotate: 0, opacity: 0 };
    }
  };

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}
      className="fixed inset-0 z-[66] flex bg-[#060914]/70 p-4" role="status" aria-live="polite" aria-label="Mulligan">
      <div className="m-auto flex w-full max-w-2xl flex-col items-center gap-5 text-center text-[#EEF1F8] [--mw:min(15vw,104px)]">
        <div className="flex flex-col items-center gap-1">
          <p className="m-0 font-[family-name:var(--font-dmg)] text-xl font-bold">{title}</p>
          <p className="m-0 h-5 text-sm text-[#A7B0C6]">{seg.phase === "show" ? "Tidak ada Pokémon Dasar di tangan" : ""}</p>
        </div>
        <div className="relative w-full" style={{ height: "calc(var(--mw) * 1.4 + 24px)", perspective: 900 }}>
          {mull.keys.map((key, k) => (
            <motion.div key={k} className="absolute top-3 left-1/2" style={{ width: "var(--mw)", transformStyle: "preserve-3d" }}
              initial={{ x: "-50%", y: "0%", rotate: 0, rotateY: 180, opacity: 1 }}
              animate={{ ...pos(k), rotateY: faceUp ? 0 : 180 }}
              transition={{ duration: seg.phase === "out" ? 0.5 : 0.4, delay: seg.phase === "out" || seg.phase === "deal" ? k * 0.04 : faceUp ? k * 0.05 : 0, ease: "easeInOut" }}>
              <CardFace cardKey={key} width="100%" style={{ backfaceVisibility: "hidden" }} className="shadow-[0_6px_18px_rgba(0,0,0,.5)]" />
              <CardFace cardKey={null} width="100%" style={{ position: "absolute", inset: 0, backfaceVisibility: "hidden", transform: "rotateY(180deg)" }} />
            </motion.div>
          ))}
          {seg.phase === "shuffle" && (
            <div className="absolute top-3 left-1/2 aspect-[63/88] -translate-x-1/2" style={{ width: "var(--mw)" }}>
              <Riffle delay={0} />
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}
