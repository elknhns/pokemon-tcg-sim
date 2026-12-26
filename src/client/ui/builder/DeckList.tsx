"use client";
/**
 * Your decks, each shown as its main card with its card back behind it: open, star, export, copy or delete one,
 * or make a new one from nothing, a template or a pasted list. Decks live in saved-decks.ts; a deck started but
 * never saved shows here too, as a draft.
 */
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { DeckData } from "@/data/card-data";
import decksJson from "@/data/generated/decks.json";
import { META_DECKS, metaList } from "@/data/meta-decks";
import { DECK_NAME_MAX, type DeckList as List } from "@/engine/deck";
import { backStyle } from "../card-backs";
import { AccountButton } from "../AccountButton";
import { Loading } from "../Loading";
import { DECK_META } from "../lobby/deck-meta";
import { metaCover } from "../lobby/lobby-art";
import { deckToText, textToDeck } from "./deck-text";
import { editHref } from "./links";
import { usePack, type Pack } from "./pack";
import { Art, BTN, BTN_MAIN, chip, coverCard, deckStatus, Dialog, FIELD, Toast } from "./parts";
import { deckCount, deckDrafts, deleteDeck, saveDeck, savedDecks, setDraft, toggleFav } from "./saved-decks";
import { ShareDeck } from "./ShareDeck";

/** One deck on the page. `draft`: it has unsaved changes; `unsaved`: it was never saved at all. */
interface Row { id: string; list: List; fav: boolean; at: number; draft: boolean; unsaved: boolean }
type Show = "all" | "fav" | "ready" | "unfinished";
const SHOW: { id: Show; label: string }[] = [
  { id: "all", label: "Semua" }, { id: "fav", label: "★ Favorit" }, { id: "ready", label: "Siap main" }, { id: "unfinished", label: "Belum selesai" },
];
type Open = { t: "new" } | { t: "template" } | { t: "import" } | { t: "export" | "share"; list: List } | null;

export function DeckListPage({ back }: { back: string }) {
  const p = usePack();
  if (!p) return <Loading text="Memuat deck…" />;
  return <Decks p={p} back={back} />;
}

