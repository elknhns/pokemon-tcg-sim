"use client";
/**
 * One deck: pick its 60 cards from the card pack, checked against the same rules the room uses, and choose how it
 * looks. Every change is kept as a draft in this browser until it's saved, so leaving the page loses nothing.
 * Only playable cards are in the pack; "Beta" marks the ones only automatic checks have passed, not a human.
 */
import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import type { EnergyType } from "@/data/card-data";
import { copiesLeft, coverOf, DECK_NAME_MAX, DECK_SIZE, lookFor, type DeckList } from "@/engine/deck";
import { checkDeck, type PackCard } from "@/engine/platform/cardpack";
import { energyIcon, TYPE_ID } from "../game/model";
import { Loading } from "../Loading";
import { CoinFace } from "../lobby/CoinFace";
import { COIN_CHOICES, coinConfig } from "../lobby/coins";
import { BackPick } from "./BackPick";
import { CATEGORY_LABEL, deckStats, sortedEntries } from "./deck-text";
import { cleanName, EMPTY_EDIT, sameList, step, toEdit, toList, undo, type Edit, type Edits } from "./edits";
import { filterCount, matches, NO_FILTERS, type Filters } from "./filters";
import { drawHand, isStarter, mulliganChance } from "./hand";
import { listHref, tryHref } from "./links";
import { usePack, type Pack } from "./pack";
import { Art, BTN, BTN_MAIN, chip, deckStatus, Detail, Dialog, FIELD, isMon, limitBadge, limitText, Toast } from "./parts";
import { deckCount, deckDrafts, saveDeck, savedDecks, setDraft } from "./saved-decks";
import { ShareDeck } from "./ShareDeck";

type Show = "all" | "Pokemon" | "Trainer" | "Energy" | "deck";
const SHOW: { id: Show; label: string }[] = [
  { id: "all", label: "Semua" }, { id: "Pokemon", label: "Pokémon" }, { id: "Trainer", label: "Trainer" }, { id: "Energy", label: "Energi" }, { id: "deck", label: "Di deck ini" },
];
const TYPES: EnergyType[] = ["Grass", "Fire", "Water", "Lightning", "Psychic", "Fighting", "Darkness", "Metal", "Dragon", "Colorless"];
const STAGES = [["Basic", "Basic"], ["Stage1", "Stage 1"], ["Stage2", "Stage 2"]] as const;
const TRAINERS = [["Item", "Item"], ["Supporter", "Supporter"], ["Tool", "Tool"], ["Stadium", "Stadium"]] as const;
const PAGE = 90;

export function DeckEditorPage({ id, back }: { id: string; back: string }) {
  const p = usePack();
  if (!p) return <Loading text="Memuat kartu…" />;
  return <Editor p={p} id={id} back={back} />;
}

