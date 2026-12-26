"use client";
/** Playing the computer: pick its deck, then the usual room screens with a room that runs in this browser. */
import { Fragment, useEffect, useState, useSyncExternalStore } from "react";
import { PRACTICE, PracticeRoom, savedPractice, type BotDeck } from "@/client/net/practice-room";
import type { BotLevel } from "@/bot/bot";
import type { RoomState } from "@/server/room";
import { META_DECKS, metaList } from "@/data/meta-decks";
import { DECK_IDS } from "@/engine";
import { DECK_SIZE, type DeckList } from "@/engine/deck";
import { cleanName } from "../builder/edits";
import { editHref } from "../builder/links";
import { deckCount, deckDrafts, savedDecks } from "../builder/saved-decks";
import { hideBacks, reportedBacks, shownBack } from "../card-backs";
import type { Exit } from "../game/Result";
import { CoinFace } from "../lobby/CoinFace";
import { DECK_META } from "../lobby/deck-meta";
import { metaCover, THUMB_SIZES } from "../lobby/lobby-art";
import { BackBar, Shell } from "../lobby/parts";
import { SoftImage } from "../lobby/SoftImage";
import { TYPE_ID } from "../game/model";
import { RoomScreens } from "../RoomScreen";

const LEVEL_NAMES: [BotLevel, string, string][] = [
  ["easy", "Mudah", "Sering salah langkah. Cocok buat belajar atau coba deck baru."],
  ["medium", "Sedang", "Main rapi, tapi tidak berpikir lama."],
  ["hard", "Sulit", "Menimbang ratusan kemungkinan sebelum setiap langkah."],
];
/** The last level picked, for the next game and for going on with an unfinished one. */
const LEVEL_KEY = "tcg.practice.level";
function savedLevel(): BotLevel {
  try {
    const l = localStorage.getItem(LEVEL_KEY);
    return LEVEL_NAMES.find(([id]) => id === l)?.[0] ?? "medium";
  } catch {
    return "medium";
  }
}

const noop = () => () => {};
type DeckChoice = { id: string; name: string; note: string; deck: BotDeck; official?: (typeof DECK_IDS)[number]; art?: string };
type Game = { deck: BotDeck; level: BotLevel; resume: RoomState | null };
/** Trying a deck: from the editor, as it is there now, saved or not; or one shared by link. */
type Trial = { list: DeckList; exit: Exit };

function trialOf(id: string, back: string): Trial | null {
  const d = deckDrafts.get()[id] ?? savedDecks.get().find((x) => x.id === id);
  if (!d || deckCount(d) !== DECK_SIZE) return null;
  return { list: { name: cleanName(d.name), cards: d.cards, cover: d.cover, coin: d.coin, back: d.back }, exit: { href: editHref(id, back), label: "Kembali ke editor" } };
}

type Shared = { id: string; list: DeckList };
function sharedTrial({ id, list }: Shared): Trial {
  return { list: { ...list, back: shownBack(list.back, false, hideBacks.get(), reportedBacks.get()) }, exit: { href: `/d/${id}`, label: "Kembali ke deck" } };
}

export function Practice({ deckId, back = "/", shared }: { deckId?: string; back?: string; shared?: Shared }) {
  // The unfinished game is in this tab's storage, which the server render can't see.
  const inBrowser = useSyncExternalStore(noop, () => true, () => false);
  return inBrowser ? <InBrowser deckId={deckId} back={back} shared={shared} /> : null;
}

function InBrowser({ deckId, back, shared }: { deckId?: string; back: string; shared?: Shared }) {
  const [game, setGame] = useState<Game | null>(null);
  const [trial] = useState(() => (shared ? sharedTrial(shared) : deckId ? trialOf(deckId, back) : null));
  return game ? <Play {...game} trial={trial} /> : <Setup start={setGame} trial={trial} />;
}

function Play({ deck, level, resume, trial }: Game & { trial: Trial | null }) {
  const [client] = useState(() => new PracticeRoom(deck, level, resume, trial?.list));
  useEffect(() => {
    client.connect();
    return () => client.disconnect();
  }, [client]);
  const snap = useSyncExternalStore(client.subscribe, client.getSnapshot);
  return <RoomScreens code={PRACTICE} snap={snap} client={client} onSettled={client.settled} exit={trial?.exit} />;
}

