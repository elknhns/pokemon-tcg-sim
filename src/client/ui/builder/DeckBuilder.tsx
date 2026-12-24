"use client";
/**
 * Deck builder (C4): pick 60 cards from the card pack, check them against
 * the same rules the room uses, keep the deck in this browser. Only playable
 * cards are in the pack; "Beta" marks the ones only automatic checks have
 * passed (verified), not a human (reviewed).
 */
import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { CardData, DeckData, EnergyType } from "@/data/card-data";
import decksJson from "@/data/generated/decks.json";
import { META_DECKS, metaList, type MetaDeck } from "@/data/meta-decks";
import { COPY_LIMIT, DECK_SIZE, DECK_NAME_MAX, copiesLeft, coverOf, lookFor, type CoinId } from "@/engine/deck";
import { checkDeck, evenHalves, packIndex, type CardPack, type PackCard } from "@/engine/platform/cardpack";
import { nameOf, RulesText, textOf } from "../card-text";
import { energyIcon, TYPE_COLOR, TYPE_ID } from "../game/model";
import { CATEGORY_LABEL, deckStats, deckToText, sortedEntries, textToDeck } from "./deck-text";
import { AccountButton } from "../AccountButton";
import { CoinFace } from "../lobby/CoinFace";
import { Loading } from "../Loading";
import { COIN_CHOICES, coinConfig } from "../lobby/coins";
import { deckCount, deleteDeck, saveDeck, savedDecks, type SavedDeck } from "./saved-decks";

/** The four official decks, as starting points for a new deck. */
const OFFICIAL = decksJson as unknown as DeckData[];

type Category = "all" | "Pokemon" | "Trainer" | "Energy";
const CATEGORY: { id: Category; label: string }[] = [
  { id: "all", label: "Semua" }, { id: "Pokemon", label: "Pokémon" }, { id: "Trainer", label: "Trainer" }, { id: "Energy", label: "Energi" },
];
const TYPES: EnergyType[] = ["Grass", "Fire", "Water", "Lightning", "Psychic", "Fighting", "Darkness", "Metal", "Dragon", "Colorless"];
const PAGE = 90;

/** `back`: the page that opened the builder (the home page or a room lobby). */
export function DeckBuilder({ back = "/" }: { back?: string }) {
  const [pack, setPack] = useState<CardPack | null>(null);
  useEffect(() => {
    // ~1.2 MB of card data: its own chunk, loaded only here.
    import("@/data/generated/cardpack.json").then((m) => setPack(m.default as unknown as CardPack));
  }, []);
  if (!pack) return <Loading text="Memuat kartu…" />;
  return <Builder pack={pack} back={back} />;
}