function Editor({ p, id, back }: { p: Pack; id: string; back: string }) {
  const { pack, index } = p;
  const decks = useSyncExternalStore(savedDecks.subscribe, savedDecks.get, savedDecks.getServer);
  const saved = decks.find((d) => d.id === id);
  const base = useMemo(() => (saved ? toEdit(saved, index) : EMPTY_EDIT), [saved, index]);
  const [edits, setEdits] = useState<Edits>(() => {
    const draft = deckDrafts.get()[id];
    return { past: [], now: draft ? toEdit(draft, index) : base };
  });
  const { now } = edits;
  const list = useMemo(() => toList(now), [now]);
  const dirty = !sameList(list, toList(base));
  useEffect(() => { setDraft(id, dirty ? list : null); }, [id, dirty, list]);

  const [show, setShow] = useState<Show>("all");
  // The cards "Di deck ini" opened with stay while it's open: one taken out doesn't make the next slide under the finger.
  const [kept, setKept] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [filtering, setFiltering] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [detail, setDetail] = useState<PackCard | null>(null);
  const [sheet, setSheet] = useState(false);
  const [menu, setMenu] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [hand, setHand] = useState<PackCard[] | null>(null);
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return pack.cards.filter((c) => {
      const d = c.data;
      if (show === "deck" ? !kept.has(d.key) && !now.qty[d.key] : show !== "all" && d.category !== show) return false;
      if (filters.noBeta && c.status === "verified") return false;
      return matches(d, filters) && (!q || d.nameEn.toLowerCase().includes(q) || d.nameId.toLowerCase().includes(q));
    });
  }, [pack, query, show, kept, filters, now.qty]);

  const total = deckCount(list);
  const status = deckStatus(list, p);
  const problems = total >= DECK_SIZE ? checkDeck(pack, list, index) : [];

  /** Any change; it can be undone, and it ends a message that offers to undo the one before. */
  const change = (f: (e: Edit) => Edit, tag?: string) => { setEdits((e) => step(e, f(e.now), tag)); setToast(null); };
  const back1 = () => { setEdits(undo); setToast(null); };
  // The copy rules (4 per name across printings, 1 ACE SPEC, basic Energy free), checked as you add.
  const left = (c: PackCard, qty = now.qty) => copiesLeft(Object.entries(qty).flatMap(([k, n]) => { const d = index.get(k)?.data; return d && n > 0 ? [{ card: d, qty: n }] : []; }), c.data);
  const add = (c: PackCard, n: number) => change((e) => {
    const key = c.data.key, had = e.qty[key] ?? 0;
    return n > 0 ? (left(c, e.qty) < n ? e : { ...e, qty: { ...e.qty, [key]: had + n } }) : had ? { ...e, qty: { ...e.qty, [key]: Math.max(0, had + n) } } : e;
  });
  const reset = () => { change((e) => ({ name: e.name, qty: {}, ...(e.coin ? { coin: e.coin } : {}), ...(e.back ? { back: e.back } : {}) })); setToast({ text: "Semua kartu dikeluarkan", undo: back1 }); };
  const revert = () => { change(() => base); setToast({ text: "Kembali ke versi tersimpan", undo: back1 }); };
  const save = () => {
    const name = cleanName(now.name);
    saveDeck({ ...list, name, id });
    setEdits((e) => ({ ...e, now: { ...e.now, name }, tag: undefined }));
    setToast({ text: `"${name}" disimpan` });
  };
  const pick = (s: Show) => { setShow(s); setLimit(PAGE); if (s === "deck") setKept(new Set(list.cards.map((c) => c.key))); };

  // Cmd/Ctrl+Z, except while typing (the field has its own).
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "z" || !(e.metaKey || e.ctrlKey) || e.shiftKey || (e.target as HTMLElement).closest?.("input, textarea")) return;
      e.preventDefault();
      setEdits(undo);
      setToast(null);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  const panel = <Panel p={p} tryOut={tryHref(id, back)} share={() => setSharing(true)} list={list} status={status} problems={problems} left={left} add={add} open={setDetail}
    look={(x) => change((e) => ({ ...e, ...x }))} draw={() => setHand(drawHand(list, index))} />;
  const nf = filterCount(filters);
  const item = (label: string, act: () => void, off: boolean, extra = "") => (
    <button type="button" role="menuitem" disabled={off} onClick={() => { setMenu(false); act(); }} className={`h-11 w-full rounded-lg px-3 text-left text-sm font-semibold hover:bg-white/5 disabled:opacity-40 ${extra}`}>{label}</button>
  );

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[1300px] flex-col gap-3 px-4 pt-3 pb-24 text-[#EEF1F8] md:px-8 md:pb-8">
      <header className="flex min-h-11 items-center gap-0.5 md:gap-2">
        <Link href={listHref(back)} aria-label="Kembali ke daftar deck" className="-ml-2 flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-white/5">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden><path d="M15 5l-7 7 7 7" /></svg>
        </Link>
        <label className="flex min-w-0 flex-1 items-center gap-1.5">
          <input value={now.name} maxLength={DECK_NAME_MAX} aria-label="Nama deck" onChange={(e) => { const name = e.target.value; change((x) => ({ ...x, name }), "name"); }}
            className="h-10 min-w-0 max-w-full rounded-lg bg-transparent px-1.5 font-[family-name:var(--font-dmg)] text-base font-bold text-ellipsis outline-none [field-sizing:content] hover:bg-white/5 focus:bg-[#0F1526] focus:shadow-[0_0_0_2px_#F5C443] md:text-xl" />
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#A7B0C6" strokeWidth="2" strokeLinejoin="round" className="shrink-0" aria-hidden><path d="M4 20l1-5L16 4l4 4L9 19z" /></svg>
        </label>
        <span className="shrink-0 text-[13px] text-[#A7B0C6] max-lg:hidden" role="status">{dirty ? "Tersimpan otomatis sebagai draf" : saved ? "Tersimpan" : ""}</span>
        <button type="button" onClick={back1} disabled={!edits.past.length} aria-label="Urungkan" className={`${BTN} max-md:w-11 max-md:bg-transparent max-md:px-0 max-md:shadow-none`}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3" /></svg>
          <span className="max-md:hidden">Urungkan</span>
        </button>
        <button type="button" onClick={reset} disabled={!total} className={`${BTN} text-[#F87171] max-md:hidden`}>Reset dari nol</button>
        <div className={`relative shrink-0 ${saved && dirty ? "" : "md:hidden"}`}>
          <button type="button" aria-label="Menu lain" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)} className="flex size-11 items-center justify-center rounded-full text-xl text-[#A7B0C6] hover:bg-white/5">⋯</button>
          {menu && (
            <>
              <div className="fixed inset-0 z-20" onClick={() => setMenu(false)} />
              <div role="menu" className="absolute top-full right-0 z-30 w-60 rounded-xl bg-[#1B2440] p-1 shadow-[0_0_0_1px_#2A3350,0_12px_30px_rgba(0,0,0,.6)]">
                {item("Reset dari nol", reset, !total, "text-[#F87171] md:hidden")}
                {item("Kembali ke versi tersimpan", revert, !saved || !dirty)}
              </div>
            </>
          )}
        </div>
        <button type="button" onClick={save} disabled={!dirty} className={`${BTN_MAIN} max-md:px-3`}>Simpan</button>
      </header>

      <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_340px]">
        <section className="flex min-w-0 flex-col gap-3" aria-label="Pilih kartu">
          <div className="flex gap-2">
            <input type="search" value={query} onChange={(e) => { setQuery(e.target.value); setLimit(PAGE); }} placeholder="Cari nama kartu…" aria-label="Cari nama kartu" className={`${FIELD} flex-1`} />
            <button type="button" aria-expanded={filtering} onClick={() => setFiltering(!filtering)} className={`${BTN} ${nf ? "text-[#F5C443]" : ""}`}>Filter{nf ? ` (${nf})` : ""}</button>
          </div>
          {filtering && <FilterPanel f={filters} set={(f) => { setFilters(f); setLimit(PAGE); }} beta={pack.cards.some((c) => c.status === "verified")} />}
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 py-0.5 [scrollbar-width:none] md:mx-0 md:px-0.5" role="group" aria-label="Jenis kartu">
            {SHOW.map((s) => <button key={s.id} type="button" aria-pressed={show === s.id} onClick={() => pick(s.id)} className={chip(show === s.id)}>{s.label}</button>)}
          </div>
          {shown.length > 0 ? (
            <ul className="m-0 grid list-none grid-cols-3 gap-2.5 p-0 sm:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
              {shown.slice(0, limit).map((c) => <Tile key={c.data.key} c={c} qty={now.qty[c.data.key] ?? 0} full={!left(c)} add={(n) => add(c, n)} open={() => setDetail(c)} />)}
            </ul>
          ) : (
            <div className="flex flex-col items-center gap-3 py-16 text-sm text-[#A7B0C6]">
              <p className="m-0">{show === "deck" && !total ? "Deck ini masih kosong." : "Tidak ada kartu yang cocok."}</p>
              {(nf > 0 || query || (show === "deck" && !total)) && (
                <button type="button" onClick={() => { setFilters(NO_FILTERS); setQuery(""); pick("all"); }} className={BTN}>Tampilkan semua kartu</button>
              )}
            </div>
          )}
          {shown.length > limit && (
            <button type="button" onClick={() => setLimit((n) => n + PAGE)} className={`${BTN} mx-auto`}>Tampilkan lebih banyak ({shown.length - limit})</button>
          )}
        </section>
        <aside aria-label="Isi deck" className="flex flex-col gap-3 rounded-2xl bg-[#151B2E] p-4 shadow-[0_0_0_1px_#2A3350] max-md:hidden md:sticky md:top-4 md:max-h-[calc(100dvh-2rem)] md:self-start">{panel}</aside>
      </div>

      {/* Phones: the deck lives in a sheet behind a bar at the bottom. */}
      <button type="button" onClick={() => setSheet(true)}
        className="fixed inset-x-4 bottom-4 z-10 flex h-12 items-center justify-between rounded-xl bg-[#F5C443] px-4 font-bold text-[#1A1404] shadow-[0_8px_24px_rgba(0,0,0,.5)] md:hidden">
        <span>Lihat deck</span><span>{total}/{DECK_SIZE}</span>
      </button>
      {sheet && <Dialog title="Isi deck" close={() => setSheet(false)}>{panel}</Dialog>}
      {hand && <Hand hand={hand} again={() => setHand(drawHand(list, index))} close={() => setHand(null)} />}
      {detail && <Detail c={detail} qty={now.qty[detail.data.key] ?? 0} full={!left(detail)} add={(n) => add(detail, n)} close={() => setDetail(null)} />}
      {sharing && <ShareDeck list={{ ...list, name: cleanName(now.name) }} close={() => setSharing(false)} />}
      {toast && <Toast {...toast} close={() => setToast(null)} />}
    </main>
  );
}