function Decks({ p, back }: { p: Pack; back: string }) {
  const router = useRouter();
  const saved = useSyncExternalStore(savedDecks.subscribe, savedDecks.get, savedDecks.getServer);
  const drafts = useSyncExternalStore(deckDrafts.subscribe, deckDrafts.get, deckDrafts.getServer);
  const [query, setQuery] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [sort, setSort] = useState<"new" | "name">("new");
  const [open, setOpen] = useState<Open>(null);
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null);

  const href = (id: string) => editHref(id, back);
  const go = (list: List) => router.push(href(saveDeck(list).id));

  const rows = useMemo((): Row[] => {
    const ids = new Set(saved.map((d) => d.id));
    return [
      ...saved.map((d) => ({ id: d.id, list: d, fav: !!d.fav, at: d.updatedAt, draft: !!drafts[d.id], unsaved: false })),
      ...Object.entries(drafts).filter(([id]) => !ids.has(id)).map(([id, d]) => ({ id, list: d, fav: false, at: d.at, draft: true, unsaved: true })),
    ];
  }, [saved, drafts]);
  const status = useMemo(() => new Map(rows.map((r) => [r.id, deckStatus(r.list, p)])), [rows, p]);
  const q = query.trim().toLowerCase();
  const shown = rows.filter((r) => (show === "all" || (show === "fav" ? r.fav : (show === "ready") === (status.get(r.id)!.ok && !r.unsaved))) && r.list.name.toLowerCase().includes(q))
    .sort((a, b) => Number(b.fav) - Number(a.fav) || (sort === "name" ? a.list.name.localeCompare(b.list.name, "id") : b.at - a.at));

  const remove = (r: Row) => {
    const draft = drafts[r.id];
    if (!r.unsaved) deleteDeck(r.id);
    setDraft(r.id, null);
    setToast({ text: `"${r.list.name}" dihapus`, undo: () => {
      if (!r.unsaved) saveDeck({ ...r.list, id: r.id, ...(r.fav ? { fav: true } : {}) });
      if (draft) setDraft(r.id, draft);
    } });
  };
  const copy = ({ list }: Row) => {
    const { name, cards, cover, coin, back } = list;
    const end = " (salinan)";
    const d = saveDeck({ name: name.slice(0, DECK_NAME_MAX - end.length) + end, cards, cover, coin, back });
    setToast({ text: `"${d.name}" dibuat` });
  };

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[1240px] flex-col gap-4 px-4 pt-3 pb-10 text-[#EEF1F8] md:px-8">
      <header className="flex min-h-11 flex-wrap items-center gap-2">
        <Link href={back} aria-label={back === "/" ? "Kembali ke beranda" : "Kembali ke room"} className="-ml-2 flex size-11 items-center justify-center rounded-full hover:bg-white/5">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden><path d="M15 5l-7 7 7 7" /></svg>
        </Link>
        <h1 className="m-0 font-[family-name:var(--font-dmg)] text-xl font-bold">Deck saya</h1>
        {rows.length > 0 && <span className="text-sm text-[#A7B0C6] max-sm:hidden">{rows.length} deck</span>}
        <AccountButton />
        <div className="ml-auto flex gap-2">
          <button type="button" onClick={() => setOpen({ t: "import" })} className={`${BTN} max-md:hidden`}>Impor</button>
          <button type="button" onClick={() => setOpen({ t: "template" })} className={`${BTN} max-md:hidden`}>Dari template</button>
          <button type="button" onClick={() => setOpen({ t: "new" })} className={BTN_MAIN}>+ Buat deck</button>
        </div>
      </header>

      {rows.length > 0 && (
        <>
          <div className="flex gap-2">
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Cari deck…" aria-label="Cari deck" className={`${FIELD} flex-1`} />
            <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Urutkan" className={`${FIELD} text-sm font-semibold`}>
              <option value="new">Terbaru</option>
              <option value="name">Nama</option>
            </select>
          </div>
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 py-0.5 [scrollbar-width:none]" role="group" aria-label="Saring deck">
            {SHOW.map((s) => <button key={s.id} type="button" aria-pressed={show === s.id} onClick={() => setShow(s.id)} className={chip(show === s.id)}>{s.label}</button>)}
          </div>
        </>
      )}

      {shown.length > 0 ? (
        <ul className="m-0 grid list-none grid-cols-2 gap-x-3 gap-y-6 p-0 pt-1 sm:grid-cols-3 md:gap-x-5 lg:grid-cols-5">
          {shown.map((r) => (
            <DeckTile key={r.id} r={r} p={p} href={href(r.id)} status={status.get(r.id)!}
              fav={() => toggleFav(r.id)} remove={() => remove(r)} copy={() => copy(r)} exportIt={() => setOpen({ t: "export", list: r.list })} share={() => setOpen({ t: "share", list: r.list })} />
          ))}
        </ul>
      ) : rows.length > 0 ? (
        <p className="m-0 py-16 text-center text-sm text-[#A7B0C6]">{show === "fav" && !q ? "Belum ada favorit. Ketuk bintang di sebuah deck untuk menaruhnya di sini." : "Tidak ada deck yang cocok."}</p>
      ) : (
        <section className="mx-auto flex w-full max-w-md flex-col items-center gap-4 py-14 text-center">
          <div className="relative h-36 w-40" aria-hidden>
            <div className="card-back absolute top-2 left-4 aspect-[63/88] w-24 -rotate-6 rounded-[7px]" />
            <div className="card-back absolute top-2 right-4 aspect-[63/88] w-24 rotate-6 rounded-[7px]" />
          </div>
          <h2 className="m-0 font-[family-name:var(--font-dmg)] text-xl font-bold">Belum ada deck</h2>
          <p className="m-0 text-sm text-[#A7B0C6]">Mulai dari template kalau ingin cepat main, atau susun 60 kartu sendiri.</p>
          <Ways pick={(t) => (t === "blank" ? router.push(href(crypto.randomUUID())) : setOpen({ t }))} />
        </section>
      )}

      {open?.t === "new" && <Dialog title="Buat deck" close={() => setOpen(null)}><Ways pick={(t) => (t === "blank" ? router.push(href(crypto.randomUUID())) : setOpen({ t }))} /></Dialog>}
      {open?.t === "template" && <Templates p={p} close={() => setOpen(null)} pick={go} />}
      {open?.t === "import" && <Import p={p} close={() => setOpen(null)} load={go} />}
      {open?.t === "export" && <Export list={open.list} p={p} close={() => setOpen(null)} />}
      {open?.t === "share" && <ShareDeck list={open.list} close={() => setOpen(null)} />}
      {toast && <Toast {...toast} close={() => setToast(null)} />}
    </main>
  );
}

/** The three ways to a new deck. */
function Ways({ pick }: { pick: (t: "blank" | "template" | "import") => void }) {
  const way = (t: "blank" | "template" | "import", title: string, note: string) => (
    <button type="button" onClick={() => pick(t)} className="flex min-h-16 flex-col justify-center gap-0.5 rounded-xl bg-[#0F1526] px-4 py-3 text-left shadow-[0_0_0_1px_#2A3350] hover:shadow-[0_0_0_1px_#F5C443]">
      <b className="text-[15px]">{title}</b><span className="text-[13px] text-[#A7B0C6]">{note}</span>
    </button>
  );
  return (
    <div className="flex w-full flex-col gap-2.5">
      {way("template", "Dari template", `${META_DECKS.length + OFFICIAL.length} deck siap main yang bisa kamu ubah`)}
      {way("blank", "Dari nol", "Pilih 60 kartu sendiri")}
      {way("import", "Impor daftar", "Tempel daftar kartu dari teman atau PTCGL")}
    </div>
  );
}

