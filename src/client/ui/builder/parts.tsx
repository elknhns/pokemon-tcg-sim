"use client";
/** Pieces the deck pages share: card art, dialogs, buttons, a card's details. */
import Image from "next/image";
import { useEffect, useRef, type ReactNode } from "react";
import type { CardData } from "@/data/card-data";
import { COPY_LIMIT, coverOf, type DeckList } from "@/engine/deck";
import { checkDeck, type PackCard } from "@/engine/platform/cardpack";
import { nameOf, RulesText, textOf } from "../card-text";
import { energyIcon, TYPE_COLOR, TYPE_ID } from "../game/model";
import type { Pack } from "./pack";
import { deckCount } from "./saved-decks";

export const chip = (on: boolean) => `h-9 shrink-0 rounded-full px-3.5 text-[13px] font-semibold transition-colors ${on ? "bg-[#F5C443] text-[#1A1404]" : "bg-[#151B2E] text-[#A7B0C6] shadow-[0_0_0_1px_#2A3350] hover:text-[#EEF1F8]"}`;
export const BTN = "flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#151B2E] px-4 text-sm font-semibold text-[#EEF1F8] shadow-[0_0_0_1px_#2A3350] hover:shadow-[0_0_0_1px_#4A5577] disabled:opacity-40";
export const BTN_MAIN = "flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#F5C443] px-4 text-sm font-bold text-[#1A1404] hover:bg-[#FFD86E] disabled:bg-[#1B2440] disabled:text-[#7E88A3]";
export const FIELD = "h-11 min-w-0 rounded-xl bg-[#0F1526] px-3.5 text-[#EEF1F8] shadow-[0_0_0_1px_#2A3350] outline-none placeholder:text-[#7E88A3] focus:shadow-[0_0_0_2px_#F5C443]";

export const isMon = (index: Map<string, PackCard>) => (key: string) => index.get(key)?.data.category === "Pokemon";
/** The card a deck is shown by, or undefined for an empty deck. */
export const coverCard = (d: DeckList, index: Map<string, PackCard>) => { const k = coverOf(d, isMon(index)); return k ? index.get(k) : undefined; };

/** Whether a deck can be played, in a few words. */
export function deckStatus(d: DeckList, { pack, index }: Pack): { ok: boolean; text: string } {
  const n = deckCount(d);
  if (n < 60) return { ok: false, text: `Kurang ${60 - n}` };
  if (n > 60) return { ok: false, text: `Lebih ${n - 60}` };
  return checkDeck(pack, d, index).length ? { ok: false, text: "Belum legal" } : { ok: true, text: "Siap main" };
}

/** A sheet from the bottom on phones, a dialog in the middle elsewhere. Escape or a tap outside closes it. */
export function Dialog({ title, close, children, wide }: { title: string; close: () => void; children: ReactNode; wide?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const latest = useRef(close);
  useEffect(() => { latest.current = close; });
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && [...document.querySelectorAll("[role=dialog]")].at(-1) === box.current) latest.current(); }; // only the one on top
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("keydown", key); before?.focus?.(); };
  }, []);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 md:items-center" onClick={close}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal aria-label={title} onClick={(e) => e.stopPropagation()}
        className={`flex max-h-[90dvh] w-full flex-col gap-3 overflow-y-auto overscroll-contain rounded-t-2xl bg-[#151B2E] p-4 text-[#EEF1F8] outline-none md:rounded-2xl md:p-5 ${wide ? "max-w-3xl" : "max-w-lg"}`}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="m-0 font-[family-name:var(--font-dmg)] text-lg font-bold">{title}</h2>
          <button type="button" onClick={close} className="h-10 rounded-lg px-2 text-sm font-semibold text-[#F5C443]">Tutup</button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** A line at the bottom that says what just happened, with a way back. Gone after a few seconds. */
export function Toast({ text, undo, close }: { text: string; undo?: () => void; close: () => void }) {
  const latest = useRef(close);
  useEffect(() => { latest.current = close; });
  useEffect(() => { const t = setTimeout(() => latest.current(), 6000); return () => clearTimeout(t); }, [text]);
  return (
    <div role="status" className="fixed inset-x-4 bottom-20 z-40 mx-auto flex w-fit max-w-[calc(100%-2rem)] items-center gap-3 rounded-xl bg-[#EEF1F8] py-2 pr-2 pl-4 text-sm font-semibold text-[#0B1020] shadow-[0_8px_24px_rgba(0,0,0,.5)] md:bottom-6">
      <span className="truncate">{text}</span>
      {undo && <button type="button" onClick={() => { undo(); close(); }} className="h-9 shrink-0 rounded-lg bg-[#0B1020] px-3 text-[#F5C443]">Urungkan</button>}
    </div>
  );
}