/** A card to pick: its art opens the details, the bar on it changes how many copies the deck runs. */
function Tile({ c, qty, full, add, open }: { c: PackCard; qty: number; full: boolean; add: (n: number) => void; open: () => void }) {
  const name = c.data.nameId;
  return (
    <li className="relative min-w-0">
      <button type="button" onClick={open} aria-label={`Detail ${name}`} className="block w-full rounded-[4.5%] outline-none focus-visible:ring-2 focus-visible:ring-[#F5C443]">
        <span className={`block ${full && !qty ? "opacity-45" : ""}`}><Art c={c} /></span>
      </button>
      {c.status === "verified" && <span className="pointer-events-none absolute top-1 left-1 rounded bg-[#0B1020]/85 px-1.5 py-0.5 text-[11px] font-bold text-[#F5C443]">Beta</span>}
      {full && !qty ? (
        <span title={limitText(c)} className="pointer-events-none absolute inset-x-0 bottom-[4%] mx-auto w-fit rounded-md bg-[#0B1020]/90 px-2 py-1.5 text-[11px] font-bold">{limitBadge(c)}</span>
      ) : (
        <div className={`absolute right-[4%] bottom-[3%] flex h-10 items-stretch overflow-hidden rounded-xl bg-[#0B1020]/95 text-xl font-bold shadow-[0_2px_8px_rgba(0,0,0,.6)] ${qty ? "left-[4%]" : "w-10"}`}>
          {qty > 0 && <button type="button" onClick={() => add(-1)} aria-label={`Kurangi ${name}`} className="min-w-0 flex-1 bg-[#2A3760] active:bg-[#3A4A7C]">−</button>}
          {qty > 0 && <span className="flex min-w-0 flex-1 items-center justify-center font-[family-name:var(--font-num)]" aria-label={`${qty} kopi`}>{qty}</span>}
          <button type="button" onClick={() => add(1)} disabled={full} aria-label={`Tambah ${name}`} title={full ? limitText(c) : undefined}
            className={`min-w-0 flex-1 ${qty ? "bg-[#F5C443] text-[#1A1404] active:bg-[#FFD86E] disabled:bg-[#1B2440] disabled:text-[#59637F]" : "text-[#EEF1F8] hover:bg-[#1B2440]"}`}>+</button>
        </div>
      )}
    </li>
  );
}

