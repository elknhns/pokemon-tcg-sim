"use client";
/**
 * Room page router: waiting room → deck pick → coin flip → board.
 *   lobby, one seat filled      → WaitingRoom
 *   lobby, both seats           → DeckSelect (pick + lock = room `ready`)
 *   game phase "chooseFirst"    → CoinFlip
 *   anything later              → GameScreen
 * A spectator (both seats taken) waits through the lobby and coin flip, then watches the board.
 */
import { useEffect, useState } from "react";
import type { RoomSnapshot } from "@/client/net/room-client";
import { useGameRoom } from "@/client/net/use-game-room";
import { GameScreen } from "./game/GameScreen";
import { CoinFlip } from "./lobby/CoinFlip";
import { DeckSelect } from "./lobby/DeckSelect";
import { BackBar, Shell } from "./lobby/parts";
import { WaitingRoom } from "./lobby/WaitingRoom";
import { sfxLater } from "@/client/audio/sfx";

export function RoomScreen({ code }: { code: string }) {
  const { snap, client } = useGameRoom(code);
  const r = snap.room;
  const screen = (() => {
    if (!r) return <Notice code={code} text={snap.status === "closed" ? "Koneksi terputus, menyambung ulang…" : "Menghubungkan…"} />;
    if (snap.spectator) {
      const names = r.seats.map((s, i) => s?.name ?? `Pemain ${i + 1}`).join(" vs ");
      if (r.phase !== "lobby" && snap.game && snap.game.view.phase !== "chooseFirst") return <GameScreen snap={snap} client={client} code={code} />;
      return <Notice code={code} text={`Room ini sudah penuh, kamu menonton ${names}. Papan muncul begitu game dimulai.`} />;
    }
    if (r.phase !== "lobby" && snap.game) {
      return snap.game.view.phase === "chooseFirst"
        ? <CoinFlip snap={snap} client={client} code={code} />
        : <GameScreen snap={snap} client={client} code={code} />;
    }
    if (snap.seat === null || !r.seats[snap.seat]) return <Notice code={code} text="Room ini sudah penuh." />;
    return r.seats[1 - snap.seat] ? <DeckSelect snap={snap} client={client} code={code} /> : <WaitingRoom snap={snap} code={code} />;
  })();
  return (
    <>
      {screen}
      <ErrorToast error={snap.error} />
    </>
  );
}

function Notice({ code, text }: { code: string; text: string }) {
  return (
    <Shell>
      <BackBar title={`Room ${code}`} />
      <p className="text-[#A7B0C6]">{text}</p>
    </Shell>
  );
}

function ErrorToast({ error }: { error: RoomSnapshot["error"] }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, []);
  // A refused action buzzes once, as it shows (not again for an old error on a remount).
  const at = error?.at ?? 0;
  useEffect(() => (at && Date.now() - at < 1500 ? sfxLater("error", 0) : undefined), [at]);
  if (!error || now - error.at > 4000) return null;
  return <p role="alert" className="fixed top-3 left-1/2 z-[60] -translate-x-1/2 rounded-lg bg-red-900/90 px-3 py-2 text-sm text-white shadow-lg">{error.reason}</p>;
}
