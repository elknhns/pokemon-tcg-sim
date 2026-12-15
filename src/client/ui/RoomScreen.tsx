"use client";
/**
 * M3 room screen: lobby, a plain text board and every legal action as a
 * button. Enough to play a full online game; the real board (cards, DnD,
 * animation) is M4.
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import type { DeckId } from "@/data/card-data";
import { card, deck, isBasicPokemon } from "@/engine/catalog";
import { DECK_IDS, type Action, type InPlay, type PlayerId, type PlayerView, type Prompt } from "@/engine";
import type { RoomClient, RoomSnapshot } from "@/client/net/room-client";
import { useGameRoom } from "@/client/net/use-game-room";
import { actionLabel, cardName, eventText, monData, WIN_REASON } from "./describe";

const btn = "rounded px-3 py-1.5 text-sm disabled:opacity-40";

export function RoomScreen({ code }: { code: string }) {
  const { snap, client } = useGameRoom(code);
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-4 p-4">
      <Header code={code} snap={snap} />
      <ErrorToast error={snap.error} />
      {!snap.room ? (
        <p className="text-slate-400">Menghubungkan…</p>
      ) : snap.room.phase === "lobby" || !snap.game ? (
        <Lobby snap={snap} client={client} />
      ) : (
        <Game snap={snap} client={client} />
      )}
    </main>
  );
}

function Header({ code, snap }: { code: string; snap: RoomSnapshot }) {
  const [copied, setCopied] = useState(false);
  const now = useNow();
  const r = snap.room;
  const opp = snap.seat === null ? null : ((1 - snap.seat) as PlayerId);
  const forfeit = opp !== null ? r?.forfeitAt[opp] : null;
  return (
    <header className="flex flex-wrap items-center gap-3 border-b border-slate-800 pb-3">
      <Link href="/" className="text-amber-300">←</Link>
      <span className="font-mono text-lg tracking-widest">{code}</span>
      <button className={`${btn} bg-slate-800`} onClick={() => { navigator.clipboard.writeText(location.href); setCopied(true); }}>
        {copied ? "Link disalin" : "Salin link"}
      </button>
      <span className={`text-xs ${snap.status === "open" ? "text-emerald-400" : "text-amber-400"}`}>
        {snap.status === "open" ? "● terhubung" : "● menyambung ulang…"}
      </span>
      <span className="ml-auto flex gap-4 text-sm">
        {r?.seats.map((s, i) => (
          <span key={i} className={i === snap.seat ? "font-semibold" : ""}>
            {s ? `${s.name}${s.connected ? "" : " (terputus)"}${r.phase === "lobby" && s.ready ? " ✓" : ""}` : "menunggu pemain…"}
          </span>
        ))}
      </span>
      {forfeit != null && (
        <p className="w-full text-sm text-amber-400">
          Lawan terputus. Kamu menang otomatis dalam {fmt(Math.max(0, forfeit - now))} kalau lawan tidak kembali.
        </p>
      )}
    </header>
  );
}

function ErrorToast({ error }: { error: RoomSnapshot["error"] }) {
  const now = useNow(500);
  if (!error || now - error.at > 4000) return null;
  return <p className="rounded bg-red-900/60 px-3 py-2 text-sm">{error.reason}</p>;
}

function Lobby({ snap, client }: { snap: RoomSnapshot; client: RoomClient }) {
  const me = snap.seat !== null ? snap.room!.seats[snap.seat] : null;
  if (!me) return <p className="text-slate-400">Room penuh atau belum masuk.</p>;
  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold">Pilih deck</h2>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {DECK_IDS.map((id: DeckId) => (
          <button key={id} disabled={me.ready}
            className={`${btn} py-4 ${me.deck === id ? "bg-amber-500 text-slate-950" : "bg-slate-800"}`}
            onClick={() => client.send({ t: "pickDeck", deck: id })}>
            {deck(id).nameId}
          </button>
        ))}
      </div>
      <button className={`${btn} self-start py-3 ${me.ready ? "bg-slate-700" : "bg-emerald-600"}`} disabled={!me.deck}
        onClick={() => client.send({ t: "ready", ready: !me.ready })}>
        {me.ready ? "Batal siap" : "Siap!"}
      </button>
      <p className="text-sm text-slate-400">Bagikan kode room ke lawan. Game mulai saat kedua pemain siap.</p>
    </section>
  );
}

function Game({ snap, client }: { snap: RoomSnapshot; client: RoomClient }) {
  const { view: v, legal } = snap.game!;
  const opp = (1 - v.you) as PlayerId;
  const myPrompt = v.pending.find((p) => p.player === v.you);
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_18rem]">
      <div className="flex flex-col gap-4">
        <Side v={v} p={opp} />
        <Status v={v} snap={snap} client={client} />
        <Side v={v} p={v.you} />
        {v.phase !== "finished" && (
          // key: a new prompt gets fresh selection state, even when it renders at the same spot as the last one.
          myPrompt ? <PromptPanel key={myPrompt.id} v={v} pr={myPrompt} legal={legal} client={client} />
          : v.phase === "setup" && !v.players[v.you].setupDone ? <SetupPanel v={v} client={client} />
          : <Actions v={v} legal={legal} client={client} />
        )}
      </div>
      <Log snap={snap} />
    </div>
  );
}

function Status({ v, snap, client }: { v: PlayerView; snap: RoomSnapshot; client: RoomClient }) {
  if (v.phase === "finished") {
    const won = v.winner === v.you;
    const voted = snap.seat !== null && snap.room!.rematch[snap.seat];
    return (
      <div className="flex flex-wrap items-center gap-3 rounded bg-slate-800 p-3">
        <strong className={won ? "text-emerald-400" : "text-red-400"}>
          {v.winner === "draw" ? "Seri" : won ? "Kamu menang!" : "Kamu kalah"}
        </strong>
        <span className="text-sm text-slate-400">{v.winReason && WIN_REASON[v.winReason]}</span>
        <button className={`${btn} ml-auto bg-amber-500 text-slate-950`} disabled={voted} onClick={() => client.send({ t: "rematch" })}>
          {voted ? "Menunggu lawan…" : "Main lagi"}
        </button>
      </div>
    );
  }
  const waiting = v.pending.some((p) => p.player !== v.you) || (v.phase === "playing" && v.current !== v.you && !v.pending.length);
  return (
    <p className="text-sm text-slate-400">
      {v.phase === "playing" ? `Giliran ${v.turn} · ${v.current === v.you ? "giliranmu" : "giliran lawan"}` : "Persiapan"}
      {waiting && " · menunggu lawan…"}
    </p>
  );
}

function Side({ v, p }: { v: PlayerView; p: PlayerId }) {
  const pl = v.players[p];
  const mine = p === v.you;
  return (
    <section className={`flex flex-col gap-2 rounded border p-3 ${mine ? "border-amber-700/50" : "border-slate-800"}`}>
      <div className="flex flex-wrap gap-4 text-xs text-slate-400">
        <span>{mine ? "Kamu" : "Lawan"} · {deck(pl.deckId).nameId}</span>
        <span>Deck {pl.deckCount}</span>
        <span>Prize {pl.prizeCount}</span>
        <span>Tangan {pl.handCount}</span>
        <span title={pl.discard.map((u) => cardName(v, u)).join(", ")}>Buangan {pl.discard.length}</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {pl.active ? <Mon v={v} m={pl.active} active /> : <span className="text-sm text-slate-500">(Active kosong{pl.setupDone ? "" : " / tertutup"})</span>}
        {pl.bench.map((m) => <Mon key={m.id} v={v} m={m} />)}
        {!pl.active && pl.benchCount > 0 && <span className="text-sm text-slate-500">Bench: {pl.benchCount} tertutup</span>}
      </div>
      {mine && pl.hand && (
        <div className="flex flex-wrap gap-1 text-xs">
          {pl.hand.map((u) => <span key={u} className="rounded bg-slate-800 px-2 py-1">{cardName(v, u)}</span>)}
        </div>
      )}
    </section>
  );
}

function Mon({ v, m, active }: { v: PlayerView; m: InPlay; active?: boolean }) {
  const d = monData(v, m);
  const hp = d.hp - m.damage;
  return (
    <div className={`min-w-36 rounded p-2 text-xs ${active ? "bg-slate-700" : "bg-slate-800"}`}>
      <div className="font-semibold">{d.nameId}</div>
      <div className={hp <= d.hp / 3 ? "text-red-400" : ""}>HP {hp}/{d.hp}</div>
      {m.energy.length > 0 && <div className="text-slate-300">⚡ {m.energy.map((u) => cardName(v, u).replace(/ Energy| Energi/i, "")).join(", ")}</div>}
      {m.tool && <div className="text-sky-300">🔧 {cardName(v, m.tool)}</div>}
      {m.conditions.length > 0 && <div className="text-amber-300">{m.conditions.join(", ")}</div>}
    </div>
  );
}

function Actions({ v, legal, client }: { v: PlayerView; legal: Action[]; client: RoomClient }) {
  const acts = legal.filter((a) => a.type !== "concede");
  return (
    <section className="flex flex-col gap-2">
      {acts.length === 0 ? <p className="text-sm text-slate-500">Menunggu lawan…</p> : (
        <div className="flex flex-wrap gap-2">
          {acts.map((a, i) => (
            <button key={i} className={`${btn} ${a.type === "attack" ? "bg-red-700" : a.type === "endTurn" ? "bg-slate-600" : "bg-slate-800"}`}
              onClick={() => client.act(a)}>
              {actionLabel(a, v)}
            </button>
          ))}
        </div>
      )}
      <button className={`${btn} self-end text-red-400`} onClick={() => confirm("Yakin menyerah?") && client.act({ type: "concede" })}>
        Menyerah
      </button>
    </section>
  );
}

/** Pick Active and up to 5 Bench Pokémon from the Basics in hand. */
function SetupPanel({ v, client }: { v: PlayerView; client: RoomClient }) {
  const basics = (v.players[v.you].hand ?? []).filter((u) => v.cards[u] && isBasicPokemon(card(v.cards[u])));
  const [active, setActive] = useState<string | null>(null);
  const [bench, setBench] = useState<string[]>([]);
  return (
    <section className="flex flex-col gap-2 rounded bg-slate-900 p-3">
      <p className="text-sm">{active ? "Pilih Pokémon Bench (opsional, maks 5), lalu selesai." : "Pilih Pokémon Active."}</p>
      <div className="flex flex-wrap gap-2">
        {basics.map((u) => {
          const role = u === active ? "Active" : bench.includes(u) ? "Bench" : null;
          return (
            <button key={u} className={`${btn} ${role === "Active" ? "bg-amber-500 text-slate-950" : role ? "bg-amber-800" : "bg-slate-800"}`}
              onClick={() => {
                if (!active) return setActive(u);
                if (u === active) { setActive(null); setBench([]); return; }
                setBench(bench.includes(u) ? bench.filter((x) => x !== u) : bench.length < 5 ? [...bench, u] : bench);
              }}>
              {cardName(v, u)}{role && ` · ${role}`}
            </button>
          );
        })}
      </div>
      <button className={`${btn} self-start bg-emerald-600`} disabled={!active}
        onClick={() => active && client.act({ type: "setup", active, bench })}>
        Selesai setup
      </button>
    </section>
  );
}