function FilterPanel({ f, set, beta }: { f: Filters; set: (f: Filters) => void; beta: boolean }) {
  const flip = <T,>(all: T[], x: T) => (all.includes(x) ? all.filter((y) => y !== x) : [...all, x]);
  const group = (label: string, body: ReactNode) => (
    <div className="flex flex-col gap-2" role="group" aria-label={label}><span className="text-[13px] font-semibold text-[#A7B0C6]">{label}</span><div className="flex flex-wrap gap-2">{body}</div></div>
  );
  return (
    <div className="flex flex-col gap-4 rounded-2xl bg-[#0F1526] p-4 shadow-[0_0_0_1px_#2A3350]">
      {group("Tipe", TYPES.map((t) => {
        const on = f.types.includes(t);
        return (
          <button key={t} type="button" aria-pressed={on} aria-label={TYPE_ID[t]} title={TYPE_ID[t]} onClick={() => set({ ...f, types: flip(f.types, t) })}
            className={`flex size-10 items-center justify-center rounded-full ${on ? "bg-[#F5C443]" : f.types.length ? "opacity-50" : ""}`}><Image src={energyIcon(t)} alt="" width={28} height={28} /></button>
        );
      }))}
      {group("Tahap evolusi", STAGES.map(([k, label]) => <button key={k} type="button" aria-pressed={f.stages.includes(k)} onClick={() => set({ ...f, stages: flip(f.stages, k) })} className={chip(f.stages.includes(k))}>{label}</button>))}
      {group("Jenis Trainer", TRAINERS.map(([k, label]) => <button key={k} type="button" aria-pressed={f.trainers.includes(k)} onClick={() => set({ ...f, trainers: flip(f.trainers, k) })} className={chip(f.trainers.includes(k))}>{label}</button>))}
      <div className="flex flex-wrap items-center gap-2">
        {beta && <button type="button" aria-pressed={f.noBeta} onClick={() => set({ ...f, noBeta: !f.noBeta })} className={chip(f.noBeta)}>Tanpa kartu Beta</button>}
        {filterCount(f) > 0 && <button type="button" onClick={() => set(NO_FILTERS)} className="h-9 px-2 text-[13px] font-semibold text-[#F5C443]">Hapus filter</button>}
      </div>
    </div>
  );
}