function DeckTile({ r, p, href, status, fav, remove, copy, exportIt, share }: {
  r: Row; p: Pack; href: string; status: { ok: boolean; text: string }; fav: () => void; remove: () => void; copy: () => void; exportIt: () => void; share: () => void;
}) {
  const [menu, setMenu] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setMenu(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(false); };
    window.addEventListener("pointerdown", out);
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("pointerdown", out); window.removeEventListener("keydown", key); };
  }, [menu]);
  const c = coverCard(r.list, p.index);
  const item = (label: string, act: () => void, danger = false) => (
    <button type="button" role="menuitem" onClick={() => { setMenu(false); act(); }} className={`h-11 w-full rounded-lg px-3 text-left text-sm font-semibold hover:bg-white/5 ${danger ? "text-[#F87171]" : ""}`}>{label}</button>
  );
  return (
    <li className="flex min-w-0 flex-col gap-2">
      <div className="group relative aspect-[74/86]">
        <Link href={href} aria-label={`Buka ${r.list.name}`} className="absolute inset-0 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-[#F5C443]">
          {/* The card back peeks out from behind the main card, further when pointed at. */}
          <span className="card-back absolute top-[5%] right-[9%] aspect-[63/88] w-[74%] origin-bottom rotate-[6deg] rounded-[5%] shadow-[0_4px_12px_rgba(0,0,0,.4)] transition-transform duration-200 motion-safe:group-hover:translate-x-[4%] motion-safe:group-hover:rotate-[9deg]" style={backStyle(r.list.back)} />
          {c && (
            <span className="absolute bottom-0 left-0 block w-[80%] rounded-[4.5%] shadow-[0_8px_22px_rgba(0,0,0,.6)] transition-transform duration-200 motion-safe:group-hover:-translate-y-1">
              <Art c={c} tile />
            </span>
          )}
        </Link>
        {!r.unsaved && (
          <button type="button" onClick={fav} aria-pressed={r.fav} aria-label={r.fav ? "Hapus dari favorit" : "Jadikan favorit"}
            className={`absolute bottom-[3%] left-[3%] flex size-10 items-center justify-center rounded-full bg-[#0B1020]/90 text-xl ${r.fav ? "text-[#F5C443]" : "text-[#A7B0C6] hover:text-[#EEF1F8]"}`}>{r.fav ? "★" : "☆"}</button>
        )}
      </div>
      <div ref={box} className="relative flex items-start gap-1">
        <Link href={href} tabIndex={-1} className="min-w-0 flex-1">
          <b className="block truncate text-[15px]">{r.list.name}</b>
          <span className={`block text-[13px] font-semibold ${status.ok ? "text-[#4ADE80]" : "text-[#F59E0B]"}`}>{deckCount(r.list)}/60 · {status.text}</span>
          {r.draft && <span className="block text-[12px] text-[#A7B0C6]">{r.unsaved ? "Draf, belum disimpan" : "Ada perubahan belum disimpan"}</span>}
        </Link>
        <button type="button" aria-label={`Menu ${r.list.name}`} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((x) => !x)}
          className="-mt-1.5 -mr-1 flex size-10 shrink-0 items-center justify-center rounded-full text-xl text-[#A7B0C6] hover:bg-white/5">⋯</button>
        {menu && (
          <div role="menu" className="absolute right-0 bottom-full z-20 w-40 rounded-xl bg-[#1B2440] p-1 shadow-[0_0_0_1px_#2A3350,0_12px_30px_rgba(0,0,0,.6)]">
            {status.ok && item("Bagikan", share)}{item("Ekspor", exportIt)}{item("Duplikat", copy)}{item("Hapus", remove, true)}
          </div>
        )}
      </div>
    </li>
  );
}

// ------------------------------------------------------------- new decks

/** The four official decks, as starting points. */
const OFFICIAL = decksJson as unknown as DeckData[];
function officialList(d: DeckData, { index }: Pack): List {
  const qty = new Map<string, number>();
  for (const e of d.entries) qty.set(e.cardKey, (qty.get(e.cardKey) ?? 0) + e.qty);
  // Shown by the card it's named after.
  const cover = d.entries.find((e) => index.get(e.cardKey)?.data.nameId === d.nameId)?.cardKey;
  return { name: d.nameId, cards: [...qty].map(([key, n]) => ({ key, qty: n })), ...(cover ? { cover } : {}), coin: d.id };
}