function PromptPanel({ v, pr, legal, client }: { v: PlayerView; pr: Prompt; legal: Action[]; client: RoomClient }) {
  const title = pr.kind === "chooseFirst" ? "Kamu menang lempar koin: jalan duluan atau kedua?"
    : pr.kind === "mulliganDraw" ? "Lawan mulligan. Ambil berapa kartu tambahan?"
    : pr.kind === "promote" ? "Pilih Pokémon untuk maju ke Active"
    : pr.label;
  return (
    <section className="flex flex-col gap-2 rounded bg-slate-900 p-3">
      <p className="text-sm font-semibold">{title}</p>
      {pr.kind === "effectChoose" ? <ChooseCards v={v} pr={pr} client={client} /> : (
        <div className="flex flex-wrap gap-2">
          {legal.filter((a) => a.type === "resolvePrompt" && a.promptId === pr.id).map((a, i) => (
            <button key={i} className={`${btn} bg-slate-700`} onClick={() => client.act(a)}>{actionLabel(a, v)}</button>
          ))}
        </div>
      )}
    </section>
  );
}

function ChooseCards({ v, pr, client }: { v: PlayerView; pr: Extract<Prompt, { kind: "effectChoose" }>; client: RoomClient }) {
  const [picks, setPicks] = useState<string[]>([]);
  const label = (u: string) => {
    if (pr.zone !== "pokemon") return cardName(v, u);
    for (const p of v.players) for (const m of [p.active, ...p.bench]) if (m?.id === u) return `${monData(v, m).nameId}${p === v.players[v.you] ? "" : " (lawan)"}`;
    return u;
  };
  const ok = picks.length >= pr.min && picks.length <= pr.max;
  return (
    <>
      <p className="text-xs text-slate-400">Pilih {pr.min === pr.max ? pr.min : `${pr.min}–${pr.max}`} ({pr.zone})</p>
      <div className="flex flex-wrap gap-2">
        {pr.options.map((u) => (
          <button key={u} className={`${btn} ${picks.includes(u) ? "bg-amber-500 text-slate-950" : "bg-slate-800"}`}
            onClick={() => setPicks(picks.includes(u) ? picks.filter((x) => x !== u) : pr.max === 1 ? [u] : picks.length < pr.max ? [...picks, u] : picks)}>
            {label(u)}
          </button>
        ))}
      </div>
      <button className={`${btn} self-start bg-emerald-600`} disabled={!ok}
        onClick={() => client.act({ type: "resolvePrompt", promptId: pr.id, choice: { kind: "effectChoose", picks } })}>
        {picks.length === 0 ? "Lewati" : "Pilih"}
      </button>
    </>
  );
}

function Log({ snap }: { snap: RoomSnapshot }) {
  const lines = snap.log.map(({ e, v, prev }) => eventText(e, { ...v, prev })).filter(Boolean) as string[];
  return (
    <aside className="flex max-h-[70vh] flex-col-reverse overflow-y-auto rounded bg-slate-900 p-3 text-xs text-slate-300">
      <ol className="flex flex-col gap-1">{lines.map((l, i) => <li key={i}>{l}</li>)}</ol>
    </aside>
  );
}

function useNow(every = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(id);
  }, [every]);
  return now;
}
const fmt = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
