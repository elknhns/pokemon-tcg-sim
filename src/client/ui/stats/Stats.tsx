"use client";
/** How often each deck wins (S1): in your games, or in everyone's. A deck opens to show how it does against each other one. */
import { Pic } from "@/client/ui/Pic";
import { useEffect, useState, useSyncExternalStore } from "react";
import type { DeckId } from "@/data/card-data";
import { META_DECKS } from "@/data/meta-decks";
import { account, loadStats } from "@/client/net/account";
import { deckLines, MIN_TURNS, STATS_DAYS, type DeckKey, type DeckLine, type DeckStats } from "@/server/stats";
import { AccountButton } from "../AccountButton";
import { TYPE_COLOR } from "../game/model";
import { DECK_META } from "../lobby/deck-meta";
import { metaCover } from "../lobby/lobby-art";
import { BackBar, Shell } from "../lobby/parts";

type Whose = "mine" | "all";
/** Everyone's share of a deck shows from this many decided games: below it, it's mostly luck. */
const MIN_GAMES = 10;

const percent = (r: number) => `${Math.round(r * 100)}%`;

function look(key: DeckKey, covers: Record<string, string>): { name: string; cover?: string; color: string } {
  if (key === "own") return { name: "Deck buatan pemain", color: "#A7B0C6" };
  const [kind, id] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)];
  const official = kind === "official" ? DECK_META[id as DeckId] : undefined;
  if (official) return { name: official.name, cover: official.ace.small, color: official.color };
  const meta = kind === "meta" ? META_DECKS.find((d) => d.id === id) : undefined;
  if (meta) return { name: meta.name, cover: metaCover(meta), color: TYPE_COLOR[meta.types[0]] };
  return { name: id, cover: covers[key], color: "#F5C443" };
}

export function Stats() {
  const me = useSyncExternalStore(account.subscribe, account.get, account.getServer);
  const [picked, setPicked] = useState<Whose | null>(null);
  // Without an account there are no games of your own to show.
  const whose = picked ?? (me.status === "guest" ? "all" : "mine");
  return (
    <Shell>
      <BackBar title="Statistik deck" right={<AccountButton />} />
      <div role="tablist" aria-label="Game siapa" className="grid grid-cols-2 gap-1 rounded-[14px] bg-[#151B2E] p-1">
        {([["mine", "Game kamu"], ["all", "Semua pemain"]] as const).map(([w, label]) => (
          <button key={w} type="button" role="tab" aria-selected={whose === w} onClick={() => setPicked(w)}
            className={`h-10 rounded-[11px] text-sm font-bold ${whose === w ? "bg-[#2A3350] text-[#EEF1F8]" : "text-[#A7B0C6] hover:text-[#EEF1F8]"}`}>{label}</button>
        ))}
      </div>
      {whose === "mine" && me.status === "guest"
        ? <Empty title="Masuk untuk melihat statistikmu" text="Game yang kamu mainkan setelah masuk akan dihitung di sini, per deck." />
        : me.status !== "unknown" && <Lines key={whose} whose={whose} />}
    </Shell>
  );
}

function Lines({ whose }: { whose: Whose }) {
  const [stats, setStats] = useState<DeckStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    loadStats(whose).then((s) => live && setStats(s), (e: Error) => live && setError(e.message));
    return () => { live = false; };
  }, [whose]);
  if (error) return <p role="alert" className="text-red-300">{error}</p>;
  if (!stats) return <p className="text-sm text-[#A7B0C6]">Memuat statistik…</p>;
  if (!stats.games) return <Empty title="Belum ada game" text={whose === "mine" ? "Selesaikan satu game di room lawan pemain lain, lalu lihat hasilnya di sini." : "Statistik muncul setelah ada game yang selesai di room."} />;
  const all = whose === "all";
  const lines = deckLines(stats, { min: all ? MIN_GAMES : 1, mirrors: !all });
  return (
    <>
      <p className="m-0 text-[13px] leading-normal text-[#A7B0C6]">
        {all ? `Dari ${stats.games} game dalam ${STATS_DAYS} hari terakhir. Persentase muncul setelah ${MIN_GAMES} game; deck yang melawan deck yang sama tidak dihitung.`
          : `Dari ${stats.games} game yang kamu mainkan.`} Ketuk deck untuk melihat hasilnya melawan deck lain.
      </p>
      <ol className="m-0 flex list-none flex-col gap-2.5 p-0">
        {lines.map((l) => <Line key={l.deck} l={l} covers={stats.covers} min={all ? MIN_GAMES : 1} />)}
      </ol>
      <p className="m-0 text-xs leading-normal text-[#7E88A3]">Game lawan komputer dan game yang berhenti sebelum giliran {MIN_TURNS} tidak dihitung.{all && " Nama pemain dan nama deck buatan pemain tidak ditampilkan."}</p>
    </>
  );
}

const record = (x: { won: number; lost: number; drawn: number }) => `${x.won} menang · ${x.lost} kalah${x.drawn ? ` · ${x.drawn} seri` : ""}`;

function Line({ l, covers, min }: { l: DeckLine; covers: Record<string, string>; min: number }) {
  const d = look(l.deck, covers);
  const shown = l.rate !== null && l.won + l.lost >= min;
  return (
    <li className="rounded-2xl bg-[#151B2E]">
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-3 rounded-2xl p-3 hover:bg-white/[.03] [&::-webkit-details-marker]:hidden">
          <Cover src={d.cover} />
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="flex items-baseline gap-2">
              <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{d.name}</span>
              <span className={`shrink-0 font-[family-name:var(--font-dmg)] text-lg font-bold tabular-nums ${shown ? "" : "text-[#7E88A3]"}`}>{shown ? percent(l.rate!) : "–"}</span>
            </span>
            <span className="h-1.5 overflow-hidden rounded-full bg-[#2A3350]" aria-hidden>
              {shown && <span className="block h-full rounded-full" style={{ width: percent(l.rate!), background: d.color }} />}
            </span>
            <span className="text-xs text-[#A7B0C6]">{record(l)}{shown || l.rate === null ? "" : " · masih sedikit"}</span>
          </span>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#7E88A3" strokeWidth="2.4" aria-hidden className="shrink-0 transition-transform group-open:rotate-180"><path d="M5 9l7 7 7-7" /></svg>
        </summary>
        <ul className="m-0 flex list-none flex-col gap-1.5 border-t border-[#2A3350] p-3 text-[13px]">
          {l.matchups.map((m) => (
            <li key={m.against} className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 truncate">Lawan {look(m.against, covers).name}</span>
              <span className="shrink-0 text-[#A7B0C6] tabular-nums">{record(m)}</span>
            </li>
          ))}
        </ul>
      </details>
    </li>
  );
}

const Cover = ({ src }: { src?: string }) => src
  ? <Pic src={src} alt="" width={63} height={88} className="h-[58px] w-auto shrink-0 rounded-[4px]" />
  : <span className="card-back h-[58px] w-[42px] shrink-0 rounded-[4px] opacity-60" aria-hidden />;

const Empty = ({ title, text }: { title: string; text: string }) => (
  <div className="flex flex-col gap-1.5 rounded-2xl bg-[#151B2E] p-5">
    <p className="m-0 font-bold">{title}</p>
    <p className="m-0 text-sm text-[#A7B0C6]">{text}</p>
  </div>
);