function Templates({ p, pick, close }: { p: Pack; pick: (l: List) => void; close: () => void }) {
  const groups: { title: string; decks: { id: string; name: string; art: string; list: () => List }[] }[] = [
    { title: "Deck resmi", decks: OFFICIAL.map((d) => ({ id: d.id, name: d.nameId, art: DECK_META[d.id].ace.image, list: () => officialList(d, p) })) },
    { title: "Deck turnamen", decks: META_DECKS.map((d) => ({ id: d.id, name: d.name, art: metaCover(d), list: () => metaList(d) })) },
  ];
  return (
    <Dialog title="Pilih template" close={close} wide>
      <p className="m-0 text-[13px] text-[#A7B0C6]">Salinannya jadi milikmu dan bebas diubah.</p>
      {groups.map((g) => (
        <section key={g.title} className="flex flex-col gap-2">
          <h3 className="m-0 text-[13px] font-bold text-[#A7B0C6]">{g.title}</h3>
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
            {g.decks.map((d) => (
              <button key={d.id} type="button" onClick={() => pick(d.list())} className="group flex min-w-0 flex-col gap-1.5 text-left">
                <Image src={d.art} alt="" width={245} height={342} sizes="(min-width: 640px) 170px, 30vw" className="h-auto w-full rounded-[4.5%] group-hover:shadow-[0_0_0_2px_#F5C443]" />
                <span className="text-[13px] leading-tight font-semibold">{d.name}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </Dialog>
  );
}

/** Paste a list (PTCGL shape, Indonesian or English names). Lines it can't place are shown before going on without them. */
function Import({ p, load, close }: { p: Pack; load: (l: List) => void; close: () => void }) {
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [seen, setSeen] = useState<{ unknown: string[]; n: number } | null>(null);
  const read = () => {
    const r = textToDeck(text, p.pack.cards);
    if (r.cards.length && (!r.unknown.length || seen)) return load({ name: name.trim() || "Deck impor", cards: r.cards });
    setSeen({ unknown: r.unknown, n: r.cards.reduce((n, c) => n + c.qty, 0) });
  };
  return (
    <Dialog title="Impor deck" close={close}>
      <input value={name} maxLength={DECK_NAME_MAX} onChange={(e) => setName(e.target.value)} placeholder="Nama deck" aria-label="Nama deck" className={FIELD} />
      <textarea value={text} onChange={(e) => { setText(e.target.value); setSeen(null); }} rows={12} spellCheck={false} aria-label="Daftar kartu"
        placeholder={"Pokémon: 4\n4 Charmander MA2 11\n\nTrainer: 4\n4 Bola Ultra"}
        className="min-h-48 w-full flex-1 resize-none rounded-xl bg-[#0F1526] p-3 font-mono text-[13px] shadow-[0_0_0_1px_#2A3350] outline-none placeholder:text-[#59637F] focus:shadow-[0_0_0_2px_#F5C443]" />
      <p className="m-0 text-[13px] text-[#A7B0C6]">Satu kartu per baris, nama Indonesia atau Inggris. Daftar dari PTCGL bisa langsung ditempel.</p>
      <div aria-live="polite">
        {seen && (
          <div className="rounded-lg bg-[#2A1E0C] p-3 text-[13px] text-[#F59E0B]">
            {seen.unknown.length ? (
              <>
                <p className="m-0 font-semibold">{seen.unknown.length} baris tidak dikenali:</p>
                <ul className="m-0 mt-1 list-none p-0">{seen.unknown.slice(0, 8).map((u, i) => <li key={i} className="truncate">{u}</li>)}</ul>
                {seen.unknown.length > 8 && <p className="m-0">dan {seen.unknown.length - 8} lainnya</p>}
              </>
            ) : <p className="m-0">Belum ada kartu di daftar ini.</p>}
          </div>
        )}
      </div>
      <button type="button" onClick={read} disabled={!text.trim() || seen?.n === 0} className={BTN_MAIN}>{seen?.n ? `Lanjut dengan ${seen.n} kartu lainnya` : "Impor"}</button>
    </Dialog>
  );
}

function Export({ list, p, close }: { list: List; p: Pack; close: () => void }) {
  const text = deckToText(list, p.index);
  const box = useRef<HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { box.current?.select(); } // not allowed: at least select it, to copy by hand
  };
  return (
    <Dialog title={`Ekspor ${list.name}`} close={close}>
      <textarea ref={box} readOnly value={text} rows={14} aria-label="Daftar kartu" className="min-h-48 w-full flex-1 resize-none rounded-xl bg-[#0F1526] p-3 font-mono text-[13px] shadow-[0_0_0_1px_#2A3350] outline-none focus:shadow-[0_0_0_2px_#F5C443]" />
      <button type="button" onClick={() => void copy()} className={BTN_MAIN}>{copied ? "Tersalin" : "Salin daftar"}</button>
    </Dialog>
  );
}