/** `big`: the details; `tile`: a deck's main card; `pick`: a choice in the panel; `thumb`: a row in the list. The last three sit next to their name. */
export function Art({ c, big, tile, pick, thumb }: { c: PackCard; big?: boolean; tile?: boolean; pick?: boolean; thumb?: boolean }) {
  const d = c.data;
  if (c.art) {
    return <Image src={big || tile ? c.art.image : c.art.small} alt={thumb || pick || tile ? "" : d.nameId} width={big ? 367 : 245} height={big ? 512 : 342}
      sizes={big ? "(min-width: 768px) 300px, 70vw" : thumb ? "28px" : pick ? "60px" : tile ? "(min-width: 1024px) 190px, 40vw" : "(min-width: 1024px) 150px, 30vw"} className="h-auto w-full rounded-[4.5%] bg-[#1B2440]" />;
  }
  const color = d.category === "Pokemon" ? TYPE_COLOR[d.types[0]] : d.category === "Energy" ? TYPE_COLOR[d.provides ?? "Colorless"] : "#DCE3F2";
  return (
    <div className="flex aspect-[63/88] w-full items-end rounded-[6%] p-2 text-[12px] leading-tight font-bold text-slate-950" style={{ background: color }}>
      {d.nameId}
    </div>
  );
}

/** A card's text and how many copies the deck runs, with `add` to change that. */
export function Detail({ c, qty, full = false, add, close }: { c: PackCard; qty: number; full?: boolean; add?: (n: number) => void; close: () => void }) {
  const d = c.data;
  return (
    <Dialog title={d.nameId} close={close} wide>
      <div className="flex flex-col gap-4 md:flex-row">
        <div className="mx-auto w-[60%] shrink-0 md:w-[260px]"><Art c={c} big /></div>
        <div className="flex min-w-0 flex-1 flex-col gap-3 text-[14px]">
          <p className="m-0 text-xs text-[#A7B0C6]">{summary(d)} · {c.printing}</p>
          {c.status === "verified" && (
            <p className="m-0 rounded-lg bg-[#2A2410] p-2 text-[12px] text-[#F5C443]">Beta: efek kartu ini diterjemahkan otomatis dan lolos pemeriksaan mesin, tapi belum dibaca manusia.</p>
          )}
          {d.category === "Pokemon" && (
            <>
              {d.abilities.map((a) => (
                <div key={a.name}><b className="text-[#F87171]">Kemampuan · {nameOf(a)}</b><br /><RulesText text={textOf(a)} className="text-[#C9D0E0]" /></div>
              ))}
              {d.attacks.map((a) => (
                <div key={a.name}>
                  <div className="flex items-center gap-1">
                    {a.cost.map((t, i) => <Image key={i} src={energyIcon(t)} alt={TYPE_ID[t]} width={16} height={16} />)}
                    <b className="ml-1">{nameOf(a)}</b>
                    <span className="ml-auto font-[family-name:var(--font-dmg)] font-bold">{a.damage}</span>
                  </div>
                  {textOf(a) && <RulesText text={textOf(a)} className="text-[#C9D0E0]" />}
                </div>
              ))}
            </>
          )}
          {d.category !== "Pokemon" && textOf(d) && <RulesText text={textOf(d)} className="text-[#C9D0E0]" />}
          {!add ? <p className="m-0 mt-auto text-sm font-semibold text-[#A7B0C6]">{qty} kopi di deck ini</p> : <div className="mt-auto flex items-center gap-3">
            <button type="button" aria-label="Kurangi" onClick={() => add(-1)} disabled={!qty} className="size-11 rounded-xl bg-[#0F1526] text-xl font-bold disabled:opacity-40">−</button>
            <span className="w-8 text-center font-[family-name:var(--font-num)] text-2xl">{qty}</span>
            <button type="button" aria-label="Tambah" onClick={() => add(1)} disabled={full} className="size-11 rounded-xl bg-[#F5C443] text-xl font-bold text-[#1A1404] disabled:bg-[#1B2440] disabled:text-[#7E88A3]">+</button>
            {full && <span className="text-[12px] text-[#A7B0C6]">{limitText(c)}</span>}
          </div>}
        </div>
      </div>
    </Dialog>
  );
}

function summary(d: CardData): string {
  if (d.category === "Pokemon") {
    const stage = d.stage === "Basic" ? "Basic" : d.stage === "Stage1" ? "Stage 1" : "Stage 2";
    return `Pokémon ${stage}${d.suffix ? ` ${d.suffix}` : ""} · ${d.hp} HP · ${d.types.map((t) => TYPE_ID[t]).join("/")}`;
  }
  if (d.category === "Trainer") return `${d.trainerType}${d.aceSpec ? " · ACE SPEC" : ""}`;
  return d.energyType === "Basic" ? "Energi Dasar" : "Energi Spesial";
}

const isAce = (c: PackCard) => c.data.category === "Trainer" && !!c.data.aceSpec;
/** Short label on a tile that can't take more copies. */
export const limitBadge = (c: PackCard) => (isAce(c) ? "ACE SPEC maks 1" : `Maks ${COPY_LIMIT}`);
/** Why "add" is off, for the detail sheet and the tile tooltip. */
export const limitText = (c: PackCard) => isAce(c)
  ? "Deck hanya boleh berisi 1 kartu ACE SPEC."
  : `Sudah ${COPY_LIMIT} kopi "${c.data.nameId}" (semua versi dihitung bersama).`;