// ------------------------------------------------------------ the deck

type LookChange = Pick<Edit, "cover" | "coin" | "back">;
type Tab = "cards" | "stats" | "look";
const TABS: { id: Tab; label: string }[] = [{ id: "cards", label: "Kartu" }, { id: "stats", label: "Analisis" }, { id: "look", label: "Tampilan" }];

/** The deck itself: what's in it, how it adds up, how it looks. */
function Panel({ p, tryOut, share, list, status, problems, left, add, open, look, draw }: {
  p: Pack; tryOut: string; share: () => void; list: DeckList; status: { ok: boolean; text: string }; problems: string[];
  left: (c: PackCard) => number; add: (c: PackCard, n: number) => void; open: (c: PackCard) => void;
  look: (x: LookChange) => void; draw: () => void;
}) {
  const [tab, setTab] = useState<Tab>("cards");
  const total = deckCount(list);
  return (
    <>
      <p className="m-0 flex items-baseline gap-2.5" role="status">
        <span className={`font-[family-name:var(--font-num)] text-3xl ${status.ok ? "text-[#4ADE80]" : ""}`}>{total}/{DECK_SIZE}</span>
        <span className={`text-sm font-semibold ${status.ok ? "text-[#4ADE80]" : "text-[#F59E0B]"}`}>{status.text}</span>
      </p>
      {problems.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-1 rounded-lg bg-[#2A1E0C] p-2.5 text-[13px] text-[#F59E0B]">{problems.slice(0, 4).map((x) => <li key={x}>{x}</li>)}</ul>
      )}
      {/* The draft is what's played, so changes can be tried before they're saved. */}
      {status.ok && (
        <div className="flex gap-2">
          <Link href={tryOut} className={`${BTN} flex-1 px-2`}>Coba lawan komputer</Link>
          <button type="button" onClick={share} className={BTN}>Bagikan</button>
        </div>
      )}
      <div className="flex gap-2" role="group" aria-label="Bagian deck">
        {TABS.map((t) => <button key={t.id} type="button" aria-pressed={tab === t.id} onClick={() => setTab(t.id)} className={chip(tab === t.id)}>{t.label}</button>)}
      </div>
      <div className="-mx-1 flex min-h-0 flex-col gap-4 px-1 pb-1 md:overflow-y-auto">
        {!total ? <p className="m-0 py-6 text-sm text-[#A7B0C6]">Belum ada kartu. Tekan + di sebuah kartu untuk memasukkannya.</p>
          : tab === "cards" ? <Cards list={list} index={p.index} left={left} add={add} open={open} />
            : tab === "stats" ? <Stats list={list} index={p.index} draw={draw} />
              : <Look list={list} index={p.index} set={look} />}
      </div>
    </>
  );
}

