"use client";
/** The page behind a shared deck's link: what's in it, and a copy or a try of it. */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { useMyBacks } from "@/client/net/backs";
import { DECK_SIZE, isUploadedBack, type DeckList } from "@/engine/deck";
import type { PackCard } from "@/engine/platform/cardpack";
import { backStyle, hideBacks, reportedBacks, shownBack } from "../card-backs";
import { ReportPictures } from "../game/ReportBack";
import { Loading } from "../Loading";
import { CATEGORY_LABEL, deckStats, sortedEntries } from "./deck-text";
import { editHref, trySharedHref } from "./links";
import { usePack, type Pack } from "./pack";
import { BTN, BTN_MAIN } from "../kit";
import { Art, coverCard, deckStatus, Detail } from "./parts";
import { saveDeck } from "./saved-decks";
import { ShareDeck } from "./ShareDeck";

export function SharedDeckPage({ id, list }: { id: string; list: DeckList }) {
  const p = usePack();
  if (!p) return <Loading text="Memuat deck…" />;
  return <Shared p={p} id={id} list={list} />;
}

function Shared({ p, id, list }: { p: Pack; id: string; list: DeckList }) {
  const router = useRouter();
  const [detail, setDetail] = useState<{ c: PackCard; qty: number } | null>(null);
  const [sharing, setSharing] = useState(false);
  const { ids } = useMyBacks();
  const hide = useSyncExternalStore(hideBacks.subscribe, hideBacks.get, hideBacks.getServer);
  const reported = useSyncExternalStore(reportedBacks.subscribe, reportedBacks.get, reportedBacks.getServer);
  const mine = !!list.back && ids.includes(list.back);
  const back = shownBack(list.back, mine, hide, reported);
  const cover = coverCard(list, p.index);
  const entries = sortedEntries(list, p.index);
  const s = deckStats(list, p.index);
  // Its cards may have changed since it was shared.
  const ok = deckStatus(list, p).ok;
  // A picture you don't want to see doesn't come along with the copy.
  const copy = () => router.push(editHref(saveDeck({ name: list.name, cards: list.cards, cover: list.cover, coin: list.coin, back }).id, "/"));

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[1100px] flex-col gap-6 px-4 pt-3 pb-10 text-[#EEF1F8] md:px-8">
      <header className="flex min-h-11 items-center gap-1">
        <Link href="/" aria-label="Ke beranda" className="-ml-2 flex size-11 items-center justify-center rounded-full hover:bg-white/5">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden><path d="M15 5l-7 7 7 7" /></svg>
        </Link>
        <span className="text-sm text-[#A7B0C6]">Deck yang dibagikan</span>
      </header>
      <section className="flex flex-col items-center gap-6 md:flex-row md:gap-10">
        <div className="relative aspect-[74/86] w-[230px] shrink-0 md:w-[280px]" aria-hidden>
          <span className="card-back absolute top-[5%] right-[9%] aspect-[63/88] w-[74%] origin-bottom rotate-[6deg] rounded-[5%] shadow-[0_4px_12px_rgba(0,0,0,.4)]" style={backStyle(back)} />
          {cover && <span className="absolute bottom-0 left-0 block w-[80%] rounded-[4.5%] shadow-[0_8px_22px_rgba(0,0,0,.6)]"><Art c={cover} tile /></span>}
        </div>
        <div className="flex w-full min-w-0 max-w-md flex-col gap-4">
          <div className="flex flex-col gap-1 max-md:text-center">
            <h1 className="m-0 font-[family-name:var(--font-dmg)] text-3xl leading-tight font-bold [overflow-wrap:anywhere]">{list.name}</h1>
            <p className="m-0 text-sm text-[#A7B0C6]">{DECK_SIZE} kartu: {s.pokemon} Pokémon, {s.trainer} Trainer, {s.energy} Energi</p>
          </div>
          {!ok && <p className="m-0 rounded-lg bg-[#2A1E0C] p-2.5 text-[13px] text-[#F59E0B]">Ada kartu di deck ini yang sudah berubah, jadi belum bisa langsung dimainkan. Salin dulu untuk memperbaikinya.</p>}
          <div className="flex flex-col gap-2">
            <button type="button" onClick={copy} className={BTN_MAIN}>Salin ke deck saya</button>
            {ok && <Link href={trySharedHref(id)} className={BTN}>Coba lawan komputer</Link>}
            <button type="button" onClick={() => setSharing(true)} disabled={!ok} className={BTN}>Bagikan</button>
          </div>
          {/* Always here: its dialog stays open after the report hides the picture. */}
          <ReportPictures pictures={isUploadedBack(back) && !mine ? [{ id: back, name: list.name }] : []} className="h-9 self-start px-0 text-[13px] font-semibold text-[#A7B0C6] hover:text-[#EEF1F8] max-md:self-center" />
        </div>
      </section>
      {(["Pokemon", "Trainer", "Energy"] as const).map((cat) => {
        const group = entries.filter((e) => e.c.data.category === cat);
        return group.length > 0 && (
          <section key={cat} className="flex flex-col gap-2.5">
            <h2 className="m-0 flex items-baseline gap-2 font-[family-name:var(--font-dmg)] text-lg font-bold">{CATEGORY_LABEL[cat]}<span className="text-sm font-semibold text-[#A7B0C6]">{group.reduce((n, e) => n + e.qty, 0)}</span></h2>
            <ul className="m-0 grid list-none grid-cols-4 gap-2 p-0 sm:grid-cols-6 md:gap-2.5 lg:grid-cols-8">
              {group.map(({ key, qty, c }) => (
                <li key={key} className="relative">
                  <button type="button" onClick={() => setDetail({ c, qty })} aria-label={`Detail ${c.data.nameId}, ${qty} kopi`} className="block w-full rounded-[4.5%] outline-none focus-visible:ring-2 focus-visible:ring-[#F5C443]"><Art c={c} /></button>
                  <span aria-hidden className="pointer-events-none absolute right-[4%] bottom-[3%] rounded-lg bg-[#0B1020]/95 px-2 py-0.5 font-[family-name:var(--font-num)] text-lg leading-snug">×{qty}</span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {detail && <Detail c={detail.c} qty={detail.qty} close={() => setDetail(null)} />}
      {sharing && <ShareDeck list={list} close={() => setSharing(false)} />}
    </main>
  );
}