function Builder({ pack, back }: { pack: CardPack; back: string }) {
  const index = useMemo(() => packIndex(pack), [pack]);
  const decks = useSyncExternalStore(savedDecks.subscribe, savedDecks.get, savedDecks.getServer);
  const [editing, setEditing] = useState<{ id?: string; name: string; qty: Record<string, number>; cover?: string; coin?: CoinId }>({ name: "Deck baru", qty: {} });
  const [dirty, setDirty] = useState(false);
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState<Category>("all");
  const [type, setType] = useState<EnergyType | null>(null);
  const [reviewedOnly, setReviewedOnly] = useState(false);
  const hasBeta = useMemo(() => pack.cards.some((c) => c.status === "verified"), [pack]);
  const [limit, setLimit] = useState(PAGE);
  const [detail, setDetail] = useState<PackCard | null>(null);
  const [showDeck, setShowDeck] = useState(false);
  const [textOpen, setTextOpen] = useState(false);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return pack.cards.filter((c) => {
      const d = c.data;
      if (cat !== "all" && d.category !== cat) return false;
      if (reviewedOnly && c.status === "verified") return false;
      if (type && !(d.category === "Pokemon" ? d.types.includes(type) : d.category === "Energy" && d.provides === type)) return false;
      return !q || d.nameEn.toLowerCase().includes(q) || d.nameId.toLowerCase().includes(q);
    });
  }, [pack, query, cat, type, reviewedOnly]);

  const list = useMemo(() => ({
    name: editing.name,
    cards: Object.entries(editing.qty).filter(([, n]) => n > 0).map(([key, qty]) => ({ key, qty })),
    ...(editing.cover ? { cover: editing.cover } : {}),
    ...(editing.coin ? { coin: editing.coin } : {}),
  }), [editing]);
  const total = deckCount(list);
  const problems = checkDeck(pack, list, index);
  const entries = sortedEntries(list, index);
  const stats = deckStats(list, index);

  // The copy rules (4 per name across printings, 1 ACE SPEC, basic Energy free), checked as you add.
  const left = (c: PackCard | undefined, qty: Record<string, number> = editing.qty) => !c ? 0 : copiesLeft(
    Object.entries(qty).flatMap(([k, n]) => { const d = index.get(k)?.data; return d && n > 0 ? [{ card: d, qty: n }] : []; }), c.data);
  const add = (key: string, n: number) => {
    setEditing((e) => {
      if (n > 0 && left(index.get(key), e.qty) < n) return e; // at the limit: nothing to add
      return { ...e, qty: { ...e.qty, [key]: Math.max(0, (e.qty[key] ?? 0) + n) } };
    });
    setDirty(true);
  };
  const leave = () => !dirty || confirm("Perubahan deck ini belum disimpan. Buang?");
  const open = (d: SavedDeck | null) => {
    if (!leave()) return;
    setEditing(d ? { id: d.id, name: d.name, qty: Object.fromEntries(evenHalves(d.cards, index).map((c) => [c.key, c.qty])), cover: d.cover, coin: d.coin } : { name: "Deck baru", qty: {} });
    setDirty(false);
  };
  /** A new, unsaved deck with these cards (official start, duplicate, import). */
  const start = (name: string, cards: { key: string; qty: number }[]) => {
    setEditing({ name: name.slice(0, DECK_NAME_MAX), qty: Object.fromEntries(cards.filter((c) => index.has(c.key)).map((c) => [c.key, c.qty])) });
    setDirty(true);
  };
  const fromOfficial = (d: DeckData) => {
    const qty = new Map<string, number>();
    for (const e of d.entries) qty.set(e.cardKey, (qty.get(e.cardKey) ?? 0) + e.qty);
    start(d.nameId, [...qty].map(([key, n]) => ({ key, qty: n })));
  };
  const fromMeta = (d: MetaDeck) => {
    const { name, cards, cover, coin } = metaList(d);
    start(name, cards);
    setEditing((e) => ({ ...e, cover, coin }));
  };
  const duplicate = () => { start(`${editing.name} (salinan)`, list.cards); setEditing((e) => ({ ...e, cover: list.cover, coin: list.coin })); };
  const save = () => {
    const d = saveDeck({ ...list, id: editing.id, name: editing.name.trim() || "Deck saya" });
    setEditing((e) => ({ ...e, id: d.id }));
    setDirty(false);
  };
  const remove = () => {
    if (!editing.id || !confirm(`Hapus deck "${editing.name}"?`)) return;
    deleteDeck(editing.id);
    setEditing({ name: "Deck baru", qty: {} });
    setDirty(false);
  };

  const chip = (on: boolean) => `h-9 shrink-0 rounded-full px-3.5 text-[13px] font-semibold transition-colors ${on ? "bg-[#F5C443] text-[#1A1404]" : "bg-[#151B2E] text-[#A7B0C6] shadow-[0_0_0_1px_#2A3350] hover:text-[#EEF1F8]"}`;

  const deckPanel = (
    <aside className="flex flex-col gap-3 rounded-2xl bg-[#151B2E] p-4 shadow-[0_0_0_1px_#2A3350] md:sticky md:top-4 md:max-h-[calc(100dvh-2rem)]">
      <div className="flex items-center gap-2">
        <input value={editing.name} maxLength={DECK_NAME_MAX} aria-label="Nama deck"
          onChange={(e) => { setEditing((x) => ({ ...x, name: e.target.value })); setDirty(true); }}
          className="h-10 min-w-0 flex-1 rounded-lg bg-[#0F1526] px-3 font-semibold text-[#EEF1F8] shadow-[0_0_0_1px_#2A3350] outline-none focus:shadow-[0_0_0_2px_#F5C443]" />
        <span className={`font-[family-name:var(--font-num)] text-xl ${total === DECK_SIZE ? "text-[#4ADE80]" : "text-[#EEF1F8]"}`}>{total}/{DECK_SIZE}</span>
      </div>
      {total > 0 && (problems.length ? (
        <ul className="m-0 flex list-none flex-col gap-1 rounded-lg bg-[#2A1E0C] p-2.5 text-[12px] text-[#F59E0B]">
          {problems.slice(0, 4).map((p) => <li key={p}>{p}</li>)}
        </ul>
      ) : <p className="m-0 rounded-lg bg-[#12261C] p-2.5 text-[12px] text-[#4ADE80]">Deck legal: siap dipakai di room.</p>)}
      {total > 0 && <Stats s={stats} />}
      {total > 0 && <Look list={list} index={index}
        set={(x) => { setEditing((e) => ({ ...e, ...x })); setDirty(true); }} />}
      <div className="flex min-h-0 flex-col gap-3 overflow-y-auto">
        {(["Pokemon", "Trainer", "Energy"] as const).map((cat) => {
          const group = entries.filter((e) => e.c.data.category === cat);
          if (!group.length) return null;
          return (
            <section key={cat} className="flex flex-col gap-1">
              <h3 className="m-0 flex justify-between text-[11px] font-bold tracking-wide text-[#7E88A3] uppercase">
                <span>{CATEGORY_LABEL[cat]}</span><span>{group.reduce((n, e) => n + e.qty, 0)}</span>
              </h3>
              <ul className="m-0 flex list-none flex-col gap-1 p-0">
                {group.map(({ key, qty, c }) => (
                  <li key={key} className="flex items-center gap-2 text-[13px]">
                    <button type="button" onClick={() => setDetail(c)} className="flex min-w-0 flex-1 items-center gap-2 text-left hover:text-[#F5C443]">
                      <span className="w-7 shrink-0 overflow-hidden rounded-[3px]"><Art c={c} thumb /></span>
                      <span className="truncate">{c.data.nameId}</span>
                    </button>
                    <button type="button" aria-label={`Kurangi ${c.data.nameId}`} onClick={() => add(key, -1)} className="size-7 rounded-md bg-[#0F1526] font-bold">−</button>
                    <span className="w-5 text-center font-[family-name:var(--font-num)] text-base">{qty}</span>
                    <button type="button" aria-label={`Tambah ${c.data.nameId}`} onClick={() => add(key, 1)} disabled={!left(c)} className="size-7 rounded-md bg-[#0F1526] font-bold disabled:opacity-30">+</button>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
        {!entries.length && (
          <div className="flex flex-col gap-2 text-[13px] text-[#7E88A3]">
            <p className="m-0">Ketuk kartu di kiri untuk menambahkannya, atau mulai dari deck resmi:</p>
            <div className="grid grid-cols-2 gap-2">
              {OFFICIAL.map((d) => (
                <button key={d.id} type="button" onClick={() => fromOfficial(d)}
                  className="min-h-11 rounded-lg bg-[#0F1526] px-2 py-1.5 text-left text-[12px] font-semibold text-[#EEF1F8] shadow-[0_0_0_1px_#2A3350] hover:shadow-[0_0_0_1px_#F5C443]">{d.nameId}</button>
              ))}
            </div>
            <p className="m-0 mt-1">Atau salin deck turnamen, lalu ubah sesukamu:</p>
            <div className="grid grid-cols-2 gap-2">
              {META_DECKS.map((d) => (
                <button key={d.id} type="button" onClick={() => fromMeta(d)}
                  className="min-h-11 rounded-lg bg-[#0F1526] px-2 py-1.5 text-left text-[12px] font-semibold text-[#EEF1F8] shadow-[0_0_0_1px_#2A3350] hover:shadow-[0_0_0_1px_#F5C443]">{d.name}</button>
              ))}
            </div>
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={save} disabled={!total}
          className="h-11 flex-1 rounded-xl bg-[#F5C443] font-bold text-[#1A1404] disabled:bg-[#1B2440] disabled:text-[#7E88A3]">{dirty || !editing.id ? "Simpan" : "Tersimpan"}</button>
        <button type="button" onClick={() => setTextOpen(true)} className="h-11 rounded-xl px-3 text-sm font-semibold text-[#EEF1F8] shadow-[0_0_0_1px_#2A3350]">Impor/Ekspor</button>
        {total > 0 && <button type="button" onClick={duplicate} className="h-11 rounded-xl px-3 text-sm font-semibold text-[#EEF1F8] shadow-[0_0_0_1px_#2A3350]">Duplikat</button>}
        {editing.id && <button type="button" onClick={remove} className="h-11 rounded-xl px-3 text-sm font-semibold text-[#F87171] shadow-[0_0_0_1px_#2A3350]">Hapus</button>}
      </div>
    </aside>
  );

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[1240px] flex-col gap-4 px-4 pt-3 pb-24 text-[#EEF1F8] md:px-8 md:pb-8">
      <header className="flex min-h-11 flex-wrap items-center gap-2">
        <Link href={back} aria-label={back === "/" ? "Kembali ke beranda" : "Kembali ke room"} className="-ml-2 flex size-11 items-center justify-center rounded-full hover:bg-white/5">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden><path d="M15 5l-7 7 7 7" /></svg>
        </Link>
        <h1 className="m-0 font-[family-name:var(--font-dmg)] text-xl font-bold">Deck saya</h1>
        <AccountButton />
        <div className="ml-auto flex max-w-full gap-2 overflow-x-auto">
          <button type="button" onClick={() => open(null)} className={chip(!editing.id)}>+ Deck baru</button>
          {decks.map((d) => (
            <button key={d.id} type="button" onClick={() => open(d)} className={chip(editing.id === d.id)}>
              {d.name} <span className="font-normal opacity-70">{deckCount(d)}</span>
            </button>
          ))}
        </div>
      </header>

      <div className="grid gap-5 md:grid-cols-[1fr_320px]">
        <section className="flex min-w-0 flex-col gap-3">
          <input type="search" value={query} onChange={(e) => { setQuery(e.target.value); setLimit(PAGE); }} placeholder="Cari nama kartu…"
            className="h-11 rounded-xl bg-[#0F1526] px-3.5 text-[#EEF1F8] shadow-[0_0_0_1px_#2A3350] outline-none placeholder:text-[#7E88A3] focus:shadow-[0_0_0_2px_#F5C443]" />
          <div className="flex gap-2 overflow-x-auto pb-1">
            {CATEGORY.map((c) => <button key={c.id} type="button" onClick={() => { setCat(c.id); setLimit(PAGE); }} className={chip(cat === c.id)}>{c.label}</button>)}
            {hasBeta && (
              <label className="flex h-9 shrink-0 items-center gap-2 px-2 text-[13px] text-[#A7B0C6]">
                <input type="checkbox" checked={reviewedOnly} onChange={(e) => setReviewedOnly(e.target.checked)} className="accent-[#F5C443]" />
                Tanpa Beta
              </label>
            )}
          </div>
          <div className="flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label="Tipe">
            {TYPES.map((t) => (
              <button key={t} type="button" aria-pressed={type === t} title={TYPE_ID[t]} onClick={() => { setType(type === t ? null : t); setLimit(PAGE); }}
                className={`flex size-9 shrink-0 items-center justify-center rounded-full transition-opacity ${type === t ? "bg-[#F5C443]" : type ? "opacity-40" : ""}`}>
                <Image src={energyIcon(t)} alt={TYPE_ID[t]} width={26} height={26} />
              </button>
            ))}
          </div>
          <p className="m-0 text-xs text-[#7E88A3]">{shown.length} kartu{hasBeta && " · Beta = lolos pemeriksaan otomatis, belum dibaca manusia"}</p>
          <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 lg:grid-cols-6">
            {shown.slice(0, limit).map((c) => (
              <Tile key={c.data.key} c={c} qty={editing.qty[c.data.key] ?? 0} full={!left(c)} add={() => add(c.data.key, 1)} info={() => setDetail(c)} />
            ))}
          </div>
          {shown.length > limit && (
            <button type="button" onClick={() => setLimit((n) => n + PAGE)} className="mx-auto h-11 rounded-xl px-5 text-sm font-semibold text-[#F5C443] shadow-[0_0_0_1px_#2A3350]">
              Tampilkan lebih banyak ({shown.length - limit})
            </button>
          )}
        </section>
        <div className="hidden md:block">{deckPanel}</div>
      </div>

      {/* Phones: the deck lives in a sheet behind a bar at the bottom. */}
      <button type="button" onClick={() => setShowDeck(true)}
        className="fixed inset-x-4 bottom-4 flex h-12 items-center justify-between rounded-xl bg-[#F5C443] px-4 font-bold text-[#1A1404] shadow-[0_8px_24px_rgba(0,0,0,.5)] md:hidden">
        <span className="truncate">{editing.name}</span><span>{total}/{DECK_SIZE}</span>
      </button>
      {showDeck && (
        <div className="fixed inset-0 z-40 flex items-end bg-black/60 md:hidden" onClick={() => setShowDeck(false)}>
          <div className="max-h-[85dvh] w-full overflow-y-auto" onClick={(e) => e.stopPropagation()}>{deckPanel}</div>
        </div>
      )}

      {textOpen && (
        <DeckText text={deckToText(list, index)} close={() => setTextOpen(false)}
          load={(t) => {
            const r = textToDeck(t, pack.cards);
            if (!r.cards.length || !leave()) return r.unknown;
            start(`${editing.name === "Deck baru" ? "Deck impor" : editing.name}`, r.cards);
            if (!r.unknown.length) setTextOpen(false);
            return r.unknown;
          }} />
      )}
      {detail && <Detail c={detail} qty={editing.qty[detail.data.key] ?? 0} full={!left(detail)} add={(n) => add(detail.data.key, n)} close={() => setDetail(null)} />}
    </main>
  );
}

function Art({ c, big, thumb }: { c: PackCard; big?: boolean; thumb?: boolean }) {
  const d = c.data;
  if (c.art) {
    return <Image src={big ? c.art.image : c.art.small} alt={thumb ? "" : d.nameId} width={big ? 367 : 245} height={big ? 512 : 342}
      sizes={big ? "(min-width: 768px) 300px, 70vw" : thumb ? "28px" : "(min-width: 1024px) 140px, 30vw"} className="h-auto w-full rounded-[4.5%]" />;
  }
  const color = d.category === "Pokemon" ? TYPE_COLOR[d.types[0]] : d.category === "Energy" ? TYPE_COLOR[d.provides ?? "Colorless"] : "#DCE3F2";
  return (
    <div className="flex aspect-[63/88] w-full items-end rounded-[6%] p-2 text-[12px] leading-tight font-bold text-slate-950" style={{ background: color }}>
      {d.nameId}
    </div>
  );
}

function Tile({ c, qty, full, add, info }: { c: PackCard; qty: number; full: boolean; add: () => void; info: () => void }) {
  return (
    <figure className="group relative m-0">
      <button type="button" onClick={add} disabled={full} aria-label={`Tambah ${c.data.nameId}`} title={full ? limitText(c) : undefined}
        className="block w-full transition-transform active:scale-[.97] disabled:cursor-not-allowed disabled:opacity-45 disabled:active:scale-100">
        <Art c={c} />
      </button>
      {full && <span className="pointer-events-none absolute inset-x-0 top-1/2 mx-auto w-fit -translate-y-1/2 rounded-md bg-[#0B1020]/90 px-2 py-1 text-[11px] font-bold text-[#EEF1F8]">{limitBadge(c)}</span>}
      {c.status === "verified" && <span className="pointer-events-none absolute top-1 left-1 rounded bg-[#0B1020]/85 px-1.5 py-0.5 text-[10px] font-bold text-[#F5C443]">Beta</span>}
      {qty > 0 && <span className="num-outline pointer-events-none absolute right-1.5 bottom-1 text-2xl font-medium">×{qty}</span>}
      <button type="button" onClick={info} aria-label={`Detail ${c.data.nameId}`}
        className="absolute top-1 right-1 flex size-7 items-center justify-center rounded-full bg-[#0B1020]/85 text-[13px] font-bold text-[#EEF1F8]">i</button>
    </figure>
  );
}

function Detail({ c, qty, full, add, close }: { c: PackCard; qty: number; full: boolean; add: (n: number) => void; close: () => void }) {
  const d = c.data;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 md:items-center" onClick={close}>
      <div role="dialog" aria-modal aria-label={d.nameId} onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90dvh] w-full max-w-2xl flex-col gap-4 overflow-y-auto rounded-t-2xl bg-[#151B2E] p-4 md:flex-row md:rounded-2xl">
        <div className="mx-auto w-[60%] shrink-0 md:w-[260px]"><Art c={c} big /></div>
        <div className="flex min-w-0 flex-1 flex-col gap-3 text-[14px]">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="m-0 font-[family-name:var(--font-dmg)] text-lg font-bold">{d.nameId}</h2>
              <p className="m-0 text-xs text-[#A7B0C6]">{summary(d)} · {c.printing}</p>
            </div>
            <button type="button" onClick={close} className="rounded-lg px-2 py-1 text-sm font-semibold text-[#F5C443]">Tutup</button>
          </div>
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
          <div className="mt-auto flex items-center gap-3">
            <button type="button" onClick={() => add(-1)} disabled={!qty} className="size-11 rounded-xl bg-[#0F1526] text-xl font-bold disabled:opacity-40">−</button>
            <span className="w-8 text-center font-[family-name:var(--font-num)] text-2xl">{qty}</span>
            <button type="button" onClick={() => add(1)} disabled={full} className="size-11 rounded-xl bg-[#F5C443] text-xl font-bold text-[#1A1404] disabled:bg-[#1B2440] disabled:text-[#7E88A3]">+</button>
            {full && <span className="text-[12px] text-[#A7B0C6]">{limitText(c)}</span>}
          </div>
        </div>
      </div>
    </div>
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
const limitBadge = (c: PackCard) => (isAce(c) ? "ACE SPEC maks 1" : `Maks ${COPY_LIMIT}`);
/** Why "add" is off, for the detail sheet and the tile tooltip. */
const limitText = (c: PackCard) => isAce(c)
  ? "Deck hanya boleh berisi 1 kartu ACE SPEC."
  : `Sudah ${COPY_LIMIT} kopi "${c.data.nameId}" (semua versi dihitung bersama).`;

const STAT = "rounded-md bg-[#0F1526] px-2 py-1 text-[11px] text-[#A7B0C6]";
/** The deck's make-up at a glance: categories, evolution stages, Trainer kinds, Energy types. */
/**
 * How the deck shows in a room: its cover card (in your deck pick and on the result screen; default its first Pokémon)
 * and the heads side of its coin (default the coin of the official deck of its main type).
 */
function Look({ list, index, set }: {
  list: { cards: { key: string; qty: number }[]; cover?: string; coin?: CoinId };
  index: Map<string, PackCard>;
  set: (x: { cover?: string; coin?: CoinId }) => void;
}) {
  const isMon = (key: string) => index.get(key)?.data.category === "Pokemon";
  const cover = coverOf({ name: "", ...list }, isMon);
  const mons = list.cards.filter((e) => isMon(e.key));
  const look = lookFor(list.cards.flatMap((e) => { const d = index.get(e.key)?.data; return d ? [{ card: d, qty: e.qty }] : []; }));
  const coverArt = cover ? index.get(cover)?.art?.image : undefined;
  const coin = list.coin ?? look;
  return (
    <section className="flex flex-col gap-2 rounded-lg bg-[#0F1526] p-2.5">
      <h3 className="m-0 text-[11px] font-bold tracking-wide text-[#7E88A3] uppercase">Sampul</h3>
      <div className="flex gap-1.5 overflow-x-auto pb-1" role="radiogroup" aria-label="Kartu sampul">
        {mons.map(({ key }) => {
          const c = index.get(key)!;
          const on = key === cover;
          return (
            <button key={key} type="button" role="radio" aria-checked={on} title={c.data.nameId} onClick={() => set({ cover: key })}
              className={`w-11 shrink-0 rounded-[5px] transition-[box-shadow,opacity] ${on ? "shadow-[0_0_0_2px_#F5C443]" : "opacity-60 hover:opacity-100"}`}>
              <Art c={c} thumb />
            </button>
          );
        })}
      </div>
      <h3 className="m-0 text-[11px] font-bold tracking-wide text-[#7E88A3] uppercase">Koin (sisi depan)</h3>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Sisi depan koin">
        {COIN_CHOICES.filter((c) => c.id !== "cover" || coverArt).map((c) => {
          const on = c.id === coin;
          return (
            <button key={c.id} type="button" role="radio" aria-checked={on} title={c.name} onClick={() => set({ coin: c.id })}
              className={`rounded-full p-0.5 transition-[box-shadow,opacity] ${on ? "shadow-[0_0_0_2px_#F5C443]" : "opacity-70 hover:opacity-100"}`}>
              <CoinFace coin={coinConfig(c.id, look, coverArt)} size={36} label={c.name} />
            </button>
          );
        })}
      </div>
    </section>
  );
}

function Stats({ s }: { s: ReturnType<typeof deckStats> }) {
  const part = (label: string, n: number) => (n ? <span className={STAT}>{label} <b className="text-[#EEF1F8]">{n}</b></span> : null);
  return (
    <div className="flex flex-col gap-1.5" aria-label="Statistik deck">
      <div className="flex flex-wrap gap-1.5">
        {part("Pokémon", s.pokemon)}{part("Trainer", s.trainer)}{part("Energi", s.energy)}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {part("Basic", s.basic)}{part("Stage 1", s.stage1)}{part("Stage 2", s.stage2)}
        {part("Supporter", s.supporter)}{part("Item", s.item)}{part("Tool", s.tool)}{part("Stadium", s.stadium)}
      </div>
      {s.energyTypes.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {s.energyTypes.map(([t, n]) => (
            <span key={t} className={`${STAT} flex items-center gap-1`}>
              {t === "special" ? "Spesial" : <Image src={energyIcon(t)} alt={TYPE_ID[t]} width={14} height={14} />}
              <b className="text-[#EEF1F8]">{n}</b>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/** Copy the deck as text, or paste a list (PTCGL format, Indonesian or English names) to load it. */
function DeckText({ text, load, close }: { text: string; load: (t: string) => string[]; close: () => void }) {
  const [draft, setDraft] = useState(text);
  const [unknown, setUnknown] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 md:items-center" onClick={close}>
      <div role="dialog" aria-modal aria-label="Impor/Ekspor deck" onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90dvh] w-full max-w-lg flex-col gap-3 rounded-t-2xl bg-[#151B2E] p-4 md:rounded-2xl">
        <div className="flex items-center justify-between">
          <h2 className="m-0 font-[family-name:var(--font-dmg)] text-lg font-bold">Impor/Ekspor deck</h2>
          <button type="button" onClick={close} className="rounded-lg px-2 py-1 text-sm font-semibold text-[#F5C443]">Tutup</button>
        </div>
        <p className="m-0 text-[12px] text-[#A7B0C6]">Salin daftar ini untuk dibagikan, atau tempel daftar lain (format PTCGL, nama Indonesia atau Inggris) lalu pilih Muat.</p>
        <textarea value={draft} onChange={(e) => { setDraft(e.target.value); setUnknown([]); }} rows={14} spellCheck={false} aria-label="Daftar deck"
          className="min-h-48 w-full flex-1 resize-none rounded-lg bg-[#0F1526] p-3 font-mono text-[12px] text-[#EEF1F8] shadow-[0_0_0_1px_#2A3350] outline-none focus:shadow-[0_0_0_2px_#F5C443]" />
        {unknown.length > 0 && (
          <div className="rounded-lg bg-[#2A1E0C] p-2.5 text-[12px] text-[#F59E0B]">
            <p className="m-0 font-semibold">Baris ini tidak dikenali (kartu tidak ada di pack):</p>
            <ul className="m-0 mt-1 list-none p-0">{unknown.slice(0, 8).map((u) => <li key={u}>{u}</li>)}</ul>
          </div>
        )}
        <div className="flex gap-2">
          <button type="button" onClick={() => setUnknown(load(draft))} className="h-11 flex-1 rounded-xl bg-[#F5C443] font-bold text-[#1A1404]">Muat</button>
          <button type="button" className="h-11 rounded-xl px-4 text-sm font-semibold text-[#EEF1F8] shadow-[0_0_0_1px_#2A3350]"
            onClick={() => navigator.clipboard.writeText(draft).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}>
            {copied ? "Tersalin" : "Salin"}
          </button>
        </div>
      </div>
    </div>
  );
}