function Cards({ list, index, left, add, open }: { list: DeckList; index: Map<string, PackCard>; left: (c: PackCard) => number; add: (c: PackCard, n: number) => void; open: (c: PackCard) => void }) {
  const entries = sortedEntries(list, index);
  return (["Pokemon", "Trainer", "Energy"] as const).map((cat) => {
    const group = entries.filter((e) => e.c.data.category === cat);
    if (!group.length) return null;
    return (
      <section key={cat} className="flex flex-col gap-1">
        <h3 className="m-0 flex justify-between text-[13px] font-bold text-[#A7B0C6]"><span>{CATEGORY_LABEL[cat]}</span><span>{group.reduce((n, e) => n + e.qty, 0)}</span></h3>
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {group.map(({ key, qty, c }) => (
            <li key={key} className="flex items-center gap-1.5 text-[14px]">
              <button type="button" onClick={() => open(c)} className="flex min-w-0 flex-1 items-center gap-2 text-left hover:text-[#F5C443]">
                <span className="w-7 shrink-0"><Art c={c} thumb /></span><span className="truncate">{c.data.nameId}</span>
              </button>
              <button type="button" aria-label={`Kurangi ${c.data.nameId}`} onClick={() => add(c, -1)} className="size-9 rounded-lg bg-[#0F1526] font-bold hover:bg-[#1B2440] md:size-8">−</button>
              <span className="w-6 text-center font-[family-name:var(--font-num)] text-base">{qty}</span>
              <button type="button" aria-label={`Tambah ${c.data.nameId}`} onClick={() => add(c, 1)} disabled={!left(c)} className="size-9 rounded-lg bg-[#0F1526] font-bold hover:bg-[#1B2440] disabled:opacity-30 md:size-8">+</button>
            </li>
          ))}
        </ul>
      </section>
    );
  });
}

/** What the deck is made of, and how it opens. */
function Stats({ list, index, draw }: { list: DeckList; index: Map<string, PackCard>; draw: () => void }) {
  const s = deckStats(list, index);
  const total = deckCount(list);
  const group = (title: string, n: number, rows: [string, number][]) => n > 0 && (
    <section className="flex flex-col gap-1">
      <h3 className="m-0 flex justify-between text-[14px] font-bold"><span>{title}</span><span>{n}</span></h3>
      {rows.filter(([, k]) => k).map(([label, k]) => <p key={label} className="m-0 flex justify-between text-[13px] text-[#A7B0C6]"><span>{label}</span><span>{k}</span></p>)}
    </section>
  );
  return (
    <>
      <section className="flex flex-col gap-2 rounded-xl bg-[#0F1526] p-3">
        <h3 className="m-0 flex items-baseline justify-between text-[14px] font-bold"><span>Peluang mulligan</span><span className="font-[family-name:var(--font-num)] text-2xl">{Math.round(mulliganChance(total, s.basic) * 100)}%</span></h3>
        <p className="m-0 text-[13px] text-[#A7B0C6]">Peluang 7 kartu pertama tanpa Pokémon Basic, sehingga harus dikocok ulang.</p>
        <button type="button" onClick={draw} className={BTN}>Coba tangan awal</button>
      </section>
      {group("Pokémon", s.pokemon, [["Basic", s.basic], ["Stage 1", s.stage1], ["Stage 2", s.stage2]])}
      {group("Trainer", s.trainer, [["Supporter", s.supporter], ["Item", s.item], ["Tool", s.tool], ["Stadium", s.stadium]])}
      {group("Energi", s.energy, s.energyTypes.map(([t, n]) => [t === "special" ? "Spesial" : TYPE_ID[t], n]))}
    </>
  );
}

