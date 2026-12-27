"use client";
/** Match log with the cards it's about, newest at the bottom. Tap a card to read it. The rows come from game-log.ts. */
import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { LogEntry } from "@/client/net/room-client";
import type { PlayerId } from "@/engine";
import { card } from "@/engine/catalog";
import { who } from "../describe";
import { CardFace } from "./CardFace";
import { logTurns, type LogCard, type LogLine, type LogRow } from "./game-log";
import { rectOf, useUi } from "./ui-store";

/** Cards shown in one line before the rest become a number. */
const STRIP_MAX = 7;
/** This close to the bottom still counts as reading the newest. */
const NEAR = 48;

export const GameLog = memo(function GameLog({ log }: { log: LogEntry[] }) {
  const box = useRef<HTMLDivElement>(null);
  const turns = useMemo(() => logTurns(log), [log]);
  // Follows the newest line, unless you scrolled up to read.
  const [follow, setFollow] = useState(true);
  const toEnd = useCallback(() => { const el = box.current; if (el) el.scrollTop = el.scrollHeight; }, []);
  useLayoutEffect(() => { if (follow) toEnd(); }, [turns, follow, toEnd]);
  const v = log.at(-1)?.v;
  const mine = (p: PlayerId | null) => (p === null || !v ? null : p === v.you);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={box} tabIndex={0} role="log" aria-label="Log pertandingan" onScroll={(e) => { const el = e.currentTarget; setFollow(el.scrollHeight - el.scrollTop - el.clientHeight < NEAR); }}
        className="-mr-2 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain pr-2 outline-none [scrollbar-color:#2A3350_transparent] [scrollbar-width:thin]">
        {!turns.length && <p className="m-0 text-[13px] text-[#A7B0C6]">Belum ada kejadian.</p>}
        {turns.map((t) => (
          <section key={t.id} className="flex flex-col gap-1.5">
            {t.turn !== null && (
              <h4 className="sticky top-0 z-[2] m-0 flex items-center gap-2 bg-[#151B2E] py-1 text-xs font-bold text-[#A7B0C6]">
                <span className={`size-2 rounded-full ${mine(t.player) ? "bg-[#60A5FA]" : "bg-[#FB7185]"}`} aria-hidden />
                Giliran {t.turn} · {v && who(v, t.player!)}
                <span className="h-px flex-1 bg-[#2A3350]" aria-hidden />
              </h4>
            )}
            <ol className="m-0 flex list-none flex-col gap-1.5 p-0">{t.rows.map((r) => <Row key={r.id} r={r} mine={mine(r.player)} />)}</ol>
          </section>
        ))}
      </div>
      {!follow && (
        <button type="button" onClick={() => { setFollow(true); toEnd(); }}
          className="absolute bottom-2 left-1/2 flex h-9 -translate-x-1/2 items-center gap-1.5 rounded-full bg-[#F5C443] px-3.5 text-[13px] font-bold text-[#1A1404] shadow-[0_4px_14px_rgba(0,0,0,.5)]">
          Ke terbaru
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 5v14M5 12l7 7 7-7" /></svg>
        </button>
      )}
    </div>
  );
});

function Row({ r, mine }: { r: LogRow; mine: boolean | null }) {
  const plain = r.main === undefined && !r.note && !r.lines.length;
  if (plain) return <li className="px-1 py-0.5 text-[13px] leading-snug text-[#A7B0C6]">{r.title}</li>;
  return (
    <li className={`flex flex-col gap-2 rounded-[10px] p-2 ${mine === null ? "bg-[#0F1526]" : mine ? "bg-[#14264A]" : "bg-[#34182A]"}`}>
      <div className="flex items-center gap-2.5">
        {r.main !== undefined && <Thumb c={r.main} width={38} />}
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="text-[13px] leading-snug font-bold text-[#EEF1F8]">{r.title}</span>
          {r.note && <span className="text-xs leading-snug text-[#A7B0C6]">{r.note}</span>}
        </div>
        {r.to !== undefined && (
          <>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#7E88A3" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" className="shrink-0" aria-hidden><path d="M5 12h14M13 6l6 6-6 6" /></svg>
            <Thumb c={r.to} width={38} />
          </>
        )}
      </div>
      {r.lines.length > 0 && <ul className="m-0 flex list-none flex-col gap-1.5 border-t border-white/8 p-0 pt-2">{r.lines.map((l, i) => <Line key={i} l={l} />)}</ul>}
    </li>
  );
}

const TONE = { hit: "text-[#FCA5A5]", ko: "font-bold text-[#F87171]", good: "text-[#86EFAC]" };

function Line({ l }: { l: LogLine }) {
  const known = l.cards.filter((c) => c !== null), hidden = l.cards.length - known.length;
  const text = l.text && <span className={`min-w-0 text-xs leading-snug ${l.tone ? TONE[l.tone] : "text-[#C9D0E0]"}`}>{l.text}</span>;
  if (l.cards.length === 1) return <li className="flex items-center gap-2"><Thumb c={l.cards[0]} width={26} />{text}</li>;
  return (
    <li className="flex flex-col gap-1.5">
      {text}
      {l.cards.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          {known.slice(0, STRIP_MAX).map((c, i) => <Thumb key={i} c={c} width={30} />)}
          {known.length > STRIP_MAX && <span className="px-1 text-xs font-bold text-[#A7B0C6]">+{known.length - STRIP_MAX}</span>}
          {hidden > 0 && <><Thumb c={null} width={30} />{hidden > 1 && <span className="px-0.5 text-xs font-bold text-[#A7B0C6]">×{hidden}</span>}</>}
        </div>
      )}
    </li>
  );
}

function Thumb({ c, width }: { c: LogCard; width: number }) {
  if (!c) return <CardFace cardKey={null} width={width} />;
  return (
    <button type="button" aria-label={`Lihat ${card(c).nameId}`} onClick={(e) => useUi.getState().set({ zoom: { kind: "key", key: c, from: rectOf(e.currentTarget) } })}
      className="shrink-0 rounded-[5%] outline-none hover:shadow-[0_0_0_2px_#F5C443] focus-visible:shadow-[0_0_0_2px_#F5C443]">
      <CardFace cardKey={c} width={width} />
    </button>
  );
}
