"use client";
/**
 * A finished game, watched again (A1): the real board, fed the stored states instead of a room.
 * Going forward plays each step as it looked live; jumping starts a fresh board at that step.
 */
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { loadMatches, loadReplay } from "@/client/net/account";
import type { LogEntry, RoomClient, RoomSnapshot } from "@/client/net/room-client";
import { eventsFor, viewFor, type GameState, type PlayerId, type PlayerView } from "@/engine";
import { registerPinned } from "@/engine/platform/cardpack";
import type { SeatView } from "@/server/protocol";
import { replayStates, type MatchEntry, type ReplayData } from "@/server/replay";
import { tossMs } from "../game/CoinTossHost";
import { isToss } from "../game/checkup";
import { GameScreen } from "../game/GameScreen";
import { registerArt } from "../game/model";
import { Loading } from "../Loading";
import { BackBar, Shell } from "../lobby/parts";

/** The pause after a step has played out, before the next (at 1×); one that shows nothing barely stops. */
const PAUSE_MS = 1300;
const QUIET_MS = 250;
const LOG_MAX = 200;

interface Loaded { data: ReplayData; states: GameState[]; match: MatchEntry | null }

export function ReplayPage({ id }: { id: string }) {
  const [got, setGot] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    // The names and decks are in the history's entry; without it (an old game) the replay still plays.
    Promise.all([loadReplay(id), loadMatches().catch(() => [])]).then(([data, all]) => {
      if (!live) return;
      if (data.pinned) {
        registerPinned(data.pinned);
        registerArt(data.pinned.art);
      }
      setGot({ data, states: replayStates(data), match: all.find((m) => m.id === id) ?? null });
    }).catch((e: Error) => live && setError(e.message));
    return () => { live = false; };
  }, [id]);
  if (error) return <Shell><BackBar title="Replay" /><p role="alert" className="text-[#A7B0C6]">{error}</p><Link href="/riwayat" className="font-semibold text-[#F5C443]">Ke riwayat</Link></Shell>;
  if (!got) return <Loading text="Memuat replay…" />;
  return <Replay {...got} />;
}

/** Each player's view of each state, made once when first asked for. */
function viewsOf(states: GameState[]) {
  const made = new Map<string, PlayerView>();
  return (i: number, who: PlayerId): PlayerView => {
    const k = `${who}:${i}`;
    const v = made.get(k) ?? viewFor(states[i], who);
    made.set(k, v);
    return v;
  };
}

const noClient = { act: () => false, send: () => {}, say: () => {} } as unknown as RoomClient;

