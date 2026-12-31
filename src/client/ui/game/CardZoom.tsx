"use client";
/**
 * One tap on any visible card → it grows out of its spot into a big, readable
 * card (the official Indonesian art carries the full rules text). Next to it:
 *   hand card       → what you can do with it right now (from `legal`)
 *   Pokémon in play → the attack / ability panel and its attached cards
 *   anything else   → just the card
 * While something is being chosen, also the button that picks it.
 * Backdrop tap, the close button or Esc closes it.
 */
import { nameOf } from "../card-text";
import { motion, useAnimate, useReducedMotion } from "motion/react";
import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import type { CardData } from "@/data/card-data";
import type { Action, InPlay, PlayerView } from "@/engine";
import { card, isFossil, isPokemon } from "@/engine/catalog";
import { toolsOf } from "@/engine/core";
import { CardFace } from "./CardFace";
import { DetailPanel } from "./DetailPanel";
import { monData, playsFor } from "./model";
import type { Rect, Zoom } from "./ui-store";

const STAGE: Record<string, string> = { Basic: "Pokémon Dasar", Stage1: "Pokémon Tahap 1", Stage2: "Pokémon Tahap 2" };
const TRAINER: Record<string, string> = { Item: "Barang", Supporter: "Supporter", Stadium: "Stadion", Tool: "Alat Pokémon" };

export function kindLabel(d: CardData): string {
  if (isPokemon(d)) return `${STAGE[d.stage]}${d.mega ? " · Mega ex" : d.suffix === "ex" ? " · ex" : ""}`;
  if (isFossil(d)) return "Trainer · Barang, dimainkan sebagai Pokémon Dasar";
  if (d.category === "Trainer") return `Trainer · ${TRAINER[d.trainerType]}${d.aceSpec ? " · ACE SPEC" : ""}`;
  return d.energyType === "Basic" ? "Energi Dasar" : "Energi Spesial";
}

/** Extra ways to play a hand card that the board decides (setup placement). */
export interface ZoomPlay { label: string; run: () => void; primary?: boolean }

export function CardZoom({ z, v, legal, act, setupPlays, choice, onClose }: {
  z: Zoom;
  v: PlayerView;
  legal: Action[];
  act: (a: Action) => void;
  /** During setup the board places Basics itself; these replace `legal` plays. */
  setupPlays?: ZoomPlay[];
  /** A Pokémon on the board that can be picked right now: how (GameScreen, which knows the picks so far). */
  choice?: ReactNode;
  onClose: () => void;
}) {
  const mon = z.kind === "mon" ? findMon(v, z.id) : null;
  const baseUid = z.kind === "mon" ? (mon ? mon.stack[mon.stack.length - 1] : null) : z.kind === "key" ? null : z.uid;
  // A Pokémon's attached cards can be swapped into the big view.
  const [shown, setShown] = useState<string | null>(null);
  const uid = shown ?? baseUid;
  const key = z.kind === "key" ? z.key : uid ? v.cards[uid] ?? null : null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (!key) return null;
  const d = card(key);
  // A two-card Stadium in play is read as one picture: both halves side by side.
  const pair = uid && v.stadiumHalf && (uid === v.stadium || uid === v.stadiumHalf) ? [v.stadium!, v.stadiumHalf] : null;

  let side: ReactNode;
  if (mon) {
    side = (
      <>
        <DetailPanel v={v} m={mon} legal={legal} act={act} />
        <Attached v={v} m={mon} shown={uid} onShow={(u) => setShown(u === baseUid ? null : u)} />
      </>
    );
  } else if (z.kind === "hand") {
    const off = v.handAbilitiesOff?.[z.uid];
    side = (
      <>
        {off && <p className="m-0 text-sm font-semibold text-amber-200">Ability-nya tidak akan berfungsi: dimatikan oleh {card(off).nameId}.</p>}
        <HandPlays v={v} uid={z.uid} legal={legal} act={act} setupPlays={setupPlays} />
      </>
    );
  }

  // Centred on the board, as far as the card and its panel (848px side by side) still fit.
  return (
    <div className="fixed inset-0 z-[70] flex overflow-y-auto overscroll-contain bg-[#060914]/80 p-4 pr-[calc(1rem+min(var(--side),max(0px,100vw-880px)))] backdrop-blur-[3px]"
      onClick={onClose} role="dialog" aria-modal="true" aria-label={d.nameId}>
      <div className="m-auto flex w-full max-w-4xl flex-col items-center gap-4 lg:flex-row lg:items-start lg:justify-center lg:gap-6"
        onClick={(e) => e.stopPropagation()}>
        <Grow from={z.from}>
          {pair ? (
            <span className="flex shadow-[0_24px_60px_rgba(0,0,0,.7)]">
              {pair.map((u) => <CardFace key={u} cardKey={v.cards[u] ?? null} big sizes="(min-width: 1024px) 320px, 46vw" width="min(320px, 46vw, calc((100dvh - 14rem) * 63 / 88))" />)}
            </span>
          ) : <CardFace key={key} cardKey={key} big sizes="(min-width: 1024px) 440px, 80vw"
            width="min(440px, 82vw, calc((100dvh - 14rem) * 63 / 88))" className="shadow-[0_24px_60px_rgba(0,0,0,.7)]" />}
        </Grow>
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.08, duration: 0.2 }}
          className="flex w-full max-w-sm shrink-0 flex-col gap-3 rounded-2xl bg-[#151B2E] p-4 text-[#EEF1F8] lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto">
          <div className="flex items-start justify-between gap-3">
            {!mon && (
              <div className="flex flex-col">
                <span className="text-base font-bold">{d.nameId}</span>
                <span className="text-xs text-slate-400">{kindLabel(d)}</span>
              </div>
            )}
            <button type="button" autoFocus onClick={onClose} aria-label="Tutup"
              className="ml-auto flex size-9 shrink-0 items-center justify-center rounded-full bg-white/5 text-slate-300 hover:bg-white/10">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          </div>
          {choice}
          {z.pick && (z.pick.run
            ? <button type="button" onClick={() => { onClose(); z.pick!.run!(); }} className="min-h-12 rounded-xl bg-[#F5C443] px-3 text-sm font-bold text-[#1A1404]">{z.pick.label}</button>
            : <p className="m-0 text-sm text-slate-400">{z.pick.label}</p>)}
          {side}
        </motion.div>
      </div>
    </div>
  );
}

