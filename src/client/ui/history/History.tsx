"use client";
/** Your finished games (A1): who won, with which decks, and a way to watch each one again. */
import { Pic } from "@/client/ui/Pic";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { account, loadMatches } from "@/client/net/account";
import type { PlayerId } from "@/engine";
import type { MatchEntry, MatchSeat } from "@/server/replay";
import { AccountButton } from "../AccountButton";
import { WIN_REASON } from "../describe";
import { DECK_META } from "../lobby/deck-meta";
import { BackBar, Shell } from "../lobby/parts";

const deckName = (s: MatchSeat) => s.custom?.name ?? DECK_META[s.deck].name;
const cover = (s: MatchSeat) => s.custom?.cover?.small || s.custom?.cover?.image || DECK_META[s.deck].ace.small;
const when = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function History() {
  const me = useSyncExternalStore(account.subscribe, account.get, account.getServer);
  const [games, setGames] = useState<MatchEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const signedIn = me.status === "user";
  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    loadMatches().then((m) => live && setGames(m), (e: Error) => live && setError(e.message));
    return () => { live = false; };
  }, [signedIn]);

  return (
    <Shell>
      <BackBar title="Riwayat" right={<AccountButton />} />
      <Link href="/statistik" className="-mt-2 self-start py-1 text-sm font-semibold text-[#F5C443] hover:text-[#FFD86E]">Statistik deck →</Link>
      {me.status === "guest" ? (
        <Empty title="Masuk untuk menyimpan riwayat" text="Pertandingan yang kamu mainkan setelah masuk akan tercatat di sini, lengkap dengan replay-nya." />
      ) : error ? <p role="alert" className="text-red-300">{error}</p>
        : !games ? <p className="text-sm text-[#A7B0C6]">Memuat riwayat…</p>
        : !games.length ? <Empty title="Belum ada pertandingan" text="Selesaikan satu pertandingan di room, lalu tonton ulang dari sini." />
        : <ol className="flex flex-col gap-2.5">{games.map((g) => <Game key={g.id} g={g} />)}</ol>}
    </Shell>
  );
}

const Empty = ({ title, text }: { title: string; text: string }) => (
  <div className="flex flex-col gap-1.5 rounded-2xl bg-[#151B2E] p-5">
    <p className="font-bold">{title}</p>
    <p className="text-sm text-[#A7B0C6]">{text}</p>
  </div>
);

function Game({ g }: { g: MatchEntry }) {
  const mine = g.seats[g.seat], theirs = g.seats[1 - g.seat as PlayerId];
  const [label, color] = g.winner === "draw" ? ["Seri", "#A7B0C6"] : g.winner === g.seat ? ["Menang", "#4ADE80"] : ["Kalah", "#F87171"];
  const minutes = Math.max(1, Math.round((g.finishedAt - g.startedAt) / 60_000));
  return (
    <li className="flex items-center gap-3 rounded-2xl bg-[#151B2E] p-3 shadow-[inset_3px_0_0_var(--c)]" style={{ "--c": color } as React.CSSProperties}>
      <span className="relative h-[62px] w-[70px] shrink-0" aria-hidden>
        <Pic src={cover(theirs)} alt="" width={63} height={88} className="absolute top-0 right-0 h-[54px] w-auto rounded-[4px] opacity-80" />
        <Pic src={cover(mine)} alt="" width={63} height={88} className="absolute bottom-0 left-0 h-[58px] w-auto rounded-[4px] shadow-[2px_0_8px_rgba(0,0,0,.6)]" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="truncate text-[15px] font-semibold"><span style={{ color }}>{label}</span> vs {theirs.name}</p>
        <p className="text-xs leading-snug text-[#A7B0C6]">{deckName(mine)} lawan {deckName(theirs)}</p>
        <p className="text-xs leading-snug text-[#7E88A3]">{when.format(g.finishedAt)} · {g.turns} giliran · {minutes} mnt · {WIN_REASON[g.reason]}</p>
      </div>
      {g.replay && (
        <Link href={`/riwayat/${g.id}`} aria-label={`Tonton replay lawan ${theirs.name}`}
          className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-sm font-bold text-[#F5C443] shadow-[inset_0_0_0_1.5px_#F5C443]">
          <svg width="11" height="12" viewBox="0 0 11 12" fill="currentColor" aria-hidden><path d="M0 0l11 6-11 6z" /></svg><span className="hidden min-[440px]:inline">Tonton</span>
        </Link>
      )}
    </li>
  );
}