/** Seven cards from the shuffled deck, as a game would open. */
function Hand({ hand, again, close }: { hand: PackCard[]; again: () => void; close: () => void }) {
  const ok = hand.some(isStarter);
  return (
    <Dialog title="Tangan awal" close={close} wide>
      <p role="status" className={`m-0 text-sm font-semibold ${ok ? "text-[#4ADE80]" : "text-[#F59E0B]"}`}>{ok ? "Bisa mulai: ada Pokémon Basic." : "Mulligan: tidak ada Pokémon Basic."}</p>
      <div className="grid grid-cols-4 gap-2 md:grid-cols-7">{hand.map((c, i) => <Art key={i} c={c} />)}</div>
      <button type="button" onClick={again} className={BTN_MAIN}>Kocok lagi</button>
    </Dialog>
  );
}

/**
 * How the deck shows in a room: its cover card (in your deck pick and on the result screen; default its first
 * Pokémon), its card back, and the heads side of its coin (default the coin of the official deck of its main type).
 */
function Look({ list, index, set }: { list: DeckList; index: Map<string, PackCard>; set: (x: LookChange) => void }) {
  const cover = coverOf(list, isMon(index));
  const mons = list.cards.filter((e) => isMon(index)(e.key));
  const look = lookFor(list.cards.flatMap((e) => { const d = index.get(e.key)?.data; return d ? [{ card: d, qty: e.qty }] : []; }));
  const coverArt = cover ? index.get(cover)?.art?.image : undefined;
  const coin = list.coin ?? look;
  const title = "m-0 text-[14px] font-bold";
  return (
    <>
      <section className="flex flex-col gap-2">
        <h3 className={title}>Kartu utama</h3>
        {mons.length > 0 ? (
          <div className="grid grid-cols-5 gap-2" role="radiogroup" aria-label="Kartu utama">
            {mons.map(({ key }) => {
              const c = index.get(key)!;
              return (
                <button key={key} type="button" role="radio" aria-checked={key === cover} aria-label={c.data.nameId} title={c.data.nameId} onClick={() => set({ cover: key })}
                  className={`rounded-[5px] ${key === cover ? "shadow-[0_0_0_3px_#F5C443]" : "opacity-65 hover:opacity-100"}`}><Art c={c} pick /></button>
              );
            })}
          </div>
        ) : <p className="m-0 text-[13px] text-[#A7B0C6]">Masukkan Pokémon dulu untuk memilih kartu utama.</p>}
      </section>
      <section className="flex flex-col gap-2">
        <h3 className={title}>Koin</h3>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Sisi depan koin">
          {COIN_CHOICES.filter((c) => c.id !== "cover" || coverArt).map((c) => (
            <button key={c.id} type="button" role="radio" aria-checked={c.id === coin} title={c.name} onClick={() => set({ coin: c.id })}
              className={`rounded-full p-0.5 ${c.id === coin ? "shadow-[0_0_0_3px_#F5C443]" : "opacity-70 hover:opacity-100"}`}>
              <CoinFace coin={coinConfig(c.id, look, coverArt)} size={48} label={c.name} />
            </button>
          ))}
        </div>
      </section>
      <BackPick back={list.back} set={(back) => set({ back })} />
    </>
  );
}