/** FLIP: start at the tapped card's box, spring to the zoomed size. */
function Grow({ from, children }: { from?: Rect; children: ReactNode }) {
  const [scope, animate] = useAnimate<HTMLDivElement>();
  const reduce = useReducedMotion();
  useLayoutEffect(() => {
    const el = scope.current;
    if (!from || reduce) {
      animate(el, { opacity: [0, 1], scale: [0.94, 1] }, { duration: 0.16 });
      return;
    }
    const r = el.getBoundingClientRect();
    const dx = from.x + from.w / 2 - (r.x + r.width / 2);
    const dy = from.y + from.h / 2 - (r.y + r.height / 2);
    animate(el, { x: [dx, 0], y: [dy, 0], scale: [from.w / r.width, 1] }, { type: "spring", stiffness: 420, damping: 34 });
  }, [animate, from, reduce, scope]);
  return <div ref={scope} className="shrink-0 will-change-transform">{children}</div>;
}

function HandPlays({ v, uid, legal, act, setupPlays }: {
  v: PlayerView; uid: string; legal: Action[]; act: (a: Action) => void; setupPlays?: ZoomPlay[];
}) {
  const plays: ZoomPlay[] = setupPlays ?? playsFor(legal, uid).map(({ action: a, target }) => {
    if (target.kind === "bench") return { label: "Taruh di Bangku", run: () => act(a), primary: true };
    if (target.kind === "play") return { label: a.type === "useHandAbility" ? "Pakai Kemampuan (buang kartu ini)" : "Mainkan", run: () => act(a), primary: true };
    const m = findMon(v, target.id)!;
    const where = v.players[v.you].active?.id === m.id ? "Arena" : "Bangku";
    const verb = a.type === "evolve" ? "Evolusikan" : "Pasang ke";
    const via = a.type === "useAbility" ? ` · ${abilityName(v, a.pokemon, a.ability)}` : "";
    return { label: `${verb} ${monData(v, m).nameId} (${where})${via}`, run: () => act(a) };
  });
  const d = card(v.cards[uid]);
  const half = d.category === "Trainer" && d.half;
  if (!plays.length) {
    return (
      <p className="m-0 text-sm text-slate-400">
        Belum bisa dimainkan sekarang.{half && ` Ini belahan ${half === "left" ? "kiri" : "kanan"}: harus dimainkan bersama belahan ${half === "left" ? "kanan" : "kiri"}nya dari tangan.`}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      {plays.map((p) => (
        <button key={p.label} type="button" onClick={p.run}
          className={`min-h-11 rounded-xl px-3 text-left text-sm font-bold ${p.primary ? "bg-[#F5C443] text-[#1A1404]" : "border-[1.5px] border-[#F5C443]/70 hover:bg-[#F5C443]/10"}`}>
          {p.label}
        </button>
      ))}
    </div>
  );
}

/** Evolution stack, Energy and Tool under a Pokémon; tap one to see it big. */
function Attached({ v, m, shown, onShow }: { v: PlayerView; m: InPlay; shown: string | null; onShow: (uid: string) => void }) {
  const list = [...m.stack].reverse().concat(toolsOf(m), m.energy).filter((u) => v.cards[u]);
  if (list.length < 2) return null;
  return (
    <div className="flex flex-col gap-1.5 border-t border-[#2A3350] pt-2.5">
      <span className="text-[11px] text-slate-400">Kartu di Pokémon ini</span>
      <div className="flex flex-wrap gap-1.5">
        {list.map((u) => (
          <button key={u} type="button" onClick={() => onShow(u)} aria-label={card(v.cards[u]).nameId} aria-pressed={shown === u}
            className={`rounded-[6%] ${shown === u ? "ring-2 ring-[#F5C443]" : "opacity-80 hover:opacity-100"}`}>
            <CardFace cardKey={v.cards[u]} width={44} />
          </button>
        ))}
      </div>
    </div>
  );
}

const abilityName = (v: PlayerView, monId: string, i: number) => {
  const m = findMon(v, monId);
  return m ? nameOf(monData(v, m).abilities[i] ?? { name: "" }) : "";
};

export function findMon(v: PlayerView, id: string): InPlay | null {
  for (const p of v.players) for (const m of [p.active, ...p.bench]) if (m?.id === id) return m;
  return null;
}
