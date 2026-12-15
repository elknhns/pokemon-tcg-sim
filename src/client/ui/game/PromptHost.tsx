"use client";
/**
 * Every engine decision rendered from `Prompt.kind`, with no per-card modals:
 * a bottom sheet on phones, a centred modal on desktop. The board can still
 * be inspected underneath ("Lihat papan" hides the sheet for a moment).
 */
import { motion } from "motion/react";
import { useState } from "react";
import type { Action, PlayerView, Prompt } from "@/engine";
import { card } from "@/engine/catalog";
import { CardFace } from "./CardFace";
import { monData, topUid } from "./model";

export function PromptHost({ v, pr, act }: { v: PlayerView; pr: Prompt; act: (a: Action) => void }) {
  const [peek, setPeek] = useState(false);
  const resolve = (choice: Extract<Action, { type: "resolvePrompt" }>["choice"]) => act({ type: "resolvePrompt", promptId: pr.id, choice });

  if (peek) {
    return (
      <button type="button" onClick={() => setPeek(false)}
        className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-full bg-[#F5C443] px-5 py-3 text-sm font-bold text-slate-950 shadow-xl">
        Kembali ke pilihan
      </button>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 md:items-center" role="dialog" aria-modal="true" aria-label={title(pr)}>
      <motion.div initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }}
        className="flex max-h-[85vh] w-full flex-col gap-3 overflow-y-auto rounded-t-3xl bg-[#151B2E] p-5 text-slate-100 shadow-2xl md:max-w-xl md:rounded-3xl">
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-base font-bold">{title(pr)}</h2>
          <button type="button" className="shrink-0 text-xs text-slate-400 underline" onClick={() => setPeek(true)}>Lihat papan</button>
        </div>
        <Body v={v} pr={pr} resolve={resolve} />
      </motion.div>
    </div>
  );
}

function title(pr: Prompt) {
  switch (pr.kind) {
    case "chooseFirst": return "Kamu menang lempar koin! Mau jalan duluan atau kedua?";
    case "mulliganDraw": return "Lawan melakukan mulligan. Ambil kartu tambahan?";
    case "promote": return "Pilih Pokémon dari Bangku untuk maju ke Arena";
    default: return pr.label;
  }
}

const big = "h-12 flex-1 rounded-2xl text-sm font-bold";

function Body({ v, pr, resolve }: { v: PlayerView; pr: Prompt; resolve: (c: Extract<Action, { type: "resolvePrompt" }>["choice"]) => void }) {
  switch (pr.kind) {
    case "chooseFirst":
      return (
        <div className="flex gap-3">
          <button type="button" className={`${big} bg-[#F5C443] text-slate-950`} onClick={() => resolve({ kind: "chooseFirst", goFirst: true })}>Jalan duluan</button>
          <button type="button" className={`${big} border border-[#2A3350]`} onClick={() => resolve({ kind: "chooseFirst", goFirst: false })}>Jalan kedua</button>
        </div>
      );
    case "mulliganDraw":
    case "effectNumber": {
      const min = pr.kind === "effectNumber" ? pr.min : 0;
      return (
        <div className="flex flex-wrap gap-2">
          {Array.from({ length: pr.max - min + 1 }, (_, i) => min + i).map((n) => (
            <button key={n} type="button" className="h-12 min-w-12 rounded-2xl border border-[#2A3350] px-3 text-base font-bold hover:border-[#F5C443]"
              onClick={() => resolve(pr.kind === "mulliganDraw" ? { kind: "mulliganDraw", count: n } : { kind: "effectNumber", value: n })}>
              {n}
            </button>
          ))}
        </div>
      );
    }
    case "effectConfirm":
      return (
        <div className="flex gap-3">
          <button type="button" className={`${big} bg-[#F5C443] text-slate-950`} onClick={() => resolve({ kind: "effectConfirm", yes: true })}>Ya</button>
          <button type="button" className={`${big} border border-[#2A3350]`} onClick={() => resolve({ kind: "effectConfirm", yes: false })}>Tidak</button>
        </div>
      );
    case "promote": {
      const bench = v.players[v.you].bench;
      return (
        <div className="flex flex-wrap justify-center gap-3">
          {bench.map((m, i) => (
            <button key={m.id} type="button" className="flex flex-col items-center gap-1 rounded-xl p-1 hover:ring-2 hover:ring-[#F5C443]"
              onClick={() => resolve({ kind: "promote", benchIndex: i })}>
              <CardFace cardKey={v.cards[topUid(m)]} width={88} />
              <span className="text-xs">{monData(v, m).nameId}</span>
            </button>
          ))}
        </div>
      );
    }
    case "effectChoose":
      return <Choose v={v} pr={pr} resolve={resolve} />;
  }
}

/** Toggle min..max cards (or Pokémon); "Selesai" only once the count fits. */
function Choose({ v, pr, resolve }: {
  v: PlayerView; pr: Extract<Prompt, { kind: "effectChoose" }>;
  resolve: (c: Extract<Action, { type: "resolvePrompt" }>["choice"]) => void;
}) {
  const [picks, setPicks] = useState<string[]>([]);
  const ok = picks.length >= pr.min && picks.length <= pr.max;
  const face = (id: string): { key: string | null; name: string; foe?: boolean } => {
    if (pr.zone !== "pokemon") return { key: v.cards[id] ?? null, name: v.cards[id] ? card(v.cards[id]).nameId : "?" };
    for (const p of v.players) for (const m of [p.active, ...p.bench]) {
      if (m?.id === id) return { key: v.cards[topUid(m)], name: monData(v, m).nameId, foe: p !== v.players[v.you] };
    }
    return { key: null, name: "?" };
  };
  const toggle = (id: string) => setPicks((ps) => ps.includes(id) ? ps.filter((x) => x !== id) : pr.max === 1 ? [id] : ps.length < pr.max ? [...ps, id] : ps);
  return (
    <>
      <p className="text-xs text-slate-400">
        Pilih {pr.min === pr.max ? pr.min : `${pr.min}–${pr.max}`} · terpilih {picks.length}
      </p>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {pr.options.map((id) => {
          const f = face(id);
          const on = picks.includes(id);
          return (
            <button key={id} type="button" aria-pressed={on} onClick={() => toggle(id)}
              className={`flex flex-col items-center gap-1 rounded-xl p-1 transition ${on ? "bg-[#F5C443]/15 ring-2 ring-[#F5C443]" : "opacity-85 hover:opacity-100"}`}>
              <CardFace cardKey={f.key} width="100%" />
              <span className="line-clamp-2 text-[11px] leading-tight">{f.name}{f.foe ? " (lawan)" : ""}</span>
            </button>
          );
        })}
      </div>
      <button type="button" disabled={!ok} className={`${big} bg-[#F5C443] text-slate-950 disabled:opacity-40`}
        onClick={() => resolve({ kind: "effectChoose", picks })}>
        {picks.length === 0 && pr.min === 0 ? "Lewati" : "Selesai"}
      </button>
    </>
  );
}