function Setup({ start, trial }: { start: (g: Game) => void; trial: Trial | null }) {
  const [unfinished] = useState(savedPractice);
  const [pick, setPick] = useState<string>("random");
  const [level, setLevel] = useState(savedLevel);
  const chooseLevel = (l: BotLevel) => {
    setLevel(l);
    try { localStorage.setItem(LEVEL_KEY, l); } catch { /* storage blocked: only not remembered */ }
  };
  const mine = useSyncExternalStore(savedDecks.subscribe, savedDecks.get, savedDecks.getServer).filter((d) => deckCount(d) === 60);
  const starters: DeckChoice[] = [
    { id: "random", name: "Acak", note: "Salah satu deck resmi", deck: "random" },
    ...DECK_IDS.map((id) => ({ id: id as string, name: DECK_META[id].name, note: `${DECK_META[id].typeName} · ${DECK_META[id].style}`, deck: id as BotDeck, official: id })),
  ];
  const groups: { title: string; choices: DeckChoice[] }[] = [
    { title: "Deck resmi", choices: starters },
    { title: "Deck saya", choices: mine.map((d) => ({ id: `own:${d.id}`, name: d.name, note: "Deck buatanmu", deck: { name: d.name, cards: d.cards, cover: d.cover, coin: d.coin, back: d.back } })) },
    { title: "Deck turnamen", choices: META_DECKS.map((d) => ({ id: `meta:${d.id}`, name: d.name, note: `${d.types.map((t) => TYPE_ID[t]).join(" / ")} · ${d.style}`, deck: metaList(d), art: metaCover(d) })) },
  ];
  const chosen = groups.flatMap((g) => g.choices).find((c) => c.id === pick);
  return (
    <Shell>
      <BackBar title={trial ? "Coba deck" : "Lawan komputer"} back={trial?.exit} />
      {unfinished && (
        <section className="flex items-center gap-3 rounded-2xl bg-[#151B2E] p-4 shadow-[0_0_0_1px_#F5C443]">
          <p className="flex-1 text-sm"><b className="block text-[15px]">Pertandingan belum selesai</b><span className="text-[#A7B0C6]">Giliran {unfinished.game!.turn}</span></p>
          <button type="button" onClick={() => start({ deck: "random", level: savedLevel(), resume: unfinished })} className="h-11 rounded-xl bg-[#F5C443] px-4 font-bold text-[#1A1404]">Lanjutkan</button>
        </section>
      )}
      <div className="flex flex-col gap-2">
        <h2 className="font-[family-name:var(--font-dmg)] text-[18px] font-bold" id="level">Tingkat kesulitan</h2>
        <div role="radiogroup" aria-labelledby="level" className="grid grid-cols-3 gap-1 rounded-xl bg-[#151B2E] p-1 shadow-[0_0_0_1px_#232C47]">
          {LEVEL_NAMES.map(([id, name]) => (
            <button key={id} type="button" role="radio" aria-checked={level === id} onClick={() => chooseLevel(id)}
              className={`h-11 rounded-[10px] text-[15px] font-semibold ${level === id ? "bg-[#F5C443] text-[#1A1404]" : "text-[#A7B0C6]"}`}>{name}</button>
          ))}
        </div>
        <p className="min-h-[2.6em] text-[13px] text-[#A7B0C6]" aria-live="polite">{LEVEL_NAMES.find(([id]) => id === level)![2]}</p>
      </div>
      <div className="flex flex-col gap-1">
        <h2 className="font-[family-name:var(--font-dmg)] text-[18px] font-bold">Deck komputer</h2>
        <p className="text-[13px] text-[#A7B0C6]">{trial ? <>Kamu main dengan <b className="text-[#EEF1F8]">{trial.list.name}</b>.</> : "Kamu memilih deckmu setelah ini."} Komputer tidak bisa melihat kartu di tanganmu.</p>
      </div>
      <div role="radiogroup" aria-label="Deck komputer" className="flex flex-col gap-2">
        {groups.map((g) => g.choices.length > 0 && (<Fragment key={g.title}>
          <h3 className="mt-1 text-xs font-semibold tracking-[.08em] text-[#A7B0C6] uppercase">{g.title}</h3>
          {g.choices.map((c) => (
          <button key={c.id} type="button" role="radio" aria-checked={pick === c.id} onClick={() => setPick(c.id)}
            className={`flex min-h-16 items-center gap-3 rounded-xl bg-[#151B2E] px-3.5 py-2.5 text-left ${pick === c.id ? "shadow-[0_0_0_2.5px_#F5C443]" : "shadow-[0_0_0_1px_#232C47]"}`}>
            {c.art ? <span className="relative size-10 shrink-0 overflow-hidden rounded-full bg-[#0B1020]">{/* Sized so the circle shows the card's picture, not its text. */}<span className="absolute -top-[11px] -left-[17px] h-[103px] w-[74px]"><SoftImage src={c.art} alt="" sizes={THUMB_SIZES} className="object-cover" /></span></span>
              : c.official ? <CoinFace coin={DECK_META[c.official].coin} size={40} label="" />
              : <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[#2A3350] text-lg font-bold" aria-hidden>{c.id === "random" ? "?" : c.name.slice(0, 1).toUpperCase()}</span>}
            <span className="flex min-w-0 flex-col"><span className="truncate font-semibold">{c.name}</span><span className="text-xs text-[#A7B0C6]">{c.note}</span></span>
          </button>
          ))}
        </Fragment>))}
      </div>
      <button type="button" onClick={() => start({ deck: chosen?.deck ?? "random", level, resume: null })}
        className="sticky bottom-4 h-[52px] shrink-0 rounded-[14px] bg-[#F5C443] text-base font-bold text-[#1A1404] shadow-[0_8px_24px_#0B1020]">{trial ? "Mulai" : "Lanjut pilih deckmu"}</button>
    </Shell>
  );
}
