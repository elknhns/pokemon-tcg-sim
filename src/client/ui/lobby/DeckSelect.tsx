"use client";
/**
 * Pilih deck (mockup MobileDeck). Tapping a deck sends `pickDeck` right away
 * (the server keeps it secret from the opponent); "Kunci deck" is the room's
 * `ready` flag. The game starts when both seats are locked.
 */
import Image from "next/image";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import type { DeckId, EnergyType } from "@/data/card-data";
import { META_DECKS, metaList, type MetaDeck } from "@/data/meta-decks";
import { DECK_IDS } from "@/engine";
import type { PackCard } from "@/engine/platform/cardpack";
import { TYPE_COLOR, TYPE_ID } from "../game/model";
import type { RoomClient, RoomSnapshot } from "@/client/net/room-client";
import { deckCount, savedDecks, type SavedDeck } from "../builder/saved-decks";
import { FindAnother, useFoundTitle, useMatched } from "../find/matched";
import { Dialog } from "../kit";
import { DECK_META, type DeckMeta } from "./deck-meta";
import { coverArt, loadDeckCards, metaCover, THUMB_SIZES, usePackIndex } from "./lobby-art";
import { BackBar, Shell } from "./parts";
import { SoftImage } from "./SoftImage";

export function DeckSelect({ snap, client, code }: { snap: RoomSnapshot; client: RoomClient; code: string }) {
  const r = snap.room!;
  const me = r.seats[snap.seat!]!;
  const opp = r.seats[1 - snap.seat!];
  const matched = useMatched();
  useFoundTitle(matched);
  const [viewing, setViewing] = useState<Viewing | null>(null);
  // Shown at once on tap, before the server confirms (a slow link takes a second);
  // the server's value wins as soon as it catches up or moves on.
  const [wantDeck, setWantDeck] = useState<Choice | null>(null);
  const [wantReady, setWantReady] = useState<boolean | null>(null);
  // Kept after the server confirms: an own deck and a tournament deck can share a name, and the name is all it sends back.
  const [lastPick, setLastPick] = useState<Choice | null>(null);
  const [pickedAt, setPickedAt] = useState(0);
  const mine = useSyncExternalStore(savedDecks.subscribe, savedDecks.get, savedDecks.getServer);
  const index = usePackIndex(mine.length > 0);
  // A custom pick comes back from the server by name only (and `deck` is the art it borrows).
  const customPick = (name: string): Choice => {
    const own = mine.filter((d) => d.name === name).map((d): Choice => `custom:${d.id}`);
    const same = [...own, ...META_DECKS.filter((d) => d.name === name).map((d): Choice => `meta:${d.id}`)];
    return same.find((c) => c === lastPick) ?? same[0] ?? "custom:?";
  };
  const picked: Choice | null = me.random ? "random" : me.custom ? customPick(me.custom.name) : me.deck;
  if (wantDeck !== null && wantDeck === picked) setWantDeck(null);
  if (wantReady !== null && wantReady === me.ready) setWantReady(null);
  const deck = wantDeck ?? picked;
  const ready = wantReady ?? me.ready;
  const locking = wantReady !== null && wantReady !== me.ready;
  const isCustom = (c: Choice | null): c is `custom:${string}` => !!c?.startsWith("custom:");
  const metaOf = (c: Choice | null) => (c?.startsWith("meta:") ? META_DECKS.find((d) => `meta:${d.id}` === c) : undefined);
  const meta = metaOf(deck);
  const ownDeck = mine.find((d) => `custom:${d.id}` === deck);
  // What the picked deck is about, kept in view above the button.
  const info: { name?: string; text: string; view?: Viewing } = meta ? { name: meta.name, text: meta.blurb, view: metaView(meta) }
    : deck && deck in DECK_META ? { ...DECK_META[deck as DeckId], text: DECK_META[deck as DeckId].blurb, view: DECK_META[deck as DeckId] }
    : deck === "random" ? { name: "Deck acak", text: `Salah satu dari ${DECK_IDS.length} deck resmi diundi saat game dimulai. Main lagi? Diundi ulang.` }
    : { name: ownDeck?.name ?? me.custom?.name, text: "Deck buatanmu. Lawan baru tahu namanya setelah game selesai.", view: ownDeck && index ? customView(ownDeck, index) : undefined };
  const pick = (id: Choice) => {
    if (ready || id === deck) return;
    setWantDeck(id);
    setLastPick(id);
    setPickedAt(snap.error?.at ?? 0); // a refusal is an error newer than this one
    const m = metaOf(id);
    if (m) client.send({ t: "pickDeck", deck: "custom", list: metaList(m) });
    else if (isCustom(id)) {
      const d = mine.find((x) => `custom:${x.id}` === id)!;
      client.send({ t: "pickDeck", deck: "custom", list: { name: d.name, cards: d.cards, cover: d.cover, coin: d.coin, back: d.back } });
    } else client.send({ t: "pickDeck", deck: id as DeckId | "random" });
  };
  // The server refused the list (not legal with its cards): show the server's pick again.
  if (wantDeck !== null && (isCustom(wantDeck) || metaOf(wantDeck)) && snap.error && snap.error.reason.startsWith("Deck belum legal") && snap.error.at > pickedAt) setWantDeck(null);
  const lock = (on: boolean) => {
    setWantReady(on);
    client.send({ t: "ready", ready: on });
  };

  // Locked: fetch the deck's cards while waiting, so the board opens with them.
  useEffect(() => {
    if (!ready || !deck || deck === "random") return;
    const own = deck.startsWith("custom:") ? mine.find((d) => `custom:${d.id}` === deck) : undefined;
    if (own && index) void loadDeckCards(customView(own, index).cards);
    else if (!deck.startsWith("custom:")) void loadDeckCards((meta ?? DECK_META[deck as DeckId]).cards);
  }, [ready, deck, mine, index, meta]);

  return (
    <Shell wide>
      <BackBar title={<span className="text-sm font-normal text-[#A7B0C6]">Room <b className="tracking-[.1em] text-[#EEF1F8]">{code}</b></span>}
        right={opp && <OppPill name={opp.name} ready={opp.ready} picked={opp.hasDeck} connected={opp.connected} />} />

      <div className="flex flex-col gap-1">
        <h1 className="m-0 font-[family-name:var(--font-dmg)] text-[26px] font-bold">Pilih deck kamu</h1>
        <p className="m-0 text-[13px] text-[#A7B0C6]">Pilihan lawan tetap rahasia, kamu baru tahu dari kartu yang dimainkannya.</p>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4" role="radiogroup" aria-label="Deck">
        {DECK_IDS.map((id) => {
          const d = DECK_META[id];
          const on = deck === id;
          return (
            <button key={id} type="button" role="radio" aria-checked={on} disabled={ready && !on} onClick={() => pick(id)}
              className={`flex flex-col overflow-hidden rounded-xl bg-[#151B2E] text-left transition-[box-shadow,opacity,transform] active:scale-[.98] disabled:opacity-40 ${on ? "shadow-[0_0_0_2.5px_#F5C443]" : "shadow-[0_0_0_1px_#2A3350] hover:shadow-[0_0_0_1px_#4A5577]"}`}>
              <div className="relative h-[120px] w-full md:h-[150px]">
                <SoftImage src={d.ace.image} alt={d.name} sizes={THUMB_SIZES} className="object-cover object-[center_18%]" />
                {on && ready && <span className="absolute top-2 right-2 rounded-full bg-[#F5C443] px-2 py-0.5 text-[11px] font-bold text-[#1A1404]">Terkunci</span>}
              </div>
              <div className="flex flex-col gap-1.5 px-2.5 pt-2.5 pb-3">
                <span className="font-[family-name:var(--font-dmg)] text-[15px] leading-tight font-bold">{d.name}</span>
                <span className="flex items-center gap-1.5 text-xs text-[#A7B0C6]">
                  <span className="size-2 rounded-full" style={{ background: d.color }} aria-hidden />{d.typeName} · {d.style}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      <button type="button" role="radio" aria-checked={deck === "random"} disabled={ready && deck !== "random"} onClick={() => pick("random")}
        className={`flex items-center gap-3 rounded-xl bg-[#151B2E] px-3.5 py-3 text-left transition-[box-shadow,opacity,transform] active:scale-[.99] disabled:opacity-40 ${deck === "random" ? "shadow-[0_0_0_2.5px_#F5C443]" : "shadow-[0_0_0_1px_#2A3350] hover:shadow-[0_0_0_1px_#4A5577]"}`}>
        <Dice />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="font-[family-name:var(--font-dmg)] text-[15px] font-bold">Deck acak</span>
          <span className="text-xs text-[#A7B0C6]">Diundi saat game dimulai, kamu pun baru tahu nanti.</span>
        </span>
        {deck === "random" && ready && <span className="rounded-full bg-[#F5C443] px-2 py-0.5 text-[11px] font-bold text-[#1A1404]">Terkunci</span>}
      </button>

      <MyDecks decks={mine} index={index} deck={deck} ready={ready} pick={pick} />
      <MetaDecks deck={deck} ready={ready} pick={pick} />

      <div className="flex-1" />
      <div className="sticky bottom-4 flex flex-col gap-2 md:mx-auto md:w-full md:max-w-sm">
        {deck && !ready && (
          <section className="flex flex-col gap-0.5 rounded-[14px] bg-[#1B2440] px-3.5 pt-2 pb-3 shadow-[0_0_0_1px_#2A3350,0_8px_24px_#0B1020]" aria-live="polite">
            <div className="flex min-h-9 items-center justify-between gap-2">
              <span className="truncate text-[15px] font-bold">{info.name}</span>
              {info.view && <button type="button" onClick={() => setViewing(info.view!)} className="shrink-0 py-1.5 text-[13px] font-semibold text-[#F5C443] hover:text-[#FFD86E]">Lihat 60 kartu</button>}
            </div>
            <p className="m-0 text-[13px] leading-normal text-[#A7B0C6]">{info.text}</p>
            {meta && <p className="m-0 text-xs text-[#A7B0C6]">Tingkat kesulitan: {meta.level}</p>}
          </section>
        )}
        {/* A stranger who left (and didn't come right back), or keeps you waiting: no need to stay. */}
        {matched && opp && (!opp.connected || (ready && !opp.ready)) && <FindAnother key={String(opp.connected)} after={opp.connected ? 30_000 : 4_000} className="bg-[#0B1020]" />}
        {ready && !locking && (
          <p className="m-0 rounded-lg bg-[#0B1020]/90 py-1 text-center text-[13px] text-[#A7B0C6]" aria-live="polite">
            {opp?.ready ? "Memulai…" : `Menunggu ${opp?.name || "lawan"} mengunci deck…`}
          </p>
        )}
        {ready ? (
          <button type="button" disabled={locking} onClick={() => lock(false)}
            className="h-[52px] rounded-[14px] border-[1.5px] border-[#2A3350] bg-[#0B1020] text-base font-bold disabled:text-[#7E88A3]">{locking ? "Mengunci…" : "Ubah pilihan"}</button>
        ) : (
          <button type="button" disabled={!deck || locking} onClick={() => lock(true)}
            className="h-[52px] rounded-[14px] bg-[#F5C443] text-base font-bold text-[#1A1404] disabled:bg-[#1B2440] disabled:text-[#7E88A3]">
            {locking ? "Membuka kunci…" : deck ? "Kunci deck" : "Pilih deck dulu"}
          </button>
        )}
      </div>

      {viewing && <DeckList d={viewing} close={() => setViewing(null)} />}
    </Shell>
  );
}

type Choice = DeckId | "random" | `custom:${string}` | `meta:${string}`;

/** The ready-made tournament decks: small tiles, so all twelve fit without much scrolling. */
function MetaDecks({ deck, ready, pick }: { deck: Choice | null; ready: boolean; pick: (c: Choice) => void }) {
  return (
    <section className="flex flex-col gap-2" aria-labelledby="meta-decks">
      <div className="flex flex-col gap-0.5">
        <h2 id="meta-decks" className="m-0 text-xs font-semibold tracking-[.08em] text-[#A7B0C6] uppercase">Deck turnamen</h2>
        <p className="m-0 text-xs text-[#7E88A3]">Dua belas deck terpopuler di turnamen, siap pakai.</p>
      </div>
      <div className="grid grid-cols-3 gap-2 md:grid-cols-6" role="radiogroup" aria-labelledby="meta-decks">
        {META_DECKS.map((d) => {
          const id: Choice = `meta:${d.id}`;
          const on = deck === id;
          return (
            <button key={id} type="button" role="radio" aria-checked={on} disabled={ready && !on} onClick={() => pick(id)}
              className={`flex flex-col overflow-hidden rounded-xl bg-[#151B2E] text-left transition-[box-shadow,opacity,transform] active:scale-[.98] disabled:opacity-40 ${on ? "shadow-[0_0_0_2.5px_#F5C443]" : "shadow-[0_0_0_1px_#2A3350] hover:shadow-[0_0_0_1px_#4A5577]"}`}>
              <div className="relative h-[74px] w-full bg-[#0B1020] md:h-[72px]">
                <SoftImage src={metaCover(d)} alt="" sizes={THUMB_SIZES} className="object-cover object-[center_13%]" />
                {on && ready && <span className="absolute top-1.5 right-1.5 rounded-full bg-[#F5C443] px-2 py-0.5 text-[11px] font-bold text-[#1A1404]">Terkunci</span>}
              </div>
              <div className="flex flex-col gap-1 px-2 pt-2 pb-2.5">
                <span className="line-clamp-2 font-[family-name:var(--font-dmg)] text-[13px] leading-tight font-bold">{d.name}</span>
                <span className="flex items-start gap-1 text-[11px] leading-tight text-[#A7B0C6]">
                  <span className="mt-[3px] flex shrink-0 gap-0.5">{d.types.map((t) => <span key={t} className="size-1.5 rounded-full" style={{ background: TYPE_COLOR[t] }} role="img" aria-label={TYPE_ID[t]} />)}</span>
                  {d.style}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** A tournament deck as the "Lihat 60 kartu" sheet shows it. */
const metaView = (d: MetaDeck): Viewing => ({ name: d.name, cards: d.cards.map(({ key, ...c }) => ({ no: key, ...c })) });

/** The player's own decks from the deck builder, shown like the starter decks (only full 60-card ones can be picked). */
function MyDecks({ decks, index, deck, ready, pick }: {
  decks: SavedDeck[]; index: Map<string, PackCard> | null; deck: Choice | null; ready: boolean; pick: (c: Choice) => void;
}) {
  // The builder's back button returns to this room (with its query, e.g. a dev party host).
  const path = usePathname();
  const query = useSearchParams().toString();
  const builder = `/deck?back=${encodeURIComponent(query ? `${path}?${query}` : path)}`;
  return (
    <section className="flex flex-col gap-2" aria-label="Deck saya">
      <div className="flex items-baseline justify-between">
        <h2 className="m-0 text-xs font-semibold tracking-[.08em] text-[#A7B0C6] uppercase">Deck saya</h2>
        <Link href={builder} className="py-1 text-[13px] font-semibold text-[#F5C443] hover:text-[#FFD86E]">{decks.length ? "Ubah / buat deck" : "Buat deck sendiri"}</Link>
      </div>
      {decks.length > 0 && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4" role="radiogroup" aria-label="Deck saya">
          {decks.map((d) => {
            const id: Choice = `custom:${d.id}`;
            const on = deck === id;
            const n = deckCount(d);
            const look = index ? lookOf(d, index) : null;
            return (
              <button key={d.id} type="button" role="radio" aria-checked={on} disabled={(ready && !on) || n !== 60} onClick={() => pick(id)}
                className={`flex flex-col overflow-hidden rounded-xl bg-[#151B2E] text-left transition-[box-shadow,opacity,transform] active:scale-[.98] disabled:opacity-40 ${on ? "shadow-[0_0_0_2.5px_#F5C443]" : "shadow-[0_0_0_1px_#2A3350] hover:shadow-[0_0_0_1px_#4A5577]"}`}>
                <div className="relative h-[120px] w-full bg-[#0B1020] md:h-[150px]">
                  {look?.cover
                    ? <SoftImage src={look.cover} alt="" sizes={THUMB_SIZES} className="object-cover object-[center_18%]" />
                    : <div className="card-back absolute inset-0 opacity-60" aria-hidden />}
                  {on && ready && <span className="absolute top-2 right-2 rounded-full bg-[#F5C443] px-2 py-0.5 text-[11px] font-bold text-[#1A1404]">Terkunci</span>}
                  {n !== 60 && <span className="absolute top-2 right-2 rounded-full bg-[#0B1020]/90 px-2 py-0.5 text-[11px] font-bold text-[#A7B0C6]">{n}/60</span>}
                </div>
                <div className="flex flex-col gap-1.5 px-2.5 pt-2.5 pb-3">
                  <span className="line-clamp-2 font-[family-name:var(--font-dmg)] text-[15px] leading-tight font-bold">{d.name}</span>
                  {look && look.types.length > 0 && (
                    <span className="flex items-center gap-1.5 text-xs text-[#A7B0C6]">
                      {look.types.map((t) => <span key={t} className="size-2 rounded-full" style={{ background: TYPE_COLOR[t] }} aria-hidden />)}
                      {look.types.map((t) => TYPE_ID[t]).join(" / ")}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

/**
 * How an own deck looks in the list: its cover card's art, and its main Energy type(s) read from its
 * Pokémon (copies counted; a second type shows too when it has at least half as many, Colorless only
 * when there's nothing else).
 */
function lookOf(d: SavedDeck, index: Map<string, PackCard>): { cover?: string; types: EnergyType[] } {
  const cover = coverArt(d, index);
  const count = new Map<EnergyType, number>();
  for (const e of d.cards) {
    const c = index.get(e.key)?.data;
    if (c?.category === "Pokemon") for (const t of c.types) count.set(t, (count.get(t) ?? 0) + e.qty);
  }
  const ranked = [...count].sort((a, b) => b[1] - a[1]);
  const typed = ranked.filter(([t]) => t !== "Colorless");
  const top = (typed.length ? typed : ranked).slice(0, 2);
  const types = top.filter(([, n], i) => i === 0 || n * 2 >= top[0][1]).map(([t]) => t);
  return { ...(cover ? { cover } : {}), types };
}

/** An own deck as the "Lihat 60 kartu" sheet shows it: every card with its art, Pokémon first. */
function customView(d: SavedDeck, index: Map<string, PackCard>): Viewing {
  const order = { Pokemon: 0, Trainer: 1, Energy: 2 } as const;
  const cards = d.cards.flatMap((e) => {
    const c = index.get(e.key);
    return c ? [{ c, qty: e.qty }] : [];
  }).sort((a, b) => order[a.c.data.category] - order[b.c.data.category]);
  return { name: d.name, cards: cards.map(({ c, qty }) => ({ no: c.data.key, qty, name: c.data.nameId, small: c.art?.small ?? c.art?.image ?? "" })) };
}

type Viewing = Pick<DeckMeta, "name" | "cards">;

function Dice() {
  return (
    <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden className="shrink-0">
      <rect x="3" y="3" width="34" height="34" rx="9" fill="#F5C443" />
      {[[12, 12], [28, 12], [20, 20], [12, 28], [28, 28]].map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="3.2" fill="#1A1404" />)}
    </svg>
  );
}

function OppPill({ name, ready, picked, connected }: { name: string; ready: boolean; picked: boolean; connected: boolean }) {
  const who = name || "Lawan";
  const done = ready || picked;
  const text = !connected ? `${who} terputus` : ready ? `${who} sudah mengunci` : picked ? `${who} sudah memilih` : `${who} memilih…`;
  return (
    <span className={`flex items-center gap-1.5 max-w-[200px] truncate rounded-full px-3 py-1.5 text-[13px] whitespace-nowrap ${!connected ? "bg-[#2A1E0C] text-[#F59E0B]" : done ? "bg-[#12261C] text-[#4ADE80]" : "bg-[#1B2440] text-[#A7B0C6]"}`} aria-live="polite">
      {done && connected && <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden><path d="M5 12l5 5 9-10" /></svg>}
      {text}
    </span>
  );
}

function DeckList({ d, close }: { d: Viewing; close: () => void }) {
  const [read, setRead] = useState<Viewing["cards"][number] | null>(null);
  return (
    <Dialog title={d.name} close={close} size="lg">
      <div className="grid grid-cols-4 gap-2 sm:grid-cols-5 md:grid-cols-6">
        {d.cards.map((c) => (
          <figure key={c.no} className="relative m-0">
            {c.small
              ? <button type="button" onClick={() => setRead(c)} aria-label={`Lihat ${c.name}`} className="block w-full rounded-[5px] outline-none hover:shadow-[0_0_0_2px_#F5C443] focus-visible:shadow-[0_0_0_2px_#F5C443]">
                <Image src={c.small} alt="" width={120} height={168} className="h-auto w-full rounded-[5px]" />
              </button>
              : <div className="card-back aspect-[120/168] w-full rounded-[5px]" role="img" aria-label={c.name} />}
            <span className="num-outline absolute right-1 bottom-1 text-lg font-medium">×{c.qty}</span>
          </figure>
        ))}
      </div>
      {read && (
        <Dialog title={read.name} close={() => setRead(null)} size="sm">
          {/* TCGdex serves two sizes; the others only have the one. */}
          <Image src={read.small.replace(/\/low\.webp$/, "/high.webp")} alt={read.name} width={367} height={512} className="mx-auto h-auto w-full max-w-[340px] rounded-[4.5%]" />
        </Dialog>
      )}
    </Dialog>
  );
}
