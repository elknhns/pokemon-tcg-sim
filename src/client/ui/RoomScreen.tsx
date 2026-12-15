"use client";
/**
 * Room page: lobby (deck pick + ready) until the game starts, then the M4
 * board (`game/GameScreen`). The lobby keeps its M3 look for now.
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import type { DeckId } from "@/data/card-data";
import { deck } from "@/engine/catalog";
import { DECK_IDS, type PlayerId } from "@/engine";
import type { RoomClient, RoomSnapshot } from "@/client/net/room-client";
import { useGameRoom } from "@/client/net/use-game-room";
import { GameScreen } from "./game/GameScreen";

const btn = "rounded px-3 py-1.5 text-sm disabled:opacity-40";

export function RoomScreen({ code }: { code: string }) {
  const { snap, client } = useGameRoom(code);
  if (snap.room && snap.room.phase !== "lobby" && snap.game) return <GameScreen snap={snap} client={client} code={code} />;
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-4 p-4">
      <Header code={code} snap={snap} />
      <ErrorToast error={snap.error} />
      {!snap.room ? (
        <p className="text-slate-400">Menghubungkan…</p>
      ) : (
        <Lobby snap={snap} client={client} />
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

function useNow(every = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(id);
  }, [every]);
  return now;
}
const fmt = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