export function Replay({ data, states, match }: Loaded) {
  const { steps } = data;
  const last = steps.length - 1;
  // Choosing who goes first has its own screen in a room; here the board opens with the first hands.
  const first = useMemo(() => Math.max(0, states.findIndex((s) => s.phase !== "chooseFirst")), [states]);
  // `base`: the step the board was opened at. Later ones play out on it.
  const [at, setAt] = useState({ i: first, base: first, run: 0 });
  const [seat, setSeat] = useState<PlayerId>(match?.seat ?? 0);
  const [playing, setPlaying] = useState(true);
  const [fast, setFast] = useState(false);
  const [settled, setSettled] = useState("");

  const viewAt = useMemo(() => viewsOf(states), [states]);

  const jump = useCallback((i: number) => {
    const to = Math.min(last, Math.max(first, i));
    setAt((a) => ({ i: to, base: to, run: a.run + 1 }));
  }, [first, last]);
  const next = useCallback(() => setAt((a) => (a.i < last ? { ...a, i: a.i + 1 } : a)), [last]);

  const entries = useMemo((): LogEntry[] => {
    const out: LogEntry[] = [];
    const base = viewAt(at.base, seat);
    for (let i = 0; i <= at.i; i++) {
      // The opening hands are dealt on screen; what came before any other starting point is only log text.
      const live = i > at.base || (i === first && at.base === first);
      const v = live ? viewAt(i, seat) : { ...base, version: states[i].version };
      const prev = live && i > first ? viewAt(i - 1, seat) : null;
      for (const e of eventsFor(steps[i].events, seat)) out.push({ e, v, prev, ...(live ? {} : { replayed: true as const }) });
    }
    return out.slice(-LOG_MAX);
  }, [at, seat, steps, states, first, viewAt]);

  const board = `${at.run}:${seat}`;
  const here = `${board}:${states[at.i].version}`;
  const onSettled = useCallback((version: number) => setSettled(`${board}:${version}`), [board]);
  const ended = at.i >= last;
  useEffect(() => {
    if (!playing || ended || settled !== here) return;
    const ev = steps[at.i].events;
    const coins = ev.filter(isToss).length;
    const t = setTimeout(next, ((ev.length ? PAUSE_MS : QUIET_MS) / (fast ? 3 : 1)) + (coins ? tossMs(coins) : 0));
    return () => clearTimeout(t);
  }, [playing, ended, settled, here, steps, at.i, next, fast]);

  // Where each turn begins, to jump between them.
  const turns = useMemo(() => [first, ...steps.flatMap((s, i) => (i > first && s.events.some((e) => e.t === "turnStart") ? [i] : []))], [steps, first]);
  const prevTurn = turns.findLast((i) => i < at.i) ?? first;
  const nextTurn = turns.find((i) => i > at.i) ?? last;

  const toggle = useCallback(() => {
    if (ended) { jump(first); setPlaying(true); } else setPlaying((p) => !p);
  }, [ended, jump, first]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.("input, button, a")) return;
      if (e.key === " ") { e.preventDefault(); toggle(); }
      else if (e.key === "ArrowRight") { setPlaying(false); next(); }
      else if (e.key === "ArrowLeft") { setPlaying(false); jump(at.i - 1); }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [toggle, next, jump, at.i]);

  const view = viewAt(at.i, seat);
  const snap = useMemo((): RoomSnapshot => ({
    status: "open", seat: null, spectator: true, replay: true,
    room: {
      code: "REPLAY", phase: view.phase === "finished" ? "finished" : "playing", you: null,
      seats: ([0, 1] as const).map((p) => ({ name: `Pemain ${p + 1}`, connected: true, hasDeck: true, ready: true, ...match?.seats[p] })) as [SeatView, SeatView],
      rematch: [false, false], forfeitAt: [null, null],
    },
    game: { version: view.version, view, legal: [] },
    log: entries, chat: [], error: null,
  }), [view, entries, match]);
  // Client only: the board's drag ids differ between server and browser renders.
  const mounted = useSyncExternalStore(() => () => {}, () => true, () => false);
  if (!mounted) return null;

  const name = match?.seats[seat].name ?? `Pemain ${seat + 1}`;
  return (
    <div className="[--bar:92px]">
      <GameScreen key={board} snap={snap} client={noClient} code="" onSettled={onSettled} />
      <div role="group" aria-label="Kendali replay" className="fixed inset-x-0 bottom-0 z-[60] flex h-[92px] flex-col justify-center gap-1 bg-[#0B1020] px-3 text-[#EEF1F8] shadow-[0_-1px_0_#2A3350]">
        <div className="mx-auto flex w-full max-w-3xl items-center gap-3">
          <input type="range" min={first} max={last} value={at.i} aria-label="Posisi replay" aria-valuetext={`Giliran ${view.turn}`}
            onChange={(e) => { setPlaying(false); jump(Number(e.target.value)); }} className="h-6 min-w-0 flex-1 accent-[#F5C443]" />
          <span className="shrink-0 text-xs text-[#A7B0C6] tabular-nums">{view.turn ? `Giliran ${view.turn}` : "Persiapan"}</span>
        </div>
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-1">
          <Link href="/riwayat" aria-label="Kembali ke riwayat" className="flex size-10 items-center justify-center rounded-xl hover:bg-white/5"><Icon d="M15 5l-7 7 7 7" /></Link>
          <Btn label="Giliran sebelumnya" off={at.i <= first} on={() => { setPlaying(false); jump(prevTurn); }}><Icon d="M18 6l-7 6 7 6M7 6v12" /></Btn>
          <Btn label="Langkah sebelumnya" off={at.i <= first} on={() => { setPlaying(false); jump(at.i - 1); }}><Icon d="M15 6l-7 6 7 6" /></Btn>
          <button type="button" onClick={toggle} aria-label={ended ? "Putar dari awal" : playing ? "Jeda" : "Putar"}
            className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[#F5C443] text-[#1A1404]">
            {ended ? <Icon d="M5 12a7 7 0 1 0 2.5-5.4M5 4v4h4" /> : playing ? <Icon d="M8 6v12M16 6v12" w={4} /> : <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M7 4l14 8-14 8z" /></svg>}
          </button>
          <Btn label="Langkah berikutnya" off={ended} on={() => { setPlaying(false); next(); }}><Icon d="M9 6l7 6-7 6" /></Btn>
          <Btn label="Giliran berikutnya" off={ended} on={() => { setPlaying(false); jump(nextTurn); }}><Icon d="M6 6l7 6-7 6M17 6v12" /></Btn>
          <Btn label={fast ? "Kecepatan normal" : "Percepat"} on={() => setFast((f) => !f)}><span className={`text-xs font-bold ${fast ? "text-[#F5C443]" : ""}`}>{fast ? "Cepat" : "1×"}</span></Btn>
          <button type="button" onClick={() => { setSeat((s) => (1 - s) as PlayerId); jump(at.i); }} aria-label={`Lihat dari sisi lain (sekarang ${name})`}
            className="flex h-10 max-w-24 items-center gap-1.5 rounded-xl px-2 text-xs font-semibold hover:bg-white/5 sm:max-w-44">
            <Icon d="M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3" /><span className="hidden truncate min-[400px]:block">{name}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

const Btn = ({ label, on, off, children }: { label: string; on: () => void; off?: boolean; children: ReactNode }) => (
  <button type="button" aria-label={label} title={label} disabled={off} onClick={on} className="flex h-10 min-w-9 items-center justify-center rounded-xl hover:bg-white/5 disabled:opacity-30">{children}</button>
);
const Icon = ({ d, w = 2.2 }: { d: string; w?: number }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
);
